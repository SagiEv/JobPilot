'use strict';

const fs = require('fs');
const path = require('path');
const axios = require('axios');
const stringSimilarity = require('string-similarity');

const THEWORKER_ORIGIN = 'https://www.theworker.co.il';
const AUTOCOMPLETE_URL = `${THEWORKER_ORIGIN}/search/autocomplete`;
const DEFAULT_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const DEFAULT_CACHE_DIR = path.resolve(__dirname, '../../.cache');
const DEFAULT_CACHE_FILE = path.join(DEFAULT_CACHE_DIR, 'theworker-catalog.json');
const MIN_VALID_CATALOG_SIZE = 100;

const HEBREW_NIKUD_RE = /[\u0591-\u05C7]/g;
const PUNCTUATION_RE = /["'`״׳׳.,/\\\-_()[\]{}:;!?+&|]+/g;

const normalizeText = (value = '') =>
    String(value || '')
        .replace(HEBREW_NIKUD_RE, '')
        .toLowerCase()
        .replace(PUNCTUATION_RE, ' ')
        .replace(/\s+/g, ' ')
        .trim();

const compactText = (value = '') => normalizeText(value).replace(/\s+/g, '');

const tokenize = (normalized = '') => (normalized ? normalized.split(' ').filter(Boolean) : []);

/**
 * Unescape odd backslash-escaped quotes TheWorker sometimes embeds in `data` paths,
 * e.g. `/company/reviews/צ\'קפוינט/Check Point`.
 */
const cleanRawPath = (rawPath = '') =>
    String(rawPath || '')
        .replace(/\\(['"])/g, '$1')
        .trim();

const toInterviewPath = (rawPath = '') => {
    const cleaned = cleanRawPath(rawPath);
    if (!cleaned) return '';
    if (cleaned.startsWith('/company/interviews/')) return cleaned;
    if (cleaned.startsWith('/company/reviews/')) {
        return cleaned.replace(/^\/company\/reviews\//, '/company/interviews/');
    }
    return '';
};

const parseRawSuggestion = (item) => {
    if (!item || typeof item !== 'object') return null;
    const displayName = String(item.value || '').trim();
    const reviewPath = cleanRawPath(item.data || '');
    const interviewPath = toInterviewPath(reviewPath);
    if (!displayName || !interviewPath) return null;

    // Pattern: /company/reviews/<hebrewSlug>/<englishAlias>
    const segments = reviewPath.replace(/^\/company\/(?:reviews|interviews)\//, '').split('/');
    const slugPrimary = (segments[0] || displayName).trim();
    const englishAlias = segments.length > 1 ? segments.slice(1).join('/').trim() : '';

    const normHe = normalizeText(displayName);
    const normSlug = normalizeText(slugPrimary);
    const normEn = normalizeText(englishAlias);

    return {
        displayName,
        englishAlias,
        interviewPath,
        normHe,
        normEn,
        compactHe: compactText(displayName),
        compactEn: compactText(englishAlias),
        tokensHe: tokenize(normHe === normSlug ? normHe : `${normHe} ${normSlug}`),
        tokensEn: tokenize(normEn),
    };
};

const buildCatalogIndex = (rawSuggestions = []) => {
    const seen = new Set();
    const entries = [];
    for (const raw of rawSuggestions) {
        const entry = parseRawSuggestion(raw);
        if (!entry) continue;
        if (seen.has(entry.interviewPath)) continue;
        seen.add(entry.interviewPath);
        entries.push(entry);
    }
    return entries;
};

/**
 * Create a self-contained catalog store (factory allows clean isolated unit testing).
 */
const createTheWorkerCatalogStore = ({
    cacheFile = process.env.THEWORKER_CATALOG_CACHE_FILE || DEFAULT_CACHE_FILE,
    ttlMs = Number(process.env.THEWORKER_CATALOG_TTL_MS) || DEFAULT_TTL_MS,
    fetcher = null,
    enableDisk = true,
} = {}) => {
    let entries = null; // Pre-normalized L1 index
    let fetchedAt = 0;
    let inFlightRefresh = null;

    const defaultFetch = async () => {
        const response = await axios.get(AUTOCOMPLETE_URL, {
            timeout: 20000,
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
                Accept: 'application/json, text/plain, */*',
                'Accept-Encoding': 'gzip, deflate, br',
            },
            maxContentLength: 15 * 1024 * 1024,
        });
        return response.data;
    };

    const readDiskSnapshot = () => {
        if (!enableDisk || !cacheFile) return null;
        try {
            if (!fs.existsSync(cacheFile)) return null;
            const raw = fs.readFileSync(cacheFile, 'utf8');
            const parsed = JSON.parse(raw);
            if (!parsed || !Array.isArray(parsed.suggestions) || parsed.suggestions.length < MIN_VALID_CATALOG_SIZE) {
                return null;
            }
            const indexed = buildCatalogIndex(parsed.suggestions);
            if (indexed.length < MIN_VALID_CATALOG_SIZE) return null;
            return {
                fetchedAt: Number(parsed.fetchedAt) || 0,
                entries: indexed,
            };
        } catch {
            return null;
        }
    };

    const writeDiskSnapshot = (rawSuggestions, timestamp) => {
        if (!enableDisk || !cacheFile) return;
        try {
            const dir = path.dirname(cacheFile);
            fs.mkdirSync(dir, { recursive: true });
            const tmpPath = `${cacheFile}.${process.pid}.${Date.now()}.tmp`;
            // Persist compact raw `{ value, data }` list so disk footprint stays small & rebuilds fast
            const payload = JSON.stringify({
                fetchedAt: timestamp,
                count: rawSuggestions.length,
                suggestions: rawSuggestions,
            });
            fs.writeFileSync(tmpPath, payload, 'utf8');
            fs.renameSync(tmpPath, cacheFile);
        } catch (err) {
            console.warn('[Recon:TheWorkerCatalog] Failed to persist disk snapshot:', err.message);
        }
    };

    const refreshCatalog = async ({ force = false } = {}) => {
        if (!force && inFlightRefresh) {
            return inFlightRefresh;
        }
        const runner = (async () => {
            const fetchFn = fetcher || defaultFetch;
            const data = await fetchFn();
            const rawSuggestions = Array.isArray(data?.suggestions) ? data.suggestions : [];
            const prevCount = entries ? entries.length : 0;
            const minRequired = Math.max(MIN_VALID_CATALOG_SIZE, Math.floor(prevCount * 0.5));

            if (rawSuggestions.length < minRequired) {
                throw new Error(
                    `TheWorker catalog failed sanity check (got ${rawSuggestions.length}, expected >= ${minRequired})`
                );
            }

            const indexed = buildCatalogIndex(rawSuggestions);
            if (indexed.length < minRequired) {
                throw new Error(
                    `TheWorker catalog index failed sanity check (got ${indexed.length}, expected >= ${minRequired})`
                );
            }

            const now = Date.now();
            entries = indexed;
            fetchedAt = now;
            writeDiskSnapshot(rawSuggestions, now);
            return { count: entries.length, fetchedAt };
        })();

        inFlightRefresh = runner;
        try {
            return await runner;
        } finally {
            if (inFlightRefresh === runner) {
                inFlightRefresh = null;
            }
        }
    };

    const ensureLoaded = async ({ forceRefresh = false } = {}) => {
        if (forceRefresh) {
            await refreshCatalog({ force: true });
            return entries;
        }

        const now = Date.now();

        // L1 hit
        if (entries && entries.length > 0) {
            if (now - fetchedAt > ttlMs && !inFlightRefresh) {
                // Stale-while-revalidate: serve immediately, refresh in background
                refreshCatalog().catch((err) => {
                    console.warn('[Recon:TheWorkerCatalog] Background SWR refresh failed:', err.message);
                });
            }
            return entries;
        }

        // L2 disk snapshot hit (fast cold-start warm-up)
        const disk = readDiskSnapshot();
        if (disk && disk.entries.length > 0) {
            entries = disk.entries;
            fetchedAt = disk.fetchedAt;
            if (now - fetchedAt > ttlMs && !inFlightRefresh) {
                refreshCatalog().catch((err) => {
                    console.warn('[Recon:TheWorkerCatalog] Background disk-SWR refresh failed:', err.message);
                });
            }
            return entries;
        }

        // Cold boot with no disk snapshot: fetch once (single-flight)
        await refreshCatalog();
        return entries;
    };

    const scoreEntry = (entry, qNorm, qCompact, qTokens) => {
        if (!qNorm) return 0;

        // 1. Exact full match
        if (
            entry.normHe === qNorm ||
            entry.normEn === qNorm ||
            (qCompact && (entry.compactHe === qCompact || entry.compactEn === qCompact))
        ) {
            return 1.0;
        }

        // 2. Exact whole-token match (critical for "IBI" -> "IBI בית השקעות" and "Ibi" over "Libi")
        if (entry.tokensHe.includes(qNorm) || entry.tokensEn.includes(qNorm)) {
            return 0.95;
        }
        if (
            qCompact &&
            (entry.tokensHe.some((t) => t === qCompact) || entry.tokensEn.some((t) => t === qCompact))
        ) {
            return 0.94;
        }

        // 3. Multi-token all-tokens-match
        if (qTokens.length > 1) {
            const allInHe = qTokens.every((qt) => entry.normHe.includes(qt));
            const allInEn = entry.normEn && qTokens.every((qt) => entry.normEn.includes(qt));
            if (allInHe || allInEn) {
                return 0.9;
            }
        }

        // 4. Starts with query (name or token prefix)
        if (
            entry.normHe.startsWith(qNorm) ||
            entry.normEn.startsWith(qNorm) ||
            (qCompact && (entry.compactHe.startsWith(qCompact) || entry.compactEn.startsWith(qCompact)))
        ) {
            return 0.86;
        }

        if (
            entry.tokensHe.some((t) => t.startsWith(qNorm)) ||
            entry.tokensEn.some((t) => t.startsWith(qNorm))
        ) {
            return 0.8;
        }

        // 5. Substring match (penalize short mid-word substring matches like "ibi" inside "libi"/"bibi")
        const heIdx = entry.normHe.indexOf(qNorm);
        const enIdx = entry.normEn.indexOf(qNorm);
        const compactHit =
            qCompact.length >= 3 &&
            (entry.compactHe.includes(qCompact) || entry.compactEn.includes(qCompact));

        if (heIdx !== -1 || enIdx !== -1 || compactHit) {
            return qNorm.length <= 3 ? 0.52 : 0.68;
        }

        return 0;
    };

    const searchCatalog = async (query, { limit = 10, forceRefresh = false } = {}) => {
        const qNorm = normalizeText(query);
        if (!qNorm || qNorm.length < 1) return [];

        const catalog = await ensureLoaded({ forceRefresh });
        const qCompact = qNorm.replace(/\s+/g, '');
        const qTokens = tokenize(qNorm);
        const safeLimit = Math.max(1, Math.min(30, Number(limit) || 10));

        // Stage 1: Fast deterministic scan (< 3 ms across 11.7k pre-normalized entries)
        const scored = [];
        for (let i = 0; i < catalog.length; i += 1) {
            const entry = catalog[i];
            const score = scoreEntry(entry, qNorm, qCompact, qTokens);
            if (score > 0) {
                scored.push({ entry, score });
            }
        }

        // Stage 2: Fuzzy fallback ONLY when Stage 1 yields fewer than safeLimit matches
        if (scored.length < safeLimit && qCompact.length >= 3) {
            const existingPaths = new Set(scored.map((s) => s.entry.interviewPath));
            for (let i = 0; i < catalog.length; i += 1) {
                const entry = catalog[i];
                if (existingPaths.has(entry.interviewPath)) continue;

                const heSim = entry.compactHe ? stringSimilarity.compareTwoStrings(qCompact, entry.compactHe) : 0;
                const enSim = entry.compactEn ? stringSimilarity.compareTwoStrings(qCompact, entry.compactEn) : 0;
                const best = Math.max(heSim, enSim);
                if (best >= 0.48) {
                    scored.push({ entry, score: Number((best * 0.6).toFixed(3)) });
                }
            }
        }

        scored.sort((a, b) => {
            if (b.score !== a.score) return b.score - a.score;
            return a.entry.displayName.length - b.entry.displayName.length;
        });

        return scored.slice(0, safeLimit).map(({ entry, score }) => ({
            source: 'theworker',
            sourceId: entry.interviewPath,
            displayName: entry.displayName,
            englishAlias: entry.englishAlias || null,
            url: `${THEWORKER_ORIGIN}${encodeURI(entry.interviewPath)}`,
            matchScore: Number(score.toFixed(3)),
        }));
    };

    const getCatalogMeta = () => ({
        loaded: Boolean(entries && entries.length > 0),
        count: entries ? entries.length : 0,
        fetchedAt: fetchedAt || null,
        ageMs: fetchedAt ? Date.now() - fetchedAt : null,
        stale: fetchedAt ? Date.now() - fetchedAt > ttlMs : true,
        cacheFile: enableDisk ? cacheFile : null,
    });

    const resetMemoryCache = () => {
        entries = null;
        fetchedAt = 0;
        inFlightRefresh = null;
    };

    return {
        ensureLoaded,
        refreshCatalog,
        searchCatalog,
        getCatalogMeta,
        resetMemoryCache,
    };
};

const defaultStore = createTheWorkerCatalogStore();

module.exports = {
    THEWORKER_ORIGIN,
    AUTOCOMPLETE_URL,
    DEFAULT_TTL_MS,
    normalizeText,
    compactText,
    toInterviewPath,
    parseRawSuggestion,
    buildCatalogIndex,
    createTheWorkerCatalogStore,
    defaultStore,
};
