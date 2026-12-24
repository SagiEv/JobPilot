const cron = require('node-cron');
const searchScraperService = require('../services/searchScraper.service');
const scrapedJobsRepo = require('../repositories/scrapedJobs.repository');
const emailLogsRepo = require('../repositories/emailLogs.repository');
const jobService = require('../services/job.service');
const { isSourceDue } = require('../utils/sourceHealth.util');

const CRON_SCHEDULE = '*/30 * * * *'; // Every 30 minutes
const RETENTION_INTERVAL_MS = 24 * 60 * 60 * 1000; // Run DB retention cleanup once per day
const SCRAPED_JOBS_RETENTION_DAYS = Number(process.env.SCRAPED_JOBS_RETENTION_DAYS ?? 30);
const SCRAPED_JOBS_TOMBSTONE_MAX_DAYS = Number(process.env.SCRAPED_JOBS_TOMBSTONE_MAX_DAYS ?? 45);
const EMAIL_LOGS_RETENTION_DAYS = Number(process.env.EMAIL_LOGS_RETENTION_DAYS ?? 90);
const AI_JOBS_RETENTION_DAYS = Number(process.env.AI_JOBS_RETENTION_DAYS ?? 30);

let isRunning = false;
let lastRetentionCleanupAt = 0;

const runDailyRetentionCleanup = async () => {
    const now = Date.now();
    if (now - lastRetentionCleanupAt < RETENTION_INTERVAL_MS) return;
    lastRetentionCleanupAt = now;

    try {
        if (EMAIL_LOGS_RETENTION_DAYS > 0) {
            await emailLogsRepo.deleteOlderThan(EMAIL_LOGS_RETENTION_DAYS);
        }
        if (AI_JOBS_RETENTION_DAYS > 0) {
            await jobService.deleteOlderThan(AI_JOBS_RETENTION_DAYS);
        }
        console.log(
            `🧹 [Retention] Pruned email_logs (>${EMAIL_LOGS_RETENTION_DAYS}d) and ai_jobs (>${AI_JOBS_RETENTION_DAYS}d)`
        );
    } catch (err) {
        console.error('[Retention] Daily cleanup warning:', err.message);
    }
};

const startSearchScrapeCron = () => {
    cron.schedule(CRON_SCHEDULE, async () => {
        if (isRunning) {
            console.log('⏳ [Search Cron] Previous cycle still running, skipping...');
            return;
        }
        
        console.log('🔄 [Search Cron] Starting search scrape cycle...');
        isRunning = true;
        
        try {
            // 1. Bounded DB retention (Option B: 30d unseen cap, 45d tombstone hard cap; bookmarked never pruned)
            await scrapedJobsRepo.deleteStaleUnseenOlderThan(SCRAPED_JOBS_RETENTION_DAYS);
            await scrapedJobsRepo.deleteTombstonesOlderThan(SCRAPED_JOBS_TOMBSTONE_MAX_DAYS);
            await runDailyRetentionCleanup();
            
            // 2. Find users who need scraping
            const users = await scrapedJobsRepo.findUsersDueForScrape();
            const now = new Date();
            
            const dueUsers = users.filter(user => {
                if (user.schedule_frequency === 'Manual only') return false;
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
            });
            
            console.log(`[Search Cron] Found ${dueUsers.length} users due for scrape`);
            
            // Shared per-cycle URL cache & Jina health state so multiple users tracking the same career page
            // trigger only ONE outbound scrape (Jina pacing is coordinated in scraper.util.js).
            const cycleCache = new Map();
            const cycleHealth = { jinaOutageCount: 0 };

            // 3. Process each due user
            for (const user of dueUsers) {
                try {
                    console.log(`[Search Cron] Processing user ${user.user_id}`);
                    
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
                    const knownUrls = await searchScraperService.loadUserKnownUrlSet(user.user_id);
                    let totalFound = 0;

                    for (const site of sitesToScrape) {
                        const found = await searchScraperService.scrapeAndSaveForUser(
                            user.user_id,
                            site,
                            user,
                            { cycleCache, knownUrls, cycleHealth }
                        );
                        totalFound += found;
                    }
                    
                    await scrapedJobsRepo.markUserScraped(user.user_id);
                    console.log(`[Search Cron] Finished user ${user.user_id} - found ${totalFound} jobs`);
                } catch (err) {
                    console.error(`[Search Cron] Error processing user ${user.user_id}:`, err.message);
                }
            }
            
            console.log('✅ [Search Cron] Cycle complete');
        } catch (error) {
            console.error('❌ [Search Cron] Critical failure:', error);
        } finally {
            isRunning = false;
        }
    });
    
    console.log('⏰ [Search Cron] Scheduled (every 30m)');
};

module.exports = { startSearchScrapeCron, runDailyRetentionCleanup };
