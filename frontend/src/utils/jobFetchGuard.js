const FAILED_URL_STORAGE_KEY = 'jobpilot_failed_fetch_urls';
const FAILED_URL_TTL_MS = 15 * 60 * 1000;
const FAILED_URL_MAX_ENTRIES = 100;

/**
 * Normalize a job URL to a canonical cache key (lowercase host, no trailing slash, no hash).
 * Returns '' if the input cannot be parsed as a valid public HTTP(S) URL.
 */
export const normalizeFetchUrl = (rawUrl) => {
    if (!rawUrl || typeof rawUrl !== 'string') return '';
    const trimmed = rawUrl.trim();
    if (!trimmed || /\s/.test(trimmed)) return '';

    const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    try {
        const parsed = new URL(candidate);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
        const host = parsed.hostname.toLowerCase();
        if (!host || !host.includes('.')) return '';
        const pathname = parsed.pathname.length > 1 ? parsed.pathname.replace(/\/+$/, '') : parsed.pathname;
        return `${parsed.protocol}//${host}${parsed.port ? `:${parsed.port}` : ''}${pathname}${parsed.search}`;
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

const getSessionStorage = () => (typeof window !== 'undefined' ? window.sessionStorage : null);

const readFailedMap = () => {
    try {
        const storage = getSessionStorage();
        const raw = storage ? storage.getItem(FAILED_URL_STORAGE_KEY) : null;
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return {};

        const now = Date.now();
        const active = {};
        let pruned = false;
        for (const [key, entry] of Object.entries(parsed)) {
            if (entry && typeof entry.expiresAt === 'number' && entry.expiresAt > now && typeof entry.message === 'string') {
                active[key] = entry;
            } else {
                pruned = true;
            }
        }
        if (pruned && storage) {
            storage.setItem(FAILED_URL_STORAGE_KEY, JSON.stringify(active));
        }
        return active;
    } catch {
        return {};
    }
};

export const getFailedUrlReason = (rawUrl) => {
    const key = normalizeFetchUrl(rawUrl);
    if (!key) return null;
    const map = readFailedMap();
    return map[key]?.message || null;
};

export const recordFailedUrl = (rawUrl, message) => {
    const key = normalizeFetchUrl(rawUrl);
    if (!key) return;
    const map = readFailedMap();
    const entries = Object.entries(map);
    if (entries.length >= FAILED_URL_MAX_ENTRIES) {
        entries.sort((a, b) => (a[1]?.expiresAt || 0) - (b[1]?.expiresAt || 0));
        delete map[entries[0][0]];
    }
    map[key] = {
        message: message || 'This site cannot be fetched automatically.',
        expiresAt: Date.now() + FAILED_URL_TTL_MS,
    };
    try {
        const storage = getSessionStorage();
        if (storage) {
            storage.setItem(FAILED_URL_STORAGE_KEY, JSON.stringify(map));
        }
    } catch {
        // Ignore storage quota / private mode errors
    }
};

export const clearFailedUrls = () => {
    try {
        const storage = getSessionStorage();
        if (storage) {
            storage.removeItem(FAILED_URL_STORAGE_KEY);
        }
    } catch {
        // Ignore storage errors
    }
};
