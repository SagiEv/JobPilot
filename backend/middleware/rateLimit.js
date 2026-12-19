'use strict';

const DEFAULT_WINDOW_MS = 15 * 60 * 1000;
const DEFAULT_MAX_REQUESTS = 5;
const DEFAULT_MESSAGE = 'Too many requests. Please wait a few minutes and try again.';

const getClientIp = (req) => {
    return req.ip || req.socket?.remoteAddress || 'unknown';
};

const createRateLimiter = ({
    windowMs = DEFAULT_WINDOW_MS,
    max = DEFAULT_MAX_REQUESTS,
    message = DEFAULT_MESSAGE,
    keyGenerator = (req) => getClientIp(req),
} = {}) => {
    const hits = new Map();

    const cleanupInterval = setInterval(() => {
        const now = Date.now();
        for (const [key, entry] of hits.entries()) {
            if (entry.resetAt <= now) {
                hits.delete(key);
            }
        }
    }, Math.min(windowMs, 5 * 60 * 1000));

    if (typeof cleanupInterval.unref === 'function') {
        cleanupInterval.unref();
    }

    const middleware = (req, res, next) => {
        const now = Date.now();
        const key = String(keyGenerator(req) || getClientIp(req));
        let entry = hits.get(key);

        if (!entry || entry.resetAt <= now) {
            entry = { count: 0, resetAt: now + windowMs };
            hits.set(key, entry);
        }

        entry.count += 1;

        if (entry.count > max) {
            const retryAfterSeconds = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
            res.set('Retry-After', String(retryAfterSeconds));
            return res.status(429).json({
                status: 'error',
                error: message,
                message,
            });
        }

        return next();
    };

    middleware.reset = () => hits.clear();
    middleware.destroy = () => {
        clearInterval(cleanupInterval);
        hits.clear();
    };

    return middleware;
};

module.exports = { createRateLimiter, getClientIp };
