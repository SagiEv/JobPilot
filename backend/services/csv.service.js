const { parse } = require('csv-parse/sync');
const XLSX = require('xlsx');
const AppError = require('../utils/AppError');
const logger = require('../utils/logger');
const settingsService = require('./settings.service');
const { DEFAULT_TIMEZONE, parseDateToDay } = require('../utils/timezone.util');
const { parseVcfText } = require('../utils/vcardParser.util');

const MANDATORY_APPLICATION_FIELDS = ['COMPANY', 'ROLE_ID', 'DATE', 'STATUS'];
const OPTIONAL_APPLICATION_FIELDS = ['STAGE', 'LOCATION', 'INFO', 'REFERAL', 'LINK', 'CV_FILE'];

const FIELD_HEADER_ALIASES = {
    COMPANY: ['company', 'company name', 'employer', 'organization', 'org', 'firm', 'חברה', 'שם חברה'],
    ROLE_ID: ['role id', 'role', 'role title', 'job title', 'title', 'position', 'job', 'job name', 'תפקיד', 'משרה'],
    DATE: ['date', 'applied date', 'date applied', 'application date', 'submitted', 'submitted date', 'created', 'תאריך', 'תאריך הגשה'],
    STATUS: ['status', 'application status', 'state', 'outcome', 'result', 'סטטוס', 'מצב'],
    STAGE: ['stage', 'interview stage', 'round', 'current stage', 'שלב'],
    LOCATION: ['location', 'city', 'office', 'work location', 'area', 'מיקום'],
    INFO: ['info', 'description', 'job description', 'jd', 'notes', 'details', 'summary', 'תיאור', 'הערות'],
    REFERAL: ['referal', 'referral', 'referrer', 'contact', 'referred by', 'המלצה', 'ממליץ'],
    LINK: ['link', 'url', 'job link', 'job url', 'posting', 'posting url', 'apply link', 'קישור'],
    CV_FILE: ['cv file', 'cv', 'resume', 'resume file', 'קורות חיים'],
};

const KNOWN_STATUS_KEYWORDS = [
    'applied', 'screening', 'screen', 'assessment', 'test', 'home assignment',
    'interview', 'interviewing', 'offer', 'hired', 'accepted', 'rejected', 'reject',
    'declined', 'withdrawn', 'withdraw', 'ignored', 'ghosted', 'no response',
    'phone', 'technical', 'tech', 'hr', 'onsite', 'final', 'pending', 'in progress',
    'submitted', 'active', 'closed', 'open', 'waitlist', 'on hold',
    'הוגש', 'ראיון', 'נדחה', 'הצעה', 'ממתין', 'התקבל', 'בוטל', 'סינון',
];

const CURRENCY_OR_NUMERIC_REGEX = /^(?:[$€£₪¥]\s*\d[\d,.]*|\d[\d,.]*\s*[$€£₪¥%]|-?\d+(?:[.,]\d+)?)$/;

const normalizeHeaderKey = (header) =>
    String(header || '')
        .replace(/^\uFEFF/, '')
        .toLowerCase()
        .replace(/[_/\-:]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

const isExcelFilename = (filename = '') => {
    const lower = String(filename || '').toLowerCase();
    return lower.endsWith('.xlsx') || lower.endsWith('.xls');
};

const isVcfFilename = (filename = '') => {
    const lower = String(filename || '').toLowerCase();
    return lower.endsWith('.vcf');
};

/**
 * Parse CSV text with progressive fallback strategies.
 * Returns { records, headers, parseWarning }.
 */
const parseCsvText = (rawCsvText) => {
    const csvText = String(rawCsvText || '').replace(/^\uFEFF/, '');
    let records = [];
    let parseWarning = null;

    try {
        records = parse(csvText, {
            columns: true,
            skip_empty_lines: true,
            trim: true,
            bom: true,
        });
    } catch {
        parseWarning = 'CSV was parsed with lenient mode';
        try {
            records = parse(csvText, {
                columns: true,
                skip_empty_lines: true,
                trim: true,
                bom: true,
                relax_column_count: true,
                relax_quotes: true,
            });
        } catch {
            const rawRecords = parse(csvText, {
                columns: false,
                skip_empty_lines: true,
                trim: true,
                bom: true,
                relax_column_count: true,
                relax_quotes: true,
            });
            if (rawRecords.length > 0) {
                const rawHeaders = rawRecords[0].map((h, i) => String(h || '').trim() || `Column ${i + 1}`);
                for (let i = 1; i < rawRecords.length; i++) {
                    const row = rawRecords[i];
                    const record = {};
                    rawHeaders.forEach((header, index) => {
                        record[header] = row[index] !== undefined ? String(row[index]).trim() : '';
                    });
                    records.push(record);
                }
            } else {
                throw new AppError('CSV appears to be empty or unparseable.', 400);
            }
        }
    }

    // Filter out rows where every cell is empty
    records = records.filter((row) =>
        Object.values(row || {}).some((v) => String(v ?? '').trim() !== '')
    );

    const headers = records.length > 0
        ? Object.keys(records[0]).filter((h) => String(h || '').trim() !== '')
        : [];

    return { records, headers, parseWarning };
};

/**
 * Parse an Excel (.xlsx / .xls) buffer (first non-empty worksheet) into header-keyed row objects.
 * Returns { records, headers, parseWarning }.
 */
const parseExcelBuffer = (fileBuffer) => {
    let workbook;
    try {
        workbook = XLSX.read(fileBuffer, { type: 'buffer', cellDates: false });
    } catch {
        throw new AppError('Failed to read Excel file. Make sure it is a valid .xlsx or .xls workbook.', 400);
    }

    if (!workbook || !Array.isArray(workbook.SheetNames) || workbook.SheetNames.length === 0) {
        throw new AppError('Excel workbook contains no sheets.', 400);
    }

    let matrix = [];
    for (const sheetName of workbook.SheetNames) {
        const sheet = workbook.Sheets[sheetName];
        if (!sheet) continue;
        const rows = XLSX.utils.sheet_to_json(sheet, {
            header: 1,
            raw: false,
            defval: '',
            blankrows: false,
        });
        const nonEmptyRows = rows.filter(
            (row) => Array.isArray(row) && row.some((cell) => String(cell ?? '').trim() !== '')
        );
        if (nonEmptyRows.length > 0) {
            matrix = nonEmptyRows;
            break;
        }
    }

    if (matrix.length < 2) {
        throw new AppError('Excel sheet appears to be empty or missing data rows.', 400);
    }

    // Build deduplicated non-empty headers from the first non-empty row
    const seenCounts = new Map();
    const rawHeaderRow = matrix[0];
    const colIndices = [];
    const headers = [];

    rawHeaderRow.forEach((cell, idx) => {
        const base = String(cell ?? '').trim();
        const hasAnyDataInCol = matrix.slice(1).some((r) => String(r[idx] ?? '').trim() !== '');
        if (!base && !hasAnyDataInCol) return;

        let name = base || `Column ${idx + 1}`;
        const count = seenCounts.get(name) || 0;
        seenCounts.set(name, count + 1);
        if (count > 0) {
            name = `${name} (${count + 1})`;
        }
        headers.push(name);
        colIndices.push(idx);
    });

    const records = [];
    for (let i = 1; i < matrix.length; i++) {
        const row = matrix[i];
        const record = {};
        let hasValue = false;
        colIndices.forEach((colIdx, hIdx) => {
            const val = row[colIdx] !== undefined && row[colIdx] !== null ? String(row[colIdx]).trim() : '';
            if (val !== '') hasValue = true;
            record[headers[hIdx]] = val;
        });
        if (hasValue) records.push(record);
    }

    return { records, headers, parseWarning: null };
};

/**
 * Resolve the user's timezone from settings, with a default fallback.
 */
const resolveUserTimezone = async (userId, supabaseClient) => {
    try {
        const settings = await settingsService.getSettings(userId, supabaseClient);
        return settings.timezone || DEFAULT_TIMEZONE;
    } catch (e) {
        logger.warn({ err: e, userId }, 'Could not fetch user timezone for CSV parsing');
        return DEFAULT_TIMEZONE;
    }
};

const isStatusLikeValue = (val) => {
    const lower = String(val || '').trim().toLowerCase();
    if (!lower || lower.length > 50) return false;
    return KNOWN_STATUS_KEYWORDS.some((kw) => lower === kw || lower.includes(kw));
};

const isCurrencyOrPureNumber = (val) => {
    const trimmed = String(val || '').trim();
    if (!trimmed) return false;
    return CURRENCY_OR_NUMERIC_REGEX.test(trimmed);
};

const evaluateColumnMetrics = (records, header, userTimezone) => {
    const sample = records.slice(0, 100);
    const nonEmpty = sample
        .map((r) => String(r?.[header] ?? '').trim())
        .filter(Boolean);

    if (nonEmpty.length === 0) {
        return { nonEmptyCount: 0, dateRatio: 0, statusRatio: 0, textRatio: 0, currencyRatio: 0 };
    }

    let dateCount = 0;
    let statusCount = 0;
    let currencyCount = 0;
    let textCount = 0;

    for (const val of nonEmpty) {
        const isDate = parseDateToDay(val, userTimezone) !== null;
        const isCurrency = isCurrencyOrPureNumber(val);
        if (isDate) dateCount += 1;
        if (isStatusLikeValue(val)) statusCount += 1;
        if (isCurrency) currencyCount += 1;
        if (!isDate && !isCurrency && /[A-Za-z\u0590-\u05FF]/.test(val)) {
            textCount += 1;
        }
    }

    return {
        nonEmptyCount: nonEmpty.length,
        dateRatio: dateCount / nonEmpty.length,
        statusRatio: statusCount / nonEmpty.length,
        textRatio: textCount / nonEmpty.length,
        currencyRatio: currencyCount / nonEmpty.length,
    };
};

/**
 * Auto-match CSV/Excel headers against canonical application fields and verify
 * that the uploaded file plausibly represents job applications (rejecting e.g. food menus).
 */
const analyzeApplicationSpreadsheet = (headers, records, userTimezone = DEFAULT_TIMEZONE) => {
    if (!records || records.length === 0) {
        throw new AppError('The uploaded file contains no application rows.', 400);
    }

    if (!headers || headers.length < MANDATORY_APPLICATION_FIELDS.length) {
        throw new AppError(
            `Spreadsheet must contain at least ${MANDATORY_APPLICATION_FIELDS.length} columns (Company, Role ID, Date, and Status are required).`,
            400
        );
    }

    const autoMapping = {};
    const usedHeaders = new Set();
    const allFields = [...MANDATORY_APPLICATION_FIELDS, ...OPTIONAL_APPLICATION_FIELDS];

    for (const field of allFields) {
        const aliases = FIELD_HEADER_ALIASES[field] || [];
        const matchedHeader = headers.find((header) => {
            if (usedHeaders.has(header)) return false;
            const norm = normalizeHeaderKey(header);
            return aliases.includes(norm);
        });
        if (matchedHeader) {
            autoMapping[field] = matchedHeader;
            usedHeaders.add(matchedHeader);
        }
    }

    // Analyze content across all columns for plausibility guard
    const metricsByHeader = {};
    let hasDateColumn = false;
    let hasStatusLikeColumn = false;
    let textColumnCount = 0;

    for (const header of headers) {
        const m = evaluateColumnMetrics(records, header, userTimezone);
        metricsByHeader[header] = m;
        if (m.nonEmptyCount > 0 && m.dateRatio >= 0.5) hasDateColumn = true;
        if (m.nonEmptyCount > 0 && m.statusRatio >= 0.5) hasStatusLikeColumn = true;
        if (m.nonEmptyCount > 0 && m.textRatio >= 0.5) textColumnCount += 1;
    }

    const matchedHeaderCount = Object.keys(autoMapping).length;

    if (!hasDateColumn) {
        throw new AppError(
            "This file doesn't look like a job applications sheet — no valid date column was detected.",
            400
        );
    }

    if (textColumnCount < 2) {
        throw new AppError(
            "This file doesn't look like a job applications sheet — missing recognizable company and role text columns.",
            400
        );
    }

    if (!hasStatusLikeColumn && matchedHeaderCount < 2) {
        throw new AppError(
            "This file doesn't appear to contain job applications (no recognizable application columns or status values found).",
            400
        );
    }

    const unmatchedMandatory = MANDATORY_APPLICATION_FIELDS.filter((f) => !autoMapping[f]);

    // Even when all mandatory headers matched by name, verify mapped Date & Status content sanity
    let autoMatchContentValid = unmatchedMandatory.length === 0;
    if (autoMatchContentValid) {
        const dateMetrics = metricsByHeader[autoMapping.DATE];
        const statusMetrics = metricsByHeader[autoMapping.STATUS];
        const companyMetrics = metricsByHeader[autoMapping.COMPANY];
        const roleMetrics = metricsByHeader[autoMapping.ROLE_ID];

        if (
            !dateMetrics || dateMetrics.dateRatio < 0.5 ||
            !statusMetrics || statusMetrics.statusRatio < 0.5 ||
            !companyMetrics || companyMetrics.nonEmptyCount === 0 || companyMetrics.currencyRatio > 0.5 ||
            !roleMetrics || roleMetrics.nonEmptyCount === 0 || roleMetrics.currencyRatio > 0.5
        ) {
            autoMatchContentValid = false;
        }
    }

    return {
        autoMapping,
        unmatchedMandatory,
        needsManualMapping: !autoMatchContentValid,
    };
};

/**
 * Normalize date fields in parsed records to YYYY-MM-DD format using userTimezone.
 */
const normalizeDates = (records, userTimezone, explicitDateHeader = null) => {
    return records.map((record) => {
        const dateKey = explicitDateHeader && Object.prototype.hasOwnProperty.call(record, explicitDateHeader)
            ? explicitDateHeader
            : Object.keys(record).find((k) => k.toLowerCase() === 'date');

        if (dateKey && record[dateKey]) {
            const parsedDay = parseDateToDay(record[dateKey], userTimezone);
            if (parsedDay) {
                return { ...record, [dateKey]: parsedDay };
            }
        }
        return record;
    });
};

/**
 * Full spreadsheet processing pipeline: parse CSV/XLSX/XLS, resolve timezone,
 * run application column analysis when type === 'applications', and normalize dates.
 */
const processUploadedCsv = async (fileBuffer, userId, supabaseClient, options = {}) => {
    const { filename = '', type = '' } = options || {};
    const normalizedType = String(type || '').toLowerCase();

    let parsed;
    if (isVcfFilename(filename)) {
        if (normalizedType === 'applications') {
            throw new AppError(
                'vCard (.vcf) files can only be imported into Network Edge contacts, not Applications.',
                400,
                'UNSUPPORTED_FILE_TYPE'
            );
        }
        parsed = parseVcfText(fileBuffer.toString('utf-8'));
    } else if (isExcelFilename(filename)) {
        parsed = parseExcelBuffer(fileBuffer);
    } else {
        const csvText = fileBuffer.toString('utf-8');
        parsed = parseCsvText(csvText);
    }

    const { records: parsedRecords, headers, parseWarning } = parsed;
    const userTimezone = await resolveUserTimezone(userId, supabaseClient);

    let analysis = null;
    if (normalizedType === 'applications') {
        analysis = analyzeApplicationSpreadsheet(headers, parsedRecords, userTimezone);
    }

    const dateHeaderToNormalize = analysis?.autoMapping?.DATE || null;
    const records = isVcfFilename(filename)
        ? parsedRecords
        : normalizeDates(parsedRecords, userTimezone, dateHeaderToNormalize);

    return {
        records,
        headers,
        parseWarning,
        timezone: userTimezone,
        analysis,
    };
};

module.exports = {
    MANDATORY_APPLICATION_FIELDS,
    OPTIONAL_APPLICATION_FIELDS,
    processUploadedCsv,
    parseCsvText,
    parseExcelBuffer,
    analyzeApplicationSpreadsheet,
    normalizeDates,
    resolveUserTimezone,
};
