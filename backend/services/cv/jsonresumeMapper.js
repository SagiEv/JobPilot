'use strict';

/**
 * jsonresume-mapper.js
 *
 * Adapter: converts the JobPilot internal data shape { personalInfo, cvData }
 * into a valid JSON Resume schema object compatible with all 6 themes.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Generic HTML helpers
// ─────────────────────────────────────────────────────────────────────────────

function stripHtml(html) {
    if (!html) return '';
    return String(html)
        .replace(/<br\s*\/?>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;|&apos;/g, "'")
        .replace(/\s{2,}/g, ' ')
        .trim();
}

/** Extract text from every <li>...</li> */
function parseListItems(html) {
    if (!html) return [];
    const items = [];
    const re = /<li[^>]*>([\s\S]*?)<\/li>/gi;
    let m;
    while ((m = re.exec(html)) !== null) {
        const text = stripHtml(m[1]).trim();
        if (text) items.push(text);
    }
    return items;
}

// ─────────────────────────────────────────────────────────────────────────────
// Date helpers
// ─────────────────────────────────────────────────────────────────────────────

const MONTH_MAP = {
    jan: '01', january: '01',
    feb: '02', february: '02',
    mar: '03', march: '03',
    apr: '04', april: '04',
    may: '05',
    jun: '06', june: '06',
    jul: '07', july: '07',
    aug: '08', august: '08',
    sep: '09', sept: '09', september: '09',
    oct: '10', october: '10',
    nov: '11', november: '11',
    dec: '12', december: '12',
};

function normaliseDate(s) {
    s = String(s || '').trim();
    if (!s || /^(present|current|now|ongoing)$/i.test(s)) return '';
    const numMatch = s.match(/^(\d{1,2})\/(\d{4})$/);
    if (numMatch) return `${numMatch[2]}-${numMatch[1].padStart(2, '0')}`;
    const wordMatch = s.match(/^([A-Za-z]+)\.?\s+(\d{4})$/);
    if (wordMatch) {
        const mm = MONTH_MAP[wordMatch[1].toLowerCase()] || '01';
        return `${wordMatch[2]}-${mm}`;
    }
    const yearMatch = s.match(/^(\d{4})$/);
    if (yearMatch) return yearMatch[1];
    return s;
}

function parseDateRange(dateStr) {
    const cleaned = String(dateStr || '').replace(/\.$/, '').trim();
    const parts = cleaned.split(/\s*(?:[–—\-]|\bto\b)\s*/i).filter(Boolean);
    return {
        start: parts[0] ? normaliseDate(parts[0]) : '',
        end: parts[1] ? normaliseDate(parts[1]) : '',
    };
}

const INLINE_DATE_PART = '(?:\\d{1,2}\\/(?:19|20)\\d{2}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\\.?\\s+(?:19|20)\\d{2}|(?:19|20)\\d{2})';
const INLINE_DATE_END = `(?:${INLINE_DATE_PART}|Present|Current|Now|Ongoing)`;
const INLINE_DATE_RANGE_RE = new RegExp(`(?:[–—\\-|•,]\\s*)?(${INLINE_DATE_PART})\\s*(?:[–—\\-]|\\bto\\b)\\s*(${INLINE_DATE_END})\\.?\\s*$`, 'i');

function extractTrailingInlineDateRange(raw = '') {
    const text = String(raw || '').trim();
    const match = text.match(INLINE_DATE_RANGE_RE);
    if (!match) return null;
    const stripped = text.slice(0, match.index).replace(/[\s–—\-|•,]+$/, '').trim();
    return {
        text: stripped,
        start: normaliseDate(match[1]),
        end: normaliseDate(match[2]),
    };
}

/**
 * Fallback splitter when a section has plain <p> + <ul>/<ol> HTML with no <strong>/<b> headings.
 * Groups consecutive header/subtitle <p> blocks with their following bullet list into synthetic parts.
 */
function splitPlainHtmlIntoParts(html) {
    const tokens = [];
    const blockRe = /<(p|ul|ol)\b[^>]*>[\s\S]*?<\/\1>/gi;
    let m;
    while ((m = blockRe.exec(String(html || ''))) !== null) {
        const tag = m[1].toLowerCase();
        const plain = stripHtml(m[0]).trim();
        if (!plain) continue;
        tokens.push({ tag, html: m[0], plain });
    }
    if (tokens.length === 0) return [];

    const parts = [];
    let current = [];

    const flush = () => {
        if (current.length > 0) {
            parts.push(current.map((t) => t.html).join(''));
            current = [];
        }
    };

    for (let i = 0; i < tokens.length; i += 1) {
        const tok = tokens[i];
        if (tok.tag === 'ul' || tok.tag === 'ol') {
            current.push(tok);
            flush();
            continue;
        }
        // tok is <p>
        const hasInlineDate = Boolean(
            INLINE_DATE_RANGE_RE.test(tok.plain) ||
            /\((?:[A-Za-z]+\.?\s+)?(?:19|20)\d{2}/.test(tok.plain)
        );
        if (current.length === 0) {
            current.push(tok);
        } else if (hasInlineDate) {
            flush();
            current.push(tok);
        } else if (
            current.length === 1 &&
            tokens[i + 1] &&
            (tokens[i + 1].tag === 'ul' || tokens[i + 1].tag === 'ol') &&
            tok.plain.length <= 100
        ) {
            // Second line is role/subtitle right above a bullet list (e.g. Company + Role/Location + bullets)
            current.push(tok);
        } else if (current.every((c) => c.tag === 'p') && !tokens[i + 1]) {
            flush();
            current.push(tok);
        } else {
            flush();
            current.push(tok);
        }
    }
    flush();
    return parts;
}

// ─────────────────────────────────────────────────────────────────────────────
// Section parsers
// ─────────────────────────────────────────────────────────────────────────────

function parseSkills(html) {
    if (!html) return [];

    const paragraphs = String(html)
        .split(/<\/p>|<\/li>|<br\s*\/?>|\n/gi)
        .map((p) => stripHtml(p).trim())
        .filter(Boolean);

    const catLineRe = /^([A-Z][A-Za-z0-9\s&\/+\-.]+?)\s*:\s*(.+)$/;
    const fromParagraphs = [];
    for (const line of paragraphs) {
        const m = line.match(catLineRe);
        if (!m) continue;
        if (/^(GPA|GitHub|https?|www)/i.test(m[1])) continue;
        const name = m[1].trim();
        const keywords = m[2].split(',').map((k) => k.trim()).filter(Boolean);
        if (keywords.length) fromParagraphs.push({ name, level: '', keywords });
    }
    if (fromParagraphs.length > 0) return fromParagraphs;

    // Single-blob fallback
    const text = stripHtml(html);
    if (!text) return [];

    const colonIdxs = [];
    for (let i = 1; i < text.length; i++) {
        if (text[i] === ':' && text[i + 1] !== '/' && text[i - 1] !== '/') {
            colonIdxs.push(i);
        }
    }

    const anchors = [];
    for (const ci of colonIdxs) {
        let pos = ci - 1;
        while (pos >= 0 && text[pos] === ' ') pos--;
        const nameEnd = pos + 1;
        let nameStart = 0;
        while (pos >= 0 && text[pos] !== ',') pos--;
        nameStart = pos + 1;

        const name = text.slice(nameStart, nameEnd).trim();
        if (!name || name.length > 60) continue;
        if (/^(GPA|GitHub|https?|www)/i.test(name)) continue;
        if (!/^[A-Z]/.test(name)) continue;

        anchors.push({ name, nameStart, colonIdx: ci, valueStart: ci + 1 });
    }

    if (anchors.length === 0) {
        const listItems = parseListItems(html);
        if (listItems.length > 0) {
            return [{ name: 'Technical Skills', level: '', keywords: listItems }];
        }
        const kws = text.split(/[,•|]/).map((k) => k.trim()).filter(Boolean);
        return kws.length ? [{ name: 'Technical Skills', level: '', keywords: kws }] : [];
    }

    const deduped = anchors.reduce((acc, a) => {
        const last = acc[acc.length - 1];
        if (last && last.colonIdx === a.colonIdx) {
            if (a.name.length > last.name.length) acc[acc.length - 1] = a;
        } else {
            acc.push(a);
        }
        return acc;
    }, []);

    const skills = [];
    for (let i = 0; i < deduped.length; i++) {
        const { name, valueStart } = deduped[i];
        const valueEnd = i + 1 < deduped.length ? deduped[i + 1].nameStart : text.length;
        const raw = text.slice(valueStart, valueEnd).trim().replace(/,?\s*$/, '');
        const keywords = raw.split(',').map((k) => k.trim()).filter(Boolean);
        if (keywords.length) {
            skills.push({ name, level: '', keywords });
        }
    }
    return skills;
}

function parseDegreeTitle(title) {
    const degreeRe = /^(B\.Sc\.|B\.S\.|M\.Sc\.|M\.S\.|Ph\.D\.|B\.A\.|M\.A\.|MBA|Bachelor(?:\s+of)?|Master(?:\s+of)?|Doctor(?:\s+of)?)\s*/i;
    let studyType = '';
    let rest = String(title || '').trim();

    const dm = rest.match(degreeRe);
    if (dm) {
        studyType = dm[1].trim();
        rest = rest.slice(dm[0].length).trim();
    }

    // Strip leading "of " or "in " so themes never render "B.Sc. of of Software Engineering" or "B.Sc. in of Software Engineering"
    rest = rest.replace(/^(?:of|in)\s+/i, '').trim();

    const lastComma = rest.lastIndexOf(',');
    let area = rest;
    let institution = '';
    if (lastComma !== -1) {
        area = rest.slice(0, lastComma).trim();
        institution = rest.slice(lastComma + 1).trim();
    }

    return { studyType, area, institution };
}

function parseEducation(html) {
    if (!html) return [];

    const hasStrongHeadings = /<p[^>]*>\s*<(?:strong|b)\b/i.test(String(html));
    const parts = hasStrongHeadings
        ? String(html).split(/(?=<p[^>]*>\s*<(?:strong|b)\b)/i).filter((p) => p.trim())
        : splitPlainHtmlIntoParts(html);
    const entries = [];

    for (const part of parts) {
        const strongMatch = part.match(/<(?:strong|b)[^>]*>([\s\S]*?)<\/(?:strong|b)>/i);
        const allParas = [...part.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)];

        let titleRaw = '';
        let afterStrong = '';
        if (strongMatch) {
            titleRaw = stripHtml(strongMatch[1]).trim();
            const firstPMatch = part.match(/<p[^>]*>[\s\S]*?<\/(?:strong|b)>([\s\S]*?)<\/p>/i);
            afterStrong = firstPMatch ? stripHtml(firstPMatch[1]).trim() : '';
        } else if (allParas.length > 0) {
            titleRaw = stripHtml(allParas[0][1]).trim();
        } else {
            const listOnly = parseListItems(part);
            if (!listOnly.length) continue;
            titleRaw = listOnly[0];
        }
        if (!titleRaw) continue;

        let startDate = '';
        let endDate = '';
        const dateParens = afterStrong.match(/\(([^)]+)\)/);
        if (dateParens) {
            const dr = parseDateRange(dateParens[1]);
            startDate = dr.start;
            endDate = dr.end;
        } else {
            const inlineAfter = extractTrailingInlineDateRange(afterStrong);
            const inlineTitle = extractTrailingInlineDateRange(titleRaw);
            if (inlineAfter && (inlineAfter.start || inlineAfter.end)) {
                startDate = inlineAfter.start;
                endDate = inlineAfter.end;
            } else if (inlineTitle && (inlineTitle.start || inlineTitle.end)) {
                startDate = inlineTitle.start;
                endDate = inlineTitle.end;
                titleRaw = inlineTitle.text || titleRaw;
            } else {
                const titleParens = titleRaw.match(/\s*\(([^)]+)\)\s*$/);
                if (titleParens && /\d{4}/.test(titleParens[1])) {
                    const dr = parseDateRange(titleParens[1]);
                    startDate = dr.start;
                    endDate = dr.end;
                    titleRaw = titleRaw.slice(0, titleParens.index).trim();
                }
            }
        }

        let { studyType, area, institution } = parseDegreeTitle(titleRaw);
        // Handle "Institution - Program / Degree" format (e.g. "Reichman University - Computer Science student")
        if (!institution && /\s+[–—\-]\s+/.test(area)) {
            const dashParts = area.split(/\s+[–—\-]\s+/);
            if (dashParts.length >= 2) {
                institution = dashParts[0].trim();
                area = dashParts.slice(1).join(' – ').trim();
            }
        }

        let score = '';
        const courses = [];
        const summaryLines = [];

        for (let i = 1; i < allParas.length; i++) {
            const line = stripHtml(allParas[i][1]).trim();
            if (!line) continue;
            const gpaMatch = line.match(/^(?:GPA|Grade|Average)\s*:\s*(.+)$/i);
            if (gpaMatch) {
                score = gpaMatch[1].trim();
                continue;
            }
            const courseMatch = line.match(/^(?:Relevant\s+)?(?:Coursework|Courses)\s*:\s*(.+)$/i);
            if (courseMatch) {
                courses.push(...courseMatch[1].split(',').map((c) => c.trim()).filter(Boolean));
                continue;
            }
            summaryLines.push(line);
        }

        const listItems = parseListItems(part);
        for (const item of listItems) {
            const gpaMatch = item.match(/^(?:GPA|Grade|Average)\s*:\s*(.+)$/i);
            if (gpaMatch && !score) {
                score = gpaMatch[1].trim();
            } else {
                summaryLines.push(item);
            }
        }

        entries.push({
            institution,
            studyType,
            area,
            startDate,
            endDate,
            score,
            gpa: score, // stackoverflow theme reads `gpa`, others read `score`
            courses,
            summary: summaryLines.join('\n'),
        });
    }

    return entries;
}

function parseProjects(html) {
    if (!html) return [];
    return parseBlockEntries(html, 'project');
}

function parseWork(html) {
    if (!html) return [];
    return parseBlockEntries(html, 'work');
}

function splitRoleCompany(fullTitle) {
    const dashIdx = fullTitle.search(/\s[–—]\s/);
    if (dashIdx !== -1) {
        return {
            position: fullTitle.slice(0, dashIdx).trim(),
            name: fullTitle.slice(dashIdx + 3).trim(),
        };
    }
    const hyphenIdx = fullTitle.search(/\s-\s/);
    if (hyphenIdx !== -1) {
        return {
            position: fullTitle.slice(0, hyphenIdx).trim(),
            name: fullTitle.slice(hyphenIdx + 3).trim(),
        };
    }
    const pipeIdx = fullTitle.search(/\s\|\s/);
    if (pipeIdx !== -1) {
        return {
            position: fullTitle.slice(0, pipeIdx).trim(),
            name: fullTitle.slice(pipeIdx + 3).trim(),
        };
    }
    return { position: fullTitle, name: '' };
}

function parseBlockEntries(html, kind) {
    const hasStrongHeadings = /<p[^>]*>\s*<(?:strong|b)\b/i.test(String(html));
    const parts = hasStrongHeadings
        ? String(html).split(/(?=<p[^>]*>\s*<(?:strong|b)\b)/i).filter((p) => p.trim())
        : splitPlainHtmlIntoParts(html);
    const results = [];

    for (const part of parts) {
        const strongMatch = part.match(/<(?:strong|b)[^>]*>([\s\S]*?)<\/(?:strong|b)>/i);
        const allParas = [...part.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)];

        let fullTitle = '';
        let url = '';
        let afterStrong = '';

        if (strongMatch) {
            fullTitle = stripHtml(strongMatch[1]).trim();
            const titleLink = strongMatch[1].match(/<a[^>]+href=["']([^"']+)["']/i);
            if (titleLink) url = titleLink[1];
            const firstPMatch = part.match(/<p[^>]*>[\s\S]*?<\/(?:strong|b)>([\s\S]*?)<\/p>/i);
            afterStrong = firstPMatch ? firstPMatch[1].trim() : '';
        } else if (allParas.length > 0) {
            fullTitle = stripHtml(allParas[0][1]).trim();
            const titleLink = allParas[0][1].match(/<a[^>]+href=["']([^"']+)["']/i);
            if (titleLink) url = titleLink[1];
        } else {
            continue;
        }
        if (!fullTitle) continue;

        const afterStrongPlain = stripHtml(afterStrong);
        const parenText = afterStrongPlain
            .replace(/^[–—\-|:\s]+/, '')
            .replace(/^\((.+)\)$/, '$1')
            .trim();

        const githubPMatch = part.match(/<p[^>]*>[^<]*(?:GitHub|website|link|http)[^<]*<a[^>]+href="([^"]+)"/i);
        if (!url && githubPMatch) url = githubPMatch[1];

        const highlights = parseListItems(part);

        const summaryLines = [];
        for (let i = 1; i < allParas.length; i++) {
            const line = stripHtml(allParas[i][1]).trim();
            if (!line) continue;
            if (/^(GitHub|https?:|website|link)/i.test(line)) continue;
            summaryLines.push(line);
        }

        if (kind === 'project') {
            results.push({
                name: fullTitle,
                description: parenText,
                url,
                highlights,
                summary: summaryLines.join('\n'),
            });
        } else {
            let startDate = '';
            let endDate = '';

            if (parenText && /[\d\/–\-]/.test(parenText)) {
                const dr = parseDateRange(parenText);
                startDate = dr.start;
                endDate = dr.end;
            } else {
                const dateParens = afterStrongPlain.match(/\(([^)]+)\)/);
                if (dateParens) {
                    const dr = parseDateRange(dateParens[1]);
                    startDate = dr.start;
                    endDate = dr.end;
                } else {
                    const inlineTitle = extractTrailingInlineDateRange(fullTitle);
                    if (inlineTitle && (inlineTitle.start || inlineTitle.end)) {
                        startDate = inlineTitle.start;
                        endDate = inlineTitle.end;
                        fullTitle = inlineTitle.text || fullTitle;
                    } else {
                        const titleParens = fullTitle.match(/\s*\(([^)]+)\)\s*$/);
                        if (titleParens && /\d{4}/.test(titleParens[1])) {
                            const dr = parseDateRange(titleParens[1]);
                            startDate = dr.start;
                            endDate = dr.end;
                            fullTitle = fullTitle.slice(0, titleParens.index).trim();
                        }
                    }
                }
            }

            let { position, name: company } = splitRoleCompany(fullTitle);

            // Handle 2-line work headers: Line 1 = "Company - Dates", Line 2 = "Job Title, Location"
            if (!company && summaryLines.length > 0 && summaryLines[0].length <= 90 && !/[.!?]$/.test(summaryLines[0])) {
                company = position;
                position = summaryLines.shift();
            }

            results.push({
                name: company,
                company, // claude theme reads `job.company` while newer themes read `job.name`
                position,
                startDate,
                endDate,
                summary: summaryLines.join('\n'),
                highlights,
            });
        }
    }

    return results;
}

const LANGUAGE_LINE_RE = /\b(mother\s+tongue|native|fluent|proficient|proficiency|intermediate|basic|beginner|bilingual|hebrew|english|spanish|french|german|russian|arabic|mandarin|chinese)\b/i;

function parseInterests(html) {
    if (!html) return [];

    const lines = String(html)
        .split(/<\/p>|<\/li>|<br\s*\/?>|\n/gi)
        .map((chunk) => stripHtml(chunk).trim())
        .filter(Boolean);

    if (lines.length === 0) return [];

    const interests = [];
    const unlabelledLines = [];
    const anchorRe = /([A-Z][A-Za-z &\/+]+?)\s*:/g;

    for (const line of lines) {
        const anchors = [];
        let m;
        anchorRe.lastIndex = 0;
        while ((m = anchorRe.exec(line)) !== null) {
            if (m[1].length > 40) continue;
            anchors.push({ name: m[1].trim(), start: m.index, end: m.index + m[0].length });
        }

        if (anchors.length === 0) {
            unlabelledLines.push(line);
            continue;
        }

        for (let i = 0; i < anchors.length; i++) {
            const valueStart = anchors[i].end;
            const valueEnd = i + 1 < anchors.length ? anchors[i + 1].start : line.length;
            const value = line.slice(valueStart, valueEnd).trim();
            const keywords = value.split(',').map((k) => k.trim()).filter(Boolean);
            if (keywords.length) {
                interests.push({ name: anchors[i].name, keywords });
            }
        }
    }

    if (unlabelledLines.length > 0) {
        const allLanguages = unlabelledLines.every((l) => LANGUAGE_LINE_RE.test(l));
        interests.push({
            name: allLanguages ? 'Languages' : 'Additional Information',
            keywords: unlabelledLines,
        });
    }

    return interests;
}

// ─────────────────────────────────────────────────────────────────────────────
// Main mapper
// ─────────────────────────────────────────────────────────────────────────────

function mapToJsonResume(personalInfo = {}, cvData = {}) {
    const info = personalInfo || {};
    const data = cvData || {};
    const profiles = [];

    let linkedinUrl = '';
    if (info.linkedin) {
        linkedinUrl = info.linkedin.startsWith('http')
            ? info.linkedin
            : `https://linkedin.com/in/${info.linkedin}`;
        profiles.push({ network: 'LinkedIn', username: info.linkedin, url: linkedinUrl });
    }

    let githubUrl = '';
    if (info.github) {
        githubUrl = info.github.startsWith('http')
            ? info.github
            : `https://github.com/${info.github}`;
        profiles.push({ network: 'GitHub', username: info.github, url: githubUrl });
    }

    // Only populate basics.url when a distinct personal website is provided (avoids duplicating LinkedIn/GitHub in contact bars)
    let distinctUrl = '';
    if (info.website) {
        const candidate = info.website.startsWith('http') ? info.website : `https://${info.website}`;
        if (candidate !== linkedinUrl && candidate !== githubUrl) {
            distinctUrl = candidate;
        }
    }

    const basics = {
        name: info.name || '',
        email: info.email || '',
        phone: info.phone || '',
        url: distinctUrl,
        summary: stripHtml(data.summary || ''),
        location: {},
        profiles,
    };

    const skills = parseSkills(data.technicalSkills || '');
    const education = parseEducation(data.education || '');
    const projects = parseProjects(data.projects || '');
    const work = parseWork(data.experience || '');
    const interests = parseInterests(data.additionalInformation || '');

    const { sanitizeSectionOrder } = require('../../utils/cvInputGuard.util');
    const CV_KEY_TO_JSONRESUME = {
        technicalSkills: 'skills',
        education: 'education',
        projects: 'projects',
        experience: 'work',
    };
    const orderedMiddle = sanitizeSectionOrder(data.sectionOrder).map((k) => CV_KEY_TO_JSONRESUME[k]);

    const meta = {
        theme: {
            sectionOrder: ['basics', 'summary', ...orderedMiddle, 'interests'],
        },
    };

    return { basics, work, education, skills, projects, interests, meta };
}

module.exports = { mapToJsonResume };
