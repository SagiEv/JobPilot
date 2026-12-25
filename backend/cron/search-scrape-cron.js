const cron = require('node-cron');
const searchScraperService = require('../services/searchScraper.service');

const CRON_SCHEDULE = '*/30 * * * *'; // Every 30 minutes

let isRunning = false;

const startSearchScrapeCron = () => {
    cron.schedule(CRON_SCHEDULE, async () => {
        if (isRunning) {
            console.log('⏳ [Search Cron] Previous cycle still running, skipping...');
            return;
        }

        console.log('🔄 [Search Cron] Starting search scrape cycle...');
        isRunning = true;

        try {
            await searchScraperService.runScheduledScrapeCycle();
            console.log('✅ [Search Cron] Cycle complete');
        } catch (error) {
            console.error('❌ [Search Cron] Critical failure:', error);
        } finally {
            isRunning = false;
        }
    });

    console.log('⏰ [Search Cron] Scheduled (every 30m)');
};

module.exports = {
    startSearchScrapeCron,
    runDailyRetentionCleanup: searchScraperService.runDailyRetentionCleanup,
};
