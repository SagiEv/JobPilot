import { describe, it, expect } from 'vitest';
import {
    validateEntityName,
    validateCvFileName,
    validateProseText,
    validateInsightLines,
    validateOptionalUrl,
    validateOptionalEmail,
    validateOptionalPhone,
    validateCvSectionHtml,
    normalizeApplicationStatus,
    normalizeInterviewStage,
    extractApiValidationError,
    getFriendlyAuthError,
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

        expect(validateCvFileName('CV.pdf', { required: true }).valid).toBe(true);
        expect(validateCvFileName('x.pdf', { required: true }).valid).toBe(false);
        expect(validateCvFileName('a', { required: true }).valid).toBe(false);
        expect(validateCvFileName('', { required: false }).valid).toBe(true);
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

        // Prefers apiClient-formatted data.error over generic data.message
        expect(
            extractApiValidationError({
                response: { data: { message: 'Invalid request data', error: 'Role title is too short.' } },
            })
        ).toBe('Role title is too short.');

        // Never leaks raw Axios status code strings to UI
        expect(
            extractApiValidationError(
                { message: 'Request failed with status code 500' },
                'Failed to save changes.'
            )
        ).toBe('Failed to save changes.');

        // Translates raw transport errors into friendly copy
        expect(extractApiValidationError({ message: 'Network Error' })).toMatch(/Unable to reach the server/i);
        expect(extractApiValidationError({ message: 'timeout of 30000ms exceeded' })).toMatch(/timed out/i);

        // Auth error mapper translates common Supabase errors cleanly
        expect(getFriendlyAuthError({ message: 'Invalid login credentials' })).toMatch(/Invalid email or password/i);
        expect(getFriendlyAuthError({ message: 'Email not confirmed' })).toMatch(/confirm your email/i);
        expect(getFriendlyAuthError({ message: 'New password should be different from the old password.' })).toMatch(/different from your current one/i);
        expect(getFriendlyAuthError({ message: 'Request failed with status code 500' }, 'Auth failed.')).toBe('Auth failed.');
    });
});
