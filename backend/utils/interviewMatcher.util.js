'use strict';

const stringSimilarity = require('string-similarity');
const {
    normalizeCompany,
    coreCompanyName,
    normalizeText,
} = require('../services/emailClassifier/extractors');
const { resolveTimeZone } = require('./icsParser.util');

const TIME_PROXIMITY_MS = 30 * 60 * 1000; // 30 minutes (preserves 45-60 min back-to-back panels)

function toLocalDateKey(isoDate, timezone = 'UTC') {
    const ms = Date.parse(isoDate);
    if (!Number.isFinite(ms)) return '';
    const tz = resolveTimeZone(timezone) || 'UTC';
    try {
        const parts = new Intl.DateTimeFormat('en-CA', {
            timeZone: tz,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
        }).formatToParts(new Date(ms));
        const map = {};
        for (const p of parts) {
            if (p.type !== 'literal') map[p.type] = p.value;
        }
        return `${map.year}-${map.month}-${map.day}`;
    } catch {
        return new Date(ms).toISOString().slice(0, 10);
    }
}

function extractMeetingKey(text) {
    if (!text || typeof text !== 'string') return '';
    const zoom = text.match(/zoom\.us\/j\/(\d{8,13})/i);
    if (zoom) return `zoom:${zoom[1]}`;

    const meet = text.match(/meet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3})/i);
    if (meet) return `gmeet:${meet[1].toLowerCase()}`;

    const teamsMeet = text.match(/teams\.(?:microsoft|live)\.com\/meet\/(\d{6,20})/i);
    if (teamsMeet) return `teams:${teamsMeet[1]}`;

    const teamsJoin = text.match(/teams\.microsoft\.com\/l\/meetup-join\/([^/?\s]+)/i);
    if (teamsJoin) return `teams:${teamsJoin[1].slice(0, 64)}`;

    const comeet = text.match(/meet\.comeet\.com\/join\?token=([a-z0-9]+)/i);
    if (comeet) return `comeet:${comeet[1].toLowerCase()}`;

    return '';
}

function isSameCompany(companyA, companyB) {
    const normA = normalizeCompany(companyA);
    const normB = normalizeCompany(companyB);
    if (!normA || !normB) return false;
    if (normA === normB) return true;

    const coreA = coreCompanyName(normA);
    const coreB = coreCompanyName(normB);
    if (coreA && coreB && coreA === coreB && coreA.length >= 3) return true;

    const simFull = stringSimilarity.compareTwoStrings(normA, normB);
    const simCore = coreA && coreB ? stringSimilarity.compareTwoStrings(coreA, coreB) : 0;
    return Math.max(simFull, simCore) >= 0.8;
}

function isEventForCompanyOrApps(event, applicationIds = [], company = '') {
    if (!event) return false;
    const appIdSet = new Set(
        (applicationIds || []).filter((id) => id != null).map((id) => Number(id))
    );
    if (event.application_id != null && appIdSet.has(Number(event.application_id))) {
        return true;
    }
    if (company && event.company && isSameCompany(event.company, company)) {
        return true;
    }
    return false;
}

function normalizeInterviewerSet(interviewers) {
    if (!Array.isArray(interviewers)) return new Set();
    const out = new Set();
    for (const name of interviewers) {
        const clean = normalizeText(name).replace(/[^a-z0-9\u0590-\u05ff\s]/g, '').trim();
        if (clean.length >= 2) out.add(clean);
    }
    return out;
}

function countInterviewerOverlap(setA, setB) {
    if (setA.size === 0 || setB.size === 0) return 0;
    let hits = 0;
    for (const a of setA) {
        if (setB.has(a)) {
            hits++;
            continue;
        }
        // Match first+last partial overlap (e.g. "efrat yanay" vs "efrat yanay rafalovitch")
        for (const b of setB) {
            if ((a.length >= 5 && b.includes(a)) || (b.length >= 5 && a.includes(b))) {
                hits++;
                break;
            }
        }
    }
    return hits;
}

function detectChangedFields(existingEvent, candidate) {
    const changed = [];

    const existingMs = Date.parse(existingEvent.date);
    const candMs = Date.parse(candidate.date);
    if (Number.isFinite(existingMs) && Number.isFinite(candMs) && Math.abs(existingMs - candMs) >= 60 * 1000) {
        changed.push('date');
    }

    const existInt = [...normalizeInterviewerSet(existingEvent.interviewers)].sort().join('|');
    const candInt = [...normalizeInterviewerSet(candidate.interviewers)].sort().join('|');
    if (candInt && candInt !== existInt) {
        changed.push('interviewers');
    }

    const existKey = extractMeetingKey(existingEvent.details || '');
    const candKey = extractMeetingKey(`${candidate.meetingUrl || ''} ${candidate.details || ''}`);
    if (candKey && candKey !== existKey) {
        changed.push('meeting_link');
    }

    const existLoc = (existingEvent.details || '').match(/^Location:\s*(.+)$/m)?.[1]?.trim() || '';
    const candLoc = (candidate.details || '').match(/^Location:\s*(.+)$/m)?.[1]?.trim() || '';
    if (candLoc && candLoc !== existLoc) {
        changed.push('location');
    }

    const existTitle = normalizeText(existingEvent.title || '');
    const candTitle = normalizeText(candidate.title || '');
    if (candTitle && candTitle !== existTitle && stringSimilarity.compareTwoStrings(existTitle, candTitle) < 0.85) {
        changed.push('title');
    }

    return changed;
}

/**
 * Match an extracted interview candidate against existing user events across 3 layers:
 *   Layer 3: Previously reverted/dismissed external_uid suppression
 *   Layer 1: Exact external_uid match (anti-spoofed: email_auto + same app/company)
 *   Layer 2: Cross-source / manual duplicate match (time proximity, meeting link, same-day interviewers/title)
 */
function matchExistingInterview(
    candidate,
    existingEvents = [],
    {
        applicationIds = [],
        company = '',
        timezone = 'UTC',
        suppressedExternalUids = new Set(),
    } = {}
) {
    if (!candidate || !candidate.date) {
        return { outcome: 'noop', reason: 'invalid_candidate' };
    }

    const events = Array.isArray(existingEvents) ? existingEvents : [];
    const effectiveCompany = company || candidate.company || '';

    // ── Layer 3: User previously undid/dismissed this exact invite UID ───────
    if (candidate.externalUid && suppressedExternalUids.has(candidate.externalUid)) {
        return { outcome: 'suppressed', reason: 'previously_reverted_uid' };
    }

    // ── Layer 1: Exact external_uid match (anti-spoofed) ─────────────────────
    if (candidate.externalUid) {
        const uidMatch = events.find(
            (ev) => ev?.external_uid && ev.external_uid === candidate.externalUid
        );
        if (uidMatch) {
            // Security guard: external emails can NEVER mutate manual events or another company's event
            const isAutoOwned = uidMatch.source === 'email_auto';
            const sameScope = isEventForCompanyOrApps(uidMatch, applicationIds, effectiveCompany);
            if (!isAutoOwned || !sameScope) {
                return { outcome: 'duplicate', event: uidMatch, reason: 'external_uid_protected' };
            }

            if (candidate.action === 'cancel') {
                if (uidMatch.status === 'canceled') {
                    return { outcome: 'noop', event: uidMatch, reason: 'already_canceled' };
                }
                return { outcome: 'cancel', event: uidMatch };
            }

            const changedFields = detectChangedFields(uidMatch, candidate);
            if (changedFields.length === 0 && uidMatch.status !== 'canceled') {
                return { outcome: 'noop', event: uidMatch, reason: 'unchanged_uid' };
            }
            return { outcome: 'update', event: uidMatch, changedFields };
        }
    }

    // Cancel invites only act on tracked email_auto events (never auto-cancel unmatched or manual events)
    if (candidate.action === 'cancel') {
        return { outcome: 'noop', reason: 'cancel_no_matching_auto_event' };
    }

    // ── Layer 2: Cross-source / manual duplicate detection ───────────────────
    const candMs = Date.parse(candidate.date);
    if (!Number.isFinite(candMs)) {
        return { outcome: 'noop', reason: 'invalid_date' };
    }
    const candDayKey = toLocalDateKey(candidate.date, timezone);
    const candMeetingKey = extractMeetingKey(`${candidate.meetingUrl || ''} ${candidate.details || ''}`);
    const candInterviewers = normalizeInterviewerSet(candidate.interviewers);
    const candTitleNorm = normalizeText(candidate.title || '');

    for (const ev of events) {
        if (!ev || ev.type !== 'interview' || ev.status === 'canceled') continue;
        if (!isEventForCompanyOrApps(ev, applicationIds, effectiveCompany)) continue;

        const evMs = Date.parse(ev.date);
        if (!Number.isFinite(evMs)) continue;

        // Rule 2a: Tight time proximity (<= 30 min; keeps 45-60 min back-to-back panels distinct!)
        if (Math.abs(evMs - candMs) <= TIME_PROXIMITY_MS) {
            return { outcome: 'duplicate', event: ev, reason: 'time_proximity' };
        }

        const evDayKey = toLocalDateKey(ev.date, timezone);
        if (!evDayKey || evDayKey !== candDayKey) continue;

        // Rule 2b: Same local day + same meeting link (catches manual AM/PM typos!)
        if (candMeetingKey) {
            const evMeetingKey = extractMeetingKey(ev.details || '');
            if (evMeetingKey && evMeetingKey === candMeetingKey) {
                return { outcome: 'duplicate', event: ev, reason: 'meeting_link' };
            }
        }

        // Rule 2c: Same local day + interviewer / title matching
        const evInterviewers = normalizeInterviewerSet(ev.interviewers);
        const overlap = countInterviewerOverlap(candInterviewers, evInterviewers);

        // If BOTH events explicitly name interviewers and they are completely disjoint,
        // treat them as distinct back-to-back interview sessions (e.g. panel 1 vs panel 2).
        if (candInterviewers.size > 0 && evInterviewers.size > 0 && overlap === 0) {
            continue;
        }

        if (overlap > 0) {
            return { outcome: 'duplicate', event: ev, reason: 'same_day_interviewer' };
        }

        const evTitleNorm = normalizeText(ev.title || '');
        if (candTitleNorm && evTitleNorm && stringSimilarity.compareTwoStrings(candTitleNorm, evTitleNorm) >= 0.75) {
            return { outcome: 'duplicate', event: ev, reason: 'same_day_title' };
        }
    }

    return { outcome: 'create' };
}

/**
 * Check if a pending/dismissed `email_interview_suggestion` already covers this candidate.
 */
function isDuplicateInterviewSuggestion(candidate, recentSuggestions = [], timezone = 'UTC') {
    if (!candidate || !Array.isArray(recentSuggestions)) return false;
    const candMs = Date.parse(candidate.date);
    const candDayKey = toLocalDateKey(candidate.date, timezone);
    const candMeetingKey = extractMeetingKey(`${candidate.meetingUrl || ''} ${candidate.details || ''}`);

    for (const notif of recentSuggestions) {
        const meta = notif?.metadata || {};
        const ic = meta.interview_candidate || {};
        if (candidate.externalUid && ic.external_uid && ic.external_uid === candidate.externalUid) {
            return true;
        }
        if (ic.company && candidate.company && !isSameCompany(ic.company, candidate.company)) {
            continue;
        }
        const prevMs = Date.parse(ic.date);
        if (Number.isFinite(candMs) && Number.isFinite(prevMs) && Math.abs(candMs - prevMs) <= TIME_PROXIMITY_MS) {
            return true;
        }
        if (candMeetingKey && ic.date && toLocalDateKey(ic.date, timezone) === candDayKey) {
            const prevKey = extractMeetingKey(`${ic.meeting_url || ''} ${ic.details || ''}`);
            if (prevKey && prevKey === candMeetingKey) return true;
        }
    }
    return false;
}

module.exports = {
    matchExistingInterview,
    isDuplicateInterviewSuggestion,
    isEventForCompanyOrApps,
    isSameCompany,
    extractMeetingKey,
    toLocalDateKey,
    detectChangedFields,
    TIME_PROXIMITY_MS,
};
