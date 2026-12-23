'use strict';

const request = require('supertest');
const app = require('../../server');
const { sandbox } = require('./setup.integration');
const { buildUser, buildInterview } = require('../helpers/factories');

describe('Integration: Interviews API ↔ Database', () => {
    const user = buildUser();
    const AUTH_HEADER = 'Bearer mock-integration-token';

    beforeEach(() => {
        sandbox.reset();
        sandbox.setAuthUser(user);
    });

    it('should create an interview tied to an application', async () => {
        const newInterview = buildInterview({ id: 1, application_id: 5 });
        sandbox.onTable('interviews').forInsert({ data: newInterview, error: null });

        const res = await request(app)
            .post('/api/interviews')
            .set('Authorization', AUTH_HEADER)
            .send({
                application_id: 5,
                company: 'TestCorp',
                stage: 'Technical Interview',
                date: '2025-02-01',
                keep: ['Strong technical depth'],
            })
            .expect(200);

        expect(res.body).toHaveProperty('application_id', 5);
        expect(res.body).toHaveProperty('stage', 'Technical Interview');
    });

    it('should fetch all interviews for the user', async () => {
        const interviews = [
            buildInterview({ id: 1 }),
            buildInterview({ id: 2, stage: 'HR Screen' }),
        ];
        sandbox.onTable('interviews').forSelect({ data: interviews, error: null });

        const res = await request(app)
            .get('/api/interviews')
            .set('Authorization', AUTH_HEADER)
            .expect(200);

        expect(res.body).toHaveLength(2);
    });

    it('should update interview keep/improve fields', async () => {
        const updated = buildInterview({
            id: 1,
            keep: 'Clear communication',
            improve: 'Deeper system design',
        });
        sandbox.onTable('interviews').forUpdate({ data: updated, error: null });

        const res = await request(app)
            .put('/api/interviews/1')
            .set('Authorization', AUTH_HEADER)
            .send({ keep: 'Clear communication', improve: 'Deeper system design' })
            .expect(200);

        expect(res.body.keep).toBe('Clear communication');
        expect(res.body.improve).toBe('Deeper system design');
    });

    it('should update interview application_id link and unlink cleanly', async () => {
        const linked = buildInterview({ id: 1, application_id: 42, company: 'Stripe', keep: ['Good'], improve: ['Pacing'] });
        sandbox.onTable('interviews').forUpdate({ data: linked, error: null });

        const resLink = await request(app)
            .put('/api/interviews/1')
            .set('Authorization', AUTH_HEADER)
            .send({ company: 'Stripe', date: '2026-06-01', keep: ['Good'], improve: ['Pacing'], application_id: 42 })
            .expect(200);

        expect(resLink.body.application_id).toBe(42);

        const unlinked = buildInterview({ id: 1, application_id: null, company: 'Stripe' });
        sandbox.onTable('interviews').forUpdate({ data: unlinked, error: null });

        const resUnlink = await request(app)
            .put('/api/interviews/1')
            .set('Authorization', AUTH_HEADER)
            .send({ application_id: null })
            .expect(200);

        expect(resUnlink.body.application_id).toBeNull();
    });

    it('should accept valid decision values (passed, failed, null) and reject invalid values', async () => {
        const passedInterview = buildInterview({ id: 3, stage: 'Technical 2', decision: 'passed' });
        sandbox.onTable('interviews').forInsert({ data: passedInterview, error: null });

        const resPassed = await request(app)
            .post('/api/interviews')
            .set('Authorization', AUTH_HEADER)
            .send({ company: 'Stripe', stage: 'Technical 2', date: '2026-06-05', decision: 'passed', keep: ['Clear system design'] })
            .expect(200);
        expect(resPassed.body.decision).toBe('passed');

        const failedInterview = buildInterview({ id: 3, decision: 'failed' });
        sandbox.onTable('interviews').forUpdate({ data: failedInterview, error: null });

        const resFailed = await request(app)
            .put('/api/interviews/3')
            .set('Authorization', AUTH_HEADER)
            .send({ decision: 'failed' })
            .expect(200);
        expect(resFailed.body.decision).toBe('failed');

        await request(app)
            .put('/api/interviews/3')
            .set('Authorization', AUTH_HEADER)
            .send({ decision: 'maybe' })
            .expect(400);

        await request(app)
            .post('/api/interviews')
            .set('Authorization', AUTH_HEADER)
            .send({ company: '   ', keep: ['Valid point'] })
            .expect(400);

        await request(app)
            .post('/api/interviews')
            .set('Authorization', AUTH_HEADER)
            .send({ company: 'Stripe', keep: ['a'] })
            .expect(400);

        await request(app)
            .post('/api/interviews')
            .set('Authorization', AUTH_HEADER)
            .send({ company: 'Stripe', keep: [], improve: [] })
            .expect(400);
    });

    it('should delete an interview when row exists and return 404 when 0 rows are deleted', async () => {
        sandbox.onTable('application_history').forDelete({ data: [], error: null });
        sandbox.onTable('interviews').forDelete({ data: [{ id: 1 }], error: null });

        const okRes = await request(app)
            .delete('/api/interviews/1')
            .set('Authorization', AUTH_HEADER)
            .expect(200);
        expect(okRes.body).toEqual({ success: true });

        sandbox.onTable('interviews').forDelete({ data: [], error: null });
        await request(app)
            .delete('/api/interviews/999')
            .set('Authorization', AUTH_HEADER)
            .expect(404);
    });
});
