'use strict';

const stringSimilarity = require('string-similarity');
const { extractLinkedInJobId } = require('../../utils/emailApplicationExtractor.util');
const {
    PERSONAL_EMAIL_DOMAINS,
    TERMINAL_STATUSES,
    INDUSTRY_SUFFIXES,
    GENERIC_COMPANY_WORDS,
    GENERIC_ROLE_WORDS,
    INTERN_TRACK_RE,
} = require('./rules');
const {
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
    extractAppRoleAndId,
    normalizeRoleTokens,
    parseAppDateMs,
} = require('./extractors');
const { detectStatus } = require('./statusDetector');

/**
 * Classify a single email against the user's applications.
 *
 * @param {{ from: string, subject: string, bodySnippet: string }} email
 * @param {Array<{ id: number, company: string, position?: string, role_id?: string, status: string, date?: string }>} applications
 * @returns {{ applicationId: number|null, matchedCompany: string|null, matchedRole: string|null, classifiedStatus: string, confidence: number, isNoise?: boolean, ambiguous?: boolean }}
 */
function classifyEmail(email, applications) {
    const { from, subject, bodySnippet } = email || {};

    if (isNoiseEmail(email)) {
        return {
            applicationId: null,
            matchedCompany: null,
            matchedRole: null,
            classifiedStatus: 'unknown',
            confidence: 0,
            isNoise: true,
        };
    }

    const address = extractEmailAddress(from);
    const rootDomain = getRootDomain(address);
    const isLinkedIn = rootDomain === 'linkedin.com';
    const linkedInTemplate = isLinkedIn ? extractLinkedInTemplate(bodySnippet) : '';

    const normSubject = normalizeText(subject);
    const normDisplayName = normalizeCompany(extractDisplayName(from));
    const text = normalizeText(`${from || ''} ${subject || ''} ${bodySnippet || ''}`);
    const roleMatchText = normalizeRoleTokens(`${subject || ''} ${bodySnippet || ''}`);

    const senderDomain = extractDomain(from);
    const isAggregatorOrGenericAts = senderDomain === '';
    const isPersonalSender = PERSONAL_EMAIL_DOMAINS.has(senderDomain);
    const extractedCompany = isAggregatorOrGenericAts
        ? extractCompanyFromSubject(subject, bodySnippet)
        : '';

    const emailJobIds = extractJobIds(subject, bodySnippet);
    const emailLinkedInJobId = isLinkedIn
        ? (extractLinkedInJobId(`${subject || ''} ${bodySnippet || ''}`)?.jobId || null)
        : null;
    const emailIsIntern = INTERN_TRACK_RE.test(roleMatchText);

    let detectedStatus;
    if (linkedInTemplate.startsWith('email_jobs_application_rejected')) {
        detectedStatus = 'Rejected';
    } else if (
        linkedInTemplate.startsWith('email_application_confirmation') ||
        linkedInTemplate.startsWith('email_jobs_job_application_viewed')
    ) {
        detectedStatus = 'Applied';
    } else {
        detectedStatus = detectStatus(text, subject);
    }

    const candidates = [];

    for (const app of (applications || [])) {
        let score = 0;
        const normCompany = normalizeCompany(app.company);
        if (!normCompany) continue;

        const coreCompany = coreCompanyName(normCompany);
        const isShortOrGeneric = isShortOrGenericCompany(normCompany);
        const companyRegex = new RegExp(`\\b${escapeRegex(normCompany)}\\b`);
        const coreRegex = coreCompany && coreCompany !== normCompany
            ? new RegExp(`\\b${escapeRegex(coreCompany)}\\b`)
            : null;

        const inSubject = companyRegex.test(normSubject) ||
            (coreRegex && coreCompany.length >= 3 && (!GENERIC_COMPANY_WORDS.has(coreCompany)) && coreRegex.test(normSubject));
        const inDisplayName = Boolean(normDisplayName) && (
            companyRegex.test(normDisplayName) ||
            normDisplayName === normCompany ||
            (!isShortOrGeneric && coreCompany === coreCompanyName(normDisplayName))
        );

        if (isAggregatorOrGenericAts) {
            if (extractedCompany) {
                const extractedCore = coreCompanyName(extractedCompany);
                const simFull = stringSimilarity.compareTwoStrings(normCompany, extractedCompany);
                const simCore = stringSimilarity.compareTwoStrings(coreCompany, extractedCore);
                const sim = Math.min(simFull, simCore) >= 0.5 ? Math.max(simFull, simCore) : simCore;

                if (sim >= 0.85 || normCompany === extractedCompany || (!isShortOrGeneric && coreCompany === extractedCore)) {
                    score += 0.85;
                } else if (sim >= 0.72) {
                    score += 0.65;
                } else if (
                    !isShortOrGeneric &&
                    (extractedCompany.includes(normCompany) || normCompany.includes(extractedCompany)) &&
                    Math.min(extractedCompany.length, normCompany.length) >= 4
                ) {
                    score += 0.60;
                } else {
                    continue;
                }
            } else if (isLinkedIn) {
                const appLinkedInJobId = emailLinkedInJobId && app.link
                    ? (extractLinkedInJobId(app.link)?.jobId || null)
                    : null;
                if (emailLinkedInJobId && appLinkedInJobId === emailLinkedInJobId) {
                    score += 0.55;
                } else if (inSubject || inDisplayName) {
                    score += 0.55;
                } else {
                    continue;
                }
            } else {
                if (isShortOrGeneric) {
                    if (!inSubject && !inDisplayName) continue;
                    score += 0.55;
                } else if (inSubject || inDisplayName) {
                    score += 0.55;
                } else if (companyRegex.test(text)) {
                    score += 0.45;
                } else {
                    continue;
                }
            }
        } else if (isPersonalSender) {
            if (!inSubject) continue;
            score += 0.60;
        } else {
            const normDomain = normalizeCompany(senderDomain);
            const domainCore = coreCompanyName(normDomain);
            const directSimFull = stringSimilarity.compareTwoStrings(normCompany, normDomain);
            const directSimCore = stringSimilarity.compareTwoStrings(coreCompany, domainCore);
            const directSimilarity = Math.min(directSimFull, directSimCore) >= 0.5
                ? Math.max(directSimFull, directSimCore)
                : directSimCore;

            const compactCompany = normCompany.replace(/\s+/g, '');
            const compactCore = coreCompany.replace(/\s+/g, '');
            const compactDomain = normDomain.replace(/\s+/g, '');
            const isShortDomain = compactDomain.length <= 4;
            const exactDomainMatch = compactCompany === compactDomain || compactCore === compactDomain;
            const compactSim = isShortDomain
                ? (exactDomainMatch ? 1.0 : 0)
                : Math.max(
                    stringSimilarity.compareTwoStrings(compactCompany, compactDomain),
                    stringSimilarity.compareTwoStrings(compactCore, compactDomain)
                );
            const effectiveDomainSim = isShortDomain
                ? (exactDomainMatch ? 1.0 : 0)
                : Math.max(directSimilarity, compactSim);

            const domainTokenInCompany = normDomain.length >= 3 &&
                !INDUSTRY_SUFFIXES.has(normDomain) &&
                !GENERIC_COMPANY_WORDS.has(normDomain) &&
                new RegExp(`\\b${escapeRegex(normDomain)}\\b`).test(normCompany);

            // Handle concatenated company+industry domains (e.g. "solaraenergy" for "Solara Renewable Energy Ltd (SLRA)")
            let domainStartsWithCore = false;
            if (!isShortOrGeneric && compactCore.length >= 5 && compactDomain.startsWith(compactCore)) {
                const remainder = compactDomain.slice(compactCore.length);
                const companyTokens = normCompany.split(' ');
                if (
                    remainder &&
                    (INDUSTRY_SUFFIXES.has(remainder) || companyTokens.includes(remainder) || inSubject)
                ) {
                    domainStartsWithCore = true;
                }
            }

            const substringMatch = companyRegex.test(text);

            if (effectiveDomainSim >= 0.8 || inDisplayName) {
                score += 0.75;
            } else if (domainTokenInCompany || domainStartsWithCore) {
                score += 0.70;
            } else if (isShortOrGeneric) {
                if (!inSubject) continue;
                score += 0.55;
            } else if (substringMatch || inSubject) {
                score += 0.55;
                if (effectiveDomainSim >= 0.5) {
                    score += 0.15;
                }
            } else if (effectiveDomainSim >= 0.72) {
                score += 0.50;
            } else {
                continue;
            }
        }

        // ── Role / Job-ID disambiguation ──────────────────────────────────────
        const { roleTitle, normRole, jobId: appJobId } = extractAppRoleAndId(app);
        const cleanRole = normalizeRoleTokens(roleTitle);
        const appIsIntern = INTERN_TRACK_RE.test(roleTitle);
        let hasDisambiguator = false;

        if (emailLinkedInJobId && app.link) {
            const appLinkedInJobId = extractLinkedInJobId(app.link)?.jobId || null;
            if (appLinkedInJobId) {
                if (appLinkedInJobId === emailLinkedInJobId) {
                    score += 0.80;
                    hasDisambiguator = true;
                } else {
                    continue;
                }
            }
        }

        if (appJobId && emailJobIds.explicitIds.size > 0 && !emailJobIds.allIds.has(appJobId)) {
            continue;
        }

        if (
            appIsIntern &&
            !emailIsIntern &&
            (emailJobIds.explicitIds.size > 0 || /\b(?:senior|staff|principal|lead)\b/i.test(normSubject))
        ) {
            continue;
        }

        if (appJobId && emailJobIds.allIds.has(appJobId)) {
            score += 0.50;
            hasDisambiguator = true;
        }

        if (emailIsIntern && !appIsIntern && !hasDisambiguator) {
            score -= 0.35;
        }

        if ((normRole && text.includes(normRole)) || (cleanRole && cleanRole.length >= 6 && roleMatchText.includes(cleanRole))) {
            score += 0.30;
            hasDisambiguator = true;
        } else if (cleanRole) {
            const companyTokens = new Set(normCompany.split(/\s+/).filter(Boolean));
            const roleWords = cleanRole
                .split(/\s+/)
                .filter((w) => w.length > 3 && !GENERIC_ROLE_WORDS.has(w) && !companyTokens.has(w));
            if (roleWords.length > 0) {
                const wordHits = roleWords.filter((w) => roleMatchText.includes(w));
                if (wordHits.length >= Math.ceil(roleWords.length / 2)) {
                    score += 0.20;
                    hasDisambiguator = true;
                }
            }
        }

        if (detectedStatus !== 'unknown') {
            score += 0.15;
        }

        const isTerminal = TERMINAL_STATUSES.has(String(app.status || '').toLowerCase());
        candidates.push({
            app,
            normCompany,
            roleTitle: roleTitle || null,
            score,
            hasDisambiguator,
            isTerminal,
            dateMs: parseAppDateMs(app),
        });
    }

    if (candidates.length === 0) {
        return {
            applicationId: null,
            matchedCompany: null,
            matchedRole: null,
            classifiedStatus: detectedStatus,
            confidence: 0,
        };
    }

    candidates.sort((a, b) => {
        if (Math.abs(b.score - a.score) > 0.001) return b.score - a.score;
        if (a.normCompany === b.normCompany && a.isTerminal !== b.isTerminal) {
            return a.isTerminal ? 1 : -1;
        }
        if (b.dateMs !== a.dateMs) return b.dateMs - a.dateMs;
        return (Number(b.app.id) || 0) - (Number(a.app.id) || 0);
    });

    const winner = candidates[0];
    const MIN_MATCH_CONFIDENCE = 0.45;

    if (winner.score < MIN_MATCH_CONFIDENCE) {
        return {
            applicationId: null,
            matchedCompany: null,
            matchedRole: null,
            classifiedStatus: detectedStatus,
            confidence: 0,
        };
    }

    const tiedActiveSiblings = candidates.filter((c) =>
        !c.isTerminal &&
        c.normCompany === winner.normCompany &&
        Math.abs(c.score - winner.score) <= 0.001
    );
    const ambiguous = !winner.isTerminal && !winner.hasDisambiguator && tiedActiveSiblings.length >= 2;

    let ambiguousCandidates;
    if (ambiguous) {
        const statusRank = (status) => {
            const s = String(status || '').toLowerCase();
            if (s === 'interviewing') return 3;
            if (s === 'screening' || s === 'assessment') return 2;
            return 1;
        };
        ambiguousCandidates = [...tiedActiveSiblings]
            .sort((a, b) => {
                const rankDiff = statusRank(b.app.status) - statusRank(a.app.status);
                if (rankDiff !== 0) return rankDiff;
                if (b.dateMs !== a.dateMs) return b.dateMs - a.dateMs;
                return (Number(b.app.id) || 0) - (Number(a.app.id) || 0);
            })
            .map((c) => ({
                id: c.app.id,
                company: c.app.company,
                role_id: c.roleTitle || '',
                status: c.app.status || 'Applied',
                date: c.app.date || null,
            }));
    }

    return {
        applicationId: winner.app.id,
        matchedCompany: winner.app.company,
        matchedRole: winner.roleTitle,
        classifiedStatus: detectedStatus,
        confidence: Math.min(winner.score, 1.0),
        ambiguous,
        hasDisambiguator: Boolean(winner.hasDisambiguator),
        ...(ambiguousCandidates ? { ambiguousCandidates } : {}),
    };
}

module.exports = {
    classifyEmail,
};
