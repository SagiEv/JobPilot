'use strict';

const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Normalizes text for flexible role/tech matching (hyphen/underscore/slash -> space).
 */
const normalizeForMatch = (text = '') =>
    String(text)
        .toLowerCase()
        .replace(/[-_/]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

const extractUrlSlugText = (url = '') => {
    try {
        const { pathname } = new URL(url);
        return decodeURIComponent(pathname).replace(/\//g, ' ');
    } catch {
        return '';
    }
};

/**
 * Boundary-aware keyword matcher that handles punctuation/hyphenation variants
 * ("Full Stack" <-> "Full-Stack" <-> "Fullstack", "Node.js" <-> "NodeJS", "C++")
 * while avoiding false positives ("Java" vs "JavaScript", "AI" vs "Maintain", "Intern" vs "Internal").
 */
const matchesKeyword = (haystackRaw, keywordRaw) => {
    const kw = normalizeForMatch(keywordRaw);
    if (!kw) return false;
    const haystack = normalizeForMatch(haystackRaw);
    if (!haystack) return false;

    const startsAlnum = /^[a-z0-9]/.test(kw);
    const endsAlnum = /[a-z0-9]$/.test(kw);
    const pattern = `${startsAlnum ? '(?<![a-z0-9])' : ''}${escapeRegex(kw)}${endsAlnum ? '(?![a-z0-9])' : ''}`;
    if (new RegExp(pattern, 'i').test(haystack)) {
        return true;
    }

    // Multi-word or dotted keyword (e.g. "Full Stack" -> "fullstack", "Node.js" -> "nodejs")
    if (/[\s.]/.test(kw)) {
        const compactKw = kw.replace(/[\s.]+/g, '');
        if (compactKw.length >= 4) {
            const compactPattern = `(?<![a-z0-9])${escapeRegex(compactKw)}(?![a-z0-9])`;
            if (new RegExp(compactPattern, 'i').test(haystack)) {
                return true;
            }
        }
    }

    // Single-word keyword matching hyphenated/underscored/dotted title ("Fullstack" -> "Full-Stack", "NodeJS" -> "Node.js")
    const sepCollapsed = String(haystackRaw).toLowerCase().replace(/[-_.]+/g, '');
    if (new RegExp(pattern, 'i').test(sepCollapsed)) {
        return true;
    }

    return false;
};

/**
 * Filter jobs based on search keywords and exclude keywords.
 * When `includeDescription` is true (used for RSS items), the cleaned description
 * snippet is included in the searchable text alongside title and URL slug.
 */
const filterByKeywords = (jobs, keywords = [], excludeKeywords = [], { includeDescription = false } = {}) => {
    const cleanKeywords = (keywords || []).map(k => String(k || '').trim()).filter(Boolean);
    const cleanExcludes = (excludeKeywords || []).map(k => String(k || '').trim()).filter(Boolean);

    return (jobs || []).filter(job => {
        const parts = [job.title || '', extractUrlSlugText(job.url)];
        if (includeDescription && job.description) {
            parts.push(job.description);
        }
        const searchable = parts.join(' ');

        // Reject if any exclude keyword matches
        if (cleanExcludes.length > 0 && cleanExcludes.some(kw => matchesKeyword(searchable, kw))) {
            return false;
        }

        // Require at least one search keyword match when keywords are configured
        if (cleanKeywords.length > 0) {
            return cleanKeywords.some(kw => matchesKeyword(searchable, kw));
        }

        // No keywords = include everything
        return true;
    });
};

module.exports = {
    normalizeForMatch,
    extractUrlSlugText,
    matchesKeyword,
    filterByKeywords,
};
