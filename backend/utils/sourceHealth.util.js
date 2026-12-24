'use strict';

const HOUR_MS = 60 * 60 * 1000;

const RSS_EMPTY_SLOW_POLL_THRESHOLD = 12;
const RSS_EMPTY_SLOW_POLL_MS = 6 * HOUR_MS;

const BOT_WALL_SNIPPET_PATTERNS = [
    /just a moment\.{0,3}/i,
    /checking your browser/i,
    /verify you are human/i,
    /attention required!\s*\|\s*cloudflare/i,
    /enable javascript and cookies/i,
    /pardon our interruption/i,
    /access denied/i,
    /request blocked/i,
    /unusual traffic/i,
    /403 forbidden/i,
    /datadome/i,
    /perimeterx/i,
    /captcha/i,
    /sign in to continue|log in to view|please sign in/i,
];

const SSL_ERROR_CODES = new Set([
    'CERT_HAS_EXPIRED',
    'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
    'DEPTH_ZERO_SELF_SIGNED_CERT',
    'SELF_SIGNED_CERT_IN_CHAIN',
    'ERR_TLS_CERT_ALTNAME_INVALID',
]);

const TRANSIENT_ERROR_CODES = new Set([
    'ETIMEDOUT',
    'ECONNABORTED',
    'ECONNRESET',
    'ECONNREFUSED',
    'EAI_AGAIN',
    'EPIPE',
    'ERR_NETWORK',
    'ERR_CANCELED',
]);

const RSS_PARSE_ERROR_PATTERNS = [
    /feed not recognized/i,
    /non-whitespace before first tag/i,
    /invalid character in entity/i,
    /unclosed root tag/i,
    /unexpected close tag/i,
    /attribute without value/i,
    /not a valid (?:rss|atom|xml)/i,
];

const truncateError = (msg, maxLen = 240) => {
    const clean = String(msg || '').replace(/\s+/g, ' ').trim();
    if (!clean) return 'Unknown error';
    return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
};

const looksLikeBotOrLoginWall = (text = '') => {
    if (!text) return false;
    const sample = String(text).slice(0, 6000);
    return BOT_WALL_SNIPPET_PATTERNS.some((re) => re.test(sample));
};

const looksLikeXmlFeed = (body = '') => {
    const head = String(body || '').trimStart().slice(0, 1200).toLowerCase();
    return (
        head.startsWith('<?xml') ||
        head.includes('<rss') ||
        head.includes('<feed') ||
        head.includes('<rdf:rdf')
    );
};

/**
 * Classifies an outbound fetch / parse error into a canonical circuit-breaker category.
 */
const classifyFetchError = (
    err,
    { sourceType = 'rss', statusCode = null, contentType = '', bodySnippet = '' } = {}
) => {
    const code = String(err?.code || err?.cause?.code || '').toUpperCase();
    const status = Number(statusCode ?? err?.response?.status ?? err?.statusCode ?? 0) || 0;
    const rawMsg = String(err?.message || '');
    const lowerMsg = rawMsg.toLowerCase();
    const ct = String(contentType || err?.response?.headers?.['content-type'] || '').toLowerCase();
    const snippet = String(
        bodySnippet ||
            (typeof err?.response?.data === 'string' ? err.response.data.slice(0, 4000) : '')
    );

    // 1. SSRF / malformed URL validation errors (from validateSafeHttpUrl)
    if (
        lowerMsg.includes('invalid url format') ||
        lowerMsg.includes('only http:// and https://') ||
        lowerMsg.includes('local or private network urls') ||
        lowerMsg.includes('please provide a valid') ||
        code === 'ERR_INVALID_URL'
    ) {
        return {
            category: 'invalid_url',
            status: 'invalid',
            message: truncateError(rawMsg || 'Invalid or disallowed URL'),
            retryable: false,
        };
    }

    // 2. HTTP 404 / 410 or dead DNS
    if (status === 404 || status === 410) {
        return {
            category: 'not_found',
            status: 'error',
            message: `HTTP ${status} (${status === 410 ? 'Gone' : 'Not Found'}) — URL no longer exists`,
            retryable: true,
        };
    }
    if (code === 'ENOTFOUND') {
        return {
            category: 'not_found',
            status: 'error',
            message: 'Domain could not be resolved (DNS not found)',
            retryable: true,
        };
    }

    // 3. WAF / Bot protection / Login wall
    if (status === 401 || status === 403 || status === 451) {
        return {
            category: 'blocked',
            status: 'blocked',
            message: `Blocked by site security or login wall (HTTP ${status})`,
            retryable: true,
        };
    }
    if (looksLikeBotOrLoginWall(snippet) || looksLikeBotOrLoginWall(rawMsg)) {
        return {
            category: 'blocked',
            status: 'blocked',
            message: 'Blocked by bot protection or login wall',
            retryable: true,
        };
    }

    // 4. SSL / TLS certificate errors
    if (SSL_ERROR_CODES.has(code) || /certificate|self[- ]signed|tls/i.test(rawMsg)) {
        return {
            category: 'ssl_error',
            status: 'error',
            message: truncateError(`SSL/TLS certificate error (${code || rawMsg})`),
            retryable: true,
        };
    }

    // 5. RSS non-XML / HTML page / parse error
    if (sourceType === 'rss') {
        if (ct.includes('text/html') && !looksLikeXmlFeed(snippet)) {
            return {
                category: 'invalid_feed',
                status: 'invalid',
                message: 'URL returned an HTML webpage instead of an RSS/Atom feed',
                retryable: true,
            };
        }
        if (ct.includes('application/json') || ct.includes('application/pdf') || ct.startsWith('image/')) {
            return {
                category: 'invalid_feed',
                status: 'invalid',
                message: `URL returned unsupported content type (${ct.split(';')[0]}) instead of RSS/Atom XML`,
                retryable: true,
            };
        }
        if (RSS_PARSE_ERROR_PATTERNS.some((re) => re.test(rawMsg))) {
            return {
                category: 'invalid_feed',
                status: 'invalid',
                message: 'Not a valid RSS or Atom XML feed',
                retryable: true,
            };
        }
    }

    // 6. Rate limits & transient server / network failures
    if (status === 429) {
        return {
            category: 'rate_limited',
            status: 'error',
            message: 'Rate limited by target server (HTTP 429)',
            retryable: true,
        };
    }
    if (status >= 500 && status <= 599) {
        return {
            category: 'transient',
            status: 'error',
            message: `Target server returned HTTP ${status}`,
            retryable: true,
        };
    }
    if (code === 'ERR_FR_TOO_MANY_REDIRECTS' || /max redirects|too many redirects/i.test(rawMsg)) {
        return {
            category: 'transient',
            status: 'error',
            message: 'Too many redirects while fetching URL',
            retryable: true,
        };
    }
    if (code === 'ERR_BAD_RESPONSE' || /maxContentLength|maxBodyLength/i.test(rawMsg)) {
        return {
            category: 'transient',
            status: 'error',
            message: 'Response exceeded maximum allowed size (5 MB)',
            retryable: true,
        };
    }
    if (TRANSIENT_ERROR_CODES.has(code) || /timeout|timed out|socket hang up|econnreset/i.test(rawMsg)) {
        return {
            category: 'transient',
            status: 'error',
            message: truncateError(rawMsg || 'Request timed out or network error'),
            retryable: true,
        };
    }

    // Fallback
    return {
        category: 'transient',
        status: 'error',
        message: truncateError(rawMsg || 'Failed to fetch URL'),
        retryable: true,
    };
};

// Backoff schedules (ms) indexed by (consecutiveFailures - 1) before reaching auto-disable threshold
const POLICY = {
    invalid_url: {
        maxFailures: { rss: 1, site: 1 },
        backoffsMs: [],
        pausedStatus: 'invalid',
    },
    invalid_feed: {
        maxFailures: { rss: 2, site: 2 },
        backoffsMs: [1 * HOUR_MS],
        pausedStatus: 'invalid',
    },
    not_found: {
        maxFailures: { rss: 2, site: 2 },
        backoffsMs: [6 * HOUR_MS],
        pausedStatus: 'error',
    },
    blocked: {
        maxFailures: { rss: 3, site: 3 },
        backoffsMs: [6 * HOUR_MS, 24 * HOUR_MS],
        pausedStatus: 'blocked',
    },
    ssl_error: {
        maxFailures: { rss: 3, site: 3 },
        backoffsMs: [6 * HOUR_MS, 24 * HOUR_MS],
        pausedStatus: 'error',
    },
    unsupported: {
        maxFailures: { rss: 3, site: 3 },
        backoffsMs: [24 * HOUR_MS, 48 * HOUR_MS],
        pausedStatus: 'unsupported',
    },
    rate_limited: {
        maxFailures: { rss: 5, site: 4 },
        backoffsMs: [1 * HOUR_MS, 6 * HOUR_MS, 24 * HOUR_MS, 24 * HOUR_MS],
        pausedStatus: 'error',
    },
    transient: {
        maxFailures: { rss: 5, site: 4 },
        backoffsMs: [1 * HOUR_MS, 6 * HOUR_MS, 24 * HOUR_MS, 24 * HOUR_MS],
        pausedStatus: 'error',
    },
};

/**
 * Computes the next persisted health patch for a single `rss_feeds` or `search_sites` row.
 *
 * `outcome`:
 *   - `{ kind: 'ok', itemCount: number }`
 *   - `{ kind: 'empty', itemCount?: 0 }` (RSS valid 200 XML with 0 entries)
 *   - `{ kind: 'unsupported', message?: string }` (Auto Search 200 OK with 0 links)
 *   - `{ kind: 'error', category: string, status?: string, message: string }`
 */
const evaluateSourceHealth = (source = {}, outcome = {}, { sourceType = 'rss', now = new Date() } = {}) => {
    const nowIso = now.toISOString();
    const isRss = sourceType === 'rss';
    const timestampField = isRss ? { last_polled_at: nowIso } : { last_scraped_at: nowIso };

    if (outcome.kind === 'ok') {
        const patch = {
            ...timestampField,
            last_status: 'ok',
            last_item_count: Math.max(0, Number(outcome.itemCount) || 0),
            last_error: null,
            consecutive_failures: 0,
            next_retry_at: null,
        };
        if (isRss) {
            patch.consecutive_empty_polls = 0;
        }
        return { patch, autoPaused: false };
    }

    if (outcome.kind === 'empty' && isRss) {
        const nextEmpty = (Number(source.consecutive_empty_polls) || 0) + 1;
        const slowDown = nextEmpty >= RSS_EMPTY_SLOW_POLL_THRESHOLD;
        return {
            patch: {
                ...timestampField,
                last_status: 'empty',
                last_item_count: 0,
                last_error: null,
                consecutive_failures: 0,
                consecutive_empty_polls: nextEmpty,
                next_retry_at: slowDown ? new Date(now.getTime() + RSS_EMPTY_SLOW_POLL_MS).toISOString() : null,
            },
            autoPaused: false,
        };
    }

    const category = outcome.kind === 'unsupported' ? 'unsupported' : (outcome.category || 'transient');
    const rule = POLICY[category] || POLICY.transient;
    const maxFailures = rule.maxFailures[isRss ? 'rss' : 'site'] || 3;
    const nextFailures = (Number(source.consecutive_failures) || 0) + 1;
    const shouldAutoPause = nextFailures >= maxFailures;

    const defaultMessage =
        category === 'unsupported'
            ? 'No job links could be extracted (JS-rendered/unsupported careers page or no open roles)'
            : 'Failed to fetch source';

    const backoffMs = shouldAutoPause
        ? null
        : rule.backoffsMs[Math.min(nextFailures - 1, Math.max(0, rule.backoffsMs.length - 1))] ?? 6 * HOUR_MS;

    const patch = {
        ...timestampField,
        last_status: shouldAutoPause ? rule.pausedStatus : (outcome.kind === 'unsupported' ? 'empty' : (outcome.status || rule.pausedStatus)),
        last_item_count: 0,
        last_error: truncateError(outcome.message || defaultMessage),
        consecutive_failures: nextFailures,
        next_retry_at: shouldAutoPause ? null : new Date(now.getTime() + backoffMs).toISOString(),
    };

    if (shouldAutoPause) {
        patch.enabled = false;
    }

    return { patch, autoPaused: shouldAutoPause };
};

/**
 * Returns true if a source is enabled and not currently in a `next_retry_at` backoff window.
 */
const isSourceDue = (source = {}, now = new Date()) => {
    if (!source || source.enabled === false) return false;
    if (!source.next_retry_at) return true;
    const retryMs = new Date(source.next_retry_at).getTime();
    if (Number.isNaN(retryMs)) return true;
    return retryMs <= now.getTime();
};

/**
 * Reset patch applied when a user edits a source URL or re-enables an auto-paused source.
 */
const buildHealthResetPatch = (sourceType = 'rss') => {
    const patch = {
        last_status: null,
        last_error: null,
        consecutive_failures: 0,
        next_retry_at: null,
    };
    if (sourceType === 'rss') {
        patch.consecutive_empty_polls = 0;
    }
    return patch;
};

module.exports = {
    RSS_EMPTY_SLOW_POLL_THRESHOLD,
    RSS_EMPTY_SLOW_POLL_MS,
    looksLikeBotOrLoginWall,
    looksLikeXmlFeed,
    classifyFetchError,
    evaluateSourceHealth,
    isSourceDue,
    buildHealthResetPatch,
    truncateError,
};
