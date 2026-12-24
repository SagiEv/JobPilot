'use strict';

const { canonicalizeJobUrl } = require('./scraper.util');

const NAMED_HTML_ENTITIES = {
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#39;': "'",
    '&apos;': "'",
    '&nbsp;': ' ',
    '&ndash;': '–',
    '&mdash;': '—',
    '&hellip;': '…',
};

const BOARD_SUFFIX_RE = /^(?:linkedin|indeed|glassdoor|greenhouse|lever|ashby|comeet|workday|ziprecruiter|monster|wellfound|drushim|alljobs|remoteok|remote\s*ok|we\s*work\s*remotely|google\s*alerts?)$/i;

const ATS_PATH_COMPANY_HOSTS = new Set([
    'boards.greenhouse.io',
    'job-boards.greenhouse.io',
    'jobs.lever.co',
    'jobs.ashbyhq.com',
    'www.comeet.com',
    'comeet.com',
    'apply.workable.com',
    'jobs.smartrecruiters.com',
]);

/**
 * Strips HTML tags and decodes common HTML entities cleanly.
 */
const stripHtml = (input = '') => {
    if (!input) return '';
    let text = String(input)
        // Preserve word separation around block/line-break tags
        .replace(/<\s*(?:br|\/p|\/div|\/li|\/h[1-6])\b[^>]*>/gi, ' ')
        // Strip remaining HTML tags
        .replace(/<[^>]+>/g, '');

    // Decode named entities
    text = text.replace(/&(?:amp|lt|gt|quot|#39|apos|nbsp|ndash|mdash|hellip);/gi, (m) => {
        return NAMED_HTML_ENTITIES[m.toLowerCase()] ?? m;
    });

    // Decode numeric decimal and hex entities
    text = text.replace(/&#(\d+);/g, (_m, dec) => {
        const code = Number(dec);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    });
    text = text.replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
        const code = parseInt(hex, 16);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    });

    return text.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
};

const toTitleWord = (segment = '') =>
    String(segment)
        .replace(/[-_]+/g, ' ')
        .trim()
        .replace(/\b[a-z]/g, (ch) => ch.toUpperCase());

/**
 * Derives a readable company name from an unwrapped job URL when the RSS title
 * does not explicitly name a company.
 */
const formatDomainAsCompany = (cleanUrl = '') => {
    if (!cleanUrl) return 'RSS Feed';
    try {
        const parsed = new URL(cleanUrl);
        const host = parsed.hostname.toLowerCase();

        // ATS boards that encode the company slug in the first path segment
        if (ATS_PATH_COMPANY_HOSTS.has(host)) {
            const segments = parsed.pathname.split('/').filter(Boolean);
            const slug = segments.find((s) => !/^(?:jobs?|careers?|positions?|embed|co|v\d+)$/i.test(s));
            if (slug) return toTitleWord(decodeURIComponent(slug));
        }

        // Workday / BambooHR / BreezyHR / Recruitee subdomains: <company>.myworkdayjobs.com
        const subdomainMatch = host.match(/^([a-z0-9-]+)\.(?:myworkdayjobs|bamboohr|breezy|recruitee|hibob|workable)\./i);
        if (subdomainMatch && subdomainMatch[1] && !/^(?:www|jobs|careers|apply)$/i.test(subdomainMatch[1])) {
            return toTitleWord(subdomainMatch[1]);
        }

        // General domain: strip leading www./jobs./careers./boards. and TLD
        const stripped = host
            .replace(/^(?:www|jobs?|careers?|boards?|apply|m)\./i, '')
            .split('.')[0];
        if (stripped) return toTitleWord(stripped);
    } catch {
        // fall through
    }
    return 'RSS Feed';
};

/**
 * Cleans an RSS title and extracts `{ title, company }` deterministically.
 */
const extractTitleAndCompany = (rawTitle = '', cleanUrl = '') => {
    const cleaned = stripHtml(rawTitle) || 'Untitled Role';
    let title = cleaned;
    let company = null;

    // 1. Split on common delimiters ("Role - Company", "Role | Company", "Role – Company")
    const delimParts = cleaned.split(/\s+(?:-|–|—|\|)\s+/).map((p) => p.trim()).filter(Boolean);
    if (delimParts.length >= 2) {
        // Strip trailing job-board suffix ("Role - Acme - LinkedIn" -> "Role", "Acme")
        while (delimParts.length >= 2 && BOARD_SUFFIX_RE.test(delimParts[delimParts.length - 1])) {
            delimParts.pop();
        }
        if (delimParts.length >= 2) {
            const candidateCompany = delimParts[delimParts.length - 1];
            if (!BOARD_SUFFIX_RE.test(candidateCompany) && candidateCompany.length <= 60) {
                company = candidateCompany;
                title = delimParts.slice(0, -1).join(' - ').trim();
            } else {
                title = delimParts.join(' - ').trim();
            }
        } else {
            title = delimParts[0];
        }
    }

    // 2. Fallback: "Role at Company"
    if (!company) {
        const atMatch = title.match(/^(.+?)\s+at\s+([A-Za-z0-9][A-Za-z0-9 .&+'-]{1,50})$/i);
        if (atMatch && !BOARD_SUFFIX_RE.test(atMatch[2].trim())) {
            title = atMatch[1].trim();
            company = atMatch[2].trim();
        }
    }

    // 3. Final fallback: domain/ATS slug from URL (never "Google Alert Source")
    if (!company) {
        company = formatDomainAsCompany(cleanUrl);
    }

    return {
        title: title || 'Untitled Role',
        company,
    };
};

/**
 * Deterministic seniority heuristic from cleaned title + description snippet.
 * Returns one of: 'Intern', 'Junior', 'Mid', 'Senior', 'Lead', or null.
 */
const inferSeniority = (title = '', description = '') => {
    const titleStr = String(title || '');
    const combined = `${titleStr} ${String(description || '')}`;

    // Check title first (strongest signal)
    if (/\b(?:intern|internship|student|co-?op)\b/i.test(titleStr)) return 'Intern';
    if (/\b(?:principal|staff|lead|architect|head\s+of|vp|director|manager)\b/i.test(titleStr)) return 'Lead';
    if (/\b(?:senior|sr\.?)\b/i.test(titleStr)) return 'Senior';
    if (/\b(?:junior|jr\.?|entry[- ]?level|graduate|new\s+grad)\b/i.test(titleStr)) return 'Junior';
    if (/\b(?:mid[- ]?level|middle|intermediate)\b/i.test(titleStr)) return 'Mid';

    // Secondary check on description snippet (e.g. years of experience / explicit level)
    if (/\b(?:0\s*[-–]\s*2|0\s*[-–]\s*1|1\s*[-–]\s*2)\s*\+?\s*years?\b/i.test(combined)) return 'Junior';
    if (/\b(?:entry[- ]?level|new\s+grad(?:uate)?|junior\s+(?:software|backend|frontend|full[- ]?stack|developer|engineer))\b/i.test(combined)) return 'Junior';
    if (/\b(?:intern|internship|student\s+position)\b/i.test(combined)) return 'Intern';
    if (/\b(?:5\+|6\+|7\+|8\+|10\+)\s*years?\b/i.test(combined)) return 'Senior';
    if (/\b(?:3\s*[-–]\s*5|2\s*[-–]\s*4)\s*years?\b/i.test(combined)) return 'Mid';

    return null;
};

/**
 * Normalizes a raw `rss-parser` item deterministically into a clean candidate job.
 */
const normalizeRssItem = (item = {}, feedCategory = 'General') => {
    const rawUrl = item.link || item.guid || '';
    const cleanUrl = canonicalizeJobUrl(rawUrl);
    const { title, company } = extractTitleAndCompany(item.title || '', cleanUrl);
    const rawDescription = item.contentSnippet || item.content || item.summary || '';
    const description = stripHtml(rawDescription).slice(0, 2000);
    const seniority = inferSeniority(title, description);

    let publishedAt = new Date().toISOString();
    const rawDate = item.isoDate || item.pubDate;
    if (rawDate) {
        const parsedDate = new Date(rawDate);
        if (!Number.isNaN(parsedDate.getTime())) {
            publishedAt = parsedDate.toISOString();
        }
    }

    return {
        url: cleanUrl,
        title,
        company,
        location: null,
        description,
        publishedAt,
        category: (feedCategory || '').trim() || 'General',
        seniority,
    };
};

module.exports = {
    stripHtml,
    formatDomainAsCompany,
    extractTitleAndCompany,
    inferSeniority,
    normalizeRssItem,
};
