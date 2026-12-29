'use strict';

const crypto = require('crypto');

const NAMED_ENTITIES = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
    rsquo: '’',
    lsquo: '‘',
    rdquo: '”',
    ldquo: '“',
    ndash: '–',
    mdash: '—',
    hellip: '…',
};

const decodeHtmlEntities = (str = '') =>
    String(str || '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity) => {
        const lower = entity.toLowerCase();
        if (NAMED_ENTITIES[lower] !== undefined) {
            return NAMED_ENTITIES[lower];
        }
        if (lower.startsWith('#x')) {
            const code = parseInt(lower.slice(2), 16);
            return Number.isFinite(code) ? String.fromCodePoint(code) : match;
        }
        if (lower.startsWith('#')) {
            const code = parseInt(lower.slice(1), 10);
            return Number.isFinite(code) ? String.fromCodePoint(code) : match;
        }
        return match;
    });

const htmlToMultilineText = (html = '') => {
    if (!html) return '';
    const cleaned = String(html)
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<br\s*\/?>[ \t]*\r?\n?/gi, '\n')
        .replace(/<\/(p|div|li|tr)>/gi, '\n')
        .replace(/<[^>]+>/g, ' ');

    const decoded = decodeHtmlEntities(cleaned);
    return decoded
        .split('\n')
        .map((line) => line.replace(/[ \t\r]+/g, ' ').trim())
        .filter((line) => line.length > 0)
        .join('\n')
        .trim();
};

const htmlToSingleLine = (html = '') =>
    htmlToMultilineText(html).replace(/\s*\n+\s*/g, ' ').trim();

const extractTableLabelCellValue = (blockHtml, labelPattern) => {
    const regex = new RegExp(
        `<td[^>]*>[\\s\\S]*?${labelPattern}[\\s\\S]*?<\\/td>\\s*<td[^>]*>([\\s\\S]*?)<\\/td>`,
        'i'
    );
    const match = blockHtml.match(regex);
    return match ? htmlToMultilineText(match[1]) : '';
};

const extractExternalId = (blockHtml, fallbackSeed) => {
    const idMatch =
        blockHtml.match(/(?:new_answer|row_new_answer|show_answer|edit_me)_(\d+)/i) ||
        blockHtml.match(/\/interview\/newanswer\/Id\/(\d+)/i);
    if (idMatch) return idMatch[1];

    return crypto.createHash('sha1').update(String(fallbackSeed || '')).digest('hex').slice(0, 12);
};

const extractAnswers = (blockHtml, externalId) => {
    if (!externalId) return [];
    const answers = [];
    const re = new RegExp(
        `<tr[^>]*class=["'][^"']*row_show_answer_${externalId}[^"']*["'][^>]*>([\\s\\S]*?)<\\/tr>`,
        'gi'
    );
    let m;
    while ((m = re.exec(blockHtml)) !== null) {
        const text = htmlToMultilineText(m[1]);
        if (text && !/^הוסף תשובה$/i.test(text)) {
            answers.push(text);
        }
    }
    return answers;
};

const parseInterviewBlock = (blockHtml, { companyDisplay = '', pageUrl = '' } = {}) => {
    // Header cell contains: ראיון לתפקיד <a ...>ROLE</a> <span>MONTH YEAR</span> <span ...>DD.MM.YYYY</span>
    const roleMatch = blockHtml.match(/ראיון\s+לתפקיד\s*<a[^>]*>([\s\S]*?)<\/a>/i);
    const role = roleMatch ? htmlToSingleLine(roleMatch[1]) : '';

    // Capture spans inside the first <tr>
    const firstRowMatch = blockHtml.match(/<tr[^>]*>([\s\S]*?)<\/tr>/i);
    let interviewDate = '';
    let postedDate = '';
    if (firstRowMatch) {
        const spans = [...firstRowMatch[1].matchAll(/<span[^>]*>([\s\S]*?)<\/span>/gi)]
            .map((m) => htmlToSingleLine(m[1]))
            .filter(Boolean);
        for (const sp of spans) {
            if (/^\d{1,2}\.\d{1,2}\.\d{4}$/.test(sp)) {
                postedDate = sp;
            } else if (!interviewDate) {
                interviewDate = sp;
            }
        }
    }

    const processDetails = extractTableLabelCellValue(blockHtml, 'פרטים\\s+כלליים\\s+לגבי\\s+התהליך');
    const questions = extractTableLabelCellValue(blockHtml, 'שאלות\\s+מתוך\\s+הראיון');

    if (!role && !processDetails && !questions) {
        return null;
    }

    const externalId = extractExternalId(blockHtml, `${companyDisplay}|${role}|${postedDate}|${questions.slice(0, 60)}`);
    const answers = extractAnswers(blockHtml, externalId);

    return {
        source: 'theworker',
        externalId,
        companyDisplay,
        role: role || 'General / Unspecified Role',
        interviewDate: interviewDate || null,
        postedDate: postedDate || null,
        processDetails,
        questions,
        answers,
        sourceUrl: pageUrl,
    };
};

const extractPageLinks = (html = '') => {
    const pageNums = new Set();
    const matches = String(html || '').matchAll(/\/page\/(\d+)/g);
    for (const m of matches) {
        const num = Number(m[1]);
        if (Number.isInteger(num) && num >= 1 && num <= 500) {
            pageNums.add(num);
        }
    }
    return Array.from(pageNums).sort((a, b) => a - b);
};

/**
 * Parse a single TheWorker `/company/interviews/...` HTML page.
 */
const parseTheWorkerInterviewsPage = (html = '', { companyDisplay = '', pageUrl = '' } = {}) => {
    const rawHtml = String(html || '');
    const pageLinks = extractPageLinks(rawHtml);
    const maxPageLink = pageLinks.length > 0 ? pageLinks[pageLinks.length - 1] : 1;

    const parts = rawHtml.split(/<table\b[^>]*class=["'][^"']*container-interview[^"']*["'][^>]*>/i);
    if (parts.length <= 1) {
        return { items: [], blockCount: 0, pageLinks, maxPageLink };
    }

    const items = [];
    for (let i = 1; i < parts.length; i += 1) {
        const chunk = parts[i];
        const tableEndIdx = chunk.search(/<\/table>/i);
        const blockHtml = tableEndIdx !== -1 ? chunk.slice(0, tableEndIdx) : chunk;
        const parsed = parseInterviewBlock(blockHtml, { companyDisplay, pageUrl });
        if (parsed) {
            items.push(parsed);
        }
    }

    return {
        items,
        blockCount: parts.length - 1,
        pageLinks,
        maxPageLink,
    };
};

module.exports = {
    decodeHtmlEntities,
    htmlToMultilineText,
    htmlToSingleLine,
    extractPageLinks,
    parseTheWorkerInterviewsPage,
};
