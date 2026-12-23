'use strict';

const multer = require('multer');
const AppError = require('./AppError');
const { validateCvSectionHtml } = require('./inputValidation.util');

const CV_SECTION_LABELS = {
    summary: 'Summary',
    technicalSkills: 'Technical Skills',
    education: 'Education',
    projects: 'Projects',
    experience: 'Experience',
    additionalInformation: 'Additional Information',
};

const MAX_PDF_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_PDF_EXTRACTED_CHARS = 40000;
const MIN_CV_TEXT_CHARS = 40;
const MAX_VERSION_NAME_LEN = 120;
const MAX_SECTION_HTML_LEN = 15000;
const MAX_TOTAL_CV_DATA_LEN = 50000;
const MIN_JD_CHARS = 20;

const ALLOWED_CV_KEYS = new Set([
    'summary',
    'technicalSkills',
    'education',
    'projects',
    'experience',
    'additionalInformation',
]);

const DEFAULT_REORDERABLE_SECTIONS = [
    'technicalSkills',
    'education',
    'projects',
    'experience',
];

const REORDERABLE_SECTION_SET = new Set(DEFAULT_REORDERABLE_SECTIONS);

const sanitizeSectionOrder = (rawOrder) => {
    if (!Array.isArray(rawOrder)) return [...DEFAULT_REORDERABLE_SECTIONS];
    const seen = new Set();
    const result = [];
    for (const key of rawOrder) {
        if (typeof key === 'string' && REORDERABLE_SECTION_SET.has(key) && !seen.has(key)) {
            seen.add(key);
            result.push(key);
        }
    }
    for (const key of DEFAULT_REORDERABLE_SECTIONS) {
        if (!seen.has(key)) {
            result.push(key);
        }
    }
    return result;
};

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

const isDocxFile = (file = {}) => {
    const mime = String(file.mimetype || '').toLowerCase();
    const orig = String(file.originalname || '').toLowerCase();
    return mime === DOCX_MIME || orig.endsWith('.docx');
};

const isPdfFile = (file = {}) => {
    const mime = String(file.mimetype || '').toLowerCase();
    const orig = String(file.originalname || '').toLowerCase();
    return mime === 'application/pdf' || mime === 'application/x-pdf' || orig.endsWith('.pdf');
};

/**
 * Shared Multer middleware with strict 5 MB file cap and PDF extension/MIME filtering.
 */
const createPdfUpload = () =>
    multer({
        storage: multer.memoryStorage(),
        limits: {
            fileSize: MAX_PDF_BYTES,
            files: 1,
        },
        fileFilter: (_req, file, cb) => {
            if (!isPdfFile(file)) {
                return cb(new AppError('Only PDF files (.pdf) are supported.', 400));
            }
            cb(null, true);
        },
    });

/**
 * Shared Multer middleware with strict 5 MB file cap and PDF or DOCX extension/MIME filtering.
 */
const createCvFileUpload = () =>
    multer({
        storage: multer.memoryStorage(),
        limits: {
            fileSize: MAX_PDF_BYTES,
            files: 1,
        },
        fileFilter: (_req, file, cb) => {
            if (!isPdfFile(file) && !isDocxFile(file)) {
                return cb(new AppError('Only PDF (.pdf) and Word (.docx) files are supported.', 400));
            }
            cb(null, true);
        },
    });

/**
 * Verifies uploaded file buffer exists, respects 5 MB cap, and has a valid %PDF- magic header.
 */
const validatePdfBuffer = (file) => {
    if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
        throw new AppError('Please upload a valid non-empty PDF file.', 400);
    }
    if (file.buffer.length > MAX_PDF_BYTES) {
        throw new AppError('PDF file is too large (maximum size is 5 MB).', 400);
    }
    // Check standard %PDF- header within first 1024 bytes (per PDF spec)
    const headerSlice = file.buffer.subarray(0, Math.min(1024, file.buffer.length)).toString('ascii');
    if (!headerSlice.includes('%PDF-')) {
        throw new AppError('Invalid PDF file: file signature does not match PDF format.', 400);
    }
};

/**
 * Verifies uploaded DOCX buffer exists, respects 5 MB cap, and starts with ZIP magic signature (PK\x03\x04).
 */
const validateDocxBuffer = (file) => {
    if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
        throw new AppError('Please upload a valid non-empty DOCX file.', 400);
    }
    if (file.buffer.length > MAX_PDF_BYTES) {
        throw new AppError('CV file is too large (maximum size is 5 MB).', 400);
    }
    if (
        file.buffer.length < 4 ||
        file.buffer[0] !== 0x50 ||
        file.buffer[1] !== 0x4b ||
        file.buffer[2] !== 0x03 ||
        file.buffer[3] !== 0x04
    ) {
        throw new AppError('Invalid DOCX file: file signature does not match Word (.docx) format.', 400);
    }
};

/**
 * Validates either a PDF or DOCX CV file buffer and returns its normalized format ('pdf' | 'docx').
 */
const validateCvFileBuffer = (file) => {
    if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
        throw new AppError('Please upload a valid non-empty PDF or DOCX file.', 400);
    }
    if (isDocxFile(file)) {
        validateDocxBuffer(file);
        return 'docx';
    }
    if (isPdfFile(file)) {
        validatePdfBuffer(file);
        return 'pdf';
    }
    throw new AppError('Only PDF (.pdf) and Word (.docx) files are supported.', 400);
};

// ── Deterministic CV Content Heuristic (0 LLM cost, <1ms) ────────────────────

const CV_HEADER_PATTERNS = [
    /\b(?:professional\s+|executive\s+)?(?:summary|profile|objective)\b/i,
    /\b(?:work\s+|professional\s+)?(?:experience|employment\s+history)\b/i,
    /\b(?:technical\s+)?skills\b/i,
    /\beducation\b/i,
    /\b(?:key\s+|selected\s+|personal\s+)?projects\b/i,
    /\bcertifications?\b/i,
    /\b(?:curriculum\s+vitae|resume)\b/i,
    /(?:ניסיון\s+תעסוקתי|השכלה|כישורים|פרויקטים|קורות\s+חיים)/,
];

const CV_CAREER_TERMS = [
    /\b(?:b\.?sc|m\.?sc|b\.?a\.?|m\.?b\.?a|ph\.?d|bachelor|master|university|college|degree|gpa)\b/i,
    /\b(?:engineer|developer|architect|analyst|manager|designer|consultant|intern|specialist|scientist)\b/i,
    /\b(?:developed|built|designed|implemented|led|managed|deployed|architected|maintained|collaborated)\b/i,
    /(?:תואר|אוניברסיטה|מכללה|מהנדס|מפתח|פיתוח)/,
];

const NON_CV_SIGNALS = [
    /\b(?:appetizers?|starters?|entr[eé]es?|main\s+courses?|desserts?|beverages?|cocktails?|wine\s+list)\b/i,
    /\b(?:burger|pizza|pasta|salad|steak|fries|espresso|latte|cappuccino|cheesecake|tiramisu)\b/i,
    /\b(?:gluten[- ]free|vegan\s+option|served\s+with|chef'?s\s+special|house\s+special|menu)\b/i,
    /\b(?:invoice\s*#|receipt|subtotal|total\s+due|tax\s+id|order\s+number|qty|unit\s+price)\b/i,
    /(?:תפריט|מנות\s+ראשונות|מנות\s+עיקריות|קינוחים|שתייה|סלטים|חשבונית|קבלה)/,
];

/**
 * Validates that extracted PDF text is readable, within length bounds,
 * and actually resembles a CV/resume rather than a restaurant menu, receipt, or blank scan.
 */
const validateExtractedCvText = (rawText = '') => {
    const text = String(rawText || '').trim();
    if (text.length < MIN_CV_TEXT_CHARS) {
        throw new AppError(
            'No readable text found in this PDF. If it is a scanned image, please upload a text-based PDF or enter your CV manually.',
            422,
            'CV_EMPTY_OR_SCANNED'
        );
    }

    if (text.length > MAX_PDF_EXTRACTED_CHARS) {
        throw new AppError(
            `This PDF contains too much text to be a CV (max ${MAX_PDF_EXTRACTED_CHARS.toLocaleString()} characters).`,
            400,
            'CV_TOO_LARGE'
        );
    }

    let cvScore = 0;
    for (const re of CV_HEADER_PATTERNS) {
        if (re.test(text)) cvScore += 2;
    }
    for (const re of CV_CAREER_TERMS) {
        if (re.test(text)) cvScore += 1;
    }
    // Contact signals
    if (/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(text)) cvScore += 1;
    if (/(?:\+?\d[\d\s\-()]{7,}\d)/.test(text)) cvScore += 1;
    if (/linkedin\.com|github\.com/i.test(text)) cvScore += 2;
    // Career date ranges (e.g. 2020 - 2024, 01/2021 - Present)
    if (/\b(?:19|20)\d{2}\s*[–—\-]\s*(?:(?:19|20)\d{2}|present|current|now)\b/i.test(text)) cvScore += 2;

    let nonCvScore = 0;
    for (const re of NON_CV_SIGNALS) {
        if (re.test(text)) nonCvScore += 2;
    }
    // Price density (e.g. "$14.99", "€12.50", "₪58")
    const priceMatches = text.match(/(?:[$€£₪]\s?\d+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{2})\s?(?:USD|EUR|ILS|NIS|₪|\$))/gi) || [];
    if (priceMatches.length >= 4) nonCvScore += 3;
    else if (priceMatches.length >= 2) nonCvScore += 1;

    if (nonCvScore >= 3 && cvScore < 4) {
        throw new AppError(
            'This file appears to be a menu, invoice, or non-CV document rather than a resume. Please upload a valid CV PDF.',
            422,
            'NOT_A_CV'
        );
    }

    if (cvScore < 2) {
        throw new AppError(
            'This PDF does not appear to contain CV/resume content (no resume sections, experience, skills, or education detected).',
            422,
            'NOT_A_CV'
        );
    }

    return text;
};

/**
 * Validates that a job description input is meaningful (not empty or trivial gibberish).
 */
const validateJobDescriptionInput = (rawText = '') => {
    const text = String(rawText || '').trim();
    if (text.length < MIN_JD_CHARS) {
        throw new AppError(
            'Job description is too short. Please provide at least a few sentences of role details.',
            400,
            'JD_TOO_SHORT'
        );
    }
    // Reject single-character spam (e.g. "aaaaaaaaaaaaaaaaaaaa")
    const uniqueChars = new Set(text.toLowerCase().replace(/\s+/g, '')).size;
    if (uniqueChars < 5) {
        throw new AppError(
            'Job description does not contain valid readable text.',
            400,
            'JD_INVALID'
        );
    }
    return text;
};

// ── Server-Side HTML Sanitizer & Field Caps (XSS / JSONB Bloat Guard) ────────

const ALLOWED_TAGS = new Set([
    'p', 'br', 'ul', 'ol', 'li', 'strong', 'b', 'em', 'i', 'u', 's', 'strike',
    'span', 'a', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote',
]);

const sanitizeSafeStyle = (styleValue = '') => {
    const allowedProps = [];
    for (const decl of String(styleValue).split(';')) {
        const [prop, val] = decl.split(':').map((s) => (s || '').trim());
        if (!prop || !val) continue;
        const lowerProp = prop.toLowerCase();
        if (
            (lowerProp === 'color' || lowerProp === 'background-color') &&
            /^(?:#[0-9a-f]{3,8}|rgb\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*\)|[a-z]{3,20})$/i.test(val)
        ) {
            allowedProps.push(`${lowerProp}:${val}`);
        }
    }
    return allowedProps.join(';');
};

/**
 * Allowlist HTML sanitizer for Quill CV sections: strips scripts, iframes, SVGs,
 * event handlers, and unsafe URI schemes while preserving clean formatting.
 */
const sanitizeCvHtml = (html = '') => {
    if (typeof html !== 'string' || !html) return '';

    let cleaned = html
        // Remove dangerous container elements and their inner content completely
        .replace(/<(script|style|iframe|object|embed|svg|math|form|input|textarea|button|noscript)[^>]*>[\s\S]*?<\/\1>/gi, '')
        .replace(/<(script|style|iframe|object|embed|svg|math|form|input|textarea|button|noscript)[^>]*\/?>/gi, '');

    // Filter remaining tags against allowlist and scrub attributes
    cleaned = cleaned.replace(/<(\/?)([a-z0-9]+)([^>]*)>/gi, (full, slash, tagName, attrs) => {
        const tag = tagName.toLowerCase();
        if (!ALLOWED_TAGS.has(tag)) return '';
        if (slash) return `</${tag}>`;
        if (tag === 'br') return '<br>';

        const safeAttrs = [];
        if (tag === 'a') {
            const hrefMatch = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
            const rawHref = (hrefMatch?.[1] || hrefMatch?.[2] || hrefMatch?.[3] || '').trim();
            if (/^(?:https?:\/\/|mailto:)/i.test(rawHref)) {
                safeAttrs.push(`href="${rawHref.replace(/"/g, '&quot;')}"`);
                safeAttrs.push('target="_blank"');
                safeAttrs.push('rel="noopener noreferrer"');
            }
        }
        const styleMatch = attrs.match(/\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
        if (styleMatch) {
            const safeStyle = sanitizeSafeStyle(styleMatch[1] || styleMatch[2]);
            if (safeStyle) safeAttrs.push(`style="${safeStyle}"`);
        }

        return safeAttrs.length > 0 ? `<${tag} ${safeAttrs.join(' ')}>` : `<${tag}>`;
    });

    if (cleaned.length > MAX_SECTION_HTML_LEN) {
        throw new AppError(
            `A CV section exceeds the maximum allowed size (${MAX_SECTION_HTML_LEN.toLocaleString()} characters).`,
            400,
            'CV_SECTION_TOO_LARGE'
        );
    }

    return cleaned;
};

const sanitizeCvData = (cvData = {}) => {
    if (!cvData || typeof cvData !== 'object' || Array.isArray(cvData)) {
        return {};
    }
    const sanitized = {};
    let totalLen = 0;

    for (const key of ALLOWED_CV_KEYS) {
        if (key in cvData && typeof cvData[key] === 'string') {
            const clean = sanitizeCvHtml(cvData[key]);
            const check = validateCvSectionHtml(clean, {
                label: CV_SECTION_LABELS[key] || key,
                minLen: 3,
            });
            if (!check.valid) {
                throw new AppError(check.error, 400, 'CV_SECTION_INVALID');
            }
            const normalized = check.isEmpty ? '' : clean;
            totalLen += normalized.length;
            sanitized[key] = normalized;
        }
    }

    if (totalLen > MAX_TOTAL_CV_DATA_LEN) {
        throw new AppError(
            `Total CV content exceeds maximum allowed size (${MAX_TOTAL_CV_DATA_LEN.toLocaleString()} characters).`,
            400,
            'CV_DATA_TOO_LARGE'
        );
    }

    if (Array.isArray(cvData.sectionOrder)) {
        sanitized.sectionOrder = sanitizeSectionOrder(cvData.sectionOrder);
    }

    return sanitized;
};

module.exports = {
    MAX_PDF_BYTES,
    MAX_VERSION_NAME_LEN,
    MAX_SECTION_HTML_LEN,
    MAX_TOTAL_CV_DATA_LEN,
    DEFAULT_REORDERABLE_SECTIONS,
    isPdfFile,
    isDocxFile,
    createPdfUpload,
    createCvFileUpload,
    validatePdfBuffer,
    validateDocxBuffer,
    validateCvFileBuffer,
    validateExtractedCvText,
    validateJobDescriptionInput,
    sanitizeCvHtml,
    sanitizeSectionOrder,
    sanitizeCvData,
};
