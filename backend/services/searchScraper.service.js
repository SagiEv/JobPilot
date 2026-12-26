const scrapedJobsRepo = require('../repositories/scrapedJobs.repository');
const searchSettingsRepo = require('../repositories/searchSettings.repository');
const emailLogsRepo = require('../repositories/emailLogs.repository');
const { scrapeCareerLinks, normalizeUrlCacheKey, canonicalizeJobUrl } = require('../utils/scraper.util');
const {
    normalizeForMatch,
    extractUrlSlugText,
    matchesKeyword,
    filterByKeywords,
} = require('../utils/jobFilter.util');
const { evaluateSourceHealth, isSourceDue } = require('../utils/sourceHealth.util');
const AppError = require('../utils/AppError');
const logger = require('../utils/logger');

const RETENTION_INTERVAL_MS = 24 * 60 * 60 * 1000;
const SCRAPED_JOBS_RETENTION_DAYS = Number(process.env.SCRAPED_JOBS_RETENTION_DAYS ?? 30);
const SCRAPED_JOBS_TOMBSTONE_MAX_DAYS = Number(process.env.SCRAPED_JOBS_TOMBSTONE_MAX_DAYS ?? 45);
const EMAIL_LOGS_RETENTION_DAYS = Number(process.env.EMAIL_LOGS_RETENTION_DAYS ?? 90);
const AI_JOBS_RETENTION_DAYS = Number(process.env.AI_JOBS_RETENTION_DAYS ?? 30);

let lastRetentionCleanupAt = 0;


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
        logger.warn({ userId, err: err.message }, '[Scraper] Could not preload known URLs for user');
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
        logger.info({ userId, siteName: site.name }, '[Scraper] Reusing cached links');
    } else {
        logger.info({ userId, siteName: site.name }, '[Scraper] Scraping site');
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
        logger.info({
            userId,
            siteName: site.name,
            url: site.url,
            status: health.patch.last_status,
            consecutiveFailures: health.patch.consecutive_failures,
            nextRetryAt: health.patch.next_retry_at,
            autoPaused: health.autoPaused,
            error: health.patch.last_error,
        }, '[Scraper] No links found');
        return 0;
    }

    // Option B: Prune unbookmarked seen/dismissed tombstones for jobs that are no longer
    // on the live career page (only runs when allLinks.length > 0 so failed scrapes never wipe tombstones).
    const allLiveCanonicalUrls = [...new Set(allLinks.map((l) => canonicalizeJobUrl(l.url)).filter(Boolean))];
    if (allLiveCanonicalUrls.length > 0 && typeof scrapedJobsRepo.pruneClosedTombstones === 'function') {
        try {
            await scrapedJobsRepo.pruneClosedTombstones(userId, site.id, allLiveCanonicalUrls);
        } catch (pruneErr) {
            logger.warn({ userId, siteName: site.name, err: pruneErr.message }, '[Scraper] Closed tombstone prune warning');
        }
    }

    const keywords = settings.keywords || [];
    const excludeKeywords = settings.exclude_keywords || settings.excludeKeywords || [];

    const filteredLinks = filterByKeywords(allLinks, keywords, excludeKeywords);
    logger.info({ userId, siteName: site.name, totalLinks: allLinks.length, filteredLinks: filteredLinks.length, fromCache }, '[Scraper] Filtered career links');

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

const runDailyRetentionCleanup = async () => {
    const now = Date.now();
    if (now - lastRetentionCleanupAt < RETENTION_INTERVAL_MS) return;
    lastRetentionCleanupAt = now;

    try {
        if (EMAIL_LOGS_RETENTION_DAYS > 0) {
            await emailLogsRepo.deleteOlderThan(EMAIL_LOGS_RETENTION_DAYS);
        }
        if (AI_JOBS_RETENTION_DAYS > 0) {
            const jobService = require('./job.service');
            await jobService.deleteOlderThan(AI_JOBS_RETENTION_DAYS);
        }
        logger.info({ emailLogsRetentionDays: EMAIL_LOGS_RETENTION_DAYS, aiJobsRetentionDays: AI_JOBS_RETENTION_DAYS }, '[Retention] Pruned email_logs and ai_jobs');
    } catch (err) {
        logger.error({ err: err.message }, '[Retention] Daily cleanup warning');
    }
};

const isUserDueForScrape = (user, now = new Date()) => {
    if (!user || user.schedule_frequency === 'Manual only') return false;
    if (!user.last_scraped_at) return true;

    const last = new Date(user.last_scraped_at);
    const diffDays = (now - last) / (1000 * 60 * 60 * 24);

    switch (user.schedule_frequency) {
        case 'daily': return diffDays >= 1;
        case 'weekly': return diffDays >= 7;
        case '2 weeks': return diffDays >= 14;
        case 'monthly': return diffDays >= 30;
        default: return false;
    }
};

/**
 * Scheduled background cycle: runs bounded DB retention cleanup and scrapes due career sites
 * across all due users using a shared per-cycle URL cache.
 */
const runScheduledScrapeCycle = async () => {
    // 1. Bounded DB retention (30d unseen cap, 45d tombstone hard cap; bookmarked never pruned)
    await scrapedJobsRepo.deleteStaleUnseenOlderThan(SCRAPED_JOBS_RETENTION_DAYS);
    await scrapedJobsRepo.deleteTombstonesOlderThan(SCRAPED_JOBS_TOMBSTONE_MAX_DAYS);
    await runDailyRetentionCleanup();

    // 2. Find users who need scraping
    const users = await scrapedJobsRepo.findUsersDueForScrape();
    const now = new Date();
    const dueUsers = (users || []).filter((user) => isUserDueForScrape(user, now));

    logger.info({ dueUsers: dueUsers.length }, '[Search Cron] Found users due for scrape');

    // Shared per-cycle URL cache & Jina health state so multiple users tracking the same career page
    // trigger only ONE outbound scrape (Jina pacing is coordinated in scraper.util.js).
    const cycleCache = new Map();
    const cycleHealth = { jinaOutageCount: 0 };

    // 3. Process each due user
    for (const user of dueUsers) {
        try {
            logger.info({ userId: user.user_id }, '[Search Cron] Processing user');

            const sites = await scrapedJobsRepo.findEnabledSites(user.user_id);
            const dueSites = (sites || [])
                .filter((site) => isSourceDue(site, now))
                .sort((a, b) => {
                    const tsA = a.last_scraped_at ? new Date(a.last_scraped_at).getTime() : 0;
                    const tsB = b.last_scraped_at ? new Date(b.last_scraped_at).getTime() : 0;
                    return tsA - tsB;
                });
            if (!dueSites.length) continue;

            // Cap at 10 due sites per cycle (backed-off/paused sites never starve healthy ones)
            const sitesToScrape = dueSites.slice(0, 10);
            const knownUrls = await loadUserKnownUrlSet(user.user_id);
            let totalFound = 0;

            for (const site of sitesToScrape) {
                const found = await scrapeAndSaveForUser(
                    user.user_id,
                    site,
                    user,
                    { cycleCache, knownUrls, cycleHealth }
                );
                totalFound += found;
            }

            await scrapedJobsRepo.markUserScraped(user.user_id);
            logger.info({ userId: user.user_id, totalFound }, '[Search Cron] Finished user');
        } catch (err) {
            logger.error({ userId: user.user_id, err: err.message }, '[Search Cron] Error processing user');
        }
    }
};

module.exports = {
    runSearchForUser,
    runSearchForUserAsync,
    runScheduledScrapeCycle,
    runDailyRetentionCleanup,
    isUserDueForScrape,
    scrapeAndSaveForUser,
    loadUserKnownUrlSet,
    filterByKeywords,
    normalizeForMatch,
    extractUrlSlugText,
    matchesKeyword
};
