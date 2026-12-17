/**
 * Bidirectional converter between AI-generated Tailored CV Markdown
 * and the structured Quill-HTML cvData object used by CVEditorPage,
 * cv.service.js (PDFKit), and jsonresume-mapper.js (JSON Resume themes).
 */

export const CV_SECTION_DEFS = [
    { key: 'summary', title: 'Summary' },
    { key: 'technicalSkills', title: 'Technical Skills' },
    { key: 'experience', title: 'Experience' },
    { key: 'projects', title: 'Projects' },
    { key: 'education', title: 'Education' },
    { key: 'additionalInformation', title: 'Additional Information' },
];

const SECTION_MATCHERS = [
    { key: 'summary', pattern: /^(?:professional\s+|executive\s+)?(?:summary|profile|objective|about(?:\s+me)?)$/i },
    { key: 'technicalSkills', pattern: /^(?:technical\s+skills|skills|core\s+(?:skills|competencies)|technologies|tech\s+stack|skills\s*&\s*technologies)$/i },
    { key: 'experience', pattern: /^(?:work\s+|professional\s+|relevant\s+)?(?:experience|employment(?:\s+history)?|career\s+history)$/i },
    { key: 'projects', pattern: /^(?:key\s+|selected\s+|personal\s+|notable\s+|technical\s+)?projects$/i },
    { key: 'education', pattern: /^(?:education|academic\s+background|education\s*&\s*training)$/i },
    { key: 'additionalInformation', pattern: /^(?:additional\s+info(?:rmation)?|other|certifications?|languages?|awards?|honors?|volunteering|military\s+service|publications?)$/i },
];

const escapeHtml = (str = '') =>
    String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

const isSafeHref = (url = '') => /^(https?:\/\/|mailto:)/i.test(url.trim());

/**
 * Converts inline Markdown (links, bold, italic, inline code) to safe HTML.
 */
const inlineMarkdownToHtml = (rawLine = '') => {
    let text = escapeHtml(rawLine);

    // Inline markdown links: [label](url)
    text = text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, url) => {
        const cleanUrl = url.replace(/&amp;/g, '&').trim();
        if (!isSafeHref(cleanUrl)) return label;
        return `<a href="${escapeHtml(cleanUrl)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
    });

    // Bold+Italic ***text***
    text = text.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>');
    // Bold **text** or __text__
    text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    text = text.replace(/__([^_]+)__/g, '<strong>$1</strong>');
    // Italic *text*
    text = text.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
    // Inline code `text`
    text = text.replace(/`([^`]+)`/g, '$1');

    return text;
};

/**
 * Converts a section's Markdown body into Quill-compatible HTML (<p>, <ul><li>, <strong>).
 */
export const markdownBlockToQuillHtml = (mdBlock = '') => {
    const lines = String(mdBlock || '').replace(/\r\n/g, '\n').split('\n');
    const htmlParts = [];
    let listItems = [];

    const flushList = () => {
        if (listItems.length > 0) {
            htmlParts.push(`<ul>${listItems.map((item) => `<li>${item}</li>`).join('')}</ul>`);
            listItems = [];
        }
    };

    for (const rawLine of lines) {
        const trimmed = rawLine.trim();
        if (!trimmed || /^[-_*]{3,}$/.test(trimmed)) {
            flushList();
            continue;
        }

        // Subheadings ### / #### become bold entry headers (matching jsonresume-mapper patterns)
        const subHeadingMatch = trimmed.match(/^#{3,6}\s+(.+)$/);
        if (subHeadingMatch) {
            flushList();
            const headingContent = subHeadingMatch[1].trim();
            // If heading already contains **bold**, preserve inline formatting; else bold the main title
            if (headingContent.includes('**')) {
                htmlParts.push(`<p>${inlineMarkdownToHtml(headingContent)}</p>`);
            } else {
                // Separate trailing "(dates)" or "| dates" outside <strong> for jsonresume-mapper compatibility
                const parenDate = headingContent.match(/^(.+?)\s*(\([^)]+\))$/);
                if (parenDate) {
                    htmlParts.push(
                        `<p><strong>${inlineMarkdownToHtml(parenDate[1].trim())}</strong> ${inlineMarkdownToHtml(parenDate[2])}</p>`
                    );
                } else {
                    htmlParts.push(`<p><strong>${inlineMarkdownToHtml(headingContent)}</strong></p>`);
                }
            }
            continue;
        }

        // Bullet list item (- , * , • )
        const bulletMatch = trimmed.match(/^(?:[-*•]|\d+\.)\s+(.+)$/);
        if (bulletMatch) {
            listItems.push(inlineMarkdownToHtml(bulletMatch[1].trim()));
            continue;
        }

        flushList();
        htmlParts.push(`<p>${inlineMarkdownToHtml(trimmed)}</p>`);
    }

    flushList();
    return htmlParts.join('');
};

const resolveSectionKey = (headingText = '') => {
    const clean = headingText.replace(/[*_`#:]/g, '').trim();
    for (const matcher of SECTION_MATCHERS) {
        if (matcher.pattern.test(clean)) {
            return { key: matcher.key, isStandard: true, cleanTitle: clean };
        }
    }
    return { key: 'additionalInformation', isStandard: false, cleanTitle: clean };
};

/**
 * Parses AI-generated Tailored CV Markdown into structured JobPilot cvData.
 */
export const markdownToTailoredCvData = (markdown = '') => {
    const cvData = {
        summary: '',
        technicalSkills: '',
        experience: '',
        projects: '',
        education: '',
        additionalInformation: '',
    };

    const normalized = String(markdown || '').replace(/\r\n/g, '\n').trim();
    if (!normalized) return cvData;

    // Strip outer markdown code fence if LLM wrapped entire CV
    const unwrapped = normalized.replace(/^```(?:markdown|md)?\s*\n([\s\S]*?)\n```$/i, '$1').trim();

    const lines = unwrapped.split('\n');
    const sections = [];
    let current = null;
    const preambleLines = [];

    for (let idx = 0; idx < lines.length; idx += 1) {
        const line = lines[idx];
        const trimmed = line.trim();

        // Skip top-level # Name header (personal info comes from profile/override)
        if (!current && /^#\s+/.test(trimmed)) {
            continue;
        }

        const headingMatch = line.match(/^(#{2,3})\s+(.+)$/);
        if (headingMatch) {
            const level = headingMatch[1].length;
            const headingText = headingMatch[2].trim();
            const resolved = resolveSectionKey(headingText);

            // Treat ANY ## or ### that matches a known CV section name as a top-level section
            if (resolved.isStandard) {
                if (current) sections.push(current);
                current = { heading: headingText, lines: [] };
                continue;
            }

            // If this is an H2 before any real section (e.g. "## Developer Support Engineer" subtitle)
            // and later lines contain standard ### sections, treat it as a role subtitle and skip it.
            if (level === 2 && sections.length === 0 && !current) {
                const hasLaterStandardHeading = lines.slice(idx + 1).some((nextLine) => {
                    const m = nextLine.match(/^#{2,3}\s+(.+)$/);
                    return Boolean(m && resolveSectionKey(m[1]).isStandard);
                });
                if (hasLaterStandardHeading) {
                    continue;
                }
            }

            // Non-standard H2 starts an extra section; non-standard H3 stays inside current section
            if (level === 2) {
                if (current) sections.push(current);
                current = { heading: headingText, lines: [] };
                continue;
            }
        }

        if (current) {
            current.lines.push(line);
        } else {
            preambleLines.push(line);
        }
    }
    if (current) sections.push(current);

    if (sections.length === 0) {
        // Fallback when output has no ## headings: place everything in summary
        cvData.summary = markdownBlockToQuillHtml(unwrapped);
        return cvData;
    }

    const buckets = {
        summary: [],
        technicalSkills: [],
        experience: [],
        projects: [],
        education: [],
        additionalInformation: [],
    };

    for (const sec of sections) {
        const body = sec.lines.join('\n').trim();
        if (!body) continue;
        const { key, isStandard, cleanTitle } = resolveSectionKey(sec.heading);
        const html = markdownBlockToQuillHtml(body);
        if (!html) continue;

        if (!isStandard || (key === 'additionalInformation' && !/^additional\s+info/i.test(cleanTitle))) {
            buckets[key].push(`<p><strong>${escapeHtml(cleanTitle)}</strong></p>${html}`);
        } else {
            buckets[key].push(html);
        }
    }

    // If there was meaningful non-contact preamble text and no summary, use it
    if (buckets.summary.length === 0 && preambleLines.length > 0) {
        const meaningful = preambleLines
            .map((l) => l.trim())
            .filter((l) => l && !/@/.test(l) && !/linkedin\.com|github\.com/i.test(l) && !/^\|/.test(l));
        if (meaningful.length > 0) {
            buckets.summary.push(markdownBlockToQuillHtml(meaningful.join('\n')));
        }
    }

    for (const key of Object.keys(cvData)) {
        cvData[key] = buckets[key].join('');
    }

    return cvData;
};

const decodeHtmlEntities = (text = '') =>
    String(text)
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;|&apos;/gi, "'");

/**
 * Converts a Quill HTML section back into clean Markdown for Copy / .md export.
 */
export const quillHtmlToMarkdown = (html = '') => {
    if (!html) return '';
    let md = String(html)
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, '[$2]($1)')
        .replace(/<(strong|b)[^>]*>([\s\S]*?)<\/\1>/gi, '**$2**')
        .replace(/<(em|i)[^>]*>([\s\S]*?)<\/\1>/gi, '*$2*')
        .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_, inner) => `- ${inner.replace(/<[^>]+>/g, '').trim()}\n`)
        .replace(/<\/?(?:ul|ol)[^>]*>/gi, '\n')
        .replace(/<p[^>]*>([\s\S]*?)<\/p>/gi, (_, inner) => {
            const clean = inner.replace(/<[^>]+>/g, '').trim();
            return clean ? `${clean}\n\n` : '';
        })
        .replace(/<[^>]+>/g, '');

    return decodeHtmlEntities(md)
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
};

/**
 * Serializes edited tailored cvData + personalInfo back into clean Markdown.
 */
export const tailoredCvDataToMarkdown = (cvData = {}, personalInfo = {}) => {
    const parts = [];
    if (personalInfo?.name) {
        parts.push(`# ${personalInfo.name.trim()}`);
    }
    const contact = [
        personalInfo?.email,
        personalInfo?.phone,
        personalInfo?.linkedin,
        personalInfo?.github,
    ].filter(Boolean);
    if (contact.length > 0) {
        parts.push(contact.join(' | '));
    }

    for (const def of CV_SECTION_DEFS) {
        const md = quillHtmlToMarkdown(cvData?.[def.key]);
        if (md) {
            parts.push(`## ${def.title}\n\n${md}`);
        }
    }

    return parts.join('\n\n').trim();
};
