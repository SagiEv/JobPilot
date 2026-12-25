'use strict';

// Shared in-process Jina AI Reader pacer (~17.6 RPM) with priority lane so interactive
// job-link fetches take precedence over background career-site scraping on the same OCI IP.
let jinaMinIntervalMs =
    process.env.NODE_ENV === 'test'
        ? 0
        : Math.max(0, Number(process.env.JINA_MIN_INTERVAL_MS) || 3400);
let jinaLastRequestAt = 0;
let jinaDraining = false;
const jinaHighPriorityQueue = [];
const jinaNormalPriorityQueue = [];

const configureJinaPacer = ({ minIntervalMs } = {}) => {
    if (minIntervalMs !== undefined) {
        jinaMinIntervalMs = Math.max(0, Number(minIntervalMs) || 0);
    }
    jinaLastRequestAt = 0;
};

const drainJinaQueue = async () => {
    if (jinaDraining) return;
    jinaDraining = true;
    try {
        while (jinaHighPriorityQueue.length > 0 || jinaNormalPriorityQueue.length > 0) {
            const next =
                jinaHighPriorityQueue.length > 0
                    ? jinaHighPriorityQueue.shift()
                    : jinaNormalPriorityQueue.shift();

            if (jinaMinIntervalMs > 0) {
                const waitMs = jinaLastRequestAt + jinaMinIntervalMs - Date.now();
                if (waitMs > 0) {
                    await new Promise((r) => setTimeout(r, waitMs));
                }
            }
            jinaLastRequestAt = Date.now();

            try {
                const result = await next.fn();
                next.resolve(result);
            } catch (err) {
                next.reject(err);
            }
        }
    } finally {
        jinaDraining = false;
    }
};

const scheduleJinaRequest = (fn, { priority = 'normal' } = {}) => {
    return new Promise((resolve, reject) => {
        const queue = priority === 'high' ? jinaHighPriorityQueue : jinaNormalPriorityQueue;
        queue.push({ fn, resolve, reject });
        drainJinaQueue();
    });
};

const buildJinaHeaders = (extraHeaders = {}) => {
    const headers = { ...extraHeaders };
    if (process.env.JINA_API_KEY && process.env.JINA_API_KEY.trim()) {
        headers.Authorization = `Bearer ${process.env.JINA_API_KEY.trim()}`;
    }
    return headers;
};

module.exports = {
    configureJinaPacer,
    scheduleJinaRequest,
    buildJinaHeaders,
};
