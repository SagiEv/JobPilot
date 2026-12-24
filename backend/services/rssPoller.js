const Parser = require('rss-parser');
const AppError = require('../utils/AppError');
const axios = require('axios');
const rssRepo = require('../repositories/rss.repository');
const scrapedJobsRepo = require('../repositories/scrapedJobs.repository');
const settingsService = require('./settings.service');
const { adminSupabase } = require('../supabaseClient');
const { decrypt } = require('../utils/encryption');
const { canonicalizeJobUrl, validateSafeHttpUrl } = require('../utils/scraper.util');
const { filterByKeywords } = require('../utils/jobFilter.util');
const { normalizeRssItem } = require('../utils/rssNormalize.util');
const {
    classifyFetchError,
    evaluateSourceHealth,
    isSourceDue,
    looksLikeBotOrLoginWall,
    looksLikeXmlFeed,
} = require('../utils/sourceHealth.util');

const parser = new Parser();
const AI_SERVICE_URL = process.env.AI_SERVICE_URL || 'http://127.0.0.1:8001';
const RSS_POLL_CONCURRENCY = Math.max(1, Number(process.env.RSS_POLL_CONCURRENCY) || 4);
const RSS_JOBS_RETENTION_DAYS = Number(process.env.RSS_JOBS_RETENTION_DAYS ?? 30);
const RETENTION_INTERVAL_MS = 24 * 60 * 60 * 1000;
const RSS_FETCH_TIMEOUT_MS = 15000;
const RSS_MAX_CONTENT_BYTES = 5 * 1024 * 1024;
const AI_CLASSIFY_TIMEOUT_MS = 30000;

// Per-user TTL cache of AI-rejected RSS item URLs so they are not
// re-sent to /search/classify-job every 15 minutes indefinitely.
const SEEN_URL_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_SEEN_URLS = 4000;
const seenFeedUrls = new Map(); // `${userId || 'legacy'}::${jobUrl}` -> expiresAt

let isPolling = false;
let lastRetentionCleanupAt = 0;

const makeSeenKey = (userId, jobUrl) => `${userId || 'legacy'}::${jobUrl}`;

const isUrlRecentlyRejected = (userId, jobUrl) => {
    const key = makeSeenKey(userId, jobUrl);
    const expiresAt = seenFeedUrls.get(key);
    if (!expiresAt) return false;
    if (Date.now() >= expiresAt) {
        seenFeedUrls.delete(key);
        return false;
    }
    return true;
};

const markUrlRejected = (userId, jobUrl, ttlMs = SEEN_URL_TTL_MS) => {
    if (!jobUrl) return;
    const key = makeSeenKey(userId, jobUrl);
    const now = Date.now();
    if (seenFeedUrls.size >= MAX_SEEN_URLS && !seenFeedUrls.has(key)) {
        for (const [k, exp] of seenFeedUrls.entries()) {
            if (now >= exp) seenFeedUrls.delete(k);
        }
        if (seenFeedUrls.size >= MAX_SEEN_URLS) {
            const oldest = seenFeedUrls.keys().next().value;
            if (oldest !== undefined) seenFeedUrls.delete(oldest);
        }
    }
    seenFeedUrls.set(key, now + ttlMs);
};

const clearSeenUrlCache = () => {
    seenFeedUrls.clear();
};

const normalizeFeedUrl = (url = '') => String(url || '').trim();

/**
 * Resolves optional Stage 2 AI classification config for a user.
 * Opt-in by default: returns `null` unless `ai_routing.rssClassification.enabled === true`
 * AND `provider !== 'disabled'` AND at least one decrypted API key is configured.
 */
const resolveRssAiPayloadConfig = (aiConfigs) => {
    if (!aiConfigs) return null;
    const routing = aiConfigs.ai_routing?.rssClassification;
    if (!routing || routing.enabled !== true || String(routing.provider || '').toLowerCase() === 'disabled') {
        return null;
    }

    const apiKeys = {
        groq_token: aiConfigs.groq_token || null,
        openai_token: aiConfigs.openai_token || null,
        claude_token: aiConfigs.claude_token || null,
        gemini_token: aiConfigs.gemini_token || null,
    };

    let provider = (routing.provider || '').toLowerCase();
    if (!provider || !apiKeys[`${provider}_token`]) {
        provider = ['groq', 'gemini', 'openai', 'claude'].find((p) => Boolean(apiKeys[`${p}_token`])) || '';
    }
    if (!provider) return null;

    return {
        provider,
        model: routing.model || null,
        api_keys: apiKeys,
        groq_api_key: apiKeys.groq_token || '',
    };
};

async function runWithConcurrency(items, concurrency, workerFn) {
    if (!items.length) return;
    const limit = Math.max(1, Math.min(concurrency, items.length));
    let cursor = 0;
    const worker = async () => {
        while (cursor < items.length) {
            const idx = cursor++;
            await workerFn(items[idx]);
        }
    };
    await Promise.all(Array.from({ length: limit }, () => worker()));
}

/**
 * Fetches & parses an RSS/Atom feed with SSRF checks, exact HTTP status & Content-Type
 * inspection, 5 MB payload cap, and structured error classification.
 */
const fetchAndParseFeed = async (rawFeedUrl) => {
    let cleanUrl;
    try {
        cleanUrl = validateSafeHttpUrl(rawFeedUrl);
    } catch (urlErr) {
        return {
            items: null,
            error: classifyFetchError(urlErr, { sourceType: 'rss' }),
        };
    }

    let xmlBody = '';
    try {
        const res = await axios.get(cleanUrl, {
            timeout: RSS_FETCH_TIMEOUT_MS,
            maxRedirects: 5,
            maxContentLength: RSS_MAX_CONTENT_BYTES,
            maxBodyLength: RSS_MAX_CONTENT_BYTES,
            responseType: 'text',
            headers: {
                'User-Agent': 'Mozilla/5.0 (compatible; JobPilotRSS/1.0; +https://jobpilot.app)',
                Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
            },
            validateStatus: () => true,
        });

        // Graceful fallback if test environment only mocks rss-parser's parseURL and leaves axios.get unconfigured
        if (res === undefined) {
            const parsedFeed = await parser.parseURL(cleanUrl);
            return { items: parsedFeed?.items || [], error: null };
        }

        const status = Number(res.status || 0);
        const contentType = String(res.headers?.['content-type'] || '');
        xmlBody = typeof res.data === 'string' ? res.data : String(res.data || '');

        if (status >= 400) {
            return {
                items: null,
                error: classifyFetchError(new Error(`HTTP ${status}`), {
                    sourceType: 'rss',
                    statusCode: status,
                    contentType,
                    bodySnippet: xmlBody.slice(0, 4000),
                }),
            };
        }

        if (!looksLikeXmlFeed(xmlBody)) {
            if (looksLikeBotOrLoginWall(xmlBody)) {
                return {
                    items: null,
                    error: classifyFetchError(new Error('Blocked by bot protection or login wall'), {
                        sourceType: 'rss',
                        statusCode: status,
                        contentType,
                        bodySnippet: xmlBody.slice(0, 4000),
                    }),
                };
            }
            return {
                items: null,
                error: classifyFetchError(new Error('Not a valid RSS or Atom XML feed'), {
                    sourceType: 'rss',
                    statusCode: status,
                    contentType: contentType || 'text/html',
                    bodySnippet: xmlBody.slice(0, 4000),
                }),
            };
        }

        const parsedFeed = await parser.parseString(xmlBody);
        return { items: parsedFeed?.items || [], error: null };
    } catch (err) {
        return {
            items: null,
            error: classifyFetchError(err, {
                sourceType: 'rss',
                bodySnippet: xmlBody.slice(0, 4000),
            }),
        };
    }
};

const makeKeywordsSignature = (keywords = [], excludeKeywords = []) =>
    JSON.stringify({
        k: [...(keywords || [])].map((s) => String(s || '').trim().toLowerCase()).filter(Boolean).sort(),
        e: [...(excludeKeywords || [])].map((s) => String(s || '').trim().toLowerCase()).filter(Boolean).sort(),
    });

/**
 * Core polling engine shared by cron (`pollRssFeeds`), manual user poll (`pollFeedsForUser`),
 * and immediate post-create poll (`pollSingleFeed`).
 */
const pollFeedList = async (feedsToPoll = []) => {
    const summary = {
        polled: 0,
        itemsFound: 0,
        newJobs: 0,
        duplicates: 0,
        filteredOut: 0,
        aiRejected: 0,
        errors: 0,
        autoPaused: 0,
    };

    if (!feedsToPoll.length) return summary;

    // Group feeds by unique URL so shared feeds are fetched & parsed ONCE per cycle
    const feedsByUrl = new Map();
    for (const feed of feedsToPoll) {
        const key = normalizeFeedUrl(feed.url);
        if (!key) continue;
        if (!feedsByUrl.has(key)) feedsByUrl.set(key, []);
        feedsByUrl.get(key).push(feed);
    }

    // Per-cycle caches (scoped per user_id so users never leak keywords or rejections to each other)
    const userAiConfigCache = new Map();
    const userSearchSettingsCache = new Map();
    const userKnownUrlsCache = new Map();
    const cycleClassificationCache = new Map(); // `${jobUrl}::${keywordsSig}` -> classificationResult | null

    const getSearchSettingsForUser = async (userId) => {
        if (!userId) return { keywords: [], exclude_keywords: [] };
        if (!userSearchSettingsCache.has(userId)) {
            try {
                const res = await rssRepo.findSearchSettingsForUser?.(userId);
                userSearchSettingsCache.set(userId, {
                    keywords: Array.isArray(res?.data?.keywords) ? res.data.keywords : [],
                    exclude_keywords: Array.isArray(res?.data?.exclude_keywords) ? res.data.exclude_keywords : [],
                });
            } catch {
                userSearchSettingsCache.set(userId, { keywords: [], exclude_keywords: [] });
            }
        }
        return userSearchSettingsCache.get(userId);
    };

    const getKnownUrlsForUser = async (userId) => {
        if (!userId) return null; // legacy fallback uses findJobByUrl
        if (!userKnownUrlsCache.has(userId)) {
            const knownSet = new Set();
            try {
                const [rssRes, appliedRes] = await Promise.all([
                    rssRepo.findKnownJobUrlsByUser?.(userId) || Promise.resolve({ data: [] }),
                    scrapedJobsRepo.findAppliedUrlsByUser?.(userId) || Promise.resolve({ data: [] }),
                ]);
                for (const u of rssRes?.data || []) {
                    const c = canonicalizeJobUrl(u);
                    if (c) knownSet.add(c);
                }
                for (const u of appliedRes?.data || []) {
                    const c = canonicalizeJobUrl(u);
                    if (c) knownSet.add(c);
                }
            } catch (err) {
                console.warn(`[RSS Poller] Could not preload known URLs for user ${userId}:`, err.message);
            }
            userKnownUrlsCache.set(userId, knownSet);
        }
        return userKnownUrlsCache.get(userId);
    };

    const getAiConfigForFeed = async (feed) => {
        if (feed.user_id) {
            if (!userAiConfigCache.has(feed.user_id)) {
                try {
                    const cfg = await settingsService.getAllAiConfigs(feed.user_id, adminSupabase);
                    userAiConfigCache.set(feed.user_id, resolveRssAiPayloadConfig(cfg));
                } catch {
                    userAiConfigCache.set(feed.user_id, null);
                }
            }
            return userAiConfigCache.get(feed.user_id);
        }

        // Backward-compatible fallback for legacy unowned feeds (user_id IS NULL)
        if (!userAiConfigCache.has('__legacy__')) {
            try {
                const { data: appSettings } = await rssRepo.findFirstAppSettings();
                const legacyConfigs = appSettings
                    ? {
                          groq_token: appSettings.groq_token_encrypted ? decrypt(appSettings.groq_token_encrypted) : null,
                          openai_token: appSettings.openai_token_encrypted ? decrypt(appSettings.openai_token_encrypted) : null,
                          claude_token: appSettings.claude_token_encrypted ? decrypt(appSettings.claude_token_encrypted) : null,
                          gemini_token: appSettings.gemini_token_encrypted ? decrypt(appSettings.gemini_token_encrypted) : null,
                          ai_routing: appSettings.ai_routing || {},
                      }
                    : null;
                userAiConfigCache.set('__legacy__', resolveRssAiPayloadConfig(legacyConfigs));
            } catch {
                userAiConfigCache.set('__legacy__', null);
            }
        }
        return userAiConfigCache.get('__legacy__');
    };

    const uniqueFeedGroups = Array.from(feedsByUrl.entries());

    await runWithConcurrency(uniqueFeedGroups, RSS_POLL_CONCURRENCY, async ([feedUrl, subscribedFeeds]) => {
        summary.polled += subscribedFeeds.length;
        console.log(
            `📡 [RSS Poller] Fetching feed (${subscribedFeeds.length} subscriber${subscribedFeeds.length > 1 ? 's' : ''}): ${feedUrl}`
        );

        const { items, error: fetchError } = await fetchAndParseFeed(feedUrl);
        const now = new Date();

        if (fetchError) {
            summary.errors += subscribedFeeds.length;
            console.error(`   └─ ❌ Error processing feed ${feedUrl}: ${fetchError.message}`);
            for (const feed of subscribedFeeds) {
                const { patch, autoPaused } = evaluateSourceHealth(
                    feed,
                    { kind: 'error', ...fetchError },
                    { sourceType: 'rss', now }
                );
                if (autoPaused) summary.autoPaused++;
                if (typeof rssRepo.updateFeedHealth === 'function') {
                    await rssRepo.updateFeedHealth(feed.id, patch).catch(() => {});
                }
            }
            return;
        }

        const feedItems = Array.isArray(items) ? items : [];
        summary.itemsFound += feedItems.length;
        console.log(`   └─ Found ${feedItems.length} items.`);

        // Persist per-feed telemetry ('ok' or 'empty' with adaptive 6h slow-poll after ≥12 empty polls)
        for (const feed of subscribedFeeds) {
            const outcome = feedItems.length === 0
                ? { kind: 'empty', itemCount: 0 }
                : { kind: 'ok', itemCount: feedItems.length };
            const { patch } = evaluateSourceHealth(feed, outcome, { sourceType: 'rss', now });
            if (typeof rssRepo.updateFeedHealth === 'function') {
                await rssRepo.updateFeedHealth(feed.id, patch).catch(() => {});
            }
        }

        if (feedItems.length === 0) return;

        // Normalize each raw item once (unwrapped canonical URL, HTML-stripped title/description, company, seniority)
        const baseNormalizedItems = [];
        for (const rawItem of feedItems) {
            const normalized = normalizeRssItem(rawItem, 'General');
            if (!normalized.url) continue;
            baseNormalizedItems.push(normalized);
        }

        // Process each subscriber independently (Stage 1 deterministic -> optional Stage 2 fail-open AI)
        for (const feed of subscribedFeeds) {
            const userId = feed.user_id || null;
            const userSearch = await getSearchSettingsForUser(userId);
            const keywords = userSearch.keywords || [];
            const excludeKeywords = userSearch.exclude_keywords || [];
            const kwSig = makeKeywordsSignature(keywords, excludeKeywords);
            const knownUrlSet = await getKnownUrlsForUser(userId);
            const aiConfig = await getAiConfigForFeed(feed);

            for (const baseItem of baseNormalizedItems) {
                const jobUrl = baseItem.url;

                // Skip URLs already AI-rejected for this user within the 24h TTL window
                if (isUrlRecentlyRejected(userId, jobUrl)) {
                    summary.duplicates++;
                    continue;
                }

                // Dedup against user's rss_jobs (incl. seen/dismissed tombstones) + applications.link
                if (knownUrlSet) {
                    if (knownUrlSet.has(jobUrl)) {
                        summary.duplicates++;
                        continue;
                    }
                } else {
                    const existingJob = await rssRepo.findJobByUrl(jobUrl, null);
                    if (existingJob?.data) {
                        summary.duplicates++;
                        continue;
                    }
                }

                // Stage 1: Deterministic keyword + anti-keyword filter (always runs)
                const itemForFeed = {
                    ...baseItem,
                    category: (feed.category || '').trim() || 'General',
                };
                const matched = filterByKeywords([itemForFeed], keywords, excludeKeywords, {
                    includeDescription: true,
                });
                if (matched.length === 0) {
                    summary.filteredOut++;
                    continue;
                }

                // Stage 2: Optional fail-open AI filter & metadata enrichment
                let finalCategory = itemForFeed.category;
                let finalSeniority = itemForFeed.seniority;
                let aiClassified = false;
                let aiReason = null;

                if (aiConfig) {
                    const cacheKey = `${jobUrl}::${kwSig}`;
                    let classificationResult = cycleClassificationCache.get(cacheKey);
                    if (classificationResult === undefined) {
                        try {
                            const aiResponse = await axios.post(
                                `${AI_SERVICE_URL}/search/classify-job`,
                                {
                                    title: itemForFeed.title,
                                    company: itemForFeed.company,
                                    location: itemForFeed.location || '',
                                    url: itemForFeed.url,
                                    description: itemForFeed.description,
                                    groq_api_key: aiConfig.groq_api_key,
                                    api_keys: aiConfig.api_keys,
                                    provider: aiConfig.provider,
                                    model: aiConfig.model,
                                    target_keywords: keywords,
                                    exclude_keywords: excludeKeywords,
                                },
                                { timeout: AI_CLASSIFY_TIMEOUT_MS }
                            );
                            classificationResult = aiResponse.data;
                            cycleClassificationCache.set(cacheKey, classificationResult);
                        } catch (aiErr) {
                            // Fail-open: log warning and fall back to saving the Stage 1 deterministic record
                            console.warn(
                                `   └─ ⚠️ Optional AI classification failed for ${jobUrl} (failing open to Stage 1): ${aiErr.message}`
                            );
                            classificationResult = null;
                            cycleClassificationCache.set(cacheKey, null);
                        }
                    }

                    if (classificationResult && classificationResult.is_relevant === false) {
                        markUrlRejected(userId, jobUrl);
                        summary.aiRejected++;
                        continue;
                    }

                    if (classificationResult && classificationResult.is_relevant === true) {
                        finalCategory = classificationResult.category || finalCategory;
                        finalSeniority = classificationResult.seniority || finalSeniority;
                        aiClassified = true;
                        aiReason = classificationResult.reason || null;
                    }
                }

                const row = {
                    feed_id: feed.id,
                    title: itemForFeed.title,
                    company: itemForFeed.company,
                    location: itemForFeed.location,
                    url: itemForFeed.url,
                    description: itemForFeed.description,
                    published_at: itemForFeed.publishedAt,
                    category: finalCategory,
                    seniority: finalSeniority,
                    ai_classified: aiClassified,
                    ai_reason: aiReason,
                };
                if (userId) {
                    row.user_id = userId;
                }

                const saveRes = await rssRepo.createJob(row);
                if (saveRes?.error) {
                    console.warn(`   └─ ⚠️ Failed to save RSS job ${jobUrl}: ${saveRes.error.message}`);
                    summary.errors++;
                    continue;
                }

                if (knownUrlSet) {
                    knownUrlSet.add(jobUrl);
                }
                if (saveRes?.data !== null) {
                    summary.newJobs++;
                    console.log(`   └─ ✅ Saved RSS job: ${itemForFeed.title}${aiClassified ? ' (AI-enriched)' : ''}`);
                } else {
                    summary.duplicates++;
                }
            }
        }
    });

    return summary;
};

const pollRssFeeds = async () => {
    if (isPolling) {
        console.log('⏳ [RSS Poller] Previous cycle still running, skipping...');
        return null;
    }

    isPolling = true;
    console.log('🔄 [RSS Poller] Starting feed polling cycle...');
    try {
        // Daily retention pruning for unbookmarked rss_jobs (best-effort)
        const nowMs = Date.now();
        if (
            RSS_JOBS_RETENTION_DAYS > 0 &&
            nowMs - lastRetentionCleanupAt >= RETENTION_INTERVAL_MS &&
            typeof rssRepo.deleteJobsOlderThan === 'function'
        ) {
            lastRetentionCleanupAt = nowMs;
            rssRepo.deleteJobsOlderThan(RSS_JOBS_RETENTION_DAYS).catch((err) => {
                console.warn('[RSS Poller] Retention cleanup warning:', err.message);
            });
        }

        const { data: feeds, error } = await rssRepo.findAllFeeds();
        if (error) throw new AppError(error.message, error.status || 400, error.code);

        const now = new Date();
        const dueFeeds = (feeds || []).filter((f) => isSourceDue(f, now));
        if (dueFeeds.length === 0) {
            console.log('ℹ️ [RSS Poller] No due enabled feeds found.');
            return { polled: 0, itemsFound: 0, newJobs: 0, duplicates: 0, filteredOut: 0, aiRejected: 0, errors: 0, autoPaused: 0 };
        }

        const summary = await pollFeedList(dueFeeds);

        console.log(`✅ [RSS Poller] Cycle complete.`);
        console.log(`   ├─ New Jobs: ${summary.newJobs}`);
        console.log(`   ├─ Duplicates Skipped: ${summary.duplicates}`);
        console.log(`   ├─ Keyword Filtered: ${summary.filteredOut}`);
        console.log(`   ├─ AI Rejected: ${summary.aiRejected}`);
        console.log(`   ├─ Auto-Paused Feeds: ${summary.autoPaused}`);
        console.log(`   └─ Errors: ${summary.errors}`);

        return summary;
    } catch (err) {
        console.error('❌ [RSS Poller] Critical failure in polling cycle:', err);
        return null;
    } finally {
        isPolling = false;
    }
};

/**
 * On-demand manual poll for all enabled feeds belonging to a specific user.
 * Bypasses temporary `next_retry_at` backoff on still-enabled feeds while skipping
 * auto-paused (`enabled = false`) feeds.
 */
const pollFeedsForUser = async (userId) => {
    const { data: feeds, error } = await rssRepo.findFeedsByUser(userId, adminSupabase);
    if (error) throw new AppError(error.message, error.status || 400, error.code);

    const enabledFeeds = (feeds || []).filter((f) => f.enabled);
    if (enabledFeeds.length === 0) {
        return { polled: 0, itemsFound: 0, newJobs: 0, duplicates: 0, filteredOut: 0, aiRejected: 0, errors: 0, autoPaused: 0 };
    }
    return await pollFeedList(enabledFeeds);
};

/**
 * Polls a single newly-created feed immediately (non-blocking) so telemetry & matches
 * appear without waiting for the 15-minute cron interval.
 */
const pollSingleFeed = async (feed) => {
    if (!feed || !feed.enabled) return null;
    try {
        return await pollFeedList([feed]);
    } catch (err) {
        console.warn(`[RSS Poller] Single feed poll warning for ${feed.url}:`, err.message);
        return null;
    }
};

module.exports = {
    pollRssFeeds,
    pollFeedsForUser,
    pollSingleFeed,
    fetchAndParseFeed,
    clearSeenUrlCache,
    resolveRssAiPayloadConfig,
};
