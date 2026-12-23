import { describe, it, expect } from 'vitest';
import {
    validateEntityName,
    validateProseText,
    validateInsightLines,
    validateOptionalUrl,
    validateOptionalEmail,
    validateOptionalPhone,
    validateCvSectionHtml,
    normalizeApplicationStatus,
    normalizeInterviewStage,
    extractApiValidationError,
} from '../inputValidation';

describe('frontend inputValidation', () => {
    it('accepts valid short names & Hebrew and rejects whitespace/single-char/gibberish', () => {
        expect(validateEntityName('  HP ', { label: 'Company', required: true })).toEqual({
            valid: true,
            value: 'HP',
            error: null,
        });
        expect(validateEntityName('דני כהן', { label: 'Name', required: true, requireLetter: true }).valid).toBe(true);
        const blankCheck = validateEntityName('   ', { label: 'Company', required: true });
        expect(blankCheck.valid).toBe(false);
        expect(blankCheck.error).toMatch(/cannot be blank or spaces only/i);
        const emptyCheck = validateEntityName('', { label: 'Company', required: true });
        expect(emptyCheck.valid).toBe(false);
        expect(emptyCheck.error).toBe('Company is required.');
        expect(validateEntityName('a', { label: 'Company', required: true }).valid).toBe(false);
        expect(validateEntityName('????', { label: 'Company', required: true }).valid).toBe(false);
    });

    it('validates insight lines and CV sections consistently with backend', () => {
        expect(validateInsightLines('Explained architecture clearly', { label: 'Keep' }).valid).toBe(true);
        expect(validateInsightLines('a', { label: 'Keep' }).valid).toBe(false);
        expect(validateInsightLines('---', { label: 'Improve' }).valid).toBe(false);

        expect(validateCvSectionHtml('<p><br></p>', { label: 'Summary' }).isEmpty).toBe(true);
        expect(validateCvSectionHtml('<p>AWS</p>', { label: 'Technical Skills' }).valid).toBe(true);
        expect(validateCvSectionHtml('<p>x</p>', { label: 'Summary' }).valid).toBe(false);
        expect(validateCvSectionHtml('<p>!!!!!</p>', { label: 'Summary' }).valid).toBe(false);
    });

    it('validates enums, contact fields, prose, and API error extraction', () => {
        expect(normalizeApplicationStatus('Applied')).toBe('Applied');
        expect(normalizeApplicationStatus('FakeStatus')).toBeNull();
        expect(normalizeInterviewStage('')).toBe('');
        expect(normalizeInterviewStage('Online Test')).toBe('Online Test');
        expect(normalizeInterviewStage('Invented')).toBeNull();

        expect(validateOptionalUrl('https://linkedin.com/in/test').valid).toBe(true);
        expect(validateOptionalUrl('github.com/user').valid).toBe(true);
        expect(validateOptionalUrl('nope').valid).toBe(false);
        expect(validateOptionalUrl('javascript:alert(1)').valid).toBe(false);
        expect(validateOptionalEmail('user@test.com').valid).toBe(true);
        expect(validateOptionalEmail('user@t').valid).toBe(false);
        expect(validateOptionalPhone('050-123-4567').valid).toBe(true);
        expect(validateOptionalPhone('12').valid).toBe(false);
        expect(validateProseText('short', { label: 'Description' }).valid).toBe(false);

        expect(
            extractApiValidationError({
                response: { data: { message: 'Invalid request data', details: [{ field: 'company', issue: 'Company is required.' }] } },
            })
        ).toBe('Company is required.');
    });
});
