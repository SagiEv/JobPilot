'use strict';

const axios = require('axios');
const AppError = require('../AppError');
const { isIsraelTimezone } = require('../timezone.util');
const {
    THEWORKER_ORIGIN,
    toInterviewPath,
    defaultStore,
} = require('./theworkerCatalog');
const { parseTheWorkerInterviewsPage } = require('./theworkerParser');

const DEFAULT_MAX_PAGES = 20;
const ITEMS_PER_PAGE = 10;
const WAVE_CONCURRENCY = 3;
const DEFAULT_WAVE_DELAY_MS = process.env.NODE_ENV === 'test' ? 0 : 120;
const SCRAPE_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const SCRAPE_CACHE_MAX_ENTRIES = 50;

const sleep = (ms) => (ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve());

const buildPageUrl = (interviewPath, pageNum) => {
    const cleanBase = interviewPath.replace(/\/page\/\d+\/?$/, '').replace(/\/+$/, '');
    const fullPath = pageNum > 1 ? `${cleanBase}/page/${pageNum}` : cleanBase;
    return `${THEWORKER_ORIGIN}${encodeURI(fullPath)}`;
};

const validateTheWorkerInterviewPath = (rawSourceId) => {
    const interviewPath = toInterviewPath(rawSourceId);
    if (!interviewPath || !interviewPath.startsWith('/company/interviews/')) {
        throw new AppError('Invalid TheWorker company path', 400);
    }
    if (
        interviewPath.includes('..') ||
        interviewPath.includes('?') ||
        interviewPath.includes('#') ||
        interviewPath.includes('\\') ||
        /[\x00-\x1F\x7F<>"]/.test(interviewPath) ||
        /^https?:\/\//i.test(interviewPath)
    ) {
        throw new AppError('Invalid TheWorker company path', 400);
    }
    return interviewPath;
};

const createTheWorkerAdapter = ({
    catalogStore = defaultStore,
    pageFetcher = null,
    waveDelayMs = DEFAULT_WAVE_DELAY_MS,
    cacheTtlMs = SCRAPE_CACHE_TTL_MS,
    cacheMaxEntries = SCRAPE_CACHE_MAX_ENTRIES,
} = {}) => {
    // Bounded LRU cache using Map insertion order
    const scrapeCache = new Map();

    const getCachedScrape = (cacheKey) => {
        const hit = scrapeCache.get(cacheKey);
        if (!hit) return null;
        if (Date.now() - hit.cachedAt > cacheTtlMs) {
            scrapeCache.delete(cacheKey);
            return null;
        }
        // Promote to MRU
        scrapeCache.delete(cacheKey);
        scrapeCache.set(cacheKey, hit);
        return hit.data;
    };

    const setCachedScrape = (cacheKey, data) => {
        if (scrapeCache.has(cacheKey)) {
            scrapeCache.delete(cacheKey);
        }
        scrapeCache.set(cacheKey, { cachedAt: Date.now(), data });
        while (scrapeCache.size > cacheMaxEntries) {
            const oldestKey = scrapeCache.keys().next().value;
            scrapeCache.delete(oldestKey);
        }
    };

    const defaultPageFetch = async (url) => {
        const response = await axios.get(url, {
            timeout: 15000,
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
                Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                'Accept-Language': 'he-IL,he;q=0.9,en-US;q=0.8,en;q=0.7',
            },
            validateStatus: (status) => status < 600,
        });
        return { status: response.status, html: typeof response.data === 'string' ? response.data : '' };
    };

    const fetchSinglePage = async (interviewPath, pageNum, companyDisplay) => {
        const url = buildPageUrl(interviewPath, pageNum);
        const fetcher = pageFetcher || defaultPageFetch;
        const { status, html } = await fetcher(url);

        // TheWorker returns HTTP 500 when requesting past the final page; treat as end-of-pagination
        if (status === 404 || status === 500) {
            return { pageNum, url, status, endOfPagination: true, items: [], blockCount: 0, pageLinks: [], maxPageLink: pageNum - 1 };
        }
        if (status >= 400) {
            throw new Error(`TheWorker responded with HTTP ${status} on page ${pageNum}`);
        }

        const parsed = parseTheWorkerInterviewsPage(html, { companyDisplay, pageUrl: url });
        return {
            pageNum,
            url,
            status,
            endOfPagination: parsed.blockCount === 0,
            ...parsed,
        };
    };

    const fetchWave = async (interviewPath, pageNumbers, companyDisplay) => {
        const results = [];
        for (let i = 0; i < pageNumbers.length; i += WAVE_CONCURRENCY) {
            const batch = pageNumbers.slice(i, i + WAVE_CONCURRENCY);
            if (i > 0 && waveDelayMs > 0) {
                await sleep(waveDelayMs);
            }
            const settled = await Promise.all(
                batch.map((pageNum) => fetchSinglePage(interviewPath, pageNum, companyDisplay))
            );
            results.push(...settled);
        }
        return results;
    };

    const suggestCompanies = async (query, opts = {}) => {
        return catalogStore.searchCatalog(query, opts);
    };

    /**
     * Sliding-Window Parallel Wave Fetch for a single TheWorker company path.
     * - Fetches startPage first (usually page 1).
     * - Discovers visible page links (TheWorker uses a 5-page sliding window).
     * - Fetches newly discovered pages in bounded-concurrency waves (3 at a time).
     * - Stops cleanly when blocks < 10, no higher pageLinks exist, HTTP 500 is hit, or maxPages cap is reached.
     */
    const fetchInterviews = async (
        target,
        { startPage = 1, maxPages = DEFAULT_MAX_PAGES, forceRefresh = false } = {}
    ) => {
        const interviewPath = validateTheWorkerInterviewPath(target?.sourceId || target?.path || '');
        const companyDisplay = String(target?.displayName || '').trim() || interviewPath.split('/')[3] || 'Unknown';
        const safeStart = Math.max(1, Number(startPage) || 1);
        const safeMaxPages = Math.max(1, Math.min(40, Number(maxPages) || DEFAULT_MAX_PAGES));
        const maxAllowedPage = safeStart + safeMaxPages - 1;

        const cacheKey = `${interviewPath}|start=${safeStart}|max=${safeMaxPages}`;
        if (!forceRefresh) {
            const cached = getCachedScrape(cacheKey);
            if (cached) {
                return { ...cached, cached: true };
            }
        }

        const fetchedPages = new Map(); // pageNum -> result
        const firstResult = await fetchSinglePage(interviewPath, safeStart, companyDisplay);
        fetchedPages.set(safeStart, firstResult);

        let highestDiscovered = firstResult.maxPageLink || safeStart;
        let highestFetched = safeStart;
        let hitHardStop = firstResult.endOfPagination || firstResult.blockCount < ITEMS_PER_PAGE;

        while (!hitHardStop) {
            const nextBatch = [];
            const ceiling = Math.min(highestDiscovered, maxAllowedPage);
            for (let p = highestFetched + 1; p <= ceiling; p += 1) {
                if (!fetchedPages.has(p)) {
                    nextBatch.push(p);
                }
            }

            if (nextBatch.length === 0) break;

            if (waveDelayMs > 0) {
                await sleep(waveDelayMs);
            }

            const waveResults = await fetchWave(interviewPath, nextBatch, companyDisplay);
            waveResults.sort((a, b) => a.pageNum - b.pageNum);

            for (const res of waveResults) {
                fetchedPages.set(res.pageNum, res);
                if (res.pageNum > highestFetched) highestFetched = res.pageNum;
                if (res.maxPageLink > highestDiscovered) highestDiscovered = res.maxPageLink;
                if (res.endOfPagination || res.blockCount < ITEMS_PER_PAGE) {
                    hitHardStop = true;
                }
            }

            if (highestFetched >= maxAllowedPage) {
                break;
            }
        }

        const orderedPageNums = Array.from(fetchedPages.keys()).sort((a, b) => a - b);
        const seenIds = new Set();
        const items = [];
        let pagesWithContent = 0;

        for (const p of orderedPageNums) {
            const res = fetchedPages.get(p);
            if (!res || res.endOfPagination) continue;
            pagesWithContent += 1;
            for (const item of res.items) {
                if (seenIds.has(item.externalId)) continue;
                seenIds.add(item.externalId);
                items.push(item);
            }
        }

        const lastGoodPage = fetchedPages.get(highestFetched);
        const hasMorePages = Boolean(
            !hitHardStop &&
            highestDiscovered > highestFetched &&
            lastGoodPage &&
            lastGoodPage.blockCount >= ITEMS_PER_PAGE
        );

        const payload = {
            source: 'theworker',
            sourceId: interviewPath,
            companyDisplay,
            pagesFetched: Math.max(pagesWithContent, firstResult.endOfPagination ? 0 : 1),
            hasMorePages,
            nextPage: hasMorePages ? highestFetched + 1 : null,
            cached: false,
            items,
        };

        setCachedScrape(cacheKey, payload);
        return payload;
    };

    return {
        name: 'theworker',
        label: 'TheWorker',
        region: 'IL',
        unavailableReason: 'TheWorker is currently available for users in the Israel timezone (Asia/Jerusalem).',
        isAvailableForContext: ({ timezone } = {}) => isIsraelTimezone(timezone),
        suggestCompanies,
        fetchInterviews,
        refreshCatalog: (opts) => catalogStore.refreshCatalog(opts),
        getCatalogMeta: () => catalogStore.getCatalogMeta(),
        clearScrapeCache: () => scrapeCache.clear(),
    };
};

const theworkerAdapter = createTheWorkerAdapter();

module.exports = {
    DEFAULT_MAX_PAGES,
    ITEMS_PER_PAGE,
    WAVE_CONCURRENCY,
    buildPageUrl,
    validateTheWorkerInterviewPath,
    createTheWorkerAdapter,
    theworkerAdapter,
};
