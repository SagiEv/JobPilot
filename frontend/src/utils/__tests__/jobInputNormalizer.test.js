import { describe, it, expect } from 'vitest';
import {
    parseJobJson,
    formatJobInputForAi,
    normalizeJobInput,
} from '../jobInputNormalizer';

const SAMPLE_JSON = JSON.stringify({
    company: 'Gini-Apps',
    roleTitle: 'Fullstack Developer',
    jobLink: 'https://www.linkedin.com/jobs/view/4446836244/',
    description:
        'A growing technology company is looking for a Full Stack Developer.\n\nResponsibilities\n\n- Develop end-to-end features using PHP/Laravel and React.',
    location: 'Tel Aviv-Yafo, Tel Aviv District, Israel (Hybrid)',
});

describe('frontend jobInputNormalizer', () => {
    it('parses Gini-Apps JSON paste format accurately', () => {
        const parsed = parseJobJson(SAMPLE_JSON);
        expect(parsed).toEqual({
            company: 'Gini-Apps',
            roleTitle: 'Fullstack Developer',
            jobLink: 'https://www.linkedin.com/jobs/view/4446836244/',
            location: 'Tel Aviv-Yafo, Tel Aviv District, Israel (Hybrid)',
            description: expect.stringContaining('PHP/Laravel and React'),
        });
    });

    it('supports fenced json and returns null on normal plain text', () => {
        const parsed = parseJobJson('```json\n' + SAMPLE_JSON + '\n```');
        expect(parsed.company).toBe('Gini-Apps');
        expect(parseJobJson('We are hiring a Fullstack Engineer')).toBeNull();
    });

    it('formats structured metadata + description for AI prompt', () => {
        const res = normalizeJobInput(SAMPLE_JSON);
        expect(res.isJson).toBe(true);
        expect(res.normalizedText).toContain('Role: Fullstack Developer');
        expect(res.normalizedText).toContain('Company: Gini-Apps');
        expect(res.normalizedText).toContain('Location: Tel Aviv-Yafo, Tel Aviv District, Israel (Hybrid)');
        expect(res.normalizedText).toContain('Job Link: https://www.linkedin.com/jobs/view/4446836244/');
        expect(res.normalizedText).toContain('Job Description:\nA growing technology company');
    });

    it('returns plain description when no metadata is supplied', () => {
        expect(formatJobInputForAi({ description: 'Plain JD' })).toBe('Plain JD');
    });
});
