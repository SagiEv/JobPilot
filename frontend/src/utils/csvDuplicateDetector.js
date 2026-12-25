import { DEFAULT_TIMEZONE, toDateStringInTimezone } from './helpers';

const COMPARE_FIELDS = [
    { key: 'DATE', dbKey: 'date', label: 'Date', isDate: true },
    { key: 'STATUS', dbKey: 'status', label: 'Status' },
    { key: 'STAGE', dbKey: 'stage', label: 'Stage' },
    { key: 'LOCATION', dbKey: 'location', label: 'Location' },
    { key: 'REFERAL', dbKey: 'referal', label: 'Referral' },
    { key: 'LINK', dbKey: 'link', label: 'Link', isUrl: true },
    { key: 'INFO', dbKey: 'info', label: 'Notes / JD' },
    { key: 'CV_FILE', dbKey: 'cv_file', label: 'CV File' },
];

const normalizeToken = (val = '') =>
    String(val || '')
        .trim()
        .replace(/\s+/g, ' ')
        .toLowerCase();

const normalizeUrlKey = (val = '') => {
    const raw = String(val || '').trim();
    if (!raw) return '';
    try {
        const parsed = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
        const path = parsed.pathname.length > 1 ? parsed.pathname.replace(/\/+$/, '') : parsed.pathname;
        return `${parsed.hostname.toLowerCase().replace(/^www\./, '')}${path.toLowerCase()}`;
    } catch {
        return raw.toLowerCase().replace(/\/+$/, '');
    }
};

/**
 * Extracts calendar day (YYYY-MM-DD) in the user's timezone, intentionally ignoring hours/minutes/seconds
 * so stored ISO timestamps match date-only CSV cells cleanly.
 */
export function normalizeToCalendarDay(dateVal, timezone = DEFAULT_TIMEZONE) {
    if (!dateVal) return '';
    const raw = String(dateVal).trim();
    if (!raw) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
    const tzDay = toDateStringInTimezone(raw, timezone);
    if (tzDay) return tzDay;
    const isoPrefix = raw.match(/^(\d{4}-\d{2}-\d{2})/);
    return isoPrefix ? isoPrefix[1] : raw;
}

const buildCompanyRoleKey = (row) => {
    const company = normalizeToken(row?.COMPANY || row?.company);
    const role = normalizeToken(row?.ROLE_ID || row?.role_id);
    if (!company || !role) return '';
    return `${company}::${role}`;
};

const normalizeFieldForCompare = (val, fieldDef, timezone) => {
    if (fieldDef.isDate) return normalizeToCalendarDay(val, timezone);
    if (fieldDef.isUrl) return normalizeUrlKey(val);
    return normalizeToken(val);
};

const formatValueForDisplay = (val, fieldDef, timezone) => {
    if (fieldDef.isDate) return normalizeToCalendarDay(val, timezone) || '—';
    const str = String(val || '').trim();
    if (!str) return '—';
    return str.length > 72 ? `${str.slice(0, 69)}…` : str;
};

/**
 * Computes field-level merge diffs between an incoming CSV row and an existing application.
 * Only non-empty incoming cells count as overwrites (merge-overwrite semantics).
 */
export function computeRowMergeDiffs(incomingRow, existingApp, timezone = DEFAULT_TIMEZONE) {
    const diffs = [];
    for (const field of COMPARE_FIELDS) {
        const rawIncoming = incomingRow?.[field.key];
        const incomingTrimmed = String(rawIncoming ?? '').trim();
        // Merge-overwrite: blank cells in CSV preserve existing saved values
        if (!incomingTrimmed) continue;

        const rawExisting = field.isDate
            ? (existingApp?.APPLIED_DATE || existingApp?.DATE || '')
            : (existingApp?.[field.key] ?? '');

        const normIn = normalizeFieldForCompare(incomingTrimmed, field, timezone);
        const normEx = normalizeFieldForCompare(rawExisting, field, timezone);

        if (normIn && normIn !== normEx) {
            diffs.push({
                field: field.key,
                dbKey: field.dbKey,
                label: field.label,
                currentValue: formatValueForDisplay(rawExisting, field, timezone),
                incomingValue: formatValueForDisplay(incomingTrimmed, field, timezone),
                rawIncomingValue: incomingTrimmed,
            });
        }
    }
    return diffs;
}

/**
 * Builds a minimal merge-overwrite patch payload for POST /api/applications/bulk `updates`.
 * Preserves existing stored timestamps when the calendar day (YYYY-MM-DD) is unchanged.
 */
export function buildMergeOverwritePatch(incomingRow, existingApp, timezone = DEFAULT_TIMEZONE) {
    const diffs = computeRowMergeDiffs(incomingRow, existingApp, timezone);
    if (diffs.length === 0) return null;

    const patch = { id: existingApp.id };
    for (const diff of diffs) {
        patch[diff.dbKey] = diff.rawIncomingValue;
    }
    return patch;
}

/**
 * Compares incoming normalized CSV rows against existing workspace applications.
 * Returns categorized lists (`identical`, `conflicting`, `uniqueNew`) and summary stats.
 */
export function detectCsvDuplicates(incomingRows = [], existingApplications = [], timezone = DEFAULT_TIMEZONE) {
    const byCompanyRole = new Map();
    const byLink = new Map();

    for (const app of existingApplications || []) {
        const crKey = buildCompanyRoleKey(app);
        if (crKey) {
            if (!byCompanyRole.has(crKey)) byCompanyRole.set(crKey, []);
            byCompanyRole.get(crKey).push(app);
        }
        const linkKey = normalizeUrlKey(app?.LINK || app?.link);
        if (linkKey && !byLink.has(linkKey)) {
            byLink.set(linkKey, app);
        }
    }

    const identical = [];
    const conflicting = [];
    const uniqueNew = [];
    const seenInFile = new Set();
    let intraFileDuplicatesCount = 0;

    (incomingRows || []).forEach((row, index) => {
        const crKey = buildCompanyRoleKey(row);
        const incomingDay = normalizeToCalendarDay(row?.DATE, timezone);
        const fileSig = crKey ? `${crKey}::${incomingDay}` : '';
        if (fileSig) {
            if (seenInFile.has(fileSig)) {
                intraFileDuplicatesCount += 1;
            } else {
                seenInFile.add(fileSig);
            }
        }

        let matchedApp = null;
        if (crKey && byCompanyRole.has(crKey)) {
            const candidates = byCompanyRole.get(crKey);
            // Prefer exact calendar-day match when user applied to same company+role multiple times
            matchedApp =
                candidates.find((c) => normalizeToCalendarDay(c.APPLIED_DATE || c.DATE, timezone) === incomingDay) ||
                candidates[0];
        } else {
            const linkKey = normalizeUrlKey(row?.LINK);
            if (linkKey && byLink.has(linkKey)) {
                matchedApp = byLink.get(linkKey);
            }
        }

        if (!matchedApp) {
            uniqueNew.push({ rowIndex: index, row });
            return;
        }

        const diffs = computeRowMergeDiffs(row, matchedApp, timezone);
        if (diffs.length === 0) {
            identical.push({ rowIndex: index, row, existing: matchedApp });
        } else {
            conflicting.push({ rowIndex: index, row, existing: matchedApp, diffs });
        }
    });

    const total = (incomingRows || []).length;
    const matchedCount = identical.length + conflicting.length;
    const overlapRatio = total > 0 ? matchedCount / total : 0;

    return {
        total,
        identical,
        conflicting,
        uniqueNew,
        matchedCount,
        overlapRatio,
        intraFileDuplicatesCount,
        hasConflicts: matchedCount > 0,
    };
}
