'use strict';

const request = require('supertest');
const app = require('../../server');
const { sandbox } = require('./setup.integration');
const { buildApplication, buildUser } = require('../helpers/factories');

describe('Integration: Settings Data Export API (/api/export/*)', () => {
    const user = buildUser();
    const AUTH_HEADER = 'Bearer mock-integration-token';

    beforeEach(() => {
        sandbox.reset();
        sandbox.setAuthUser(user);
    });

    it('rejects unauthenticated requests with 401', async () => {
        sandbox.setAuthError();
        await request(app).get('/api/export/applications').expect(401);
    });

    it('returns styled .xlsx on GET /api/export/applications', async () => {
        sandbox.onTable('applications').forSelect({
            data: [buildApplication({ id: 1, company: 'Acme', status: 'Interviewing', info: 'Role JD' })],
            error: null,
        });
        sandbox.onTable('application_history').forSelect({ data: [], error: null });
        sandbox.onTable('app_settings').forSelect({ data: { timezone: 'UTC' }, error: null });

        const res = await request(app)
            .get('/api/export/applications')
            .set('Authorization', AUTH_HEADER)
            .buffer(true)
            .parse((r, cb) => {
                const chunks = [];
                r.on('data', (c) => chunks.push(c));
                r.on('end', () => cb(null, Buffer.concat(chunks)));
            })
            .expect(200);

        expect(res.headers['content-disposition']).toMatch(/JobPilot_Applications_.*\.xlsx/);
        expect(res.body.slice(0, 2).toString('utf8')).toBe('PK');
    });

    it('returns styled .docx on GET /api/export/interviews?format=docx and 400 on invalid format', async () => {
        sandbox.onTable('interviews').forSelect({
            data: [{ id: 1, company: 'Wiz', stage: 'Tech', decision: 'passed', keep: ['Great SQL'], improve: ['שאלות מערכת'] }],
            error: null,
        });
        sandbox.onTable('ai_analysis_reports').forSelect({ data: [], error: null });
        sandbox.onTable('app_settings').forSelect({ data: { timezone: 'UTC' }, error: null });

        const res = await request(app)
            .get('/api/export/interviews?format=docx')
            .set('Authorization', AUTH_HEADER)
            .buffer(true)
            .parse((r, cb) => {
                const chunks = [];
                r.on('data', (c) => chunks.push(c));
                r.on('end', () => cb(null, Buffer.concat(chunks)));
            })
            .expect(200);

        expect(res.headers['content-disposition']).toMatch(/JobPilot_Interview_Insights_.*\.docx/);
        expect(res.body.slice(0, 2).toString('utf8')).toBe('PK');

        await request(app)
            .get('/api/export/interviews?format=invalid')
            .set('Authorization', AUTH_HEADER)
            .expect(400);
    });

    it('returns vCard (.vcf) on GET /api/export/contacts?format=vcf', async () => {
        sandbox.onTable('contacts').forSelect({
            data: [{ id: 1, name: 'Noa Tal', company: 'Wiz', email: 'noa@wiz.io' }],
            error: null,
        });
        sandbox.onTable('app_settings').forSelect({ data: { timezone: 'UTC' }, error: null });

        const res = await request(app)
            .get('/api/export/contacts?format=vcf')
            .set('Authorization', AUTH_HEADER)
            .expect(200);

        expect(res.headers['content-disposition']).toMatch(/JobPilot_Network_Contacts_.*\.vcf/);
        expect(res.text).toContain('FN:Noa Tal');
    });
});
