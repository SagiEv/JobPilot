'use strict';

const { normalizeMultilineText } = require('../textNormalizer');
const {
    decodeHtmlEntities,
    htmlToReadableText,
    cleanMalformedBoldHeadings,
} = require('./contentGuards');
const {
    normalizeLocation,
    validateExtractedJob,
    splitCompanyAndLocation,
    parseRoleAndCompanyFromTitle,
} = require('./metadataExtractors');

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

    const joinApplyMatch = raw.match(/Join to apply for the \*\*([^*\n]+?)\*\* role at \*\*([^*\n]+?)\*\*/i);
    if (joinApplyMatch) {
        roleTitle = joinApplyMatch[1].trim();
        company = joinApplyMatch[2].trim();
    }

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

    if (!roleTitle) {
        const h1Match = raw.match(/^#\s+([^\n]+)$/m);
        if (h1Match?.[1] && !/linkedin/i.test(h1Match[1])) {
            roleTitle = h1Match[1].trim();
        }
    }

    const alertLocMatch = raw.match(/Get notified about new [^\n]+? jobs in \*\*([^*\n]+?)\*\*/i);
    if (alertLocMatch?.[1]) {
        location = alertLocMatch[1].trim();
    }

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

    if (!roleTitle) roleTitle = titleMeta.roleTitle;
    if (!company) company = titleMeta.company;
    if (!location) location = titleMeta.location;

    const splitComp = splitCompanyAndLocation(company);
    if (splitComp.location) {
        company = splitComp.company;
        if (!location) location = splitComp.location;
    }

    const lines = raw.split('\n');

    const TRAILING_CUT_PATTERNS = [
        /^\s*Show more\s+Show less\s*$/i,
        /^\s*Referrals increase your chances of interviewing at\b/i,
        /^\s*See who you know\s*$/i,
        /^\s*Get notified about new\b/i,
        /^\s*Sign in to (?:set job alerts|create job alert)\b/i,
        /^\s*Set alert\s*$/i,
    ];

    let endIdx = lines.length;
    for (let i = 0; i < lines.length; i++) {
        const trimmed = lines[i].trim();
        if (i >= 5 && TRAILING_CUT_PATTERNS.some((re) => re.test(trimmed))) {
            endIdx = i;
            break;
        }
    }

    const preFooterLines = lines.slice(0, endIdx);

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

module.exports = {
    isLinkedInJobContent,
    extractLinkedInJobFromMarkdown,
    extractLinkedInGuestHtml,
};
