'use strict';

const {
    HTML_ENTITY_MAP,
    NOISE_SENDER_ADDRESSES,
    NOISE_SENDER_DOMAINS,
    ACCOUNT_SETUP_NOISE_SUBJECT_PATTERNS,
    LINKEDIN_NOISE_TEMPLATE_PREFIXES,
    AGGREGATOR_NOISE_SUBJECT_PATTERNS,
    AGGREGATOR_NOISE_BODY_PHRASES,
    COMPANY_SUFFIXES,
    INDUSTRY_SUFFIXES,
    GENERIC_COMPANY_WORDS,
    ATS_DOMAIN_SEGMENTS,
    GENERIC_SUBDOMAINS,
    AGGREGATOR_DOMAINS,
    COMMON_TLDS,
} = require('./rules');

function normalizeText(str) {
    if (!str) return '';
    return String(str)
        .replace(/&(?:nbsp|amp|lt|gt|quot|apos|#39|#x27|rsquo|lsquo|rdquo|ldquo|ndash|mdash);/gi, (m) => HTML_ENTITY_MAP[m.toLowerCase()] || ' ')
        .replace(/&#(\d+);/g, (_, code) => {
            const n = Number(code);
            return Number.isFinite(n) && n >= 32 && n <= 126 ? String.fromCharCode(n) : ' ';
        })
        .replace(/[\u2018\u2019\u2032]/g, "'")
        .replace(/[\u201C\u201D]/g, '"')
        .replace(/[\u2013\u2014]/g, '-')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
}

function escapeRegex(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractEmailAddress(from) {
    if (!from) return '';
    const addrMatch = String(from).match(/<([^>]+)>/);
    return (addrMatch ? addrMatch[1] : String(from)).trim().toLowerCase();
}

function getRootDomain(address) {
    const atIdx = address.indexOf('@');
    if (atIdx === -1) return '';
    const fullDomain = address.slice(atIdx + 1).toLowerCase();
    const segments = fullDomain.split('.');
    return segments.slice(-2).join('.');
}

/**
 * Extract LinkedIn's machine-readable email template identifier from URL tracking parameters.
 * e.g. `trk=eml-email_jobs_application_rejected_01-...` → `"email_jobs_application_rejected_01"`
 */
function extractLinkedInTemplate(bodySnippet) {
    if (!bodySnippet) return '';
    const src = String(bodySnippet);
    const trkMatch = src.match(/trk=eml-([a-z0-9_]+)/i);
    if (trkMatch && trkMatch[1]) return trkMatch[1].toLowerCase();
    const lipiMatch = src.match(/lipi=urn(?:%3A|:)li(?:%3A|:)page(?:%3A|:)email_([a-z0-9_]+)/i);
    if (lipiMatch && lipiMatch[1]) return lipiMatch[1].toLowerCase();
    return '';
}

/**
 * Detect whether an email is non-application noise (job alerts, recommendations,
 * LinkedIn social/messaging digests, GitHub bot notifications, job board newsletters).
 */
function isNoiseEmail(email) {
    const { from, subject, bodySnippet } = email || {};
    const address = extractEmailAddress(from);
    if (!address) return false;

    if (NOISE_SENDER_ADDRESSES.has(address)) return true;

    const rootDomain = getRootDomain(address);
    if (NOISE_SENDER_DOMAINS.has(rootDomain)) return true;

    const normSubject = normalizeText(subject);
    const normBody = normalizeText(bodySnippet);

    if (ACCOUNT_SETUP_NOISE_SUBJECT_PATTERNS.some((re) => re.test(normSubject))) {
        return true;
    }

    if (rootDomain === 'linkedin.com') {
        const tmpl = extractLinkedInTemplate(bodySnippet);
        if (tmpl) {
            if (tmpl.startsWith('email_jobs_application_rejected')) return false;
            if (tmpl.startsWith('email_application_confirmation')) return false;
            if (tmpl.startsWith('email_jobs_job_application_viewed')) return false;
            if (LINKEDIN_NOISE_TEMPLATE_PREFIXES.some((prefix) => tmpl.startsWith(prefix))) {
                return true;
            }
        }
    }

    if (AGGREGATOR_DOMAINS.has(rootDomain)) {
        if (AGGREGATOR_NOISE_SUBJECT_PATTERNS.some((re) => re.test(normSubject))) {
            return true;
        }
        if (AGGREGATOR_NOISE_BODY_PHRASES.some((phrase) => normBody.includes(phrase))) {
            return true;
        }
    }

    return false;
}

function normalizeCompany(name) {
    if (!name) return '';
    const raw = String(name).toLowerCase();
    // Strip parenthetical annotations such as stock tickers "(ENLT)" or region tags "(Israel)"
    // when non-empty company text remains outside parentheses.
    const withoutParens = raw.replace(/\s*\([^)]*\)/g, ' ');
    const base = withoutParens.replace(/[^a-z0-9]/g, '').trim() ? withoutParens : raw;
    return base
        .replace(/\.(ai|io|com|net|org|co)\b/gi, '')
        .replace(COMPANY_SUFFIXES, '')
        .replace(/[^a-z0-9\s]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function coreCompanyName(normName) {
    if (!normName) return '';
    const tokens = normName.split(' ').filter(Boolean);
    const filtered = tokens.filter((t) => !INDUSTRY_SUFFIXES.has(t));
    return filtered.length > 0 ? filtered.join(' ') : normName;
}

function isShortOrGenericCompany(normName) {
    if (!normName) return true;
    if (normName.length <= 4) return true;
    const core = coreCompanyName(normName);
    if (core.length <= 4) return true;
    return GENERIC_COMPANY_WORDS.has(normName) || GENERIC_COMPANY_WORDS.has(core);
}

function extractCleanUsername(address) {
    const match = address.match(/^([^@]+)@/);
    if (!match) return '';
    return match[1]
        .toLowerCase()
        .replace(/^(no-reply|noreply|donotreply|do-not-reply|careers|jobs|hr|talent|info|support|hello|notifications|notification|alerts|bounce|scheduler|shortlist)[-_]?/i, '')
        .trim();
}

function extractDisplayName(email) {
    const nameMatch = String(email || '').match(/^(.+?)\s*</);
    if (!nameMatch) return '';
    return nameMatch[1]
        .trim()
        .replace(/\b(careers|talent|jobs|recruiting|recruitment|hr|hiring|noreply|notifications|alerts|team|support|acquisition)\b/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function extractDomain(email) {
    if (!email) return '';

    const address = extractEmailAddress(email);
    const atIndex = address.indexOf('@');
    if (atIndex === -1) return '';
    const fullDomain = address.slice(atIndex + 1).toLowerCase();
    const segments = fullDomain.split('.');

    const rootDomain = segments.slice(-2).join('.');
    if (AGGREGATOR_DOMAINS.has(rootDomain)) {
        return '';
    }

    const atsSegment = segments.find((seg) => ATS_DOMAIN_SEGMENTS.has(seg));
    if (atsSegment) {
        const atsIdx = segments.indexOf(atsSegment);
        if (atsIdx > 0) {
            const candidate = segments[atsIdx - 1];
            const isInstanceId = candidate && candidate.length <= 5 && /\d/.test(candidate);
            if (candidate && !isInstanceId && !GENERIC_SUBDOMAINS.has(candidate) && !COMMON_TLDS.has(candidate)) {
                return candidate;
            }
        }
        const username = extractCleanUsername(address);
        if (username && !GENERIC_SUBDOMAINS.has(username)) return username;

        const displayName = normalizeCompany(extractDisplayName(email));
        if (displayName) return displayName;
        return '';
    }

    const reversed = [...segments].reverse();
    for (const seg of reversed) {
        if (COMMON_TLDS.has(seg)) continue;
        if (GENERIC_SUBDOMAINS.has(seg)) continue;
        if (ATS_DOMAIN_SEGMENTS.has(seg)) continue;
        if (seg.length < 2) continue;
        return seg;
    }

    const displayName = extractDisplayName(email);
    if (displayName) return displayName.toLowerCase().split(/\s+/)[0];

    return '';
}

function extractCompanyFromSubject(subject, bodySnippet) {
    const src = subject || '';
    const body = bodySnippet || '';

    const TRUSTED_STRUCTURED_PATTERNS = [
        /your application was sent to ([^.!?\n]+)/i,
        /your application was viewed by ([^.!?\n]+)/i,
        /your application to .+\s+at\s+([^.!?\n,]+)/i,
        /you applied to .+\s+at\s+([^.!?\n,]+)/i,
        /your update from ([^.!?\n-]+)/i,
    ];

    const GENERIC_PATTERNS = [
        /(?:message|response) from .+\s+at\s+([^.!?\n,]+)/i,
        /your application (?:to|for(?: the)?) ([^.!?\n,]+?)(?:\s+(?:has|is|was|job|role|position)|$)/i,
        /application (?:for .+\s+)?at\s+([^.!?\n,]+)/i,
        /^application update\s*[|\-–]\s*([^.!?\n,]+)/i,
        /^([A-Z][\w\s&.-]+?)\s*[–|\-]\s*(?:application|your application|job application)/i,
        /^([A-Z][\w&.-]+(?:\s+[\w&.-]+){0,3})\s+application\s+(?:update|received|confirmation|status)\b/i,
    ];

    const INVALID_GENERIC_COMPANY_PREFIX =
        /^(?:your|my|important|thank|thanks|re|fwd)\b|^(?:the|new|job|position|role|opportunity|opening|application|company|team)$|^(?:the\s+(?:team|company|role|position|job|hiring|recruiting|talent)|new\s+(?:role|position|job|opportunity|opening|graduate)|job\s+(?:application|opportunity|opening|alert|offer))\b/i;

    for (const re of TRUSTED_STRUCTURED_PATTERNS) {
        let m = src.match(re);
        if (!m) m = body.match(re);
        if (m && m[1]) {
            const candidate = normalizeCompany(m[1].trim());
            if (candidate && candidate.length >= 2 && candidate !== 'linkedin') {
                return candidate;
            }
        }
    }

    for (const re of GENERIC_PATTERNS) {
        let m = src.match(re);
        if (!m) m = body.match(re);
        if (m && m[1]) {
            const rawCandidate = m[1].trim();
            if (INVALID_GENERIC_COMPANY_PREFIX.test(rawCandidate)) continue;
            const candidate = normalizeCompany(rawCandidate);
            if (candidate && candidate.length >= 2) {
                return candidate;
            }
        }
    }

    return '';
}

const EXPLICIT_JOB_ID_PATTERNS = [
    /\bjob\s*(?:id|#|no\.?|number|ref(?:erence)?)\s*[:#]?\s*([A-Z0-9][A-Z0-9_\-]{1,30})/gi,
    /\breq(?:uisition)?\s*(?:id|#|no\.?)?\s*[:#]?\s*([A-Z0-9][A-Z0-9_\-]{1,30})/gi,
    /\bposition\s*(?:id|#|no\.?|code)\s*[:#]?\s*([A-Z0-9][A-Z0-9_\-]{1,30})/gi,
    /\bref(?:erence)?\s*(?:id|#|no\.?)?\s*[:#]?\s*([A-Z0-9][A-Z0-9_\-]{1,30})/gi,
    /\bopening\s*(?:id|#)?\s*[:#]?\s*([A-Z0-9][A-Z0-9_\-]{1,30})/gi,
    /\b((?:JR|REQ|JB|R)\-?\d{3,10})\b/gi,
    /(?:^|\s)#([A-Z0-9][A-Z0-9_\-]{2,30})(?:\s|$)/gi,
];

const BARE_NUMERIC_JOB_ID_PATTERN = /\b(\d{5,10})\b/g;

function stripUrls(str) {
    return String(str || '').replace(/https?:\/\/\S+/gi, ' ');
}

function extractJobIds(subject, bodySnippet) {
    const explicitIds = new Set();
    const allIds = new Set();
    let primaryId = '';

    const record = (val, isExplicit) => {
        const clean = String(val || '').toLowerCase().trim();
        if (!clean) return;
        if (!primaryId) primaryId = clean;
        allIds.add(clean);
        if (isExplicit) explicitIds.add(clean);
    };

    const sources = [
        [stripUrls(subject), true],
        [stripUrls(bodySnippet), false],
    ];

    for (const [src, isSubject] of sources) {
        if (!src) continue;
        for (const re of EXPLICIT_JOB_ID_PATTERNS) {
            re.lastIndex = 0;
            let m;
            while ((m = re.exec(src)) !== null) {
                if (m[1]) record(m[1], true);
            }
        }
        BARE_NUMERIC_JOB_ID_PATTERN.lastIndex = 0;
        let m;
        while ((m = BARE_NUMERIC_JOB_ID_PATTERN.exec(src)) !== null) {
            if (m[1]) record(m[1], isSubject);
        }
    }

    return { primaryId, explicitIds, allIds };
}

function extractJobId(subject, bodySnippet) {
    return extractJobIds(subject, bodySnippet).primaryId;
}

function extractAppRoleAndId(app) {
    const hasPosition = Boolean(app.position && String(app.position).trim());
    const hasRoleId = Boolean(app.role_id && String(app.role_id).trim());

    const roleTitle = hasPosition
        ? String(app.position).trim()
        : (hasRoleId ? String(app.role_id).trim() : '');

    let jobId = '';
    if (hasPosition && hasRoleId) {
        jobId = String(app.role_id).toLowerCase().trim();
    } else if (roleTitle) {
        jobId = extractJobId(roleTitle, '');
    }

    return {
        roleTitle,
        normRole: normalizeText(roleTitle),
        jobId,
    };
}

function normalizeRoleTokens(str) {
    if (!str) return '';
    return normalizeText(str)
        .replace(/\([^)]*\)/g, ' ')
        .replace(/[^a-z0-9\u0590-\u05ff\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function parseAppDateMs(app) {
    const raw = app.date || app.last_status_date;
    if (!raw) return 0;
    const ms = Date.parse(raw);
    return Number.isFinite(ms) ? ms : 0;
}

module.exports = {
    normalizeText,
    escapeRegex,
    extractEmailAddress,
    getRootDomain,
    extractLinkedInTemplate,
    isNoiseEmail,
    normalizeCompany,
    coreCompanyName,
    isShortOrGenericCompany,
    extractDisplayName,
    extractDomain,
    extractCompanyFromSubject,
    extractJobIds,
    extractJobId,
    extractAppRoleAndId,
    normalizeRoleTokens,
    parseAppDateMs,
};
