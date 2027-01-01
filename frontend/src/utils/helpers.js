import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezonePlugin from 'dayjs/plugin/timezone';
import customParseFormat from 'dayjs/plugin/customParseFormat';

dayjs.extend(utc);
dayjs.extend(timezonePlugin);
dayjs.extend(customParseFormat);

export const DEFAULT_TIMEZONE = 'Asia/Jerusalem';

export const TIMEZONE_OPTIONS = [
    { value: 'Asia/Jerusalem', label: 'Israel Time (Asia/Jerusalem)' },
    { value: 'UTC', label: 'UTC' },
    { value: 'America/New_York', label: 'Eastern Time (US)' },
    { value: 'America/Los_Angeles', label: 'Pacific Time (US)' },
    { value: 'Europe/London', label: 'London (GMT/BST)' },
    { value: 'Europe/Paris', label: 'Central Europe (CET/CEST)' },
];

const ISRAEL_TIMEZONES = new Set(['asia/jerusalem', 'asia/tel_aviv', 'israel']);

export const isIsraelTimezone = (tz) => {
    const normalized = String(tz || '').trim().toLowerCase();
    return ISRAEL_TIMEZONES.has(normalized);
};

export const detectBrowserTimezoneOption = () => {
    try {
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
        if (!tz) return null;
        if (tz === 'Asia/Tel_Aviv') return 'Asia/Jerusalem';
        const match = TIMEZONE_OPTIONS.find((opt) => opt.value === tz);
        return match ? match.value : null;
    } catch {
        return null;
    }
};

const PURE_ISO_DAY_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const UTC_MIDNIGHT_REGEX = /^\d{4}-\d{2}-\d{2}T00:00:00(?:\.000)?(?:Z|\+00:00)$/i;
const VALIDATED_TIMEZONES = new Map();
const MAX_TIMEZONE_CACHE_SIZE = 200;

export const sanitizeTimezone = (tz, fallback = DEFAULT_TIMEZONE) => {
    if (!tz || typeof tz !== 'string') return fallback;
    const trimmed = tz.trim();
    if (!trimmed) return fallback;
    const cached = VALIDATED_TIMEZONES.get(trimmed);
    if (cached !== undefined) {
        return cached ? trimmed : fallback;
    }
    try {
        new Intl.DateTimeFormat('en-US', { timeZone: trimmed });
        if (VALIDATED_TIMEZONES.size < MAX_TIMEZONE_CACHE_SIZE) {
            VALIDATED_TIMEZONES.set(trimmed, true);
        }
        return trimmed;
    } catch {
        if (VALIDATED_TIMEZONES.size < MAX_TIMEZONE_CACHE_SIZE) {
            VALIDATED_TIMEZONES.set(trimmed, false);
        }
        return fallback;
    }
};

export const isUsTimezone = (tz) => String(tz || '').startsWith('America/');

export const getDateFormatForTimezone = (timezone = DEFAULT_TIMEZONE) => {
    const safeTz = sanitizeTimezone(timezone);
    return isUsTimezone(safeTz) ? 'MM/DD/YYYY' : 'DD/MM/YYYY';
};

export const getTodayInTimezone = (timezone = DEFAULT_TIMEZONE, now = new Date()) => {
    const safeTz = sanitizeTimezone(timezone);
    return dayjs(now).tz(safeTz).format('YYYY-MM-DD');
};

export const getDayBoundsInTimezone = (timezone = DEFAULT_TIMEZONE, now = new Date()) => {
    const safeTz = sanitizeTimezone(timezone);
    const localNow = dayjs(now).tz(safeTz);
    return {
        startIso: localNow.startOf('day').toISOString(),
        endIso: localNow.endOf('day').toISOString(),
    };
};

export const toDateStringInTimezone = (dateVal, timezone = DEFAULT_TIMEZONE) => {
    if (!dateVal) return '';
    if (dateVal instanceof Date) {
        if (Number.isNaN(dateVal.getTime())) return '';
        return dayjs(dateVal).tz(sanitizeTimezone(timezone)).format('YYYY-MM-DD');
    }
    const str = String(dateVal).trim();
    if (!str) return '';
    if (PURE_ISO_DAY_REGEX.test(str)) return str;
    if (UTC_MIDNIGHT_REGEX.test(str)) return str.slice(0, 10);

    const normalized = /^\d{4}-\d{2}-\d{2}\s+\d{1,2}:\d{2}/.test(str)
        ? str.replace(/\s+/, 'T')
        : str;
    const parsed = dayjs(normalized);
    if (!parsed.isValid()) return '';
    return parsed.tz(sanitizeTimezone(timezone)).format('YYYY-MM-DD');
};

/**
 * Signed integer difference in calendar days (dateA - dateB) evaluated in the
 * user's configured timezone, avoiding off-by-one errors from Math.ceil on raw ms.
 */
export const calculateCalendarDaysDiff = (dateA, dateB, timezone = DEFAULT_TIMEZONE) => {
    const dayA = toDateStringInTimezone(dateA, timezone);
    const dayB = toDateStringInTimezone(dateB, timezone);
    if (!dayA || !dayB) return 0;
    return dayjs.utc(dayA).diff(dayjs.utc(dayB), 'day');
};

export const parseLocalizedDateInput = (inputStr, timezone = DEFAULT_TIMEZONE) => {
    if (!inputStr || typeof inputStr !== 'string') return null;
    const trimmed = inputStr.trim();
    if (!trimmed) return null;

    if (PURE_ISO_DAY_REGEX.test(trimmed)) {
        const d = dayjs(trimmed, 'YYYY-MM-DD', true);
        return d.isValid() ? d.format('YYYY-MM-DD') : null;
    }

    const safeTz = sanitizeTimezone(timezone);
    const formats = isUsTimezone(safeTz)
        ? ['MM/DD/YYYY', 'M/D/YYYY', 'MM-DD-YYYY', 'M-D-YYYY', 'MM.DD.YYYY', 'M.D.YYYY', 'YYYY-MM-DD', 'YYYY/MM/DD']
        : ['DD/MM/YYYY', 'D/M/YYYY', 'DD-MM-YYYY', 'D-M-YYYY', 'DD.MM.YYYY', 'D.M.YYYY', 'YYYY-MM-DD', 'YYYY/MM/DD'];

    for (const fmt of formats) {
        const parsed = dayjs(trimmed, fmt, true);
        if (parsed.isValid() && parsed.year() >= 1900 && parsed.year() <= 2100) {
            return parsed.format('YYYY-MM-DD');
        }
    }
    return null;
};

export const zonedDateTimeToIso = (dateStr, timeStr = '', timezone = DEFAULT_TIMEZONE) => {
    if (!dateStr) return null;
    const safeTz = sanitizeTimezone(timezone);
    const dayStr = PURE_ISO_DAY_REGEX.test(String(dateStr).trim())
        ? String(dateStr).trim()
        : parseLocalizedDateInput(String(dateStr), safeTz);
    if (!dayStr) return null;

    const cleanTime = typeof timeStr === 'string' && /^\d{1,2}:\d{2}$/.test(timeStr.trim())
        ? timeStr.trim().padStart(5, '0')
        : '00:00';

    const zoned = dayjs.tz(`${dayStr} ${cleanTime}`, 'YYYY-MM-DD HH:mm', safeTz);
    return zoned.isValid() ? zoned.toISOString() : null;
};

export const getInitials = (name) => {
    return name.split(/\s+/).map(w => w[0]).join('').toUpperCase().slice(0, 2) || '?';
};

export const isArchivedStatus = (status) => {
    const v = (status || '').toLowerCase();
    return v === 'rejected' || v === 'ignored' || v === 'withdrawn';
};

export const isActiveStatus = (status) => {
    const v = (status || '').toLowerCase();
    return !v.includes('reject') && !v.includes('offer') && !v.includes('hired') && !v.includes('ignored') && !v.includes('withdrawn');
};

export const getTextDirection = (text) => {
    if (!text) return 'ltr';
    const rtlChars = (String(text).match(/[\u0590-\u05FF\u0600-\u06FF]/g) || []).length;
    const ltrChars = (String(text).match(/[A-Za-z]/g) || []).length;
    return rtlChars > ltrChars ? 'rtl' : 'ltr';
};

export const statusBadgeClass = (status) => {
    const v = (status || '').toLowerCase();
    if (v.includes('offer')) return 'badge-offer';
    if (v.includes('reject')) return 'badge-rejected';
    if (v.includes('tech')) return 'badge-tech';
    if (v.includes('phone')) return 'badge-phone';
    if (v.includes('applied')) return 'badge-applied';
    return 'badge-pending';
};

export const formatDate = (dateStr, timezone = DEFAULT_TIMEZONE) => {
    if (!dateStr) return '';
    const safeTz = sanitizeTimezone(timezone);
    const format = getDateFormatForTimezone(safeTz);

    const str = dateStr instanceof Date ? dateStr.toISOString() : String(dateStr).trim();
    if (!str) return '';

    // Pure calendar dates (YYYY-MM-DD) or legacy UTC-midnight date-only stamps stay on that exact calendar day
    if (PURE_ISO_DAY_REGEX.test(str) || UTC_MIDNIGHT_REGEX.test(str)) {
        const d = dayjs.utc(str.slice(0, 10));
        return d.isValid() ? d.format(format) : str;
    }

    const normalized = /^\d{4}-\d{2}-\d{2}\s+\d{1,2}:\d{2}/.test(str)
        ? str.replace(/\s+/, 'T')
        : str;
    const parsed = dayjs(normalized);
    if (!parsed.isValid()) return str;

    return parsed.tz(safeTz).format(format);
};

export const formatTimeInTimezone = (dateStr, timezone = DEFAULT_TIMEZONE) => {
    if (!dateStr) return '';
    const safeTz = sanitizeTimezone(timezone);
    const str = dateStr instanceof Date ? dateStr.toISOString() : String(dateStr).trim();
    const normalized = /^\d{4}-\d{2}-\d{2}\s+\d{1,2}:\d{2}/.test(str)
        ? str.replace(/\s+/, 'T')
        : str;
    const parsed = dayjs(normalized);
    if (!parsed.isValid()) return '';
    const fmt = isUsTimezone(safeTz) ? 'h:mm A' : 'HH:mm';
    return parsed.tz(safeTz).format(fmt);
};

export const formatDateTimeInTimezone = (dateStr, timezone = DEFAULT_TIMEZONE) => {
    if (!dateStr) return '';
    const datePart = formatDate(dateStr, timezone);
    const timePart = formatTimeInTimezone(dateStr, timezone);
    if (!datePart) return '';
    return timePart ? `${datePart} ${timePart}` : datePart;
};

export const getApplicationSortTimestamp = (app) => {
    const rawVal = app?.LAST_STATUS_DATE || app?.DATE;
    if (!rawVal) return 0;
    const raw = String(rawVal).trim();
    if (!raw) return 0;
    const normalized = /^\d{4}-\d{2}-\d{2}\s+\d{1,2}:\d{2}/.test(raw)
        ? raw.replace(/\s+/, 'T')
        : raw;
    const ms = Date.parse(normalized);
    return Number.isNaN(ms) ? 0 : ms;
};

export const compareApplicationsByDate = (a, b) => {
    const tsA = getApplicationSortTimestamp(a);
    const tsB = getApplicationSortTimestamp(b);
    if (tsB !== tsA) return tsB - tsA;
    return (Number(b?.id) || 0) - (Number(a?.id) || 0);
};
