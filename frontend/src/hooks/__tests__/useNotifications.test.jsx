import React from 'react';
import { renderHook, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect, beforeEach } from 'vitest';
import { http, HttpResponse } from 'msw';
import { server } from '../../tests/setup';
import { setAccessToken } from '../../services/apiClient';
import { QUERY_KEYS } from '../../queries/queryDefinitions';
import { useNotifications } from '../useNotifications';

const API_URL = import.meta.env?.VITE_API_URL || 'http://localhost:5000';

const createWrapper = (queryClient) => ({ children }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
);

describe('useNotifications — single-record surgical cache patching', () => {
    let queryClient;

    beforeEach(() => {
        setAccessToken('test-token');
        queryClient = new QueryClient({
            defaultOptions: {
                queries: { retry: false, staleTime: 1000 * 60 * 5 },
            },
        });
    });

    it('fetches only GET /api/applications/:id and prepends into cache on new email_app_created notification (zero full-list reload)', async () => {
        const cachedInitial = [
            { id: 100, COMPANY: 'Stripe', ROLE_ID: 'Backend', STATUS: 'Applied', DATE: '2026-12-20', APPLIED_DATE: '2026-12-20' },
        ];
        queryClient.setQueryData(QUERY_KEYS.APPLICATIONS, cachedInitial);

        let fullListFetches = 0;
        let singleRowFetches = 0;
        let currentNotifications = [];

        server.use(
            http.get(`${API_URL}/api/notifications`, () => HttpResponse.json(currentNotifications)),
            http.get(`${API_URL}/api/notifications/unread-count`, () => HttpResponse.json({ count: currentNotifications.length })),
            http.get(`${API_URL}/api/applications`, () => {
                fullListFetches++;
                return HttpResponse.json([]);
            }),
            http.get(`${API_URL}/api/applications/635`, () => {
                singleRowFetches++;
                return HttpResponse.json({
                    id: 635,
                    company: 'New Finance',
                    role_id: 'Junior Software Engineer',
                    status: 'Applied',
                    date: '2026-12-24T16:59:25.000Z',
                    location: 'Tel Aviv District, Israel',
                    link: 'https://www.linkedin.com/jobs/view/4504210931/',
                });
            })
        );

        const { result } = renderHook(() => useNotifications(), {
            wrapper: createWrapper(queryClient),
        });

        await waitFor(() => expect(result.current.isLoading).toBe(false));
        expect(fullListFetches).toBe(0);
        expect(singleRowFetches).toBe(0);

        // Simulate next poll returning a newly auto-added LinkedIn application notification
        currentNotifications = [
            {
                id: 'notif-635',
                type: 'email_app_created',
                application_id: 635,
                title: 'Auto-Added: New Finance — Junior Software Engineer',
                read: false,
                reverted: false,
            },
        ];

        await act(async () => {
            await result.current.refetch();
        });

        await waitFor(() => {
            const apps = queryClient.getQueryData(QUERY_KEYS.APPLICATIONS);
            expect(apps).toHaveLength(2);
            expect(apps[0]).toMatchObject({
                id: 635,
                COMPANY: 'New Finance',
                ROLE_ID: 'Junior Software Engineer',
                STATUS: 'Applied',
            });
        });

        expect(singleRowFetches).toBe(1);
        expect(fullListFetches).toBe(0);

        // Unchanged poll should trigger ZERO additional single-row or full-list fetches
        await act(async () => {
            await result.current.refetch();
        });
        expect(singleRowFetches).toBe(1);
        expect(fullListFetches).toBe(0);
    });

    it('patches a single row in place on new email_sync (Rejected) notification while preserving APPLIED_DATE', async () => {
        queryClient.setQueryData(QUERY_KEYS.APPLICATIONS, [
            { id: 200, COMPANY: 'Placer.ai', ROLE_ID: 'Engineer', STATUS: 'Applied', DATE: '2026-12-01', APPLIED_DATE: '2026-12-01' },
        ]);

        let fullListFetches = 0;
        let currentNotifications = [];

        server.use(
            http.get(`${API_URL}/api/notifications`, () => HttpResponse.json(currentNotifications)),
            http.get(`${API_URL}/api/notifications/unread-count`, () => HttpResponse.json({ count: currentNotifications.length })),
            http.get(`${API_URL}/api/applications`, () => {
                fullListFetches++;
                return HttpResponse.json([]);
            }),
            http.get(`${API_URL}/api/applications/200`, () =>
                HttpResponse.json({
                    id: 200,
                    company: 'Placer.ai',
                    role_id: 'Engineer',
                    status: 'Rejected',
                    date: '2026-12-24T10:00:00.000Z',
                    last_status_date: '2026-12-24T10:00:00.000Z',
                })
            )
        );

        const { result } = renderHook(() => useNotifications(), {
            wrapper: createWrapper(queryClient),
        });
        await waitFor(() => expect(result.current.isLoading).toBe(false));

        currentNotifications = [
            {
                id: 'notif-rej-200',
                type: 'email_sync',
                application_id: 200,
                title: 'Application Rejected: Placer.ai',
                body: 'Status updated to "Rejected"',
                metadata: { new_status: 'Rejected' },
                read: false,
                reverted: false,
            },
        ];

        await act(async () => {
            await result.current.refetch();
        });

        await waitFor(() => {
            const apps = queryClient.getQueryData(QUERY_KEYS.APPLICATIONS);
            expect(apps).toHaveLength(1);
            expect(apps[0]).toMatchObject({
                id: 200,
                STATUS: 'Rejected',
                APPLIED_DATE: '2026-12-01',
            });
        });

        expect(fullListFetches).toBe(0);
    });

    it('handles revert (deleted & False Alarm) and unrevert without ever reloading the full applications list', async () => {
        queryClient.setQueryData(QUERY_KEYS.APPLICATIONS, [
            { id: 300, COMPANY: 'New Finance', ROLE_ID: 'Junior Dev', STATUS: 'Applied', DATE: '2026-12-24', APPLIED_DATE: '2026-12-24' },
            { id: 301, COMPANY: 'WalkMe', ROLE_ID: 'SWE', STATUS: 'Rejected', DATE: '2026-12-24', APPLIED_DATE: '2026-12-10' },
        ]);

        let fullListFetches = 0;

        server.use(
            http.get(`${API_URL}/api/notifications`, () => HttpResponse.json([])),
            http.get(`${API_URL}/api/notifications/unread-count`, () => HttpResponse.json({ count: 0 })),
            http.get(`${API_URL}/api/applications`, () => {
                fullListFetches++;
                return HttpResponse.json([]);
            }),
            http.post(`${API_URL}/api/notifications/n-del/revert`, () =>
                HttpResponse.json({ success: true, action: 'deleted', applicationId: 300 })
            ),
            http.post(`${API_URL}/api/notifications/n-fa/revert`, () =>
                HttpResponse.json({ success: true, previousStatus: 'Applied', applicationId: 301 })
            ),
            http.get(`${API_URL}/api/applications/301`, () =>
                HttpResponse.json({
                    id: 301,
                    company: 'WalkMe',
                    role_id: 'SWE',
                    status: 'Applied',
                    date: '2026-12-10',
                })
            ),
            http.post(`${API_URL}/api/notifications/n-del/unrevert`, () =>
                HttpResponse.json({ success: true, action: 'restored', applicationId: 302 })
            ),
            http.get(`${API_URL}/api/applications/302`, () =>
                HttpResponse.json({
                    id: 302,
                    company: 'New Finance',
                    role_id: 'Junior Dev',
                    status: 'Applied',
                    date: '2026-12-24',
                })
            )
        );

        const { result } = renderHook(() => useNotifications(), {
            wrapper: createWrapper(queryClient),
        });
        await waitFor(() => expect(result.current.isLoading).toBe(false));

        // 1. Undo auto-added app -> removed locally with 0 extra fetches
        await act(async () => {
            await result.current.revertNotification('n-del');
        });
        expect(queryClient.getQueryData(QUERY_KEYS.APPLICATIONS).map((a) => a.id)).toEqual([301]);

        // 2. False Alarm on Rejected -> single-row GET /api/applications/301 updates status back to Applied
        await act(async () => {
            await result.current.revertNotification('n-fa');
        });
        await waitFor(() => {
            const walkme = queryClient.getQueryData(QUERY_KEYS.APPLICATIONS).find((a) => a.id === 301);
            expect(walkme?.STATUS).toBe('Applied');
            expect(walkme?.APPLIED_DATE).toBe('2026-12-10');
        });

        // 3. Undo Revert (restore deleted app as id 302) -> single-row GET /api/applications/302 prepends it
        await act(async () => {
            await result.current.unrevertNotification('n-del');
        });
        await waitFor(() => {
            expect(queryClient.getQueryData(QUERY_KEYS.APPLICATIONS).map((a) => a.id)).toEqual([302, 301]);
        });

        expect(fullListFetches).toBe(0);
    });
});
