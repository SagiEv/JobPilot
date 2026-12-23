'use strict';

const zlib = require('zlib');
const pdfParseRaw = require('pdf-parse');

const decodeXmlEntities = (str = '') =>
    String(str)
        .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
        .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'");

/**
 * Extracts a single entry from a ZIP buffer using its Central Directory (supports Stored & Deflate).
 */
const extractZipEntry = (buffer, targetName) => {
    // Locate End of Central Directory (EOCD) signature 0x06054b50 searching backwards
    const minOffset = Math.max(0, buffer.length - 65557);
    let eocdOffset = -1;
    for (let i = buffer.length - 22; i >= minOffset; i -= 1) {
        if (buffer.readUInt32LE(i) === 0x06054b50) {
            eocdOffset = i;
            break;
        }
    }
    if (eocdOffset === -1) {
        throw new Error('Invalid ZIP/DOCX archive: missing central directory.');
    }

    const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
    const cdSize = buffer.readUInt32LE(eocdOffset + 12);
    const cdOffset = buffer.readUInt32LE(eocdOffset + 16);
    const cdEnd = Math.min(buffer.length, cdOffset + cdSize);

    let offset = cdOffset;
    for (let idx = 0; idx < totalEntries && offset + 46 <= cdEnd; idx += 1) {
        if (buffer.readUInt32LE(offset) !== 0x02014b50) break;

        const compressionMethod = buffer.readUInt16LE(offset + 10);
        const compressedSize = buffer.readUInt32LE(offset + 20);
        const fileNameLen = buffer.readUInt16LE(offset + 28);
        const extraLen = buffer.readUInt16LE(offset + 30);
        const commentLen = buffer.readUInt16LE(offset + 32);
        const localHeaderOffset = buffer.readUInt32LE(offset + 42);

        const entryName = buffer.toString('utf8', offset + 46, offset + 46 + fileNameLen);
        offset += 46 + fileNameLen + extraLen + commentLen;

        if (entryName !== targetName) continue;

        if (localHeaderOffset + 30 > buffer.length || buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
            throw new Error('Corrupted DOCX local file header.');
        }
        const localNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
        const localExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
        const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
        const dataEnd = dataStart + compressedSize;
        if (dataEnd > buffer.length) {
            throw new Error('Corrupted DOCX entry bounds.');
        }

        const compressed = buffer.subarray(dataStart, dataEnd);
        if (compressionMethod === 0) return compressed;
        if (compressionMethod === 8) return zlib.inflateRawSync(compressed);
        throw new Error(`Unsupported DOCX compression method: ${compressionMethod}`);
    }

    return null;
};

/**
 * Extracts plain text from a Word (.docx) buffer preserving paragraph breaks and bullet markers.
 */
const parseDocxBuffer = async (buffer) => {
    const xmlBuf = extractZipEntry(buffer, 'word/document.xml');
    if (!xmlBuf) {
        throw new Error('Invalid DOCX archive: word/document.xml not found.');
    }

    const xml = xmlBuf.toString('utf8');
    const paragraphs = xml.match(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g) || [];
    const lines = [];

    for (const p of paragraphs) {
        const isListItem = /<w:numPr\b/.test(p);
        // Convert inline breaks and tabs to delimiters before pulling <w:t> text runs
        const normalized = p
            .replace(/<w:br\b[^>]*\/>/g, '\n')
            .replace(/<w:tab\b[^>]*\/>/g, ' ');

        const chunks = [];
        const tokenRe = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>|(\n)/g;
        let m;
        while ((m = tokenRe.exec(normalized)) !== null) {
            if (m[2]) {
                chunks.push('\n');
            } else {
                chunks.push(decodeXmlEntities(m[1]));
            }
        }

        const joined = chunks.join('');
        const subLines = joined.split('\n').map((s) => s.trim()).filter(Boolean);
        for (let i = 0; i < subLines.length; i += 1) {
            const lineText = subLines[i];
            if (isListItem && i === 0 && !/^(?:[•●▪◦\-*]|\d+\.)\s+/.test(lineText)) {
                lines.push(`• ${lineText}`);
            } else {
                lines.push(lineText);
            }
        }
    }

    return { text: lines.join('\n') };
};

const {
    validateEntityName,
    validateOptionalEmail,
    validateOptionalPhone,
    validateOptionalUrl,
} = require('./inputValidation.util');

const PAGE_NOISE_PATTERNS = [
    /^--\s*\d+\s+of\s+\d+\s*--$/i,
    /^page\s+\d+(?:\s*(?:of|\/)\s*\d+)?$/i,
    /^\d+\s*(?:of|\/)\s*\d+$/i,
    /^[-_=•·—–]{3,}$/,
];

const isPageNoiseLine = (line = '') => {
    const trimmed = String(line || '').trim();
    if (!trimmed) return false;
    return PAGE_NOISE_PATTERNS.some((re) => re.test(trimmed));
};

const NON_NAME_HEADER_RE = /\b(resume|curriculum\s+vitae|cv|summary|profile|objective|skills?|experience|education|projects?|contact|portfolio|engineer|developer|manager|analyst|architect|designer|intern|student|specialist|consultant|lead|director|senior|junior|full[\s-]?stack|backend|frontend|devops|qa|data|software|product)\b/i;

const extractCandidateFullName = (rawText = '') => {
    const lines = String(rawText || '')
        .replace(/\f/g, '\n')
        .replace(/\r\n/g, '\n')
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l && !isPageNoiseLine(l))
        .slice(0, 6);

    for (const line of lines) {
        if (/@|https?:\/\/|linkedin\.com|github\.com|\d/i.test(line)) continue;
        // Handle "Jane Doe | Software Engineer" or "Jane Doe — Backend Developer"
        const primarySegment = line.split(/\s*[|•—–]\s*|\s+-\s+/)[0].trim();
        const tokens = primarySegment.split(/\s+/).filter(Boolean);
        if (tokens.length < 2 || tokens.length > 4) continue;
        if (!/^[\p{L}][\p{L}\s'.-]{2,59}$/u.test(primarySegment)) continue;
        if (NON_NAME_HEADER_RE.test(primarySegment)) continue;

        const check = validateEntityName(primarySegment, {
            label: 'Full Name',
            required: true,
            minLen: 2,
            maxLen: 120,
            requireLetter: true,
        });
        if (check.valid) return check.value;
    }
    return null;
};

/**
 * Extracts optional contact/personal info hints from raw CV text (for pre-filling empty profile fields).
 */
const extractPersonalInfoHints = (rawText = '') => {
    const text = String(rawText || '');
    const hints = {};

    const detectedName = extractCandidateFullName(text);
    if (detectedName) hints.name = detectedName;

    const emailMatch = text.match(/\b([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})\b/i);
    if (emailMatch) {
        const emailCheck = validateOptionalEmail(emailMatch[1].trim());
        if (emailCheck.valid && emailCheck.value) hints.email = emailCheck.value;
    }

    const phoneMatch = text.match(/(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,4}\)?[\s.-]?)\d{3,4}[\s.-]?\d{3,4}/);
    if (phoneMatch) {
        const phoneCheck = validateOptionalPhone(phoneMatch[0].trim());
        if (phoneCheck.valid && phoneCheck.value) hints.phone = phoneCheck.value;
    }

    const linkedinMatch = text.match(/(?:https?:\/\/)?(?:www\.)?linkedin\.com\/in\/[a-z0-9\-_%]+/i);
    if (linkedinMatch) {
        const raw = linkedinMatch[0].replace(/[.,;)]+$/, '');
        const normalized = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
        const urlCheck = validateOptionalUrl(normalized);
        if (urlCheck.valid && urlCheck.value) hints.linkedin = urlCheck.value;
    }

    const githubMatch = text.match(/(?:https?:\/\/)?(?:www\.)?github\.com\/[a-z0-9\-_]+/i);
    if (githubMatch) {
        const raw = githubMatch[0].replace(/[.,;)]+$/, '');
        const normalized = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
        const urlCheck = validateOptionalUrl(normalized);
        if (urlCheck.valid && urlCheck.value) hints.github = urlCheck.value;
    }

    return hints;
};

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

    const lines = String(rawText || '').replace(/\f/g, '\n').replace(/\r\n/g, '\n').split('\n');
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
        if (isPageNoiseLine(trimmed)) {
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
    parseDocxBuffer,
    parsePdfTextToCvData,
    extractPersonalInfoHints,
};
