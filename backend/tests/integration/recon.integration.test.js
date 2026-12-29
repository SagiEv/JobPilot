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
                sourceId: '/company/interviews/IBI בית השקעות/IBI investment house',
                displayName: 'IBI בית השקעות',
                englishAlias: 'IBI investment house',
                url: 'https://www.theworker.co.il/company/interviews/IBI',
                matchScore: 0.95,
            },
            {
                source: 'theworker',
                sourceId: '/company/interviews/אי.בי.אי בית השקעות/Ibi',
                displayName: 'אי.בי.אי בית השקעות',
                englishAlias: 'Ibi',
                url: 'https://www.theworker.co.il/company/interviews/Ibi',
                matchScore: 1,
            },
        ]);

        fetchSpy = jest.spyOn(theworkerAdapter, 'fetchInterviews').mockResolvedValue({
            source: 'theworker',
            sourceId: '/company/interviews/IBI בית השקעות/IBI investment house',
            companyDisplay: 'IBI בית השקעות',
            pagesFetched: 5,
            hasMorePages: false,
            nextPage: null,
            cached: false,
            items: [
                {
                    source: 'theworker',
                    externalId: '66342',
                    companyDisplay: 'IBI בית השקעות',
                    role: 'מפתח C#',
                    interviewDate: 'יולי 2024',
                    postedDate: '01.05.2026',
                    processDetails: 'ראיון טכני בזום',
                    questions: 'שאלות C# ו-SQL וליטקוד',
                    answers: [],
                    sourceUrl: 'https://www.theworker.co.il/company/interviews/IBI',
                },
                {
                    source: 'theworker',
                    externalId: '65127',
                    companyDisplay: 'IBI בית השקעות',
                    role: 'מתפעל',
                    interviewDate: 'אוקטובר 2025',
                    postedDate: '14.11.2025',
                    processDetails: 'מבחני פסיפס',
                    questions: 'ספר על עצמך',
                    answers: [],
                    sourceUrl: 'https://www.theworker.co.il/company/interviews/IBI',
                },
            ],
        });
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it('rejects unauthenticated requests to /api/recon/suggest and /api/recon/gather', async () => {
        await request(app).get('/api/recon/suggest?q=IBI').expect(401);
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
            .get('/api/recon/suggest?q=IBI&limit=5')
            .set('Authorization', AUTH_HEADER)
            .expect(200);

        expect(res.headers['cache-control']).toContain('max-age=300');
        expect(res.body.query).toBe('IBI');
        expect(res.body.suggestions).toHaveLength(2);
        expect(res.body.sources.theworker.status).toBe('ok');
        expect(suggestSpy).toHaveBeenCalledWith('IBI', { limit: 5 });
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
        const ibiApp = buildApplication({
            id: 77,
            company: 'IBI',
            role_id: 'C# Backend Developer',
            info: 'Must know C#, .NET, SQL, and LeetCode algorithms.',
            status: 'Interviewing',
        });
        sandbox.onTable('applications').forSelect({ data: ibiApp, error: null });

        const res = await request(app)
            .post('/api/recon/gather')
            .set('Authorization', AUTH_HEADER)
            .send({
                applicationId: 77,
                targets: [
                    {
                        source: 'theworker',
                        sourceId: '/company/interviews/IBI בית השקעות/IBI investment house',
                        displayName: 'IBI בית השקעות',
                    },
                ],
            })
            .expect(200);

        expect(fetchSpy).toHaveBeenCalledTimes(1);
        expect(res.body.linkedApplication).toMatchObject({ id: 77, company: 'IBI', role: 'C# Backend Developer' });
        expect(res.body.scoringContext.roleTitle).toBe('C# Backend Developer');
        expect(res.body.totalCount).toBe(2);

        const devItem = res.body.items.find((i) => i.externalId === '66342');
        const opsItem = res.body.items.find((i) => i.externalId === '65127');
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
            .get('/api/recon/suggest?q=IBI&limit=999')
            .set('Authorization', AUTH_HEADER)
            .expect(400);

        await request(app)
            .get('/api/recon/suggest?q=IBI&sources=evil_source')
            .set('Authorization', AUTH_HEADER)
            .expect(400);

        // SSRF / path traversal / query injection / unknown property on POST /gather
        for (const badSourceId of [
            'https://evil.com/company/interviews/IBI/IBI',
            '/company/interviews/../../etc/passwd',
            '/company/interviews/IBI/IBI?inject=1',
            '/company/interviews/IBI/IBI#frag',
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
                targets: [{ source: 'theworker', sourceId: '/company/interviews/IBI/IBI' }],
                unexpectedAdminFlag: true,
            })
            .expect(400);
    });

    it('enforces per-user rate limit on forceRefresh requests', async () => {
        const body = {
            forceRefresh: true,
            targets: [{ source: 'theworker', sourceId: '/company/interviews/IBI/IBI', displayName: 'IBI' }],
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
                    external_id: '66342',
                    starred: true,
                    hidden: false,
                    updated_at: '2026-12-30T00:00:00Z',
                },
                {
                    source: 'theworker',
                    external_id: '65127',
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
        expect(getRes.body.bookmarked['theworker:66342']).toBeTruthy();
        expect(getRes.body.hidden['theworker:65127']).toBeTruthy();

        // Batch upsert + prune cleared item
        sandbox.onTable('recon_item_states').forUpsert({ data: [], error: null });
        sandbox.onTable('recon_item_states').forDelete({ data: [], error: null });

        const putRes = await request(app)
            .put('/api/recon/curation')
            .set('Authorization', AUTH_HEADER)
            .send({
                scopeKey: 'app:77',
                items: [
                    { source: 'theworker', externalId: '66342', starred: true, hidden: false },
                    { source: 'theworker', externalId: '65127', starred: false, hidden: false },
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
});
