import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { prefetchInitialData, prefetchTabData } from '../prefetchService';
import { setAccessToken } from '../apiClient';
import { server } from '../../tests/setup';

const API_URL = import.meta.env?.VITE_API_URL || 'http://localhost:5000';

describe('prefetchInitialData', () => {
    let queryClient;

    beforeEach(() => {
        vi.clearAllMocks();
        queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
        setAccessToken(null);
    });

    it('skips prefetching when no access token is set', async () => {
        const prefetchSpy = vi.spyOn(queryClient, 'prefetchQuery');
        await prefetchInitialData(queryClient);
        expect(prefetchSpy).not.toHaveBeenCalled();
    });

    it('prefetches core dashboard and application queries when authenticated', async () => {
        setAccessToken('valid-token');
        server.use(
            http.get(`${API_URL}/api/applications`, () =>
                HttpResponse.json([{ id: 10, company: 'Stripe', role_id: 'SWE', status: 'Applied', date: '2026-06-01' }])
            ),
            http.get(`${API_URL}/api/events`, () =>
                HttpResponse.json([{ id: 1, title: 'Screen', type: 'interview', date: '2026-06-15T10:00:00Z' }])
            ),
            http.get(`${API_URL}/api/applications/stats/daily`, () =>
                HttpResponse.json({ appliedToday: 2, rejectedToday: 0 })
            ),
            http.get(`${API_URL}/api/settings`, () =>
                HttpResponse.json({ timezone: 'UTC' })
            ),
            http.get(`${API_URL}/api/notifications`, () => HttpResponse.json([])),
            http.get(`${API_URL}/api/notifications/unread-count`, () => HttpResponse.json({ count: 0 })),
            http.get(`${API_URL}/api/rss-feeds/feeds`, () => HttpResponse.json([])),
            http.get(`${API_URL}/api/rss-feeds/jobs`, () => HttpResponse.json([])),
            http.get(`${API_URL}/api/search-settings/scraped-jobs`, () => HttpResponse.json([])),
            http.get(`${API_URL}/api/search-settings`, () => HttpResponse.json({})),
            http.get(`${API_URL}/api/search-settings/sites`, () => HttpResponse.json([]))
        );

        const prefetchSpy = vi.spyOn(queryClient, 'prefetchQuery');
        await prefetchInitialData(queryClient);

        // Core queries are queued before background feeds
        const calledKeys = prefetchSpy.mock.calls.map(([q]) => q.queryKey[0]);
        expect(calledKeys.slice(0, 4)).toEqual(['applications', 'events', 'dailyStats', 'settings']);

        // Core queries are populated in cache with exact hook shapes
        expect(queryClient.getQueryData(['applications'])).toEqual([
            expect.objectContaining({ id: 10, COMPANY: 'Stripe', ROLE_ID: 'SWE', STATUS: 'Applied' })
        ]);
        expect(queryClient.getQueryData(['events'])).toHaveLength(1);
        expect(queryClient.getQueryData(['dailyStats'])).toEqual({ appliedToday: 2, rejectedToday: 0 });
        expect(queryClient.getQueryData(['settings'])).toEqual({ timezone: 'UTC' });
    });

    it('prefetches tab-specific queries via prefetchTabData', async () => {
        setAccessToken('valid-token');
        server.use(
            http.get(`${API_URL}/api/contacts`, () =>
                HttpResponse.json([{ id: 1, name: 'Ada', company: 'Stripe' }])
            )
        );

        prefetchTabData(queryClient, 'network');

        await vi.waitFor(() => {
            expect(queryClient.getQueryData(['contacts'])).toEqual([{ id: 1, name: 'Ada', company: 'Stripe' }]);
        });
    });

    it('prefetches profile, experience, and skills for candidate-data tab', async () => {
        setAccessToken('valid-token');
        server.use(
            http.get(`${API_URL}/api/profile`, () =>
                HttpResponse.json({ name: 'Ada', cv: 'Ada_CV.pdf' })
            ),
            http.get(`${API_URL}/api/experience/projects`, () =>
                HttpResponse.json([{ id: 1, name: 'Engine' }])
            ),
            http.get(`${API_URL}/api/skills`, () =>
                HttpResponse.json([{ id: 1, name: 'Python', category: 'Languages' }])
            )
        );

        prefetchTabData(queryClient, 'candidate-data');

        await vi.waitFor(() => {
            expect(queryClient.getQueryData(['profile'])).toEqual({ name: 'Ada', cv: 'Ada_CV.pdf' });
            expect(queryClient.getQueryData(['experience'])).toEqual({ projects: [{ id: 1, name: 'Engine' }] });
            expect(queryClient.getQueryData(['skills'])).toEqual([{ id: 1, name: 'Python', category: 'Languages' }]);
        });
    });

    it('prefetches searchSettings for search tab and events for analytics tab', async () => {
        setAccessToken('valid-token');
        server.use(
            http.get(`${API_URL}/api/search-settings`, () =>
                HttpResponse.json({ id: 5, keywords: ['React'], exclude_keywords: [], email: '', schedule_frequency: 'Daily' })
            ),
            http.get(`${API_URL}/api/search-settings/sites`, () =>
                HttpResponse.json([{ id: 1, name: 'Careers', url: 'https://example.com', enabled: true }])
            ),
            http.get(`${API_URL}/api/rss-feeds/feeds`, () => HttpResponse.json([])),
            http.get(`${API_URL}/api/rss-feeds/jobs`, () => HttpResponse.json([])),
            http.get(`${API_URL}/api/search-settings/scraped-jobs`, () => HttpResponse.json([])),
            http.get(`${API_URL}/api/contacts`, () => HttpResponse.json([])),
            http.get(`${API_URL}/api/applications`, () => HttpResponse.json([])),
            http.get(`${API_URL}/api/interviews`, () => HttpResponse.json([])),
            http.get(`${API_URL}/api/events`, () => HttpResponse.json([{ id: 7, title: 'Tech', type: 'interview' }])),
            http.get(`${API_URL}/api/applications/analytics/metrics`, () => HttpResponse.json({ historicalInterviewAppIds: [] }))
        );

        prefetchTabData(queryClient, 'search');
        prefetchTabData(queryClient, 'analytics');

        await vi.waitFor(() => {
            expect(queryClient.getQueryData(['searchSettings'])).toMatchObject({
                id: 5,
                keywords: ['React'],
                scheduleFrequency: 'Daily',
            });
            expect(queryClient.getQueryData(['events'])).toEqual([{ id: 7, title: 'Tech', type: 'interview' }]);
        });
    });
});
