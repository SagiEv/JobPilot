'use strict';

const cron = require('node-cron');
const { theworkerAdapter } = require('../utils/recon/theworkerAdapter');

// Weekly refresh: Sunday at 03:00 server time
const CRON_SCHEDULE = '0 3 * * 0';

let isRunning = false;

const runCatalogRefreshCycle = async () => {
    if (isRunning) {
        console.log('⏳ [Recon Catalog Cron] Previous refresh still running, skipping...');
        return null;
    }

    isRunning = true;
    try {
        console.log('🔄 [Recon Catalog Cron] Refreshing TheWorker company catalog...');
        const result = await theworkerAdapter.refreshCatalog({ force: true });
        console.log(`✅ [Recon Catalog Cron] Refreshed ${result.count} companies`);
        return result;
    } catch (error) {
        console.error('❌ [Recon Catalog Cron] Refresh failed (keeping last-known-good cache):', error.message);
        return null;
    } finally {
        isRunning = false;
    }
};

const startReconCatalogCron = () => {
    cron.schedule(CRON_SCHEDULE, () => {
        runCatalogRefreshCycle();
    });
    console.log('⏰ [Recon Catalog Cron] Scheduled (weekly, Sunday 03:00)');
};

module.exports = {
    startReconCatalogCron,
    runCatalogRefreshCycle,
};
