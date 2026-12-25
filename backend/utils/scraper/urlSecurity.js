'use strict';

const axios = require('axios');
const AppError = require('../AppError');

const BROWSER_USER_AGENT =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

const PRIVATE_HOST_PATTERNS = [
    /^localhost$/i,
    /^127\./,
    /^10\./,
    /^192\.168\./,
    /^169\.254\./,
    /^0\.0\.0\.0$/,
    /^172\.(1[6-9]|2\d|3[0-1])\./,
    /^\[?::1\]?$/,
    /^\[?fc/i,
    /^\[?fd/i,
    /^\[?fe80/i,
    /\.local$/i,
    /\.internal$/i,
];

const SHORTENER_HOSTS = new Set([
    'grnh.se',
    'smrtr.io',
    'lnkd.in',
    'bit.ly',
    'tinyurl.com',
    't.co',
]);

const TRACKING_QUERY_PARAMS = new Set([
    'trk',
    'trkinfo',
    'ref',
    'refid',
    'trackingid',
    'ebp',
    'fbclid',
    'gclid',
    'mc_cid',
    'mc_eid',
    'position',
    'pagenum',
    'currentjobid',
]);

const FAILED_URL_CACHE_TTL_MS = 30 * 60 * 1000;
const FAILED_URL_CACHE_MAX_SIZE = 200;
const failedUrlCache = new Map();

const stripTrackingParams = (parsedUrl) => {
    const kept = new URLSearchParams();
    for (const [k, v] of parsedUrl.searchParams.entries()) {
        const lower = k.toLowerCase();
        if (lower.startsWith('utm_') || TRACKING_QUERY_PARAMS.has(lower)) continue;
        kept.append(k, v);
    }
    const qs = kept.toString();
    return qs ? `?${qs}` : '';
};

const normalizeUrlCacheKey = (rawUrl) => {
    try {
        const parsed = new URL(rawUrl);
        const pathname = parsed.pathname.length > 1 ? parsed.pathname.replace(/\/+$/, '') : parsed.pathname;
        const cleanSearch = stripTrackingParams(parsed);
        return `https://${parsed.hostname.toLowerCase()}${parsed.port ? `:${parsed.port}` : ''}${pathname}${cleanSearch}`;
    } catch {
        return String(rawUrl || '').trim().toLowerCase();
    }
};

/**
 * Canonicalizes a job posting URL for reliable cross-search and cross-source deduplication:
 * - Unwraps Google Alerts redirect URLs (`google.com/url?...&url=<target>`)
 * - Strips tracking query params (`utm_*`, `gh_src`, `ref`, etc.) and URL fragments
 * - Normalizes host casing and trailing slashes
 */
const canonicalizeJobUrl = (rawUrl) => {
    const trimmed = String(rawUrl || '').trim();
    if (!trimmed) return '';
    try {
        let candidate = trimmed;
        const parsed = new URL(candidate);
        const host = parsed.hostname.toLowerCase();
        if ((host === 'www.google.com' || host === 'google.com') && parsed.pathname === '/url') {
            const unwrapped = parsed.searchParams.get('url') || parsed.searchParams.get('q');
            if (unwrapped && /^https?:\/\//i.test(unwrapped.trim())) {
                candidate = unwrapped.trim();
            }
        }
        return normalizeUrlCacheKey(candidate);
    } catch {
        return trimmed.toLowerCase();
    }
};

const getCachedFailure = (cacheKey) => {
    const entry = failedUrlCache.get(cacheKey);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
        failedUrlCache.delete(cacheKey);
        return null;
    }
    return entry;
};

const recordCachedFailure = (cacheKey, message, code = 'SITE_NOT_FETCHABLE', ttlMs = FAILED_URL_CACHE_TTL_MS) => {
    if (failedUrlCache.size >= FAILED_URL_CACHE_MAX_SIZE) {
        const oldestKey = failedUrlCache.keys().next().value;
        if (oldestKey !== undefined) failedUrlCache.delete(oldestKey);
    }
    failedUrlCache.set(cacheKey, {
        message,
        code,
        expiresAt: Date.now() + ttlMs,
    });
};

const clearFailedUrlCache = () => {
    failedUrlCache.clear();
};

const validateSafeHttpUrl = (rawUrl) => {
    if (!rawUrl || typeof rawUrl !== 'string') {
        throw new AppError('Please provide a valid job URL.', 400);
    }

    let candidate = rawUrl.trim();
    // Multi-URL paste resilience: if user pasted multiple space/newline-separated URLs, take the first URL
    if (/^https?:\/\/\S+\s+https?:\/\//i.test(candidate)) {
        candidate = candidate.split(/\s+/)[0];
    }

    let parsed;
    try {
        parsed = new URL(candidate);
    } catch {
        throw new AppError('Invalid URL format. Include http:// or https://.', 400);
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new AppError('Only http:// and https:// URLs are supported.', 400);
    }

    const host = parsed.hostname.toLowerCase();
    if (!host || PRIVATE_HOST_PATTERNS.some((re) => re.test(host))) {
        throw new AppError('Local or private network URLs cannot be fetched.', 400);
    }

    // Canonicalize Workday apply-flow paths so we fetch the posting itself instead of an auth-gated apply wizard
    let pathname = parsed.pathname;
    if (/\.myworkdayjobs\.com$/i.test(host)) {
        pathname = pathname.replace(/\/apply(?:\/[^/?#]+)*\/?$/i, '');
    }

    return parsed.origin + pathname + parsed.search;
};

const resolveShortenerRedirect = async (cleanUrl) => {
    try {
        const parsed = new URL(cleanUrl);
        const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
        if (!SHORTENER_HOSTS.has(host)) return cleanUrl;

        const res = await axios.get(cleanUrl, {
            maxRedirects: 0,
            validateStatus: (s) => s >= 200 && s < 400,
            headers: { 'User-Agent': BROWSER_USER_AGENT },
            timeout: 6000,
        });
        if (res?.status >= 300 && res?.status < 400 && res.headers?.location) {
            const resolved = new URL(res.headers.location, cleanUrl).toString();
            return validateSafeHttpUrl(resolved);
        }
    } catch {
        // Fall through to original URL if redirect lookup fails
    }
    return cleanUrl;
};

module.exports = {
    BROWSER_USER_AGENT,
    stripTrackingParams,
    normalizeUrlCacheKey,
    canonicalizeJobUrl,
    getCachedFailure,
    recordCachedFailure,
    clearFailedUrlCache,
    validateSafeHttpUrl,
    resolveShortenerRedirect,
};
