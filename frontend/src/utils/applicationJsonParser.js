import { APPLICATION_STATUSES, ALL_INTERVIEW_STAGES } from './constants';
import { normalizeMultilineText } from './textNormalizer';

export const UNSUPPORTED_PASTE_MESSAGE =
    'Paste is not supported for non-JSON content. Please copy valid application JSON.';

const FIELD_ALIASES = {
    COMPANY: ['company', 'companyname', 'company_name'],
    ROLE_ID: ['roletitle', 'role_title', 'role', 'roleid', 'role_id', 'title', 'jobtitle', 'job_title', 'position'],
    LINK: ['joblink', 'job_link', 'link', 'url', 'joburl', 'job_url'],
    INFO: ['description', 'info', 'jobdescription', 'job_description', 'notes'],
    LOCATION: ['location', 'joblocation', 'job_location'],
    REFERAL: ['referral', 'referal', 'referrer'],
    DATE: ['date', 'applieddate', 'applied_date'],
    STATUS: ['status'],
    STAGE: ['stage'],
    CV_FILE: ['cvfile', 'cv_file', 'cv'],
};

const stripCodeFences = (text) => {
    const trimmed = text.trim();
    const fenceMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
    return fenceMatch ? fenceMatch[1].trim() : trimmed;
};

const extractValue = (lowerMap, aliases, { allowNumber = false, preserveNewlines = false } = {}) => {
    for (const alias of aliases) {
        if (!lowerMap.has(alias)) continue;
        const raw = lowerMap.get(alias);
        if (typeof raw === 'string') {
            const value = preserveNewlines
                ? normalizeMultilineText(raw)
                : raw.trim();
            if (value) return value;
        } else if (allowNumber && typeof raw === 'number' && Number.isFinite(raw)) {
            return String(raw);
        }
    }
    return null;
};

const normalizeDate = (raw) => {
    if (!raw) return null;
    const isoPrefix = raw.match(/^(\d{4}-\d{2}-\d{2})(?:[T\s].*)?$/);
    if (isoPrefix) {
        const candidate = isoPrefix[1];
        const [y, m, d] = candidate.split('-').map(Number);
        const dt = new Date(Date.UTC(y, m - 1, d));
        if (dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d) {
            return candidate;
        }
        return null;
    }
    const parsed = new Date(raw);
    if (Number.isNaN(parsed.getTime())) return null;
    return parsed.toISOString().split('T')[0];
};

const matchEnumValue = (raw, allowedValues) => {
    if (!raw) return null;
    const lower = raw.toLowerCase();
    return allowedValues.find((opt) => opt.toLowerCase() === lower) || null;
};

/**
 * Parses and normalizes a pasted JSON string into New Application form fields.
 * Returns { fields, cvFile, matchedCount } or null when input is not recognized application JSON.
 */
export const parseApplicationJson = (rawText) => {
    if (typeof rawText !== 'string') return null;

    const cleaned = stripCodeFences(rawText);
    if (!cleaned.startsWith('{') || !cleaned.endsWith('}')) {
        return null;
    }

    let parsed;
    try {
        parsed = JSON.parse(cleaned);
    } catch {
        return null;
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return null;
    }

    const lowerMap = new Map();
    for (const [key, value] of Object.entries(parsed)) {
        const normalizedKey = key.trim().toLowerCase();
        if (!lowerMap.has(normalizedKey)) {
            lowerMap.set(normalizedKey, value);
        }
    }

    const fields = {};
    let matchedCount = 0;

    const company = extractValue(lowerMap, FIELD_ALIASES.COMPANY);
    if (company) {
        fields.COMPANY = company;
        matchedCount += 1;
    }

    const roleId = extractValue(lowerMap, FIELD_ALIASES.ROLE_ID, { allowNumber: true });
    if (roleId) {
        fields.ROLE_ID = roleId;
        matchedCount += 1;
    }

    const link = extractValue(lowerMap, FIELD_ALIASES.LINK);
    if (link) {
        fields.LINK = link;
        matchedCount += 1;
    }

    const info = extractValue(lowerMap, FIELD_ALIASES.INFO, { preserveNewlines: true });
    if (info) {
        fields.INFO = info;
        matchedCount += 1;
    }

    const location = extractValue(lowerMap, FIELD_ALIASES.LOCATION);
    if (location) {
        fields.LOCATION = location;
        matchedCount += 1;
    }

    const referal = extractValue(lowerMap, FIELD_ALIASES.REFERAL);
    if (referal) {
        fields.REFERAL = referal;
        matchedCount += 1;
    }

    const rawDate = extractValue(lowerMap, FIELD_ALIASES.DATE);
    const normalizedDate = normalizeDate(rawDate);
    if (normalizedDate) {
        fields.DATE = normalizedDate;
        matchedCount += 1;
    }

    const rawStatus = extractValue(lowerMap, FIELD_ALIASES.STATUS);
    const matchedStatus = matchEnumValue(rawStatus, APPLICATION_STATUSES);
    if (matchedStatus) {
        fields.STATUS = matchedStatus;
        matchedCount += 1;
    }

    const rawStage = extractValue(lowerMap, FIELD_ALIASES.STAGE);
    const matchedStage = matchEnumValue(rawStage, ALL_INTERVIEW_STAGES);
    if (matchedStage) {
        fields.STAGE = matchedStage;
        matchedCount += 1;
    }

    const cvFile = extractValue(lowerMap, FIELD_ALIASES.CV_FILE);
    if (cvFile) {
        matchedCount += 1;
    }

    if (matchedCount === 0) {
        return null;
    }

    return {
        fields,
        cvFile,
        matchedCount,
    };
};
