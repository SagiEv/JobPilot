'use strict';

const request = require('supertest');
const app = require('../../server');
const { sandbox } = require('./setup.integration');
const { buildUser, buildApplication } = require('../helpers/factories');
const { theworkerAdapter } = require('../../utils/recon/theworkerAdapter');
const reconRoutes = require('../../routes/recon.routes');

describe('Integration: Interview Recon API', () => {
    const user = buildUser();
    const AUTH_HEADER = 'Bearer mock-integration-token';

    let suggestSpy;
    let fetchSpy;

    beforeEach(() => {
        sandbox.reset();
        sandbox.setAuthUser(user);
        Object.values(reconRoutes._limiters || {}).forEach((limiter) => limiter.reset?.());

        suggestSpy = jest.spyOn(theworkerAdapter, 'suggestCompanies').mockResolvedValue([
            {
                source: 'theworker',
                sourceId: '/company/interviews/ACME מערכות/ACME Systems',
                displayName: 'ACME מערכות',
                englishAlias: 'ACME Systems',
                url: 'https://www.theworker.co.il/company/interviews/ACME',
                matchScore: 0.95,
            },
            {
                source: 'theworker',
                sourceId: '/company/interviews/א.ק.מ.י מערכות/Acme',
                displayName: 'א.ק.מ.י מערכות',
                englishAlias: 'Acme',
                url: 'https://www.theworker.co.il/company/interviews/Acme',
                matchScore: 1,
            },
        ]);

        fetchSpy = jest.spyOn(theworkerAdapter, 'fetchInterviews').mockResolvedValue({
            source: 'theworker',
            sourceId: '/company/interviews/ACME מערכות/ACME Systems',
            companyDisplay: 'ACME מערכות',
            pagesFetched: 5,
            hasMorePages: false,
            nextPage: null,
            cached: false,
            items: [
                {
                    source: 'theworker',
                    externalId: '1001',
                    companyDisplay: 'ACME מערכות',
                    role: 'מפתח C#',
                    interviewDate: 'מרץ 2025',
                    postedDate: '10.04.2026',
                    processDetails: 'ראיון טכני',
                    questions: 'שאלות C# ו-SQL וליטקוד',
                    answers: [],
                    sourceUrl: 'https://www.theworker.co.il/company/interviews/ACME',
                },
                {
                    source: 'theworker',
                    externalId: '1002',
                    companyDisplay: 'ACME מערכות',
                    role: 'מתאם תפעול',
                    interviewDate: 'נובמבר 2025',
                    postedDate: '18.12.2025',
                    processDetails: 'שיחת היכרות כללית',
                    questions: 'שאלות רקע כלליות',
                    answers: [],
                    sourceUrl: 'https://www.theworker.co.il/company/interviews/ACME',
                },
            ],
        });
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('rejects unauthenticated requests to /api/recon/suggest and /api/recon/gather', async () => {
        await request(app).get('/api/recon/suggest?q=ACME').expect(401);
        await request(app).post('/api/recon/gather').send({ targets: [] }).expect(401);
    });

    it('lists active recon sources via GET /api/recon/sources', async () => {
        const res = await request(app)
            .get('/api/recon/sources')
            .set('Authorization', AUTH_HEADER)
            .expect(200);

        expect(Array.isArray(res.body.sources)).toBe(true);
        expect(res.body.sources.some((s) => s.name === 'theworker')).toBe(true);
    });

    it('returns live company suggestions with private Cache-Control header', async () => {
        const res = await request(app)
            .get('/api/recon/suggest?q=ACME&limit=5')
            .set('Authorization', AUTH_HEADER)
            .expect(200);

        expect(res.headers['cache-control']).toContain('max-age=300');
        expect(res.body.query).toBe('ACME');
        expect(res.body.suggestions).toHaveLength(2);
        expect(res.body.sources.theworker.status).toBe('ok');
        expect(suggestSpy).toHaveBeenCalledWith('ACME', { limit: 5 });
    });

    it('validates POST /api/recon/gather request body via Zod', async () => {
        const res = await request(app)
            .post('/api/recon/gather')
            .set('Authorization', AUTH_HEADER)
            .send({ targets: [] })
            .expect(400);

        expect(res.body.status).toBe('error');
        expect(res.body.details[0].field).toBe('targets');
    });

    it('hydrates linked application ROLE_ID + INFO from DB and attaches relevance scores', async () => {
        const acmeApp = buildApplication({
            id: 77,
            company: 'ACME',
            role_id: 'C# Backend Developer',
            info: 'Must know C#, .NET, SQL, and LeetCode algorithms.',
            status: 'Interviewing',
        });
        sandbox.onTable('applications').forSelect({ data: acmeApp, error: null });

        const res = await request(app)
            .post('/api/recon/gather')
            .set('Authorization', AUTH_HEADER)
            .send({
                applicationId: 77,
                targets: [
                    {
                        source: 'theworker',
                        sourceId: '/company/interviews/ACME מערכות/ACME Systems',
                        displayName: 'ACME מערכות',
                    },
                ],
            })
            .expect(200);

        expect(fetchSpy).toHaveBeenCalledTimes(1);
        expect(res.body.linkedApplication).toMatchObject({ id: 77, company: 'ACME', role: 'C# Backend Developer' });
        expect(res.body.scoringContext.roleTitle).toBe('C# Backend Developer');
        expect(res.body.totalCount).toBe(2);

        const devItem = res.body.items.find((i) => i.externalId === '1001');
        const opsItem = res.body.items.find((i) => i.externalId === '1002');
        expect(devItem.relevance.tier).toBe('strong');
        expect(devItem.relevance.score).toBeGreaterThanOrEqual(70);
        expect(opsItem.relevance.score).toBe(0);
    });

    it('rejects abusive inputs on /suggest and /gather (SSRF, traversal, query injection, unknown source, extra keys)', async () => {
        // Oversized query & invalid limit/source on GET /suggest
        await request(app)
            .get(`/api/recon/suggest?q=${'a'.repeat(130)}`)
            .set('Authorization', AUTH_HEADER)
            .expect(400);

        await request(app)
            .get('/api/recon/suggest?q=ACME&limit=999')
            .set('Authorization', AUTH_HEADER)
            .expect(400);

        await request(app)
            .get('/api/recon/suggest?q=ACME&sources=evil_source')
            .set('Authorization', AUTH_HEADER)
            .expect(400);

        // SSRF / path traversal / query injection / unknown property on POST /gather
        for (const badSourceId of [
            'https://evil.com/company/interviews/ACME/ACME',
            '/company/interviews/../../etc/passwd',
            '/company/interviews/ACME/ACME?inject=1',
            '/company/interviews/ACME/ACME#frag',
        ]) {
            await request(app)
                .post('/api/recon/gather')
                .set('Authorization', AUTH_HEADER)
                .send({ targets: [{ source: 'theworker', sourceId: badSourceId }] })
                .expect(400);
        }

        await request(app)
            .post('/api/recon/gather')
            .set('Authorization', AUTH_HEADER)
            .send({
                targets: [{ source: 'theworker', sourceId: '/company/interviews/ACME/ACME' }],
                unexpectedAdminFlag: true,
            })
            .expect(400);
    });

    it('enforces per-user rate limit on forceRefresh requests', async () => {
        const body = {
            forceRefresh: true,
            targets: [{ source: 'theworker', sourceId: '/company/interviews/ACME/ACME', displayName: 'ACME' }],
        };

        for (let i = 0; i < 5; i += 1) {
            await request(app)
                .post('/api/recon/gather')
                .set('Authorization', AUTH_HEADER)
                .send(body)
                .expect(200);
        }

        const limited = await request(app)
            .post('/api/recon/gather')
            .set('Authorization', AUTH_HEADER)
            .send(body)
            .expect(429);

        expect(limited.body.status).toBe('error');
        expect(limited.headers['retry-after']).toBeDefined();
    });

    it('loads and persists per-user curation states (starred/hidden) via GET/PUT /api/recon/curation', async () => {
        await request(app).get('/api/recon/curation?scopeKey=app:77').expect(401);

        sandbox.onTable('recon_item_states').forSelect({
            data: [
                {
                    source: 'theworker',
                    external_id: '1001',
                    starred: true,
                    hidden: false,
                    updated_at: '2026-12-30T00:00:00Z',
                },
                {
                    source: 'theworker',
                    external_id: '1002',
                    starred: false,
                    hidden: true,
                    updated_at: '2026-12-30T00:00:00Z',
                },
            ],
            error: null,
        });

        const getRes = await request(app)
            .get('/api/recon/curation?scopeKey=app:77')
            .set('Authorization', AUTH_HEADER)
            .expect(200);

        expect(getRes.body.scopeKey).toBe('app:77');
        expect(getRes.body.bookmarked['theworker:1001']).toBeTruthy();
        expect(getRes.body.hidden['theworker:1002']).toBeTruthy();

        // Batch upsert + prune cleared item
        sandbox.onTable('recon_item_states').forUpsert({ data: [], error: null });
        sandbox.onTable('recon_item_states').forDelete({ data: [], error: null });

        const putRes = await request(app)
            .put('/api/recon/curation')
            .set('Authorization', AUTH_HEADER)
            .send({
                scopeKey: 'app:77',
                items: [
                    { source: 'theworker', externalId: '1001', starred: true, hidden: false },
                    { source: 'theworker', externalId: '1002', starred: false, hidden: false },
                ],
            })
            .expect(200);

        expect(putRes.body).toEqual({
            ok: true,
            scopeKey: 'app:77',
            updated: 1,
            deleted: 1,
        });

        // Reject invalid curation payload
        await request(app)
            .put('/api/recon/curation')
            .set('Authorization', AUTH_HEADER)
            .send({
                scopeKey: 'app:77',
                items: [{ source: 'evil', externalId: 'bad id with spaces!', starred: true, hidden: false }],
            })
            .expect(400);
    });

    it('exposes TheWorker for Israel timezone and blocks non-Israel timezone users with 403', async () => {
        // 1. Israel timezone user gets TheWorker listed in /sources
        sandbox.onTable('app_settings').forSelect({
            data: { user_id: user.id, timezone: 'Asia/Jerusalem' },
            error: null,
        });

        const ilSources = await request(app)
            .get('/api/recon/sources')
            .set('Authorization', AUTH_HEADER)
            .expect(200);

        expect(ilSources.body.timezone).toBe('Asia/Jerusalem');
        expect(ilSources.body.hasAvailableSources).toBe(true);
        expect(ilSources.body.sources.map((s) => s.name)).toEqual(['theworker']);
        expect(ilSources.body.unavailableSources).toEqual([]);

        // 2. Non-Israel timezone user sees 0 available sources and gets 403 on /suggest and /gather
        sandbox.onTable('app_settings').forSelect({
            data: { user_id: user.id, timezone: 'America/New_York' },
            error: null,
        });

        const usSources = await request(app)
            .get('/api/recon/sources')
            .set('Authorization', AUTH_HEADER)
            .expect(200);

        expect(usSources.body.timezone).toBe('America/New_York');
        expect(usSources.body.hasAvailableSources).toBe(false);
        expect(usSources.body.sources).toEqual([]);
        expect(usSources.body.unavailableSources).toHaveLength(1);
        expect(usSources.body.unavailableSources[0].name).toBe('theworker');

        sandbox.onTable('app_settings').forSelect({
            data: { user_id: user.id, timezone: 'America/New_York' },
            error: null,
        });

        const blockedSuggest = await request(app)
            .get('/api/recon/suggest?q=ACME')
            .set('Authorization', AUTH_HEADER)
            .expect(403);

        expect(blockedSuggest.body.code).toBe('RECON_SOURCE_UNAVAILABLE');
        expect(suggestSpy).not.toHaveBeenCalled();

        sandbox.onTable('app_settings').forSelect({
            data: { user_id: user.id, timezone: 'UTC' },
            error: null,
        });

        const blockedGather = await request(app)
            .post('/api/recon/gather')
            .set('Authorization', AUTH_HEADER)
            .send({
                targets: [
                    {
                        source: 'theworker',
                        sourceId: '/company/interviews/ACME מערכות/ACME Systems',
                    },
                ],
            })
            .expect(403);

        expect(blockedGather.body.code).toBe('RECON_SOURCE_UNAVAILABLE');
        expect(fetchSpy).not.toHaveBeenCalled();
    });
});
