'use strict';

// ─────────────────────────────────────────────────────────────────────────────
// RSS Deterministic-First + Optional Fail-Open AI Pipeline Integration Tests
// ─────────────────────────────────────────────────────────────────────────────

const { sandbox } = require('./setup.integration');

const mockFeedItems = [];
jest.mock('rss-parser', () => {
    return jest.fn().mockImplementation(() => ({
        parseURL: jest.fn().mockResolvedValue({
            title: 'Test Feed',
            items: mockFeedItems,
        }),
        parseString: jest.fn().mockResolvedValue({
            title: 'Test Feed',
            items: mockFeedItems,
        }),
    }));
});

jest.mock('axios', () => ({
    post: jest.fn(),
    get: jest.fn(),
}));
const mockAxios = require('axios');

const { pollRssFeeds, pollFeedsForUser, clearSeenUrlCache } = require('../../services/rssPoller.service');

const VALID_XML_RESPONSE = {
    status: 200,
    headers: { 'content-type': 'application/atom+xml' },
    data: '<feed xmlns="http://www.w3.org/2005/Atom"><title>Test</title></feed>',
};

describe('Integration: Deterministic-First RSS + Optional AI + Circuit Breaker', () => {
    beforeEach(() => {
        sandbox.reset();
        clearSeenUrlCache();
        mockFeedItems.length = 0;
        jest.clearAllMocks();
        mockAxios.post.mockReset();
        mockAxios.get.mockReset();
        mockAxios.get.mockResolvedValue(VALID_XML_RESPONSE);
    });

    it('Stage 1 deterministic-only: ingests matching jobs with 0 AI calls when AI is disabled/unset', async () => {
        sandbox.onTable('rss_feeds').forSelect({
            data: [{ id: 1, user_id: 'user-a', url: 'https://test.rss/feed', category: 'Backend', enabled: true }],
            error: null,
        });
        sandbox.onTable('rss_feeds').forUpdate({ data: null, error: null });

        mockFeedItems.push(
            {
                title: '<b>Junior Backend Developer</b> - Acme',
                link: 'https://www.google.com/url?rct=j&sa=t&url=https://boards.greenhouse.io/acme/jobs/101?utm_source=ga',
                contentSnippet: 'Node.js &amp; Postgres 0-2 years',
                isoDate: '2026-12-20T10:00:00Z',
            },
            {
                title: 'Senior Staff Architect - BigCorp',
                link: 'https://bigcorp.com/jobs/202',
                contentSnippet: '10+ years experience',
                isoDate: '2026-12-20T10:00:00Z',
            }
        );

        sandbox.onTable('search_settings').forSelect({
            data: { keywords: ['backend'], exclude_keywords: ['senior', 'staff'] },
            error: null,
        });
        sandbox.onTable('rss_jobs').forSelect({ data: [], error: null });
        sandbox.onTable('applications').forSelect({ data: [], error: null });
        sandbox.onTable('app_settings').forSelect({
            data: { groq_token_encrypted: 'enc-key', ai_routing: {} }, // rssClassification not opted-in
            error: null,
        });
        sandbox.onTable('rss_jobs').forUpsert({ data: { id: 10 }, error: null });

        const summary = await pollRssFeeds();

        expect(mockAxios.post).not.toHaveBeenCalled();
        expect(summary.newJobs).toBe(1);
        expect(summary.filteredOut).toBe(1);

        const upsertCalls = sandbox.getCallsTo('rss_jobs', 'upsert');
        expect(upsertCalls.length).toBe(1);
        const insertedRow = upsertCalls[0].args[0];
        expect(insertedRow).toMatchObject({
            user_id: 'user-a',
            title: 'Junior Backend Developer',
            company: 'Acme',
            url: 'https://boards.greenhouse.io/acme/jobs/101',
            category: 'Backend',
            seniority: 'Junior',
            ai_classified: false,
            ai_reason: null,
        });
    });

    it('Stage 2 optional AI (opt-in): runs after keyword filter, rejects noise, enriches valid jobs', async () => {
        sandbox.onTable('rss_feeds').forSelect({
            data: [{ id: 2, user_id: 'user-ai', url: 'https://test.rss/ai-feed', category: 'General', enabled: true }],
            error: null,
        });
        sandbox.onTable('rss_feeds').forUpdate({ data: null, error: null });

        mockFeedItems.push(
            {
                title: 'Top 10 Backend Tips Blog Post',
                link: 'https://blog.example.com/backend-tips',
                contentSnippet: 'How to write backend code',
                isoDate: '2026-12-20T10:00:00Z',
            },
            {
                title: 'Backend Engineer - Wiz',
                link: 'https://wiz.io/careers/backend-1',
                contentSnippet: 'Join our backend team',
                isoDate: '2026-12-20T10:00:00Z',
            }
        );

        sandbox.onTable('search_settings').forSelect({
            data: { keywords: ['backend'], exclude_keywords: ['senior'] },
            error: null,
        });
        sandbox.onTable('rss_jobs').forSelect({ data: [], error: null });
        sandbox.onTable('applications').forSelect({ data: [], error: null });
        sandbox.onTable('app_settings').forSelect({
            data: {
                gemini_token_encrypted: 'gem-key-enc',
                ai_routing: { rssClassification: { enabled: true, provider: 'gemini', model: '' } },
            },
            error: null,
        });

        mockAxios.post
            .mockResolvedValueOnce({ data: { is_relevant: false, reason: 'Blog article, not a job posting' } })
            .mockResolvedValueOnce({
                data: { is_relevant: true, category: 'Backend', seniority: 'Mid', reason: 'Open backend role' },
            });
        sandbox.onTable('rss_jobs').forUpsert({ data: { id: 11 }, error: null });

        const summary = await pollRssFeeds();

        expect(mockAxios.post).toHaveBeenCalledTimes(2);
        expect(mockAxios.post.mock.calls[0][1]).toMatchObject({
            provider: 'gemini',
            target_keywords: ['backend'],
            exclude_keywords: ['senior'],
        });
        expect(mockAxios.post.mock.calls[0][2]).toEqual({ timeout: 30000 });
        expect(summary.aiRejected).toBe(1);
        expect(summary.newJobs).toBe(1);

        const upsertCalls = sandbox.getCallsTo('rss_jobs', 'upsert');
        expect(upsertCalls).toHaveLength(1);
        expect(upsertCalls[0].args[0]).toMatchObject({
            title: 'Backend Engineer',
            company: 'Wiz',
            category: 'Backend',
            seniority: 'Mid',
            ai_classified: true,
            ai_reason: 'Open backend role',
        });
    });

    it('Stage 2 fail-open: persists Stage 1 deterministic job when AI service errors or times out', async () => {
        sandbox.onTable('rss_feeds').forSelect({
            data: [{ id: 3, user_id: 'user-fo', url: 'https://test.rss/fo', category: 'Full Stack', enabled: true }],
            error: null,
        });
        sandbox.onTable('rss_feeds').forUpdate({ data: null, error: null });

        mockFeedItems.push({
            title: 'Full Stack Developer - Stripe',
            link: 'https://stripe.com/jobs/fs-1',
            contentSnippet: 'React and Node.js',
            isoDate: '2026-12-20T10:00:00Z',
        });

        sandbox.onTable('search_settings').forSelect({
            data: { keywords: ['full stack'], exclude_keywords: [] },
            error: null,
        });
        sandbox.onTable('rss_jobs').forSelect({ data: [], error: null });
        sandbox.onTable('applications').forSelect({ data: [], error: null });
        sandbox.onTable('app_settings').forSelect({
            data: {
                groq_token_encrypted: 'groq-enc',
                ai_routing: { rssClassification: { enabled: true, provider: 'groq' } },
            },
            error: null,
        });

        mockAxios.post.mockRejectedValue(new Error('timeout of 30000ms exceeded'));
        sandbox.onTable('rss_jobs').forUpsert({ data: { id: 12 }, error: null });

        const summary = await pollRssFeeds();

        expect(summary.newJobs).toBe(1);
        const upsertCalls = sandbox.getCallsTo('rss_jobs', 'upsert');
        expect(upsertCalls).toHaveLength(1);
        expect(upsertCalls[0].args[0]).toMatchObject({
            title: 'Full Stack Developer',
            company: 'Stripe',
            category: 'Full Stack',
            ai_classified: false,
        });
    });

    it('skips jobs already tracked in applications.link or rss_jobs tombstones', async () => {
        sandbox.onTable('rss_feeds').forSelect({
            data: [{ id: 4, user_id: 'user-dup', url: 'https://test.rss/dup', category: 'General', enabled: true }],
            error: null,
        });
        sandbox.onTable('rss_feeds').forUpdate({ data: null, error: null });

        mockFeedItems.push(
            {
                title: 'Backend Engineer - AlreadyApplied',
                link: 'https://acme.com/jobs/applied?utm_medium=rss',
                contentSnippet: 'Backend role',
            },
            {
                title: 'Backend Engineer - Dismissed',
                link: 'https://acme.com/jobs/dismissed',
                contentSnippet: 'Backend role',
            }
        );

        sandbox.onTable('search_settings').forSelect({
            data: { keywords: ['backend'], exclude_keywords: [] },
            error: null,
        });
        sandbox.onTable('rss_jobs').forSelect({
            data: [{ url: 'https://acme.com/jobs/dismissed' }],
            error: null,
        });
        sandbox.onTable('applications').forSelect({
            data: [{ link: 'https://acme.com/jobs/applied' }],
            error: null,
        });
        sandbox.onTable('app_settings').forSelect({ data: { ai_routing: {} }, error: null });

        const summary = await pollRssFeeds();

        expect(summary.newJobs).toBe(0);
        expect(summary.duplicates).toBe(2);
        expect(sandbox.getCallsTo('rss_jobs', 'upsert')).toHaveLength(0);
    });

    it('auto-pauses invalid/404 feed after 2nd failure and skips backed-off feeds on cron', async () => {
        mockAxios.get.mockResolvedValue({
            status: 404,
            headers: { 'content-type': 'text/html' },
            data: '<html>Not Found</html>',
        });

        const futureRetry = new Date(Date.now() + 3600_000).toISOString();
        sandbox.onTable('rss_feeds').forSelect({
            data: [
                { id: 20, user_id: 'user-a', url: 'https://dead.example.com/rss', enabled: true, consecutive_failures: 1 },
                { id: 21, user_id: 'user-a', url: 'https://backedoff.example.com/rss', enabled: true, next_retry_at: futureRetry },
            ],
            error: null,
        });
        sandbox.onTable('rss_feeds').forUpdate({ data: null, error: null });

        const summary = await pollRssFeeds();

        // Only feed 20 was due; feed 21 was skipped by next_retry_at
        expect(summary.polled).toBe(1);
        expect(summary.errors).toBe(1);
        expect(summary.autoPaused).toBe(1);

        const updateCalls = sandbox.getCallsTo('rss_feeds', 'update');
        expect(updateCalls).toHaveLength(1);
        expect(updateCalls[0].args).toMatchObject({
            enabled: false,
            last_status: 'error',
            consecutive_failures: 2,
            next_retry_at: null,
        });
    });

    it('pollFeedsForUser bypasses temporary backoff for enabled feeds and skips auto-paused feeds', async () => {
        const futureRetry = new Date(Date.now() + 3600_000).toISOString();
        sandbox.onTable('rss_feeds').forSelect({
            data: [
                { id: 30, user_id: 'user-m', url: 'https://good.example.com/rss', enabled: true, next_retry_at: futureRetry },
                { id: 31, user_id: 'user-m', url: 'https://paused.example.com/rss', enabled: false, last_status: 'blocked' },
            ],
            error: null,
        });
        sandbox.onTable('rss_feeds').forUpdate({ data: null, error: null });

        const summary = await pollFeedsForUser('user-m');
        expect(summary.polled).toBe(1);
        expect(summary.errors).toBe(0);
    });

    it('groups shared feed URL across 2 users (1 fetch) while isolating each user keywords', async () => {
        sandbox.onTable('rss_feeds').forSelect({
            data: [
                { id: 10, user_id: 'user-a', url: 'https://shared.rss/feed', category: 'Backend', enabled: true },
                { id: 11, user_id: 'user-b', url: 'https://shared.rss/feed', category: 'Frontend', enabled: true },
            ],
            error: null,
        });
        sandbox.onTable('rss_feeds').forUpdate({ data: null, error: null });

        mockFeedItems.push({
            title: 'Backend Developer - SharedCorp',
            link: 'https://sharedcorp.com/jobs/77',
            contentSnippet: 'Node.js backend role',
            isoDate: '2026-12-20T10:00:00Z',
        });

        // user-a wants backend, user-b wants frontend only
        sandbox.onTable('search_settings')
            .forSelect({ data: { keywords: ['backend'], exclude_keywords: [] }, error: null })
            .forSelect({ data: { keywords: ['frontend'], exclude_keywords: [] }, error: null });
        sandbox.onTable('rss_jobs')
            .forSelect({ data: [], error: null })
            .forSelect({ data: [], error: null });
        sandbox.onTable('applications')
            .forSelect({ data: [], error: null })
            .forSelect({ data: [], error: null });
        sandbox.onTable('app_settings')
            .forSelect({ data: { ai_routing: {} }, error: null })
            .forSelect({ data: { ai_routing: {} }, error: null });
        sandbox.onTable('rss_jobs').forUpsert({ data: { id: 100 }, error: null });

        const summary = await pollRssFeeds();

        // Fetched only ONCE for both subscribers
        expect(mockAxios.get).toHaveBeenCalledTimes(1);
        expect(summary.newJobs).toBe(1);
        expect(summary.filteredOut).toBe(1);
        const upsertCalls = sandbox.getCallsTo('rss_jobs', 'upsert');
        expect(upsertCalls).toHaveLength(1);
        expect(upsertCalls[0].args[0].user_id).toBe('user-a');
    });
});
