'use strict';

/**
 * jsonresume-theme-patches.js
 *
 * Targeted, non-destructive HTML + CSS patches applied on top of the authentic
 * 6 `jsonresume-theme-*` outputs. Preserves 100% of each theme's original visual
 * design while fixing:
 *  1. Upstream missing-field bugs (bullets, GPA, coursework, contact bar, interests)
 *  2. ATS PDF reading-order bugs (eliminates `position: relative/absolute` on text
 *     elements that cause Chromium's Skia PDF generator to dump headers/bullets at
 *     the bottom of the PDF text stream; caps heading letter-spacing so ATS parsers
 *     never split words like `EDUCATION` into `E D U C AT I O N`; replaces PUA icon
 *     glyphs with inline SVGs; surfaces readable LinkedIn/GitHub URLs in plain text)
 *  3. Single-page A4 spacing & adaptive density tiers (`jp-spacious`, `jp-compact`,
 *     `jp-dense`) without shrinking CSS font-size inside compact/dense tiers.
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

function cleanDisplayUrl(url = '') {
    return String(url || '')
        .trim()
        .replace(/^https?:\/\/(?:www\.)?/i, '')
        .replace(/\/+$/, '');
}

const SVG_ICONS = {
    email: '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="jp-icon" aria-hidden="true"><rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg>',
    phone: '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="jp-icon" aria-hidden="true"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/></svg>',
    linkedin: '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="currentColor" class="jp-icon jp-icon-linkedin" aria-hidden="true"><path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77z"/></svg>',
    github: '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="currentColor" class="jp-icon jp-icon-github" aria-hidden="true"><path d="M12 0C5.37 0 0 5.37 0 12c0 5.3 3.44 9.8 8.21 11.39.6.11.79-.26.79-.58v-2.23c-3.34.73-4.03-1.42-4.03-1.42-.55-1.39-1.33-1.76-1.33-1.76-1.09-.75.08-.73.08-.73 1.2.08 1.84 1.24 1.84 1.24 1.07 1.83 2.81 1.3 3.49 1 .11-.78.42-1.31.76-1.6-2.67-.31-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.12-.3-.54-1.52.12-3.18 0 0 1.01-.32 3.3 1.23a11.5 11.5 0 0 1 6.01 0c2.29-1.55 3.3-1.23 3.3-1.23.65 1.65.24 2.87.12 3.18.77.84 1.24 1.91 1.24 3.22 0 4.61-2.81 5.62-5.48 5.92.43.37.82 1.1.82 2.22v3.29c0 .32.19.69.8.58C20.56 21.8 24 17.3 24 12c0-6.63-5.37-12-12-12z"/></svg>',
    external: '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="jp-icon" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>',
};

function injectStyle(html, css) {
    const styleBlock = `<style data-jobpilot-patch="true">\n${css}\n</style>`;
    if (/<\/head>/i.test(html)) {
        return html.replace(/<\/head>/i, `${styleBlock}\n</head>`);
    }
    return styleBlock + html;
}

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

/**
 * Replaces bare "LinkedIn" / "GitHub" link labels inside <header> with readable
 * URLs (e.g. `linkedin.com/in/sagi-evroni`, `github.com/SagiEv`) so ATS parsers
 * that ignore PDF hyperlink annotations still capture profile URLs cleanly.
 */
function expandHeaderSocialLabels(html) {
    return html.replace(/(<header\b[^>]*>)([\s\S]*?)(<\/header>)/i, (full, open, inner, close) => {
        const updated = inner.replace(
            /(<a\b[^>]*href=["'](https?:\/\/[^"']+)["'][^>]*>)\s*(LinkedIn|GitHub)\s*(<\/a>)/gi,
            (m, aOpen, href, _label, aClose) => `${aOpen}${escapeHtml(cleanDisplayUrl(href))}${aClose}`
        );
        return open + updated + close;
    });
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. CLAUDE PATCHES
// ─────────────────────────────────────────────────────────────────────────────

function patchClaude(html, resume) {
    const { basics = {}, work = [], education = [], projects = [], interests = [] } = resume;

    // Surface clean readable LinkedIn/GitHub URLs in plain text for ATS
    html = expandHeaderSocialLabels(html);
    html = html.replace(
        /(<a\b[^>]*href=["'](https?:\/\/github\.com\/[^"']+)["'][^>]*>)https?:\/\/(?:www\.)?([^<]+?)\/?(<\/a>)/gi,
        '$1$3$4'
    );

    if (basics.phone) {
        const phoneItem = `<span class="contact-item">${SVG_ICONS.phone}<a href="tel:${escapeHtml(basics.phone.replace(/\s+/g, ''))}">${escapeHtml(basics.phone)}</a></span>`;
        html = html.replace(/(<div class="contact-row">[\s\S]*?)(<\/div>)/i, `$1\n        ${phoneItem}\n      $2`);
    }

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
html { font-size: 14.5px !important; }
html.jp-spacious { font-size: 15.5px !important; }
body { padding: 12px !important; background: #fafaf9; line-height: 1.44 !important; }
.container { max-width: 794px !important; width: 100% !important; margin: 0 auto !important; }
/* ATS fix: keep .header position: static so Name & Contact stay at top of PDF text stream */
.header {
  position: static !important;
  padding: 18px 22px 11px !important;
  background: linear-gradient(90deg, var(--color-accent) 0%, #7c3aed 50%, #ec4899 100%) top / 100% 3.5px no-repeat !important;
  -webkit-print-color-adjust: exact !important;
  print-color-adjust: exact !important;
}
.header::before { display: none !important; content: none !important; }
.header h1 { font-size: 1.85rem !important; margin-bottom: 4px !important; }
.contact-row { gap: 4px 14px !important; font-size: 0.86rem !important; }
.summary { padding: 11px 22px !important; max-width: none !important; font-size: 0.91rem !important; line-height: 1.46 !important; }
.section { padding: 11px 22px !important; break-inside: auto !important; page-break-inside: auto !important; }
.section-title { font-size: 0.74rem !important; letter-spacing: 0.05em !important; margin-bottom: 7px !important; }
.entry { margin-bottom: 8px !important; padding-bottom: 8px !important; break-inside: auto !important; }
.entry-title { font-size: 0.97rem !important; }
.entry-subtitle { font-size: 0.87rem !important; margin-bottom: 3px !important; }
.entry-date { font-size: 0.8rem !important; }
.entry-body { font-size: 0.87rem !important; line-height: 1.4 !important; }
.skills-grid { gap: 7px 14px !important; }
.skill-group h3 { font-size: 0.86rem !important; margin-bottom: 3.5px !important; }
.skill-tag { font-size: 0.77rem !important; padding: 1.5px 6px !important; }
.projects-grid { grid-template-columns: ${hasProjectHighlights ? '1fr' : 'repeat(auto-fill, minmax(220px, 1fr))'} !important; gap: 7px !important; }
.project-card { padding: 8px 11px !important; }
.project-card h3 { font-size: 0.95rem !important; margin-bottom: 2px !important; }
.project-card p { font-size: 0.83rem !important; line-height: 1.36 !important; margin-bottom: 3px !important; }
.jp-edu-meta { font-size: 0.85rem; color: var(--color-text-secondary); margin-top: 2px; }
.jp-edu-meta strong { color: var(--color-text); }
.courses { margin-top: 4px !important; }
.jp-bullets { margin: 3.5px 0 0 16px; padding: 0; list-style: disc; }
.jp-bullets li { font-size: 0.86rem; color: var(--color-text-secondary); line-height: 1.38; margin-bottom: 2px; }
.jp-bullets li:last-child { margin-bottom: 0; }
.jp-interests { display: flex; flex-direction: column; gap: 3px; }
.jp-interest-row { font-size: 0.87rem; color: var(--color-text-secondary); }
.jp-interest-row strong { color: var(--color-text); }

body.jp-spacious .header { padding: 22px 26px 14px !important; }
body.jp-spacious .summary, body.jp-spacious .section { padding: 14px 26px !important; }

body.jp-compact .header { padding: 14px 18px 9px !important; }
body.jp-compact .summary, body.jp-compact .section { padding: 8px 18px !important; }
body.jp-compact .section-title { margin-bottom: 5px !important; }
body.jp-compact .entry { margin-bottom: 6px !important; padding-bottom: 6px !important; }
body.jp-compact .project-card { padding: 6.5px 10px !important; }
body.jp-compact .skills-grid { gap: 5px 12px !important; }

body.jp-dense .header { padding: 11px 16px 7px !important; }
body.jp-dense .summary, body.jp-dense .section { padding: 6.5px 16px !important; }
body.jp-dense .section-title { margin-bottom: 4px !important; }
body.jp-dense .entry { margin-bottom: 4.5px !important; padding-bottom: 4.5px !important; }
body.jp-dense .projects-grid { gap: 5px !important; }
body.jp-dense .project-card { padding: 5px 9px !important; }
body.jp-dense .skills-grid { gap: 4px 10px !important; }
body.jp-dense .jp-bullets li { line-height: 1.3 !important; margin-bottom: 1.5px !important; }

@media print {
  html { font-size: 14.5px !important; }
  html.jp-spacious { font-size: 15.5px !important; }
  body { padding: 0 !important; background: #ffffff !important; }
  .container { border: none !important; border-radius: 0 !important; max-width: 100% !important; }
}
`;
    return injectStyle(html, css);
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. STACK OVERFLOW PATCHES
// ─────────────────────────────────────────────────────────────────────────────

function patchStackOverflow(html) {
    // ATS fix: replace FontAwesome PUA icon glyphs (\uf0e0, \uf3cd, \uf08c, \uf09b, \uf35d)
    // with clean inline SVGs so PDF text extractors receive zero garbage characters!
    html = html
        .replace(/<span[^>]*fa-envelope[^>]*><\/span>/gi, SVG_ICONS.email)
        .replace(/<span[^>]*fa-mobile-screen-button[^>]*><\/span>/gi, SVG_ICONS.phone)
        .replace(/<span[^>]*fa-linkedin[^>]*><\/span>/gi, SVG_ICONS.linkedin)
        .replace(/<span[^>]*fa-github[^>]*><\/span>/gi, SVG_ICONS.github)
        .replace(/<span[^>]*fa-up-right-from-square[^>]*><\/span>/gi, SVG_ICONS.external);

    // ATS fix: inside each timeline-item <header>, move .header-left before .date in DOM
    // so ATS parsers read "Job Title at Company  Jul 2017 - Mar 2020" in natural order!
    html = html.replace(
        /(<header class="clear svelte-g3qng">)\s*(<div class="date">[\s\S]*?<\/div>)\s*(<div class="header-left svelte-g3qng">[\s\S]*?<\/div>)\s*(<\/header>)/gi,
        '$1$3 $2$4'
    );

    const css = `
@page { size: A4 portrait; margin: 0; }
:root {
  --sp-1: 3px;
  --sp-2: 5.5px;
  --sp-3: 8px;
  --sp-4: 10px;
  --sp-5: 12px;
  --sp-6: 15px;
  --lh-base: 1.36;
  --lh-snug: 1.26;
}
body, html { font-size: 14px !important; background: #ffffff !important; }
html.jp-spacious, body.jp-spacious { font-size: 15px !important; }
.resume.svelte-rssu9l {
  width: 100% !important;
  max-width: 794px !important;
  margin: 0 auto !important;
  padding: 15px 22px !important;
}
.jp-icon { display: inline-block; vertical-align: -2px; margin-right: 4px; color: #606d76; flex-shrink: 0; }
.jp-icon-linkedin { color: #007bb6; }
.jp-icon-github { color: #171515; }
.header.svelte-10f9ycp { margin-bottom: 10px !important; }
.section.svelte-1lncexq { margin-bottom: 10px !important; }
.section.svelte-1lncexq:last-child { margin-bottom: 0 !important; }

/* ATS fix: eliminate position: relative & wide letter-spacing on section headers and timeline headers
   so Chromium emits EVERY section title & job/project title in exact top-to-bottom PDF reading order! */
header.svelte-1lncexq {
  position: static !important;
  display: flex !important;
  align-items: center !important;
  gap: 8px !important;
  margin-bottom: 6px !important;
}
header.svelte-1lncexq::after {
  position: static !important;
  flex: 1 !important;
  top: auto !important;
  left: auto !important;
  width: auto !important;
  height: 1px !important;
  background: #d6dbe0 !important;
  z-index: auto !important;
}
.section-title.svelte-1lncexq {
  position: static !important;
  z-index: auto !important;
  padding-right: 0 !important;
  letter-spacing: 0.04em !important;
  background: transparent !important;
}
header.svelte-g3qng {
  position: static !important;
  display: flex !important;
  justify-content: space-between !important;
  align-items: baseline !important;
  gap: 10px !important;
}
.header-left.svelte-g3qng {
  float: none !important;
  width: auto !important;
  flex: 1 !important;
}
.timeline-item header .date {
  float: none !important;
  padding-top: 0 !important;
  white-space: nowrap !important;
  flex-shrink: 0 !important;
}

.main-summary.svelte-10f9ycp { padding: 7px 10px !important; }
.skills-grid.svelte-18p2gu6 { column-gap: 14px !important; row-gap: 6px !important; }
.timeline-item.svelte-g3qng { margin-top: 7px !important; }
.timeline-item.svelte-g3qng:first-of-type { margin-top: 0 !important; }
.website.svelte-fiykfy { margin-top: 2px !important; }
.item.svelte-g3qng .summary:where(.svelte-g3qng) { margin-top: 2px !important; }
.highlights.svelte-hqrtpf { margin-top: 3px !important; }

body.jp-spacious .resume.svelte-rssu9l { padding: 20px 26px !important; }
body.jp-spacious .header.svelte-10f9ycp,
body.jp-spacious .section.svelte-1lncexq { margin-bottom: 14px !important; }

body.jp-compact .resume.svelte-rssu9l { padding: 11px 18px !important; }
body.jp-compact .header.svelte-10f9ycp,
body.jp-compact .section.svelte-1lncexq { margin-bottom: 7.5px !important; }
body.jp-compact .timeline-item.svelte-g3qng { margin-top: 5px !important; }
body.jp-compact .section.svelte-1lncexq > section > section { margin: 4.5px 0 !important; }

body.jp-dense .resume.svelte-rssu9l { padding: 9px 16px !important; }
body.jp-dense .header.svelte-10f9ycp,
body.jp-dense .section.svelte-1lncexq { margin-bottom: 5.5px !important; }
body.jp-dense header.svelte-1lncexq { margin-bottom: 4px !important; }
body.jp-dense .timeline-item.svelte-g3qng { margin-top: 4px !important; }
body.jp-dense .section.svelte-1lncexq > section > section { margin: 3.5px 0 !important; }
body.jp-dense .main-summary.svelte-10f9ycp { padding: 5px 8px !important; }
body.jp-dense .highlights.svelte-hqrtpf > li:where(.svelte-hqrtpf) { margin-top: 1.5px !important; line-height: 1.24 !important; }
body.jp-dense .highlights.svelte-hqrtpf > li:where(.svelte-hqrtpf) > p { margin-bottom: 1px !important; }
body.jp-dense .skills-grid.svelte-18p2gu6 { row-gap: 4px !important; }

@media print {
  .resume.svelte-rssu9l { padding: 14px 20px !important; margin: 0 !important; width: 100% !important; max-width: 100% !important; }
  body.jp-compact .resume.svelte-rssu9l { padding: 11px 18px !important; }
  body.jp-dense .resume.svelte-rssu9l { padding: 9px 16px !important; }
  .section.svelte-1lncexq { margin-bottom: 9px !important; }
  body.jp-compact .section.svelte-1lncexq { margin-bottom: 7px !important; }
  body.jp-dense .section.svelte-1lncexq { margin-bottom: 5.5px !important; }
  .section.svelte-1lncexq > section > section { margin: 5px 0 !important; }
  body.jp-dense .section.svelte-1lncexq > section > section { margin: 3.5px 0 !important; }
  .main-summary.svelte-10f9ycp { background: #f1f8ff !important; padding: 6px 9px !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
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

function patchDeveloperMono(html, resume) {
    const { basics = {}, education = [], interests = [] } = resume;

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
            contactParts.push(`<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(cleanDisplayUrl(href))}</a>`);
        }
    }
    for (const p of basics.profiles || []) {
        const href = safeHref(p.url);
        if (href) {
            contactParts.push(`<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(cleanDisplayUrl(href))}</a>`);
        }
    }

    if (contactParts.length) {
        const contactHtml = contactParts.join('<span class="jp-sep">•</span>');
        html = html.replace(
            /(<header[^>]*>[\s\S]*?<div[^>]*>)(\s*<\/div>\s*<\/header>)/i,
            `$1${contactHtml}$2`
        );
    }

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
  padding: 16px 22px !important;
  font-size: 13.5px !important;
  line-height: 1.4 !important;
}
header { margin-bottom: 12px !important; padding-bottom: 9px !important; }
header h1 { font-size: 27px !important; margin-bottom: 5px !important; }
header > div { display: flex !important; flex-wrap: wrap !important; gap: 4px 10px !important; font-family: 'JetBrains Mono', Consolas, monospace !important; font-size: 11.8px !important; color: #4b5563 !important; }
header > div a { color: #2563eb !important; text-decoration: none !important; }
header > div .jp-sep { color: #9ca3af; }
section { margin-bottom: 11px !important; page-break-inside: auto !important; break-inside: auto !important; }
section:last-child { margin-bottom: 0 !important; }
section h2 { font-size: 12.8px !important; letter-spacing: 0.04em !important; margin-bottom: 7px !important; padding-bottom: 3px !important; }
section p { font-size: 12.8px !important; line-height: 1.4 !important; margin: 3px 0 !important; }
section h3 { font-size: 14.5px !important; }
section ul { margin: 3.5px 0 0 0 !important; padding-left: 0 !important; }
/* ATS fix: static hanging indent instead of position: relative/absolute so bullets stay under their section */
section ul li {
  position: static !important;
  font-size: 12.6px !important;
  line-height: 1.36 !important;
  margin-bottom: 2px !important;
  padding-left: 16px !important;
  text-indent: -16px !important;
}
section ul li::before {
  position: static !important;
  display: inline-block !important;
  width: 16px !important;
  text-indent: 0 !important;
  left: auto !important;
}
.YJOQx { margin-bottom: 8px !important; padding-bottom: 8px !important; }
.flnMay { margin-bottom: 3px !important; }
.ddBzVk { font-size: 12.8px !important; margin-bottom: 3px !important; }
.ibhOvW { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; gap: 7px 12px !important; }
.bHykfG { margin-bottom: 0 !important; }
.dKGVys { font-size: 11.2px !important; margin-bottom: 3px !important; }
.ekQbNy { font-size: 11.5px !important; padding: 5.5px 8px !important; line-height: 1.36 !important; }
.jp-mono-edu-extra { font-size: 12.4px !important; color: #4b5563 !important; margin-top: 2px !important; }
.jp-mono-interests { display: flex; flex-direction: column; gap: 3px; }
.jp-mono-interest { font-size: 12.8px; color: #374151; line-height: 1.38; }
.jp-mono-interest strong { color: #111827; font-family: 'JetBrains Mono', Consolas, monospace; font-size: 12.2px; }

body.jp-spacious > div { padding: 22px 28px !important; font-size: 14.5px !important; }
body.jp-spacious section p, body.jp-spacious section ul li { font-size: 13.5px !important; }

body.jp-compact > div { padding: 12px 18px !important; }
body.jp-compact header { margin-bottom: 9px !important; padding-bottom: 7px !important; }
body.jp-compact section { margin-bottom: 8px !important; }
body.jp-compact .YJOQx { margin-bottom: 5.5px !important; padding-bottom: 5.5px !important; }
body.jp-compact .ekQbNy { padding: 4px 7px !important; }

body.jp-dense > div { padding: 10px 16px !important; }
body.jp-dense header { margin-bottom: 7px !important; padding-bottom: 5.5px !important; }
body.jp-dense section { margin-bottom: 6px !important; }
body.jp-dense section h2 { margin-bottom: 5px !important; }
body.jp-dense .YJOQx { margin-bottom: 4.5px !important; padding-bottom: 4.5px !important; }
body.jp-dense .ibhOvW { gap: 5px 10px !important; }
body.jp-dense .ekQbNy { padding: 3.5px 6px !important; }
body.jp-dense section ul li { line-height: 1.28 !important; margin-bottom: 1.5px !important; }

@media print {
  body > div { max-width: 100% !important; width: 100% !important; margin: 0 !important; }
}
`;
    return injectStyle(html, css);
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. DATA DRIVEN PATCHES
// ─────────────────────────────────────────────────────────────────────────────

function patchDataDriven(html, resume) {
    const { interests = [], education = [] } = resume;

    html = expandHeaderSocialLabels(html);

    if (interests.length) {
        const rows = interests
            .map((item) => `<div class="jp-dd-info"><strong>${escapeHtml(item.name)}:</strong> ${escapeHtml((item.keywords || []).join(', '))}</div>`)
            .join('');
        const sectionHtml = `<section class="sc-cxBFFk hSrAzT"><h2 class="sc-enXOiP cgxwCt">Additional Information</h2>${rows}</section>`;
        html = appendInsideContainer(html, sectionHtml);
    }

    const extraEdu = education.filter((e) => e.summary);
    if (extraEdu.length) {
        html = html.replace(
            /(<h2[^>]*>Education<\/h2>[\s\S]*?)(<\/section>)/i,
            `$1${extraEdu.map((e) => `<p class="jp-dd-edu-summary">${escapeHtml(e.summary)}</p>`).join('')}$2`
        );
    }

    const css = `
@page { size: A4 portrait; margin: 0; }
body { font-size: 13.5px !important; line-height: 1.4 !important; background: #ffffff !important; }
body > div {
  max-width: 794px !important;
  width: 100% !important;
  padding: 16px 22px !important;
  margin: 0 auto !important;
}
header { margin-bottom: 12px !important; padding-bottom: 9px !important; }
header h1 { font-size: 27px !important; margin-bottom: 4px !important; }
header > div { font-size: 12px !important; gap: 6px 12px !important; }
header > div > span:empty { display: none !important; }
header p { font-size: 12.8px !important; line-height: 1.42 !important; margin-top: 7px !important; }
section { margin-bottom: 11px !important; page-break-inside: auto !important; break-inside: auto !important; }
section:last-child { margin-bottom: 0 !important; }
section h2 { font-size: 13.8px !important; letter-spacing: 0.04em !important; margin-bottom: 6px !important; padding-bottom: 3px !important; }
.jAEYPJ { margin-bottom: 8px !important; page-break-inside: auto !important; }
.jAEYPJ:last-child { margin-bottom: 0 !important; }
.eemBGc { font-size: 14px !important; }
.hlsnGt { font-size: 12.6px !important; }
.jgOrbI { font-size: 11.5px !important; margin-bottom: 3px !important; }
.dnndDB { font-size: 12.4px !important; line-height: 1.38 !important; margin-bottom: 2.5px !important; }
/* ATS fix: static hanging indent instead of position: relative/absolute */
.jlRJbM li {
  position: static !important;
  font-size: 12.6px !important;
  line-height: 1.38 !important;
  margin-bottom: 2px !important;
  padding-left: 14px !important;
  text-indent: -14px !important;
}
.jlRJbM li::before {
  position: static !important;
  display: inline-block !important;
  width: 14px !important;
  text-indent: 0 !important;
  left: auto !important;
}
.gAaTew { margin-bottom: 6px !important; }
.gAaTew strong { font-size: 11.8px !important; margin-bottom: 3.5px !important; }
.ivVfXx { gap: 4px !important; margin-top: 3px !important; }
.eaZOGc { font-size: 10.8px !important; padding: 2px 7px !important; }
.jp-dd-info, .jp-dd-edu-summary { font-size: 12.6px; color: var(--resume-color-secondary, #475569); line-height: 1.4; margin-top: 2px; }
.jp-dd-info strong { color: var(--resume-color-primary, #0f172a); }

body.jp-spacious > div { padding: 22px 28px !important; }
body.jp-spacious .jlRJbM li, body.jp-spacious header p, body.jp-spacious .dnndDB { font-size: 13.5px !important; }

body.jp-compact > div { padding: 12px 18px !important; }
body.jp-compact header { margin-bottom: 9px !important; padding-bottom: 7px !important; }
body.jp-compact section { margin-bottom: 8px !important; }
body.jp-compact .jAEYPJ { margin-bottom: 5.5px !important; }
body.jp-compact .gAaTew { margin-bottom: 4.5px !important; }

body.jp-dense > div { padding: 10px 16px !important; }
body.jp-dense header { margin-bottom: 7px !important; padding-bottom: 5.5px !important; }
body.jp-dense section { margin-bottom: 6px !important; }
body.jp-dense section h2 { margin-bottom: 4.5px !important; }
body.jp-dense .jAEYPJ { margin-bottom: 4.5px !important; }
body.jp-dense .gAaTew { margin-bottom: 3.5px !important; }
body.jp-dense .jlRJbM li { line-height: 1.28 !important; margin-bottom: 1.5px !important; }
body.jp-dense .eaZOGc { padding: 1.5px 6px !important; }

@media print {
  body > div { max-width: 100% !important; width: 100% !important; margin: 0 !important; }
}
`;
    return injectStyle(html, css);
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. ARCHITECTS PORTFOLIO PATCHES
// ─────────────────────────────────────────────────────────────────────────────

function patchArchitectsPortfolio(html, resume) {
    const { education = [] } = resume;

    html = expandHeaderSocialLabels(html);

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
  padding: 18px 24px !important;
  line-height: 1.4 !important;
  /* Use Red Hat Display (theme's secondary geometric font) first to avoid Jost WOFF2 broken line-break hyphen U+FFFD in PDFs */
  font-family: 'Red Hat Display', 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif !important;
}
.fFGsDJ { margin-bottom: 12px !important; padding-bottom: 9px !important; }
.hHqSYz { font-size: 31px !important; line-height: 1.2 !important; margin-bottom: 10px !important; }
.bsbbfD, .bsbbfD a { font-size: 12.2px !important; }
.hGaCUe { font-size: 12.8px !important; line-height: 1.42 !important; margin-top: 7px !important; }
.lbEOJK { margin-bottom: 11px !important; page-break-inside: auto !important; break-inside: auto !important; }
.lbEOJK:last-child { margin-bottom: 0 !important; }
/* ATS fix: static border-bottom & tight letter-spacing so headings stay in place and never split into S K I L L S */
.kgLkLm {
  position: static !important;
  font-size: 12px !important;
  margin: 0 0 8px 0 !important;
  padding-bottom: 4px !important;
  border-bottom: 1px solid #d1d5db !important;
  letter-spacing: 0.06em !important;
}
.kgLkLm::after { display: none !important; content: none !important; }
.bqBksw { grid-template-columns: repeat(3, minmax(0, 1fr)) !important; gap: 7px !important; margin-top: 7px !important; }
.bnnxul { padding: 7px 9px !important; }
.fXSMFD { font-size: 11.8px !important; letter-spacing: 0.04em !important; margin-bottom: 3.5px !important; }
.ivScVE { font-size: 11.8px !important; line-height: 1.36 !important; }
.iJEkyT { padding: 7px 0 !important; }
.ihlWya { margin-bottom: 3.5px !important; }
.bBZgvk { font-size: 14.5px !important; font-weight: 500 !important; }
.hwUjmi { font-size: 12.8px !important; margin-top: 1px !important; }
.kolJon { font-size: 11.8px !important; }
.bgrcRn { font-size: 12.4px !important; line-height: 1.38 !important; margin: 2.5px 0 !important; }
/* ATS fix: static hanging indent instead of position: relative/absolute */
.hoqTkU { margin-top: 3.5px !important; padding-left: 0 !important; }
.hoqTkU li {
  position: static !important;
  font-size: 12.6px !important;
  line-height: 1.38 !important;
  margin: 2px 0 !important;
  padding-left: 18px !important;
  text-indent: -18px !important;
}
.hoqTkU li::before {
  position: static !important;
  display: inline-block !important;
  width: 18px !important;
  text-indent: 0 !important;
  left: auto !important;
}
.flrHFw { padding: 5px 0 !important; }
.hqIESs { font-size: 14px !important; font-weight: 500 !important; margin-bottom: 2px !important; }
.iKHWsW { font-size: 12.8px !important; margin-bottom: 2px !important; }
.iOHEGa { font-size: 11.8px !important; }
.jp-ap-edu-extra { font-size: 12.4px; color: #4b5563; margin-top: 2px; line-height: 1.36; }
.jp-ap-edu-extra strong { color: #111827; font-weight: 500; }

body.jp-spacious .PtRBV { padding: 24px 30px !important; }
body.jp-spacious .hoqTkU li, body.jp-spacious .hGaCUe { font-size: 13.5px !important; }

body.jp-compact .PtRBV { padding: 13px 20px !important; }
body.jp-compact .fFGsDJ { margin-bottom: 9px !important; padding-bottom: 7px !important; }
body.jp-compact .lbEOJK { margin-bottom: 8px !important; }
body.jp-compact .kgLkLm { margin-bottom: 6px !important; }
body.jp-compact .iJEkyT { padding: 5.5px 0 !important; }
body.jp-compact .bnnxul { padding: 5.5px 8px !important; }

body.jp-dense .PtRBV { padding: 10px 16px !important; }
body.jp-dense .fFGsDJ { margin-bottom: 7px !important; padding-bottom: 5.5px !important; }
body.jp-dense .lbEOJK { margin-bottom: 6px !important; }
body.jp-dense .kgLkLm { margin-bottom: 5px !important; }
body.jp-dense .iJEkyT { padding: 4.5px 0 !important; }
body.jp-dense .bqBksw { gap: 5px !important; margin-top: 5px !important; }
body.jp-dense .bnnxul { padding: 4.5px 7px !important; }
body.jp-dense .hoqTkU li { line-height: 1.28 !important; margin: 1.5px 0 !important; }

@media print {
  .PtRBV { background: #fafaf9 !important; padding: 15px 20px !important; max-width: 100% !important; width: 100% !important; margin: 0 !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
  body.jp-compact .PtRBV { padding: 12px 18px !important; }
  body.jp-dense .PtRBV { padding: 10px 16px !important; }
}
`;
    return injectStyle(html, css);
}

// ─────────────────────────────────────────────────────────────────────────────
// 6. SALES HUNTER PATCHES
// ─────────────────────────────────────────────────────────────────────────────

function patchSalesHunter(html, resume) {
    const { education = [] } = resume;

    html = expandHeaderSocialLabels(html);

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
  padding: 16px 22px !important;
}
.imgvfr { margin-bottom: 11px !important; padding-bottom: 9px !important; }
.luJFd { font-size: 31px !important; margin-bottom: 4px !important; }
.kqnLIf, .kqnLIf a { font-size: 12.2px !important; }
.fmCgiS { font-size: 12.6px !important; line-height: 1.4 !important; margin-top: 7px !important; }
.lbEOJK { margin-bottom: 10px !important; page-break-inside: auto !important; break-inside: auto !important; }
.lbEOJK:last-child { margin-bottom: 0 !important; }
.cTTpLe { font-size: 14.5px !important; letter-spacing: 0.03em !important; margin: 0 0 7px 0 !important; padding-bottom: 3.5px !important; }
.kKDqow { grid-template-columns: repeat(3, minmax(0, 1fr)) !important; gap: 6.5px !important; }
.bWhopT { padding: 7px 9px !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
.keZNrQ { font-size: 11.8px !important; margin-bottom: 2.5px !important; }
.bvjGpd { font-size: 11.4px !important; line-height: 1.34 !important; }
.hVasfh { margin-bottom: 7px !important; padding: 7px 10px !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
.esxuYq { margin-bottom: 3.5px !important; }
.dRiFHs { font-size: 14.2px !important; }
.eZXeBB { font-size: 12.8px !important; margin-top: 1px !important; }
.cypdUZ { font-size: 11.8px !important; }
.eaLhfm { font-size: 12.4px !important; line-height: 1.36 !important; margin: 2.5px 0 !important; }
/* ATS fix: static hanging indent instead of position: relative/absolute */
.fPymmu { margin-top: 3.5px !important; }
.fPymmu li {
  position: static !important;
  font-size: 12.5px !important;
  line-height: 1.36 !important;
  margin: 2.5px 0 !important;
  padding-left: 16px !important;
  text-indent: -16px !important;
  font-weight: 500 !important;
}
.fPymmu li::before {
  position: static !important;
  display: inline-block !important;
  width: 16px !important;
  text-indent: 0 !important;
  left: auto !important;
  top: auto !important;
  font-size: 9px !important;
  vertical-align: 1px !important;
}
.fPymmu li strong { font-size: 12.7px !important; }
.lbmnni { margin-bottom: 7px !important; padding: 7px 10px !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
.grHXzq { font-size: 14px !important; margin-bottom: 2px !important; }
.hVsiaE { font-size: 12.5px !important; margin-bottom: 2px !important; }
.iAucYS { font-size: 11.8px !important; }
.jp-sh-edu-extra { font-size: 12.2px; color: #374151; margin-top: 2.5px; line-height: 1.35; }
.jp-sh-edu-extra strong { color: #111827; }

body.jp-spacious .cRzHef { padding: 22px 28px !important; }
body.jp-spacious .fPymmu li, body.jp-spacious .fmCgiS { font-size: 13.4px !important; }

body.jp-compact .cRzHef { padding: 12px 18px !important; }
body.jp-compact .imgvfr { margin-bottom: 8px !important; padding-bottom: 6.5px !important; }
body.jp-compact .lbEOJK { margin-bottom: 7.5px !important; }
body.jp-compact .hVasfh, body.jp-compact .lbmnni { margin-bottom: 5.5px !important; padding: 5.5px 8.5px !important; }
body.jp-compact .bWhopT { padding: 5.5px 8px !important; }

body.jp-dense .cRzHef { padding: 10px 16px !important; }
body.jp-dense .imgvfr { margin-bottom: 6.5px !important; padding-bottom: 5px !important; }
body.jp-dense .lbEOJK { margin-bottom: 5.5px !important; }
body.jp-dense .cTTpLe { margin-bottom: 5px !important; }
body.jp-dense .kKDqow { gap: 5px !important; }
body.jp-dense .bWhopT { padding: 4.5px 7px !important; }
body.jp-dense .hVasfh, body.jp-dense .lbmnni { margin-bottom: 4.5px !important; padding: 4.5px 8px !important; }
body.jp-dense .fPymmu li { line-height: 1.28 !important; margin: 1.5px 0 !important; }

@media print {
  .cRzHef { padding: 14px 20px !important; max-width: 100% !important; width: 100% !important; margin: 0 !important; }
  body.jp-compact .cRzHef { padding: 12px 18px !important; }
  body.jp-dense .cRzHef { padding: 10px 16px !important; }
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
            return patchStackOverflow(html);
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
