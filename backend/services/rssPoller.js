const Parser = require('rss-parser');
const AppError = require('../utils/AppError');
const axios = require('axios');
const rssRepo = require('../repositories/rss.repository');
const settingsService = require('./settings.service');
const { adminSupabase } = require('../supabaseClient');
const { decrypt } = require('../utils/encryption');
const { canonicalizeJobUrl } = require('../utils/scraper.util');

const parser = new Parser();
const AI_SERVICE_URL = process.env.AI_SERVICE_URL || 'http://127.0.0.1:8001';
const RSS_POLL_CONCURRENCY = Math.max(1, Number(process.env.RSS_POLL_CONCURRENCY) || 4);
const RSS_JOBS_RETENTION_DAYS = Number(process.env.RSS_JOBS_RETENTION_DAYS ?? 30);
const RETENTION_INTERVAL_MS = 24 * 60 * 60 * 1000;

// In-memory TTL cache of AI-rejected or failed RSS item URLs so they are not
// re-sent to /search/classify-job every 15 minutes indefinitely.
const SEEN_URL_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_SEEN_URLS = 2000;
const seenFeedUrls = new Map(); // url -> expiresAt

let isPolling = false;
let lastRetentionCleanupAt = 0;

const isUrlRecentlyHandled = (url) => {
    const expiresAt = seenFeedUrls.get(url);
    if (!expiresAt) return false;
    if (Date.now() >= expiresAt) {
        seenFeedUrls.delete(url);
        return false;
    }
    return true;
};

const markUrlHandled = (url, ttlMs = SEEN_URL_TTL_MS) => {
    if (!url) return;
    const now = Date.now();
    if (seenFeedUrls.size >= MAX_SEEN_URLS && !seenFeedUrls.has(url)) {
        for (const [k, exp] of seenFeedUrls.entries()) {
            if (now >= exp) seenFeedUrls.delete(k);
        }
        if (seenFeedUrls.size >= MAX_SEEN_URLS) {
            const oldest = seenFeedUrls.keys().next().value;
            if (oldest !== undefined) seenFeedUrls.delete(oldest);
        }
    }
    seenFeedUrls.set(url, now + ttlMs);
};

const clearSeenUrlCache = () => {
    seenFeedUrls.clear();
};

const normalizeFeedUrl = (url = '') => String(url || '').trim();

const resolveRssAiPayloadConfig = (aiConfigs) => {
    if (!aiConfigs) return null;
    const apiKeys = {
        groq_token: aiConfigs.groq_token || null,
        openai_token: aiConfigs.openai_token || null,
        claude_token: aiConfigs.claude_token || null,
        gemini_token: aiConfigs.gemini_token || null,
    };

    const routing = aiConfigs.ai_routing?.rssClassification || {};
    if (routing.enabled === false) return null;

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

const pollRssFeeds = async () => {
    if (isPolling) {
        console.log('⏳ [RSS Poller] Previous cycle still running, skipping...');
        return;
    }

    isPolling = true;
    console.log('🔄 [RSS Poller] Starting feed polling cycle...');
    try {
        // Daily retention pruning for rss_jobs (best-effort)
        const now = Date.now();
        if (
            RSS_JOBS_RETENTION_DAYS > 0 &&
            now - lastRetentionCleanupAt >= RETENTION_INTERVAL_MS &&
            typeof rssRepo.deleteJobsOlderThan === 'function'
        ) {
            lastRetentionCleanupAt = now;
            rssRepo.deleteJobsOlderThan(RSS_JOBS_RETENTION_DAYS).catch((err) => {
                console.warn('[RSS Poller] Retention cleanup warning:', err.message);
            });
        }

        const { data: feeds, error } = await rssRepo.findAllFeeds();
        if (error) throw new AppError(error.message, error.status || 400, error.code);

        const enabledFeeds = (feeds || []).filter(f => f.enabled);
        if (enabledFeeds.length === 0) {
            console.log('ℹ️ [RSS Poller] No enabled feeds found.');
            return;
        }

        let totalNewJobs = 0;
        let totalDuplicates = 0;
        let totalRejected = 0;
        let totalErrors = 0;

        // Group enabled feeds by unique URL so shared feeds are fetched & parsed ONCE per cycle
        const feedsByUrl = new Map();
        for (const feed of enabledFeeds) {
            const key = normalizeFeedUrl(feed.url);
            if (!key) continue;
            if (!feedsByUrl.has(key)) feedsByUrl.set(key, []);
            feedsByUrl.get(key).push(feed);
        }

        // Per-cycle caches: user AI configs + shared job-URL AI classification results
        const userAiConfigCache = new Map();
        const cycleClassificationCache = new Map(); // jobUrl -> classificationResult | null
        let legacyFallbackLoaded = false;
        let legacyFallbackConfig = null;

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
            if (!legacyFallbackLoaded) {
                legacyFallbackLoaded = true;
                const { data: appSettings } = await rssRepo.findFirstAppSettings();
                const decrypted = appSettings?.groq_token_encrypted
                    ? decrypt(appSettings.groq_token_encrypted)
                    : null;
                if (!decrypted) {
                    console.warn('⚠️ groq_token_encrypted is missing in app_settings table! AI classification will fail.');
                }
                legacyFallbackConfig = {
                    provider: 'groq',
                    model: null,
                    api_keys: { groq_token: decrypted || '' },
                    groq_api_key: decrypted || '',
                };
            }
            return legacyFallbackConfig;
        };

        const uniqueFeedGroups = Array.from(feedsByUrl.entries());

        await runWithConcurrency(uniqueFeedGroups, RSS_POLL_CONCURRENCY, async ([feedUrl, subscribedFeeds]) => {
            console.log(`📡 [RSS Poller] Fetching feed (${subscribedFeeds.length} subscriber${subscribedFeeds.length > 1 ? 's' : ''}): ${feedUrl}`);
            try {
                const parsedFeed = await parser.parseURL(feedUrl);
                console.log(`   └─ Found ${parsedFeed.items.length} items.`);

                for (const item of parsedFeed.items) {
                    const rawJobUrl = item.link || item.guid;
                    const jobUrl = canonicalizeJobUrl(rawJobUrl);
                    if (!jobUrl) continue;

                    // Skip URLs already rejected or failed within the TTL window
                    if (isUrlRecentlyHandled(jobUrl)) {
                        totalDuplicates += subscribedFeeds.length;
                        continue;
                    }

                    // Determine which subscribers don't already have this job URL saved
                    const pendingSubscribers = [];
                    for (const feed of subscribedFeeds) {
                        const existingJob = await rssRepo.findJobByUrl(jobUrl, feed.user_id || null);
                        if (existingJob?.data) {
                            totalDuplicates++;
                        } else {
                            pendingSubscribers.push(feed);
                        }
                    }
                    if (pendingSubscribers.length === 0) continue;

                    // Normalize job payload once for all subscribers
                    const normalizedJob = {
                        title: item.title || 'Unknown Title',
                        company: 'Google Alert Source',
                        location: 'Israel',
                        url: jobUrl,
                        description: item.contentSnippet || item.content || item.summary || '',
                        publishedAt: item.pubDate ? new Date(item.pubDate).toISOString() : new Date().toISOString(),
                    };

                    const titleParts = normalizedJob.title.split(' - ');
                    if (titleParts.length > 1) {
                        normalizedJob.company = titleParts[titleParts.length - 1].trim();
                        normalizedJob.title = titleParts.slice(0, -1).join(' - ').trim();
                    }

                    // Classify once per unique job URL across all subscribers using the first available subscriber's AI config
                    let classificationResult = cycleClassificationCache.get(jobUrl);
                    if (classificationResult === undefined) {
                        let aiConfig = null;
                        for (const feed of pendingSubscribers) {
                            aiConfig = await getAiConfigForFeed(feed);
                            if (aiConfig) break;
                        }
                        if (!aiConfig) {
                            continue;
                        }

                        try {
                            const aiResponse = await axios.post(
                                `${AI_SERVICE_URL}/search/classify-job`,
                                {
                                    ...normalizedJob,
                                    groq_api_key: aiConfig.groq_api_key,
                                    api_keys: aiConfig.api_keys,
                                    provider: aiConfig.provider,
                                    model: aiConfig.model,
                                },
                                { timeout: 10000 }
                            );
                            classificationResult = aiResponse.data;
                            cycleClassificationCache.set(jobUrl, classificationResult);
                        } catch (aiErr) {
                            console.warn(`   └─ ⚠️ AI Classification failed for ${jobUrl}: ${aiErr.message}`);
                            markUrlHandled(jobUrl);
                            cycleClassificationCache.set(jobUrl, null);
                            totalErrors++;
                            continue;
                        }
                    }

                    if (classificationResult && classificationResult.is_relevant) {
                        for (const feed of pendingSubscribers) {
                            const row = {
                                feed_id: feed.id,
                                title: normalizedJob.title,
                                company: normalizedJob.company,
                                location: normalizedJob.location,
                                url: normalizedJob.url,
                                description: normalizedJob.description,
                                published_at: normalizedJob.publishedAt,
                                category: classificationResult.category || 'Software Engineering',
                                seniority: classificationResult.seniority || 'Junior',
                            };
                            if (feed.user_id) {
                                row.user_id = feed.user_id;
                            }
                            await rssRepo.createJob(row);
                            totalNewJobs++;
                        }
                        console.log(`   └─ ✅ Saved relevant job: ${normalizedJob.title}`);
                    } else if (classificationResult !== null) {
                        markUrlHandled(jobUrl);
                        totalRejected++;
                    }
                }
            } catch (err) {
                console.error(`   └─ ❌ Error processing feed ${feedUrl}: ${err.message}`);
                totalErrors++;
            }
        });

        console.log(`✅ [RSS Poller] Cycle complete.`);
        console.log(`   ├─ New Jobs: ${totalNewJobs}`);
        console.log(`   ├─ Duplicates Skipped: ${totalDuplicates}`);
        console.log(`   ├─ AI Rejected: ${totalRejected}`);
        console.log(`   └─ Errors: ${totalErrors}`);

    } catch (err) {
        console.error('❌ [RSS Poller] Critical failure in polling cycle:', err);
    } finally {
        isPolling = false;
    }
};

module.exports = {
    pollRssFeeds,
    clearSeenUrlCache,
    resolveRssAiPayloadConfig,
};
