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
    '404 not found',
    'this job is no longer available',
    'position has been filled',
    'job has expired',
];

const FAILED_URL_CACHE_TTL_MS = 15 * 60 * 1000;
const FAILED_URL_CACHE_MAX_SIZE = 200;
const failedUrlCache = new Map();

const normalizeUrlCacheKey = (rawUrl) => {
    try {
        const parsed = new URL(rawUrl);
        const pathname = parsed.pathname.length > 1 ? parsed.pathname.replace(/\/+$/, '') : parsed.pathname;
        return `${parsed.protocol}//${parsed.hostname.toLowerCase()}${parsed.port ? `:${parsed.port}` : ''}${pathname}${parsed.search}`;
    } catch {
        return String(rawUrl || '').trim().toLowerCase();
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

    let parsed;
    try {
        parsed = new URL(rawUrl.trim());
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

    return parsed.origin + parsed.pathname + parsed.search;
};

const decodeHtmlEntities = (text = '') =>
    String(text)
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

const cleanJinaMarkdown = (markdown = '') => {
    if (!markdown) return '';
    let text = String(markdown)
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

    // Drop bullets that are now empty (e.g. social share link lists) and trivial nav tokens
    let lines = text
        .split('\n')
        .map((line) => line.replace(/[ \t]+/g, ' ').trimEnd())
        .filter((line) => {
            const t = line.trim();
            if (/^[-*•]\s*$/.test(t)) return false;
            if (/^(?:<\s*back|share\s+(?:this\s+)?(?:position|job)|accessibility\s+mode)$/i.test(t)) return false;
            return true;
        });

    // If there's an H1 job title near the top, strip pre-title site navigation links
    const firstH1Index = lines.findIndex((l) => /^#\s+\S/.test(l.trim()));
    if (firstH1Index > 0 && firstH1Index <= 40) {
        const preText = lines.slice(0, firstH1Index).join(' ');
        // Only strip preamble if it's short nav menu boilerplate (< 600 chars)
        if (preText.length < 600) {
            lines = lines.slice(firstH1Index);
        }
    }

    // Trim trailing application forms & site footers once sufficient job content has been collected
    const FOOTER_OR_FORM_PATTERNS = [
        /^#{1,4}\s*apply\s+(?:here|now|for\s+this\s+(?:job|position|role))\b/i,
        /^#{1,4}\s*(?:cheers!|oops\.\.\.|similar\s+jobs|related\s+jobs)\b/i,
        /^(?:©|copyright)\s*20\d{2}\b/i,
        /^privacy\s+notice.*cookie/i,
        /^follow\s+us\s*$/i,
    ];

    let keptChars = 0;
    const trimmedLines = [];
    for (const line of lines) {
        const t = line.trim();
        if (keptChars >= 300 && FOOTER_OR_FORM_PATTERNS.some((re) => re.test(t))) {
            break;
        }
        trimmedLines.push(line);
        keptChars += t.length;
    }

    return trimmedLines
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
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

const sanitizeMetadataField = (val = '') => {
    const trimmed = String(val || '').trim();
    if (!trimmed) return '';
    if (isBlockedTitle(trimmed) || isDomainOnlyLabel(trimmed)) return '';
    return trimmed;
};

const validateExtractedJob = (job, { structured = false } = {}) => {
    if (!job || typeof job !== 'object') return null;

    const rawTitle = String(job.roleTitle || '').trim();
    const description = normalizeMultilineText(job.description || '');
    if (isAuthWallOrBlocked(description, rawTitle)) {
        return null;
    }

    const minChars = structured ? 60 : 120;
    const minWords = structured ? 10 : 18;
    if (description.length < minChars || countMeaningfulWords(description) < minWords) {
        return null;
    }

    return {
        roleTitle: sanitizeMetadataField(rawTitle),
        company: sanitizeMetadataField(job.company || ''),
        location: String(job.location || '').trim(),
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
    const ogTitle = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i);
    if (ogTitle?.[1]) return decodeHtmlEntities(ogTitle[1]).trim();
    const titleTag = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    return titleTag?.[1] ? decodeHtmlEntities(titleTag[1]).replace(/\s+/g, ' ').trim() : '';
};

const parseRoleAndCompanyFromTitle = (pageTitle = '') => {
    if (!pageTitle || isBlockedTitle(pageTitle)) return { roleTitle: '', company: '' };
    const cleaned = pageTitle
        .replace(/\s*\|\s*(LinkedIn|Glassdoor|Indeed|Greenhouse|Lever|Workday|Comeet|Ashby).*$/i, '')
        .trim();

    // e.g. "Fullstack Developer at Gini-Apps" or "Fullstack Developer - Gini-Apps"
    const atMatch = cleaned.match(/^(.+?)\s+(?:at|@)\s+(.+?)(?:\s+in\s+.+)?$/i);
    if (atMatch) {
        return { roleTitle: atMatch[1].trim(), company: atMatch[2].trim() };
    }
    const dashParts = cleaned.split(/\s+[–—\-|]\s+/).map((p) => p.trim()).filter(Boolean);
    if (dashParts.length >= 2) {
        return { roleTitle: dashParts[0], company: dashParts[1] };
    }
    return { roleTitle: cleaned, company: '' };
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
const tryFetchPublicAtsJob = async (cleanUrl, maxDescLen) => {
    // 1. Greenhouse: boards.greenhouse.io/<board>/jobs/<id> or job-boards.greenhouse.io/<board>/jobs/<id>
    const ghMatch = cleanUrl.match(/^https?:\/\/(?:job-)?boards(?:\.eu)?\.greenhouse\.io\/([^/?#]+)\/jobs\/(\d+)/i);
    if (ghMatch) {
        try {
            const [, boardToken, jobId] = ghMatch;
            const res = await axios.get(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(boardToken)}/jobs/${jobId}`, {
                timeout: 10000,
            });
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
        } catch {
            // Fall through to Jina / static HTML
        }
    }

    // 2. Lever: jobs.lever.co/<company>/<uuid>
    const leverMatch = cleanUrl.match(/^https?:\/\/jobs(?:\.eu)?\.lever\.co\/([^/?#]+)\/([a-f0-9-]{8,})/i);
    if (leverMatch) {
        try {
            const [, companySlug, postingId] = leverMatch;
            const res = await axios.get(`https://api.lever.co/v0/postings/${encodeURIComponent(companySlug)}/${encodeURIComponent(postingId)}`, {
                timeout: 10000,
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
        } catch {
            // Fall through to Jina / static HTML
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
                { timeout: 10000 }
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
        } catch {
            // Fall through to Jina / static HTML
        }
    }

    return null;
};

/**
 * Scrape a single job posting page and return structured metadata + clean description text.
 * Strategy:
 * 1. Check negative cache for previously failed/unfetchable URLs.
 * 2. Public ATS JSON fast-path (Greenhouse, Lever, SmartRecruiters).
 * 3. Jina AI Reader primary + static HTML (JSON-LD JobPosting + cleaned body) fallback.
 * 4. Strict challenge/authwall filtering and job-content sanity validation.
 */
const scrapeJobPage = async (rawUrl) => {
    const cleanUrl = validateSafeHttpUrl(rawUrl);
    const cacheKey = normalizeUrlCacheKey(cleanUrl);

    const cachedFailure = getCachedFailure(cacheKey);
    if (cachedFailure) {
        throw new AppError(cachedFailure.message, 422, cachedFailure.code);
    }

    const MAX_DESC_LEN = 15000;

    // ── Fast-Path: Documented public ATS JSON endpoints ──────────
    const atsResult = await tryFetchPublicAtsJob(cleanUrl, MAX_DESC_LEN);
    if (atsResult) {
        return atsResult;
    }

    let jinaContent = '';
    let jinaTitle = '';
    let jinaBlocked = false;

    // ── Primary: Jina AI Reader ──────────────────────────────────
    try {
        const jinaUrl = `https://r.jina.ai/${cleanUrl}`;
        const jinaRes = await axios.get(jinaUrl, {
            headers: {
                Accept: 'application/json',
                'X-Return-Format': 'markdown',
            },
            timeout: 25000,
        });

        if (jinaRes.status === 200 && jinaRes.data) {
            if (typeof jinaRes.data === 'object' && jinaRes.data.data) {
                jinaTitle = String(jinaRes.data.data.title || '').trim();
                jinaContent = cleanJinaMarkdown(jinaRes.data.data.content || '');
            } else if (typeof jinaRes.data === 'string') {
                const titleLine = jinaRes.data.match(/^Title:\s*(.+)$/im);
                jinaTitle = titleLine ? titleLine[1].trim() : '';
                jinaContent = cleanJinaMarkdown(jinaRes.data);
            }
            jinaBlocked = isAuthWallOrBlocked(jinaContent, jinaTitle);
        }
    } catch {
        // Fall through to direct HTML fetch
    }

    // ── Fallback / JSON-LD metadata enrichment: Static HTML ──────
    let htmlJsonLd = null;
    let htmlText = '';
    let htmlTitle = '';
    let htmlBlocked = false;

    const jinaCandidate = !jinaBlocked
        ? validateExtractedJob(
              {
                  ...parseRoleAndCompanyFromTitle(jinaTitle),
                  location: '',
                  jobLink: cleanUrl,
                  description: jinaContent.slice(0, MAX_DESC_LEN),
              },
              { structured: false }
          )
        : null;

    const needsStaticFetch = !jinaCandidate;
    if (needsStaticFetch) {
        try {
            const htmlRes = await axios.get(cleanUrl, {
                headers: { 'User-Agent': BROWSER_USER_AGENT },
                timeout: 15000,
                maxContentLength: 2 * 1024 * 1024,
            });
            if (htmlRes.status === 200 && typeof htmlRes.data === 'string') {
                htmlTitle = extractHtmlTitle(htmlRes.data);
                htmlJsonLd = extractJobPostingJsonLd(htmlRes.data);
                htmlText = htmlToReadableText(htmlRes.data);
                htmlBlocked = isAuthWallOrBlocked(htmlText, htmlTitle);
            }
        } catch {
            // Static fallback also failed
        }
    }

    if (htmlJsonLd && htmlJsonLd.description) {
        const parsedTitle = parseRoleAndCompanyFromTitle(htmlTitle);
        const jsonLdCandidate = validateExtractedJob(
            {
                roleTitle: htmlJsonLd.roleTitle || parsedTitle.roleTitle,
                company: htmlJsonLd.company || parsedTitle.company,
                location: htmlJsonLd.location || '',
                jobLink: cleanUrl,
                description: htmlJsonLd.description.slice(0, MAX_DESC_LEN),
            },
            { structured: true }
        );
        if (jsonLdCandidate) {
            return { source: 'jsonld', job: jsonLdCandidate, warning: null };
        }
    }

    if (jinaCandidate) {
        return { source: 'jina', job: jinaCandidate, warning: null };
    }

    if (htmlText && !htmlBlocked) {
        const parsedTitle = parseRoleAndCompanyFromTitle(htmlTitle);
        const htmlCandidate = validateExtractedJob(
            {
                roleTitle: htmlJsonLd?.roleTitle || parsedTitle.roleTitle,
                company: htmlJsonLd?.company || parsedTitle.company,
                location: htmlJsonLd?.location || '',
                jobLink: cleanUrl,
                description: htmlText.slice(0, MAX_DESC_LEN),
            },
            { structured: false }
        );
        if (htmlCandidate) {
            return { source: 'html', job: htmlCandidate, warning: null };
        }
    }

    const errorMessage =
        jinaBlocked || htmlBlocked
            ? 'This job page requires login or blocked automated scraping (bot/security check). Please paste or fill in the job details manually.'
            : 'Could not extract job details from this URL. Please paste or fill in the job details manually.';

    recordCachedFailure(cacheKey, errorMessage, 'SITE_NOT_FETCHABLE');
    throw new AppError(errorMessage, 422, 'SITE_NOT_FETCHABLE');
};

/**
 * Scrape a career/jobs page and extract job listing links.
 * Strategy: Jina AI Reader (markdown mode) as primary, static HTML regex as fallback.
 */
const scrapeCareerLinks = async (url) => {
    // Normalise the URL
    const parsedUrl = new URL(url);
    const cleanUrl = parsedUrl.origin + parsedUrl.pathname + parsedUrl.search;

    let links = [];
    let source = '';

    // ── Primary: Jina AI Reader (markdown text mode) ─────────────
    try {
        const jinaUrl = `https://r.jina.ai/${cleanUrl}`;
        const jinaRes = await axios.get(jinaUrl, {
            headers: { 'X-Gather-All-Links': 'true' },
            timeout: 30000
        });

        if (jinaRes.status === 200) {
            const markdown = jinaRes.data;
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
    } catch {
        // Jina failed — fall through to static fallback
    }

    // ── Fallback: Static HTML fetch + regex ──────────────────────
    if (links.length === 0) {
        try {
            const htmlRes = await axios.get(cleanUrl, {
                headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
                timeout: 20000
            });
            if (htmlRes.status === 200) {
                const html = htmlRes.data;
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
        } catch {
            // Both strategies failed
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

    return {
        links: deduplicated,
        totalFound,
        filtered: deduplicated.length,
        source
    };
};

module.exports = {
    scrapeCareerLinks,
    scrapeJobPage,
    validateSafeHttpUrl,
    isAuthWallOrBlocked,
    validateExtractedJob,
    clearFailedUrlCache,
};
