const Parser = require('rss-parser');
const AppError = require('../utils/AppError');
const axios = require('axios');
const rssRepo = require('../repositories/rss.repository');
const { decrypt } = require('../utils/encryption');

const parser = new Parser();
const AI_SERVICE_URL = process.env.AI_SERVICE_URL || 'http://127.0.0.1:8001';

// In-memory TTL cache of AI-rejected or failed RSS item URLs so they are not
// re-sent to /search/classify-job every 15 minutes indefinitely.
const SEEN_URL_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_SEEN_URLS = 2000;
const seenFeedUrls = new Map(); // url -> expiresAt

let isPolling = false;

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

const pollRssFeeds = async () => {
    if (isPolling) {
        console.log('⏳ [RSS Poller] Previous cycle still running, skipping...');
        return;
    }

    isPolling = true;
    console.log('🔄 [RSS Poller] Starting feed polling cycle...');
    try {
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

        // Lazily load Groq key once per cycle (instead of N+1 per RSS item)
        let groqKeyLoaded = false;
        let cachedGroqApiKey = '';
        const getCycleGroqKey = async () => {
            if (!groqKeyLoaded) {
                groqKeyLoaded = true;
                const { data: appSettings } = await rssRepo.findFirstAppSettings();
                const decrypted = appSettings?.groq_token_encrypted
                    ? decrypt(appSettings.groq_token_encrypted)
                    : null;
                if (!decrypted) {
                    console.warn('⚠️ groq_token_encrypted is missing in app_settings table! AI classification will fail.');
                }
                cachedGroqApiKey = decrypted || '';
            }
            return cachedGroqApiKey;
        };

        for (const feed of enabledFeeds) {
            console.log(`📡 [RSS Poller] Fetching feed: ${feed.url}`);
            try {
                const parsedFeed = await parser.parseURL(feed.url);
                console.log(`   └─ Found ${parsedFeed.items.length} items.`);

                for (const item of parsedFeed.items) {
                    const jobUrl = item.link || item.guid;
                    if (!jobUrl) continue;

                    // Skip URLs already rejected or failed within the TTL window
                    if (isUrlRecentlyHandled(jobUrl)) {
                        totalDuplicates++;
                        continue;
                    }

                    // Deduplication check against saved jobs in DB
                    const existingJob = await rssRepo.findJobByUrl(jobUrl);
                    if (existingJob.data) {
                        totalDuplicates++;
                        continue;
                    }

                    // Normalize job payload
                    const normalizedJob = {
                        title: item.title || 'Unknown Title',
                        company: 'Google Alert Source', // Google Alerts doesn't easily expose company cleanly in XML without parsing title
                        location: 'Israel', 
                        url: jobUrl,
                        description: item.contentSnippet || item.content || item.summary || '',
                        publishedAt: item.pubDate ? new Date(item.pubDate).toISOString() : new Date().toISOString(),
                    };

                    // Try extracting company from title (e.g. "Software Engineer - Google")
                    const titleParts = normalizedJob.title.split(' - ');
                    if (titleParts.length > 1) {
                        normalizedJob.company = titleParts[titleParts.length - 1].trim();
                        normalizedJob.title = titleParts.slice(0, -1).join(' - ').trim();
                    }

                    normalizedJob.groq_api_key = await getCycleGroqKey();

                    // Send to AI for classification
                    let classificationResult;
                    try {
                        const aiResponse = await axios.post(`${AI_SERVICE_URL}/search/classify-job`, normalizedJob, { timeout: 10000 });
                        classificationResult = aiResponse.data;
                    } catch (aiErr) {
                        console.warn(`   └─ ⚠️ AI Classification failed for ${jobUrl}: ${aiErr.message}`);
                        // Cache failed item to prevent hammering AI every 15m on broken/unparseable entries
                        markUrlHandled(jobUrl);
                        totalErrors++;
                        continue;
                    }

                    if (classificationResult && classificationResult.is_relevant) {
                        // Save the job
                        await rssRepo.createJob({
                            feed_id: feed.id,
                            title: normalizedJob.title,
                            company: normalizedJob.company,
                            location: normalizedJob.location,
                            url: normalizedJob.url,
                            description: normalizedJob.description,
                            published_at: normalizedJob.publishedAt,
                            category: classificationResult.category || 'Software Engineering',
                            seniority: classificationResult.seniority || 'Junior'
                        });
                        totalNewJobs++;
                        console.log(`   └─ ✅ Saved relevant job: ${normalizedJob.title}`);
                    } else {
                        markUrlHandled(jobUrl);
                        totalRejected++;
                    }
                }
            } catch (err) {
                console.error(`   └─ ❌ Error processing feed ${feed.url}: ${err.message}`);
                totalErrors++;
            }
        }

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
};
