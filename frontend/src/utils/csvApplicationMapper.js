import dayjs from 'dayjs';
import customParseFormat from 'dayjs/plugin/customParseFormat';
import utc from 'dayjs/plugin/utc';
import { DEFAULT_TIMEZONE, isUsTimezone, toDateStringInTimezone } from './helpers';
import { normalizeMultilineText } from './textNormalizer';

dayjs.extend(customParseFormat);
dayjs.extend(utc);

export const MANDATORY_APP_FIELDS = [
    { key: 'COMPANY', label: 'Company', required: true, hint: 'Employer / company name' },
    { key: 'ROLE_ID', label: 'Role ID / Title', required: true, hint: 'Job title or requisition ID' },
    { key: 'DATE', label: 'Date', required: true, hint: 'Application date' },
    { key: 'STATUS', label: 'Status', required: true, hint: 'e.g. Applied, Interviewing, Rejected' },
];

export const OPTIONAL_APP_FIELDS = [
    { key: 'STAGE', label: 'Stage', required: false, hint: 'Interview stage (optional)' },
    { key: 'LOCATION', label: 'Location', required: false, hint: 'City / Remote (optional)' },
    { key: 'INFO', label: 'Description / Info', required: false, hint: 'Job description or notes' },
    { key: 'REFERAL', label: 'Referral', required: false, hint: 'Referrer name (optional)' },
    { key: 'LINK', label: 'Job Link', required: false, hint: 'Job posting URL (optional)' },
    { key: 'CV_FILE', label: 'CV File', required: false, hint: 'Resume filename used (optional)' },
];

export const ALL_APP_MAPPING_FIELDS = [...MANDATORY_APP_FIELDS, ...OPTIONAL_APP_FIELDS];

const KNOWN_STATUS_KEYWORDS = [
    'applied', 'screening', 'screen', 'assessment', 'test', 'home assignment',
    'interview', 'interviewing', 'offer', 'hired', 'accepted', 'rejected', 'reject',
    'declined', 'withdrawn', 'withdraw', 'ignored', 'ghosted', 'no response',
    'phone', 'technical', 'tech', 'hr', 'onsite', 'final', 'pending', 'in progress',
    'submitted', 'active', 'closed', 'open', 'waitlist', 'on hold',
    'הוגש', 'ראיון', 'נדחה', 'הצעה', 'ממתין', 'התקבל', 'בוטל', 'סינון',
];

const CURRENCY_OR_NUMERIC_REGEX = /^(?:[$€£₪¥]\s*\d[\d,.]*|\d[\d,.]*\s*[$€£₪¥%]|-?\d+(?:[.,]\d+)?)$/;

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

export const parseSpreadsheetDateToDay = (rawVal, timezone = DEFAULT_TIMEZONE) => {
    if (rawVal === null || rawVal === undefined) return null;
    const str = String(rawVal).trim();
    if (!str) return null;

    if (/^[$€£₪%]/.test(str) || /[$€£₪%]$/.test(str)) return null;

    if (/^\d{5}(?:\.\d+)?$/.test(str)) {
        const serial = Number(str);
        if (serial >= 32874 && serial <= 73415) {
            const dt = new Date(Date.UTC(1899, 11, 30) + Math.floor(serial) * 86400000);
            if (!Number.isNaN(dt.getTime())) {
                return dayjs.utc(dt).format('YYYY-MM-DD');
            }
        }
        return null;
    }

    if (/^-?\d+(?:\.\d+)?$/.test(str)) return null;

    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
        const d = dayjs(str, 'YYYY-MM-DD', true);
        return d.isValid() && d.year() >= 1990 && d.year() <= 2100 ? d.format('YYYY-MM-DD') : null;
    }

    if (/^\d{4}-\d{2}-\d{2}[T\s]\d{1,2}:\d{2}/.test(str)) {
        const day = toDateStringInTimezone(str, timezone);
        if (day && /^\d{4}-\d{2}-\d{2}$/.test(day)) {
            const yr = Number(day.slice(0, 4));
            if (yr >= 1990 && yr <= 2100) return day;
        }
    }

    const datePart = str.replace(/\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?$/i, '').trim();
    const formats = isUsTimezone(timezone) ? MONTH_FIRST_FORMATS : DAY_FIRST_FORMATS;

    for (const fmt of formats) {
        const parsed = dayjs(datePart, fmt, true);
        if (parsed.isValid() && parsed.year() >= 1990 && parsed.year() <= 2100) {
            return parsed.format('YYYY-MM-DD');
        }
    }

    return null;
};

const isStatusLike = (val) => {
    const lower = String(val || '').trim().toLowerCase();
    if (!lower || lower.length > 50) return false;
    return KNOWN_STATUS_KEYWORDS.some((kw) => lower === kw || lower.includes(kw));
};

export const getColumnSamples = (rows = [], header = '', limit = 3) => {
    if (!header || !Array.isArray(rows)) return [];
    const seen = new Set();
    const out = [];
    for (const row of rows) {
        const val = String(row?.[header] ?? '').trim();
        if (!val || seen.has(val)) continue;
        seen.add(val);
        out.push(val.length > 40 ? `${val.slice(0, 37)}…` : val);
        if (out.length >= limit) break;
    }
    return out;
};

/**
 * Validates that all mandatory fields are mapped to distinct columns and that
 * their values plausibly represent job application data (dates, statuses, text).
 */
export const validateColumnMapping = (rows = [], mapping = {}, timezone = DEFAULT_TIMEZONE) => {
    const sample = rows.slice(0, 100);
    const fieldStatus = {};
    const errors = [];

    // Duplicate column check
    const usedHeaders = new Map();
    for (const field of ALL_APP_MAPPING_FIELDS) {
        const col = mapping[field.key];
        if (!col) continue;
        if (usedHeaders.has(col)) {
            const msg = `Column "${col}" is mapped to more than one field.`;
            fieldStatus[field.key] = { ok: false, message: msg };
            errors.push(msg);
        } else {
            usedHeaders.set(col, field.key);
        }
    }

    for (const field of MANDATORY_APP_FIELDS) {
        const col = mapping[field.key];
        if (!col) {
            const msg = `${field.label} is required.`;
            fieldStatus[field.key] = { ok: false, message: msg };
            errors.push(msg);
            continue;
        }
        if (fieldStatus[field.key]?.ok === false) continue;

        const values = sample.map((r) => String(r?.[col] ?? '').trim());
        const nonEmpty = values.filter(Boolean);
        const nonEmptyRatio = sample.length > 0 ? nonEmpty.length / sample.length : 0;

        if (nonEmpty.length === 0 || nonEmptyRatio < 0.5) {
            const msg = `"${col}" has mostly empty values (${nonEmpty.length}/${sample.length} filled).`;
            fieldStatus[field.key] = { ok: false, message: msg };
            errors.push(msg);
            continue;
        }

        if (field.key === 'COMPANY' || field.key === 'ROLE_ID') {
            const currencyOrNumCount = nonEmpty.filter((v) => CURRENCY_OR_NUMERIC_REGEX.test(v)).length;
            if (currencyOrNumCount / nonEmpty.length > 0.5) {
                const msg = `"${col}" looks like numbers or prices rather than ${field.label.toLowerCase()} names.`;
                fieldStatus[field.key] = { ok: false, message: msg };
                errors.push(msg);
            } else {
                fieldStatus[field.key] = { ok: true, message: `${nonEmpty.length}/${sample.length} rows populated` };
            }
        } else if (field.key === 'DATE') {
            const validDates = nonEmpty.filter((v) => parseSpreadsheetDateToDay(v, timezone) !== null).length;
            const ratio = validDates / nonEmpty.length;
            if (ratio < 0.7) {
                const msg = `"${col}" does not contain valid dates (${validDates}/${nonEmpty.length} parseable).`;
                fieldStatus[field.key] = { ok: false, message: msg };
                errors.push(msg);
            } else {
                fieldStatus[field.key] = { ok: true, message: `${validDates}/${nonEmpty.length} valid dates` };
            }
        } else if (field.key === 'STATUS') {
            const validStatuses = nonEmpty.filter(isStatusLike).length;
            const ratio = validStatuses / nonEmpty.length;
            if (ratio < 0.5) {
                const msg = `"${col}" does not look like application statuses (e.g. Applied, Interviewing, Rejected).`;
                fieldStatus[field.key] = { ok: false, message: msg };
                errors.push(msg);
            } else {
                fieldStatus[field.key] = { ok: true, message: `${validStatuses}/${nonEmpty.length} recognized statuses` };
            }
        }
    }

    return {
        isValid: errors.length === 0,
        fieldStatus,
        errors,
    };
};

/**
 * Apply the confirmed column mapping to raw spreadsheet rows and normalize dates & multiline text.
 */
export const applyColumnMappingToRows = (rows = [], mapping = {}, timezone = DEFAULT_TIMEZONE) => {
    const readCell = (row, fieldKey) => {
        const header = mapping[fieldKey];
        if (!header) return '';
        const raw = row?.[header];
        return raw === null || raw === undefined ? '' : String(raw).trim();
    };

    return rows
        .map((row) => {
            const rawDate = readCell(row, 'DATE');
            const parsedDate = parseSpreadsheetDateToDay(rawDate, timezone) || rawDate;
            return {
                COMPANY: readCell(row, 'COMPANY'),
                ROLE_ID: readCell(row, 'ROLE_ID'),
                DATE: parsedDate,
                STATUS: readCell(row, 'STATUS'),
                STAGE: readCell(row, 'STAGE'),
                LOCATION: readCell(row, 'LOCATION'),
                INFO: normalizeMultilineText(readCell(row, 'INFO')),
                REFERAL: readCell(row, 'REFERAL'),
                LINK: readCell(row, 'LINK'),
                CV_FILE: readCell(row, 'CV_FILE'),
            };
        })
        .filter((item) => item.COMPANY || item.ROLE_ID);
};
