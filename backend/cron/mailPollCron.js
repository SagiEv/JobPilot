const { pollAllUsers } = require('../services/mailPoller.service');

const POLL_CYCLE_MS = 5 * 60 * 1000; // Check every 5 minutes which users need polling

let intervalId = null;
let isRunning = false;

async function runPollCycle(label = 'Poll cycle') {
    if (isRunning) {
        console.log('[MAIL CRON] Previous poll cycle still running, skipping...');
        return false;
    }
    isRunning = true;
    try {
        await pollAllUsers();
        return true;
    } catch (err) {
        console.error(`[MAIL CRON] ${label} error:`, err.message);
        return false;
    } finally {
        isRunning = false;
    }
}

function startMailPolling() {
    if (intervalId) return; // Already running

    console.log('[MAIL CRON] Mail polling started (cycle: every 5 min)');

    // Run once immediately on startup (delayed 10s to let the server boot)
    setTimeout(() => {
        runPollCycle('Initial poll');
    }, 10000);

    // Then run on interval
    intervalId = setInterval(() => {
        runPollCycle('Poll cycle');
    }, POLL_CYCLE_MS);
}

function stopMailPolling() {
    if (intervalId) {
        clearInterval(intervalId);
        intervalId = null;
        console.log('[MAIL CRON] Mail polling stopped');
    }
}

module.exports = { startMailPolling, stopMailPolling, runPollCycle };
