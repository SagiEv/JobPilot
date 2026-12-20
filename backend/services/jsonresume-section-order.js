'use strict';

/**
 * jsonresume-section-order.js
 *
 * Post-processing utility: reorders sections in the rendered HTML so they match
 * the canonical JobPilot section order:
 *
 *   1. Contact Info  (always in <header> — not moved)
 *   2. Summary
 *   3. Technical Skills
 *   4. Education
 *   5. Projects
 *   6. Experience / Work
 *   7. Additional Information / Interests
 *
 * IMPORTANT: Preserves outer container closing tags (e.g. `</div>` closing
 * `<div class="container">` or `<div class="sc-flkahu ...">`) inside `suffix`
 * so reordering never ejects sections outside the page wrapper.
 */

const SECTION_PRIORITY = {
    summary: 0,
    about: 0,
    skills: 1,
    'technical skills': 1,
    skill: 1,
    education: 2,
    projects: 3,
    'key projects': 3,
    work: 4,
    experience: 4,
    'work experience': 4,
    'professional experience': 4,
    interests: 5,
    'additional information': 5,
    additional: 5,
    volunteering: 6,
    awards: 7,
    publications: 8,
    references: 9,
};

function sectionPriority(headingText) {
    if (!headingText) return 50;
    const lower = headingText.toLowerCase().trim();
    for (const [key, val] of Object.entries(SECTION_PRIORITY)) {
        if (lower === key || lower.startsWith(key)) return val;
    }
    return 50;
}

/**
 * Splits off trailing wrapper closing tags (like `</div>`, `</main>`) that belong
 * to the outer container rather than the last section blob.
 */
function detachTrailingWrapperClose(lastBlob) {
    // Case 1: Section starts with <section ...> → ends at its last </section>
    if (/^\s*<section\b/i.test(lastBlob)) {
        const lower = lastBlob.toLowerCase();
        const lastClose = lower.lastIndexOf('</section>');
        if (lastClose !== -1) {
            const cutIdx = lastClose + '</section>'.length;
            return {
                sectionHtml: lastBlob.slice(0, cutIdx),
                trailingHtml: lastBlob.slice(cutIdx),
            };
        }
    }

    // Case 2: Section starts with <div ...> → track <div> nesting depth
    if (/^\s*<div\b/i.test(lastBlob)) {
        const tagRe = /<\/?div\b[^>]*>/gi;
        let depth = 0;
        let m;
        while ((m = tagRe.exec(lastBlob)) !== null) {
            if (/^<\/div/i.test(m[0])) {
                depth -= 1;
                if (depth === 0) {
                    const cutIdx = m.index + m[0].length;
                    return {
                        sectionHtml: lastBlob.slice(0, cutIdx),
                        trailingHtml: lastBlob.slice(cutIdx),
                    };
                }
            } else {
                depth += 1;
            }
        }
    }

    return { sectionHtml: lastBlob, trailingHtml: '' };
}

function reorderBySplitting(html, splitPattern, getHeading) {
    const headerEnd = html.search(/<\/header>/i);
    if (headerEnd === -1) return html;

    const headerClose = html.indexOf('</header>', headerEnd) + '</header>'.length;
    const prefix = html.slice(0, headerClose);
    const rest = html.slice(headerClose);

    const globalPattern = new RegExp(splitPattern.source, 'gi');
    const positions = [];
    let m;
    while ((m = globalPattern.exec(rest)) !== null) {
        positions.push(m.index);
    }

    if (positions.length < 2) return html;

    const blobs = positions.map((pos, i) => {
        const end = i + 1 < positions.length ? positions[i + 1] : rest.length;
        return rest.slice(pos, end);
    });

    const intro = rest.slice(0, positions[0]);

    // Extract </body>... AND any outer container closing tags (e.g. </div>) from last blob
    let suffix = '';
    const lastBlob = blobs[blobs.length - 1];
    const bodyClose = lastBlob.search(/<\/body/i);
    let lastContent = lastBlob;
    if (bodyClose !== -1) {
        suffix = lastBlob.slice(bodyClose);
        lastContent = lastBlob.slice(0, bodyClose);
    }

    const { sectionHtml, trailingHtml } = detachTrailingWrapperClose(lastContent);
    blobs[blobs.length - 1] = sectionHtml;
    suffix = trailingHtml + suffix;

    blobs.sort((a, b) => sectionPriority(getHeading(a)) - sectionPriority(getHeading(b)));

    return prefix + intro + blobs.join('') + suffix;
}

function getH2(blob) {
    const m = blob.match(/<h2[^>]*>([^<]+)/i);
    return m ? m[1].trim() : '';
}

function getClaudeHeading(blob) {
    if (/class="summary"/i.test(blob)) return 'summary';
    const m = blob.match(/class="section-title">([^<]+)/i);
    return m ? m[1].trim() : '';
}

function reorderClaude(html) {
    return reorderBySplitting(
        html,
        /<div class="summary"|<section class="section"/i,
        getClaudeHeading
    );
}

function reorderResumeSections(html) {
    return reorderBySplitting(
        html,
        /<section[^>]+resume-section[^>]*>/i,
        getH2
    );
}

function reorderDataDriven(html) {
    return reorderBySplitting(
        html,
        /<section class="sc-[a-zA-Z]+\s/i,
        getH2
    );
}

function reorderDeveloperMono(html) {
    return reorderBySplitting(
        html,
        /<section[^>]+resume-section[^>]*>/i,
        (blob) => getH2(blob) || 'summary'
    );
}

function reorderSections(html, themeId) {
    switch (themeId) {
        case 'stackoverflow':
            return html;
        case 'claude':
            return reorderClaude(html);
        case 'architects-portfolio':
        case 'sales-hunter':
            return reorderResumeSections(html);
        case 'data-driven':
            return reorderDataDriven(html);
        case 'developer-mono':
            return reorderDeveloperMono(html);
        default:
            return html;
    }
}

module.exports = { reorderSections };
