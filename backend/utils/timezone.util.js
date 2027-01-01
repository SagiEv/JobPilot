const dayjs = require('dayjs');
const customParseFormat = require('dayjs/plugin/customParseFormat');
const utc = require('dayjs/plugin/utc');
const timezone = require('dayjs/plugin/timezone');

dayjs.extend(customParseFormat);
dayjs.extend(utc);
dayjs.extend(timezone);

const DEFAULT_TIMEZONE = 'Asia/Jerusalem';
const ISRAEL_TIMEZONES = new Set(['asia/jerusalem', 'asia/tel_aviv', 'israel']);
const HAS_TIME_COMPONENT_REGEX = /(?:T|\s)\d{1,2}:\d{2}/;
const PURE_ISO_DAY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const DAY_FIRST_FORMATS = [
    'DD/MM/YYYY', 'D/M/YYYY', 'DD-MM-YYYY', 'D-M-YYYY', 'DD.MM.YYYY', 'D.M.YYYY',
    'DD/MM/YY', 'D/M/YY', 'DD-MM-YY', 'D-M-YY',
    'YYYY-MM-DD', 'YYYY/MM/DD',
    'MM/DD/YYYY', 'M/D/YYYY', 'MM-DD-YYYY', 'MM/DD/YY', 'MM.DD.YYYY',
    'D MMM YYYY', 'DD MMM YYYY', 'MMM D, YYYY', 'MMMM D, YYYY', 'D MMMM YYYY',
];

const MONTH_FIRST_FORMATS = [
    'MM/DD/YYYY', 'M/D/YYYY', 'MM-DD-YYYY', 'M-D-YYYY', 'MM.DD.YYYY', 'M.D.YYYY',
    'MM/DD/YY', 'M/D/YY', 'MM-DD-YY', 'M-D-YY',
    'YYYY-MM-DD', 'YYYY/MM/DD',
    'DD/MM/YYYY', 'D/M/YYYY', 'DD-MM-YYYY', 'DD/MM/YY', 'DD.MM.YYYY',
    'MMM D, YYYY', 'MMMM D, YYYY', 'D MMM YYYY', 'DD MMM YYYY', 'D MMMM YYYY',
];

const sanitizeTimezone = (tz, fallback = DEFAULT_TIMEZONE) => {
    if (!tz || typeof tz !== 'string') return fallback;
    const trimmed = tz.trim();
    if (!trimmed) return fallback;
    try {
        dayjs().tz(trimmed);
        return trimmed;
    } catch {
        return fallback;
    }
};

const isUsTimezone = (tz) => String(tz || '').startsWith('America/');

const isIsraelTimezone = (tz) => {
    const normalized = String(tz || '').trim().toLowerCase();
    return ISRAEL_TIMEZONES.has(normalized);
};

const getDateFormatsForTimezone = (tz = DEFAULT_TIMEZONE) => {
    return isUsTimezone(tz) ? MONTH_FIRST_FORMATS : DAY_FIRST_FORMATS;
};

const getTodayInTimezone = (tz = DEFAULT_TIMEZONE, now = new Date()) => {
    const safeTz = sanitizeTimezone(tz);
    return dayjs(now).tz(safeTz).format('YYYY-MM-DD');
};

const formatDayInTimezone = (dateVal, tz = DEFAULT_TIMEZONE) => {
    if (!dateVal) return '';
    const str = String(dateVal).trim();
    if (!str) return '';
    if (PURE_ISO_DAY_REGEX.test(str)) {
        return str;
    }
    // Preserve legacy midnight-UTC date-only timestamps without shifting backwards for negative UTC offsets
    if (/^\d{4}-\d{2}-\d{2}T00:00:00(?:\.000)?(?:Z|\+00:00)$/i.test(str)) {
        return str.slice(0, 10);
    }
    const normalized = /^\d{4}-\d{2}-\d{2}\s+\d{1,2}:\d{2}/.test(str)
        ? str.replace(/\s+/, 'T')
        : str;
    const parsed = dayjs(normalized);
    if (!parsed.isValid()) return '';
    const safeTz = sanitizeTimezone(tz);
    return parsed.tz(safeTz).format('YYYY-MM-DD');
};

/**
 * Strictly parse a date string or Excel serial number into YYYY-MM-DD using timezone-aware format priority.
 * Returns null if the value is not a plausible calendar date (e.g. prices, plain numbers, food names).
 */
const parseDateToDay = (rawVal, tz = DEFAULT_TIMEZONE) => {
    if (rawVal === null || rawVal === undefined) return null;

    if (rawVal instanceof Date) {
        if (Number.isNaN(rawVal.getTime())) return null;
        const year = rawVal.getUTCFullYear();
        if (year < 1990 || year > 2100) return null;
        return dayjs.utc(rawVal).format('YYYY-MM-DD');
    }

    const str = String(rawVal).trim();
    if (!str) return null;

    // Reject obvious non-dates early (currencies, percentages, plain small numbers)
    if (/^[$€£₪%]/.test(str) || /[$€£₪%]$/.test(str)) return null;

    // Excel serial date (only plausible modern range ~1990..2100 => 32874..73415, pure integer/float)
    if (/^\d{5}(?:\.\d+)?$/.test(str)) {
        const serial = Number(str);
        if (serial >= 32874 && serial <= 73415) {
            const excelEpochMs = Date.UTC(1899, 11, 30);
            const dt = new Date(excelEpochMs + Math.floor(serial) * 86400000);
            if (!Number.isNaN(dt.getTime())) {
                return dayjs.utc(dt).format('YYYY-MM-DD');
            }
        }
        return null;
    }

    // Reject pure numbers that aren't 5-digit Excel serials
    if (/^-?\d+(?:\.\d+)?$/.test(str)) return null;

    // Fast path: strict YYYY-MM-DD
    if (PURE_ISO_DAY_REGEX.test(str)) {
        const d = dayjs(str, 'YYYY-MM-DD', true);
        if (d.isValid() && d.year() >= 1990 && d.year() <= 2100) {
            return d.format('YYYY-MM-DD');
        }
        return null;
    }

    // Full ISO timestamp with time
    if (/^\d{4}-\d{2}-\d{2}[T\s]\d{1,2}:\d{2}/.test(str)) {
        const day = formatDayInTimezone(str, tz);
        if (day && PURE_ISO_DAY_REGEX.test(day)) {
            const yr = Number(day.slice(0, 4));
            if (yr >= 1990 && yr <= 2100) return day;
        }
    }

    // Strip optional trailing time portion like "20/12/2026 14:30" or "20/12/2026 2:30 PM"
    const datePart = str.replace(/\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?$/i, '').trim();

    const formats = getDateFormatsForTimezone(tz);
    for (const fmt of formats) {
        const parsed = dayjs(datePart, fmt, true);
        if (parsed.isValid() && parsed.year() >= 1990 && parsed.year() <= 2100) {
            return parsed.format('YYYY-MM-DD');
        }
    }

    return null;
};

/**
 * Resolve an incoming date/datetime value into a canonical UTC ISO timestamp,
 * evaluating "today" and start-of-day in the user's configured timezone.
 */
const resolveTimestampInTimezone = (dateVal, now = new Date(), tz = 'UTC') => {
    if (!dateVal) return now.toISOString();
    const str = String(dateVal).trim();
    if (!str) return now.toISOString();

    if (HAS_TIME_COMPONENT_REGEX.test(str)) {
        const normalized = /^\d{4}-\d{2}-\d{2}\s+\d{1,2}:\d{2}/.test(str)
            ? str.replace(/\s+/, 'T')
            : str;
        const parsed = new Date(normalized);
        if (!Number.isNaN(parsed.getTime())) {
            return parsed.toISOString();
        }
    }

    const safeTz = sanitizeTimezone(tz, 'UTC');
    const dayStr = parseDateToDay(str, safeTz) || (PURE_ISO_DAY_REGEX.test(str.slice(0, 10)) ? str.slice(0, 10) : '');
    if (!PURE_ISO_DAY_REGEX.test(dayStr)) {
        return now.toISOString();
    }

    const todayInTz = getTodayInTimezone(safeTz, now);
    if (dayStr === todayInTz) {
        return now.toISOString();
    }

    if (safeTz === 'UTC') {
        return `${dayStr}T00:00:00.000Z`;
    }

    return dayjs.tz(`${dayStr} 00:00:00`, 'YYYY-MM-DD HH:mm:ss', safeTz).toISOString();
};

module.exports = {
    DEFAULT_TIMEZONE,
    HAS_TIME_COMPONENT_REGEX,
    PURE_ISO_DAY_REGEX,
    sanitizeTimezone,
    isUsTimezone,
    isIsraelTimezone,
    getDateFormatsForTimezone,
    getTodayInTimezone,
    formatDayInTimezone,
    parseDateToDay,
    resolveTimestampInTimezone,
};
