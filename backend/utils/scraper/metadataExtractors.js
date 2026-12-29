'use strict';

const { normalizeMultilineText } = require('../textNormalizer');
const {
    NON_COMPANY_TITLE_SEGMENT,
    PLACEHOLDER_SITE_NAME,
    GENERIC_NON_ROLE_TITLES,
    decodeHtmlEntities,
    htmlToReadableText,
    cleanRoleTitlePrefix,
    isCookieConsentDump,
    isExpiredOrErrorJobPage,
    isCodeOrConfigDump,
    isJobDirectoryListing,
    isLinkedInCompanyPage,
    isBlockedTitle,
    isAuthWallOrBlocked,
    countMeaningfulWords,
    isDomainOnlyLabel,
    sanitizeMetadataField,
} = require('./contentGuards');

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

const TRAILING_PLACEHOLDER_SITE_SUFFIX =
    /\s*[|–—\-]\s*(?:(?:My\s+)?(?:Framer|Wix|Webflow|Squarespace|WordPress|Carrd|Notion|Canva|Shopify|Ghost)\s+(?:Site|Website|Page|Blog|Portfolio)|Untitled(?:\s+(?:Site|Page|Document))?)\s*$/i;

const WORK_MODE_OR_EMPLOYMENT_BADGE =
    /^(?:hybrid|remote|on[- ]?site|in[- ]?office|full[- ]?time|part[- ]?time|contract|temporary|permanent|freelance|internship|intern|היברידי|מהבית|משרה\s+מלאה|משרה\s+חלקית)$/i;

const NON_LOCATION_METADATA_LABEL =
    /^(?:engineering|r&d|product|design|marketing|sales|operations|finance|legal|people|hr|human\s+resources|security|data|platform|infrastructure|backend|frontend|full[- ]?stack|qa|devops|support|customer\s+success|it|research|developers?|employee|employment\s+type|job\s+description|overview|application|about\s+this\s+job|description|requirements|responsibilities|qualifications|benefits|compensation|senior|junior|mid[- ]?level|staff|lead|principal|associate|entry[- ]?level|home|contact|join\s+us|careers?|jobs?|open\s+positions?|apply|share\s+job)$/i;

const PROSE_COMPANY_STOPWORDS =
    /^(?:Us|The|This|That|These|Those|Our|Your|My|Role|Job|Position|Company|Team|You|Work|Home|Scale|First|Last|Heart|Times|Present|All|Any|Least|Once|Here|There|Every|Each|Both|Many|Most|Some|More|What|Who|Why|How|When|Where)$/i;

const humanizeSlug = (slug = '') =>
    String(slug || '')
        .replace(/[-_]+/g, ' ')
        .replace(/\b\w/g, (c) => c.toUpperCase())
        .trim();

const normalizeLocation = (rawLocation = '') => {
    let loc = String(rawLocation || '')
        .replace(/\u00a0/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    if (!loc) return '';

    loc = loc.replace(/^(?:locations?|מיקום|אזור)\s*[:\-–—]?\s+/i, '').trim();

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

    loc = loc.replace(/,\s*([a-z]{2,3})$/i, (full, code) => {
        const mapped = ISO_COUNTRY_NAMES[code.toLowerCase()];
        return mapped ? `, ${mapped}` : full;
    });

    loc = loc.replace(/,\s*(Israel|United States|United Kingdom|Germany|France|Canada|Australia),\s*\1$/i, ', $1');

    return loc;
};

const extractLocationFromHeaderLines = (markdown = '', { roleTitle = '', company = '' } = {}) => {
    const lines = String(markdown || '')
        .replace(/\r\n?/g, '\n')
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);

    const LOCATION_BADGE_SUFFIX = /\s+(?:(?:entry|mid|mid-senior|senior|staff|lead|principal|junior|associate|intern|full[- ]time|part[- ]time|contract|temporary|hybrid|remote|on[- ]site)\b[\s·|/-]*)+$/i;

    // Pass 1: Explicit "Location: <value>" / "מיקום: <value>" label within the first 30 lines
    for (let i = 0; i < Math.min(lines.length, 30); i++) {
        const line = lines[i];
        if (line.length > 90 || line.length < 5) continue;
        const explicitMatch = line.match(
            /^(?:\*{0,2})(?:locations?|office\s+location|work\s+location|מיקום|אזור)(?:\*{0,2})\s*[:\-–—]\s*(.+)$/i
        );
        if (!explicitMatch?.[1]) continue;
        let candidate = explicitMatch[1].replace(/\*{2}/g, '').trim();
        candidate = candidate.split(/\s*[|·•]\s*/)[0].trim();
        candidate = candidate.replace(LOCATION_BADGE_SUFFIX, '').trim();
        candidate = candidate.replace(/,\s*(Israel|United States|United Kingdom|Germany|France|Canada|Australia),\s*[A-Z]{2}$/i, ', $1').trim();
        if (
            candidate.length >= 2 &&
            candidate.length <= 65 &&
            !/[.!?]/.test(candidate) &&
            !WORK_MODE_OR_EMPLOYMENT_BADGE.test(candidate) &&
            !NON_LOCATION_METADATA_LABEL.test(candidate)
        ) {
            const normalized = normalizeLocation(candidate);
            if (normalized) return normalized;
        }
    }

    // Pass 2: Comma-separated header location (e.g. "Tel Aviv, Israel", "Ramat Gan, Israel, IL Senior Full-time")
    for (let i = 0; i < Math.min(lines.length, 15); i++) {
        const line = lines[i];
        if (/^#{1,3}\s*(?:description|about|responsibilities|requirements)\b/i.test(line)) break;
        if (line.startsWith('#') || line.startsWith('*') || line.startsWith('-')) continue;
        if (line.length > 90 || line.length < 4) continue;

        let candidate = line.replace(/^(?:locations?|מיקום)\s*[:\-–—]?\s+/i, '').trim();
        candidate = candidate.split(/\s*\|\s*/)[0].trim();
        candidate = candidate.replace(LOCATION_BADGE_SUFFIX, '').trim();
        candidate = candidate.replace(/,\s*(Israel|United States|United Kingdom|Germany|France|Canada|Australia),\s*[A-Z]{2}$/i, ', $1').trim();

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

    // Pass 3: Comma-less header location paired with work-mode / employment badges
    // (e.g. "Hybrid · Israel", or standalone "Bnei-Brak" immediately adjacent to "Hybrid" / "Full-Time")
    const normRoleLower = String(roleTitle || '').trim().toLowerCase();
    const normCompanyLower = String(company || '').trim().toLowerCase();
    const isValidSingleLocationToken = (val) => {
        const v = String(val || '').trim();
        if (v.length < 2 || v.length > 45) return false;
        if (/[.!?0-9]/.test(v)) return false;
        if (v.split(/\s+/).length > 4) return false;
        if (!/^[A-Z\u0590-\u05FF][A-Za-z\u0590-\u05FF\s/'-]+$/.test(v)) return false;
        if (WORK_MODE_OR_EMPLOYMENT_BADGE.test(v) || NON_LOCATION_METADATA_LABEL.test(v)) return false;
        const lower = v.toLowerCase();
        if ((normRoleLower && lower === normRoleLower) || (normCompanyLower && lower === normCompanyLower)) return false;
        return Boolean(normalizeLocation(v));
    };

    for (let i = 0; i < Math.min(lines.length, 12); i++) {
        const line = lines[i];
        if (/^#{1,3}\s*(?:description|about|responsibilities|requirements)\b/i.test(line)) break;
        if (line.length > 100) break;
        if (line.startsWith('#') || line.startsWith('*') || line.startsWith('-')) continue;

        // 3a: Inline delimiter with work-mode badge ("Hybrid · Israel", "Bnei-Brak | Hybrid")
        if (/[·•|]/.test(line)) {
            const parts = line.split(/\s*[·•|]\s*/).map((p) => p.trim()).filter(Boolean);
            const hasBadge = parts.some((p) => WORK_MODE_OR_EMPLOYMENT_BADGE.test(p));
            if (hasBadge) {
                for (const part of parts) {
                    if (isValidSingleLocationToken(part)) {
                        return normalizeLocation(part);
                    }
                }
            }
        }

        // 3b: Standalone location badge immediately adjacent to a work-mode / employment badge line
        const prevLine = i > 0 ? lines[i - 1] : '';
        const nextLine = i + 1 < lines.length ? lines[i + 1] : '';
        const adjacentToBadge =
            WORK_MODE_OR_EMPLOYMENT_BADGE.test(prevLine) || WORK_MODE_OR_EMPLOYMENT_BADGE.test(nextLine);
        if (adjacentToBadge && isValidSingleLocationToken(line)) {
            return normalizeLocation(line);
        }
    }

    return '';
};

const extractRoleTitleFromMarkdown = (markdown = '', company = '') => {
    const lines = String(markdown || '')
        .replace(/\r\n?/g, '\n')
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);

    const companyLower = String(company || '').trim().toLowerCase();
    const isUsableRole = (raw) => {
        const cleaned = sanitizeMetadataField(raw, { isRole: true });
        if (!cleaned || cleaned.length < 3 || cleaned.length > 110) return '';
        if (/[.!?]$/.test(cleaned)) return '';
        if (WORK_MODE_OR_EMPLOYMENT_BADGE.test(cleaned) || NON_LOCATION_METADATA_LABEL.test(cleaned)) return '';
        if (GENERIC_NON_ROLE_TITLES.test(cleaned)) return '';
        if (/^(?:careers?\s+at|about\s+|join\s+us|locations?\s*:)/i.test(cleaned)) return '';
        if (companyLower && cleaned.toLowerCase() === companyLower) return '';
        return cleaned;
    };

    // 1. Prefer first H1/H2 heading near the top
    for (let i = 0; i < Math.min(lines.length, 10); i++) {
        const m = lines[i].match(/^#{1,2}\s+(.+)$/);
        if (!m?.[1]) continue;
        const candidate = isUsableRole(m[1].replace(/\s+@\s+.+$/, '').trim());
        if (candidate) return candidate;
    }

    // 2. Fallback to first short plain title line near the top (e.g. HiBob SPA without Markdown #)
    for (let i = 0; i < Math.min(lines.length, 5); i++) {
        const line = lines[i];
        if (line.length > 100) break;
        if (line.startsWith('#') || line.startsWith('*') || line.startsWith('-')) continue;
        if (/[·•]/.test(line)) {
            const parts = line.split(/\s*[·•]\s*/).map((p) => p.trim());
            if (parts.some((p) => WORK_MODE_OR_EMPLOYMENT_BADGE.test(p))) continue;
        }
        const candidate = isUsableRole(line);
        if (candidate) return candidate;
    }

    return '';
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
    if (
        !candidate ||
        NON_COMPANY_TITLE_SEGMENT.test(candidate) ||
        PLACEHOLDER_SITE_NAME.test(candidate) ||
        GENERIC_ATS_HOST_STEMS.has(candidate.toLowerCase())
    ) {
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
    const h1AtMatch = raw.match(/^#\s+[^\n]+?\s+@\s+([^\n]+)$/m);
    if (h1AtMatch?.[1]) {
        const cleaned = sanitizeMetadataField(h1AtMatch[1], { isCompany: true });
        if (cleaned) return cleaned;
    }
    const careersAtMatch = raw.match(/^#{1,2}\s*careers?\s+at\s+([^\n|—–-]{2,60})$/im);
    if (careersAtMatch?.[1]) {
        const cleaned = sanitizeMetadataField(careersAtMatch[1], { isCompany: true });
        if (cleaned) return cleaned;
    }

    let parsedUrl = null;
    if (cleanUrl) {
        try {
            parsedUrl = new URL(cleanUrl);
            const host = parsedUrl.hostname.toLowerCase().replace(/^www\./, '');
            const wdMatch = host.match(/^([a-z0-9-]+)\.wd\d+\.myworkdayjobs\.com$/i);
            if (wdMatch?.[1]) return humanizeSlug(wdMatch[1]);
            if (host === 'amazon.jobs') return 'Amazon';
            // e.g. sapiens.careers.hibob.com, acme.bamboohr.com, acme.recruitee.com
            const tenantAtsMatch = host.match(/^([a-z0-9-]+)\.(?:(?:careers?|jobs?)\.)?([a-z0-9-]+)\.[a-z.]+$/i);
            if (
                tenantAtsMatch?.[1] &&
                GENERIC_ATS_HOST_STEMS.has(tenantAtsMatch[2]) &&
                !GENERIC_ATS_HOST_STEMS.has(tenantAtsMatch[1])
            ) {
                return humanizeSlug(tenantAtsMatch[1]);
            }
            const subMatch = host.match(/^(?:apply\.)?(?:careers?|jobs?|join|makers)\.(?:careers?\.)?([a-z0-9-]+)\.[a-z.]+$/i);
            if (subMatch?.[1] && !GENERIC_ATS_HOST_STEMS.has(subMatch[1])) {
                return humanizeSlug(subMatch[1]);
            }
        } catch {
            // ignore
        }
    }

    // Prose intro fallback: "At <Company>, we're on a mission..." / "About <Company>:"
    const atWeMatch = raw.match(
        /(?:^|\n)At\s+([A-Z][A-Za-z0-9&.'-]*(?:\s+[A-Z][A-Za-z0-9&.'-]*){0,2}),\s+we(?:'re|’re|'ve|’ve|\s+(?:are|build|believe|help|create|develop|empower|strive|work|value|focus|aim|bring|design|make|seek|offer|combine|deliver))\b/m
    );
    if (atWeMatch?.[1] && !PROSE_COMPANY_STOPWORDS.test(atWeMatch[1].trim())) {
        const cleaned = sanitizeMetadataField(atWeMatch[1], { isCompany: true });
        if (cleaned) return cleaned;
    }

    const aboutColonMatch = raw.match(
        /(?:^|\n)(?:#{1,4}\s*|\*{2})?About\s+([A-Z][A-Za-z0-9&.'-]*(?:\s+[A-Z][A-Za-z0-9&.'-]*){0,2})(?:\*{2})?\s*:/m
    );
    if (aboutColonMatch?.[1] && !PROSE_COMPANY_STOPWORDS.test(aboutColonMatch[1].trim().split(/\s+/)[0])) {
        const cleaned = sanitizeMetadataField(aboutColonMatch[1], { isCompany: true });
        if (cleaned) return cleaned;
    }

    // Custom company domain fallback for direct career paths (e.g. https://norman-ai.com/join-us/...)
    if (parsedUrl && /\/(?:join-us|careers?|jobs?|open-positions?|positions?|openings?)(?:\/|$)/i.test(parsedUrl.pathname)) {
        const labels = parsedUrl.hostname.toLowerCase().replace(/^www\./, '').split('.');
        const stem = labels.length >= 2 ? labels[labels.length - 2] : '';
        if (stem && stem.length >= 2 && !GENERIC_ATS_HOST_STEMS.has(stem)) {
            return humanizeSlug(stem);
        }
    }

    return '';
};

const splitCompanyAndLocation = (rawCompany = '') => {
    const trimmed = String(rawCompany || '').trim();
    if (!trimmed) return { company: '', location: '' };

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
        const stripped = cleaned
            .replace(TRAILING_JOB_BOARD_SUFFIX, '')
            .replace(TRAILING_PLACEHOLDER_SITE_SUFFIX, '')
            .trim();
        if (stripped === cleaned) break;
        cleaned = stripped;
    }

    cleaned = cleaned
        .replace(/\s*[|–—\-]\s*(?:job\s*id|req\s*id|requisition|משרה|מס['׳"]?\s*משרה|מספר\s*משרה)\s*[:#-]?\s*[\w\-,\s:]+$/i, '')
        .trim();

    const hiringMatch = cleaned.match(/^(.+?)\s+hiring\s+(.+?)(?:\s+in\s+(.+))?$/i);
    if (hiringMatch) {
        return {
            company: hiringMatch[1].trim(),
            roleTitle: cleanRoleTitlePrefix(hiringMatch[2].trim()),
            location: normalizeLocation(hiringMatch[3] || ''),
        };
    }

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
        return {
            roleTitle: cleanRoleTitlePrefix(dashParts.slice(0, midIsCompany ? 1 : 2).join(' - ')),
            company: midIsCompany ? midPart : (knownCompany || ''),
            location: lastIsLoc ? loc : '',
        };
    }
    if (dashParts.length === 2) {
        const second = dashParts[1];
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

module.exports = {
    GENERIC_ATS_HOST_STEMS,
    humanizeSlug,
    normalizeLocation,
    extractLocationFromHeaderLines,
    extractRoleTitleFromMarkdown,
    validateExtractedJob,
    extractLocationFromJsonLd,
    extractJobPostingJsonLd,
    extractHtmlTitle,
    extractHtmlSiteName,
    extractGreenhouseBoardTokenFromHtml,
    inferCompanyFallback,
    splitCompanyAndLocation,
    parseRoleAndCompanyFromTitle,
};
