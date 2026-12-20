'use strict';

const { applyThemePatches } = require('../../services/jsonresume-theme-patches');

const SAMPLE_RESUME = {
    basics: {
        name: 'Sagi Evroni',
        email: 'sagi.evroni@gmail.com',
        phone: '050-1234567',
        url: '',
        profiles: [
            { network: 'LinkedIn', url: 'https://linkedin.com/in/sagiev' },
            { network: 'GitHub', url: 'https://github.com/SagiEv' },
        ],
    },
    work: [
        {
            position: 'Military Service',
            name: 'Artillery Corps',
            company: 'Artillery Corps',
            highlights: ['Led 12-soldier team', 'Maintained field communications'],
        },
    ],
    education: [
        {
            institution: 'Ben-Gurion University',
            studyType: 'B.Sc.',
            area: 'Software Engineering',
            score: '88',
            gpa: '88',
            courses: ['Operating Systems', 'Databases'],
            summary: 'Dean Honor List',
        },
    ],
    projects: [
        {
            name: 'JobPilot',
            description: 'Node.js, FastAPI, React',
            highlights: ['Deployed on Oracle Cloud', 'Built AI tailoring pipeline'],
            summary: '',
        },
    ],
    interests: [
        { name: 'Languages', keywords: ['Hebrew (Native)', 'English (Highly proficient)'] },
    ],
};

describe('jsonresume-theme-patches', () => {
    it('patches claude with phone, work highlights, project highlights, education GPA/summary, and interests', () => {
        const html = [
            '<html><head></head><body><div class="container">',
            '<header class="header"><h1>Sagi Evroni</h1><div class="contact-row"><span>email</span></div></header>',
            '<section class="section"><div class="section-title">Education</div><div class="entry"><div class="entry-header">BGU</div></div></section>',
            '<section class="section"><div class="section-title">Projects</div><div class="projects-grid"><div class="project-card"><h3>JobPilot</h3><p>Node.js</p></div></div></section>',
            '<section class="section"><div class="section-title">Experience</div><div class="entry"><div class="entry-header">Military Service</div></div></section>',
            '</div></body></html>',
        ].join('');

        const patched = applyThemePatches(html, 'claude', SAMPLE_RESUME);
        expect(patched).toContain('050-1234567');
        expect(patched).toContain('Led 12-soldier team');
        expect(patched).toContain('Deployed on Oracle Cloud');
        expect(patched).toContain('GPA:</strong> 88');
        expect(patched).toContain('Dean Honor List');
        expect(patched).toContain('Additional Information');
        expect(patched).toContain('Hebrew (Native), English (Highly proficient)');
    });

    it('patches developer-mono with contact links in header, full interests line, and education coursework', () => {
        const html = [
            '<html><head></head><body><div>',
            '<header><h1>Sagi Evroni</h1><div class="sc-eoaQPq eYOTmY"></div></header>',
            '<section><h2>Education</h2><div>BGU</div></section>',
            '<section><h2>Interests</h2><div><div>Languages</div></div></section>',
            '</div></body></html>',
        ].join('');

        const patched = applyThemePatches(html, 'developer-mono', SAMPLE_RESUME);
        expect(patched).toContain('sagi.evroni@gmail.com');
        expect(patched).toContain('050-1234567');
        expect(patched).toContain('linkedin.com/in/sagiev');
        expect(patched).toContain('github.com/SagiEv');
        expect(patched).toContain('<strong>Languages:</strong> Hebrew (Native), English (Highly proficient)');
        expect(patched).toContain('Operating Systems, Databases');
    });

    it('patches data-driven with interests section and readable font size overrides', () => {
        const html = '<html><head></head><body><div class="sc-flkahu jHZfpz"><header></header><section><h2>Education</h2></section></div></body></html>';
        const patched = applyThemePatches(html, 'data-driven', SAMPLE_RESUME);
        expect(patched).toContain('Additional Information');
        expect(patched).toContain('Hebrew (Native), English (Highly proficient)');
        expect(patched).toContain('font-size: 13.5px !important');
        expect(patched).toContain('body.jp-spacious');
    });

    it('patches architects-portfolio and sales-hunter with education extras and compact A4 CSS', () => {
        const apHtml = '<html><head></head><body><div class="PtRBV"><section><h2>Education</h2><div>BGU</div></section></div></body></html>';
        const apPatched = applyThemePatches(apHtml, 'architects-portfolio', SAMPLE_RESUME);
        expect(apPatched).toContain('GPA:</strong> 88');
        expect(apPatched).toContain('Operating Systems, Databases');

        const shHtml = '<html><head></head><body><div class="cRzHef"><section><h2>Education</h2><div class="lbmnni">BGU</div></section></div></body></html>';
        const shPatched = applyThemePatches(shHtml, 'sales-hunter', SAMPLE_RESUME);
        expect(shPatched).toContain('Operating Systems, Databases');
    });
});
