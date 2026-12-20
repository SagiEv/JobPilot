'use strict';

/**
 * jsonresume-theme-patches.js
 *
 * Targeted, non-destructive HTML + CSS patches applied on top of the authentic
 * 6 `jsonresume-theme-*` outputs. Preserves 100% of each theme's original visual
 * design while fixing upstream missing-field bugs and tuning single-page A4 spacing
 * & typography so all sections remain readable with zero truncation.
 */

function escapeHtml(str = '') {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function safeHref(url = '') {
    const trimmed = String(url || '').trim();
    return /^(https?:\/\/|mailto:|tel:)/i.test(trimmed) ? trimmed : '';
}

const PHONE_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/></svg>';

/**
 * Inject CSS right before </head>.
 */
function injectStyle(html, css) {
    const styleBlock = `<style data-jobpilot-patch="true">\n${css}\n</style>`;
    if (/<\/head>/i.test(html)) {
        return html.replace(/<\/head>/i, `${styleBlock}\n</head>`);
    }
    return styleBlock + html;
}

/**
 * Insert HTML immediately before the closing wrapper </div> of the main container
 * (i.e., right before the last </div> before </body>).
 */
function appendInsideContainer(html, snippet) {
    const bodyClose = html.search(/<\/body/i);
    if (bodyClose === -1) return html + snippet;
    const beforeBody = html.slice(0, bodyClose);
    const lastDivClose = beforeBody.toLowerCase().lastIndexOf('</div>');
    if (lastDivClose === -1) {
        return beforeBody + snippet + html.slice(bodyClose);
    }
    return beforeBody.slice(0, lastDivClose) + snippet + beforeBody.slice(lastDivClose) + html.slice(bodyClose);
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. CLAUDE PATCHES
// ─────────────────────────────────────────────────────────────────────────────
// Upstream bugs in jsonresume-theme-claude:
//  - Drops basics.phone
//  - Drops work[].highlights
//  - Drops projects[].highlights & projects[].summary
//  - Drops education[].score (GPA) & education[].summary
//  - Drops interests[]
//  - Caps .summary at max-width: 65ch (wasting right half)
//  - Massive 2rem/3rem section padding & print font-size: 13px shrinks text unreadable

function patchClaude(html, resume) {
    const { basics = {}, work = [], education = [], projects = [], interests = [] } = resume;

    // 1. Add phone to contact-row if present
    if (basics.phone) {
        const phoneItem = `<span class="contact-item">${PHONE_SVG}<a href="tel:${escapeHtml(basics.phone.replace(/\s+/g, ''))}">${escapeHtml(basics.phone)}</a></span>`;
        html = html.replace(/(<div class="contact-row">[\s\S]*?)(<\/div>)/i, `$1\n        ${phoneItem}\n      $2`);
    }

    // 2. Inject work[].highlights into Experience entries
    if (work.length) {
        html = html.replace(
            /(<section class="section">\s*<div class="section-title">Experience<\/div>)([\s\S]*?)(<\/section>)/i,
            (full, open, inner, close) => {
                let idx = 0;
                const patched = inner.replace(/(<div class="entry">[\s\S]*?)(\s*<\/div>\s*(?=<div class="entry">|$))/gi, (entryFull, entryBody, entryClose) => {
                    const job = work[idx++];
                    if (!job || !job.highlights || !job.highlights.length) return entryFull;
                    const bullets = `<ul class="jp-bullets">${job.highlights.map((h) => `<li>${escapeHtml(h)}</li>`).join('')}</ul>`;
                    return `${entryBody}\n        ${bullets}${entryClose}`;
                });
                return open + patched + close;
            }
        );
    }

    // 3. Inject education[].score (GPA) & education[].summary into Education entries
    if (education.length) {
        html = html.replace(
            /(<section class="section">\s*<div class="section-title">Education<\/div>)([\s\S]*?)(<\/section>)/i,
            (full, open, inner, close) => {
                let idx = 0;
                const patched = inner.replace(/(<div class="entry">[\s\S]*?)(\s*<\/div>\s*(?=<div class="entry">|$))/gi, (entryFull, entryBody, entryClose) => {
                    const edu = education[idx++];
                    if (!edu) return entryFull;
                    const extras = [];
                    if (edu.score) {
                        extras.push(`<div class="jp-edu-meta"><strong>GPA:</strong> ${escapeHtml(edu.score)}</div>`);
                    }
                    if (edu.summary) {
                        extras.push(`<div class="entry-body">${edu.summary.split('\n').map((l) => `<p>${escapeHtml(l)}</p>`).join('')}</div>`);
                    }
                    if (!extras.length) return entryFull;
                    return `${entryBody}\n        ${extras.join('\n        ')}${entryClose}`;
                });
                return open + patched + close;
            }
        );
    }

    // 4. Inject projects[].highlights & summary into Projects cards
    if (projects.length) {
        html = html.replace(
            /(<section class="section">\s*<div class="section-title">Projects<\/div>)([\s\S]*?)(<\/section>)/i,
            (full, open, inner, close) => {
                let idx = 0;
                const patched = inner.replace(/(<div class="project-card">[\s\S]*?)(<\/div>)/gi, (cardFull, cardBody, cardClose) => {
                    const proj = projects[idx++];
                    if (!proj) return cardFull;
                    const extras = [];
                    if (proj.summary) {
                        extras.push(`<p class="jp-proj-summary">${escapeHtml(proj.summary)}</p>`);
                    }
                    if (proj.highlights && proj.highlights.length) {
                        extras.push(`<ul class="jp-bullets">${proj.highlights.map((h) => `<li>${escapeHtml(h)}</li>`).join('')}</ul>`);
                    }
                    if (!extras.length) return cardFull;
                    return `${cardBody}\n          ${extras.join('\n          ')}\n        ${cardClose}`;
                });
                return open + patched + close;
            }
        );
    }

    // 5. Append Additional Information / Interests section inside .container
    if (interests.length) {
        const interestRows = interests
            .map((item) => {
                const kws = (item.keywords || []).join(', ');
                return `<div class="jp-interest-row"><strong>${escapeHtml(item.name)}:</strong> ${escapeHtml(kws)}</div>`;
            })
            .join('');
        const sectionHtml = `
    <section class="section">
      <div class="section-title">Additional Information</div>
      <div class="jp-interests">${interestRows}</div>
    </section>`;
        html = appendInsideContainer(html, sectionHtml);
    }

    const hasProjectHighlights = projects.some((p) => p.highlights && p.highlights.length);

    const css = `
@page { size: A4 portrait; margin: 0; }
html { font-size: 14px !important; }
body { padding: 12px !important; background: #fafaf9; line-height: 1.45 !important; }
.container { max-width: 794px !important; width: 100% !important; margin: 0 auto !important; }
.header { padding: 18px 24px 12px !important; }
.header h1 { font-size: 1.85rem !important; margin-bottom: 4px !important; }
.contact-row { gap: 4px 14px !important; font-size: 0.85rem !important; }
.summary { padding: 12px 24px !important; max-width: none !important; font-size: 0.9rem !important; line-height: 1.48 !important; }
.section { padding: 12px 24px !important; break-inside: auto !important; page-break-inside: auto !important; }
.section-title { font-size: 0.72rem !important; margin-bottom: 8px !important; }
.entry { margin-bottom: 9px !important; padding-bottom: 9px !important; break-inside: auto !important; }
.entry-title { font-size: 0.96rem !important; }
.entry-subtitle { font-size: 0.86rem !important; margin-bottom: 3px !important; }
.entry-date { font-size: 0.8rem !important; }
.entry-body { font-size: 0.86rem !important; line-height: 1.42 !important; }
.skills-grid { gap: 8px 16px !important; }
.skill-group h3 { font-size: 0.85rem !important; margin-bottom: 4px !important; }
.skill-tag { font-size: 0.76rem !important; padding: 1.5px 6px !important; }
.projects-grid { grid-template-columns: ${hasProjectHighlights ? '1fr' : 'repeat(auto-fill, minmax(220px, 1fr))'} !important; gap: 8px !important; }
.project-card { padding: 9px 12px !important; }
.project-card h3 { font-size: 0.94rem !important; margin-bottom: 2px !important; }
.project-card p { font-size: 0.82rem !important; line-height: 1.38 !important; margin-bottom: 3px !important; }
.jp-edu-meta { font-size: 0.84rem; color: var(--color-text-secondary); margin-top: 2px; }
.jp-edu-meta strong { color: var(--color-text); }
.courses { margin-top: 4px !important; }
.jp-bullets { margin: 4px 0 0 16px; padding: 0; list-style: disc; }
.jp-bullets li { font-size: 0.85rem; color: var(--color-text-secondary); line-height: 1.4; margin-bottom: 2px; }
.jp-bullets li:last-child { margin-bottom: 0; }
.jp-interests { display: flex; flex-direction: column; gap: 3px; }
.jp-interest-row { font-size: 0.86rem; color: var(--color-text-secondary); }
.jp-interest-row strong { color: var(--color-text); }

body.jp-compact .header { padding: 14px 20px 10px !important; }
body.jp-compact .summary, body.jp-compact .section { padding: 9px 20px !important; }
body.jp-compact .section-title { margin-bottom: 6px !important; }
body.jp-compact .entry { margin-bottom: 6px !important; padding-bottom: 6px !important; }
body.jp-compact .project-card { padding: 7px 10px !important; }
body.jp-compact .skills-grid { gap: 6px 12px !important; }

body.jp-dense html, html.jp-dense { font-size: 13px !important; }
body.jp-dense .header { padding: 10px 18px 8px !important; }
body.jp-dense .summary, body.jp-dense .section { padding: 7px 18px !important; }
body.jp-dense .section-title { margin-bottom: 5px !important; }
body.jp-dense .entry { margin-bottom: 5px !important; padding-bottom: 5px !important; }
body.jp-dense .project-card { padding: 6px 9px !important; }
body.jp-dense .jp-bullets li { line-height: 1.32 !important; margin-bottom: 1.5px !important; }

@media print {
  html { font-size: 14px !important; }
  body { padding: 0 !important; background: #ffffff !important; }
  .container { border: none !important; border-radius: 0 !important; max-width: 100% !important; }
}
`;
    return injectStyle(html, css);
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. STACK OVERFLOW PATCHES
// ─────────────────────────────────────────────────────────────────────────────
// Original design is already "almost perfect" — reclaim wasted top/bottom
// whitespace so font size stays large and crisp on 1 A4 page!

function patchStackOverflow(html) {
    const css = `
@page { size: A4 portrait; margin: 0; }
:root {
  --sp-1: 3px;
  --sp-2: 6px;
  --sp-3: 9px;
  --sp-4: 11px;
  --sp-5: 13px;
  --sp-6: 16px;
  --lh-base: 1.38;
  --lh-snug: 1.28;
}
body, html { font-size: 13.5px !important; background: #ffffff !important; }
.resume.svelte-rssu9l {
  width: 100% !important;
  max-width: 794px !important;
  margin: 0 auto !important;
  padding: 16px 24px !important;
}
.header.svelte-10f9ycp { margin-bottom: 11px !important; }
.section.svelte-1lncexq { margin-bottom: 11px !important; }
.section.svelte-1lncexq:last-child { margin-bottom: 0 !important; }
.main-summary.svelte-10f9ycp { padding: 8px 11px !important; }
.skills-grid.svelte-18p2gu6 { column-gap: 14px !important; row-gap: 7px !important; }
.timeline-item.svelte-g3qng { margin-top: 8px !important; }
.timeline-item.svelte-g3qng:first-of-type { margin-top: 0 !important; }

body.jp-compact .resume.svelte-rssu9l { padding: 12px 20px !important; }
body.jp-compact .header.svelte-10f9ycp,
body.jp-compact .section.svelte-1lncexq { margin-bottom: 8px !important; }
body.jp-compact .timeline-item.svelte-g3qng { margin-top: 6px !important; }

body.jp-dense { font-size: 12.8px !important; }
body.jp-dense .resume.svelte-rssu9l { padding: 10px 18px !important; }
body.jp-dense .header.svelte-10f9ycp,
body.jp-dense .section.svelte-1lncexq { margin-bottom: 6px !important; }

@media print {
  .resume.svelte-rssu9l { padding: 14px 22px !important; margin: 0 !important; width: 100% !important; max-width: 100% !important; }
  .section.svelte-1lncexq { margin-bottom: 10px !important; }
  .section.svelte-1lncexq > section > section { margin: 6px 0 !important; }
  .main-summary.svelte-10f9ycp { background: #f1f8ff !important; padding: 7px 10px !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
  li.svelte-1615qzb { background-color: #dfeaf1 !important; padding: 1.5px 5px !important; margin: 1.5px 3px 1.5px 0 !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
  li.svelte-1615qzb::after, .skills-grid li.svelte-1615qzb::after { content: none !important; }
  ul.keywords.svelte-1615qzb::before { content: none !important; }
  .profiles.svelte-10f9ycp a:not(.hide-href-print)::after { content: none !important; }
}
`;
    return injectStyle(html, css);
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. DEVELOPER MONO PATCHES
// ─────────────────────────────────────────────────────────────────────────────
// Upstream bugs in jsonresume-theme-developer-mono:
//  - Broken <ContactInfo> renders empty contact div in <header>
//  - Interests renders ONLY interest.name ("Languages"), dropping keywords!
//  - Education drops courses & summary
//  - Huge 40px/32px margins & page-break-inside: avoid cause export truncation

function patchDeveloperMono(html, resume) {
    const { basics = {}, education = [], interests = [] } = resume;

    // 1. Populate empty contact bar inside <header>
    const contactParts = [];
    if (basics.email) {
        contactParts.push(`<a href="mailto:${escapeHtml(basics.email)}">${escapeHtml(basics.email)}</a>`);
    }
    if (basics.phone) {
        contactParts.push(`<a href="tel:${escapeHtml(basics.phone.replace(/\s+/g, ''))}">${escapeHtml(basics.phone)}</a>`);
    }
    if (basics.url) {
        const href = safeHref(basics.url);
        if (href) {
            contactParts.push(`<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(href.replace(/^https?:\/\/(?:www\.)?/i, ''))}</a>`);
        }
    }
    for (const p of basics.profiles || []) {
        const href = safeHref(p.url);
        if (href) {
            const label = href.replace(/^https?:\/\/(?:www\.)?/i, '').replace(/\/+$/, '');
            contactParts.push(`<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`);
        }
    }

    if (contactParts.length) {
        const contactHtml = contactParts.join('<span class="jp-sep">•</span>');
        // Replace the empty contact div inside <header>
        html = html.replace(
            /(<header[^>]*>[\s\S]*?<div[^>]*>)(\s*<\/div>\s*<\/header>)/i,
            `$1${contactHtml}$2`
        );
    }

    // 2. Fix Interests section so it renders full "Languages: Hebrew (Native), English (Highly proficient)"
    if (interests.length) {
        const fullInterestsHtml = interests
            .map((item) => {
                const kws = (item.keywords || []).join(', ');
                return `<div class="jp-mono-interest"><strong>${escapeHtml(item.name)}:</strong> ${escapeHtml(kws)}</div>`;
            })
            .join('');
        html = html.replace(
            /(<section[^>]*>\s*<h2[^>]*>Interests<\/h2>)([\s\S]*?)(<\/section>)/i,
            `$1<div class="jp-mono-interests">${fullInterestsHtml}</div>$3`
        );
    }

    // 3. Inject Education coursework & summary
    if (education.length) {
        html = html.replace(
            /(<section[^>]*>\s*<h2[^>]*>Education<\/h2>)([\s\S]*?)(<\/section>)/i,
            (full, open, inner, close) => {
                const extras = [];
                for (const edu of education) {
                    if (edu.courses && edu.courses.length) {
                        extras.push(`<p class="jp-mono-edu-extra"><strong>Coursework:</strong> ${escapeHtml(edu.courses.join(', '))}</p>`);
                    }
                    if (edu.summary) {
                        extras.push(`<p class="jp-mono-edu-extra">${escapeHtml(edu.summary)}</p>`);
                    }
                }
                if (!extras.length) return full;
                return open + inner + extras.join('') + close;
            }
        );
    }

    const css = `
@page { size: A4 portrait; margin: 0; }
body { background: #ffffff !important; }
body > div {
  max-width: 794px !important;
  width: 100% !important;
  padding: 18px 24px !important;
  font-size: 13px !important;
  line-height: 1.42 !important;
}
header { margin-bottom: 14px !important; padding-bottom: 10px !important; }
header h1 { font-size: 26px !important; margin-bottom: 6px !important; }
header > div { display: flex !important; flex-wrap: wrap !important; gap: 4px 10px !important; font-family: 'JetBrains Mono', Consolas, monospace !important; font-size: 11.5px !important; color: #4b5563 !important; }
header > div a { color: #2563eb !important; text-decoration: none !important; }
header > div .jp-sep { color: #9ca3af; }
section { margin-bottom: 13px !important; page-break-inside: auto !important; break-inside: auto !important; }
section:last-child { margin-bottom: 0 !important; }
section h2 { font-size: 12.5px !important; margin-bottom: 8px !important; padding-bottom: 3px !important; }
section p { font-size: 12.5px !important; line-height: 1.42 !important; margin: 3px 0 !important; }
section h3 { font-size: 14px !important; }
section ul { margin: 4px 0 0 0 !important; padding-left: 0 !important; }
section ul li { font-size: 12.2px !important; line-height: 1.38 !important; margin-bottom: 2.5px !important; padding-left: 18px !important; }
/* Compact WorkItem & SkillsGrid spacing */
.YJOQx { margin-bottom: 9px !important; padding-bottom: 9px !important; }
.flnMay { margin-bottom: 3px !important; }
.ddBzVk { font-size: 12.5px !important; margin-bottom: 3px !important; }
.ibhOvW { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; gap: 8px 14px !important; }
.bHykfG { margin-bottom: 0 !important; }
.dKGVys { font-size: 11px !important; margin-bottom: 4px !important; }
.ekQbNy { font-size: 11.2px !important; padding: 6px 8px !important; line-height: 1.38 !important; }
.jp-mono-edu-extra { font-size: 12px !important; color: #4b5563 !important; margin-top: 2px !important; }
.jp-mono-interests { display: flex; flex-direction: column; gap: 3px; }
.jp-mono-interest { font-size: 12.5px; color: #374151; line-height: 1.4; }
.jp-mono-interest strong { color: #111827; font-family: 'JetBrains Mono', Consolas, monospace; font-size: 12px; }

body.jp-compact > div { padding: 14px 20px !important; }
body.jp-compact header { margin-bottom: 10px !important; padding-bottom: 8px !important; }
body.jp-compact section { margin-bottom: 9px !important; }
body.jp-compact .YJOQx { margin-bottom: 6px !important; padding-bottom: 6px !important; }
body.jp-compact .ekQbNy { padding: 4px 7px !important; }

body.jp-dense > div { padding: 11px 18px !important; font-size: 12.2px !important; }
body.jp-dense header { margin-bottom: 8px !important; padding-bottom: 6px !important; }
body.jp-dense section { margin-bottom: 7px !important; }
body.jp-dense section ul li { font-size: 11.6px !important; line-height: 1.32 !important; margin-bottom: 1.5px !important; }
@media print {
  body > div { max-width: 100% !important; width: 100% !important; margin: 0 !important; }
}
`;
    return injectStyle(html, css);
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. DATA DRIVEN PATCHES
// ─────────────────────────────────────────────────────────────────────────────
// Upstream bugs in jsonresume-theme-data-driven:
//  - Hardcoded 9–11px unreadable fonts
//  - Drops interests[] (Additional Information)
//  - Drops education[].summary

function patchDataDriven(html, resume) {
    const { interests = [], education = [] } = resume;

    // 1. Inject Additional Information / Interests inside container
    if (interests.length) {
        const rows = interests
            .map((item) => `<div class="jp-dd-info"><strong>${escapeHtml(item.name)}:</strong> ${escapeHtml((item.keywords || []).join(', '))}</div>`)
            .join('');
        const sectionHtml = `<section class="sc-cxBFFk hSrAzT"><h2 class="sc-enXOiP cgxwCt">Additional Information</h2>${rows}</section>`;
        html = appendInsideContainer(html, sectionHtml);
    }

    // 2. Inject extra education summary lines if present
    const extraEdu = education.filter((e) => e.summary);
    if (extraEdu.length) {
        html = html.replace(
            /(<h2[^>]*>Education<\/h2>[\s\S]*?)(<\/section>)/i,
            `$1${extraEdu.map((e) => `<p class="jp-dd-edu-summary">${escapeHtml(e.summary)}</p>`).join('')}$2`
        );
    }

    const css = `
@page { size: A4 portrait; margin: 0; }
body { font-size: 13px !important; line-height: 1.42 !important; background: #ffffff !important; }
body > div {
  max-width: 794px !important;
  width: 100% !important;
  padding: 18px 24px !important;
  margin: 0 auto !important;
}
header { margin-bottom: 14px !important; padding-bottom: 10px !important; }
header h1 { font-size: 26px !important; margin-bottom: 4px !important; }
header > div { font-size: 11.5px !important; gap: 6px 12px !important; }
header > div > span:empty { display: none !important; }
header p { font-size: 12.5px !important; line-height: 1.45 !important; margin-top: 8px !important; }
section { margin-bottom: 12px !important; page-break-inside: auto !important; break-inside: auto !important; }
section:last-child { margin-bottom: 0 !important; }
section h2 { font-size: 13.5px !important; margin-bottom: 7px !important; padding-bottom: 3px !important; }
.jAEYPJ { margin-bottom: 9px !important; page-break-inside: auto !important; }
.jAEYPJ:last-child { margin-bottom: 0 !important; }
.eemBGc { font-size: 13.5px !important; }
.hlsnGt { font-size: 12.2px !important; }
.jgOrbI { font-size: 11.2px !important; margin-bottom: 3px !important; }
.dnndDB { font-size: 12px !important; line-height: 1.4 !important; margin-bottom: 3px !important; }
.jlRJbM li { font-size: 12.2px !important; line-height: 1.4 !important; margin-bottom: 2.5px !important; }
.gAaTew { margin-bottom: 7px !important; }
.gAaTew strong { font-size: 11.5px !important; margin-bottom: 4px !important; }
.ivVfXx { gap: 4px !important; margin-top: 4px !important; }
.eaZOGc { font-size: 10.5px !important; padding: 2px 7px !important; }
.jp-dd-info, .jp-dd-edu-summary { font-size: 12.2px; color: var(--resume-color-secondary, #475569); line-height: 1.42; margin-top: 2px; }
.jp-dd-info strong { color: var(--resume-color-primary, #0f172a); }

body.jp-compact > div { padding: 14px 20px !important; }
body.jp-compact header { margin-bottom: 10px !important; padding-bottom: 8px !important; }
body.jp-compact section { margin-bottom: 9px !important; }
body.jp-compact .jAEYPJ { margin-bottom: 6px !important; }
body.jp-compact .gAaTew { margin-bottom: 5px !important; }

body.jp-dense > div { padding: 11px 18px !important; }
body.jp-dense section { margin-bottom: 7px !important; }
body.jp-dense .jlRJbM li { font-size: 11.6px !important; line-height: 1.32 !important; margin-bottom: 1.5px !important; }
body.jp-dense .eaZOGc { font-size: 10px !important; padding: 1.5px 6px !important; }
@media print {
  body > div { max-width: 100% !important; width: 100% !important; margin: 0 !important; }
}
`;
    return injectStyle(html, css);
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. ARCHITECTS PORTFOLIO PATCHES
// ─────────────────────────────────────────────────────────────────────────────
// Upstream bugs in jsonresume-theme-architects-portfolio:
//  - Drops education[].score (GPA), courses, & summary
//  - Massive 72px/56px/28px spacing + page-break-inside: avoid truncates
//    everything after Education on exported PDF!

function patchArchitectsPortfolio(html, resume) {
    const { education = [] } = resume;

    // Inject Education GPA, Coursework, & summary
    if (education.length) {
        html = html.replace(
            /(<h2[^>]*>Education<\/h2>)([\s\S]*?)(<\/section>)/i,
            (full, open, inner, close) => {
                const extras = [];
                for (const edu of education) {
                    const parts = [];
                    if (edu.score) parts.push(`<strong>GPA:</strong> ${escapeHtml(edu.score)}`);
                    if (edu.courses && edu.courses.length) {
                        parts.push(`<strong>Coursework:</strong> ${escapeHtml(edu.courses.join(', '))}`);
                    }
                    if (parts.length) extras.push(`<div class="jp-ap-edu-extra">${parts.join(' · ')}</div>`);
                    if (edu.summary) extras.push(`<div class="jp-ap-edu-extra">${escapeHtml(edu.summary)}</div>`);
                }
                if (!extras.length) return full;
                return open + inner + extras.join('') + close;
            }
        );
    }

    const css = `
@page { size: A4 portrait; margin: 0; }
body { background: #ffffff !important; }
.PtRBV {
  max-width: 794px !important;
  width: 100% !important;
  padding: 20px 26px !important;
  line-height: 1.42 !important;
}
.fFGsDJ { margin-bottom: 14px !important; padding-bottom: 10px !important; }
.hHqSYz { font-size: 30px !important; margin-bottom: 6px !important; }
.bsbbfD, .bsbbfD a { font-size: 12px !important; }
.hGaCUe { font-size: 12.5px !important; line-height: 1.45 !important; margin-top: 8px !important; }
.lbEOJK { margin-bottom: 12px !important; page-break-inside: auto !important; break-inside: auto !important; }
.lbEOJK:last-child { margin-bottom: 0 !important; }
.kgLkLm { font-size: 11.5px !important; margin: 0 0 12px 0 !important; letter-spacing: 2.2px !important; }
.kgLkLm::after { bottom: -5px !important; }
.bqBksw { grid-template-columns: repeat(3, minmax(0, 1fr)) !important; gap: 8px !important; margin-top: 8px !important; }
.bnnxul { padding: 8px 10px !important; }
.fXSMFD { font-size: 11.5px !important; margin-bottom: 4px !important; }
.ivScVE { font-size: 11.5px !important; line-height: 1.38 !important; }
.iJEkyT { padding: 8px 0 !important; }
.ihlWya { margin-bottom: 4px !important; }
.bBZgvk { font-size: 14px !important; font-weight: 500 !important; }
.hwUjmi { font-size: 12.5px !important; margin-top: 1px !important; }
.kolJon { font-size: 11.5px !important; }
.bgrcRn { font-size: 12px !important; line-height: 1.4 !important; margin: 3px 0 !important; }
.hoqTkU { margin-top: 4px !important; padding-left: 18px !important; }
.hoqTkU li { font-size: 12.2px !important; line-height: 1.4 !important; margin: 2.5px 0 !important; }
.hoqTkU li::before { left: -18px !important; }
.flrHFw { padding: 6px 0 !important; }
.hqIESs { font-size: 13.5px !important; font-weight: 500 !important; margin-bottom: 2px !important; }
.iKHWsW { font-size: 12.5px !important; margin-bottom: 2px !important; }
.iOHEGa { font-size: 11.5px !important; }
.jp-ap-edu-extra { font-size: 12px; color: #4b5563; margin-top: 2px; line-height: 1.38; }
.jp-ap-edu-extra strong { color: #111827; font-weight: 500; }

body.jp-compact .PtRBV { padding: 14px 22px !important; }
body.jp-compact .fFGsDJ { margin-bottom: 10px !important; padding-bottom: 8px !important; }
body.jp-compact .lbEOJK { margin-bottom: 9px !important; }
body.jp-compact .kgLkLm { margin-bottom: 9px !important; }
body.jp-compact .iJEkyT { padding: 6px 0 !important; }
body.jp-compact .bnnxul { padding: 6px 8px !important; }

body.jp-dense .PtRBV { padding: 11px 18px !important; }
body.jp-dense .lbEOJK { margin-bottom: 7px !important; }
body.jp-dense .hoqTkU li { font-size: 11.6px !important; line-height: 1.32 !important; margin: 1.5px 0 !important; }

@media print {
  .PtRBV { background: #fafaf9 !important; padding: 16px 22px !important; max-width: 100% !important; width: 100% !important; margin: 0 !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
}
`;
    return injectStyle(html, css);
}

// ─────────────────────────────────────────────────────────────────────────────
// 6. SALES HUNTER PATCHES
// ─────────────────────────────────────────────────────────────────────────────
// Upstream bugs in jsonresume-theme-sales-hunter:
//  - Drops education[].courses & summary
//  - Massive 50px/40px/35px/30px/20px paddings + page-break-inside: avoid
//    truncates everything after Education on exported PDF!
//  - Keeps signature solid emerald green (#16a34a) skill blocks with white text!

function patchSalesHunter(html, resume) {
    const { education = [] } = resume;

    if (education.length) {
        html = html.replace(
            /(<h2[^>]*>Education<\/h2>)([\s\S]*?)(<\/section>)/i,
            (full, open, inner, close) => {
                const extras = [];
                for (const edu of education) {
                    if (edu.courses && edu.courses.length) {
                        extras.push(`<div class="jp-sh-edu-extra"><strong>Coursework:</strong> ${escapeHtml(edu.courses.join(', '))}</div>`);
                    }
                    if (edu.summary) {
                        extras.push(`<div class="jp-sh-edu-extra">${escapeHtml(edu.summary)}</div>`);
                    }
                }
                if (!extras.length) return full;
                // Insert inside the EducationItem card
                const patchedInner = inner.replace(/(<\/div>\s*)$/, `${extras.join('')}$1`);
                return open + patchedInner + close;
            }
        );
    }

    const css = `
@page { size: A4 portrait; margin: 0; }
body { background: #ffffff !important; }
.cRzHef {
  max-width: 794px !important;
  width: 100% !important;
  padding: 18px 24px !important;
}
.imgvfr { margin-bottom: 12px !important; padding-bottom: 10px !important; }
.luJFd { font-size: 30px !important; margin-bottom: 4px !important; }
.kqnLIf, .kqnLIf a { font-size: 12px !important; }
.fmCgiS { font-size: 12.2px !important; line-height: 1.42 !important; margin-top: 8px !important; }
.lbEOJK { margin-bottom: 11px !important; page-break-inside: auto !important; break-inside: auto !important; }
.lbEOJK:last-child { margin-bottom: 0 !important; }
.cTTpLe { font-size: 14.5px !important; margin: 0 0 8px 0 !important; padding-bottom: 4px !important; }
.kKDqow { grid-template-columns: repeat(3, minmax(0, 1fr)) !important; gap: 7px !important; }
.bWhopT { padding: 8px 10px !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
.keZNrQ { font-size: 11.5px !important; margin-bottom: 3px !important; }
.bvjGpd { font-size: 11px !important; line-height: 1.35 !important; }
.hVasfh { margin-bottom: 8px !important; padding: 8px 11px !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
.esxuYq { margin-bottom: 4px !important; }
.dRiFHs { font-size: 14px !important; }
.eZXeBB { font-size: 12.5px !important; margin-top: 1px !important; }
.cypdUZ { font-size: 11.5px !important; }
.eaLhfm { font-size: 12px !important; line-height: 1.38 !important; margin: 3px 0 !important; }
.fPymmu { margin-top: 4px !important; }
.fPymmu li { font-size: 12px !important; line-height: 1.38 !important; margin: 3px 0 !important; padding-left: 18px !important; font-weight: 500 !important; }
.fPymmu li::before { font-size: 9px !important; top: 2px; }
.fPymmu li strong { font-size: 12.2px !important; }
.lbmnni { margin-bottom: 8px !important; padding: 8px 11px !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
.grHXzq { font-size: 13.5px !important; margin-bottom: 2px !important; }
.hVsiaE { font-size: 12.2px !important; margin-bottom: 2px !important; }
.iAucYS { font-size: 11.5px !important; }
.jp-sh-edu-extra { font-size: 11.8px; color: #374151; margin-top: 3px; line-height: 1.36; }
.jp-sh-edu-extra strong { color: #111827; }

body.jp-compact .cRzHef { padding: 14px 20px !important; }
body.jp-compact .imgvfr { margin-bottom: 9px !important; padding-bottom: 7px !important; }
body.jp-compact .lbEOJK { margin-bottom: 8px !important; }
body.jp-compact .hVasfh, body.jp-compact .lbmnni { margin-bottom: 6px !important; padding: 6px 9px !important; }
body.jp-compact .bWhopT { padding: 6px 8px !important; }

body.jp-dense .cRzHef { padding: 11px 18px !important; }
body.jp-dense .lbEOJK { margin-bottom: 6px !important; }
body.jp-dense .fPymmu li { font-size: 11.5px !important; line-height: 1.32 !important; margin: 2px 0 !important; }

@media print {
  .cRzHef { padding: 14px 20px !important; max-width: 100% !important; width: 100% !important; margin: 0 !important; }
}
`;
    return injectStyle(html, css);
}

// ─────────────────────────────────────────────────────────────────────────────
// Public API
// ─────────────────────────────────────────────────────────────────────────────

function applyThemePatches(html, themeId, resume) {
    switch (themeId) {
        case 'claude':
            return patchClaude(html, resume);
        case 'stackoverflow':
            return patchStackOverflow(html, resume);
        case 'developer-mono':
            return patchDeveloperMono(html, resume);
        case 'data-driven':
            return patchDataDriven(html, resume);
        case 'architects-portfolio':
            return patchArchitectsPortfolio(html, resume);
        case 'sales-hunter':
            return patchSalesHunter(html, resume);
        default:
            return html;
    }
}

module.exports = { applyThemePatches };
