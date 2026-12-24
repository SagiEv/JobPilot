const scrapedJobsRepo = require('../repositories/scrapedJobs.repository');
const searchSettingsRepo = require('../repositories/searchSettings.repository');
const { scrapeCareerLinks, normalizeUrlCacheKey, canonicalizeJobUrl } = require('../utils/scraper.util');
const {
    normalizeForMatch,
    extractUrlSlugText,
    matchesKeyword,
    filterByKeywords,
} = require('../utils/jobFilter.util');
const { evaluateSourceHealth } = require('../utils/sourceHealth.util');
const AppError = require('../utils/AppError');


/**
 * Loads the set of canonical URLs already known for a user (seen, dismissed,
 * active scraped jobs, and already-tracked application links).
 */
const loadUserKnownUrlSet = async (userId) => {
    const knownSet = new Set();
    try {
        const [scrapedRes, appliedRes] = await Promise.all([
            scrapedJobsRepo.findKnownUrlsByUser?.(userId) || Promise.resolve({ data: [] }),
            scrapedJobsRepo.findAppliedUrlsByUser?.(userId) || Promise.resolve({ data: [] }),
        ]);
        for (const u of scrapedRes?.data || []) {
            const c = canonicalizeJobUrl(u);
            if (c) knownSet.add(c);
        }
        for (const u of appliedRes?.data || []) {
            const c = canonicalizeJobUrl(u);
            if (c) knownSet.add(c);
        }
    } catch (err) {
        console.warn(`[Scraper] Could not preload known URLs for user ${userId}:`, err.message);
    }
    return knownSet;
};

const persistSiteHealth = async (siteId, healthPatch) => {
    if (typeof scrapedJobsRepo.updateSiteHealth === 'function') {
        await scrapedJobsRepo.updateSiteHealth(siteId, healthPatch);
    } else if (typeof scrapedJobsRepo.markSiteScraped === 'function') {
        await scrapedJobsRepo.markSiteScraped(siteId);
    }
};

/**
 * Scrape a specific site for a user, filter, and save to DB.
 * When `cycleCache` (Map<normalizedUrl, { links, error, jinaRateLimited }>) is provided by the cron job,
 * shared career URLs tracked by multiple users are scraped once per cycle and
 * filtered per user's keywords in memory.
 */
const scrapeAndSaveForUser = async (
    userId,
    site,
    settings = {},
    { cycleCache = null, knownUrls = null, cycleHealth = null, onSiteResult = null } = {}
) => {
    const cacheKey = normalizeUrlCacheKey(site.url);
    let scrapedResult;
    let fromCache = false;

    if (cycleCache && cycleCache.has(cacheKey)) {
        const cached = cycleCache.get(cacheKey);
        scrapedResult = Array.isArray(cached) ? { links: cached, error: null, jinaRateLimited: false } : cached;
        fromCache = true;
        console.log(`[Scraper] Reusing cached links for ${site.name} (user ${userId})`);
    } else {
        console.log(`[Scraper] Scraping site ${site.name} for user ${userId}`);
        const skipJina = Boolean(cycleHealth && cycleHealth.jinaOutageCount >= 2);
        const raw = await scrapeCareerLinks(site.url, { skipJina });
        scrapedResult = {
            links: raw?.links || [],
            error: raw?.error || null,
            jinaRateLimited: Boolean(raw?.jinaRateLimited),
        };
        if (cycleHealth) {
            if (scrapedResult.jinaRateLimited) {
                cycleHealth.jinaOutageCount = (cycleHealth.jinaOutageCount || 0) + 1;
            } else if (!skipJina && scrapedResult.links.length > 0) {
                cycleHealth.jinaOutageCount = 0;
            }
        }
        if (cycleCache) {
            cycleCache.set(cacheKey, scrapedResult);
        }
    }

    const allLinks = scrapedResult.links || [];

    if (allLinks.length === 0) {
        const outcome = scrapedResult.error
            ? { kind: 'error', ...scrapedResult.error }
            : { kind: 'unsupported' };
        const health = evaluateSourceHealth(site, outcome, { sourceType: 'site' });
        await persistSiteHealth(site.id, health.patch);
        onSiteResult?.({
            siteId: site.id,
            siteName: site.name,
            insertedCount: 0,
            status: health.patch.last_status,
            autoPaused: health.autoPaused,
            error: health.patch.last_error,
        });
        console.log(`[Scraper] No links found for ${site.name} (status=${health.patch.last_status}${health.autoPaused ? ', auto-paused' : ''})`);
        return 0;
    }

    // Option B: Prune unbookmarked seen/dismissed tombstones for jobs that are no longer
    // on the live career page (only runs when allLinks.length > 0 so failed scrapes never wipe tombstones).
    const allLiveCanonicalUrls = [...new Set(allLinks.map((l) => canonicalizeJobUrl(l.url)).filter(Boolean))];
    if (allLiveCanonicalUrls.length > 0 && typeof scrapedJobsRepo.pruneClosedTombstones === 'function') {
        try {
            await scrapedJobsRepo.pruneClosedTombstones(userId, site.id, allLiveCanonicalUrls);
        } catch (pruneErr) {
            console.warn(`[Scraper] Closed tombstone prune warning for ${site.name}:`, pruneErr.message);
        }
    }

    const keywords = settings.keywords || [];
    const excludeKeywords = settings.exclude_keywords || settings.excludeKeywords || [];

    const filteredLinks = filterByKeywords(allLinks, keywords, excludeKeywords);
    console.log(`[Scraper] Site ${site.name}: found ${allLinks.length}${fromCache ? ' (cached)' : ''}, filtered to ${filteredLinks.length}`);

    const userKnownSet = knownUrls || await loadUserKnownUrlSet(userId);
    const seenInBatch = new Set();
    const jobsToInsert = [];

    for (const link of filteredLinks) {
        const canonicalUrl = canonicalizeJobUrl(link.url);
        if (!canonicalUrl || userKnownSet.has(canonicalUrl) || seenInBatch.has(canonicalUrl)) {
            continue;
        }
        seenInBatch.add(canonicalUrl);
        userKnownSet.add(canonicalUrl);
        jobsToInsert.push({
            user_id: userId,
            site_id: site.id,
            title: link.title,
            url: canonicalUrl,
            company: site.name,
        });
    }

    let insertedCount = 0;
    if (jobsToInsert.length > 0) {
        const res = await scrapedJobsRepo.createJobsBatch(jobsToInsert);
        insertedCount = Array.isArray(res?.data) ? res.data.length : jobsToInsert.length;
    }

    // Healthy scrape (allLinks.length > 0): never penalize even if 0 links matched user keywords
    const health = evaluateSourceHealth(site, { kind: 'ok', itemCount: allLinks.length }, { sourceType: 'site' });
    await persistSiteHealth(site.id, health.patch);
    onSiteResult?.({
        siteId: site.id,
        siteName: site.name,
        insertedCount,
        status: 'ok',
        autoPaused: false,
        error: null,
    });
    return insertedCount;
};

/**
 * Run a manual search for all enabled sites of a user.
 * Manual search bypasses temporary `next_retry_at` backoff on still-enabled sites
 * while skipping already auto-paused (`enabled = false`) sites.
 * Supports an optional `onProgress` callback for async job polling updates.
 */
const runSearchForUser = async (userId, supabaseClient, { onProgress = null } = {}) => {
    const { data: settings, error: settingsError } = await searchSettingsRepo.findSettings(userId, supabaseClient);
    if (settingsError && settingsError.code !== 'PGRST116') {
        throw new AppError('Failed to load search settings: ' + settingsError.message, 400);
    }
    
    const userSettings = settings || { keywords: [], exclude_keywords: [], last_results: [] };

    const { data: sites, error: sitesError } = await searchSettingsRepo.findAllSites(userId, supabaseClient);
    if (sitesError) {
         throw new AppError('Failed to load search sites: ' + sitesError.message, 400);
    }

    const enabledSites = (sites || []).filter(s => s.enabled);
    if (enabledSites.length === 0) {
        return { message: 'No enabled sites found.', totalFound: 0, sitesScraped: 0, failedSites: 0, autoPausedSites: 0 };
    }

    const cycleCache = new Map();
    const cycleHealth = { jinaOutageCount: 0 };
    const knownUrls = await loadUserKnownUrlSet(userId);
    let totalFound = 0;
    let failedSites = 0;
    let autoPausedSites = 0;

    for (let i = 0; i < enabledSites.length; i++) {
        const site = enabledSites[i];
        onProgress?.({
            step: i + 1,
            totalSteps: enabledSites.length,
            label: `Scraping ${site.name} (${i + 1}/${enabledSites.length})…`,
        });
        const found = await scrapeAndSaveForUser(userId, site, userSettings, {
            cycleCache,
            knownUrls,
            cycleHealth,
            onSiteResult: (r) => {
                if (r.status !== 'ok') failedSites++;
                if (r.autoPaused) autoPausedSites++;
            },
        });
        totalFound += found;
    }
    
    await scrapedJobsRepo.markUserScraped(userId);
    
    // Update last_results with summary
    const runSummary = {
        date: new Date().toISOString(),
        totalFound,
        sitesScraped: enabledSites.length,
        failedSites,
        autoPausedSites,
    };
    
    const lastResults = Array.isArray(userSettings.last_results) ? userSettings.last_results : [];
    const updatedResults = [runSummary, ...lastResults].slice(0, 10); // Keep last 10
    
    await searchSettingsRepo.upsertSettings(userId, settings?.id, { last_results: updatedResults }, supabaseClient);

    return {
        message: 'Search completed successfully.',
        totalFound,
        sitesScraped: enabledSites.length,
        failedSites,
        autoPausedSites,
        summary: runSummary
    };
};

/**
 * Execute manual career search asynchronously and persist final result into `ai_jobs`.
 */
const runSearchForUserAsync = async (userId, jobId, supabaseClient) => {
    const jobService = require('./job.service');
    jobService.setJobProgress(jobId, {
        step: 0,
        totalSteps: 0,
        label: 'Loading enabled career sites…',
    });

    try {
        const result = await runSearchForUser(userId, supabaseClient, {
            onProgress: (progress) => jobService.setJobProgress(jobId, progress),
        });
        await jobService.completeJob(jobId, result, supabaseClient);
    } catch (error) {
        await jobService.failJob(jobId, error?.message || 'Career search failed', supabaseClient);
    }
};

module.exports = {
    runSearchForUser,
    runSearchForUserAsync,
    scrapeAndSaveForUser,
    loadUserKnownUrlSet,
    filterByKeywords,
    normalizeForMatch,
    extractUrlSlugText,
    matchesKeyword
};
