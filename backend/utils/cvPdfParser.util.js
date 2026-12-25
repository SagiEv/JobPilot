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

const extractLinesFromDocxXml = (xml = '') => {
    const paragraphs = String(xml || '').match(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g) || [];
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

    return lines;
};

/**
 * Extracts plain text from a Word (.docx) buffer preserving paragraph breaks, bullet markers,
 * and header/footer contact blocks (word/header1..3.xml, word/footer1..3.xml).
 */
const parseDocxBuffer = async (buffer) => {
    const xmlBuf = extractZipEntry(buffer, 'word/document.xml');
    if (!xmlBuf) {
        throw new Error('Invalid DOCX archive: word/document.xml not found.');
    }

    const headerLines = [];
    for (const headerName of ['word/header1.xml', 'word/header2.xml', 'word/header3.xml']) {
        try {
            const hBuf = extractZipEntry(buffer, headerName);
            if (hBuf) headerLines.push(...extractLinesFromDocxXml(hBuf.toString('utf8')));
        } catch {
            // Optional header entry
        }
    }

    const bodyLines = extractLinesFromDocxXml(xmlBuf.toString('utf8'));

    const footerLines = [];
    for (const footerName of ['word/footer1.xml', 'word/footer2.xml', 'word/footer3.xml']) {
        try {
            const fBuf = extractZipEntry(buffer, footerName);
            if (fBuf) footerLines.push(...extractLinesFromDocxXml(fBuf.toString('utf8')));
        } catch {
            // Optional footer entry
        }
    }

    return { text: [...headerLines, ...bodyLines, ...footerLines].join('\n') };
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

const NON_NAME_HEADER_RE = /\b(resume|curriculum\s+vitae|cv|summary|profile|objective|skills?|expertise|experience|education|projects?|contact|portfolio|languages?|additional|engineer|developer|manager|analyst|architect|designer|intern|student|specialist|consultant|lead|director|senior|junior|full[\s-]?stack|backend|frontend|devops|qa|data|software|product)\b/i;

const INLINE_CONTACT_SUFFIX_RE = /\s+(?:phone|tel|mobile|cell|email|e-mail|linkedin|github|portfolio|website|address)\s*:.*$/i;

const cleanNameCandidateLine = (line = '') => {
    let candidate = String(line || '').trim();
    // Strip trailing inline contact labels (e.g. "OREN SAVICH   Phone: +972 50-9112342")
    candidate = candidate.replace(INLINE_CONTACT_SUFFIX_RE, '').trim();
    // Strip inline emails, URLs, or phone numbers appended to a banner line
    candidate = candidate
        .replace(/\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/gi, '')
        .replace(/(?:https?:\/\/|www\.)\S+/gi, '')
        .replace(/(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,4}\)?[\s.-]?)\d{3,4}[\s.-]?\d{3,4}/g, '')
        .trim();
    // Handle "Jane Doe | Software Engineer" or "Jane Doe — Backend Developer"
    return candidate.split(/\s*[|•—–]\s*|\s+-\s+/)[0].replace(/[,:;|]+$/, '').trim();
};

const isValidCandidateName = (primarySegment = '') => {
    if (!primarySegment) return null;
    if (/@|https?:\/\/|linkedin\.com|github\.com|\d/i.test(primarySegment)) return null;
    const tokens = primarySegment.split(/\s+/).filter(Boolean);
    if (tokens.length < 2 || tokens.length > 4) return null;
    if (!/^[\p{L}][\p{L}\s'.-]{2,59}$/u.test(primarySegment)) return null;
    if (NON_NAME_HEADER_RE.test(primarySegment)) return null;

    const check = validateEntityName(primarySegment, {
        label: 'Full Name',
        required: true,
        minLen: 2,
        maxLen: 120,
        requireLetter: true,
    });
    return check.valid ? check.value : null;
};

const extractCandidateFullName = (rawText = '') => {
    const allLines = String(rawText || '')
        .replace(/\f/g, '\n')
        .replace(/\r\n/g, '\n')
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l && !isPageNoiseLine(l));

    // Check top lines first, then trailing lines (floating PDF header boxes can be emitted last)
    const candidateLines = [
        ...allLines.slice(0, 12),
        ...(allLines.length > 12 ? allLines.slice(-6) : []),
    ];

    for (const line of candidateLines) {
        if (/^(?:phone|tel|mobile|email|e-mail|linkedin|github|portfolio|website|address)\s*:/i.test(line)) {
            continue;
        }
        const primarySegment = cleanNameCandidateLine(line);
        const valid = isValidCandidateName(primarySegment);
        if (valid) return valid;
    }
    return null;
};

/**
 * Extracts optional contact/personal info hints from raw CV text & optional PDF link annotations.
 */
const extractPersonalInfoHints = (rawText = '', extraLinks = []) => {
    const text = String(rawText || '');
    const linkBlob = Array.isArray(extraLinks) && extraLinks.length > 0
        ? `\n${extraLinks.filter(Boolean).join('\n')}`
        : '';
    const combinedText = `${text}${linkBlob}`;
    const hints = {};

    const detectedName = extractCandidateFullName(text);
    if (detectedName) hints.name = detectedName;

    // Normalize minor PDF span spaces around "@" before matching emails
    const emailSearchText = combinedText.replace(/([a-z0-9._%+-])\s*@\s*([a-z0-9.-]+\.[a-z]{2,})/gi, '$1@$2');
    const emailMatch = emailSearchText.match(/\b([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})\b/i);
    if (emailMatch) {
        const emailCheck = validateOptionalEmail(emailMatch[1].trim());
        if (emailCheck.valid && emailCheck.value) hints.email = emailCheck.value;
    }

    // Prefer explicitly labeled phone numbers (e.g. "Phone: +972 50-9112342"), then fallback to general scan
    const labeledPhoneMatch = text.match(/(?:phone|tel|mobile|cell)\s*[:\-]?\s*([+\d][\d\s().\-]{6,22}\d)/i);
    const phoneCandidate = labeledPhoneMatch?.[1]
        || text.match(/(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,4}\)?[\s.-]?)\d{3,4}[\s.-]?\d{3,4}/)?.[0];
    if (phoneCandidate) {
        const phoneCheck = validateOptionalPhone(phoneCandidate.trim());
        if (phoneCheck.valid && phoneCheck.value) hints.phone = phoneCheck.value;
    }

    const compactUrls = combinedText.replace(/(linkedin\.com|github\.com)\s*\/\s*/gi, '$1/');
    const linkedinMatch = compactUrls.match(/(?:https?:\/\/)?(?:www\.)?linkedin\.com\/in\/[a-z0-9\-_%]+/i);
    if (linkedinMatch) {
        const raw = linkedinMatch[0].replace(/[.,;)]+$/, '');
        const normalized = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
        const urlCheck = validateOptionalUrl(normalized);
        if (urlCheck.valid && urlCheck.value) hints.linkedin = urlCheck.value;
    }

    const githubMatch = compactUrls.match(/(?:https?:\/\/)?(?:www\.)?github\.com\/[a-z0-9\-_]+/i);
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
            const textResult = await parser.getText();
            let links = [];
            if (typeof parser.getLinks === 'function') {
                try {
                    const linkRes = await parser.getLinks();
                    const rawLinks = Array.isArray(linkRes)
                        ? linkRes
                        : Array.isArray(linkRes?.links)
                            ? linkRes.links
                            : Array.isArray(linkRes?.pages)
                                ? linkRes.pages.flatMap((p) => p?.links || [])
                                : [];
                    links = rawLinks
                        .map((item) => (typeof item === 'string' ? item : item?.url || item?.href || ''))
                        .filter(Boolean);
                } catch {
                    // Best-effort link extraction
                }
            }
            return { ...(textResult || {}), links };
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
    { key: 'technicalSkills', re: /^(?:technical\s+skills|skills|core\s+(?:skills|competencies|expertise)|areas?\s+of\s+expertise|expertise|technologies|tech\s+stack|technical\s+proficiencies|proficiencies|competencies|skills\s*(?:&|and)\s*(?:technologies|expertise)|tools\s*(?:&|and)\s*technologies)\s*:?$/i },
    { key: 'experience', re: /^(?:work\s+|professional\s+|relevant\s+)?(?:experience|employment(?:\s+history)?|career\s+history)\s*:?$/i },
    { key: 'projects', re: /^(?:key\s+|selected\s+|personal\s+|notable\s+|technical\s+)?projects\s*:?$/i },
    { key: 'education', re: /^(?:education|academic\s+background|education\s*(?:&|and)\s*training)\s*:?$/i },
    { key: 'additionalInformation', re: /^(?:additional\s+info(?:rmation)?|certifications?|languages?|awards?|honors?|volunteering|military\s+service|army\s+service|publications?|interests?)\s*:?$/i },
];

const ENTRY_HEADING_SECTIONS = new Set(['experience', 'education', 'projects']);
const INLINE_DATE_RANGE_RE = /\b(?:\d{1,2}\/)?(?:19|20)\d{2}\s*(?:[–—\-]|\bto\b)\s*(?:(?:\d{1,2}\/)?(?:19|20)\d{2}|present|current|now|ongoing)\b/i;
const YEAR_IN_PARENS_RE = /\((?:[A-Za-z]+\.?\s+)?(?:19|20)\d{2}(?:\s*(?:[–—\-]|\bto\b)\s*(?:[A-Za-z]+\.?\s+)?(?:(?:19|20)\d{2}|present|current|now))?\)/i;
const BULLET_LINE_RE = /^(?:[•●▪◦\-*]|\d+\.)\s+(.+)$/;

const looksLikeEntryHeading = (line, nextNonEmptyLine, prevWasBulletOrStart) => {
    if (!line || line.length > 140) return false;
    if (INLINE_DATE_RANGE_RE.test(line) || YEAR_IN_PARENS_RE.test(line)) return true;
    if (prevWasBulletOrStart && nextNonEmptyLine && BULLET_LINE_RE.test(nextNonEmptyLine) && !/[!?]$/.test(line)) {
        return true;
    }
    return false;
};

const linesToQuillHtml = (lines = [], sectionKey = null) => {
    const html = [];
    let bullets = [];
    const autoBoldHeadings = ENTRY_HEADING_SECTIONS.has(sectionKey);

    const flushBullets = () => {
        if (bullets.length > 0) {
            html.push(`<ul>${bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}</ul>`);
            bullets = [];
        }
    };

    const trimmedLines = lines.map((l) => String(l || '').trim());
    let prevWasBulletOrStart = true;

    for (let i = 0; i < trimmedLines.length; i += 1) {
        const line = trimmedLines[i];
        if (!line) {
            flushBullets();
            continue;
        }
        const bulletMatch = line.match(BULLET_LINE_RE);
        if (bulletMatch) {
            bullets.push(bulletMatch[1].trim());
            prevWasBulletOrStart = true;
        } else {
            flushBullets();
            let nextNonEmpty = '';
            for (let j = i + 1; j < trimmedLines.length; j += 1) {
                if (trimmedLines[j]) {
                    nextNonEmpty = trimmedLines[j];
                    break;
                }
            }
            if (autoBoldHeadings && looksLikeEntryHeading(line, nextNonEmpty, prevWasBulletOrStart)) {
                html.push(`<p><strong>${escapeHtml(line)}</strong></p>`);
            } else {
                html.push(`<p>${escapeHtml(line)}</p>`);
            }
            prevWasBulletOrStart = false;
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
        cvData[key] = linesToQuillHtml(buckets[key], key);
    }

    return cvData;
};

module.exports = {
    parsePdfBuffer,
    parseDocxBuffer,
    parsePdfTextToCvData,
    extractPersonalInfoHints,
};
