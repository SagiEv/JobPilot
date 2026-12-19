import { describe, it, expect, vi } from 'vitest';

vi.mock('../../supabaseClient', () => ({
    supabase: {
        auth: {
            getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
            refreshSession: vi.fn().mockResolvedValue({ data: { session: null } }),
        },
    },
}));

import { formatApiErrorData } from '../apiClient';

describe('formatApiErrorData', () => {
    it('formats a single Zod validation issue cleanly without technical prefixes', () => {
        const data = {
            status: 'error',
            message: 'Invalid request data',
            details: [{ field: 'email', issue: 'Please enter a valid email address' }],
        };

        formatApiErrorData(data);

        expect(data.error).toBe('Please enter a valid email address');
        expect(data.details).toHaveLength(1);
    });

    it('joins multiple Zod validation issues into a readable sentence', () => {
        const data = {
            status: 'error',
            message: 'Invalid request data',
            details: [
                { field: 'email', issue: 'Please enter a valid email address' },
                { field: 'password', issue: 'Password must be at least 8 characters' },
            ],
        };

        formatApiErrorData(data);

        expect(data.error).toBe('Please enter a valid email address. Password must be at least 8 characters');
    });

    it('falls back to data.message when details are absent', () => {
        const data = {
            status: 'error',
            message: 'Too many password reset requests. Please wait a few minutes and try again.',
        };

        formatApiErrorData(data);

        expect(data.error).toBe('Too many password reset requests. Please wait a few minutes and try again.');
    });

    it('preserves existing data.error when details are absent', () => {
        const data = {
            error: 'Invalid login credentials',
            message: 'Generic message',
        };

        formatApiErrorData(data);

        expect(data.error).toBe('Invalid login credentials');
    });
});
