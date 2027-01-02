'use strict';

/**
 * Pure-JS, zero-dependency, ReDoS-safe RFC 5545 (.ics) parser with strict
 * anti-abuse caps (byte limit, line limit, single VEVENT, no RRULE expansion).
 */

const MAX_ICS_BYTES = 128 * 1024;
const MAX_ICS_LINES = 2000;
const MAX_ICS_PROP_LEN = 8192;
const MAX_ICS_ATTENDEES = 50;

const VALID_EXTERNAL_UID_RE = /^[\x21-\x7E]{8,255}$/;
const UNSAFE_CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g;

// Common Outlook / Exchange Windows timezone IDs -> IANA timezones
const WINDOWS_TZ_MAP = {
    'israel standard time': 'Asia/Jerusalem',
    'utc': 'UTC',
    'gmt standard time': 'Europe/London',
    'greenwich standard time': 'Atlantic/Reykjavik',
    'w. europe standard time': 'Europe/Berlin',
    'central europe standard time': 'Europe/Budapest',
    'central european standard time': 'Europe/Warsaw',
    'romance standard time': 'Europe/Paris',
    'gtb standard time': 'Europe/Athens',
    'e. europe standard time': 'Europe/Chisinau',
    'eastern standard time': 'America/New_York',
    'central standard time': 'America/Chicago',
    'mountain standard time': 'America/Denver',
    'pacific standard time': 'America/Los_Angeles',
    'india standard time': 'Asia/Kolkata',
    'singapore standard time': 'Asia/Singapore',
    'tokyo standard time': 'Asia/Tokyo',
    'aus eastern standard time': 'Australia/Sydney',
    'us eastern standard time': 'America/Indianapolis',
    'atlantic standard time': 'America/Halifax',
};

function sanitizeControlChars(str) {
    if (!str) return '';
    return String(str).replace(UNSAFE_CONTROL_RE, '');
}

function stripBasicHtml(str) {
    if (!str || !str.includes('<')) return str;
    return str
        .replace(/<!--[\s\S]*?-->/g, ' ')
        .replace(/<(style|script|head)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
        .replace(/<\/?(?:p|div|br|tr|li|h[1-6])[^>]*>/gi, '\n')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;|&apos;/gi, "'");
}

function unescapeIcsText(raw) {
    if (!raw) return '';
    // Linear character scan to avoid double-unescaping sequences like \\n
    let out = '';
    for (let i = 0; i < raw.length; i++) {
        const ch = raw[i];
        if (ch === '\\' && i + 1 < raw.length) {
            const next = raw[i + 1];
            if (next === 'n' || next === 'N') {
                out += '\n';
                i++;
                continue;
            }
            if (next === ',' || next === ';' || next === '\\') {
                out += next;
                i++;
                continue;
            }
        }
        out += ch;
    }
    return sanitizeControlChars(stripBasicHtml(out))
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

function resolveTimeZone(rawTz) {
    if (!rawTz) return null;
    const cleaned = sanitizeControlChars(String(rawTz)).replace(/^["']|["']$/g, '').trim();
    if (!cleaned) return null;

    // Handle quoted or slash-prefixed tzid like "/freeassociation.sourceforge.net/Asia/Jerusalem"
    const mapped = WINDOWS_TZ_MAP[cleaned.toLowerCase()];
    const candidate = mapped || cleaned.replace(/^\/[^/]+\//, '');

    try {
        new Intl.DateTimeFormat('en-US', { timeZone: candidate });
        return candidate;
    } catch {
        return null;
    }
}

function getTzParts(date, timeZone) {
    const formatter = new Intl.DateTimeFormat('en-US', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
    });
    const parts = {};
    for (const p of formatter.formatToParts(date)) {
        if (p.type !== 'literal') parts[p.type] = Number(p.value);
    }
    return parts;
}

/**
 * Convert wall-clock date/time components in an IANA timezone to a UTC ISO string.
 * Two-pass offset convergence resolves DST transitions cleanly without external deps.
 */
function zonedComponentsToUtcIso({ year, month, day, hour = 0, minute = 0, second = 0 }, timeZone) {
    const targetUtcMs = Date.UTC(year, month - 1, day, hour, minute, second);
    if (!Number.isFinite(targetUtcMs)) return null;

    const tz = resolveTimeZone(timeZone);
    if (!tz || tz === 'UTC') {
        return new Date(targetUtcMs).toISOString();
    }

    let guessMs = targetUtcMs;
    for (let pass = 0; pass < 2; pass++) {
        const p = getTzParts(new Date(guessMs), tz);
        const asUtcMs = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
        const diffMs = targetUtcMs - asUtcMs;
        guessMs += diffMs;
        if (diffMs === 0) break;
    }

    const finalDate = new Date(guessMs);
    return Number.isNaN(finalDate.getTime()) ? null : finalDate.toISOString();
}

function parseIcsDate(rawValue, params = {}, fallbackTimezone = 'UTC') {
    const val = sanitizeControlChars(rawValue || '').trim();
    if (!val) return null;

    // Date-only (all-day): YYYYMMDD
    const dateOnlyMatch = val.match(/^(\d{4})(\d{2})(\d{2})$/);
    if (dateOnlyMatch || String(params.VALUE || '').toUpperCase() === 'DATE') {
        const m = dateOnlyMatch || val.match(/^(\d{4})(\d{2})(\d{2})/);
        if (!m) return null;
        const year = Number(m[1]);
        const month = Number(m[2]);
        const day = Number(m[3]);
        if (month < 1 || month > 12 || day < 1 || day > 31) return null;
        const iso = zonedComponentsToUtcIso({ year, month, day, hour: 0, minute: 0, second: 0 }, fallbackTimezone);
        return iso ? { iso, allDay: true } : null;
    }

    // Date-time: YYYYMMDDTHHMMSS(Z)?
    const dtMatch = val.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/i);
    if (!dtMatch) return null;

    const year = Number(dtMatch[1]);
    const month = Number(dtMatch[2]);
    const day = Number(dtMatch[3]);
    const hour = Number(dtMatch[4]);
    const minute = Number(dtMatch[5]);
    const second = Number(dtMatch[6]);
    const isUtc = Boolean(dtMatch[7]);

    if (
        month < 1 || month > 12 ||
        day < 1 || day > 31 ||
        hour > 23 || minute > 59 || second > 60
    ) {
        return null;
    }

    if (isUtc) {
        const ms = Date.UTC(year, month - 1, day, hour, minute, second);
        return Number.isFinite(ms) ? { iso: new Date(ms).toISOString(), allDay: false } : null;
    }

    const tz = resolveTimeZone(params.TZID) || resolveTimeZone(fallbackTimezone) || 'UTC';
    const iso = zonedComponentsToUtcIso({ year, month, day, hour, minute, second }, tz);
    return iso ? { iso, allDay: false } : null;
}

/**
 * Parse an RFC 5545 content line into { name, params, value } in linear time.
 * Respects quoted parameter values containing ':' or ';'.
 */
function parseContentLine(line) {
    let inQuotes = false;
    let colonIdx = -1;
    for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') inQuotes = !inQuotes;
        else if (ch === ':' && !inQuotes) {
            colonIdx = i;
            break;
        }
    }
    if (colonIdx <= 0) return null;

    const head = line.slice(0, colonIdx);
    const value = line.slice(colonIdx + 1);

    // Split head on unquoted ';'
    const parts = [];
    let start = 0;
    inQuotes = false;
    for (let i = 0; i < head.length; i++) {
        const ch = head[i];
        if (ch === '"') inQuotes = !inQuotes;
        else if (ch === ';' && !inQuotes) {
            parts.push(head.slice(start, i));
            start = i + 1;
        }
    }
    parts.push(head.slice(start));

    const name = parts[0].trim().toUpperCase();
    if (!name) return null;

    const params = {};
    for (let i = 1; i < parts.length; i++) {
        const eqIdx = parts[i].indexOf('=');
        if (eqIdx <= 0) continue;
        const pKey = parts[i].slice(0, eqIdx).trim().toUpperCase();
        let pVal = parts[i].slice(eqIdx + 1).trim();
        if (pVal.length >= 2 && pVal.startsWith('"') && pVal.endsWith('"')) {
            pVal = pVal.slice(1, -1);
        }
        params[pKey] = sanitizeControlChars(pVal);
    }

    return { name, params, value };
}

function parseAddressValue(value) {
    const cleaned = sanitizeControlChars(value || '').trim();
    const withoutPrefix = cleaned.replace(/^mailto:/i, '').trim();
    return withoutPrefix.toLowerCase();
}

/**
 * Extract raw .ics text from a mailparser output object (with raw MIME fallback).
 * Enforces MAX_ICS_BYTES before allocating strings.
 */
function extractIcsFromParsedEmail(parsed, rawSource = null) {
    const attachments = Array.isArray(parsed?.attachments) ? parsed.attachments : [];
    for (const att of attachments) {
        const ct = String(att?.contentType || '').toLowerCase();
        const fn = String(att?.filename || '').toLowerCase();
        const isCalendar = ct.includes('text/calendar') || ct.includes('application/ics') || fn.endsWith('.ics');
        if (!isCalendar) continue;

        const content = att?.content;
        if (!content) continue;
        const byteLen = Buffer.isBuffer(content) ? content.length : Buffer.byteLength(String(content), 'utf8');
        if (byteLen === 0 || byteLen > MAX_ICS_BYTES) continue;

        const text = Buffer.isBuffer(content) ? content.toString('utf8') : String(content);
        if (text.includes('BEGIN:VCALENDAR') && text.includes('BEGIN:VEVENT')) {
            return text;
        }
    }

    // Fallback: inline text/calendar part not surfaced in attachments
    if (rawSource) {
        const rawStr = Buffer.isBuffer(rawSource)
            ? rawSource.toString('utf8', 0, Math.min(rawSource.length, 512 * 1024))
            : String(rawSource).slice(0, 512 * 1024);
        const startIdx = rawStr.indexOf('BEGIN:VCALENDAR');
        if (startIdx !== -1) {
            const endIdx = rawStr.indexOf('END:VCALENDAR', startIdx);
            if (endIdx !== -1) {
                const endPos = endIdx + 'END:VCALENDAR'.length;
                if (endPos - startIdx <= MAX_ICS_BYTES) {
                    const candidate = rawStr.slice(startIdx, endPos);
                    if (candidate.includes('BEGIN:VEVENT')) {
                        return candidate;
                    }
                }
            }
        }
    }

    return null;
}

/**
 * Parse the first VEVENT of an RFC 5545 .ics document.
 * Returns null if malformed, oversized, or missing required fields.
 */
function parseIcs(icsText, { fallbackTimezone = 'UTC' } = {}) {
    if (!icsText || typeof icsText !== 'string') return null;
    if (Buffer.byteLength(icsText, 'utf8') > MAX_ICS_BYTES) {
        return { rejectedReason: 'oversized_ics' };
    }

    const rawLines = icsText.split(/\r?\n/);
    if (rawLines.length > MAX_ICS_LINES) {
        return { rejectedReason: 'too_many_lines' };
    }

    // Linear RFC 5545 line unfolding with per-property length cap
    const unfolded = [];
    for (let i = 0; i < rawLines.length; i++) {
        const line = rawLines[i];
        if ((line.startsWith(' ') || line.startsWith('\t')) && unfolded.length > 0) {
            const prev = unfolded[unfolded.length - 1];
            const chunk = line.slice(1);
            if (prev.length < MAX_ICS_PROP_LEN) {
                unfolded[unfolded.length - 1] = (prev + chunk).slice(0, MAX_ICS_PROP_LEN);
            }
        } else {
            unfolded.push(line.slice(0, MAX_ICS_PROP_LEN));
        }
    }

    let method = 'REQUEST';
    let prodId = '';
    let inVevent = false;
    let veventFound = false;
    let veventDepth = 0; // Track nested VALARM blocks inside VEVENT

    const event = {
        uid: null,
        externalUid: null,
        summary: '',
        description: '',
        location: '',
        conferenceUrl: '',
        dtStart: null,
        dtEnd: null,
        allDay: false,
        status: 'CONFIRMED',
        sequence: 0,
        organizer: null,
        attendees: [],
        rrule: '',
    };

    for (let i = 0; i < unfolded.length; i++) {
        const line = unfolded[i];
        if (!line) continue;

        const upper = line.trim().toUpperCase();
        if (upper === 'BEGIN:VEVENT') {
            if (!veventFound) {
                inVevent = true;
                veventFound = true;
                veventDepth = 0;
            }
            continue;
        }
        if (upper === 'END:VEVENT') {
            if (inVevent) {
                inVevent = false;
                break; // First VEVENT only (never process multi-event calendar dumps)
            }
            continue;
        }

        if (inVevent) {
            if (upper.startsWith('BEGIN:')) {
                veventDepth++;
                continue;
            }
            if (upper.startsWith('END:')) {
                if (veventDepth > 0) veventDepth--;
                continue;
            }
            if (veventDepth > 0) continue; // Skip VALARM etc.
        }

        const parsed = parseContentLine(line);
        if (!parsed) continue;
        const { name, params, value } = parsed;

        if (!inVevent) {
            if (name === 'METHOD') method = sanitizeControlChars(value).trim().toUpperCase();
            else if (name === 'PRODID') prodId = sanitizeControlChars(value).trim();
            continue;
        }

        switch (name) {
            case 'UID': {
                const uid = sanitizeControlChars(value).trim();
                event.uid = uid || null;
                event.externalUid = VALID_EXTERNAL_UID_RE.test(uid) ? uid : null;
                break;
            }
            case 'SUMMARY':
                event.summary = unescapeIcsText(value);
                break;
            case 'DESCRIPTION':
                event.description = unescapeIcsText(value);
                break;
            case 'LOCATION':
                event.location = unescapeIcsText(value);
                break;
            case 'X-GOOGLE-CONFERENCE':
                event.conferenceUrl = sanitizeControlChars(value).trim();
                break;
            case 'STATUS':
                event.status = sanitizeControlChars(value).trim().toUpperCase();
                break;
            case 'SEQUENCE': {
                const seq = Number.parseInt(value, 10);
                if (Number.isFinite(seq) && seq >= 0) event.sequence = seq;
                break;
            }
            case 'RRULE':
                event.rrule = sanitizeControlChars(value).trim().toUpperCase();
                break;
            case 'DTSTART': {
                const dt = parseIcsDate(value, params, fallbackTimezone);
                if (dt) {
                    event.dtStart = dt.iso;
                    event.allDay = dt.allDay;
                }
                break;
            }
            case 'DTEND': {
                const dt = parseIcsDate(value, params, fallbackTimezone);
                if (dt) event.dtEnd = dt.iso;
                break;
            }
            case 'ORGANIZER': {
                const email = parseAddressValue(value);
                const cn = params.CN ? unescapeIcsText(params.CN) : '';
                event.organizer = { email, cn };
                break;
            }
            case 'ATTENDEE': {
                if (event.attendees.length >= MAX_ICS_ATTENDEES) break;
                const email = parseAddressValue(value);
                const cn = params.CN ? unescapeIcsText(params.CN) : '';
                event.attendees.push({
                    email,
                    cn,
                    cuType: String(params.CUTYPE || 'INDIVIDUAL').toUpperCase(),
                    role: String(params.ROLE || 'REQ-PARTICIPANT').toUpperCase(),
                    partStat: String(params.PARTSTAT || '').toUpperCase(),
                });
                break;
            }
            default:
                break;
        }
    }

    if (!veventFound) return null;

    // Reject daily/weekly recurring calendar series (standups, newsletters, recurring bombs)
    if (event.rrule && /FREQ=(?:DAILY|WEEKLY)\b/.test(event.rrule)) {
        return { rejectedReason: 'recurring_series' };
    }

    if (!event.dtStart) return null;

    return {
        method,
        prodId,
        ...event,
    };
}

module.exports = {
    extractIcsFromParsedEmail,
    parseIcs,
    parseIcsDate,
    zonedComponentsToUtcIso,
    resolveTimeZone,
    sanitizeControlChars,
    unescapeIcsText,
    MAX_ICS_BYTES,
    MAX_ICS_LINES,
    MAX_ICS_PROP_LEN,
    MAX_ICS_ATTENDEES,
    VALID_EXTERNAL_UID_RE,
};
