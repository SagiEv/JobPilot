'use strict';

const stringSimilarity = require('string-similarity');
const { normalizeText, extractEmailAddress, getRootDomain } = require('../services/emailClassifier/extractors');
const { sanitizeControlChars, zonedComponentsToUtcIso } = require('./icsParser.util');
const {
    extractSafeMeetingUrl,
    extractStructuredTextDateTime,
    MAX_TITLE_LEN,
    MAX_DETAILS_LEN,
} = require('./emailInterviewExtractor.util');
const {
    extractMeetingKey,
    toLocalDateKey,
    TIME_PROXIMITY_MS,
} = require('./interviewMatcher.util');

const MAX_PAST_GRACE_MS = 2 * 60 * 60 * 1000; // Allow up to 2h in the past (currently running / just started)
const MAX_FUTURE_DAYS = 365;

const CANCEL_SUBJECT_RE = /^(?:canceled(?:\s+event)?|cancelled(?:\s+event)?|ההזמנה בוטלה|האירוע בוטל)\s*:/i;

const EVENT_PLATFORM_DOMAINS = new Set([
    'luma.com',
    'lu.ma',
    'eventbrite.com',
    'meetup.com',
    'eventzilla.net',
    'hopin.com',
]);

const EVENT_RSVP_PHRASES = [
    'confirm your spot',
    'confirmed your spot',
    'your spot is confirmed',
    'registration confirmed',
    'you are registered',
    "you're registered",
    'your ticket',
    'event ticket',
    'ticket confirmed',
    'אושרה הגעתכם',
    'נרשמת בהצלחה',
    'הכרטיס שלך',
];

const MONTH_NAME_MAP = {
    jan: 1, january: 1,
    feb: 2, february: 2,
    mar: 3, march: 3,
    apr: 4, april: 4,
    may: 5,
    jun: 6, june: 6,
    jul: 7, july: 7,
    aug: 8, august: 8,
    sep: 9, sept: 9, september: 9,
    oct: 10, october: 10,
    nov: 11, november: 11,
    dec: 12, december: 12,
};

function isUpcomingEventWindow(isoDate, nowMs = Date.now()) {
    const ms = Date.parse(isoDate);
    if (!Number.isFinite(ms)) return false;
    const minMs = nowMs - MAX_PAST_GRACE_MS;
    const maxMs = nowMs + MAX_FUTURE_DAYS * 24 * 60 * 60 * 1000;
    return ms >= minMs && ms <= maxMs;
}

function cleanEventTitle(rawTitle, fallback = 'Scheduled Event') {
    let title = sanitizeControlChars(rawTitle || '')
        .replace(/^(?:הזמנה(?:\s+משולח\s+לא\s+מוכר)?|ההזמנה\s+עודכנה|invitation|updated\s+invitation|ticket(?:\s+for)?|registration\s+confirmed)\s*:\s*/i, '')
        .replace(/\*/g, '')
        .replace(/\s+/g, ' ')
        .trim();

    // Strip trailing Google Calendar Hebrew/English weekday suffix from subjects
    title = title.replace(/,\s*(?:יום\s+[\u0590-\u05FF׳']+|(?:mon|tue|wed|thu|fri|sat|sun)\b).*$/i, '').trim();

    if (!title || title.length < 2) return fallback;
    return title.slice(0, MAX_TITLE_LEN);
}

function sanitizeDescription(rawDesc) {
    if (!rawDesc) return '';
    let desc = sanitizeControlChars(rawDesc);
    desc = desc.replace(/-::~:~::~[\s\S]*?::~:~::-/g, (block) => {
        const url = extractSafeMeetingUrl(block);
        return url ? `Meeting link: ${url}` : '';
    });
    desc = desc.replace(/\b(?:javascript|data|vbscript|file):[^\s)]+/gi, '[removed]');
    return desc
        .replace(/[ \t]+/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

function buildEventDetails({ meetingUrl = '', location = '', dtStart = '', dtEnd = '', description = '' }) {
    const lines = [];
    if (meetingUrl) lines.push(`Meeting link: ${meetingUrl}`);

    const cleanLoc = sanitizeControlChars(location || '').trim();
    if (cleanLoc && cleanLoc !== meetingUrl && !/^https?:\/\/\S+$/i.test(cleanLoc)) {
        lines.push(`Location: ${cleanLoc.slice(0, 240)}`);
    }

    if (dtStart && dtEnd) {
        const startMs = Date.parse(dtStart);
        const endMs = Date.parse(dtEnd);
        if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs) {
            const mins = Math.round((endMs - startMs) / 60000);
            if (mins > 0 && mins <= 720) lines.push(`Duration: ${mins} min`);
        }
    }

    const cleanDesc = sanitizeDescription(description);
    if (cleanDesc) {
        if (lines.length > 0) lines.push('');
        lines.push(cleanDesc);
    }
    return lines.join('\n').trim().slice(0, MAX_DETAILS_LEN);
}

function parseTimeString(raw) {
    const m = String(raw || '').trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i);
    if (!m) return null;
    let hour = Number(m[1]);
    const minute = m[2] !== undefined ? Number(m[2]) : 0;
    const mer = m[3] ? m[3].toLowerCase() : null;
    if (minute > 59) return null;
    if (mer) {
        if (hour < 1 || hour > 12) return null;
        if (mer === 'pm' && hour !== 12) hour += 12;
        if (mer === 'am' && hour === 12) hour = 0;
    } else if (hour > 23) {
        return null;
    }
    return { hour, minute };
}

/**
 * Parse split-line or ordinal full date+time formats used by timed assessments & ticket emails,
 * e.g.:
 *   "Assessment date: Monday 4th January 2027. Assessment login window: 12PM Israel time"
 *   "Wednesday, 13 January 2027\n17:00 - 20:00 GMT+2"
 */
function extractSplitDateAndTime(bodyText, fallbackTimezone = 'UTC') {
    if (!bodyText) return null;

    // First try single-line structured patterns
    const singleLine = extractStructuredTextDateTime(bodyText, fallbackTimezone);
    if (singleLine?.startIso) return singleLine;

    // Ordinal or standard full date with year: "4th January 2027" or "January 4, 2027" or "13 January 2027"
    const dateRe = /\b(?:(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})|([A-Za-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?),?\s+(\d{4})\b/i;
    const dm = bodyText.match(dateRe);
    if (!dm) return null;

    const day = Number(dm[1] || dm[4]);
    const month = MONTH_NAME_MAP[(dm[2] || dm[3] || '').toLowerCase()];
    const year = Number(dm[5]);
    if (!month || day < 1 || day > 31) return null;

    // Look for an explicit time within 200 chars around the date match
    const startWindow = Math.max(0, dm.index - 40);
    const windowStr = bodyText.slice(startWindow, dm.index + dm[0].length + 200);
    const timeRe = /(?:window\s*:\s*|at\s+|from\s+|\n|\s)(\d{1,2}:\d{2}\s*(?:am|pm)?|\d{1,2}\s*(?:am|pm))\b/i;
    const tm = windowStr.match(timeRe);
    if (!tm) return null;

    const parsedTime = parseTimeString(tm[1]);
    if (!parsedTime) return null;

    // Optional GMT+N offset in window
    const gmtMatch = windowStr.match(/GMT\s*([+-])\s*(\d{1,2})(?::?(\d{2}))?/i);
    if (gmtMatch) {
        const sign = gmtMatch[1] === '-' ? -1 : 1;
        const offsetMin = sign * (Number(gmtMatch[2]) * 60 + (gmtMatch[3] ? Number(gmtMatch[3]) : 0));
        const ms = Date.UTC(year, month - 1, day, parsedTime.hour, parsedTime.minute) - offsetMin * 60000;
        return Number.isFinite(ms) ? { startIso: new Date(ms).toISOString(), endIso: null } : null;
    }

    const tz = /\bisrael\s+time\b/i.test(windowStr) ? 'Asia/Jerusalem' : fallbackTimezone;
    const startIso = zonedComponentsToUtcIso(
        { year, month, day, hour: parsedTime.hour, minute: parsedTime.minute },
        tz
    );
    return startIso ? { startIso, endIso: null } : null;
}

/**
 * Extract a validated non-interview calendar event suggestion from an email.
 * Never returns past events, cancellations, or malformed/unsafe payloads.
 */
function extractNonInterviewEventCandidate(
    { from = '', subject = '', bodyText = '', icsEvent = null, classifiedStatus = 'unknown', matchedCompany = '' } = {},
    { timezone = 'UTC', nowMs = Date.now() } = {}
) {
    // ── Tier 1: Valid non-cancel upcoming .ics VEVENT ────────────────────────
    if (icsEvent && !icsEvent.rejectedReason && icsEvent.dtStart) {
        const isCancel =
            icsEvent.method === 'CANCEL' ||
            icsEvent.status === 'CANCELLED' ||
            CANCEL_SUBJECT_RE.test(subject || '');
        if (isCancel) return null;

        if (!isUpcomingEventWindow(icsEvent.dtStart, nowMs)) {
            return null;
        }

        const meetingUrl = extractSafeMeetingUrl(
            icsEvent.conferenceUrl,
            icsEvent.location,
            icsEvent.description,
            bodyText
        );
        const location = sanitizeControlChars(icsEvent.location || '').trim().slice(0, 240);
        const title = cleanEventTitle(icsEvent.summary || subject, 'Scheduled Event');
        const details = buildEventDetails({
            meetingUrl,
            location,
            dtStart: icsEvent.dtStart,
            dtEnd: icsEvent.dtEnd,
            description: icsEvent.description,
        });

        return {
            title,
            date: icsEvent.dtStart,
            endDate: icsEvent.dtEnd || null,
            allDay: Boolean(icsEvent.allDay),
            type: 'generic',
            details,
            location,
            meetingUrl,
            externalUid: icsEvent.externalUid || null,
            extractionSource: 'ics',
        };
    }

    // ── Tier 2: Selective non-ICS timed assessments or confirmed event RSVPs ─
    const address = extractEmailAddress(from);
    const rootDomain = getRootDomain(address);
    const normCombined = normalizeText(`${subject} ${bodyText}`);

    const isMatchedAssessment =
        String(classifiedStatus || '').toLowerCase() === 'assessment' &&
        Boolean(matchedCompany);
    const isEventPlatform = EVENT_PLATFORM_DOMAINS.has(rootDomain);
    const hasRsvpConfirmation = EVENT_RSVP_PHRASES.some((p) => normCombined.includes(p));

    if (!isMatchedAssessment && !isEventPlatform && !hasRsvpConfirmation) {
        return null;
    }

    const parsedDt = extractSplitDateAndTime(bodyText, timezone);
    if (!parsedDt || !isUpcomingEventWindow(parsedDt.startIso, nowMs)) {
        return null;
    }

    const meetingUrl = extractSafeMeetingUrl(bodyText);
    const title = cleanEventTitle(subject, isMatchedAssessment ? `${matchedCompany} Assessment` : 'Scheduled Event');
    const details = buildEventDetails({
        meetingUrl,
        dtStart: parsedDt.startIso,
        dtEnd: parsedDt.endIso,
        description: bodyText.slice(0, 800),
    });

    return {
        title,
        date: parsedDt.startIso,
        endDate: parsedDt.endIso || null,
        allDay: false,
        type: 'generic',
        details,
        location: '',
        meetingUrl,
        externalUid: null,
        extractionSource: isMatchedAssessment ? 'assessment_text' : 'rsvp_text',
    };
}

function extractEventUrlKey(text) {
    const meeting = extractMeetingKey(text);
    if (meeting) return meeting;
    const luma = String(text || '').match(/luma\.com\/e\/(?:ticket\/)?([a-z0-9_-]+)/i);
    if (luma) return `luma:${luma[1].toLowerCase()}`;
    return '';
}

function isDuplicateCalendarEvent(candidate, existingEvents = [], timezone = 'UTC') {
    if (!candidate || !candidate.date || !Array.isArray(existingEvents)) return false;
    const candMs = Date.parse(candidate.date);
    if (!Number.isFinite(candMs)) return false;

    const candTitle = normalizeText(candidate.title || '');
    const candDay = toLocalDateKey(candidate.date, timezone);
    const candUrlKey = extractEventUrlKey(`${candidate.meetingUrl || ''} ${candidate.details || ''}`);

    for (const ev of existingEvents) {
        if (!ev || ev.status === 'canceled') continue;
        if (candidate.externalUid && ev.external_uid && ev.external_uid === candidate.externalUid) {
            return true;
        }
        const evMs = Date.parse(ev.date);
        if (!Number.isFinite(evMs)) continue;

        const evTitle = normalizeText(ev.title || '');
        if (Math.abs(evMs - candMs) <= TIME_PROXIMITY_MS) {
            if (!candTitle || !evTitle || stringSimilarity.compareTwoStrings(candTitle, evTitle) >= 0.65) {
                return true;
            }
        }

        if (candUrlKey && toLocalDateKey(ev.date, timezone) === candDay) {
            const evUrlKey = extractEventUrlKey(ev.details || '');
            if (evUrlKey && evUrlKey === candUrlKey) return true;
        }
    }

    return false;
}

function isDuplicateEventSuggestion(candidate, recentSuggestions = [], timezone = 'UTC') {
    if (!candidate || !Array.isArray(recentSuggestions)) return false;
    const candMs = Date.parse(candidate.date);
    const candTitle = normalizeText(candidate.title || '');
    const candDay = toLocalDateKey(candidate.date, timezone);

    for (const notif of recentSuggestions) {
        const ec = notif?.metadata?.event_candidate || {};
        if (candidate.externalUid && ec.external_uid && ec.external_uid === candidate.externalUid) {
            return true;
        }
        const prevMs = Date.parse(ec.date);
        if (Number.isFinite(candMs) && Number.isFinite(prevMs) && Math.abs(candMs - prevMs) <= TIME_PROXIMITY_MS) {
            const prevTitle = normalizeText(ec.title || '');
            if (!candTitle || !prevTitle || stringSimilarity.compareTwoStrings(candTitle, prevTitle) >= 0.65) {
                return true;
            }
        }
        if (ec.date && toLocalDateKey(ec.date, timezone) === candDay && candTitle) {
            const prevTitle = normalizeText(ec.title || '');
            if (prevTitle && stringSimilarity.compareTwoStrings(candTitle, prevTitle) >= 0.85) {
                return true;
            }
        }
    }
    return false;
}

module.exports = {
    extractNonInterviewEventCandidate,
    extractSplitDateAndTime,
    isDuplicateCalendarEvent,
    isDuplicateEventSuggestion,
    isUpcomingEventWindow,
    cleanEventTitle,
};
