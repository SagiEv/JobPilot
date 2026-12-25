'use strict';

/**
 * Bounded async worker pool to process items concurrently without unbounded socket/RAM growth.
 */
async function runWithConcurrency(items, concurrency, workerFn) {
    if (!Array.isArray(items) || items.length === 0) return;
    const limit = Math.max(1, Math.min(concurrency, items.length));
    let cursor = 0;

    const runWorker = async () => {
        while (cursor < items.length) {
            const idx = cursor++;
            await workerFn(items[idx], idx);
        }
    };

    await Promise.all(Array.from({ length: limit }, () => runWorker()));
}

module.exports = {
    runWithConcurrency,
};
