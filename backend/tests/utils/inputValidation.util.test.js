'use strict';

const {
    validateEntityName,
    validateProseText,
    validateInsightLines,
    validateOptionalUrl,
    validateOptionalEmail,
    validateOptionalPhone,
    validateCvSectionHtml,
    normalizeApplicationStatus,
    normalizeInterviewStage,
} = require('../../utils/inputValidation.util');
const { createApplicationSchema, updateApplicationSchema } = require('../../schemas/applicationSchemas');
const { createInterviewSchema, updateInterviewSchema } = require('../../schemas/interviewSchemas');
const { createContactSchema } = require('../../schemas/contactSchemas');
const { sanitizeCvData } = require('../../utils/cvInputGuard.util');

describe('inputValidation.util & Zod schemas', () => {
    it('allows valid English, Hebrew, and short real-world company/role names while rejecting spaces and gibberish', () => {
        expect(validateEntityName('  HP  ', { label: 'Company', required: true })).toEqual({
            valid: true,
            value: 'HP',
            error: null,
        });
        expect(validateEntityName('EY', { label: 'Company', required: true }).valid).toBe(true);
        expect(validateEntityName('F5', { label: 'Company', required: true }).valid).toBe(true);
        expect(validateEntityName('אלביט מערכות', { label: 'Company', required: true }).valid).toBe(true);
        expect(validateEntityName('QA', { label: 'Role', required: true }).valid).toBe(true);

        expect(validateEntityName('   ', { label: 'Company', required: true }).valid).toBe(false);
        expect(validateEntityName('a', { label: 'Company', required: true }).valid).toBe(false);
        expect(validateEntityName('...', { label: 'Company', required: true }).valid).toBe(false);
        expect(validateEntityName('aaaaaa', { label: 'Company', required: true }).valid).toBe(false);
        expect(validateEntityName('a!@#$%^&*', { label: 'Company', required: true }).valid).toBe(false);
    });

    it('validates interview insight lines (blocks single chars, punctuation-only, repeated spam; allows Hebrew & English)', () => {
        expect(validateInsightLines('Clear STAR answers\nשיחה מעולה עם המגייסת', { label: 'Keep' })).toEqual({
            valid: true,
            lines: ['Clear STAR answers', 'שיחה מעולה עם המגייסת'],
            error: null,
        });
        expect(validateInsightLines('a', { label: 'Keep' }).valid).toBe(false);
        expect(validateInsightLines('...', { label: 'Keep' }).valid).toBe(false);
        expect(validateInsightLines('12345', { label: 'Keep' }).valid).toBe(false);
        expect(validateInsightLines('Good line\nx', { label: 'Improve' }).valid).toBe(false);
        expect(validateInsightLines('A'.repeat(20) + ' ' + 'word '.repeat(110), { label: 'Improve' }).valid).toBe(true); // ~570 chars (<= 650)
        expect(validateInsightLines('word '.repeat(140), { label: 'Improve' }).valid).toBe(false); // 700 chars (> 650)
        const twentyOneLines = Array.from({ length: 21 }, (_, i) => `Valid point number ${i + 1}`).join('\n');
        expect(validateInsightLines(twentyOneLines, { label: 'Keep' }).valid).toBe(false); // > 20 points
    });

    it('validates optional URLs, emails, phones, and prose descriptions', () => {
        expect(validateOptionalUrl('').valid).toBe(true);
        expect(validateOptionalUrl('https://jobs.example.com/123').valid).toBe(true);
        expect(validateOptionalUrl('github.com/user').valid).toBe(true);
        expect(validateOptionalUrl('gh.com/me').value).toBe('gh.com/me');
        expect(validateOptionalUrl('not-a-url').valid).toBe(false);
        expect(validateOptionalUrl('ftp://bad.com').valid).toBe(false);
        expect(validateOptionalUrl('javascript:alert(1)').valid).toBe(false);

        expect(validateOptionalEmail('').valid).toBe(true);
        expect(validateOptionalEmail('jane@corp.com').valid).toBe(true);
        expect(validateOptionalEmail('bad@c').valid).toBe(false);

        expect(validateOptionalPhone('').valid).toBe(true);
        expect(validateOptionalPhone('+972 50-123-4567').valid).toBe(true);
        expect(validateOptionalPhone('abc').valid).toBe(false);
        expect(validateOptionalPhone('123').valid).toBe(false);

        expect(validateProseText('', { label: 'Description', required: false }).valid).toBe(true);
        expect(validateProseText('short', { label: 'Description', required: false }).valid).toBe(false);
        expect(validateProseText('Building distributed Node.js services', { label: 'Description', required: false }).valid).toBe(true);
    });

    it('strictly enforces Application status and stage allowlists (blocks tampered POST/PUT)', () => {
        expect(normalizeApplicationStatus('applied')).toBe('Applied');
        expect(normalizeApplicationStatus('InventedStatus')).toBeNull();
        expect(normalizeInterviewStage('')).toBe('');
        expect(normalizeInterviewStage('HR Interview')).toBe('HR Interview');
        expect(normalizeInterviewStage('Recruiter / HR Screen')).toBe('Recruiter / HR Screen');
        expect(normalizeInterviewStage('Technical Interview')).toBe('Technical Interview');
        expect(normalizeInterviewStage('Hacked Stage')).toBeNull();

        const validCreate = createApplicationSchema.parse({
            company: '  Google  ',
            role_id: '  Backend Engineer  ',
            status: 'Applied',
            stage: '',
            link: '',
        });
        expect(validCreate.company).toBe('Google');
        expect(validCreate.role_id).toBe('Backend Engineer');

        expect(() =>
            createApplicationSchema.parse({ company: 'Google', role_id: 'SWE', status: 'FakeStatus' })
        ).toThrow();
        expect(() =>
            updateApplicationSchema.parse({ status: 'Interviewing', stage: 'FakeStage' })
        ).toThrow();
        expect(() =>
            createApplicationSchema.parse({ company: '   ', role_id: 'SWE', status: 'Applied' })
        ).toThrow();
    });

    it('enforces Interview Insights cross-field rule (at least one Keep or Improve point on create; allows quick decision update)', () => {
        expect(() =>
            createInterviewSchema.parse({ company: 'Google', keep: '', improve: '' })
        ).toThrow(/at least one valid point/i);

        const okCreate = createInterviewSchema.parse({
            company: '  Google  ',
            stage: '',
            keep: '  Good system design  ',
            improve: '',
        });
        expect(okCreate.company).toBe('Google');
        expect(okCreate.stage).toBeNull();

        const okQuickDecision = updateInterviewSchema.parse({ decision: 'passed' });
        expect(okQuickDecision.decision).toBe('passed');
    });

    it('enforces Contact schema constraints (rejects blank/gibberish name, bad email/phone/URL)', () => {
        expect(() => createContactSchema.parse({ name: '   ' })).toThrow();
        expect(() => createContactSchema.parse({ name: 'Jane Doe', phone: 'notaphone' })).toThrow();
        expect(() => createContactSchema.parse({ name: 'Jane Doe', linkedin: 'badlink' })).toThrow();

        const ok = createContactSchema.parse({
            name: '  Jane Doe  ',
            company: '',
            phone: '+972-50-555-1234',
            email: 'jane@example.com',
            linkedin: 'https://linkedin.com/in/janedoe',
        });
        expect(ok.name).toBe('Jane Doe');
    });

    it('validates CV sections: allows empty/cleared and concise tech terms (SQL, C++), rejects single char & symbol-only spam', () => {
        expect(validateCvSectionHtml('<p><br></p>', { label: 'Summary' }).isEmpty).toBe(true);
        expect(validateCvSectionHtml('<p>   &nbsp; </p>', { label: 'Summary' }).isEmpty).toBe(true);
        expect(validateCvSectionHtml('<p>SQL</p>', { label: 'Technical Skills' }).valid).toBe(true);
        expect(validateCvSectionHtml('<p>C++</p>', { label: 'Technical Skills' }).valid).toBe(true);

        expect(validateCvSectionHtml('<p>a</p>', { label: 'Summary' }).valid).toBe(false);
        expect(validateCvSectionHtml('<p>...</p>', { label: 'Summary' }).valid).toBe(false);
        expect(validateCvSectionHtml('<p>zzzzz</p>', { label: 'Summary' }).valid).toBe(false);

        expect(sanitizeCvData({ summary: '<p><br></p>' })).toEqual({ summary: '' });
        expect(() => sanitizeCvData({ summary: '<p>x</p>' })).toThrow(/at least 3 meaningful characters/i);
    });
});
