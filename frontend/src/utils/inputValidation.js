import { APPLICATION_STATUSES, ALL_INTERVIEW_STAGES } from './constants';

const STATUS_CANONICAL_MAP = new Map(APPLICATION_STATUSES.map((s) => [s.toLowerCase(), s]));
const STAGE_CANONICAL_MAP = new Map(ALL_INTERVIEW_STAGES.map((s) => [s.toLowerCase(), s]));

// eslint-disable-next-line no-control-regex
const INVISIBLE_CHARS_RE = /[\u200B-\u200D\uFEFF\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_ALLOWED_RE = /^[+\d\s().\-/]+$/;

export const stripInvisibleAndTrim = (val) => {
    if (val === null || val === undefined) return '';
    return String(val).replace(INVISIBLE_CHARS_RE, '').trim();
};

export const hasLetter = (str) => /\p{L}/u.test(str);
export const hasAlphanumeric = (str) => /[\p{L}\p{N}]/u.test(str);
export const countLetters = (str) => (str.match(/\p{L}/gu) || []).length;

export const isRepeatedCharSpam = (str) => {
    const compact = str.replace(/\s+/g, '');
    if (compact.length < 4) return false;
    return new Set([...compact.toLowerCase()]).size === 1;
};

export const isExcessiveSymbolNoise = (str) => {
    const compact = str.replace(/\s+/g, '');
    if (compact.length < 6) return false;
    const alnumCount = (compact.match(/[\p{L}\p{N}]/gu) || []).length;
    return (compact.length - alnumCount) / compact.length > 0.6;
};

export const validateEntityName = (
    val,
    { label = 'Field', required = false, minLen = 2, maxLen = 120, requireLetter = false } = {}
) => {
    const rawStr = val === null || val === undefined ? '' : String(val);
    const cleaned = stripInvisibleAndTrim(rawStr);
    if (!cleaned) {
        if (!required) return { valid: true, value: '', error: null };
        return {
            valid: false,
            value: '',
            error: rawStr.length > 0
                ? `${label} is required (cannot be blank or spaces only).`
                : `${label} is required.`,
        };
    }
    if (cleaned.length < minLen) {
        return { valid: false, value: cleaned, error: `${label} must be at least ${minLen} characters.` };
    }
    if (cleaned.length > maxLen) {
        return { valid: false, value: cleaned, error: `${label} must be at most ${maxLen} characters.` };
    }
    if (requireLetter ? !hasLetter(cleaned) : !hasAlphanumeric(cleaned)) {
        return { valid: false, value: cleaned, error: `${label} must contain valid text.` };
    }
    if (isRepeatedCharSpam(cleaned) || isExcessiveSymbolNoise(cleaned)) {
        return { valid: false, value: cleaned, error: `${label} does not look like valid text.` };
    }
    return { valid: true, value: cleaned, error: null };
};

export const validateProseText = (
    val,
    { label = 'Text', required = false, minLen = 10, maxLen = 20000 } = {}
) => {
    const rawStr = val === null || val === undefined ? '' : String(val);
    const cleaned = stripInvisibleAndTrim(rawStr);
    if (!cleaned) {
        if (!required) return { valid: true, value: '', error: null };
        return {
            valid: false,
            value: '',
            error: rawStr.length > 0
                ? `${label} is required (cannot be blank or spaces only).`
                : `${label} is required.`,
        };
    }
    if (cleaned.length < minLen) {
        return { valid: false, value: cleaned, error: `${label} must be at least ${minLen} characters.` };
    }
    if (cleaned.length > maxLen) {
        return { valid: false, value: cleaned, error: `${label} must be at most ${maxLen.toLocaleString()} characters.` };
    }
    if (!hasLetter(cleaned) || isRepeatedCharSpam(cleaned) || isExcessiveSymbolNoise(cleaned)) {
        return { valid: false, value: cleaned, error: `${label} must contain meaningful text.` };
    }
    return { valid: true, value: cleaned, error: null };
};

export const validateInsightLines = (
    raw,
    { label = 'Points', minLineLen = 3, maxLineLen = 650, maxLines = 20 } = {}
) => {
    let rawLines = [];
    if (Array.isArray(raw)) {
        rawLines = raw.flatMap((item) => String(item ?? '').split(/\r?\n/));
    } else if (typeof raw === 'string') {
        rawLines = raw.split(/\r?\n/);
    } else if (raw === null || raw === undefined) {
        return { valid: true, lines: [], error: null };
    }

    const cleanedLines = rawLines
        .map((line) => stripInvisibleAndTrim(line))
        .filter((line) => line.length > 0);

    if (cleanedLines.length > maxLines) {
        return {
            valid: false,
            lines: cleanedLines,
            error: `${label} can have at most ${maxLines} points.`,
        };
    }

    for (let i = 0; i < cleanedLines.length; i += 1) {
        const line = cleanedLines[i];
        if (line.length < minLineLen) {
            return {
                valid: false,
                lines: cleanedLines,
                error: `Each point in ${label} must be at least ${minLineLen} characters.`,
            };
        }
        if (line.length > maxLineLen) {
            return {
                valid: false,
                lines: cleanedLines,
                error: `Line ${i + 1} in ${label} is ${line.length}/${maxLineLen} characters (max ${maxLineLen}).`,
            };
        }
        if (countLetters(line) < 2 || isRepeatedCharSpam(line) || isExcessiveSymbolNoise(line)) {
            return {
                valid: false,
                lines: cleanedLines,
                error: `Each point in ${label} must contain meaningful text (not gibberish or symbols only).`,
            };
        }
    }

    return { valid: true, lines: cleanedLines, error: null };
};

const SCHEME_PREFIX_RE = /^[a-z][a-z0-9+.-]*:/i;
const VALID_TLD_RE = /\.[a-z]{2,}$/i;

export const validateOptionalUrl = (val, { label = 'URL', maxLen = 2048 } = {}) => {
    const cleaned = stripInvisibleAndTrim(val);
    if (!cleaned) return { valid: true, value: '', error: null };
    if (cleaned.length > maxLen) {
        return { valid: false, value: cleaned, error: `${label} is too long.` };
    }
    if (/\s/.test(cleaned)) {
        return { valid: false, value: cleaned, error: `${label} must be a valid URL without spaces.` };
    }
    const hasScheme = SCHEME_PREFIX_RE.test(cleaned);
    const candidate = hasScheme ? cleaned : `https://${cleaned}`;
    try {
        const parsed = new URL(candidate);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            return { valid: false, value: cleaned, error: `${label} must start with http:// or https://.` };
        }
        const host = parsed.hostname || '';
        const isValidHost =
            (hasScheme && host === 'localhost') ||
            (host.includes('.') && !host.startsWith('.') && !host.includes('..') && VALID_TLD_RE.test(host));
        if (!isValidHost) {
            return { valid: false, value: cleaned, error: `${label} must be a valid web URL.` };
        }
        return { valid: true, value: cleaned, error: null };
    } catch {
        return { valid: false, value: cleaned, error: `${label} must be a valid URL (e.g. https://...).` };
    }
};

export const validateOptionalEmail = (val, { label = 'Email' } = {}) => {
    const cleaned = stripInvisibleAndTrim(val);
    if (!cleaned) return { valid: true, value: '', error: null };
    if (cleaned.length > 254 || !EMAIL_RE.test(cleaned)) {
        return { valid: false, value: cleaned, error: `${label} must be a valid email address.` };
    }
    return { valid: true, value: cleaned, error: null };
};

export const validateOptionalPhone = (val, { label = 'Phone' } = {}) => {
    const cleaned = stripInvisibleAndTrim(val);
    if (!cleaned) return { valid: true, value: '', error: null };
    const digitCount = (cleaned.match(/\d/g) || []).length;
    if (cleaned.length > 30 || !PHONE_ALLOWED_RE.test(cleaned) || digitCount < 7 || digitCount > 15) {
        return { valid: false, value: cleaned, error: `${label} must be a valid phone number (7–15 digits).` };
    }
    return { valid: true, value: cleaned, error: null };
};

export const htmlToPlainTextForValidation = (html = '') => {
    if (typeof html !== 'string' || !html) return '';
    return html
        .replace(/<br\s*\/?>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;|&apos;/gi, "'")
        .replace(INVISIBLE_CHARS_RE, '')
        .replace(/\s+/g, ' ')
        .trim();
};

export const validateCvSectionHtml = (html, { label = 'CV section', minLen = 3 } = {}) => {
    const plain = htmlToPlainTextForValidation(html);
    if (!plain) {
        return { valid: true, isEmpty: true, plain: '', error: null };
    }
    const nonSpaceLen = plain.replace(/\s+/g, '').length;
    if (nonSpaceLen < minLen) {
        return {
            valid: false,
            isEmpty: false,
            plain,
            error: `${label} must have at least ${minLen} meaningful characters (or leave it empty).`,
        };
    }
    if (!hasLetter(plain) || isRepeatedCharSpam(plain) || isExcessiveSymbolNoise(plain)) {
        return {
            valid: false,
            isEmpty: false,
            plain,
            error: `${label} must contain meaningful text (not symbols, spaces, or gibberish only).`,
        };
    }
    return { valid: true, isEmpty: false, plain, error: null };
};

export const normalizeApplicationStatus = (val) => {
    const cleaned = stripInvisibleAndTrim(val);
    if (!cleaned) return null;
    return STATUS_CANONICAL_MAP.get(cleaned.toLowerCase()) || null;
};

export const normalizeInterviewStage = (val) => {
    if (val === null || val === undefined) return '';
    const cleaned = stripInvisibleAndTrim(val);
    if (!cleaned) return '';
    return STAGE_CANONICAL_MAP.get(cleaned.toLowerCase()) || null;
};

export const extractApiValidationError = (err, fallback = 'Invalid input') => {
    const details = err?.response?.data?.details;
    if (Array.isArray(details) && details.length > 0 && details[0]?.issue) {
        return details[0].issue;
    }
    return err?.response?.data?.message || err?.response?.data?.error || err?.message || fallback;
};
