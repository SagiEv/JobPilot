const axios = require('axios');
const AppError = require('./AppError');
const { normalizeMultilineText } = require('./textNormalizer');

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

const BLOCKED_TITLE_PATTERNS = [
    /\brobot\s+challenge\b/i,
    /\b(?:human|bot|security)\s+(?:verification|check|challenge)\b/i,
    /\bjust\s+a\s+moment\b/i,
    /\battention\s+required\b/i,
    /\baccess\s+denied\b/i,
    /\bpardon\s+our\s+interruption\b/i,
    /\bchecking\s+(?:your\s+browser|the\s+site\s+connection|if\s+the\s+site\s+connection)\b/i,
    /\b(?:403\s+forbidden|404\s+not\s+found|page\s+not\s+found|error\s+40[34])\b/i,
    /\b(?:are\s+you\s+a\s+robot|verify\s+you\s+are\s+human|ddos\s+protection|captcha)\b/i,
    /^(?:sign\s+in|log\s+in|login|blocked|forbidden|unavailable)\b/i,
];

const BLOCKED_BODY_SIGNALS = [
    'sign in to view',
    'join now to see',
    'authwall',
    'log in to continue',
    'security verification',
    'verify you are human',
    'confirm you are not a robot',
    'robot challenge',
    'checking the site connection security',
    'checking if the site connection is secure',
    'checking your browser',
    'requires cookies to be enabled',
    'enable javascript and cookies',
    'please enable cookies',
    'cookies are disabled',
    'attention required! | cloudflare',
    'pardon our interruption',
    'access denied',
    'request blocked',
    'unusual traffic',
    '403 forbidden',
];

const EXPIRED_TITLE_PATTERNS = [
    /\b(?:custom\s+job\s+error|page\s+not\s+found|404\s+not\s+found|error\s+404|job\s+not\s+found|position\s+(?:closed|filled|not\s+found)|job\s+expired|no\s+longer\s+available)\b/i,
    /(?:לא\s+נמצא(?:ה)?|המשרה\s+(?:נסגרה|אינה\s+פעילה|לא\s+זמינה))/,
];

const EXPIRED_BODY_SIGNALS = [
    "the page you are looking for doesn't exist",
    'the page you are looking for does not exist',
    'the job you are looking for is no longer available',
    'this job is no longer available',
    'this position is no longer available',
    'this position is no longer open',
    'position has been filled',
    'job has expired',
    'no longer accepting applications',
    "sorry, we couldn't find that job",
    'sorry, this job is closed',
    '404 not found',
    'המשרה אינה פעילה',
    'המשרה נסגרה',
    'הדף שחיפשת לא נמצא',
    'לא נמצאה משרה',
];

const SHORTENER_HOSTS = new Set([
    'grnh.se',
    'smrtr.io',
    'lnkd.in',
    'bit.ly',
    'tinyurl.com',
    't.co',
]);

const GENERIC_ATS_HOST_STEMS = new Set([
    'greenhouse',
    'lever',
    'smartrecruiters',
    'ashbyhq',
    'workable',
    'comeet',
    'linkedin',
    'indeed',
    'glassdoor',
    'eightfold',
    'myworkdayjobs',
    'oraclecloud',
    'taleo',
    'icims',
    'bamboohr',
    'recruitee',
    'breezy',
    'hibob',
    'zohorecruit',
    'hrmony',
    'hiremetech',
    'niloos',
    'adamtotal',
    'gotfriends',
    'drushim',
    'alljobs',
    'apply',
    'jobs',
    'careers',
    'boards',
    'job-boards',
]);

const ISO_COUNTRY_NAMES = {
    il: 'Israel',
    isr: 'Israel',
    us: 'United States',
    usa: 'United States',
    uk: 'United Kingdom',
    gb: 'United Kingdom',
    de: 'Germany',
    fr: 'France',
    ca: 'Canada',
    au: 'Australia',
    nl: 'Netherlands',
    es: 'Spain',
    it: 'Italy',
    ie: 'Ireland',
    ch: 'Switzerland',
    se: 'Sweden',
    pl: 'Poland',
    in: 'India',
    sg: 'Singapore',
};

const NON_LOCATION_PATTERN =
    /^(?:(?:careers?|jobs?|open\s+positions?|openings?|hiring|join\s+us|apply|home|search|JR[-]?\d+.*)$|(?:job\s*id|req\s*id|requisition|ref|id)\b.*|(?:משרה|מס['׳"]?\s*משרה|מספר\s*משרה)(?:[\s:#-]|$).*)/i;

const NON_LOCATION_INDUSTRY_PATTERN =
    /\b(?:technology,\s*information|information\s+and\s+internet|information\s+technology|software\s+development|financial\s+services|business\s+consulting|marketing\s+and\s+advertising|computer\s+software|human\s+resources)\b/i;

const TRAILING_JOB_BOARD_SUFFIX =
    /\s*[|–—\-]\s*(?:LinkedIn|Glassdoor|Indeed|Greenhouse|Lever|Workday|Comeet|Ashby|ZipRecruiter|Monster|Wellfound|AngelList|Drushim|AllJobs|Careers?|Jobs?|Open\s+Positions?|Hiring)(?:\s+(?:Jobs?|Careers?|Hiring|Portal|Site))?\s*$/i;

const NON_COMPANY_TITLE_SEGMENT =
    /^(?:(?:careers?|jobs?|open\s+positions?|openings?|hiring|join\s+us|apply|junior|senior|mid[- ]?level|staff|lead|intern|student|full[- ]?time|part[- ]?time|hybrid|remote|on[- ]?site)$|(?:job\s*id|req\s*id)\b.*|רמה\s*[א-ת]['׳]?$|(?:משרה|מס['׳"]?\s*משרה|מספר\s*משרה)(?:[\s:#-]|$).*)/i;

const JOB_PROSE_SIGNAL_REGEX =
    /\b(?:responsibilities|requirements|qualifications|what you(?:'|’)ll do|what you bring|about the role|who you are|experience with|years of experience|b\.?sc\.?|computer science|software engineer|developer)\b|(?:תיאור\s+התפקיד|דרישות(?:\s+התפקיד)?|ניסיון\s+ב|פיתוח\s+תוכנה|תואר\s+במדעי|היקף\s+משרה)/i;

const FAILED_URL_CACHE_TTL_MS = 30 * 60 * 1000;
const FAILED_URL_CACHE_MAX_SIZE = 200;
const failedUrlCache = new Map();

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

const decodeHtmlEntities = (text = '') =>
    String(text)
        .replace(/\u00a0/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;|&apos;/gi, "'")
        .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
        .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));

const htmlToReadableText = (html = '') => {
    if (!html) return '';
    return decodeHtmlEntities(
        String(html)
            .replace(/<script[\s\S]*?<\/script>/gi, ' ')
            .replace(/<style[\s\S]*?<\/style>/gi, ' ')
            .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
            .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
            .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
            .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
            .replace(/<header[\s\S]*?<\/header>/gi, ' ')
            .replace(/<li[^>]*>/gi, '\n- ')
            .replace(/<br\s*\/?>/gi, '\n')
            .replace(/<\/(p|div|h[1-6]|section|article|tr|ul|ol)>/gi, '\n\n')
            .replace(/<[^>]+>/g, ' ')
    )
        .replace(/[ \t]+/g, ' ')
        .replace(/\n[ \t]+/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
};

const stripEmbeddedCodeBlobs = (text = '') => {
    return String(text || '')
        // Strip large backticked JSON / SPA hydration blobs (e.g. Eightfold `{"themeOptions":...}`)
        .replace(/`\{\s*"[^`]{120,}`/g, '')
        // Strip fenced JSON/CSS/JS blocks if present
        .replace(/```(?:json|css|javascript|js|html)\s*[\s\S]*?```/gi, '');
};

const cleanMalformedBoldHeadings = (text = '') => {
    return String(text || '')
        // Strip leading standalone "**Description**" glued onto another heading
        .replace(/^\s*\*\*Description\*\*\s*(?=\*\*)/i, '')
        // Convert 3+ asterisk wrapped headings like "****What to Expect - The Role****" or "****Requirements:****" into clean bold headings
        .replace(/\*{3,}([^*\n]{2,140}?)\*{3,}/g, '\n\n**$1**\n')
        // Separate bold heading glued directly to next sentence (e.g. "**Compensation And Benefits**Along with...")
        .replace(/\*\*([^*\n]{2,100}?)\*\*(?=[A-Z\u0590-\u05FF])/g, '**$1**\n');
};

const COOKIE_BANNER_HEADING =
    /^(?:#{1,4}\s*)?(?:we\s+value\s+your\s+privacy|your\s+privacy\s+choices|your\s+privacy\.\s*your\s+choice\.|cookie\s+(?:preferences|consent|settings|policy|notice|banner)|this\s+website\s+uses\s+(?:cookies|information-collection\s+technologies)|notice\s+of\s+right\s+to\s+opt[- ]out|customi[sz]e\s+consent\s+preferences|manage\s+consent\s+preferences|privacy\s+preference\s+center|כל\s+העוגיות\s+על\s+השולחן)\b/i;

const COOKIE_LINE_NOISE =
    /^(?:we\s+use\s+cookies\b|.*uses\s+(?:cookies|information-collection\s+technologies)\b|by\s+clicking\s+["']?accept\b|by\s+continuing\s+to\s+browse\s+the\s+site,\s+you\s+consent\b|(?:customi[sz]e|reject\s+all|accept\s+all|decline\s+all|confirm\s+my\s+choices|allow\s+all|manage\s+preferences|cookies?\s+settings|save\s+(?:my\s+)?preferences|ok)(?:\s+(?:reject\s+all|accept\s+all|decline\s+all|cancel|apply|ok))*$|-\s*\[[x ]\]\s*(?:(?:necessary|essential|functional|performance|analytics|marketing|advertising|uncategori[sz]ed|checkbox\s+label)\b.*)?$|powered\s+by\s*$|אנחנו\s+משתמשים\s+בעוגיות|המשך\s+גלישה\s+באתר\s+יסמן\s+לנו|אישור$|סגירה$)/i;

const stripInlineCookieBanners = (lines = []) => {
    const out = [];
    let inCookieBlock = false;
    let cookieBlockLines = 0;

    for (let i = 0; i < lines.length; i++) {
        const t = lines[i].trim();
        if (!t) {
            if (!inCookieBlock) out.push(lines[i]);
            continue;
        }

        if (!inCookieBlock && COOKIE_BANNER_HEADING.test(t)) {
            inCookieBlock = true;
            cookieBlockLines = 0;
            continue;
        }

        if (inCookieBlock) {
            cookieBlockLines += 1;
            if (/^top\s+of\s+page$/i.test(t)) {
                inCookieBlock = false;
                continue;
            }
            // Exit cookie block once a real job H1/H2 heading or job prose starts
            const isRealJobHeading =
                /^#{1,3}\s+\S/.test(t) &&
                !COOKIE_BANNER_HEADING.test(t) &&
                !/^#{1,4}\s*(?:essential|necessary|functional|performance|analytics|marketing|advertising|advertisement|uncategori[sz]ed|cookie|privacy|consent|details|about)\b/i.test(t);

            if (isRealJobHeading || JOB_PROSE_SIGNAL_REGEX.test(t) || cookieBlockLines > 70) {
                inCookieBlock = false;
                out.push(lines[i]);
            }
            continue;
        }

        if (COOKIE_LINE_NOISE.test(t)) continue;
        out.push(lines[i]);
    }

    return out;
};

const cleanJinaMarkdown = (markdown = '') => {
    if (!markdown) return '';
    let text = stripEmbeddedCodeBlobs(String(markdown))
        .replace(/\u00a0/g, ' ')
        .replace(/\r\n/g, '\n')
        // Remove Jina metadata preamble if plain markdown mode was returned
        .replace(/^Title:.*\n/i, '')
        .replace(/^URL Source:.*\n/i, '')
        .replace(/^Markdown Content:\s*\n/i, '')
        // Strip markdown image embeds ![alt](url)
        .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
        // Strip empty markdown links [](url) (nav logos, social icons)
        .replace(/\[\s*\]\([^)]*\)/g, '')
        // Keep link label text, drop long tracking URLs
        .replace(/\[([^\]]{1,120})\]\((https?:\/\/[^)]+)\)/g, '$1');

    text = cleanMalformedBoldHeadings(text);

    // Drop bullets that are now empty (e.g. social share link lists) and trivial nav tokens
    let lines = text
        .split('\n')
        .map((line) => line.replace(/[ \t]+/g, ' ').trimEnd())
        .filter((line) => {
            const t = line.trim();
            if (/^[-*•]\s*$/.test(t)) return false;
            if (/^(?:<\s*back|back|skip\s+to\s+main\s+content\.?|top\s+of\s+page|bottom\s+of\s+page|use\s+tab\s+to\s+navigate\s+through\s+the\s+menu\s+items\.?|sign\s+in|log\s+in|search\s+for\s+jobs|apply|apply\s+now|save|share\s+(?:this\s+)?(?:position|job)|accessibility\s+mode|all\s+jobs|terms\s*&\s*policies(?:·cookies)?)$/i.test(t)) return false;
            if (/^.{1,80}\s+page\s+is\s+loaded$/i.test(t)) return false;
            if (/^(?:"?(?:facebook|twitter|linkedin|email|whatsapp)"?\s*\)?\s*){2,}$/i.test(t)) return false;
            return true;
        });

    lines = stripInlineCookieBanners(lines);

    // If there's an H1 job title near the top, strip pre-title site navigation links
    const firstH1Index = lines.findIndex((l) => /^#\s+\S/.test(l.trim()));
    if (firstH1Index > 0 && firstH1Index <= 40) {
        const preText = lines.slice(0, firstH1Index).join(' ');
        // Only strip preamble if it's short nav menu boilerplate (< 600 chars)
        if (preText.length < 600) {
            lines = lines.slice(firstH1Index);
        }
    }

    // Trim trailing application forms, chatbots, accessibility widgets & site footers once sufficient job content has been collected
    const FOOTER_OR_FORM_PATTERNS = [
        /^#{0,4}\s*apply\s+(?:here|now|this\s+role|for\s+this\s+(?:job|position|role))\b/i,
        /^#{0,4}\s*submit\s+your\s+application\b/i,
        /^#{0,4}\s*thanks\s+for\s+submitting!?$/i,
        /^(?:first\s+name|cv\s+upload|upload\s+supported\s+file|tell\s+us\s+about\s+yourself)\s*$/i,
        /^#{1,4}\s*(?:cheers!|oops\.\.\.|similar\s+jobs|related\s+jobs|follow\s+us|sitemap)\b/i,
        /^(?:©|copyright(?:\s*©)?)\s*(?:20\d{2}\b|\S)/i,
        /^privacy\s+(?:notice|policy)\s*(?:terms\s+of\s+use|.*cookie)/i,
        /^terms\s+of\s+use\s*\|\s*privacy\s+policy/i,
        /^applicant\s+privacy\s+policy/i,
        /^terms\s*&\s*policies/i,
        /^powered\s+by\s+/i,
        /^follow\s+us\s*$/i,
        /^bottom\s+of\s+page\s*$/i,
        /^join\s+our\s+talents?\s+network\b/i,
        /^(?:bot\s+message|chatbot\s+user\s+input\s+box)\b/i,
        /^(?:\*\s*)?[❓︎⚠︎►︎➕︎➖︎✔︎\uFE0E\uFE0F]*\s*(?:ניווט\s+מהיר|הגדלת\s+זום|הקראה\s+קולית|סמן\s+עכבר|ניווט\s+מקלדת|הסתרת\s+הטקסט\s+בדף|סימון\s+כל\s+הקישורים|תפריט\s+נגישות)/,
        /^במסירת\s+הפרטים\s+אני\s+מסכים/,
    ];

    let keptChars = 0;
    const trimmedLines = [];
    for (const line of lines) {
        const t = line.trim();
        if (keptChars >= 300 && FOOTER_OR_FORM_PATTERNS.some((re) => re.test(t))) {
            // Also drop an immediately preceding orphan "Join Us" form intro line
            while (trimmedLines.length > 0 && !trimmedLines[trimmedLines.length - 1].trim()) {
                trimmedLines.pop();
            }
            if (trimmedLines.length > 0 && /^#{0,4}\s*join\s+us\s*$/i.test(trimmedLines[trimmedLines.length - 1].trim())) {
                trimmedLines.pop();
            }
            break;
        }
        trimmedLines.push(line);
        keptChars += t.length;
    }

    return normalizeMultilineText(trimmedLines.join('\n'));
};

const GENERIC_NON_ROLE_TITLES = /^(?:(?:job\s+)?opportunit(?:y|ies)|careers?|jobs?|open\s+positions?|current\s+openings?|all\s+jobs?|home|search\s+jobs?|work\s+with\s+us|join\s+(?:us|our\s+team))$/i;

const cleanRoleTitlePrefix = (title = '') =>
    String(title || '')
        .replace(/^(?:job\s+opportunity|job\s+opening|career\s+opportunity|open\s+position|position|role|hiring|apply\s+for)\s*[:\-–—]\s*/i, '')
        .trim();

const isCookieConsentDump = (text = '') => {
    const raw = String(text || '');
    if (!raw) return false;
    const lower = raw.toLowerCase();

    const storageDurationHits = (lower.match(/maximum storage duration/g) || []).length;
    const cookieTypeHits = (lower.match(/type:\s*(?:http cookie|html local storage|indexeddb|pixel tracker)/g) || []).length;
    const providerHits = (lower.match(/learn more about this provider/g) || []).length;
    const checkboxLabelHits = (lower.match(/checkbox label/g) || []).length;

    if (storageDurationHits >= 2 || cookieTypeHits >= 2 || providerHits >= 3 || checkboxLabelHits >= 3) {
        return true;
    }

    const head = lower.slice(0, 700);
    const hasCookieBanner =
        head.includes('this website uses cookies') ||
        head.includes('consent selection') ||
        head.includes('cookiebot') ||
        head.includes('onetrust') ||
        head.includes('your privacy choices') ||
        head.includes('your privacy. your choice.') ||
        head.includes('כל העוגיות על השולחן') ||
        head.includes('אנחנו משתמשים בעוגיות');

    if (hasCookieBanner) {
        if (!JOB_PROSE_SIGNAL_REGEX.test(lower)) return true;
    }

    return false;
};

const isExpiredOrErrorJobPage = (text = '', title = '') => {
    const cleanTitle = String(title || '').trim();
    if (cleanTitle && EXPIRED_TITLE_PATTERNS.some((re) => re.test(cleanTitle))) {
        return true;
    }

    const raw = String(text || '').trim();
    if (!raw) return false;
    const lower = raw.toLowerCase();
    const hasJobProse = JOB_PROSE_SIGNAL_REGEX.test(lower);

    if ((!hasJobProse || raw.length < 1200) && EXPIRED_BODY_SIGNALS.some((sig) => lower.includes(sig))) {
        return true;
    }

    return false;
};

const isNonJobMarketingHomepage = (text = '', title = '', cleanUrl = '') => {
    if (!cleanUrl) return false;
    try {
        const parsed = new URL(cleanUrl);
        const path = parsed.pathname.toLowerCase();
        // Only apply when the requested URL clearly targeted a specific job/career posting
        const looksLikeJobPath = /\/(?:careers?\/co\/|jobs?\/|job-offers?\/|positions?\/|vacancy\/|career\/[^/]+)/i.test(path);
        if (!looksLikeJobPath) return false;
    } catch {
        return false;
    }

    const raw = String(text || '');
    if (JOB_PROSE_SIGNAL_REGEX.test(raw)) return false;

    const lower = raw.toLowerCase();
    const marketingHits = [
        'trusted by hundreds of enterprises',
        'request a demo',
        'book a demo',
        'get started free',
        'schedule a demo',
        'start free trial',
        'powered by runtime ai',
    ].filter((phrase) => lower.includes(phrase)).length;

    return marketingHits >= 1;
};

const isCodeOrConfigDump = (text = '') => {
    const raw = String(text || '').trim();
    if (!raw) return false;

    const head = raw.slice(0, 1500);
    if (
        /^`?\{\s*"(?:themeOptions|navbarData|customTheme|configPath|stylesheets|__NEXT_DATA__|props)"/i.test(head) ||
        (head.includes('!important') && (head.match(/!important/g) || []).length >= 3)
    ) {
        return true;
    }

    const cssDeclHits = (raw.slice(0, 4000).match(/(?:!important|background-color\s*:|font-size\s*:|margin-top\s*:|display\s*:\s*(?:flex|none|block))/gi) || []).length;
    if (cssDeclHits >= 5) {
        return true;
    }

    const sample = raw.slice(0, 3000);
    const syntaxChars = (sample.match(/[{}"';]/g) || []).length;
    if (sample.length >= 200 && syntaxChars / sample.length > 0.14) {
        return true;
    }

    return false;
};

const isJobDirectoryListing = (text = '', title = '') => {
    const raw = String(text || '');
    if (!raw) return false;
    const lower = raw.toLowerCase();

    const hasSingleJobSections =
        /\b(?:responsibilities|requirements|qualifications|what you(?:'|’)ll do|what you bring|about the role|who you are)\b/i.test(lower);
    if (hasSingleJobSections) return false;

    let signals = 0;
    if (/^#{1,3}\s*(?:current\s+openings|open\s+positions|all\s+open\s+roles|open\s+jobs|job\s+openings)\b/im.test(raw)) {
        signals += 2;
    }
    if (/^\d+\s+jobs?\s*$/im.test(raw)) {
        signals += 2;
    }
    const postedDaysHits = (raw.match(/posted\s+\d+\s+days?\s+ago/gi) || []).length;
    if (postedDaysHits >= 3) {
        signals += 2;
    }
    const filterCheckboxHits = (raw.match(/\[\s*x?\s*\]\s*[^\n]+\(\d+\)/gi) || []).length;
    if (filterCheckboxHits >= 3) {
        signals += 2;
    }
    if (/\bselect all\s+clear\b/i.test(raw)) {
        signals += 1;
    }
    const jobRowBullets = (raw.match(/^\*\s+[^\n]+\s+\*\s+[^\n]+$/gm) || []).length;
    if (jobRowBullets >= 5) {
        signals += 2;
    }
    if (GENERIC_NON_ROLE_TITLES.test(String(title || '').trim())) {
        signals += 1;
    }

    return signals >= 3;
};

const isNonJobLinkedInUrl = (cleanUrl = '') => {
    try {
        const parsed = new URL(cleanUrl);
        if (!/(?:^|\.)linkedin\.com$/i.test(parsed.hostname)) return false;
        return /^\/(?:company|in|school|showcase|posts|feed|pulse|events|groups)(?:\/|$)/i.test(parsed.pathname);
    } catch {
        return false;
    }
};

const isLinkedInCompanyPage = (text = '') => {
    const raw = String(text || '');
    if (!raw) return false;
    const lower = raw.toLowerCase();
    const hasSingleJobSections =
        /\b(?:responsibilities|requirements|qualifications|what you(?:'|’)ll do|what you bring|about the role|who you are)\b/i.test(lower);
    if (hasSingleJobSections) return false;

    let signals = 0;
    if (/\breport this company\b/i.test(raw)) signals += 2;
    if (/\bview all [\d,]+ employees\b/i.test(raw)) signals += 2;
    if (/\bemployees at\b/i.test(raw)) signals += 1;
    if (/\bsimilar pages\b/i.test(raw)) signals += 1;
    if (/\bbrowse jobs\b/i.test(raw) && /\bopen jobs\b/i.test(raw)) signals += 2;
    return signals >= 3;
};

const normalizeLocation = (rawLocation = '') => {
    let loc = String(rawLocation || '')
        .replace(/\u00a0/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    if (!loc) return '';

    // Strip UI prefixes like Workday "locations Tel Aviv, Israel" or "Location: ..."
    loc = loc.replace(/^(?:locations?|מיקום|אזור)\s*[:\-–—]?\s+/i, '').trim();

    // Strip trailing job-board / site branding suffixes (e.g. "| LinkedIn Jobs", "| LinkedIn", "- Glassdoor")
    for (let i = 0; i < 2; i++) {
        const stripped = loc.replace(TRAILING_JOB_BOARD_SUFFIX, '').trim();
        if (stripped === loc) break;
        loc = stripped;
    }

    if (
        !loc ||
        NON_LOCATION_PATTERN.test(loc) ||
        NON_LOCATION_INDUSTRY_PATTERN.test(loc) ||
        isBlockedTitle(loc) ||
        isDomainOnlyLabel(loc)
    ) {
        return '';
    }

    // Expand trailing 2/3-letter ISO country codes (e.g. "Petah Tikva, il" -> "Petah Tikva, Israel")
    loc = loc.replace(/,\s*([a-z]{2,3})$/i, (full, code) => {
        const mapped = ISO_COUNTRY_NAMES[code.toLowerCase()];
        return mapped ? `, ${mapped}` : full;
    });

    // Deduplicate redundant ", Israel, Israel"
    loc = loc.replace(/,\s*(Israel|United States|United Kingdom|Germany|France|Canada|Australia),\s*\1$/i, ', $1');

    return loc;
};

const extractLocationFromHeaderLines = (markdown = '') => {
    const lines = String(markdown || '')
        .replace(/\r\n?/g, '\n')
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);

    const LOCATION_BADGE_SUFFIX = /\s+(?:(?:entry|mid|mid-senior|senior|staff|lead|principal|junior|associate|intern|full[- ]time|part[- ]time|contract|temporary|hybrid|remote|on[- ]site)\b[\s·|/-]*)+$/i;

    for (let i = 0; i < Math.min(lines.length, 15); i++) {
        const line = lines[i];
        if (/^#{1,3}\s*(?:description|about|responsibilities|requirements)\b/i.test(line)) break;
        if (line.startsWith('#') || line.startsWith('*') || line.startsWith('-')) continue;
        if (line.length > 90 || line.length < 4) continue;

        // Strip Workday / UI prefix "locations Tel Aviv, Israel"
        let candidate = line.replace(/^(?:locations?|מיקום)\s*[:\-–—]?\s+/i, '').trim();
        // Strip trailing "| Department" pipe metadata (e.g. "Netanya/Tel Aviv, Israel | Technical Support")
        candidate = candidate.split(/\s*\|\s*/)[0].trim();
        // Strip trailing seniority / employment badges (e.g. "Ramat Gan, Israel, IL Senior Full-time")
        candidate = candidate.replace(LOCATION_BADGE_SUFFIX, '').trim();
        // Collapse redundant country + 2-letter code like "Ramat Gan, Israel, IL" -> "Ramat Gan, Israel"
        candidate = candidate.replace(/,\s*(Israel|United States|United Kingdom|Germany|France|Canada|Australia),\s*[A-Z]{2}$/i, ', $1').trim();

        // Must look like "City, Country/Region" (at least one comma, letters only + basic punctuation, no sentences or industry phrases)
        if (
            candidate.includes(',') &&
            candidate.length <= 65 &&
            !/[.!?]/.test(candidate) &&
            !/\band\b/i.test(candidate) &&
            !NON_LOCATION_INDUSTRY_PATTERN.test(candidate) &&
            /^[A-Za-z\u0590-\u05FF][A-Za-z\u0590-\u05FF\s/'-]+,\s*[A-Za-z\u0590-\u05FF][A-Za-z\u0590-\u05FF\s,'-]+$/.test(candidate)
        ) {
            const normalized = normalizeLocation(candidate);
            if (normalized) return normalized;
        }
    }

    return '';
};

const isBlockedTitle = (title = '') => {
    const clean = String(title || '').trim();
    if (!clean) return false;
    return BLOCKED_TITLE_PATTERNS.some((re) => re.test(clean));
};

const isAuthWallOrBlocked = (text = '', title = '') => {
    if (isBlockedTitle(title)) return true;

    const fullText = String(text || '').trim();
    if (!fullText) return true;

    const sample = fullText.slice(0, 2500).toLowerCase();
    const isShortOrMedium = fullText.length < 3000;

    if (isShortOrMedium && BLOCKED_BODY_SIGNALS.some((sig) => sample.includes(sig))) {
        return true;
    }

    if (isShortOrMedium && /\bcloudflare\b[\s\S]{0,400}\bray\s+id\b/i.test(sample)) {
        return true;
    }

    if (fullText.length < 1800 && /\bcaptcha\b/i.test(sample)) {
        return true;
    }

    return false;
};

const countMeaningfulWords = (text = '') => {
    const cleaned = String(text || '')
        .replace(/https?:\/\/\S+/gi, ' ')
        .replace(/[^A-Za-z0-9\u0590-\u05FF\u0600-\u06FF]+/g, ' ')
        .trim();
    if (!cleaned) return 0;
    return cleaned.split(/\s+/).filter((w) => w.length >= 2).length;
};

const isDomainOnlyLabel = (val = '') => {
    const trimmed = String(val || '').trim();
    return /^(?:https?:\/\/)?(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(trimmed);
};

const sanitizeMetadataField = (val = '', { isRole = false, isCompany = false } = {}) => {
    let trimmed = String(val || '')
        .replace(/\u00a0/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    if (!trimmed) return '';
    if (isRole) {
        trimmed = cleanRoleTitlePrefix(trimmed);
        // Strip orphan leading/trailing separator punctuation like "| Microsoft Careers" or "in |"
        trimmed = trimmed.replace(/^[\s|–—\-:]+|[\s|–—\-:]+$/g, '').trim();
        if (/^(?:in|at|for|of|the)$/i.test(trimmed)) return '';
    }
    if (!trimmed) return '';
    if (isBlockedTitle(trimmed) || isDomainOnlyLabel(trimmed)) return '';
    if (isRole && GENERIC_NON_ROLE_TITLES.test(trimmed)) return '';
    if (isCompany && NON_COMPANY_TITLE_SEGMENT.test(trimmed)) return '';
    return trimmed;
};

const validateExtractedJob = (job, { structured = false } = {}) => {
    if (!job || typeof job !== 'object') return null;

    const rawTitle = String(job.roleTitle || '').trim();
    const description = normalizeMultilineText(String(job.description || '').replace(/\u00a0/g, ' '));
    if (
        isAuthWallOrBlocked(description, rawTitle) ||
        isExpiredOrErrorJobPage(description, rawTitle) ||
        isCookieConsentDump(description) ||
        isCodeOrConfigDump(description) ||
        isJobDirectoryListing(description, rawTitle) ||
        isLinkedInCompanyPage(description)
    ) {
        return null;
    }

    const minChars = structured ? 60 : 120;
    const minWords = structured ? 10 : 18;
    if (description.length < minChars || countMeaningfulWords(description) < minWords) {
        return null;
    }

    return {
        roleTitle: sanitizeMetadataField(rawTitle, { isRole: true }),
        company: sanitizeMetadataField(job.company || '', { isCompany: true }),
        location: normalizeLocation(job.location || ''),
        jobLink: job.jobLink || '',
        description,
    };
};

const extractLocationFromJsonLd = (jobLocation) => {
    const loc = Array.isArray(jobLocation) ? jobLocation[0] : jobLocation;
    if (!loc) return '';
    if (typeof loc === 'string') return loc.trim();
    const addr = loc.address;
    if (typeof addr === 'string') return addr.trim();
    if (addr && typeof addr === 'object') {
        return [addr.addressLocality, addr.addressRegion, addr.addressCountry]
            .filter((part) => typeof part === 'string' && part.trim())
            .join(', ');
    }
    return typeof loc.name === 'string' ? loc.name.trim() : '';
};

const findJobPostingNode = (node) => {
    if (!node) return null;
    if (Array.isArray(node)) {
        for (const item of node) {
            const found = findJobPostingNode(item);
            if (found) return found;
        }
        return null;
    }
    if (typeof node !== 'object') return null;
    const type = node['@type'];
    const isJobPosting =
        type === 'JobPosting' || (Array.isArray(type) && type.includes('JobPosting'));
    if (isJobPosting) return node;
    if (node['@graph']) return findJobPostingNode(node['@graph']);
    return null;
};

const extractJobPostingJsonLd = (html = '') => {
    const scriptRegex = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
    let match;
    while ((match = scriptRegex.exec(html)) !== null) {
        try {
            const parsed = JSON.parse(match[1].trim());
            const posting = findJobPostingNode(parsed);
            if (posting) {
                const company =
                    typeof posting.hiringOrganization === 'string'
                        ? posting.hiringOrganization
                        : posting.hiringOrganization?.name || '';
                const roleTitle = typeof posting.title === 'string' ? posting.title.trim() : '';
                const location = extractLocationFromJsonLd(posting.jobLocation);
                const description = posting.description
                    ? htmlToReadableText(posting.description)
                    : '';
                return {
                    roleTitle: decodeHtmlEntities(roleTitle),
                    company: decodeHtmlEntities(company),
                    location: decodeHtmlEntities(location),
                    description,
                };
            }
        } catch {
            // Ignore malformed JSON-LD blocks
        }
    }
    return null;
};

const extractHtmlTitle = (html = '') => {
    const ogTitle =
        html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ||
        html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i);
    if (ogTitle?.[1]) return decodeHtmlEntities(ogTitle[1]).trim();
    const titleTag = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    return titleTag?.[1] ? decodeHtmlEntities(titleTag[1]).replace(/\s+/g, ' ').trim() : '';
};

const extractHtmlSiteName = (html = '') => {
    const ogSite =
        html.match(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']/i) ||
        html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:site_name["']/i) ||
        html.match(/<meta[^>]+name=["']application-name["'][^>]+content=["']([^"']+)["']/i);
    if (!ogSite?.[1]) return '';
    const candidate = decodeHtmlEntities(ogSite[1])
        .replace(/\s+(?:careers|jobs|hiring)\s*$/i, '')
        .trim();
    if (!candidate || NON_COMPANY_TITLE_SEGMENT.test(candidate) || GENERIC_ATS_HOST_STEMS.has(candidate.toLowerCase())) {
        return '';
    }
    return candidate;
};

const extractGreenhouseBoardTokenFromHtml = (html = '') => {
    const m = String(html || '').match(
        /boards(?:-api)?\.greenhouse\.io\/(?:embed\/job_board(?:\/js)?\?[^"'\s]*?for=|v1\/boards\/)([a-z0-9_-]+)/i
    );
    return m?.[1] ? m[1].trim() : '';
};

const inferCompanyFallback = (cleanUrl = '', markdown = '', htmlSiteName = '') => {
    if (htmlSiteName) return htmlSiteName;

    const raw = String(markdown || '');
    // "# Role @ Company"
    const h1AtMatch = raw.match(/^#\s+[^\n]+?\s+@\s+([^\n]+)$/m);
    if (h1AtMatch?.[1]) {
        const cleaned = sanitizeMetadataField(h1AtMatch[1], { isCompany: true });
        if (cleaned) return cleaned;
    }
    // "# Careers at Genesys" / "# CAREERS AT NVIDIA"
    const careersAtMatch = raw.match(/^#{1,2}\s*careers?\s+at\s+([^\n|—–-]{2,60})$/im);
    if (careersAtMatch?.[1]) {
        const cleaned = sanitizeMetadataField(careersAtMatch[1], { isCompany: true });
        if (cleaned) return cleaned;
    }

    if (cleanUrl) {
        try {
            const parsed = new URL(cleanUrl);
            const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
            // Workday: <tenant>.wd1.myworkdayjobs.com
            const wdMatch = host.match(/^([a-z0-9-]+)\.wd\d+\.myworkdayjobs\.com$/i);
            if (wdMatch?.[1]) return humanizeSlug(wdMatch[1]);
            // Amazon jobs
            if (host === 'amazon.jobs') return 'Amazon';
            // Dedicated company career subdomains: careers.hpe.com, jobs.apple.com, join.jfrog.com, apply.careers.microsoft.com
            const subMatch = host.match(/^(?:apply\.)?(?:careers?|jobs?|join|makers)\.(?:careers?\.)?([a-z0-9-]+)\.[a-z.]+$/i);
            if (subMatch?.[1] && !GENERIC_ATS_HOST_STEMS.has(subMatch[1])) {
                return humanizeSlug(subMatch[1]);
            }
        } catch {
            // ignore
        }
    }

    return '';
};

const splitCompanyAndLocation = (rawCompany = '') => {
    const trimmed = String(rawCompany || '').trim();
    if (!trimmed) return { company: '', location: '' };

    // Split em-dash / en-dash separators like "Plus500™ — Tel Aviv-Yafo, Tel Aviv District, Israel"
    const emDashMatch = trimmed.match(/^(.+?)\s+[—–]\s+(.+)$/);
    if (emDashMatch) {
        return { company: emDashMatch[1].trim(), location: emDashMatch[2].trim() };
    }

    return { company: trimmed, location: '' };
};

const parseRoleAndCompanyFromTitle = (pageTitle = '', cleanUrl = '', knownCompany = '') => {
    if (!pageTitle || isBlockedTitle(pageTitle)) return { roleTitle: '', company: '', location: '' };
    let cleaned = String(pageTitle).replace(/\u00a0/g, ' ').trim();
    for (let i = 0; i < 2; i++) {
        const stripped = cleaned.replace(TRAILING_JOB_BOARD_SUFFIX, '').trim();
        if (stripped === cleaned) break;
        cleaned = stripped;
    }

    // Strip trailing job-ID suffixes like "| מס' משרה: 132910" or "- משרה 4821, מספר משרה: 4821" or "| Job ID: 12345"
    cleaned = cleaned
        .replace(/\s*[|–—\-]\s*(?:job\s*id|req\s*id|requisition|משרה|מס['׳"]?\s*משרה|מספר\s*משרה)\s*[:#-]?\s*[\w\-,\s:]+$/i, '')
        .trim();

    // LinkedIn pattern: "Plus500™ hiring Web Software Engineer in Tel Aviv-Yafo, Tel Aviv District, Israel"
    const hiringMatch = cleaned.match(/^(.+?)\s+hiring\s+(.+?)(?:\s+in\s+(.+))?$/i);
    if (hiringMatch) {
        return {
            company: hiringMatch[1].trim(),
            roleTitle: cleanRoleTitlePrefix(hiringMatch[2].trim()),
            location: normalizeLocation(hiringMatch[3] || ''),
        };
    }

    // e.g. "Fullstack Developer at Gini-Apps" or "Fullstack Developer at Gini-Apps in Tel Aviv"
    const atMatch = cleaned.match(/^(.+?)\s+(?:at|@)\s+(.+?)(?:\s+in\s+(.+))?$/i);
    if (atMatch) {
        const split = splitCompanyAndLocation(atMatch[2].trim());
        return {
            roleTitle: cleanRoleTitlePrefix(atMatch[1].trim()),
            company: sanitizeMetadataField(split.company, { isCompany: true }),
            location: normalizeLocation(atMatch[3] || split.location || ''),
        };
    }

    const dashParts = cleaned.split(/\s+[–—\-|]\s+/).map((p) => p.trim()).filter(Boolean);
    if (dashParts.length >= 3) {
        const lastPart = dashParts[dashParts.length - 1];
        const midPart = dashParts[1];
        const loc = normalizeLocation(dashParts.slice(2).join(', '));
        const midIsCompany = !NON_COMPANY_TITLE_SEGMENT.test(midPart);
        const lastIsLoc = Boolean(loc) && !NON_LOCATION_PATTERN.test(lastPart);

        if (midIsCompany && lastIsLoc) {
            return {
                roleTitle: cleanRoleTitlePrefix(dashParts[0]),
                company: midPart,
                location: loc,
            };
        }
        // Fallback when trailing segments were non-location / non-company (e.g. role subtitle)
        return {
            roleTitle: cleanRoleTitlePrefix(dashParts.slice(0, midIsCompany ? 1 : 2).join(' - ')),
            company: midIsCompany ? midPart : (knownCompany || ''),
            location: lastIsLoc ? loc : '',
        };
    }
    if (dashParts.length === 2) {
        const second = dashParts[1];
        // If second part is a non-company level/track (e.g. "רמה א׳", "Junior") or doesn't match knownCompany when knownCompany is set
        if (NON_COMPANY_TITLE_SEGMENT.test(second)) {
            return {
                roleTitle: cleanRoleTitlePrefix(cleaned),
                company: knownCompany || '',
                location: '',
            };
        }
        if (knownCompany && !second.toLowerCase().includes(knownCompany.toLowerCase()) && !knownCompany.toLowerCase().includes(second.toLowerCase())) {
            return {
                roleTitle: cleanRoleTitlePrefix(cleaned),
                company: knownCompany,
                location: '',
            };
        }
        // Guard against "<Role> - <Subteam/Product>" (e.g. "AI Builder - Agents & Gateway" on earnix.com)
        if (second.includes('&') && cleanUrl) {
            try {
                const hostBase = new URL(cleanUrl).hostname.replace(/^www\./i, '').split('.')[0].toLowerCase();
                if (hostBase && !second.toLowerCase().includes(hostBase)) {
                    return {
                        roleTitle: cleanRoleTitlePrefix(cleaned),
                        company: '',
                        location: '',
                    };
                }
            } catch {
                // ignore invalid url
            }
        }
        const split = splitCompanyAndLocation(second);
        return {
            roleTitle: cleanRoleTitlePrefix(dashParts[0]),
            company: sanitizeMetadataField(split.company, { isCompany: true }),
            location: normalizeLocation(split.location),
        };
    }
    return { roleTitle: cleanRoleTitlePrefix(cleaned), company: knownCompany || '', location: '' };
};

const isLinkedInJobContent = (cleanUrl = '', rawMarkdown = '') => {
    if (/linkedin\.com\/jobs/i.test(cleanUrl)) return true;
    const sample = String(rawMarkdown || '').slice(0, 4000);
    return (
        /Join to apply for the \*\*.+?\*\* role at \*\*.+?\*\*/i.test(sample) ||
        /Sign in to access AI-powered advices/i.test(sample) ||
        /Referrals increase your chances of interviewing at/i.test(String(rawMarkdown || ''))
    );
};

/**
 * Extracts exact roleTitle, company, and location from a LinkedIn public job page markdown
 * and strips LinkedIn navigation, repeated login cards, AI-fit upsells, and footer alerts.
 */
const extractLinkedInJobFromMarkdown = (rawMarkdown = '', pageTitle = '') => {
    const raw = String(rawMarkdown || '').replace(/\r\n?/g, '\n');
    const titleMeta = parseRoleAndCompanyFromTitle(pageTitle);

    let roleTitle = '';
    let company = '';
    let location = '';

    // 1. Highest-precision metadata: "Join to apply for the **Role** role at **Company**"
    const joinApplyMatch = raw.match(/Join to apply for the \*\*([^*\n]+?)\*\* role at \*\*([^*\n]+?)\*\*/i);
    if (joinApplyMatch) {
        roleTitle = joinApplyMatch[1].trim();
        company = joinApplyMatch[2].trim();
    }

    // 2. Company fallbacks from LinkedIn boilerplate phrases
    if (!company) {
        const companyPatterns = [
            /See who ([^\n]+?) has hired for this role/i,
            /Direct message the job poster from ([^\n]+)/i,
            /Referrals increase your chances of interviewing at ([^\n]+?) by \d+x/i,
        ];
        for (const re of companyPatterns) {
            const m = raw.match(re);
            if (m?.[1]?.trim()) {
                company = m[1].trim();
                break;
            }
        }
    }

    // 3. Role fallback from first H1 heading (ignoring generic LinkedIn H1s)
    if (!roleTitle) {
        const h1Match = raw.match(/^#\s+([^\n]+)$/m);
        if (h1Match?.[1] && !/linkedin/i.test(h1Match[1])) {
            roleTitle = h1Match[1].trim();
        }
    }

    // 4. Location from "Get notified about new ... jobs in **Location**"
    const alertLocMatch = raw.match(/Get notified about new [^\n]+? jobs in \*\*([^*\n]+?)\*\*/i);
    if (alertLocMatch?.[1]) {
        location = alertLocMatch[1].trim();
    }

    // 5. Location from "#### <Company> <Location>" header line
    if (!location) {
        const h4Match = raw.match(/^####\s+([^\n]+)$/m);
        if (h4Match?.[1]) {
            const h4Text = h4Match[1].trim();
            if (company && h4Text.toLowerCase().startsWith(company.toLowerCase())) {
                location = h4Text.slice(company.length).replace(/^[\s\-—–·|]+/, '').trim();
            } else {
                const split = splitCompanyAndLocation(h4Text);
                if (split.location) {
                    if (!company) company = split.company;
                    location = split.location;
                }
            }
        }
    }

    // 6. Merge title fallbacks & ensure company never carries "— Location"
    if (!roleTitle) roleTitle = titleMeta.roleTitle;
    if (!company) company = titleMeta.company;
    if (!location) location = titleMeta.location;

    const splitComp = splitCompanyAndLocation(company);
    if (splitComp.location) {
        company = splitComp.company;
        if (!location) location = splitComp.location;
    }

    // 7. Strip LinkedIn leading chrome & repeated sign-in boxes, and trailing footer/alerts
    const lines = raw.split('\n');

    const TRAILING_CUT_PATTERNS = [
        /^\s*Show more\s+Show less\s*$/i,
        /^\s*Referrals increase your chances of interviewing at\b/i,
        /^\s*See who you know\s*$/i,
        /^\s*Get notified about new\b/i,
        /^\s*Sign in to (?:set job alerts|create job alert)\b/i,
        /^\s*Set alert\s*$/i,
    ];

    // First find where the main job body ends (search after any initial preamble)
    let endIdx = lines.length;
    for (let i = 0; i < lines.length; i++) {
        const trimmed = lines[i].trim();
        if (i >= 5 && TRAILING_CUT_PATTERNS.some((re) => re.test(trimmed))) {
            endIdx = i;
            break;
        }
    }

    const preFooterLines = lines.slice(0, endIdx);

    // Find the end of the last pre-description LinkedIn sign-in / upsell / poster block
    const LEADING_ANCHOR_PATTERNS = [
        /you agree to LinkedIn[’']s\s+\[?User Agreement\]?/i,
        /^Direct message the job poster from\b/i,
        /^Am I a good fit for this job\?/i,
        /^\*\s*Report this job\s*$/i,
    ];

    let startIdx = 0;
    let lastAnchorType = '';
    for (let i = 0; i < preFooterLines.length; i++) {
        const t = preFooterLines[i].trim();
        if (LEADING_ANCHOR_PATTERNS[0].test(t)) {
            startIdx = i + 1;
            lastAnchorType = 'cookie';
        } else if (LEADING_ANCHOR_PATTERNS[1].test(t)) {
            startIdx = i + 1;
            lastAnchorType = 'poster';
        } else if (LEADING_ANCHOR_PATTERNS[2].test(t) || LEADING_ANCHOR_PATTERNS[3].test(t)) {
            if (i + 1 > startIdx) {
                startIdx = i + 1;
                lastAnchorType = 'cta';
            }
        }
    }

    // If anchored at "Direct message the job poster from ...", skip the poster name & "### <Poster Name>" lines
    if (lastAnchorType === 'poster') {
        let posterName = '';
        let cursor = startIdx;
        let skipped = 0;
        while (cursor < preFooterLines.length && skipped < 8) {
            const t = preFooterLines[cursor].trim();
            if (!t) {
                cursor += 1;
                continue;
            }
            if (!posterName && !t.startsWith('#') && t.length <= 60 && !/[.!?·]/.test(t)) {
                posterName = t;
                cursor += 1;
                skipped += 1;
                continue;
            }
            if (posterName && (t === `### ${posterName}` || t === `## ${posterName}` || t === posterName)) {
                cursor += 1;
                skipped += 1;
                continue;
            }
            break;
        }
        startIdx = cursor;
    }

    // Strip any leftover markdown image badges or sign-in form chrome at the head of the sliced body
    const bodyLines = preFooterLines
        .slice(startIdx)
        .filter((line) => !/^\s*!\[[^\]]*\]\([^)]*\)\s*$/.test(line));

    const bodyRaw = bodyLines.join('\n');
    const cleanedDesc = normalizeMultilineText(cleanMalformedBoldHeadings(bodyRaw));

    return {
        roleTitle,
        company,
        location: normalizeLocation(location),
        description: cleanedDesc,
    };
};

const extractElementInnerHtmlByClass = (html = '', classFragment = '') => {
    const startRegex = new RegExp(`<div[^>]*class=["'][^"']*${classFragment}[^"']*["'][^>]*>`, 'i');
    const match = startRegex.exec(html);
    if (!match) return '';

    const contentStart = match.index + match[0].length;
    const tagRegex = /<\/?div\b[^>]*>/gi;
    tagRegex.lastIndex = contentStart;

    let depth = 1;
    let m;
    while ((m = tagRegex.exec(html)) !== null) {
        if (m[0].startsWith('</')) {
            depth -= 1;
            if (depth === 0) {
                return html.slice(contentStart, m.index);
            }
        } else if (!m[0].endsWith('/>')) {
            depth += 1;
        }
    }
    return html.slice(contentStart);
};

const extractLinkedInGuestHtml = (html = '', cleanUrl = '', maxDescLen = 15000) => {
    const raw = String(html || '');
    if (!raw || !raw.includes('top-card-layout__title')) return null;

    const titleMatch = raw.match(/<h[12][^>]*class=["'][^"']*top-card-layout__title[^"']*["'][^>]*>([\s\S]*?)<\/h[12]>/i);
    const orgMatch =
        raw.match(/<a[^>]*class=["'][^"']*topcard__org-name-link[^"']*["'][^>]*>([\s\S]*?)<\/a>/i) ||
        raw.match(/<span[^>]*class=["'][^"']*topcard__flavor["'][^>]*>([\s\S]*?)<\/span>/i);
    const locMatch = raw.match(/<span[^>]*class=["'][^"']*topcard__flavor--bullet[^"']*["'][^>]*>([\s\S]*?)<\/span>/i);

    const descHtml = extractElementInnerHtmlByClass(raw, 'show-more-less-html__markup');
    if (!descHtml) return null;

    const roleTitle = titleMatch?.[1] ? decodeHtmlEntities(titleMatch[1].replace(/<[^>]+>/g, '')).trim() : '';
    const company = orgMatch?.[1] ? decodeHtmlEntities(orgMatch[1].replace(/<[^>]+>/g, '')).trim() : '';
    const location = locMatch?.[1] ? decodeHtmlEntities(locMatch[1].replace(/<[^>]+>/g, '')).trim() : '';
    const description = htmlToReadableText(descHtml).slice(0, maxDescLen);

    return validateExtractedJob(
        {
            roleTitle,
            company,
            location,
            jobLink: cleanUrl,
            description,
        },
        { structured: true }
    );
};

const humanizeSlug = (slug = '') =>
    String(slug || '')
        .replace(/[-_]+/g, ' ')
        .replace(/\b\w/g, (c) => c.toUpperCase())
        .trim();

/**
 * General public ATS JSON endpoints (documented, unauthenticated job-board APIs).
 * Only invoked when the URL explicitly matches a supported public ATS job URL.
 */
const fetchGreenhouseJob = async (boardToken, jobId, cleanUrl, maxDescLen, { strictExpiry = false } = {}) => {
    try {
        const res = await axios.get(
            `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(boardToken)}/jobs/${encodeURIComponent(jobId)}`,
            { timeout: 8000 }
        );
        const data = res?.data;
        if (res?.status === 200 && data && data.content) {
            const candidate = validateExtractedJob(
                {
                    roleTitle: decodeHtmlEntities(data.title || ''),
                    company: decodeHtmlEntities(data.company_name || humanizeSlug(boardToken)),
                    location: decodeHtmlEntities(data.location?.name || ''),
                    jobLink: cleanUrl,
                    description: htmlToReadableText(decodeHtmlEntities(data.content)).slice(0, maxDescLen),
                },
                { structured: true }
            );
            if (candidate) {
                return { source: 'ats_api', job: candidate, warning: null };
            }
        }
    } catch (err) {
        if (strictExpiry && (err?.response?.status === 404 || err?.response?.status === 410)) {
            return { expired: true };
        }
    }
    return null;
};

/**
 * General public ATS JSON & structured job-card endpoints (documented, unauthenticated).
 * Only invoked when the URL explicitly matches a supported public ATS / job-card URL.
 */
const tryFetchPublicAtsJob = async (cleanUrl, maxDescLen, { greenhouseBoardHint = '' } = {}) => {
    let parsed;
    try {
        parsed = new URL(cleanUrl);
    } catch {
        return null;
    }

    const host = parsed.hostname.toLowerCase();

    // 0. LinkedIn public guest job card: linkedin.com/jobs/view/<id> or ?currentJobId=<id>
    if (/(?:^|\.)linkedin\.com$/i.test(host) && /\/jobs/i.test(parsed.pathname)) {
        const viewMatch = parsed.pathname.match(/\/jobs\/view\/(?:[^/?#]*-)?(\d+)/i);
        const liJobId = viewMatch?.[1] || parsed.searchParams.get('currentJobId');
        if (liJobId && /^\d+$/.test(liJobId)) {
            try {
                const res = await axios.get(
                    `https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/${liJobId}`,
                    {
                        headers: { 'User-Agent': BROWSER_USER_AGENT, Accept: 'text/html' },
                        timeout: 8000,
                    }
                );
                if (res?.status === 200 && typeof res.data === 'string') {
                    const candidate = extractLinkedInGuestHtml(res.data, cleanUrl, maxDescLen);
                    if (candidate) {
                        return { source: 'linkedin_guest', job: candidate, warning: null };
                    }
                }
            } catch (err) {
                if (err?.response?.status === 404 || err?.response?.status === 410) {
                    return { expired: true };
                }
                // Rate-limited (429) or transient -> fall through cleanly to Jina LinkedIn parser
            }
        }
        return null;
    }

    // 1a. Greenhouse Direct: boards.greenhouse.io/<board>/jobs/<id> or job-boards(.eu).greenhouse.io/<board>/jobs/<id>
    const ghMatch = cleanUrl.match(/^https?:\/\/(?:job-)?boards(?:\.eu)?\.greenhouse\.io\/([^/?#]+)\/jobs\/(\d+)/i);
    if (ghMatch) {
        const [, boardToken, jobId] = ghMatch;
        return fetchGreenhouseJob(boardToken, jobId, cleanUrl, maxDescLen, { strictExpiry: true });
    }

    // 1b. Greenhouse Embedded on custom company domains via ?gh_jid=<id>
    const ghJid = parsed.searchParams.get('gh_jid');
    if (ghJid && /^\d+$/.test(ghJid)) {
        const hostLabels = host.replace(/^www\./, '').split('.');
        const guessedToken = hostLabels.length >= 2 ? hostLabels[hostLabels.length - 2] : '';
        const tokenToTry = greenhouseBoardHint || guessedToken;
        if (tokenToTry && !GENERIC_ATS_HOST_STEMS.has(tokenToTry)) {
            const ghRes = await fetchGreenhouseJob(tokenToTry, ghJid, cleanUrl, maxDescLen, {
                strictExpiry: Boolean(greenhouseBoardHint),
            });
            if (ghRes) return ghRes;
        }
    }

    // 2. Lever: jobs(.eu).lever.co/<company>/<uuid>
    const leverMatch = cleanUrl.match(/^https?:\/\/jobs(?:\.eu)?\.lever\.co\/([^/?#]+)\/([a-f0-9-]{8,})/i);
    if (leverMatch) {
        try {
            const [, companySlug, postingId] = leverMatch;
            const res = await axios.get(`https://api.lever.co/v0/postings/${encodeURIComponent(companySlug)}/${encodeURIComponent(postingId)}`, {
                timeout: 8000,
            });
            const data = res?.data;
            if (res?.status === 200 && data && (data.descriptionPlain || data.description)) {
                const listSections = Array.isArray(data.lists)
                    ? data.lists
                          .map((l) => `${l.text || ''}\n${htmlToReadableText(l.content || '')}`.trim())
                          .filter(Boolean)
                    : [];
                const combinedDesc = [
                    data.descriptionPlain || htmlToReadableText(data.description || ''),
                    ...listSections,
                    data.additionalPlain || htmlToReadableText(data.additional || ''),
                ]
                    .filter(Boolean)
                    .join('\n\n');

                const candidate = validateExtractedJob(
                    {
                        roleTitle: decodeHtmlEntities(data.text || ''),
                        company: humanizeSlug(companySlug),
                        location: decodeHtmlEntities(data.categories?.location || ''),
                        jobLink: cleanUrl,
                        description: combinedDesc.slice(0, maxDescLen),
                    },
                    { structured: true }
                );
                if (candidate) {
                    return { source: 'ats_api', job: candidate, warning: null };
                }
            }
        } catch (err) {
            if (err?.response?.status === 404 || err?.response?.status === 410) {
                return { expired: true };
            }
        }
    }

    // 3. SmartRecruiters: jobs.smartrecruiters.com/<company>/<postingId>
    const srMatch = cleanUrl.match(/^https?:\/\/jobs\.smartrecruiters\.com\/([^/?#]+)\/(\d+[^/?#]*)/i);
    if (srMatch) {
        try {
            const [, companySlug, rawPostingId] = srMatch;
            const postingId = rawPostingId.split('-')[0];
            const res = await axios.get(
                `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(companySlug)}/postings/${encodeURIComponent(postingId)}`,
                { timeout: 8000 }
            );
            const data = res?.data;
            const sections = data?.jobAd?.sections;
            if (res?.status === 200 && data && sections) {
                const descParts = [
                    sections.companyDescription?.text,
                    sections.jobDescription?.text,
                    sections.qualifications?.text,
                    sections.additionalInformation?.text,
                ]
                    .filter(Boolean)
                    .map((html) => htmlToReadableText(html));
                const loc = [data.location?.city, data.location?.region, data.location?.country]
                    .filter(Boolean)
                    .join(', ');
                const candidate = validateExtractedJob(
                    {
                        roleTitle: decodeHtmlEntities(data.name || ''),
                        company: decodeHtmlEntities(data.company?.name || humanizeSlug(companySlug)),
                        location: decodeHtmlEntities(loc),
                        jobLink: cleanUrl,
                        description: descParts.join('\n\n').slice(0, maxDescLen),
                    },
                    { structured: true }
                );
                if (candidate) {
                    return { source: 'ats_api', job: candidate, warning: null };
                }
            }
        } catch (err) {
            if (err?.response?.status === 404 || err?.response?.status === 410) {
                return { expired: true };
            }
        }
    }

    // 4. Ashby: jobs.ashbyhq.com/<org>/<uuid>
    const ashbyMatch = cleanUrl.match(/^https?:\/\/jobs\.ashbyhq\.com\/([^/?#]+)\/([a-f0-9-]{8,})/i);
    if (ashbyMatch) {
        try {
            const [, orgSlug, jobUuid] = ashbyMatch;
            const res = await axios.get(
                `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(orgSlug)}`,
                { timeout: 8000 }
            );
            const jobs = res?.data?.jobs;
            if (res?.status === 200 && Array.isArray(jobs)) {
                const match = jobs.find((j) => String(j.id || '').toLowerCase() === jobUuid.toLowerCase());
                if (match) {
                    const desc = match.descriptionPlain || htmlToReadableText(match.descriptionHtml || '');
                    const candidate = validateExtractedJob(
                        {
                            roleTitle: decodeHtmlEntities(match.title || ''),
                            company: decodeHtmlEntities(res.data?.organizationName || humanizeSlug(orgSlug)),
                            location: decodeHtmlEntities(match.location || ''),
                            jobLink: cleanUrl,
                            description: desc.slice(0, maxDescLen),
                        },
                        { structured: true }
                    );
                    if (candidate) {
                        return { source: 'ats_api', job: candidate, warning: null };
                    }
                } else if (jobs.length > 0) {
                    return { expired: true };
                }
            }
        } catch (err) {
            if (err?.response?.status === 404 || err?.response?.status === 410) {
                return { expired: true };
            }
        }
    }

    // 5. Workable: apply.workable.com/<org>/j/<shortcode>
    const workableMatch = cleanUrl.match(/^https?:\/\/apply\.workable\.com\/([^/?#]+)\/j\/([a-z0-9]+)/i);
    if (workableMatch) {
        try {
            const [, orgSlug, shortcode] = workableMatch;
            const res = await axios.get(
                `https://apply.workable.com/api/v2/accounts/${encodeURIComponent(orgSlug)}/jobs/${encodeURIComponent(shortcode)}`,
                { headers: { Accept: 'application/json' }, timeout: 8000 }
            );
            const data = res?.data;
            if (res?.status === 200 && data && data.description) {
                const descParts = [data.description, data.requirements, data.benefits]
                    .filter(Boolean)
                    .map((html) => htmlToReadableText(html));
                const loc = data.location
                    ? [data.location.city, data.location.region, data.location.country].filter(Boolean).join(', ')
                    : '';
                const candidate = validateExtractedJob(
                    {
                        roleTitle: decodeHtmlEntities(data.title || ''),
                        company: decodeHtmlEntities(data.company?.name || humanizeSlug(orgSlug)),
                        location: decodeHtmlEntities(loc),
                        jobLink: cleanUrl,
                        description: descParts.join('\n\n').slice(0, maxDescLen),
                    },
                    { structured: true }
                );
                if (candidate) {
                    return { source: 'ats_api', job: candidate, warning: null };
                }
            }
        } catch (err) {
            if (err?.response?.status === 404 || err?.response?.status === 410) {
                return { expired: true };
            }
        }
    }

    // 6. Eightfold PCS: <tenant>.eightfold.ai/careers/job/<id> OR white-label hosts with /careers/job/<id>?domain=<d> or /careers?...&domain=<d>&pid=<id>
    let efHost = '';
    let efJobId = '';
    let efDomain = '';

    const efDirectMatch = cleanUrl.match(/^https?:\/\/([a-z0-9-]+)\.eightfold\.ai\/careers\/job\/(\d+)/i);
    if (efDirectMatch) {
        efHost = `${efDirectMatch[1]}.eightfold.ai`;
        efJobId = efDirectMatch[2];
        efDomain = parsed.searchParams.get('domain') || `${efDirectMatch[1]}.com`;
    } else if (parsed.searchParams.get('domain')) {
        const pathJobMatch = parsed.pathname.match(/\/careers\/job\/(\d+)/i);
        const pidParam = parsed.searchParams.get('pid');
        const idCandidate = pathJobMatch?.[1] || (pidParam && /^\d+$/.test(pidParam) ? pidParam : '');
        if (idCandidate) {
            efHost = host;
            efJobId = idCandidate;
            efDomain = parsed.searchParams.get('domain');
        }
    }

    if (efHost && efJobId && efDomain) {
        try {
            const res = await axios.get(
                `https://${efHost}/api/apply/v2/jobs/${encodeURIComponent(efJobId)}?domain=${encodeURIComponent(efDomain)}`,
                {
                    headers: { Accept: 'application/json', 'User-Agent': BROWSER_USER_AGENT },
                    timeout: 8000,
                }
            );
            const data = res?.data;
            const rawDesc = data?.job_description || data?.description || '';
            if (res?.status === 200 && data && rawDesc) {
                const companyStem = efDomain.replace(/^www\./i, '').split('.')[0];
                const candidate = validateExtractedJob(
                    {
                        roleTitle: decodeHtmlEntities(data.name || data.title || ''),
                        company: humanizeSlug(companyStem),
                        location: decodeHtmlEntities(
                            Array.isArray(data.locations) ? data.locations[0] : (data.location || '')
                        ),
                        jobLink: cleanUrl,
                        description: htmlToReadableText(rawDesc).slice(0, maxDescLen),
                    },
                    { structured: true }
                );
                if (candidate) {
                    return { source: 'ats_api', job: candidate, warning: null };
                }
            }
        } catch (err) {
            if (err?.response?.status === 404 || err?.response?.status === 410) {
                return { expired: true };
            }
        }
    }

    return null;
};

/**
 * Scrape a single job posting page and return structured metadata + clean description text.
 * Strategy:
 * 1. Sanitize URL + resolve known shortener redirects + check negative cache.
 * 2. Stage 1 — Official public ATS & structured job-card endpoints (LinkedIn Guest, Greenhouse direct/embed, Lever, SmartRecruiters, Ashby, Workable, Eightfold direct/white-label).
 * 3. Stage 2 — Fast direct HTML fetch (instant 404/410 expired detection, JSON-LD JobPosting fast-path, og:site_name & embedded ATS token discovery).
 * 4. Stage 3 — Jina AI Reader fallback with universal EN/HE boilerplate stripping, metadata enrichment, and expired/blocked/directory guards.
 */
const scrapeJobPage = async (rawUrl) => {
    const initialUrl = validateSafeHttpUrl(rawUrl);
    const initialCacheKey = normalizeUrlCacheKey(initialUrl);

    const cachedInitial = getCachedFailure(initialCacheKey);
    if (cachedInitial) {
        const cachedErr = new AppError(cachedInitial.message, 422, cachedInitial.code);
        cachedErr.fromNegativeCache = true;
        throw cachedErr;
    }

    const cleanUrl = await resolveShortenerRedirect(initialUrl);
    const cacheKey = normalizeUrlCacheKey(cleanUrl);
    if (cacheKey !== initialCacheKey) {
        const cachedResolved = getCachedFailure(cacheKey);
        if (cachedResolved) {
            const cachedErr = new AppError(cachedResolved.message, 422, cachedResolved.code);
            cachedErr.fromNegativeCache = true;
            throw cachedErr;
        }
    }

    const recordBothCaches = (message, code) => {
        recordCachedFailure(initialCacheKey, message, code);
        if (cacheKey !== initialCacheKey) {
            recordCachedFailure(cacheKey, message, code);
        }
    };

    const MAX_DESC_LEN = 15000;
    const EXPIRED_MESSAGE = 'This job posting appears to be closed or no longer available.';
    const NON_JOB_PROFILE_MESSAGE =
        'This link points to a LinkedIn company or profile page rather than a specific job posting. Open a specific role and paste its direct link.';

    // ── Early reject: LinkedIn company/profile/feed URLs (not a job posting) ──
    if (isNonJobLinkedInUrl(cleanUrl)) {
        recordBothCaches(NON_JOB_PROFILE_MESSAGE, 'NOT_A_JOB_POSTING');
        throw new AppError(NON_JOB_PROFILE_MESSAGE, 422, 'NOT_A_JOB_POSTING');
    }

    // ── Stage 1: Official Public ATS & LinkedIn Guest Fast-Path ──
    const atsResult = await tryFetchPublicAtsJob(cleanUrl, MAX_DESC_LEN);
    if (atsResult?.expired) {
        recordBothCaches(EXPIRED_MESSAGE, 'JOB_EXPIRED');
        throw new AppError(EXPIRED_MESSAGE, 422, 'JOB_EXPIRED');
    }
    if (atsResult?.job) {
        return atsResult;
    }

    // ── Stage 2: Fast Direct HTML Fetch (404/410, JSON-LD, og:site_name, ATS embed discovery) ──
    let htmlJsonLd = null;
    let htmlText = '';
    let htmlTitle = '';
    let htmlSiteName = '';
    let htmlBlocked = false;
    let htmlExpired = false;
    let isDirectoryPage = false;
    let isCompanyProfilePage = false;

    const isLinkedInUrl = /(?:^|\.)linkedin\.com\/jobs/i.test(cleanUrl);
    if (!isLinkedInUrl) {
        try {
            const htmlRes = await axios.get(cleanUrl, {
                headers: {
                    'User-Agent': BROWSER_USER_AGENT,
                    Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
                },
                timeout: 6000,
                maxContentLength: 2 * 1024 * 1024,
            });
            if (htmlRes?.status === 200 && typeof htmlRes.data === 'string') {
                const rawHtml = htmlRes.data;
                htmlTitle = extractHtmlTitle(rawHtml);
                htmlSiteName = extractHtmlSiteName(rawHtml);
                htmlJsonLd = extractJobPostingJsonLd(rawHtml);

                // JSON-LD JobPosting fast-path (spotless structured data, zero cookie banners)
                if (htmlJsonLd && htmlJsonLd.description) {
                    const parsedTitle = parseRoleAndCompanyFromTitle(htmlTitle, cleanUrl, htmlSiteName);
                    const jsonLdCandidate = validateExtractedJob(
                        {
                            roleTitle: htmlJsonLd.roleTitle || parsedTitle.roleTitle,
                            company: htmlJsonLd.company || parsedTitle.company || inferCompanyFallback(cleanUrl, '', htmlSiteName),
                            location: htmlJsonLd.location || parsedTitle.location || '',
                            jobLink: cleanUrl,
                            description: htmlJsonLd.description.slice(0, MAX_DESC_LEN),
                        },
                        { structured: true }
                    );
                    if (jsonLdCandidate) {
                        return { source: 'jsonld', job: jsonLdCandidate, warning: null };
                    }
                }

                // If URL had ?gh_jid= and Stage 1 guessed wrong token, check HTML for exact Greenhouse embed token
                const ghTokenFromHtml = extractGreenhouseBoardTokenFromHtml(rawHtml);
                if (ghTokenFromHtml && /[?&]gh_jid=\d+/i.test(cleanUrl)) {
                    const embeddedGh = await tryFetchPublicAtsJob(cleanUrl, MAX_DESC_LEN, {
                        greenhouseBoardHint: ghTokenFromHtml,
                    });
                    if (embeddedGh?.expired) {
                        recordBothCaches(EXPIRED_MESSAGE, 'JOB_EXPIRED');
                        throw new AppError(EXPIRED_MESSAGE, 422, 'JOB_EXPIRED');
                    }
                    if (embeddedGh?.job) {
                        return embeddedGh;
                    }
                }

                htmlText = cleanJinaMarkdown(htmlToReadableText(rawHtml));
                if (isExpiredOrErrorJobPage(htmlText, htmlTitle)) {
                    htmlExpired = true;
                } else if (isLinkedInCompanyPage(htmlText)) {
                    isCompanyProfilePage = true;
                } else if (isJobDirectoryListing(htmlText, htmlTitle)) {
                    isDirectoryPage = true;
                } else {
                    htmlBlocked =
                        isAuthWallOrBlocked(htmlText, htmlTitle) ||
                        isCookieConsentDump(htmlText) ||
                        isCodeOrConfigDump(htmlText);
                }
            }
        } catch (err) {
            if (err instanceof AppError) throw err;
            const status = err?.response?.status;
            if (status === 404 || status === 410) {
                recordBothCaches(EXPIRED_MESSAGE, 'JOB_EXPIRED');
                throw new AppError(EXPIRED_MESSAGE, 422, 'JOB_EXPIRED');
            }
            // Transient / 403 / 429 / timeout -> fall through cleanly to Jina AI Reader
        }
    }

    // ── Stage 3: Jina AI Reader Fallback (JS-rendered SPAs, Workday, HRmony, LinkedIn fallback) ──
    let jinaContent = '';
    let jinaTitle = '';
    let jinaMeta = { roleTitle: '', company: '', location: '' };
    let jinaBlocked = false;
    let jinaExpired = false;

    try {
        const jinaUrl = `https://r.jina.ai/${cleanUrl}`;
        const jinaRes = await scheduleJinaRequest(
            () =>
                axios.get(jinaUrl, {
                    headers: buildJinaHeaders({
                        Accept: 'application/json',
                        'X-Return-Format': 'markdown',
                    }),
                    timeout: 25000,
                }),
            { priority: 'high' }
        );

        if (jinaRes?.status === 200 && jinaRes.data) {
            let rawMarkdown = '';
            if (typeof jinaRes.data === 'object' && jinaRes.data.data) {
                jinaTitle = String(jinaRes.data.data.title || '').trim();
                rawMarkdown = String(jinaRes.data.data.content || '');
            } else if (typeof jinaRes.data === 'string') {
                const titleLine = jinaRes.data.match(/^Title:\s*(.+)$/im);
                jinaTitle = titleLine ? titleLine[1].trim() : '';
                rawMarkdown = jinaRes.data;
            }

            if (isLinkedInJobContent(cleanUrl, rawMarkdown)) {
                const liParsed = extractLinkedInJobFromMarkdown(rawMarkdown, jinaTitle);
                jinaContent = liParsed.description;
                jinaMeta = {
                    roleTitle: liParsed.roleTitle,
                    company: liParsed.company,
                    location: liParsed.location,
                };
                jinaBlocked = !jinaContent || isAuthWallOrBlocked(jinaContent, jinaTitle);
            } else if (isExpiredOrErrorJobPage(rawMarkdown, jinaTitle)) {
                jinaContent = '';
                jinaExpired = true;
            } else if (isCookieConsentDump(rawMarkdown) || isCodeOrConfigDump(rawMarkdown)) {
                jinaContent = '';
                jinaBlocked = true;
            } else if (isLinkedInCompanyPage(rawMarkdown)) {
                jinaContent = '';
                isCompanyProfilePage = true;
            } else if (isJobDirectoryListing(rawMarkdown, jinaTitle)) {
                jinaContent = '';
                isDirectoryPage = true;
            } else {
                const cleanedMd = cleanJinaMarkdown(rawMarkdown);
                if (isExpiredOrErrorJobPage(cleanedMd, jinaTitle) || isNonJobMarketingHomepage(cleanedMd, jinaTitle, cleanUrl)) {
                    jinaContent = '';
                    jinaExpired = true;
                } else {
                    jinaContent = cleanedMd;
                    const fallbackCompany = inferCompanyFallback(cleanUrl, rawMarkdown, htmlSiteName);
                    const parsedTitle = parseRoleAndCompanyFromTitle(jinaTitle || htmlTitle, cleanUrl, fallbackCompany);
                    const headerLoc = parsedTitle.location || extractLocationFromHeaderLines(jinaContent);
                    jinaMeta = {
                        roleTitle: parsedTitle.roleTitle,
                        company: parsedTitle.company || fallbackCompany,
                        location: headerLoc,
                    };
                    jinaBlocked = isAuthWallOrBlocked(jinaContent, jinaTitle);
                }
            }
        }
    } catch {
        // Jina failed -> fall back to Stage 2 static HTML text if available
    }

    const jinaCandidate = !jinaBlocked && !jinaExpired && !isDirectoryPage && !isCompanyProfilePage
        ? validateExtractedJob(
              {
                  roleTitle: jinaMeta.roleTitle,
                  company: jinaMeta.company,
                  location: jinaMeta.location,
                  jobLink: cleanUrl,
                  description: jinaContent.slice(0, MAX_DESC_LEN),
              },
              { structured: false }
          )
        : null;

    if (jinaCandidate) {
        return { source: 'jina', job: jinaCandidate, warning: null };
    }

    if (htmlText && !htmlBlocked && !htmlExpired && !isDirectoryPage && !isCompanyProfilePage && !isNonJobMarketingHomepage(htmlText, htmlTitle, cleanUrl)) {
        const fallbackCompany = inferCompanyFallback(cleanUrl, htmlText, htmlSiteName);
        const parsedTitle = parseRoleAndCompanyFromTitle(htmlTitle, cleanUrl, fallbackCompany);
        const htmlCandidate = validateExtractedJob(
            {
                roleTitle: htmlJsonLd?.roleTitle || parsedTitle.roleTitle,
                company: htmlJsonLd?.company || parsedTitle.company || fallbackCompany,
                location: htmlJsonLd?.location || parsedTitle.location || extractLocationFromHeaderLines(htmlText),
                jobLink: cleanUrl,
                description: htmlText.slice(0, MAX_DESC_LEN),
            },
            { structured: false }
        );
        if (htmlCandidate) {
            return { source: 'html', job: htmlCandidate, warning: null };
        }
    }

    const isExpired = jinaExpired || htmlExpired;
    const errorCode = isCompanyProfilePage
        ? 'NOT_A_JOB_POSTING'
        : isExpired
            ? 'JOB_EXPIRED'
            : 'SITE_NOT_FETCHABLE';
    const errorMessage = isCompanyProfilePage
        ? NON_JOB_PROFILE_MESSAGE
        : isDirectoryPage
            ? 'This link appears to be a careers listing page rather than a specific job posting. Open a specific role and paste its direct link.'
            : isExpired
                ? EXPIRED_MESSAGE
                : jinaBlocked || htmlBlocked
                    ? 'This job page requires login or blocked automated scraping (bot/security check). Please paste or fill in the job details manually.'
                    : 'Could not extract job details from this URL. Please paste or fill in the job details manually.';

    recordBothCaches(errorMessage, errorCode);
    throw new AppError(errorMessage, 422, errorCode);
};

/**
 * Scrape a career/jobs page and extract job listing links.
 * Strategy: Jina AI Reader (markdown mode) as primary, static HTML regex as fallback.
 * Returns structured diagnostics (`error`, `jinaRateLimited`) so callers can apply
 * backoff / auto-pause policies without silently swallowing broken or blocked sites.
 */
const scrapeCareerLinks = async (url, { skipJina = false } = {}) => {
    const { classifyFetchError, looksLikeBotOrLoginWall } = require('./sourceHealth.util');

    // Validate URL & SSRF upfront
    let cleanUrl;
    let parsedUrl;
    try {
        cleanUrl = validateSafeHttpUrl(url);
        parsedUrl = new URL(cleanUrl);
    } catch (urlErr) {
        const classified = classifyFetchError(urlErr, { sourceType: 'site' });
        return {
            links: [],
            totalFound: 0,
            filtered: 0,
            source: '',
            error: classified,
            jinaRateLimited: false,
        };
    }

    let links = [];
    let source = '';
    let jinaError = null;
    let staticError = null;
    let jinaRateLimited = false;
    let hadCleanHttp200 = false;

    // ── Primary: Jina AI Reader (markdown text mode) ─────────────
    if (!skipJina) {
        try {
            const jinaUrl = `https://r.jina.ai/${cleanUrl}`;
            const jinaRes = await scheduleJinaRequest(
                () =>
                    axios.get(jinaUrl, {
                        headers: buildJinaHeaders({ 'X-Gather-All-Links': 'true' }),
                        timeout: 30000,
                    }),
                { priority: 'normal' }
            );

            if (jinaRes.status === 200) {
                const markdown = typeof jinaRes.data === 'string' ? jinaRes.data : '';
                if (looksLikeBotOrLoginWall(markdown) && markdown.length < 8000) {
                    jinaError = classifyFetchError(new Error('Blocked by bot protection or login wall'), {
                        sourceType: 'site',
                        bodySnippet: markdown,
                    });
                } else {
                    hadCleanHttp200 = true;
                    const mdLinkRegex = /(!?)\[([^\]]+)\]\(([^)]+)\)/g;
                    let match;
                    while ((match = mdLinkRegex.exec(markdown)) !== null) {
                        // Ignore markdown image embeds ![alt](src)
                        if (match[1] === '!') continue;

                        const text = match[2]
                            .replace(/[*_`~#]+/g, ' ')
                            .replace(/\s*(Read More|Apply Now|Apply|View Details|Learn More|Details)\b/gi, '')
                            .replace(/\s+/g, ' ')
                            .trim();
                        const href = match[3].trim();

                        // Construct absolute URL
                        let absoluteUrl = href;
                        if (href.startsWith('/')) {
                            absoluteUrl = parsedUrl.origin + href;
                        } else if (!href.startsWith('http')) {
                            absoluteUrl = parsedUrl.origin + '/' + href;
                        }

                        if (text && absoluteUrl.startsWith('http')) {
                            links.push({ title: text, url: absoluteUrl });
                        }
                    }
                    source = 'jina';
                }
            }
        } catch (err) {
            const status = Number(err?.response?.status || 0);
            if (status === 429 || (status >= 500 && status <= 599)) {
                jinaRateLimited = true;
            }
            jinaError = classifyFetchError(err, { sourceType: 'site' });
        }
    }

    // ── Fallback: Static HTML fetch + regex ──────────────────────
    if (links.length === 0) {
        try {
            const htmlRes = await axios.get(cleanUrl, {
                headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
                timeout: 20000,
                maxRedirects: 5,
                maxContentLength: 5 * 1024 * 1024,
            });
            if (htmlRes.status === 200) {
                const html = typeof htmlRes.data === 'string' ? htmlRes.data : '';
                if (looksLikeBotOrLoginWall(html) && html.length < 15000) {
                    staticError = classifyFetchError(new Error('Blocked by bot protection or login wall'), {
                        sourceType: 'site',
                        bodySnippet: html,
                    });
                } else {
                    hadCleanHttp200 = true;
                    const aTagRegex = /<a\s+[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
                    let m;
                    while ((m = aTagRegex.exec(html)) !== null) {
                        let href = m[1].trim();
                        const text = m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
                        // Resolve relative URLs
                        if (href.startsWith('/')) {
                            href = parsedUrl.origin + href;
                        } else if (!href.startsWith('http')) {
                            href = parsedUrl.origin + '/' + href;
                        }
                        if (text && href.startsWith('http')) {
                            links.push({ title: text, url: href });
                        }
                    }
                    source = 'static';
                }
            }
        } catch (err) {
            staticError = classifyFetchError(err, { sourceType: 'site' });
        }
    }

    // ── Filter & deduplicate ─────────────────────────────────────
    const totalFound = links.length;

    // Job-related URL patterns
    const jobPatterns = ['/job/', '/jobs/', '/position', '/career', '/apply',
        '/opening', '/vacancy', '/role/', '/roles/',
        'greenhouse.io', 'lever.co', 'comeet.com', 'workday.com',
        'ashbyhq.com', 'bamboohr.com', 'smartrecruiters.com',
        'myworkday', 'icims.com', 'breezy.hr'];

    // Navigation / noise patterns to exclude
    const noisePatterns = ['linkedin.com', 'twitter.com', 'facebook.com',
        'instagram.com', 'youtube.com', 'github.com',
        'mailto:', 'tel:', 'javascript:', '#',
        '/privacy', '/terms', '/cookie', '/about-us',
        '/contact', '/blog/', '/news/'];

    const filtered = links.filter(l => {
        const lowerUrl = l.url.toLowerCase();
        const lowerTitle = l.title.toLowerCase();

        // Exclude noise
        if (noisePatterns.some(p => lowerUrl.includes(p))) return false;
        // Exclude empty / very short titles
        if (l.title.length < 3) return false;
        // Exclude generic nav links
        if (['home', 'about', 'contact', 'blog', 'news', 'login', 'signup', 'sign up'].includes(lowerTitle)) return false;

        // Include if URL matches job patterns
        if (jobPatterns.some(p => lowerUrl.includes(p))) return true;

        // If no pattern matched, include links whose titles look like job postings
        const jobTitleWords = ['engineer', 'developer', 'manager', 'designer', 'analyst',
            'specialist', 'coordinator', 'architect', 'lead', 'director',
            'consultant', 'advisor', 'associate', 'intern', 'scientist',
            'administrator', 'officer', 'executive', 'representative', 'accountant'];
        if (jobTitleWords.some(w => lowerTitle.includes(w))) return true;

        return false;
    });

    // Deduplicate by URL (stripping tracking params and hashes)
    const seen = new Set();
    const deduplicated = filtered.filter(l => {
        const cleanForDedupe = l.url.split('?')[0].split('#')[0];
        if (seen.has(cleanForDedupe)) return false;
        seen.add(cleanForDedupe);
        return true;
    });

    // Clean up titles — remove excessive whitespace
    deduplicated.forEach(l => {
        l.title = l.title.replace(/\s+/g, ' ').trim();
    });

    // Surface error only when no clean 200 response succeeded AND no links were extracted
    const resolvedError =
        deduplicated.length > 0 || hadCleanHttp200
            ? null
            : (staticError || jinaError || null);

    return {
        links: deduplicated,
        totalFound,
        filtered: deduplicated.length,
        source,
        error: resolvedError,
        jinaRateLimited,
    };
};

module.exports = {
    scrapeCareerLinks,
    scrapeJobPage,
    validateSafeHttpUrl,
    isAuthWallOrBlocked,
    isExpiredOrErrorJobPage,
    validateExtractedJob,
    parseRoleAndCompanyFromTitle,
    extractLinkedInJobFromMarkdown,
    extractLinkedInGuestHtml,
    normalizeLocation,
    clearFailedUrlCache,
    normalizeUrlCacheKey,
    canonicalizeJobUrl,
    scheduleJinaRequest,
    configureJinaPacer,
};
