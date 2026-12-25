const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');

// ── Margins matching original Puppeteer (10mm ≈ 28pt) ───────────────────────
const MARGIN = { top: 28, bottom: 28, left: 28, right: 28 };

const COLORS = { heading: '#2c3e50', body: '#333333', contact: '#555555', line: '#eeeeee' };

// Base font sizes matching the Puppeteer CSS (browser 16px base)
const BASE = { name: 24, section: 14, body: 10, contact: 9 };

// ── Unicode / Hebrew TTF font resolution for PDFKit ─────────────────────────
const NON_WINANSI_RE = /[^\x00-\xFF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026]/;
const HEBREW_RE = /[\u0590-\u05FF]/;

const UNICODE_FONT_CANDIDATES = [
    // Optional bundled project fonts
    {
        regular: path.join(__dirname, '..', 'assets', 'fonts', 'NotoSansHebrew-Regular.ttf'),
        bold: path.join(__dirname, '..', 'assets', 'fonts', 'NotoSansHebrew-Bold.ttf'),
    },
    // Windows Arial (full Latin + Hebrew + Arabic + Cyrillic coverage)
    {
        regular: 'C:\\Windows\\Fonts\\arial.ttf',
        bold: 'C:\\Windows\\Fonts\\arialbd.ttf',
        italic: 'C:\\Windows\\Fonts\\ariali.ttf',
        boldItalic: 'C:\\Windows\\Fonts\\arialbi.ttf',
    },
    // Linux (Ubuntu / Oracle Cloud) DejaVu Sans (full Latin + Hebrew coverage)
    {
        regular: '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
        bold: '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
        italic: '/usr/share/fonts/truetype/dejavu/DejaVuSans-Oblique.ttf',
        boldItalic: '/usr/share/fonts/truetype/dejavu/DejaVuSans-BoldOblique.ttf',
    },
    // Linux Liberation Sans / FreeSans fallbacks
    {
        regular: '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
        bold: '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
        italic: '/usr/share/fonts/truetype/liberation/LiberationSans-Italic.ttf',
        boldItalic: '/usr/share/fonts/truetype/liberation/LiberationSans-BoldItalic.ttf',
    },
    {
        regular: '/usr/share/fonts/truetype/freefont/FreeSans.ttf',
        bold: '/usr/share/fonts/truetype/freefont/FreeSansBold.ttf',
        italic: '/usr/share/fonts/truetype/freefont/FreeSansOblique.ttf',
        boldItalic: '/usr/share/fonts/truetype/freefont/FreeSansBoldOblique.ttf',
    },
    // macOS Arial
    {
        regular: '/System/Library/Fonts/Supplemental/Arial.ttf',
        bold: '/System/Library/Fonts/Supplemental/Arial Bold.ttf',
        italic: '/System/Library/Fonts/Supplemental/Arial Italic.ttf',
        boldItalic: '/System/Library/Fonts/Supplemental/Arial Bold Italic.ttf',
    },
];

let cachedUnicodeFont = undefined;

function resolveUnicodeFontFamily() {
    if (cachedUnicodeFont !== undefined) return cachedUnicodeFont;
    for (const cand of UNICODE_FONT_CANDIDATES) {
        if (cand.regular && fs.existsSync(cand.regular)) {
            cachedUnicodeFont = {
                regular: cand.regular,
                bold: cand.bold && fs.existsSync(cand.bold) ? cand.bold : cand.regular,
                italic: cand.italic && fs.existsSync(cand.italic) ? cand.italic : cand.regular,
                boldItalic: cand.boldItalic && fs.existsSync(cand.boldItalic)
                    ? cand.boldItalic
                    : (cand.bold && fs.existsSync(cand.bold) ? cand.bold : cand.regular),
            };
            return cachedUnicodeFont;
        }
    }
    cachedUnicodeFont = null;
    return null;
}

function needsUnicodeFont(personalInfo, sections) {
    const infoText = [
        personalInfo?.name,
        personalInfo?.email,
        personalInfo?.phone,
        personalInfo?.linkedin,
        personalInfo?.github,
    ].filter(Boolean).join(' ');
    if (NON_WINANSI_RE.test(infoText)) return true;

    for (const sec of sections || []) {
        for (const b of sec.blocks || []) {
            for (const r of b.runs || []) {
                if (NON_WINANSI_RE.test(r.text || '')) return true;
            }
        }
    }
    return false;
}

/**
 * Visually reorders contiguous Hebrew runs for PDFKit's LTR glyph renderer so inline
 * Hebrew phrases (e.g. `(פלס"ר שריון)`) read right-to-left instead of backwards.
 */
function shapeTextForPdfKit(text = '') {
    const str = String(text || '');
    if (!HEBREW_RE.test(str)) return str;
    return str.replace(/[\u0590-\u05FF]+(?:[\s"'״׳\-]+[\u0590-\u05FF]+)*/g, (segment) =>
        [...segment].reverse().join('')
    );
}

// ── HTML → structured blocks ────────────────────────────────────────────────

function getFont(bold, italic, unicodeFonts = null) {
    if (unicodeFonts) {
        if (bold && italic) return unicodeFonts.boldItalic;
        if (bold) return unicodeFonts.bold;
        if (italic) return unicodeFonts.italic;
        return unicodeFonts.regular;
    }
    if (bold && italic) return 'Helvetica-BoldOblique';
    if (bold) return 'Helvetica-Bold';
    if (italic) return 'Helvetica-Oblique';
    return 'Helvetica';
}

function decode(s) {
    return s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ');
}

/** Parse inline HTML into runs: [{ text, bold, italic, underline }] */
function parseRuns(html) {
    const runs = [];
    let bold = false, italic = false, underline = false;
    for (const tok of html.split(/(<[^>]+>)/)) {
        if (/^<(strong|b)>$/i.test(tok)) { bold = true; continue; }
        if (/^<\/(strong|b)>$/i.test(tok)) { bold = false; continue; }
        if (/^<(em|i)>$/i.test(tok)) { italic = true; continue; }
        if (/^<\/(em|i)>$/i.test(tok)) { italic = false; continue; }
        if (/^<u>$/i.test(tok)) { underline = true; continue; }
        if (/^<\/u>$/i.test(tok)) { underline = false; continue; }
        if (/^<[^>]+>$/.test(tok)) continue;
        const t = decode(tok);
        if (t) runs.push({ text: t, bold, italic, underline });
    }
    return runs;
}

/** Parse full HTML into blocks: [{ type:'p'|'li', bullet, runs }] */
function parseHtml(html) {
    if (!html) return [];
    const blocks = [];
    let listType = null, idx = 0;

    // Normalise: split on block boundaries
    const raw = html.replace(/<br\s*\/?>/gi, '\n');
    const parts = raw.split(/(<\/?(?:p|ul|ol|li)[^>]*>)/i);

    let collecting = false;
    let buf = '';

    const flush = (type, bullet) => {
        if (!buf.trim()) { buf = ''; return; }
        blocks.push({ type, bullet: bullet || '', runs: parseRuns(buf.trim()) });
        buf = '';
    };

    for (const p of parts) {
        const lower = p.toLowerCase().trim();
        if (lower === '<ul>') { listType = 'ul'; idx = 0; continue; }
        if (lower === '<ol>') { listType = 'ol'; idx = 0; continue; }
        if (lower === '</ul>' || lower === '</ol>') { listType = null; continue; }
        if (/<p[^>]*>/i.test(lower)) { collecting = true; buf = ''; continue; }
        if (lower === '</p>') { flush('p'); collecting = false; continue; }
        if (lower === '<li>') { collecting = true; idx++; buf = ''; continue; }
        if (lower === '</li>') {
            flush('li', listType === 'ol' ? `${idx}. ` : '• ');
            collecting = false; continue;
        }
        if (collecting || !/</.test(p)) buf += p;
    }
    if (buf.trim()) flush('p');
    return blocks;
}

// ── Render helpers ──────────────────────────────────────────────────────────

function renderRuns(doc, runs, fontSize, startX, width, unicodeFonts = null) {
    if (!runs.length) { doc.text(''); return; }
    for (let i = 0; i < runs.length; i++) {
        const r = runs[i];
        const last = i === runs.length - 1;
        doc.font(getFont(r.bold, r.italic, unicodeFonts)).fontSize(fontSize);
        const opts = { continued: !last, underline: !!r.underline };
        const renderedText = unicodeFonts ? shapeTextForPdfKit(r.text) : r.text;
        if (i === 0 && startX !== undefined) {
            doc.text(renderedText, startX, doc.y, { ...opts, width });
        } else {
            doc.text(renderedText, opts);
        }
    }
}

function renderBlocks(doc, blocks, fontSize, unicodeFonts = null) {
    for (const b of blocks) {
        if (b.type === 'li') {
            const indent = 12;
            const bulletX = MARGIN.left + indent;
            const savedY = doc.y;

            // Measure bullet width to know where text starts
            doc.font(getFont(false, false, unicodeFonts)).fontSize(fontSize);
            const bulletW = doc.widthOfString(b.bullet);

            // Render bullet (no line break, stays on same line)
            doc.text(b.bullet, bulletX, savedY, { lineBreak: false });

            // Render content in a column that starts after the bullet
            const textX = bulletX + bulletW;
            const textW = doc.page.width - MARGIN.right - textX;
            doc.y = savedY;
            renderRuns(doc, b.runs, fontSize, textX, textW, unicodeFonts);
            doc.x = MARGIN.left; // reset X so next block isn't indented
        } else {
            renderRuns(doc, b.runs, fontSize, undefined, undefined, unicodeFonts);
        }
    }
}

// ── Build section list ──────────────────────────────────────────────────────

const { sanitizeSectionOrder } = require('../utils/cvInputGuard.util');

const MIDDLE_SECTION_META = {
    technicalSkills: { title: 'Technical Skills', key: 'technicalSkills' },
    education: { title: 'Education', key: 'education' },
    projects: { title: 'Projects', key: 'projects' },
    experience: { title: 'Experience', key: 'experience' },
};

function buildSections(cvData) {
    const orderedMiddle = sanitizeSectionOrder(cvData?.sectionOrder).map((key) => ({
        title: MIDDLE_SECTION_META[key].title,
        html: cvData?.[key],
    }));

    return [
        { title: 'Summary', html: cvData?.summary },
        ...orderedMiddle,
        { title: 'Additional Information', html: cvData?.additionalInformation },
    ].map(s => ({ ...s, blocks: parseHtml(s.html) })).filter(s => s.blocks.length);
}

// ── Render full CV into a PDFDocument ───────────────────────────────────────

function renderCV(doc, personalInfo, sections, scale, unicodeFonts = null) {
    const fs = {
        name: BASE.name * scale,
        section: BASE.section * scale,
        body: BASE.body * scale,
        contact: BASE.contact * scale,
    };

    const nameText = personalInfo?.name || 'Curriculum Vitae';
    // ── Name
    doc.font(getFont(true, false, unicodeFonts)).fontSize(fs.name).fillColor('#111111')
        .text(unicodeFonts ? shapeTextForPdfKit(nameText) : nameText, { align: 'center' });
    doc.moveDown(0.15);

    // ── Contact
    const parts = [personalInfo?.phone, personalInfo?.email,
        personalInfo?.linkedin, personalInfo?.github].filter(Boolean);
    if (parts.length) {
        const contactLine = parts.join('  |  ');
        doc.font(getFont(false, false, unicodeFonts)).fontSize(fs.contact).fillColor(COLORS.contact)
            .text(unicodeFonts ? shapeTextForPdfKit(contactLine) : contactLine, { align: 'center' });
    }
    doc.moveDown(0.4);

    // ── Sections
    for (let i = 0; i < sections.length; i++) {
        const sec = sections[i];
        doc.font(getFont(true, false, unicodeFonts)).fontSize(fs.section).fillColor(COLORS.heading)
            .text(sec.title);

        const ly = doc.y + 1;
        doc.strokeColor(COLORS.line).lineWidth(0.5)
            .moveTo(MARGIN.left, ly).lineTo(doc.page.width - MARGIN.right, ly).stroke();
        doc.moveDown(0.2);

        doc.fillColor(COLORS.body);
        renderBlocks(doc, sec.blocks, fs.body, unicodeFonts);
        if (i < sections.length - 1) {
            doc.moveDown(0.35);
        }
    }
}

// ── Reflow-aware binary search for maximum readable single-page A4 scale ────
// Shrinking font size reduces both line height AND horizontal text wrapping
// (quadratic height drop). Binary searching actual PDFKit layout passes finds
// the largest scale that fits 1 page (~95-99% fill) instead of over-shrinking.

function measureClassicLayout(personalInfo, sections, scale, unicodeFonts = null) {
    const m = new PDFDocument({ size: 'A4', margins: MARGIN, bufferPages: true });
    m.on('data', () => {});
    renderCV(m, personalInfo, sections, scale, unicodeFonts);
    const pages = m.bufferedPageRange().count;
    const usable = m.page.height - MARGIN.top - MARGIN.bottom;
    const used = pages === 1
        ? (m.y - MARGIN.top)
        : (pages - 1) * usable + (m.y - MARGIN.top);
    const fits = pages === 1 && m.y <= m.page.height - MARGIN.bottom;
    m.end();
    return { fits, pages, used, usable };
}

function findOptimalClassicPdfScale(personalInfo, sections, unicodeFonts = null, {
    minScale = 0.65,
    maxScale = 1.0,
    iterations = 10,
    safetyMargin = 0.005,
} = {}) {
    if (measureClassicLayout(personalInfo, sections, maxScale, unicodeFonts).fits) {
        return maxScale;
    }
    if (!measureClassicLayout(personalInfo, sections, minScale, unicodeFonts).fits) {
        return minScale;
    }

    let low = minScale;
    let high = maxScale;
    let best = minScale;

    for (let i = 0; i < iterations; i++) {
        const mid = (low + high) / 2;
        if (measureClassicLayout(personalInfo, sections, mid, unicodeFonts).fits) {
            best = mid;
            low = mid;
        } else {
            high = mid;
        }
    }

    const candidate = Math.max(minScale, Number((best - safetyMargin).toFixed(4)));
    return measureClassicLayout(personalInfo, sections, candidate, unicodeFonts).fits
        ? candidate
        : best;
}

// ── Main entry (reflow-aware scale solver → render) ─────────────────────────

const generateCvPdf = (personalInfo, cvData) => {
    return new Promise((resolve, reject) => {
        try {
            const sections = buildSections(cvData);
            const unicodeFonts = needsUnicodeFont(personalInfo, sections)
                ? resolveUnicodeFontFamily()
                : null;

            const scale = findOptimalClassicPdfScale(personalInfo, sections, unicodeFonts);

            // Render final PDF at optimal single-page scale
            const doc = new PDFDocument({
                size: 'A4', margins: MARGIN, bufferPages: true,
                info: { Title: `${personalInfo?.name || 'CV'} — CV`, Author: personalInfo?.name || 'JobPilot' },
            });
            const chunks = [];
            doc.on('data', c => chunks.push(c));
            doc.on('end', () => resolve(Buffer.concat(chunks)));
            doc.on('error', reject);

            renderCV(doc, personalInfo, sections, scale, unicodeFonts);
            doc.end();
        } catch (err) { reject(err); }
    });
};

module.exports = {
    generateCvPdf,
    shapeTextForPdfKit,
    findOptimalClassicPdfScale,
    measureClassicLayout,
    buildSections,
};