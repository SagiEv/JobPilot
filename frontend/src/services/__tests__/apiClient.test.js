import { describe, it, expect, vi } from 'vitest';

vi.mock('../../supabaseClient', () => ({
    supabase: {
        auth: {
            getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
            refreshSession: vi.fn().mockResolvedValue({ data: { session: null } }),
        },
    },
}));

import apiClient, {
    formatApiErrorData,
    isBackendUnavailableError,
    BACKEND_UNREACHABLE_EVENT,
} from '../apiClient';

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

describe('apiClient FormData interceptor', () => {
    it('keeps FormData payloads intact and clears Content-Type so the browser sets multipart boundary', async () => {
        let capturedConfig = null;
        const formData = new FormData();
        formData.append('file', new Blob(['company,role\nAcme,SWE'], { type: 'text/csv' }), 'apps.csv');
        formData.append('type', 'applications');

        await apiClient.post('/api/csv/upload', formData, {
            adapter: async (config) => {
                capturedConfig = config;
                return { data: { success: true }, status: 200, statusText: 'OK', headers: {}, config };
            },
        });

        expect(capturedConfig.data).toBeInstanceOf(FormData);
        expect(capturedConfig.headers.toJSON()['Content-Type']).toBeUndefined();
    });

    it('keeps application/json Content-Type for plain JSON payloads', async () => {
        let capturedConfig = null;

        await apiClient.post('/api/applications', { company: 'Acme' }, {
            adapter: async (config) => {
                capturedConfig = config;
                return { data: { success: true }, status: 200, statusText: 'OK', headers: {}, config };
            },
        });

        expect(capturedConfig.headers.toJSON()['Content-Type']).toBe('application/json');
        expect(capturedConfig.data).toBe(JSON.stringify({ company: 'Acme' }));
    });
});

describe('apiClient backend outage detection', () => {
    it('classifies network errors and 502/503/504 as backend-unavailable, ignoring 4xx/500 and cancels', () => {
        expect(isBackendUnavailableError({ message: 'Network Error' })).toBe(true);
        expect(isBackendUnavailableError({ response: { status: 502 } })).toBe(true);
        expect(isBackendUnavailableError({ response: { status: 503 } })).toBe(true);
        expect(isBackendUnavailableError({ response: { status: 504 } })).toBe(true);

        expect(isBackendUnavailableError({ code: 'ERR_CANCELED' })).toBe(false);
        expect(isBackendUnavailableError({ response: { status: 400 } })).toBe(false);
        expect(isBackendUnavailableError({ response: { status: 404 } })).toBe(false);
        expect(isBackendUnavailableError({ response: { status: 500 } })).toBe(false);
    });

    it('dispatches BACKEND_UNREACHABLE_EVENT on 503 unless _skipMaintenanceTrigger is set', async () => {
        const events = [];
        const handler = (e) => events.push(e.detail);
        window.addEventListener(BACKEND_UNREACHABLE_EVENT, handler);

        try {
            await expect(
                apiClient.get('/api/applications', {
                    adapter: async (config) => {
                        const err = new Error('Service Unavailable');
                        err.config = config;
                        err.response = { status: 503, data: { maintenance: true, message: 'Upgrading' } };
                        throw err;
                    },
                })
            ).rejects.toThrow('Service Unavailable');

            expect(events).toHaveLength(1);
            expect(events[0]).toEqual({
                status: 503,
                data: expect.objectContaining({ maintenance: true, message: 'Upgrading' }),
            });

            // Skipped when _skipMaintenanceTrigger is set (e.g. /api/health probe)
            await expect(
                apiClient.get('/api/health', {
                    _skipMaintenanceTrigger: true,
                    _skipAuthRefresh: true,
                    adapter: async (config) => {
                        const err = new Error('Service Unavailable');
                        err.config = config;
                        err.response = { status: 503, data: { maintenance: true } };
                        throw err;
                    },
                })
            ).rejects.toThrow('Service Unavailable');

            expect(events).toHaveLength(1);
        } finally {
            window.removeEventListener(BACKEND_UNREACHABLE_EVENT, handler);
        }
    });
});
