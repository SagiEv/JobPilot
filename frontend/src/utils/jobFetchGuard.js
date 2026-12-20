const FAILED_URL_STORAGE_KEY = 'jobpilot_failed_fetch_urls';
export const FAILED_URL_TTL_MS = 30 * 60 * 1000;
export const TRANSIENT_FAILED_URL_TTL_MS = 2 * 60 * 1000;
const FAILED_URL_MAX_ENTRIES = 100;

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

// Synchronous in-memory mirror so lock works even if browser storage is restricted
const memoryFailedMap = new Map();

const stripTrackingParams = (parsed) => {
    const kept = new globalThis.URLSearchParams();
    for (const [k, v] of parsed.searchParams.entries()) {
        const lower = k.toLowerCase();
        if (lower.startsWith('utm_') || TRACKING_QUERY_PARAMS.has(lower)) continue;
        kept.append(k, v);
    }
    const qs = kept.toString();
    return qs ? `?${qs}` : '';
};

/**
 * Normalize a job URL to a canonical cache key (lowercase host, stripped tracking params,
 * no trailing slash, no hash). Returns '' if invalid.
 */
export const normalizeFetchUrl = (rawUrl) => {
    if (!rawUrl || typeof rawUrl !== 'string') return '';
    let trimmed = rawUrl.trim();
    if (/^https?:\/\/\S+\s+https?:\/\//i.test(trimmed)) {
        trimmed = trimmed.split(/\s+/)[0];
    }
    if (!trimmed || /\s/.test(trimmed)) return '';

    const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    try {
        const parsed = new URL(candidate);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
        const host = parsed.hostname.toLowerCase();
        if (!host || !host.includes('.')) return '';
        const pathname = parsed.pathname.length > 1 ? parsed.pathname.replace(/\/+$/, '') : parsed.pathname;
        const cleanSearch = stripTrackingParams(parsed);
        return `https://${host}${parsed.port ? `:${parsed.port}` : ''}${pathname}${cleanSearch}`;
    } catch {
        return '';
    }
};

/**
 * Returns a normalized URL if pasted text looks like a standalone job link, else ''.
 */
export const looksLikeJobUrl = (rawText) => {
    if (!rawText || typeof rawText !== 'string') return '';
    const trimmed = rawText.trim();
    if (!trimmed || /\s/.test(trimmed)) return '';

    const hasExplicitScheme = /^https?:\/\//i.test(trimmed);
    const hasDomainAndPath = /^(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+\/\S+/i.test(trimmed);
    if (!hasExplicitScheme && !hasDomainAndPath) return '';

    return normalizeFetchUrl(trimmed);
};

const getStorage = () => {
    if (typeof window === 'undefined') return null;
    try {
        return window.localStorage || window.sessionStorage || null;
    } catch {
        return null;
    }
};

const readFailedMap = () => {
    const now = Date.now();
    const active = {};

    // Seed from in-memory map first
    for (const [key, entry] of memoryFailedMap.entries()) {
        if (entry && entry.expiresAt > now) {
            active[key] = entry;
        } else {
            memoryFailedMap.delete(key);
        }
    }

    try {
        const storage = getStorage();
        const raw = storage ? storage.getItem(FAILED_URL_STORAGE_KEY) : null;
        if (!raw) return active;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return active;

        let pruned = false;
        for (const [key, entry] of Object.entries(parsed)) {
            if (entry && typeof entry.expiresAt === 'number' && entry.expiresAt > now && typeof entry.message === 'string') {
                active[key] = entry;
                memoryFailedMap.set(key, entry);
            } else {
                pruned = true;
            }
        }
        if (pruned && storage) {
            storage.setItem(FAILED_URL_STORAGE_KEY, JSON.stringify(active));
        }
    } catch {
        // Ignore storage read errors; memoryFailedMap still enforces the lock
    }

    return active;
};

export const getFailedUrlReason = (rawUrl) => {
    const key = normalizeFetchUrl(rawUrl);
    if (!key) return null;
    const map = readFailedMap();
    return map[key]?.message || null;
};

export const recordFailedUrl = (rawUrl, message, ttlMs = FAILED_URL_TTL_MS) => {
    const key = normalizeFetchUrl(rawUrl);
    if (!key) return;
    const map = readFailedMap();
    const entries = Object.entries(map);
    if (entries.length >= FAILED_URL_MAX_ENTRIES) {
        entries.sort((a, b) => (a[1]?.expiresAt || 0) - (b[1]?.expiresAt || 0));
        const oldestKey = entries[0][0];
        delete map[oldestKey];
        memoryFailedMap.delete(oldestKey);
    }
    const entry = {
        message: message || 'This site cannot be fetched automatically.',
        expiresAt: Date.now() + ttlMs,
    };
    map[key] = entry;
    memoryFailedMap.set(key, entry);
    try {
        const storage = getStorage();
        if (storage) {
            storage.setItem(FAILED_URL_STORAGE_KEY, JSON.stringify(map));
        }
    } catch {
        // Ignore storage quota / private mode errors
    }
};

export const clearFailedUrls = () => {
    memoryFailedMap.clear();
    try {
        const storage = getStorage();
        if (storage) {
            storage.removeItem(FAILED_URL_STORAGE_KEY);
        }
    } catch {
        // Ignore storage errors
    }
};
