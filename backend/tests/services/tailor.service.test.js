'use strict';

const {
    buildBaseCvFromProfile,
    rankByKeywordOverlap,
    normalizeProjectForAi,
} = require('../../services/tailor.service');

describe('tailor.service — buildBaseCvFromProfile', () => {
    it('builds complete CV text from personal info and cv_data even when profile.cv is a filename without .pdf', () => {
        const profile = {
            name: 'Sagi Evroni',
            email: 'sagi@example.com',
            phone: '050-1234567',
            linkedin: 'https://linkedin.com/in/sagi',
            website: 'https://github.com/sagi',
            cv: 'Sagi_Evroni_CV', // filename without .pdf extension!
            cv_data: {
                summary: '<p>Fullstack engineer with 3 years of experience.</p>',
                technicalSkills: '<p>Languages: Python, JavaScript, SQL</p>',
                experience: '<p><strong>Software Engineer – RealCompany</strong></p><ul><li>Built Node.js APIs</li></ul>',
                education: '<p>B.Sc. Computer Science, TAU</p>',
            },
        };

        const baseCv = buildBaseCvFromProfile(profile);
        expect(baseCv).toContain('# Sagi Evroni');
        expect(baseCv).toContain('sagi@example.com');
        expect(baseCv).toContain('## Summary');
        expect(baseCv).toContain('Fullstack engineer with 3 years of experience.');
        expect(baseCv).toContain('## Experience');
        expect(baseCv).toContain('Software Engineer – RealCompany');
        expect(baseCv).toContain('- Built Node.js APIs');
        expect(baseCv).not.toContain('Sagi_Evroni_CV');
        expect(baseCv).not.toContain('<p>');
    });

    it('ignores short filename-only profile.cv when cv_data is empty', () => {
        const baseCv = buildBaseCvFromProfile({
            name: 'Sagi Evroni',
            cv: 'Sagi_CV',
            cv_data: {},
        });
        expect(baseCv).toBe('# Sagi Evroni');
        expect(baseCv).not.toContain('Sagi_CV');
    });
});

describe('tailor.service — rankByKeywordOverlap', () => {
    it('ranks job-relevant items first and respects the cap', () => {
        const projects = [
            { title: 'Baking Blog', tech_stack: 'WordPress', description: 'Recipes site' },
            { title: 'CI/CD Pipeline Debugger', tech_stack: 'Docker, Linux, Python', description: 'Log analyzer for Jenkins' },
            { title: 'Photo Gallery', tech_stack: 'CSS', description: 'Static images' },
            { title: 'K8s Monitoring Tool', tech_stack: 'Kubernetes, Bash, AWS', description: 'SRE observability' },
        ];
        const jd = 'Developer Support Engineer: Linux, Docker, Kubernetes, Python, Bash, CI/CD Jenkins';
        const ranked = rankByKeywordOverlap(
            projects,
            jd,
            (p) => `${p.title} ${p.tech_stack} ${p.description}`,
            2
        );
        expect(ranked).toHaveLength(2);
        expect(ranked.map((p) => p.title)).toEqual(['CI/CD Pipeline Debugger', 'K8s Monitoring Tool']);
    });
});

describe('tailor.service — normalizeProjectForAi', () => {
    it('normalizes real Supabase projects schema (name, tech, bullets) for AI prompts', () => {
        const normalized = normalizeProjectForAi({
            id: 1,
            name: 'TubeFlow',
            tech: 'React, Node.js, Gemini',
            bullets: ['Automated video pipeline', 'Built dashboard'],
        });

        expect(normalized.title).toBe('TubeFlow');
        expect(normalized.name).toBe('TubeFlow');
        expect(normalized.tech_stack).toBe('React, Node.js, Gemini');
        expect(normalized.tech).toBe('React, Node.js, Gemini');
        expect(normalized.description).toBe('Automated video pipeline Built dashboard');
        expect(normalized.bullets).toEqual(['Automated video pipeline', 'Built dashboard']);
    });
});
