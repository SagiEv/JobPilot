'use strict';

const request = require('supertest');
const app = require('../../server');

describe('Maintenance Mode middleware', () => {
    const originalEnv = {
        MAINTENANCE_MODE: process.env.MAINTENANCE_MODE,
        MAINTENANCE_MESSAGE: process.env.MAINTENANCE_MESSAGE,
        MAINTENANCE_ETA: process.env.MAINTENANCE_ETA,
    };

    afterEach(() => {
        if (originalEnv.MAINTENANCE_MODE === undefined) delete process.env.MAINTENANCE_MODE;
        else process.env.MAINTENANCE_MODE = originalEnv.MAINTENANCE_MODE;

        if (originalEnv.MAINTENANCE_MESSAGE === undefined) delete process.env.MAINTENANCE_MESSAGE;
        else process.env.MAINTENANCE_MESSAGE = originalEnv.MAINTENANCE_MESSAGE;

        if (originalEnv.MAINTENANCE_ETA === undefined) delete process.env.MAINTENANCE_ETA;
        else process.env.MAINTENANCE_ETA = originalEnv.MAINTENANCE_ETA;
    });

    it('returns 200 ok on /api/health when MAINTENANCE_MODE is disabled', async () => {
        delete process.env.MAINTENANCE_MODE;

        const res = await request(app).get('/api/health');

        expect(res.status).toBe(200);
        expect(res.body.status).toBe('ok');
    });

    it('returns 503 maintenance payload on /api/health and API routes when MAINTENANCE_MODE=true', async () => {
        process.env.MAINTENANCE_MODE = 'true';
        process.env.MAINTENANCE_MESSAGE = 'Database migration in progress.';
        process.env.MAINTENANCE_ETA = '10 minutes';

        const healthRes = await request(app).get('/api/health');
        expect(healthRes.status).toBe(503);
        expect(healthRes.headers['retry-after']).toBe('60');
        expect(healthRes.body).toEqual({
            status: 'maintenance',
            maintenance: true,
            message: 'Database migration in progress.',
            eta: '10 minutes',
        });

        const apiRes = await request(app).get('/api/applications');
        expect(apiRes.status).toBe(503);
        expect(apiRes.body.maintenance).toBe(true);
    });
});
