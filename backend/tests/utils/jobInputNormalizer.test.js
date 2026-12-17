'use strict';

const {
    parseJobJson,
    formatJobInputForAi,
    normalizeJobInput,
} = require('../../utils/jobInputNormalizer');

const GINI_SAMPLE = JSON.stringify({
    company: 'Gini-Apps',
    roleTitle: 'Fullstack Developer',
    jobLink: 'https://www.linkedin.com/jobs/view/4446836244/',
    description:
        'A growing technology company is looking for a Full Stack Developer.\n\nRequirements:\n- PHP/Laravel\n- React',
    location: 'Tel Aviv-Yafo, Tel Aviv District, Israel (Hybrid)',
});

describe('backend jobInputNormalizer', () => {
    it('parses the standard JobPilot JSON format', () => {
        const parsed = parseJobJson(GINI_SAMPLE);
        expect(parsed).toEqual({
            company: 'Gini-Apps',
            roleTitle: 'Fullstack Developer',
            jobLink: 'https://www.linkedin.com/jobs/view/4446836244/',
            location: 'Tel Aviv-Yafo, Tel Aviv District, Israel (Hybrid)',
            description: expect.stringContaining('Full Stack Developer'),
        });
    });

    it('handles markdown-fenced JSON and single-item arrays', () => {
        const fenced = '```json\n' + `[${GINI_SAMPLE}]` + '\n```';
        const parsed = parseJobJson(fenced);
        expect(parsed.company).toBe('Gini-Apps');
        expect(parsed.roleTitle).toBe('Fullstack Developer');
    });

    it('merges separate responsibilities/requirements/skills arrays into description', () => {
        const raw = JSON.stringify({
            title: 'Backend Engineer',
            company_name: 'Acme',
            description: 'Build APIs.',
            responsibilities: ['Design services', 'Review PRs'],
            requirements: ['Node.js', 'PostgreSQL'],
            skills: ['Express', 'Redis'],
        });

        const parsed = parseJobJson(raw);
        expect(parsed.roleTitle).toBe('Backend Engineer');
        expect(parsed.company).toBe('Acme');
        expect(parsed.description).toContain('Responsibilities:\n- Design services');
        expect(parsed.description).toContain('Requirements:\n- Node.js');
        expect(parsed.description).toContain('Skills: Express, Redis');
    });

    it('returns null for plain text or unrelated JSON', () => {
        expect(parseJobJson('Looking for a React developer')).toBeNull();
        expect(parseJobJson('{"foo":"bar"}')).toBeNull();
        expect(parseJobJson('{invalid json}')).toBeNull();
    });

    it('normalizes JSON into structured natural-language prompt text', () => {
        const res = normalizeJobInput(GINI_SAMPLE);
        expect(res.isJson).toBe(true);
        expect(res.metadata.company).toBe('Gini-Apps');
        expect(res.normalizedText).toContain('Role: Fullstack Developer');
        expect(res.normalizedText).toContain('Company: Gini-Apps');
        expect(res.normalizedText).toContain('Location: Tel Aviv-Yafo, Tel Aviv District, Israel (Hybrid)');
        expect(res.normalizedText).toContain('Job Description:\nA growing technology company');
    });

    it('passes plain text through unchanged', () => {
        const res = normalizeJobInput('  Senior Backend Engineer role  ');
        expect(res.isJson).toBe(false);
        expect(res.metadata).toBeNull();
        expect(res.normalizedText).toBe('Senior Backend Engineer role');
    });

    it('formats partial metadata cleanly', () => {
        expect(formatJobInputForAi({ description: 'Just text' })).toBe('Just text');
    });
});
