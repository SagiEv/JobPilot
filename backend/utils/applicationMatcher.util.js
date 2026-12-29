'use strict';

const stringSimilarity = require('string-similarity');
const { canonicalizeJobUrl } = require('./scraper.util');
const { extractLinkedInJobId } = require('./emailApplicationExtractor.util');

const COMPANY_SUFFIXES = /\b(inc|ltd|llc|gmbh|corp|co|company|group|holdings|plc|ag|sa|srl|bv)\b\.?/gi;

const INDUSTRY_SUFFIXES = new Set([
    'technologies', 'technology', 'security', 'systems', 'solutions', 'software',
    'labs', 'consulting', 'networks', 'analytics', 'digital', 'israel',
    'insurance', 'media', 'interactive', 'ventures', 'capital', 'robotics',
    'games', 'gaming', 'health', 'financial', 'investment', 'house', 'it', 'tech', 'ai',
    'renewable', 'energy', 'international', 'global', 'corporation', 'solar', 'power',
    'cyber', 'cybersecurity', 'semiconductors', 'pharmaceuticals', 'communications',
]);

const GENERIC_COMPANY_WORDS = new Set([
    'align', 'cover', 'rise', 'chalk', 'twine', 'morning', 'bestie', 'minute',
    'next', 'scale', 'bond', 'guide', 'point', 'frame', 'solid', 'final',
    'match', 'spark', 'shift', 'pulse', 'clear', 'trust', 'prime', 'core',
]);

const GENERIC_ROLE_WORDS = new Set([
    'engineer', 'engineering', 'developer', 'software', 'junior', 'senior',
    'position', 'role', 'level', 'entry', 'full', 'time', 'part', 'hybrid',
    'remote', 'onsite', 'site', 'israel', 'tel', 'aviv', 'tlv', 'mid',
]);

const INTERN_TRACK_RE = /\b(?:intern|internship|student)\b/i;
const SENIOR_TRACK_RE = /\b(?:senior|staff|principal|lead|director|vp)\b/i;

const EXPLICIT_REQ_ID_PATTERNS = [
    /\b(?:JR|REQ|JB|R)\-?\d{3,10}\b/gi,
    /(?:^|[\s(#\-])(\d{4,10})(?:$|[\s)#\-])/g,
];

const MS_PER_HOUR = 60 * 60 * 1000;
const MS_PER_DAY = 24 * MS_PER_HOUR;
const TERMINAL_STATUSES = new Set(['rejected', 'offer', 'hired', 'withdrawn', 'ignored']);

const DATE_ONLY_OR_MIDNIGHT_UTC_RE = /^(?:\d{4}-\d{2}-\d{2}|\d{4}-\d{2}-\d{2}T00:00:00(?:\.000)?(?:Z|\+00:00))$/;

/**
 * Determine whether an existing application is too old or already terminal relative to a
 * fresh initial application confirmation email — meaning the confirmation represents a
 * new re-application rather than a receipt for `app`.
 *
 * Never marks an app stale if it shares the exact same LinkedIn Job ID or canonical URL.
 *
 * @param {object} app
 * @param {Date|string} emailDate
 * @param {{ jobId?: string|null, link?: string, staleWindowDays?: number }} [opts]
 */
function isStaleOrTerminalForFreshConfirmation(app, emailDate, opts = {}) {
    if (!app) return false;

    const candJobId = opts.jobId || extractLinkedInJobId(opts.link || '')?.jobId || null;
    const candCanonUrl = opts.link ? canonicalizeJobUrl(opts.link) : '';

    if (app.link) {
        const appJobId = extractLinkedInJobId(app.link)?.jobId || null;
        if (candJobId && appJobId && candJobId === appJobId) return false;
        const appCanonUrl = canonicalizeJobUrl(app.link);
        if (candCanonUrl && appCanonUrl && candCanonUrl === appCanonUrl) return false;
    }

    const emailMs = emailDate instanceof Date ? emailDate.getTime() : Date.parse(emailDate || '');
    if (!Number.isFinite(emailMs)) return false;

    const statusLower = String(app.status || '').toLowerCase();
    if (TERMINAL_STATUSES.has(statusLower)) {
        const terminalMs = Date.parse(app.last_status_date || app.date || app.created_at || '');
        if (Number.isFinite(terminalMs) && (emailMs - terminalMs) > MS_PER_DAY) {
            return true;
        }
    }

    const staleWindowDays = opts.staleWindowDays ?? 14;
    const appMs = Date.parse(app.date || app.created_at || '');
    if (Number.isFinite(appMs) && (emailMs - appMs) > staleWindowDays * MS_PER_DAY) {
        return true;
    }

    return false;
}

function normalizeCompanyName(name) {
    if (!name) return '';
    const raw = String(name).toLowerCase();
    const withoutParens = raw.replace(/\s*\([^)]*\)/g, ' ');
    const base = withoutParens.replace(/[^a-z0-9\u0590-\u05ff]/g, '').trim() ? withoutParens : raw;
    return base
        .replace(/\.(ai|io|com|net|org|co)\b/gi, '')
        .replace(COMPANY_SUFFIXES, '')
        .replace(/[^a-z0-9\u0590-\u05ff\s]/g, ' ')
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
    const core = coreCompanyName(normName);
    if (normName.length <= 4 || core.length <= 4) return true;
    return GENERIC_COMPANY_WORDS.has(normName) || GENERIC_COMPANY_WORDS.has(core);
}

function computeCompanySimilarity(nameA, nameB) {
    const normA = normalizeCompanyName(nameA);
    const normB = normalizeCompanyName(nameB);
    if (!normA || !normB) return { matched: false, score: 0 };

    if (normA === normB) return { matched: true, score: 1.0 };

    const coreA = coreCompanyName(normA);
    const coreB = coreCompanyName(normB);
    const shortOrGeneric = isShortOrGenericCompany(normA) || isShortOrGenericCompany(normB);

    if (!shortOrGeneric && coreA && coreA === coreB) {
        return { matched: true, score: 0.95 };
    }

    const compactA = normA.replace(/\s+/g, '');
    const compactB = normB.replace(/\s+/g, '');
    const compactCoreA = coreA.replace(/\s+/g, '');
    const compactCoreB = coreB.replace(/\s+/g, '');

    if (compactA === compactB || (!shortOrGeneric && compactCoreA === compactCoreB)) {
        return { matched: true, score: 0.95 };
    }

    if (shortOrGeneric) {
        // Allow exact token match for short names like "alma" inside "alma lasers"
        const shorter = normA.length <= normB.length ? normA : normB;
        const longer = normA.length <= normB.length ? normB : normA;
        if (shorter.length >= 3 && !GENERIC_COMPANY_WORDS.has(shorter)) {
            const escaped = shorter.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            if (new RegExp(`^${escaped}\\b`).test(longer)) {
                return { matched: true, score: 0.82 };
            }
        }
        return { matched: false, score: 0 };
    }

    const simFull = stringSimilarity.compareTwoStrings(normA, normB);
    const simCore = stringSimilarity.compareTwoStrings(coreA, coreB);
    const simCompact = stringSimilarity.compareTwoStrings(compactA, compactB);
    const bestSim = Math.max(simFull, simCore, simCompact);

    if (bestSim >= 0.78) {
        return { matched: true, score: bestSim };
    }

    const minLen = Math.min(coreA.length, coreB.length);
    if (minLen >= 4 && (coreA.includes(coreB) || coreB.includes(coreA))) {
        return { matched: true, score: Math.max(bestSim, 0.78) };
    }

    return { matched: false, score: bestSim };
}

function normalizeRoleText(role) {
    if (!role) return '';
    return String(role)
        .toLowerCase()
        .replace(/\([^)]*\)/g, ' ')
        .replace(/[^a-z0-9\u0590-\u05ff\s]/g, ' ')
        .replace(/\bfull\s+stack\b/g, 'fullstack')
        .replace(/\bfront\s+end\b/g, 'frontend')
        .replace(/\bback\s+end\b/g, 'backend')
        .replace(/\bswe\b/g, 'software engineer')
        .replace(/\bsde\b/g, 'software development engineer')
        .replace(/\bsw\b/g, 'software')
        .replace(/\bdev\b/g, 'developer')
        .replace(/\beng\b/g, 'engineer')
        .replace(/\bfs\b/g, 'fullstack')
        .replace(/\bfe\b/g, 'frontend')
        .replace(/\bbe\b/g, 'backend')
        .replace(/\bml\b/g, 'machine learning')
        .replace(/\s+/g, ' ')
        .trim();
}

function hasSpecificRoleTokens(role) {
    const norm = normalizeRoleText(role);
    if (!norm) return false;
    const tokens = norm.split(' ').filter(Boolean);
    return tokens.some((t) => t.length >= 2 && !GENERIC_ROLE_WORDS.has(t));
}

/**
 * Determine whether a fresh initial application confirmation email clearly names a
 * DIFFERENT role than an existing active application at the same company — e.g. applying
 * to "Forward Deployed AI Engineer" days after applying to "Full Stack AI Engineer" at EY.
 *
 * Guarded against false positives:
 *  - Never unbinds when the classifier already matched via role/job-ID (`hasDisambiguator`).
 *  - Never unbinds when LinkedIn job ID or canonical URL matches.
 *  - Never unbinds when either role is empty or purely generic/shorthand ("Software Engineer", "SWE").
 *  - Never unbinds within a grace window of the existing app's timestamp (2h for precise timestamps,
 *    24h for legacy date-only midnight timestamps) so LinkedIn+ATS dual confirmations using
 *    different internal requisition titles are not split into duplicate suggestions.
 *
 * @param {object} app
 * @param {Date|string} emailDate
 * @param {{ extractedRole?: string, hasDisambiguator?: boolean, jobId?: string|null, link?: string, graceWindowMs?: number }} [opts]
 */
function isDistinctRoleForFreshConfirmation(app, emailDate, opts = {}) {
    if (!app || opts.hasDisambiguator) return false;

    const extractedRole = String(opts.extractedRole || '').trim();
    const appRole = String(app.position || app.role_id || '').trim();
    if (!extractedRole || !appRole) return false;

    // Never unbind when both point to the exact same LinkedIn job ID or canonical URL
    const candJobId = opts.jobId || extractLinkedInJobId(opts.link || '')?.jobId || null;
    const candCanonUrl = opts.link ? canonicalizeJobUrl(opts.link) : '';
    if (app.link) {
        const appJobId = extractLinkedInJobId(app.link)?.jobId || null;
        if (candJobId && appJobId && candJobId === appJobId) return false;
        const appCanonUrl = canonicalizeJobUrl(app.link);
        if (candCanonUrl && appCanonUrl && candCanonUrl === appCanonUrl) return false;
    }

    // Both titles must carry specific (non-generic) specialty tokens
    if (!hasSpecificRoleTokens(extractedRole) || !hasSpecificRoleTokens(appRole)) {
        return false;
    }

    if (computeRoleSimilarity(extractedRole, appRole).matched) {
        return false;
    }

    const emailMs = emailDate instanceof Date ? emailDate.getTime() : Date.parse(emailDate || '');
    if (!Number.isFinite(emailMs)) return false;

    const rawDates = [app.date, app.created_at].filter(Boolean);
    const parsedDates = rawDates
        .map((raw) => ({ raw: String(raw).trim(), ms: Date.parse(raw) }))
        .filter((d) => Number.isFinite(d.ms));
    if (parsedDates.length === 0) return false;

    const hasPreciseTimestamp = parsedDates.some((d) => !DATE_ONLY_OR_MIDNIGHT_UTC_RE.test(d.raw));
    const graceWindowMs = opts.graceWindowMs ?? (hasPreciseTimestamp ? 2 * MS_PER_HOUR : MS_PER_DAY);

    let minDiffMs = Infinity;
    for (const d of parsedDates) {
        const diff = Math.abs(emailMs - d.ms);
        if (diff < minDiffMs) minDiffMs = diff;
    }

    return minDiffMs > graceWindowMs;
}

function extractRoleReqIds(role) {
    const ids = new Set();
    if (!role) return ids;
    const str = String(role);
    for (const re of EXPLICIT_REQ_ID_PATTERNS) {
        re.lastIndex = 0;
        let m;
        while ((m = re.exec(str)) !== null) {
            const val = (m[1] || m[0] || '').toLowerCase().trim();
            if (val) ids.add(val);
        }
    }
    return ids;
}

function computeRoleSimilarity(roleA, roleB) {
    const normA = normalizeRoleText(roleA);
    const normB = normalizeRoleText(roleB);
    if (!normA || !normB) return { matched: false, score: 0 };

    // Track mismatch guard: Intern/Student vs Senior/Lead/Staff
    const aIntern = INTERN_TRACK_RE.test(roleA);
    const bIntern = INTERN_TRACK_RE.test(roleB);
    const aSenior = SENIOR_TRACK_RE.test(roleA);
    const bSenior = SENIOR_TRACK_RE.test(roleB);
    if ((aIntern && bSenior) || (bIntern && aSenior)) {
        return { matched: false, score: 0 };
    }

    if (normA === normB) return { matched: true, score: 1.0 };

    const minLen = Math.min(normA.length, normB.length);
    if (minLen >= 6 && (normA.includes(normB) || normB.includes(normA))) {
        return { matched: true, score: 0.90 };
    }

    const dice = stringSimilarity.compareTwoStrings(normA, normB);
    if (dice >= 0.65) {
        return { matched: true, score: dice };
    }

    // Distinctive token overlap
    const tokensA = new Set(normA.split(' ').filter((w) => w.length > 2 && !GENERIC_ROLE_WORDS.has(w)));
    const tokensB = new Set(normB.split(' ').filter((w) => w.length > 2 && !GENERIC_ROLE_WORDS.has(w)));
    if (tokensA.size > 0 && tokensB.size > 0) {
        let overlap = 0;
        for (const t of tokensA) {
            if (tokensB.has(t)) overlap++;
        }
        const smaller = Math.min(tokensA.size, tokensB.size);
        const ratio = overlap / smaller;
        if (ratio >= 0.5 && dice >= 0.45) {
            return { matched: true, score: Math.max(dice, ratio * 0.8) };
        }
    }

    return { matched: false, score: dice };
}

function computeDateDiffDays(dateA, app) {
    const msA = Date.parse(dateA);
    if (!Number.isFinite(msA)) return Infinity;

    const appDates = [app?.date, app?.created_at, app?.last_status_date]
        .map((d) => Date.parse(d))
        .filter((ms) => Number.isFinite(ms));

    if (appDates.length === 0) return Infinity;

    let minDiffMs = Infinity;
    for (const msB of appDates) {
        const diff = Math.abs(msA - msB);
        if (diff < minDiffMs) minDiffMs = diff;
    }

    return minDiffMs / MS_PER_DAY;
}

/**
 * Compute 4-word shingle Jaccard similarity between two job descriptions.
 */
function computeJdShingleSimilarity(textA, textB) {
    if (!textA || !textB) return 0;
    const tokenize = (s) =>
        String(s)
            .toLowerCase()
            .replace(/[^a-z0-9\u0590-\u05ff\s]/g, ' ')
            .split(/\s+/)
            .filter((w) => w.length >= 2);

    const wordsA = tokenize(textA);
    const wordsB = tokenize(textB);
    if (wordsA.length < 25 || wordsB.length < 25) return 0;

    const buildShingles = (words) => {
        const set = new Set();
        const limit = Math.min(words.length - 3, 600);
        for (let i = 0; i < limit; i++) {
            set.add(`${words[i]} ${words[i + 1]} ${words[i + 2]} ${words[i + 3]}`);
        }
        return set;
    };

    const setA = buildShingles(wordsA);
    const setB = buildShingles(wordsB);
    if (setA.size === 0 || setB.size === 0) return 0;

    let intersection = 0;
    for (const sh of setA) {
        if (setB.has(sh)) intersection++;
    }
    const union = setA.size + setB.size - intersection;
    return union > 0 ? intersection / union : 0;
}

/**
 * Multi-layer anti-duplicate matcher.
 * Determines whether a candidate application (from an email) already exists in `existingApps`,
 * even if the user manually edited fields (company casing/suffix, shortened role, date shifted
 * by timezone or retro-added, missing/external link, or pasted JD).
 *
 * @param {{ company?: string, roleTitle?: string, link?: string, jobId?: string|null, date?: string, description?: string, isLifecycleRecovery?: boolean }} candidate
 * @param {Array<object>} existingApps
 * @param {{ fuzzyDateWindowDays?: number, noRoleDateWindowDays?: number }} [options]
 * @returns {{ app: object, matchType: string, score: number } | null}
 */
function findMatchingApplication(candidate, existingApps = [], options = {}) {
    if (!candidate || !Array.isArray(existingApps) || existingApps.length === 0) {
        return null;
    }

    const fuzzyDateWindowDays = options.fuzzyDateWindowDays ?? (candidate.isLifecycleRecovery ? 90 : 14);
    const noRoleDateWindowDays = options.noRoleDateWindowDays ?? (candidate.isLifecycleRecovery ? 90 : 7);

    const candJobId = candidate.jobId || extractLinkedInJobId(candidate.link || '')?.jobId || null;
    const candCanonUrl = candidate.link ? canonicalizeJobUrl(candidate.link) : '';
    const candReqIds = extractRoleReqIds(candidate.roleTitle || '');

    // ── Layer 1: Exact LinkedIn Job ID or Canonical URL match ─────────────────
    for (const app of existingApps) {
        if (!app?.link) continue;
        const appJobId = extractLinkedInJobId(app.link)?.jobId || null;
        if (candJobId && appJobId && candJobId === appJobId) {
            return { app, matchType: 'exact_linkedin_id', score: 1.0 };
        }
        const appCanonUrl = canonicalizeJobUrl(app.link);
        if (candCanonUrl && appCanonUrl && candCanonUrl === appCanonUrl) {
            return { app, matchType: 'exact_url', score: 1.0 };
        }
    }

    // ── Layer 2: Company + Shared Explicit Requisition ID ─────────────────────
    if (candReqIds.size > 0 && candidate.company) {
        for (const app of existingApps) {
            const compSim = computeCompanySimilarity(candidate.company, app.company);
            if (!compSim.matched && compSim.score < 0.72) continue;

            const appRole = app.position || app.role_id || '';
            const appReqIds = extractRoleReqIds(appRole);
            for (const rid of candReqIds) {
                if (appReqIds.has(rid)) {
                    return { app, matchType: 'req_id', score: 0.95 };
                }
            }
        }
    }

    // ── Layer 3: Fuzzy Company + Role + Date Proximity ────────────────────────
    let bestFuzzy = null;
    for (const app of existingApps) {
        if (
            !candidate.isLifecycleRecovery &&
            isStaleOrTerminalForFreshConfirmation(app, candidate.date, {
                jobId: candJobId,
                link: candidate.link,
                staleWindowDays: fuzzyDateWindowDays,
            })
        ) {
            continue;
        }

        const compSim = computeCompanySimilarity(candidate.company, app.company);
        if (!compSim.matched) continue;

        const diffDays = computeDateDiffDays(candidate.date, app);
        const appJobId = extractLinkedInJobId(app.link || '')?.jobId || null;
        const hasConflictingLinkedInIds = Boolean(candJobId && appJobId && candJobId !== appJobId);

        const appRole = app.position || app.role_id || '';
        const hasCandRole = Boolean(candidate.roleTitle && candidate.roleTitle.trim());
        const hasAppRole = Boolean(appRole && appRole.trim());

        if (hasConflictingLinkedInIds) {
            // Two DIFFERENT LinkedIn job postings at the same company:
            // Allow legitimate re-applications (>48h apart, e.g. Yesod Dec 16 vs Dec 22 or Appdome Sep vs Nov).
            // Only suppress if virtually identical role within 48h.
            if (diffDays <= 2 && hasCandRole && hasAppRole) {
                const roleSim = computeRoleSimilarity(candidate.roleTitle, appRole);
                if (roleSim.score >= 0.85) {
                    const combined = (compSim.score + roleSim.score) / 2;
                    if (!bestFuzzy || combined > bestFuzzy.score) {
                        bestFuzzy = { app, matchType: 'fuzzy_metadata', score: combined };
                    }
                }
            }
            continue;
        }

        if (hasCandRole && hasAppRole) {
            if (diffDays > fuzzyDateWindowDays) continue;
            const roleSim = computeRoleSimilarity(candidate.roleTitle, appRole);
            if (roleSim.matched) {
                const combined = compSim.score * 0.5 + roleSim.score * 0.5;
                if (!bestFuzzy || combined > bestFuzzy.score) {
                    bestFuzzy = { app, matchType: 'fuzzy_metadata', score: combined };
                }
            }
        } else if (!hasCandRole) {
            // Candidate email has company only (e.g. "Your application was viewed by 4Cast" or
            // "Thank you for applying to EY"): if user already has an app for that company
            // within the window, consider it covered and do not suggest a duplicate.
            if (diffDays <= noRoleDateWindowDays) {
                if (!bestFuzzy || compSim.score > bestFuzzy.score) {
                    bestFuzzy = { app, matchType: 'company_date_only', score: compSim.score * 0.85 };
                }
            }
        }
    }

    if (bestFuzzy) return bestFuzzy;

    // ── Layer 4: Post-Scrape JD / Info Content Similarity ─────────────────────
    if (candidate.description && candidate.description.length >= 150) {
        let bestJd = null;
        for (const app of existingApps) {
            if (!app?.info || app.info.length < 150) continue;

            if (
                !candidate.isLifecycleRecovery &&
                isStaleOrTerminalForFreshConfirmation(app, candidate.date, {
                    jobId: candJobId,
                    link: candidate.link,
                    staleWindowDays: fuzzyDateWindowDays,
                })
            ) {
                continue;
            }

            const appJobId = extractLinkedInJobId(app.link || '')?.jobId || null;
            const diffDays = computeDateDiffDays(candidate.date, app);
            if (diffDays > fuzzyDateWindowDays) continue;
            if (candJobId && appJobId && candJobId !== appJobId && diffDays > 2) {
                continue;
            }

            const jaccard = computeJdShingleSimilarity(candidate.description, app.info);
            if (jaccard >= 0.55 && (!bestJd || jaccard > bestJd.score)) {
                bestJd = { app, matchType: 'jd_similarity', score: jaccard };
            }
        }
        if (bestJd) return bestJd;
    }

    return null;
}

/**
 * Check whether an `email_app_suggestion` notification already exists (pending, accepted, or dismissed)
 * for the same missing company+role within `windowDays`, preventing duplicate suggestion spam.
 *
 * @param {{ company?: string, roleTitle?: string, jobId?: string|null, link?: string, date?: string }} candidate
 * @param {Array<object>} recentSuggestions - existing notification rows of type `email_app_suggestion`
 * @param {number} [windowDays=14]
 */
function isDuplicateSuggestion(candidate, recentSuggestions = [], windowDays = 14) {
    if (!candidate?.company || !Array.isArray(recentSuggestions) || recentSuggestions.length === 0) {
        return false;
    }

    const candJobId = candidate.jobId || extractLinkedInJobId(candidate.link || '')?.jobId || null;
    const candMs = Date.parse(candidate.date || '') || Date.now();

    for (const notif of recentSuggestions) {
        const meta = notif?.metadata || {};
        const notifCompany = meta.company || '';
        const notifRole = meta.role_id || '';
        const notifJobId = meta.job_id || extractLinkedInJobId(meta.link || '')?.jobId || null;

        if (candJobId && notifJobId && candJobId === notifJobId) {
            return true;
        }

        const compSim = computeCompanySimilarity(candidate.company, notifCompany);
        if (!compSim.matched) continue;

        const notifMs = Date.parse(meta.date || notif.created_at || '');
        if (Number.isFinite(notifMs) && Math.abs(candMs - notifMs) > windowDays * MS_PER_DAY) {
            continue;
        }

        if (candidate.roleTitle && notifRole) {
            const roleSim = computeRoleSimilarity(candidate.roleTitle, notifRole);
            if (roleSim.matched) return true;
        } else {
            // Either candidate or existing suggestion lacks a role title → same company within window is duplicate
            return true;
        }
    }

    return false;
}

module.exports = {
    findMatchingApplication,
    isDuplicateSuggestion,
    isStaleOrTerminalForFreshConfirmation,
    isDistinctRoleForFreshConfirmation,
    computeCompanySimilarity,
    computeRoleSimilarity,
    computeJdShingleSimilarity,
    normalizeCompanyName,
};
