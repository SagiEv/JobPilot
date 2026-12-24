const axios = require('axios');
const scrapedJobsRepo = require('../repositories/scrapedJobs.repository');
const searchSettingsRepo = require('../repositories/searchSettings.repository');
const { scrapeCareerLinks, normalizeUrlCacheKey, canonicalizeJobUrl } = require('../utils/scraper.util');
const AppError = require('../utils/AppError');

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Normalizes text for flexible role/tech matching (hyphen/underscore/slash -> space).
 */
const normalizeForMatch = (text = '') =>
    String(text)
        .toLowerCase()
        .replace(/[-_/]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

const extractUrlSlugText = (url = '') => {
    try {
        const { pathname } = new URL(url);
        return decodeURIComponent(pathname).replace(/\//g, ' ');
    } catch {
        return '';
    }
};

/**
 * Boundary-aware keyword matcher that handles punctuation/hyphenation variants
 * ("Full Stack" <-> "Full-Stack" <-> "Fullstack", "Node.js" <-> "NodeJS", "C++")
 * while avoiding false positives ("Java" vs "JavaScript", "AI" vs "Maintain", "Intern" vs "Internal").
 */
const matchesKeyword = (haystackRaw, keywordRaw) => {
    const kw = normalizeForMatch(keywordRaw);
    if (!kw) return false;
    const haystack = normalizeForMatch(haystackRaw);
    if (!haystack) return false;

    const startsAlnum = /^[a-z0-9]/.test(kw);
    const endsAlnum = /[a-z0-9]$/.test(kw);
    const pattern = `${startsAlnum ? '(?<![a-z0-9])' : ''}${escapeRegex(kw)}${endsAlnum ? '(?![a-z0-9])' : ''}`;
    if (new RegExp(pattern, 'i').test(haystack)) {
        return true;
    }

    // Multi-word or dotted keyword (e.g. "Full Stack" -> "fullstack", "Node.js" -> "nodejs")
    if (/[\s.]/.test(kw)) {
        const compactKw = kw.replace(/[\s.]+/g, '');
        if (compactKw.length >= 4) {
            const compactPattern = `(?<![a-z0-9])${escapeRegex(compactKw)}(?![a-z0-9])`;
            if (new RegExp(compactPattern, 'i').test(haystack)) {
                return true;
            }
        }
    }

    // Single-word keyword matching hyphenated/underscored/dotted title ("Fullstack" -> "Full-Stack", "NodeJS" -> "Node.js")
    const sepCollapsed = String(haystackRaw).toLowerCase().replace(/[-_.]+/g, '');
    if (new RegExp(pattern, 'i').test(sepCollapsed)) {
        return true;
    }

    return false;
};

/**
 * Filter jobs based on search keywords and exclude keywords.
 */
const filterByKeywords = (jobs, keywords = [], excludeKeywords = []) => {
    const cleanKeywords = (keywords || []).map(k => String(k || '').trim()).filter(Boolean);
    const cleanExcludes = (excludeKeywords || []).map(k => String(k || '').trim()).filter(Boolean);

    return (jobs || []).filter(job => {
        const searchable = [job.title || '', extractUrlSlugText(job.url)].join(' ');

        // Reject if any exclude keyword matches
        if (cleanExcludes.length > 0 && cleanExcludes.some(kw => matchesKeyword(searchable, kw))) {
            return false;
        }

        // Require at least one search keyword match when keywords are configured
        if (cleanKeywords.length > 0) {
            return cleanKeywords.some(kw => matchesKeyword(searchable, kw));
        }

        // No keywords = include everything
        return true;
    });
};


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

/**
 * Scrape a specific site for a user, filter, and save to DB.
 * When `cycleCache` (Map<normalizedUrl, links[]>) is provided by the cron job,
 * shared career URLs tracked by multiple users are scraped once per cycle and
 * filtered per user's keywords in memory.
 */
const scrapeAndSaveForUser = async (userId, site, settings = {}, { cycleCache = null, knownUrls = null } = {}) => {
    const cacheKey = normalizeUrlCacheKey(site.url);
    let allLinks;
    let fromCache = false;

    if (cycleCache && cycleCache.has(cacheKey)) {
        allLinks = cycleCache.get(cacheKey);
        fromCache = true;
        console.log(`[Scraper] Reusing cached links for ${site.name} (user ${userId})`);
    } else {
        console.log(`[Scraper] Scraping site ${site.name} for user ${userId}`);
        const scraped = await scrapeCareerLinks(site.url);
        allLinks = scraped?.links || [];
        if (cycleCache) {
            cycleCache.set(cacheKey, allLinks);
        }
    }

    if (!allLinks || allLinks.length === 0) {
        console.log(`[Scraper] No links found for ${site.name}`);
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

    await scrapedJobsRepo.markSiteScraped(site.id);
    return insertedCount;
};

/**
 * Run a manual search for all enabled sites of a user.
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
        return { message: 'No enabled sites found.', totalFound: 0, sitesScraped: 0 };
    }

    const cycleCache = new Map();
    const knownUrls = await loadUserKnownUrlSet(userId);
    let totalFound = 0;
    for (let i = 0; i < enabledSites.length; i++) {
        const site = enabledSites[i];
        onProgress?.({
            step: i + 1,
            totalSteps: enabledSites.length,
            label: `Scraping ${site.name} (${i + 1}/${enabledSites.length})…`,
        });
        const found = await scrapeAndSaveForUser(userId, site, userSettings, { cycleCache, knownUrls });
        totalFound += found;
    }
    
    await scrapedJobsRepo.markUserScraped(userId);
    
    // Update last_results with summary
    const runSummary = {
        date: new Date().toISOString(),
        totalFound,
        sitesScraped: enabledSites.length
    };
    
    const lastResults = Array.isArray(userSettings.last_results) ? userSettings.last_results : [];
    const updatedResults = [runSummary, ...lastResults].slice(0, 10); // Keep last 10
    
    await searchSettingsRepo.upsertSettings(userId, settings?.id, { last_results: updatedResults }, supabaseClient);

    return {
        message: 'Search completed successfully.',
        totalFound,
        sitesScraped: enabledSites.length,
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
    matchesKeyword
};
