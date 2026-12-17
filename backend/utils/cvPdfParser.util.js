'use strict';

const pdfParseRaw = require('pdf-parse');

const parsePdfBuffer = async (buffer) => {
    const fn =
        typeof pdfParseRaw === 'function'
            ? pdfParseRaw
            : typeof pdfParseRaw.default === 'function'
                ? pdfParseRaw.default
                : null;
    if (fn) return await fn(buffer);
    if (pdfParseRaw.PDFParse) {
        const parser = new pdfParseRaw.PDFParse({ data: buffer });
        try {
            return await parser.getText();
        } finally {
            if (typeof parser.destroy === 'function') await parser.destroy();
        }
    }
    throw new Error('Unsupported pdf-parse export');
};

const escapeHtml = (str = '') =>
    String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

const SECTION_HEADER_PATTERNS = [
    { key: 'summary', re: /^(?:professional\s+|executive\s+)?(?:summary|profile|objective|about(?:\s+me)?)\s*:?$/i },
    { key: 'technicalSkills', re: /^(?:technical\s+skills|skills|core\s+(?:skills|competencies)|technologies|tech\s+stack|skills\s*&\s*technologies)\s*:?$/i },
    { key: 'experience', re: /^(?:work\s+|professional\s+|relevant\s+)?(?:experience|employment(?:\s+history)?|career\s+history)\s*:?$/i },
    { key: 'projects', re: /^(?:key\s+|selected\s+|personal\s+|notable\s+|technical\s+)?projects\s*:?$/i },
    { key: 'education', re: /^(?:education|academic\s+background|education\s*&\s*training)\s*:?$/i },
    { key: 'additionalInformation', re: /^(?:additional\s+info(?:rmation)?|certifications?|languages?|awards?|honors?|volunteering|military\s+service|publications?)\s*:?$/i },
];

const linesToQuillHtml = (lines = []) => {
    const html = [];
    let bullets = [];

    const flushBullets = () => {
        if (bullets.length > 0) {
            html.push(`<ul>${bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}</ul>`);
            bullets = [];
        }
    };

    for (const raw of lines) {
        const line = raw.trim();
        if (!line) {
            flushBullets();
            continue;
        }
        const bulletMatch = line.match(/^(?:[•●▪◦\-*]|\d+\.)\s+(.+)$/);
        if (bulletMatch) {
            bullets.push(bulletMatch[1].trim());
        } else {
            flushBullets();
            html.push(`<p>${escapeHtml(line)}</p>`);
        }
    }
    flushBullets();
    return html.join('');
};

/**
 * Splits extracted PDF resume plain text into JobPilot Quill-HTML cvData sections.
 */
const parsePdfTextToCvData = (rawText = '') => {
    const cvData = {
        summary: '',
        technicalSkills: '',
        education: '',
        projects: '',
        experience: '',
        additionalInformation: '',
    };

    const lines = String(rawText || '').replace(/\r\n/g, '\n').split('\n');
    const buckets = {
        summary: [],
        technicalSkills: [],
        education: [],
        projects: [],
        experience: [],
        additionalInformation: [],
    };

    let currentKey = null;
    const preamble = [];

    for (const rawLine of lines) {
        const trimmed = rawLine.trim();
        if (!trimmed) {
            if (currentKey) buckets[currentKey].push('');
            continue;
        }

        const matched = SECTION_HEADER_PATTERNS.find((p) => p.re.test(trimmed));
        if (matched) {
            currentKey = matched.key;
            continue;
        }

        if (currentKey) {
            buckets[currentKey].push(trimmed);
        } else {
            preamble.push(trimmed);
        }
    }

    const foundAnySection = Object.values(buckets).some((arr) => arr.some((l) => l.trim()));
    if (!foundAnySection) {
        cvData.summary = linesToQuillHtml(preamble);
        return cvData;
    }

    if (buckets.summary.length === 0 && preamble.length > 2) {
        // Skip first 1-2 lines (typically name & contact) and place remaining intro into summary
        const introLines = preamble.slice(2).filter((l) => !/@|linkedin\.com|github\.com/i.test(l));
        if (introLines.length > 0) buckets.summary.push(...introLines);
    }

    for (const key of Object.keys(cvData)) {
        cvData[key] = linesToQuillHtml(buckets[key]);
    }

    return cvData;
};

module.exports = {
    parsePdfBuffer,
    parsePdfTextToCvData,
};
