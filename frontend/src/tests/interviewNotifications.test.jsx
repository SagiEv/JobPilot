import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useNotifications } from '../hooks/useNotifications';
import { QUERY_KEYS } from '../queries/queryDefinitions';
import apiClient from '../services/apiClient';

vi.mock('../services/apiClient', () => ({
    default: {
        get: vi.fn(),
        post: vi.fn(),
        put: vi.fn(),
    },
    getAccessToken: vi.fn(() => 'test-token'),
}));

function TestHarness({ onReady }) {
    const hook = useNotifications();
    React.useEffect(() => {
        onReady(hook);
    }, [hook, onReady]);
    return (
        <div>
            <span data-testid="count">{hook.notifications.length}</span>
            <button onClick={() => hook.revertNotification(101, { scope: 'interview_only' })}>
                Revert Interview Only
            </button>
            <button onClick={() => hook.acceptSuggestion({ id: 202, applicationId: 11, updateStatus: true })}>
                Accept Ambiguous
            </button>
        </div>
    );
}

describe('useNotifications — email interview cache sync & actions', () => {
    let queryClient;

    beforeEach(() => {
        vi.clearAllMocks();
        queryClient = new QueryClient({
            defaultOptions: { queries: { retry: false } },
        });
    });

    it('invalidates EVENTS cache on unread email_interview_added, revert with scope, and acceptSuggestion', async () => {
        const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

        apiClient.get.mockImplementation((url) => {
            if (url === '/api/notifications') {
                return Promise.resolve({
                    data: [{
                        id: 101,
                        type: 'email_interview_added',
                        title: 'Interview Added: Nimbus Cloud — Zoom Interview',
                        read: false,
                        reverted: false,
                        application_id: 10,
                        metadata: { event_id: 500 },
                    }],
                });
            }
            if (url === '/api/notifications/unread-count') {
                return Promise.resolve({ data: { count: 1 } });
            }
            if (url.startsWith('/api/applications/')) {
                return Promise.resolve({ data: { id: 11, company: 'Nimbus Cloud', status: 'Interviewing' } });
            }
            return Promise.resolve({ data: [] });
        });

        apiClient.post.mockImplementation((url) => {
            if (url === '/api/notifications/101/revert') {
                return Promise.resolve({
                    data: { success: true, action: 'interview_deleted', eventId: 500, applicationId: 10 },
                });
            }
            if (url === '/api/notifications/202/accept') {
                return Promise.resolve({
                    data: { success: true, status: 'accepted', eventId: 501, applicationId: 11, statusUpdated: true },
                });
            }
            return Promise.resolve({ data: { success: true } });
        });

        render(
            <QueryClientProvider client={queryClient}>
                <TestHarness onReady={() => {}} />
            </QueryClientProvider>
        );

        await waitFor(() => {
            expect(screen.getByTestId('count').textContent).toBe('1');
        });

        // Initial unread email_interview_added triggered EVENTS cache invalidation
        expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: QUERY_KEYS.EVENTS });

        // Revert with explicit scope
        invalidateSpy.mockClear();
        fireEvent.click(screen.getByText('Revert Interview Only'));
        await waitFor(() => {
            expect(apiClient.post).toHaveBeenCalledWith('/api/notifications/101/revert', { scope: 'interview_only' });
        });
        expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: QUERY_KEYS.EVENTS });

        // Accept ambiguous interview suggestion
        invalidateSpy.mockClear();
        fireEvent.click(screen.getByText('Accept Ambiguous'));
        await waitFor(() => {
            expect(apiClient.post).toHaveBeenCalledWith('/api/notifications/202/accept', {
                applicationId: 11,
                updateStatus: true,
            });
        });
        expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: QUERY_KEYS.EVENTS });
    });
});
