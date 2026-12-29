'use strict';

const { canonicalizeJobUrl } = require('./scraper.util');

const PERSONAL_EMAIL_DOMAINS = new Set([
    'gmail', 'yahoo', 'outlook', 'hotmail', 'icloud', 'live', 'msn', 'aol', 'proton', 'protonmail',
]);

const AGGREGATOR_DOMAINS = new Set([
    'linkedin.com', 'indeed.com', 'glassdoor.com', 'ziprecruiter.com',
    'monster.com', 'careerbuilder.com', 'dice.com',
]);

const ATS_DOMAIN_SEGMENTS = new Set([
    'myworkday', 'myworkdaybio', 'myworkdayjobs', 'workday', 'greenhouse', 'greenhouse-mail',
    'lever', 'bamboohr', 'ashbyhq', 'smartrecruiters', 'workable', 'icims',
    'successfactors', 'comeet-notifications', 'comeet', 'taleo', 'jobvite',
    'recruitee', 'pinpointhq', 'teamtailor', 'personio', 'recruitly',
    'coderpad', 'hackerrank', 'codility', 'dueto',
    'breezy-mail', 'adamtotal', 'hunterhrms', 'hrmony', 'eightfold', 'niloos', 'niloosoft',
]);

const GENERIC_SUBDOMAINS = new Set([
    'mail', 'email', 'mailer', 'smtp', 'send', 'reply', 'noreply',
    'no-reply', 'donotreply', 'do-not-reply', 'careers', 'jobs', 'joinus',
    'notifications', 'notification', 'alerts', 'info', 'support', 'contact', 'hr',
    'talent', 'recruiting', 'recruitment', 'bounce', 'bounce-handler', 'otp', 'calendars',
    'hire', 'us', 'eu', 'uk', 'ca', 'au', 'match', 'shortlist', 'jobalerts',
]);

const COMMON_TLDS = new Set(['com', 'net', 'org', 'io', 'ai', 'co', 'gov', 'edu', 'uk', 'us', 'de', 'fr', 'il']);

const BANNED_COMPANY_NAMES = new Set([
    'linkedin', 'indeed', 'glassdoor', 'ziprecruiter', 'workday', 'greenhouse',
    'lever', 'ashby', 'ashbyhq', 'smartrecruiters', 'comeet', 'spark hire',
    'spark hire recruit', 'hunterhrms', 'adamtotal', 'bamboohr', 'workable',
    'icims', 'taleo', 'jobvite', 'recruitee', 'successfactors', 'niloos',
    'unknown', 'unknown company', 'company', 'position', 'role', 'job',
    'application', 'careers', 'hiring', 'hiring team', 'talent', 'talent acquisition',
    'hr', 'hr department', 'recruiting', 'recruitment', 'team', 'no reply',
    'noreply', 'do not reply', 'donotreply', 'notification', 'notifications',
    'your', 'my', 'the', 'our', 'a', 'this', 'that',
]);

const GENERIC_ROLE_VALUES = new Set([
    'a position', 'a role', 'a job', 'position', 'role', 'job', 'opportunity',
    'opportunities', 'our team', 'the team', 'the role', 'the position',
    'this position', 'this role', 'an opportunity', 'your application',
    'משרה', 'המשרה', 'תפקיד', 'התפקיד',
]);

const VALID_SUGGESTION_STATUSES = new Set([
    'Applied', 'Rejected', 'Screening', 'Assessment', 'Interviewing', 'Offer',
]);

const HTML_ENTITIES = {
    '&nbsp;': ' ',
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&apos;': "'",
    '&#39;': "'",
    '&#x27;': "'",
    '&rsquo;': "'",
    '&lsquo;': "'",
    '&rdquo;': '"',
    '&ldquo;': '"',
    '&ndash;': '-',
    '&mdash;': '-',
};

function decodeEntities(str) {
    if (!str) return '';
    return String(str)
        .replace(/&(?:nbsp|amp|lt|gt|quot|apos|#39|#x27|rsquo|lsquo|rdquo|ldquo|ndash|mdash);/gi, (m) => HTML_ENTITIES[m.toLowerCase()] || ' ')
        .replace(/&#(\d+);/g, (_, code) => {
            const n = Number(code);
            return Number.isFinite(n) && n >= 32 && n <= 126 ? String.fromCharCode(n) : ' ';
        })
        .replace(/[\u200B-\u200F\uFEFF]/g, '');
}

function cleanWhitespace(str) {
    return decodeEntities(str || '')
        .replace(/[\u2018\u2019]/g, "'")
        .replace(/[\u201C\u201D]/g, '"')
        .replace(/\s+/g, ' ')
        .trim();
}

function stripEmojisAndTrailingPunct(str) {
    return cleanWhitespace(str)
        .replace(/[\p{Extended_Pictographic}\uFE0F]/gu, '')
        .replace(/^[\s\-–—:|,]+/, '')
        .replace(/[\s\-–—:|,!?.]+$/, '')
        .trim();
}

function extractEmailAddress(from) {
    if (!from) return '';
    const m = String(from).match(/<([^>]+)>/);
    return (m ? m[1] : String(from)).trim().toLowerCase();
}

function getRootDomain(address) {
    const atIdx = address.indexOf('@');
    if (atIdx === -1) return '';
    const segments = address.slice(atIdx + 1).toLowerCase().split('.');
    return segments.slice(-2).join('.');
}

function extractLinkedInTemplate(src) {
    if (!src) return '';
    const text = String(src);
    const trkMatch = text.match(/trk=eml-([a-z0-9_]+)/i);
    if (trkMatch?.[1]) return trkMatch[1].toLowerCase();
    const lipiMatch = text.match(/lipi=urn(?:%3A|:)li(?:%3A|:)page(?:%3A|:)email_([a-z0-9_]+)/i);
    if (lipiMatch?.[1]) return lipiMatch[1].toLowerCase();
    return '';
}

/**
 * Extract a LinkedIn numeric job ID and canonical posting URL from a URL, email text, or raw HTML.
 * Supports `/jobs/view/<id>`, `/comm/jobs/view/<id>`, `/jobs/view/<slug>-<id>`, and `?currentJobId=<id>`.
 *
 * @param {string} input
 * @returns {{ jobId: string, canonicalUrl: string } | null}
 */
function extractLinkedInJobId(input) {
    if (!input || typeof input !== 'string') return null;

    // Decode URL-encoded variants (e.g. SafeLinks / tracking redirects) on a bounded slice
    const candidates = [input];
    if (input.includes('%2F') || input.includes('%2f')) {
        try {
            candidates.push(decodeURIComponent(input));
        } catch {
            // Ignore malformed percent-encoding
        }
    }

    const patterns = [
        /linkedin\.com\/(?:comm\/)?jobs\/view\/(?:[^/?#\s"'<>]*-)?(\d{6,15})\b/i,
        /linkedin\.com\/(?:comm\/)?jobs\/[^?\s"'<>]*[?&]currentJobId=(\d{6,15})\b/i,
    ];

    for (const src of candidates) {
        for (const re of patterns) {
            const match = src.match(re);
            if (match?.[1]) {
                const jobId = match[1];
                return {
                    jobId,
                    canonicalUrl: `https://www.linkedin.com/jobs/view/${jobId}/`,
                };
            }
        }
    }

    return null;
}

/**
 * Extract a direct, scrapeable job posting URL from a non-LinkedIn email body/HTML.
 * Filters out ATS homepages (comeet.co), social links, report-abuse/privacy/CDN links.
 *
 * @param {string} textOrHtml
 * @returns {string}
 */
function extractDirectJobUrl(textOrHtml) {
    if (!textOrHtml || typeof textOrHtml !== 'string') return '';

    const li = extractLinkedInJobId(textOrHtml);
    if (li) return li.canonicalUrl;

    const urlMatches = textOrHtml.match(/https?:\/\/[^\s"'<>)\]]+/gi) || [];
    const directJobPatterns = [
        /^https?:\/\/(?:job-)?boards(?:\.eu)?\.greenhouse\.io\/[^/?#]+\/jobs\/\d+/i,
        /^https?:\/\/jobs(?:\.eu)?\.lever\.co\/[^/?#]+\/[a-f0-9-]{8,}/i,
        /^https?:\/\/jobs\.ashbyhq\.com\/[^/?#]+\/[a-f0-9-]{8,}/i,
        /^https?:\/\/apply\.workable\.com\/[^/?#]+\/j\/[a-z0-9]+/i,
        /^https?:\/\/jobs\.smartrecruiters\.com\/[^/?#]+\/\d+/i,
        /^https?:\/\/[^/?#]+\.myworkdayjobs\.com\/[^?#]*\/job\/[^/?#]+/i,
        /^https?:\/\/[^/?#]+\.eightfold\.ai\/careers\/job\/\d+/i,
        /[?&]gh_jid=\d+/i,
    ];

    const blockedFragments = [
        'report-abuse', 'unsubscribe', 'privacy', 'terms', 'facebook.com',
        'instagram.com', 'youtube.com', 'twitter.com', 'x.com', 'comeet.co?',
        'rmkcdn.', 'myworkdaycdn.', 'mailinblue.', 'awstrack.me', 'safelinks.protection.outlook',
    ];

    for (const rawUrl of urlMatches) {
        const cleaned = rawUrl.replace(/[.,;:!?]+$/, '');
        const lower = cleaned.toLowerCase();
        if (blockedFragments.some((frag) => lower.includes(frag))) continue;
        if (directJobPatterns.some((re) => re.test(cleaned))) {
            return canonicalizeJobUrl(cleaned) || cleaned;
        }
    }

    return '';
}

const GENERIC_COMPANY_PREFIX_BLOCKLIST =
    /^(?:your|my|important|thank|thanks|re|fwd|dear|hi|hello)\b|^(?:the|new|job)$|^(?:the\s+(?:team|company|role|position|job|hiring|recruiting|talent)|new\s+(?:role|position|job|opportunity|opening|graduate)|job\s+(?:application|opportunity|opening|alert|offer))\b/i;

function isValidExtractedCompany(name, { trustedSource = false } = {}) {
    const cleaned = stripEmojisAndTrailingPunct(name);
    if (!cleaned || cleaned.length < 2 || cleaned.length > 100) return false;
    if (!/[a-zA-Z\u0590-\u05FF]/.test(cleaned)) return false;
    const lower = cleaned.toLowerCase();
    if (BANNED_COMPANY_NAMES.has(lower)) return false;
    if (!trustedSource && GENERIC_COMPANY_PREFIX_BLOCKLIST.test(lower)) return false;
    return true;
}

const COMPANY_LEGAL_SUFFIXES = /\b(inc|ltd|llc|gmbh|corp|co|company|group|holdings|plc|ag|sa|srl|bv)\b\.?/gi;

const COMPANY_INDUSTRY_SUFFIXES = new Set([
    'technologies', 'technology', 'security', 'systems', 'solutions', 'software',
    'labs', 'consulting', 'networks', 'analytics', 'digital', 'israel',
    'insurance', 'media', 'interactive', 'ventures', 'capital', 'robotics',
    'games', 'gaming', 'health', 'financial', 'investment', 'house', 'it', 'tech', 'ai',
]);

function isSameCompanyName(candidateRole, company) {
    if (!candidateRole || !company) return false;
    const norm = (s) =>
        String(s)
            .toLowerCase()
            .replace(/\.(ai|io|com|net|org|co)\b/gi, '')
            .replace(COMPANY_LEGAL_SUFFIXES, '')
            .replace(/[^a-z0-9\u0590-\u05ff\s]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    const core = (normStr) => {
        const tokens = normStr.split(' ').filter(Boolean);
        const filtered = tokens.filter((t) => !COMPANY_INDUSTRY_SUFFIXES.has(t));
        return filtered.length > 0 ? filtered.join(' ') : normStr;
    };

    const normRole = norm(candidateRole);
    const normComp = norm(company);
    if (!normRole || !normComp) return false;
    if (normRole === normComp) return true;

    const coreRole = core(normRole);
    const coreComp = core(normComp);
    if (coreRole && coreComp && coreComp.length > 4 && coreRole === coreComp) {
        return true;
    }

    return normRole.replace(/\s+/g, '') === normComp.replace(/\s+/g, '');
}

function cleanExtractedRole(rawRole, company = '') {
    let role = stripEmojisAndTrailingPunct(rawRole);
    if (!role) return '';

    // Strip leading articles / filler
    role = role.replace(/^(?:the|a|an)\s+/i, '').trim();
    // Strip trailing "position" / "role" / "job" / "opportunity"
    role = role.replace(/\s+(?:position|role|job|opportunity|opening)$/i, '').trim();
    // Strip trailing "at <Company>" or "@ <Company>"
    if (company) {
        const escapedComp = company.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        role = role.replace(new RegExp(`\\s*(?:here\\s+)?(?:at|@|[-–—|])\\s*${escapedComp}\\s*$`, 'i'), '').trim();
    }
    role = stripEmojisAndTrailingPunct(role);

    if (!role || role.length < 2 || role.length > 160) return '';
    if (GENERIC_ROLE_VALUES.has(role.toLowerCase())) return '';
    if (company && isSameCompanyName(role, company)) return '';
    if (!/[a-zA-Z\u0590-\u05FF]/.test(role)) return '';
    return role;
}

function extractRawDisplayName(from) {
    if (!from) return '';
    const match = String(from).match(/^"?([^"<]+?)"?\s*</);
    if (!match?.[1]) return '';
    return match[1].trim();
}

function cleanCompanyFromDisplayName(from) {
    const raw = extractRawDisplayName(from);
    if (!raw) return '';

    // Handle "Ryan from Jobgether" → "Jobgether"
    const fromMatch = raw.match(/\bfrom\s+(.+)$/i);
    let candidate = fromMatch?.[1] ? fromMatch[1].trim() : raw;

    candidate = candidate
        .replace(/\b(?:talent\s+acquisition|hiring\s+team|hr\s+department|recruiting\s+team|recruitment\s+team|careers?|talent|jobs?|recruiting|recruitment|hr|hiring|noreply|no-reply|notifications?|alerts?|team|support|acquisition)\b/gi, '')
        .replace(/\s+/g, ' ')
        .trim();

    candidate = stripEmojisAndTrailingPunct(candidate);
    return isValidExtractedCompany(candidate) ? candidate : '';
}

function humanizeDomainSegment(seg) {
    if (!seg) return '';
    return seg
        .replace(/[-_.]+/g, ' ')
        .replace(/\b\w/g, (c) => c.toUpperCase())
        .trim();
}

function extractCompanyFromSenderDomain(from) {
    const address = extractEmailAddress(from);
    const atIdx = address.indexOf('@');
    if (atIdx === -1) return '';
    const fullDomain = address.slice(atIdx + 1).toLowerCase();
    const segments = fullDomain.split('.');
    const rootDomain = segments.slice(-2).join('.');

    if (AGGREGATOR_DOMAINS.has(rootDomain)) return '';

    const atsIdx = segments.findIndex((seg) => ATS_DOMAIN_SEGMENTS.has(seg));
    if (atsIdx !== -1) {
        if (atsIdx > 0) {
            const prefixSegments = segments
                .slice(0, atsIdx)
                .filter((s) => s && !GENERIC_SUBDOMAINS.has(s) && !COMMON_TLDS.has(s) && !(s.length <= 5 && /\d/.test(s)));
            if (prefixSegments.length > 0) {
                const candidate = humanizeDomainSegment(prefixSegments.join(' '));
                if (isValidExtractedCompany(candidate)) return candidate;
            }
        }
        return '';
    }

    const reversed = [...segments].reverse();
    for (const seg of reversed) {
        if (COMMON_TLDS.has(seg) || GENERIC_SUBDOMAINS.has(seg) || ATS_DOMAIN_SEGMENTS.has(seg) || PERSONAL_EMAIL_DOMAINS.has(seg)) {
            continue;
        }
        if (seg.length < 2) continue;
        const candidate = humanizeDomainSegment(seg);
        if (isValidExtractedCompany(candidate)) return candidate;
    }

    return '';
}

function extractCompanyFromText(subject, bodyText) {
    const subj = cleanWhitespace(subject);
    const body = decodeEntities(bodyText || '');

    const trustedSubjectPatterns = [
        /your application was sent to\s+([^.!?\n]+)/i,
        /your application was viewed by\s+([^.!?\n]+)/i,
        /your application to\s+.+?\s+at\s+([^.!?\n,]+)/i,
        /you applied to\s+.+?\s+at\s+([^.!?\n,]+)/i,
    ];

    for (const re of trustedSubjectPatterns) {
        const m = subj.match(re);
        if (m?.[1]) {
            const cleaned = stripEmojisAndTrailingPunct(m[1]).replace(/\s+(?:role|position|job)$/i, '').trim();
            if (isValidExtractedCompany(cleaned, { trustedSource: true })) return cleaned;
        }
    }

    const subjectPatterns = [
        /thank(?:s| you)\s+for\s+applying\s+to\s+(?:the\s+.+?\s+(?:role|position)\s+at\s+)?([^.!?\n,@]+?)(?:\s*[-–—|]|$)/i,
        /thank(?:s| you)\s+for\s+applying\s+(?:for|to)\s+.+?\s+(?:at|@)\s+([^.!?\n,]+)/i,
        /thank(?:s| you)\s+(?:so much\s+)?for\s+(?:your\s+(?:recent\s+)?)?interest\s+in\s+(?:joining\s+(?:us\s+(?:at|@)\s+)?)?([^.!?\n,]+?)(?:\s+(?:and|for|to|[-–—])|$)/i,
        /your application to\s+([^.!?\n,–—\-|]+?)\s*[–—\-|]/i,
        /your application for\s+.+?\s+(?:at|@)\s+([^.!?\n,\-–—]+)/i,
        /application(?:\s+for\s+.+?)?\s+(?:at|@)\s+([^.!?\n,]+)/i,
        /^application update\s*[|\-–—]\s*([^.!?\n,]+)/i,
        /תודה על הגשת מועמדותך?\s*[-–—:|]\s*([^\n.!?,]+)/,
    ];

    for (const re of subjectPatterns) {
        const m = subj.match(re);
        if (m?.[1]) {
            const cleaned = stripEmojisAndTrailingPunct(m[1]).replace(/\s+(?:role|position|job)$/i, '').trim();
            if (isValidExtractedCompany(cleaned)) return cleaned;
        }
    }

    const trustedBodyPatterns = [
        /your update from\s+([^.!?\n\-–—]+)/i,
        /your application was sent to\s+([^.!?\n]+)/i,
        /sent\s+by\s+[^.!?\n]{2,50}\s+on\s+behalf\s+of\s+([^.!?\n,]+)/i,
    ];

    for (const re of trustedBodyPatterns) {
        const m = body.match(re);
        if (m?.[1]) {
            const cleaned = stripEmojisAndTrailingPunct(m[1]);
            if (isValidExtractedCompany(cleaned, { trustedSource: true })) return cleaned;
        }
    }

    const bodyPatterns = [
        /applying for (?:a |the )?(?:.+?\s+)?(?:position|role)\s+(?:here\s+)?(?:at|@)\s+([^.!?\n,]+)/i,
        /thank(?:s| you)\s+(?:so much\s+)?for\s+(?:your\s+(?:recent\s+)?)?(?:interest in|applying to)\s+(?:joining\s+(?:us\s+(?:at|@)\s+)?)?([^.!?\n,]+?)(?:\s+(?:and|for|to|[-–—])|$)/i,
        /לקריירה ב([^\n.!?,]+)/,
        /למשרה ב([^\n.!?,]+)/,
    ];

    for (const re of bodyPatterns) {
        const m = body.match(re);
        if (m?.[1]) {
            const cleaned = stripEmojisAndTrailingPunct(m[1]);
            if (isValidExtractedCompany(cleaned)) return cleaned;
        }
    }

    return '';
}

function extractRoleFromText(subject, bodyText, company = '') {
    const subj = cleanWhitespace(subject);
    const body = decodeEntities(bodyText || '');

    const subjectPatterns = [
        /^your application to\s+(.+?)\s+at\s+.+$/i,
        /^you applied to\s+(.+?)\s+at\s+.+$/i,
        /(?:we got it\s*[-–—:!]*\s*)?thank(?:s| you)\s+for\s+applying\s+for\s+(?:the\s+)?(.+?)(?:\s+(?:position|role|job))?(?:\s+(?:here\s+)?(?:at|@)\s+.+)?$/i,
        /(?:we got it\s*[-–—:!]*\s*)?thank(?:s| you)\s+for\s+applying\s+to\s+(?:the\s+(.+?)(?:\s+(?:position|role|job))?(?:\s+(?:here\s+)?(?:at|@)\s+.+)?|(.+?)(?:\s+(?:position|role|job)(?:\s+(?:here\s+)?(?:at|@)\s+.+)?|\s+(?:here\s+)?(?:at|@)\s+.+))$/i,
        /^your application to\s+[^–—\-|]+?\s*[–—\-|]\s*(.+)$/i,
        /^your application for\s+(.+?)\s+(?:at|@)\s+.+$/i,
        /next steps for your job application\s*:\s*(.+?)\s+(?:at|@)\s+.+$/i,
        /thank(?:s| you)\s+for\s+applying\s*[-–—:]\s*(.+?)\s*(?:@|\bat\b)\s+.+$/i,
    ];

    for (const re of subjectPatterns) {
        const m = subj.match(re);
        const rawMatch = m?.[1] || m?.[2];
        if (rawMatch) {
            const candidate = cleanExtractedRole(rawMatch, company);
            if (candidate) return candidate;
        }
    }

    const bodyPatterns = [
        /(?:applying|applied|received your application|submitted your (?:application|resume)|interest in [^\n.!?]{2,60}? and)\s+(?:for|to)\s+(?:the\s+)?(?:position of\s+)?([^\n.!?,]{3,140}?)(?:\s+(?:position|role|opportunity|here at|at|@)\b|[.!?\n])/i,
        /interest in [^\n.!?]{2,60}?\s+and\s+(?:the\s+)?(?!your\b|our\b|this\b|that\b|other\b|future\b)([^\n.!?,]{3,140}?)\s+(?:position|role|opportunity)\b/i,
        /(?:unfortunately,?\s+)?the\s+([^\n.!?,]{3,120}?)\s+(?:position|role|opportunity)\s+(?:for\s+which\s+you|you\s+applied|is\s+no\s+longer|has\s+been\s+(?:filled|closed))/i,
        /(?:for the\s+)([^\n.!?,]{3,140}?)\s+(?:position|role)\b/i,
    ];

    for (const re of bodyPatterns) {
        const m = body.match(re);
        if (m?.[1]) {
            const candidate = cleanExtractedRole(m[1], company);
            if (candidate) return candidate;
        }
    }

    return '';
}

/**
 * Parse a LinkedIn application confirmation email (`jobs-noreply@linkedin.com`).
 * Returns structured job metadata including canonical LinkedIn job URL & jobId,
 * or `null` if the email is not a LinkedIn application confirmation.
 *
 * @param {{ from?: string, subject?: string, bodyText?: string, rawHtml?: string, receivedAt?: Date|string }} email
 */
function extractLinkedInConfirmation(email = {}) {
    const { from = '', subject = '', bodyText = '', rawHtml = '', receivedAt } = email;
    const address = extractEmailAddress(from);
    const rootDomain = getRootDomain(address);
    if (rootDomain !== 'linkedin.com') return null;

    const combinedForTemplate = `${bodyText}\n${rawHtml}`;
    const template = extractLinkedInTemplate(combinedForTemplate);
    if (template) {
        if (
            template.startsWith('email_jobs_application_rejected') ||
            template.startsWith('email_jobs_job_application_viewed')
        ) {
            return null;
        }
    }

    const cleanSubj = cleanWhitespace(subject);
    const sentMatch = cleanSubj.match(/your application was sent to\s+(.+)$/i);
    const appliedMatch = cleanSubj.match(/you applied to\s+(.+?)\s+at\s+(.+)$/i);
    const isConfirmTemplate = template.startsWith('email_application_confirmation');

    if (!isConfirmTemplate && !sentMatch && !appliedMatch) {
        return null;
    }

    const liLink = extractLinkedInJobId(bodyText) || extractLinkedInJobId(rawHtml);

    let company = sentMatch?.[1]
        ? stripEmojisAndTrailingPunct(sentMatch[1])
        : (appliedMatch?.[2] ? stripEmojisAndTrailingPunct(appliedMatch[2]) : '');
    let roleTitle = appliedMatch?.[1] ? cleanExtractedRole(appliedMatch[1], company) : '';
    let location = '';

    // Parse standard LinkedIn plain-text block:
    //   Your application was sent to <Company>
    //   <Role Title>
    //   <Company>
    //   <Location>
    //   View job: https://www.linkedin.com/comm/jobs/view/<JOB_ID>/...
    const lines = decodeEntities(bodyText)
        .split(/\r?\n/)
        .map((l) => l.replace(/\s+/g, ' ').trim())
        .filter(Boolean);

    const headerIdx = lines.findIndex((l) => /^your application was sent to\s+/i.test(l));
    if (headerIdx !== -1) {
        if (!company) {
            const hm = lines[headerIdx].match(/^your application was sent to\s+(.+)$/i);
            if (hm?.[1]) company = stripEmojisAndTrailingPunct(hm[1]);
        }

        const isStopLine = (line) =>
            !line ||
            /^view job\s*:/i.test(line) ||
            /^https?:\/\//i.test(line) ||
            /^-{4,}$/.test(line) ||
            /^this email was intended/i.test(line) ||
            /^applied on\b/i.test(line) ||
            /^your application\b/i.test(line);

        const line1 = lines[headerIdx + 1];
        const line2 = lines[headerIdx + 2];
        const line3 = lines[headerIdx + 3];

        if (!roleTitle && line1 && !isStopLine(line1)) {
            roleTitle = cleanExtractedRole(line1, company) || cleanWhitespace(line1);
        }
        if (!company && line2 && !isStopLine(line2)) {
            company = stripEmojisAndTrailingPunct(line2);
        }
        if (line3 && !isStopLine(line3) && line3.length <= 100) {
            // Confirm line2 matches company (or isn't itself the location)
            if (
                line2 &&
                company &&
                line2.toLowerCase().trim() === company.toLowerCase().trim()
            ) {
                location = cleanWhitespace(line3);
            } else if (!line2 || !isStopLine(line2)) {
                location = cleanWhitespace(line3);
            }
        }
    }

    if (!isValidExtractedCompany(company, { trustedSource: true })) return null;

    const dateIso = receivedAt instanceof Date
        ? receivedAt.toISOString()
        : (receivedAt ? new Date(receivedAt).toISOString() : new Date().toISOString());

    return {
        isLinkedInConfirmation: true,
        company,
        roleTitle: roleTitle || '',
        location: location || '',
        link: liLink?.canonicalUrl || '',
        jobId: liLink?.jobId || null,
        date: dateIso,
        detectedStatus: 'Applied',
        suggestedStatus: 'Applied',
    };
}

/**
 * Extract structured candidate metadata from ANY genuine unmatched application email
 * (non-LinkedIn Applied confirmations, or unmatched lifecycle emails like LinkedIn viewed/rejected
 * such as the 4Cast case). Returns `null` if noise, personal email without strong signal,
 * non-application status, or no valid company can be extracted.
 *
 * @param {{ from?: string, subject?: string, bodyText?: string, rawHtml?: string, receivedAt?: Date|string }} email
 * @param {{ classifiedStatus?: string, isNoise?: boolean }} classification
 */
function extractGenericApplicationCandidate(email = {}, classification = {}) {
    if (classification?.isNoise) return null;

    const status = classification?.classifiedStatus || 'unknown';
    if (!VALID_SUGGESTION_STATUSES.has(status)) return null;

    const { from = '', subject = '', bodyText = '', rawHtml = '', receivedAt } = email;
    const address = extractEmailAddress(from);
    const rootDomain = getRootDomain(address);
    const domainStem = rootDomain.split('.')[0] || '';

    // Never suggest from personal email addresses unless subject explicitly references an application
    if (PERSONAL_EMAIL_DOMAINS.has(domainStem)) {
        if (!/\b(?:application|interview|offer|applied)\b/i.test(subject)) {
            return null;
        }
    }

    // Extract company in priority order: Display Name (when non-ATS/non-aggregator) / Subject / Body / Domain
    const isAggregator = AGGREGATOR_DOMAINS.has(rootDomain);
    const textCompany = extractCompanyFromText(subject, bodyText);
    const displayCompany = isAggregator ? '' : cleanCompanyFromDisplayName(from);
    const domainCompany = isAggregator ? '' : extractCompanyFromSenderDomain(from);

    // For direct/ATS emails, prefer cleaned display name when available (e.g. "Helfy", "VAST Data",
    // "ServiceNow", "Plus500"), otherwise subject/body text, otherwise ATS subdomain / domain.
    // For LinkedIn/aggregators, displayCompany & domainCompany are empty so textCompany wins.
    const company = textCompany || displayCompany || domainCompany;
    if (!isValidExtractedCompany(company, { trustedSource: true })) return null;

    const roleTitle = extractRoleFromText(subject, bodyText, company);
    const directLink = extractDirectJobUrl(`${bodyText}\n${rawHtml}`);
    const li = directLink ? extractLinkedInJobId(directLink) : null;

    const dateIso = receivedAt instanceof Date
        ? receivedAt.toISOString()
        : (receivedAt ? new Date(receivedAt).toISOString() : new Date().toISOString());

    const isLifecycleRecovery = status !== 'Applied';

    return {
        isLinkedInConfirmation: false,
        isLifecycleRecovery,
        company,
        roleTitle: roleTitle || '',
        location: '',
        link: directLink || '',
        jobId: li?.jobId || null,
        date: dateIso,
        detectedStatus: status,
        suggestedStatus: status,
    };
}

const FRESH_CONFIRMATION_SIGNALS = [
    'application was sent',
    'application has been submitted',
    'we received your application',
    "we've received your application",
    'we have received your application',
    'your application has been received',
    'successfully received your application',
    'application received',
    'application confirmation',
    'successfully submitted',
    'we got it',
    'we got your application',
    'we received your information',
    "confirm that we've received",
    'received your resume',
    'received your cv',
    'your application is queued',
    'thank you for applying',
    'thanks for applying',
    'thank you for submitting',
    'thanks for submitting',
    'תודה על הגשת מועמדות',
    'קורות החיים שלך נקלטו',
    'מועמדותך התקבלה',
    'פנייתך התקבלה',
    'קיבלנו את קורות החיים',
];

const NON_CONFIRMATION_DISQUALIFIERS = [
    'your application was viewed by',
    'after careful consideration',
    'after carefully reviewing',
    'after reviewing',
    'we have decided',
    "we've decided",
    'decided not to',
    'unfortunately',
    'other candidates',
    'another candidate',
    'move forward with candidates',
    'moving forward with candidates',
    'move ahead with candidates',
    'moving ahead with candidates',
    'proceed with candidates',
    'proceeding with candidates',
    'more closely aligns',
    'more closely align',
    'more closely match',
    'more closely meet',
    "isn't the outcome",
    'is not the outcome',
    'not the outcome',
    'outcome you may have hoped for',
    'outcome you were hoping for',
    'disappointing news',
    'not moving forward',
    'not to move forward',
    'not selected',
    'regret to inform',
    'no longer under consideration',
    'בחרנו לא להתקדם',
    'לצערנו',
    'מועמדים אחרים',
];

/**
 * Determine whether an email is a genuine, fresh initial application confirmation
 * (e.g. LinkedIn "your application was sent to ...", Comeet "We Got It", ATS "Application Received")
 * as opposed to a lifecycle event (LinkedIn "viewed", soft rejection, interview invite).
 *
 * Used to prevent a brand-new re-application confirmation from being silently swallowed
 * by an old or previously Rejected application at the same company.
 *
 * @param {{ from?: string, subject?: string, bodyText?: string, rawHtml?: string, receivedAt?: Date|string }} email
 * @param {{ classifiedStatus?: string, isNoise?: boolean }} [classification]
 */
function isFreshApplicationConfirmation(email = {}, classification = {}) {
    if (classification?.isNoise) return false;

    if (extractLinkedInConfirmation(email)) {
        return true;
    }

    if (String(classification?.classifiedStatus || '').toLowerCase() !== 'applied') {
        return false;
    }

    const { subject = '', bodyText = '', rawHtml = '' } = email;
    const template = extractLinkedInTemplate(`${bodyText}\n${rawHtml}`);
    if (
        template.startsWith('email_jobs_job_application_viewed') ||
        template.startsWith('email_jobs_application_rejected')
    ) {
        return false;
    }

    const combined = cleanWhitespace(`${subject} ${bodyText}`).toLowerCase();
    if (!combined) return false;
    if (NON_CONFIRMATION_DISQUALIFIERS.some((phrase) => combined.includes(phrase))) {
        return false;
    }

    return FRESH_CONFIRMATION_SIGNALS.some((phrase) => combined.includes(phrase));
}

module.exports = {
    extractLinkedInJobId,
    extractDirectJobUrl,
    extractLinkedInConfirmation,
    extractGenericApplicationCandidate,
    isFreshApplicationConfirmation,
    extractCompanyFromText,
    extractRoleFromText,
    cleanCompanyFromDisplayName,
    isValidExtractedCompany,
};
