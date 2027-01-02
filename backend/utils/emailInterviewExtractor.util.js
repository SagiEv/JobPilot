'use strict';

const {
    HARD_INTERVIEW_NEGATIVE_GUARDS,
    STATUS_KEYWORDS,
} = require('../services/emailClassifier/rules');
const { normalizeText } = require('../services/emailClassifier/extractors');
const {
    sanitizeControlChars,
    zonedComponentsToUtcIso,
} = require('./icsParser.util');

const MAX_TITLE_LEN = 150;
const MAX_COMPANY_LEN = 120;
const MAX_DETAILS_LEN = 1200;
const MAX_INTERVIEWERS = 10;
const MAX_INTERVIEWER_NAME_LEN = 80;
const MAX_PAST_DAYS = 180;
const MAX_FUTURE_DAYS = 365;

const CANCEL_SUBJECT_RE = /^(?:canceled(?:\s+event)?|cancelled(?:\s+event)?|ההזמנה בוטלה|האירוע בוטל)\s*:/i;

const SCHEDULING_REQUEST_PHRASES = [
    'select a time for your interview',
    'choose the best time for you',
    'enter your availability',
    'update your availability',
    'please let us know when you',
    'book a time',
    'pick a time',
    'scheduling your ',
    'interview availability',
];

const BOT_EMAIL_LOCAL_RE = /^(?:no-?reply|donotreply|do-not-reply|scheduler|schedule|notifications?|calendar|invites?|recruiting|recruitment|careers|jobs|hr|talent|info|support|hello|team|interviews?)$/i;
const BOT_EMAIL_DOMAIN_RE = /(?:resource\.calendar\.google\.com|group\.calendar\.google\.com|comeet-notifications\.com|greenhouse\.io|greenhouse-mail\.io|lever\.co|ashbyhq\.com|workday\.com|calendly\.com)$/i;

const MEETING_URL_HOSTS = [
    'zoom.us',
    'meet.google.com',
    'teams.microsoft.com',
    'teams.live.com',
    'meet.comeet.com',
    'webex.com',
    'chime.aws',
    'whereby.com',
];

const PRIVATE_HOST_RE = /^(?:localhost|127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|169\.254\.|0\.0\.0\.0|\[::1\])/i;

const TZ_ABBR_TO_OFFSET_MIN = {
    UTC: 0,
    GMT: 0,
    IST: 120,
    IDT: 180,
    EST: -300,
    EDT: -240,
    CST: -360,
    CDT: -300,
    MST: -420,
    MDT: -360,
    PST: -480,
    PDT: -420,
    CET: 60,
    CEST: 120,
    BST: 60,
};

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

function normalizeEmailForComparison(email) {
    const clean = String(email || '').trim().toLowerCase();
    const at = clean.indexOf('@');
    if (at <= 0) return '';
    let local = clean.slice(0, at);
    let domain = clean.slice(at + 1);
    if (domain === 'googlemail.com') domain = 'gmail.com';
    if (domain === 'gmail.com') {
        const plus = local.indexOf('+');
        if (plus !== -1) local = local.slice(0, plus);
        local = local.replace(/\./g, '');
    }
    return `${local}@${domain}`;
}

function isBotOrResourceAttendee(attendee) {
    if (!attendee) return true;
    if (attendee.cuType && attendee.cuType !== 'INDIVIDUAL') return true;
    const email = String(attendee.email || '').trim().toLowerCase();
    if (!email) return true;
    const at = email.indexOf('@');
    if (at <= 0) return true;
    const local = email.slice(0, at);
    const domain = email.slice(at + 1);
    if (BOT_EMAIL_DOMAIN_RE.test(domain)) return true;
    if (BOT_EMAIL_LOCAL_RE.test(local)) return true;
    return false;
}

function isValidSafeHttpsUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return null;
    const trimmed = sanitizeControlChars(rawUrl).trim().replace(/[)>.,;]+$/, '');
    if (!/^https:\/\//i.test(trimmed)) return null;
    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol !== 'https:') return null;
        if (PRIVATE_HOST_RE.test(parsed.hostname)) return null;
        return parsed.toString();
    } catch {
        return null;
    }
}

function extractSafeMeetingUrl(...sources) {
    for (const src of sources) {
        if (!src || typeof src !== 'string') continue;
        // Direct URL check first (e.g. X-GOOGLE-CONFERENCE)
        const direct = isValidSafeHttpsUrl(src);
        if (direct) {
            const host = new URL(direct).hostname.toLowerCase();
            if (MEETING_URL_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) {
                return direct;
            }
        }
        // Scan URLs embedded in text
        const matches = src.match(/https:\/\/[^\s<>"{}|\\^`[\]]+/gi) || [];
        for (const candidate of matches) {
            const safe = isValidSafeHttpsUrl(candidate);
            if (!safe) continue;
            const host = new URL(safe).hostname.toLowerCase();
            if (MEETING_URL_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) {
                return safe;
            }
        }
    }
    return '';
}

function cleanInterviewerName(raw) {
    const cleaned = sanitizeControlChars(raw || '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\([^)]*\)/g, ' ')
        .replace(/^["'\s]+|["'\s]+$/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    if (!cleaned || cleaned.includes('@') || cleaned.length < 2) return '';
    return cleaned.slice(0, MAX_INTERVIEWER_NAME_LEN);
}

function extractInterviewersFromComeetText(text, candidateNameNorm = '') {
    if (!text) return [];
    const results = [];
    const pushName = (raw) => {
        const name = cleanInterviewerName(raw);
        if (!name) return;
        if (candidateNameNorm && name.toLowerCase() === candidateNameNorm) return;
        if (!results.some((r) => r.toLowerCase() === name.toLowerCase())) {
            results.push(name);
        }
    };

    // Pattern 1: "Interview with Hussein Satel (System Architect), Nir Cohen (CTO)"
    const withMatch = text.match(/interview(?:\s+for\s+the\s+[^|\n]+?\s+position)?\s+with\s+([^\n–—|]+)/i);
    if (withMatch && withMatch[1]) {
        const segment = withMatch[1].replace(/\b(?:at|on|via)\b.*$/i, '').trim();
        for (const part of segment.split(/,|&|\band\b/i)) {
            const candidate = cleanInterviewerName(part);
            if (candidate && /^[A-Z\u0590-\u05FF][\w\u0590-\u05FF'-]*(?:\s+[A-Z\u0590-\u05FF][\w\u0590-\u05FF'-]*){0,3}$/i.test(candidate)) {
                pushName(candidate);
            }
        }
    }

    // Pattern 2: Comeet markdown "Interview for the [Role Title](https://...) Dan Yahav (Senior VP...)"
    const mdMatch = text.match(/[Ii]nterview\s+for\s+the\s+\[[^\]]+\]\([^)]+\)\s*(?:position\s+with\s+)?([A-Z][a-zA-Z'-]+(?:\s+[A-Z][a-zA-Z'-]+){1,2})\s*(?:\(|$|\n)/);
    if (mdMatch && mdMatch[1]) {
        pushName(mdMatch[1]);
    }

    return results.slice(0, MAX_INTERVIEWERS);
}

function extractInterviewersFromIcs(icsEvent, { userEmail = '', candidateName = '' } = {}) {
    const normUserEmail = normalizeEmailForComparison(userEmail);
    const normCandidateName = cleanInterviewerName(candidateName).toLowerCase();

    const isSelf = (att) => {
        if (normUserEmail && normalizeEmailForComparison(att.email) === normUserEmail) return true;
        const cnNorm = cleanInterviewerName(att.cn).toLowerCase();
        if (normCandidateName && cnNorm && cnNorm === normCandidateName) return true;
        return false;
    };

    const humanAttendees = (icsEvent.attendees || []).filter(
        (att) => !isBotOrResourceAttendee(att) && !isSelf(att)
    );

    // Prefer required participants (actual interviewers) over optional coordinators when available
    const requiredHumans = humanAttendees.filter((a) => a.role !== 'OPT-PARTICIPANT');
    const chosen = requiredHumans.length > 0 ? requiredHumans : humanAttendees;

    const names = [];
    const pushUnique = (raw) => {
        const clean = cleanInterviewerName(raw);
        if (!clean) return;
        if (normCandidateName && clean.toLowerCase() === normCandidateName) return;
        if (!names.some((n) => n.toLowerCase() === clean.toLowerCase())) {
            names.push(clean);
        }
    };

    for (const att of chosen) {
        if (att.cn && !att.cn.includes('@')) {
            pushUnique(att.cn);
        } else if (att.email) {
            // Derive readable name from local-part (e.g. "dan.yahav@co.com" -> "Dan Yahav")
            const local = att.email.split('@')[0];
            if (local && local.includes('.')) {
                const derived = local
                    .split('.')
                    .filter((s) => s.length >= 2)
                    .map((s) => s[0].toUpperCase() + s.slice(1))
                    .join(' ');
                pushUnique(derived);
            }
        }
    }

    // Comeet fallback when ATTENDEE only contains the candidate
    if (names.length === 0 && icsEvent.description) {
        for (const n of extractInterviewersFromComeetText(icsEvent.description, normCandidateName)) {
            pushUnique(n);
        }
    }

    return names.slice(0, MAX_INTERVIEWERS);
}

function cleanInterviewTitle(rawTitle, { company = '', candidateName = '' } = {}) {
    let title = sanitizeControlChars(rawTitle || '')
        .replace(/^(?:הזמנה(?:\s+משולח\s+לא\s+מוכר)?|ההזמנה\s+עודכנה|ההזמנה\s+בוטלה|invitation|updated\s+invitation|canceled(?:\s+event)?|cancelled(?:\s+event)?|interview\s+reminder)\s*:\s*/i, '')
        .replace(/\*/g, '')
        .replace(/\s+/g, ' ')
        .trim();

    // Strip trailing Google Calendar date suffix if pulled from subject
    title = title.replace(/,\s*(?:יום\s+[\u0590-\u05FF׳']+|(?:mon|tue|wed|thu|fri|sat|sun)\b).*$/i, '').trim();

    // Remove candidate's own name when formatted as "Interview: <Name> - ..." or "... - <Name>"
    const cleanCand = cleanInterviewerName(candidateName);
    if (cleanCand && cleanCand.length >= 4) {
        const escaped = cleanCand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        title = title
            .replace(new RegExp(`\\s*[:\\-|]\\s*${escaped}\\s*(?:[-–—|]|$)`, 'i'), ' — ')
            .replace(new RegExp(`^${escaped}\\s*[:\\-|]\\s*`, 'i'), '')
            .replace(/\s*[-–—|:]\s*$/, '')
            .replace(/\s+/g, ' ')
            .trim();
    }

    if (!title || title.length < 2) {
        title = company ? `Interview with ${company}` : 'Scheduled Interview';
    }
    return title.slice(0, MAX_TITLE_LEN);
}

function cleanDescriptionSnippet(rawDesc) {
    if (!rawDesc) return '';
    let desc = sanitizeControlChars(rawDesc);

    // Strip Greenhouse internal use footer
    desc = desc.replace(/_{5,}[\s\S]*?for internal use:[\s\S]*$/i, '').trim();
    desc = desc.replace(/for internal use:\s*https?:\/\/\S+/gi, '').trim();

    // Strip Google Meet delimiter walls & dial-in boilerplate
    desc = desc.replace(/-::~:~::~[\s\S]*?::~:~::-/g, (block) => {
        const meetUrl = extractSafeMeetingUrl(block);
        return meetUrl ? `Google Meet: ${meetUrl}` : '';
    });

    // Strip Comeet "Reply above to continue..." prefix noise
    desc = desc.replace(/^reply above to continue the conversation with [^\n.]+\.?\s*sent by [^\n]+/i, '').trim();

    // Strip javascript:/data: links if ever present
    desc = desc.replace(/\b(?:javascript|data|vbscript|file):[^\s)]+/gi, '[removed]').trim();

    return desc
        .replace(/[ \t]+/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

function buildInterviewDetails({ meetingUrl = '', location = '', dtStart = '', dtEnd = '', description = '' }) {
    const lines = [];

    if (meetingUrl) {
        lines.push(`Meeting link: ${meetingUrl}`);
    }

    const cleanLoc = sanitizeControlChars(location || '').trim();
    if (cleanLoc && cleanLoc !== meetingUrl && !cleanLoc.includes(meetingUrl || '\0')) {
        // Avoid duplicating URL-only location
        const isUrlOnly = /^https?:\/\/\S+$/i.test(cleanLoc);
        if (!isUrlOnly) {
            lines.push(`Location: ${cleanLoc.slice(0, 240)}`);
        }
    }

    if (dtStart && dtEnd) {
        const startMs = Date.parse(dtStart);
        const endMs = Date.parse(dtEnd);
        if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs) {
            const mins = Math.round((endMs - startMs) / 60000);
            if (mins > 0 && mins <= 480) {
                lines.push(`Duration: ${mins} min`);
            }
        }
    }

    const cleanDesc = cleanDescriptionSnippet(description);
    if (cleanDesc) {
        if (lines.length > 0) lines.push('');
        lines.push(cleanDesc);
    }

    return lines.join('\n').trim().slice(0, MAX_DETAILS_LEN);
}

function isWithinDateSanityWindow(isoDate, nowMs = Date.now()) {
    const ms = Date.parse(isoDate);
    if (!Number.isFinite(ms)) return false;
    const minMs = nowMs - MAX_PAST_DAYS * 24 * 60 * 60 * 1000;
    const maxMs = nowMs + MAX_FUTURE_DAYS * 24 * 60 * 60 * 1000;
    return ms >= minMs && ms <= maxMs;
}

function parse12Or24HourTime(rawTime) {
    const m = String(rawTime || '').trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i);
    if (!m) return null;
    let hour = Number(m[1]);
    const minute = m[2] !== undefined ? Number(m[2]) : 0;
    const meridiem = m[3] ? m[3].toLowerCase() : null;
    if (minute > 59) return null;
    if (meridiem) {
        if (hour < 1 || hour > 12) return null;
        if (meridiem === 'pm' && hour !== 12) hour += 12;
        if (meridiem === 'am' && hour === 12) hour = 0;
    } else if (hour > 23) {
        return null;
    }
    return { hour, minute };
}

function parseGmtOffsetMinutes(rawOffset) {
    if (!rawOffset) return null;
    const m = String(rawOffset).trim().match(/^(?:GMT|UTC)?([+-])(\d{1,2})(?::?(\d{2}))?$/i);
    if (!m) return null;
    const sign = m[1] === '-' ? -1 : 1;
    const hours = Number(m[2]);
    const mins = m[3] ? Number(m[3]) : 0;
    if (hours > 14 || mins > 59) return null;
    return sign * (hours * 60 + mins);
}

/**
 * Tier-2 strict structured date/time extraction for non-ICS ATS confirmations/reminders
 * (e.g. Greenhouse "Date/Time: Oct 6, 2026 9:30am-12:00pm (GMT+03:00) Jerusalem").
 */
function extractStructuredTextDateTime(bodyText, fallbackTimezone = 'UTC') {
    if (!bodyText) return null;

    // Pattern A: "Date/Time: Oct 6, 2026 9:30am-12:00pm (GMT+03:00) Jerusalem"
    const ghRe = /date\s*\/\s*time\s*:\s*([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})\s+(?:at\s+)?(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)(?:\s*[-–—]\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?))?(?:\s*\((GMT[+-]\d{1,2}(?::?\d{2})?)\))?/i;
    const ghMatch = bodyText.match(ghRe);
    if (ghMatch) {
        const month = MONTH_NAME_MAP[ghMatch[1].toLowerCase()];
        const day = Number(ghMatch[2]);
        const year = Number(ghMatch[3]);
        const startT = parse12Or24HourTime(ghMatch[4]);
        if (month && day >= 1 && day <= 31 && startT) {
            const offsetMin = parseGmtOffsetMinutes(ghMatch[6]);
            let startIso = null;
            let endIso = null;
            if (offsetMin !== null) {
                const startMs = Date.UTC(year, month - 1, day, startT.hour, startT.minute) - offsetMin * 60000;
                startIso = new Date(startMs).toISOString();
                const endT = ghMatch[5] ? parse12Or24HourTime(ghMatch[5]) : null;
                if (endT) {
                    const endMs = Date.UTC(year, month - 1, day, endT.hour, endT.minute) - offsetMin * 60000;
                    if (endMs > startMs) endIso = new Date(endMs).toISOString();
                }
            } else {
                startIso = zonedComponentsToUtcIso({ year, month, day, hour: startT.hour, minute: startT.minute }, fallbackTimezone);
            }
            if (startIso) return { startIso, endIso };
        }
    }

    // Pattern B: Comeet/ATS full date line "Wednesday, 5 August 2026, 13:30 IDT" or "Sunday, June 21, 2026, 2:00 PM IDT"
    const fullDateRe = /\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday),?\s+(?:(\d{1,2})\s+([A-Za-z]{3,9})|([A-Za-z]{3,9})\s+(\d{1,2})),?\s+(\d{4}),?\s+(?:at\s+)?(\d{1,2}:\d{2}\s*(?:am|pm)?)\s*(UTC|GMT|IST|IDT|EST|EDT|CST|CDT|MST|MDT|PST|PDT|CET|CEST|BST)?\b/i;
    const fullMatch = bodyText.match(fullDateRe);
    if (fullMatch) {
        const day = Number(fullMatch[1] || fullMatch[4]);
        const monthStr = (fullMatch[2] || fullMatch[3] || '').toLowerCase();
        const month = MONTH_NAME_MAP[monthStr];
        const year = Number(fullMatch[5]);
        const startT = parse12Or24HourTime(fullMatch[6]);
        const tzAbbr = (fullMatch[7] || '').toUpperCase();
        if (month && day >= 1 && day <= 31 && startT) {
            let startIso = null;
            if (tzAbbr && Object.prototype.hasOwnProperty.call(TZ_ABBR_TO_OFFSET_MIN, tzAbbr)) {
                const startMs = Date.UTC(year, month - 1, day, startT.hour, startT.minute) - TZ_ABBR_TO_OFFSET_MIN[tzAbbr] * 60000;
                startIso = new Date(startMs).toISOString();
            } else {
                startIso = zonedComponentsToUtcIso({ year, month, day, hour: startT.hour, minute: startT.minute }, fallbackTimezone);
            }
            if (startIso) return { startIso, endIso: null };
        }
    }

    return null;
}

/**
 * Extract a validated interview event candidate from a parsed email + optional parsed ICS.
 * Returns null if the email does not represent a concrete, safe interview invite/update/cancel.
 */
function extractInterviewCandidate(
    { subject = '', bodyText = '', icsEvent = null, classifiedStatus = 'unknown', matchedCompany = '' } = {},
    { userEmail = '', candidateName = '', timezone = 'UTC', nowMs = Date.now() } = {}
) {
    const company = sanitizeControlChars(matchedCompany || '').trim().slice(0, MAX_COMPANY_LEN);
    const normSubj = normalizeText(subject);
    const normBody = normalizeText(bodyText);

    // ── Tier 1: ICS calendar invite (primary, highest precision) ─────────────
    if (icsEvent && !icsEvent.rejectedReason && icsEvent.dtStart) {
        const isCancel =
            icsEvent.method === 'CANCEL' ||
            icsEvent.status === 'CANCELLED' ||
            CANCEL_SUBJECT_RE.test(subject || '');

        const combinedNorm = normalizeText(`${subject} ${icsEvent.summary || ''} ${icsEvent.description || ''}`);

        if (!isCancel) {
            // Block community meetups, interview prep workshops, webinars, non-compliant CV notices
            if (HARD_INTERVIEW_NEGATIVE_GUARDS.some((guard) => combinedNorm.includes(guard))) {
                return null;
            }

            // Require either interview-like classification OR interview keywords in SUMMARY/subject
            const isInterviewStatus = ['interviewing', 'screening', 'assessment'].includes(
                String(classifiedStatus || '').toLowerCase()
            );
            const summaryOrSubjNorm = normalizeText(`${subject} ${icsEvent.summary || ''}`);
            const hasInterviewSignal = STATUS_KEYWORDS.Interviewing.some((kw) => summaryOrSubjNorm.includes(kw)) ||
                /\b(?:screening|intro\s+call|hr\s+call|technical\s+call|video\s*-?\s*call|שיחה|שיחת|פגישה)\b/i.test(summaryOrSubjNorm);
            if (!isInterviewStatus && !hasInterviewSignal) {
                return null;
            }
        }

        if (!isWithinDateSanityWindow(icsEvent.dtStart, nowMs)) {
            return null;
        }

        const meetingUrl = extractSafeMeetingUrl(
            icsEvent.conferenceUrl,
            icsEvent.location,
            icsEvent.description,
            bodyText
        );
        const interviewers = extractInterviewersFromIcs(icsEvent, { userEmail, candidateName });
        const title = cleanInterviewTitle(icsEvent.summary || subject, { company, candidateName });
        const details = buildInterviewDetails({
            meetingUrl,
            location: icsEvent.location,
            dtStart: icsEvent.dtStart,
            dtEnd: icsEvent.dtEnd,
            description: icsEvent.description,
        });

        return {
            action: isCancel ? 'cancel' : 'upsert',
            title,
            company,
            date: icsEvent.dtStart,
            endDate: icsEvent.dtEnd || null,
            allDay: Boolean(icsEvent.allDay),
            details,
            interviewers,
            meetingUrl,
            location: sanitizeControlChars(icsEvent.location || '').trim().slice(0, 240),
            externalUid: icsEvent.externalUid || null,
            icsSequence: Number(icsEvent.sequence || 0),
            icsMethod: icsEvent.method || 'REQUEST',
            extractionSource: 'ics',
        };
    }

    // ── Tier 2: Strict non-ICS structured ATS confirmation/reminder ──────────
    const isInterviewStatus = ['interviewing', 'screening'].includes(
        String(classifiedStatus || '').toLowerCase()
    );
    if (!isInterviewStatus) return null;

    const combinedText = `${normSubj} ${normBody}`;
    if (HARD_INTERVIEW_NEGATIVE_GUARDS.some((guard) => combinedText.includes(guard))) {
        return null;
    }
    if (SCHEDULING_REQUEST_PHRASES.some((phrase) => combinedText.includes(phrase))) {
        return null;
    }

    const structuredDt = extractStructuredTextDateTime(bodyText, timezone);
    if (!structuredDt || !isWithinDateSanityWindow(structuredDt.startIso, nowMs)) {
        return null;
    }

    const meetingUrl = extractSafeMeetingUrl(bodyText);
    const interviewers = [];
    const intMatch = bodyText.match(/interviewers?\s*:\s*([^\n]+)/i);
    if (intMatch && intMatch[1]) {
        for (const rawName of intMatch[1].split(/,|&|\band\b/i)) {
            const clean = cleanInterviewerName(rawName);
            if (clean && !interviewers.some((n) => n.toLowerCase() === clean.toLowerCase())) {
                interviewers.push(clean);
            }
        }
    }

    const title = cleanInterviewTitle(subject, { company, candidateName });
    const details = buildInterviewDetails({
        meetingUrl,
        dtStart: structuredDt.startIso,
        dtEnd: structuredDt.endIso,
        description: bodyText.slice(0, 800),
    });

    return {
        action: 'upsert',
        title,
        company,
        date: structuredDt.startIso,
        endDate: structuredDt.endIso || null,
        allDay: false,
        details,
        interviewers: interviewers.slice(0, MAX_INTERVIEWERS),
        meetingUrl,
        location: '',
        externalUid: null,
        icsSequence: 0,
        icsMethod: null,
        extractionSource: 'structured_text',
    };
}

module.exports = {
    extractInterviewCandidate,
    extractSafeMeetingUrl,
    extractInterviewersFromIcs,
    extractInterviewersFromComeetText,
    extractStructuredTextDateTime,
    normalizeEmailForComparison,
    cleanInterviewTitle,
    isWithinDateSanityWindow,
    MAX_TITLE_LEN,
    MAX_COMPANY_LEN,
    MAX_DETAILS_LEN,
    MAX_INTERVIEWERS,
    MAX_PAST_DAYS,
    MAX_FUTURE_DAYS,
};
