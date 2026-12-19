const DEFAULT_TTL_MS = process.env.NODE_ENV === 'test' ? 0 : 120_000; // 2 minutes in runtime, disabled in unit tests unless configured
const MAX_ENTRIES = 500;

let ttlMs = DEFAULT_TTL_MS;
const cache = new Map(); // userId -> { data, expiresAt }
const inFlight = new Map(); // userId -> Promise<object>

const setTtlMs = (nextTtlMs) => {
    ttlMs = Math.max(0, Number(nextTtlMs) || 0);
};

const get = (userId) => {
    if (!userId || ttlMs <= 0) return null;
    const entry = cache.get(userId);
    if (!entry) return null;
    if (Date.now() >= entry.expiresAt) {
        cache.delete(userId);
        return null;
    }
    return entry.data;
};

const set = (userId, data) => {
    if (!userId || ttlMs <= 0) return;
    if (cache.size >= MAX_ENTRIES && !cache.has(userId)) {
        const oldestKey = cache.keys().next().value;
        if (oldestKey !== undefined) cache.delete(oldestKey);
    }
    cache.set(userId, { data, expiresAt: Date.now() + ttlMs });
};

/**
 * Return cached metrics for userId, coalesce concurrent in-flight calls, or compute once.
 */
const getOrCompute = async (userId, computeFn) => {
    const cached = get(userId);
    if (cached !== null) return cached;

    if (userId && inFlight.has(userId)) {
        return inFlight.get(userId);
    }

    const promise = Promise.resolve()
        .then(() => computeFn())
        .then((result) => {
            set(userId, result);
            return result;
        })
        .finally(() => {
            if (userId) inFlight.delete(userId);
        });

    if (userId) {
        inFlight.set(userId, promise);
    }

    return promise;
};

const invalidate = (userId) => {
    if (!userId) return;
    cache.delete(userId);
};

const clear = () => {
    cache.clear();
    inFlight.clear();
};

module.exports = {
    get,
    set,
    getOrCompute,
    invalidate,
    clear,
    setTtlMs,
};
