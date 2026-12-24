'use strict';

const request = require('supertest');
const app = require('../../server');
const { sandbox } = require('./setup.integration');
const { buildUser } = require('../helpers/factories');

describe('Integration: Settings Persistence & Schema Validation (PUT /api/settings)', () => {
    const user = buildUser({ id: 'user-uuid-123', email: 'owner@example.com' });
    const AUTH_HEADER = 'Bearer mock-integration-token';

    beforeEach(() => {
        sandbox.reset();
        sandbox.setAuthUser(user);
    });

    it('preserves ai_routing (including rssClassification) through Zod validation and persists it', async () => {
        const nextRouting = {
            cvTailoring: { provider: 'groq', model: '', pipeline_mode: 'standard' },
            rssClassification: { provider: 'groq', model: '', enabled: true },
        };

        // 1. upsertSettings -> findSettings returns existing row
        sandbox.onTable('app_settings').forSelect({
            data: { id: 42, user_id: user.id, groq_token_encrypted: 'enc-groq', ai_routing: {} },
            error: null,
        });
        // 2. upsertSettings -> update returns updated row
        sandbox.onTable('app_settings').forUpdate({
            data: {
                id: 42,
                user_id: user.id,
                groq_token_encrypted: 'enc-groq',
                ai_routing: nextRouting,
                timezone: 'Asia/Jerusalem',
            },
            error: null,
        });

        const res = await request(app)
            .put('/api/settings')
            .set('Authorization', AUTH_HEADER)
            .send({ ai_routing: nextRouting })
            .expect(200);

        const updateCalls = sandbox.getCallsTo('app_settings', 'update');
        expect(updateCalls).toHaveLength(1);
        expect(updateCalls[0].args).toEqual({ ai_routing: nextRouting });
        expect(res.body.ai_routing).toEqual(nextRouting);
    });

    it('preserves timezone, smtp_enabled, smtp_poll_interval_min, and nullable smtp fields', async () => {
        const payload = {
            timezone: 'America/New_York',
            smtp_email: null,
            smtp_host: null,
            smtp_port: 993,
            smtp_enabled: true,
            smtp_poll_interval_min: 10,
        };

        sandbox.onTable('app_settings').forSelect({
            data: { id: 42, user_id: user.id },
            error: null,
        });
        sandbox.onTable('app_settings').forUpdate({
            data: {
                id: 42,
                user_id: user.id,
                ...payload,
                ai_routing: {},
            },
            error: null,
        });

        const res = await request(app)
            .put('/api/settings')
            .set('Authorization', AUTH_HEADER)
            .send(payload)
            .expect(200);

        const updateCalls = sandbox.getCallsTo('app_settings', 'update');
        expect(updateCalls).toHaveLength(1);
        expect(updateCalls[0].args).toEqual(payload);
        expect(res.body.timezone).toBe('America/New_York');
        expect(res.body.smtp_enabled).toBe(true);
        expect(res.body.smtp_poll_interval_min).toBe(10);
    });
});
