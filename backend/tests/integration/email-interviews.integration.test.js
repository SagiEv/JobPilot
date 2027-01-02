'use strict';

const request = require('supertest');
const app = require('../../server');
const { sandbox } = require('./setup.integration');
const { buildUser } = require('../helpers/factories');

describe('Integration: Email Auto-Interviews API Validation & Anti-Abuse', () => {
    const user = buildUser({ id: 'user-uuid-123', email: 'owner@example.com' });
    const AUTH_HEADER = 'Bearer mock-integration-token';

    beforeEach(() => {
        sandbox.reset();
        sandbox.setAuthUser(user);
    });

    it('rejects invalid revert scope and extra fields on POST /api/notifications/:id/revert', async () => {
        const res = await request(app)
            .post('/api/notifications/55/revert')
            .set('Authorization', AUTH_HEADER)
            .send({ scope: 'drop_database' })
            .expect(400);

        expect(res.body.status).toBe('error');
        expect(sandbox.getCallsTo('notifications', 'select')).toHaveLength(0);
    });

    it('rejects forged client event fields on POST /api/notifications/:id/accept (strict Zod)', async () => {
        const res = await request(app)
            .post('/api/notifications/55/accept')
            .set('Authorization', AUTH_HEADER)
            .send({ applicationId: 10, title: 'Spoofed Title', external_uid: 'hijack' })
            .expect(400);

        expect(res.body.status).toBe('error');
        expect(sandbox.getCallsTo('events', 'insert')).toHaveLength(0);
    });

    it('strips internal source, external_uid, and source_email_message_id on POST /api/events', async () => {
        sandbox.onTable('events').forInsert({
            data: {
                id: 300,
                user_id: user.id,
                title: 'Manual Interview',
                company: 'Nimbus Cloud',
                date: '2027-01-12T10:00:00.000Z',
                type: 'interview',
                all_day: false,
                status: 'scheduled',
            },
            error: null,
        });
        sandbox.onTable('notifications').forSelect({ data: [], error: null });

        await request(app)
            .post('/api/events')
            .set('Authorization', AUTH_HEADER)
            .send({
                title: 'Manual Interview',
                company: 'Nimbus Cloud',
                date: '2027-01-12T10:00:00.000Z',
                type: 'interview',
                source: 'email_auto',
                external_uid: 'forged-uid-12345678',
                source_email_message_id: '<forged@evil.com>',
            })
            .expect(200);

        const insertCalls = sandbox.getCallsTo('events', 'insert');
        expect(insertCalls).toHaveLength(1);
        const insertedRow = insertCalls[0].args[0];
        expect(insertedRow.source).toBeUndefined();
        expect(insertedRow.external_uid).toBeUndefined();
        expect(insertedRow.source_email_message_id).toBeUndefined();
    });

    it('persists smtp_auto_create_interviews and smtp_suggest_calendar_events toggles via PUT /api/settings', async () => {
        sandbox.onTable('app_settings').forSelect({
            data: { id: 42, user_id: user.id, smtp_auto_create_interviews: true, smtp_suggest_calendar_events: true },
            error: null,
        });
        sandbox.onTable('app_settings').forUpdate({
            data: { id: 42, user_id: user.id, smtp_auto_create_interviews: false, smtp_suggest_calendar_events: false },
            error: null,
        });

        const res = await request(app)
            .put('/api/settings')
            .set('Authorization', AUTH_HEADER)
            .send({ smtp_auto_create_interviews: false, smtp_suggest_calendar_events: false })
            .expect(200);

        expect(res.body.smtp_auto_create_interviews).toBe(false);
        expect(res.body.smtp_suggest_calendar_events).toBe(false);
        const updateCalls = sandbox.getCallsTo('app_settings', 'update');
        expect(updateCalls[0].args).toEqual({
            smtp_auto_create_interviews: false,
            smtp_suggest_calendar_events: false,
        });
    });
});
