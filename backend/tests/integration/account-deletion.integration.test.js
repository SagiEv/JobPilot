'use strict';

const request = require('supertest');
const app = require('../../server');
const { sandbox } = require('./setup.integration');
const { buildUser } = require('../helpers/factories');

describe('Integration: Account Deletion Security & Atomicity (DELETE /auth/account)', () => {
    const user = buildUser({ id: 'user-uuid-123', email: 'owner@example.com' });
    const AUTH_HEADER = 'Bearer mock-integration-token';

    beforeEach(() => {
        sandbox.reset();
        sandbox.setAuthUser(user);
    });

    it('rejects unauthenticated requests with 401', async () => {
        await request(app)
            .delete('/auth/account')
            .send({ confirmation: 'DELETE' })
            .expect(401);

        expect(sandbox.auth.admin.deleteUser).not.toHaveBeenCalled();
    });

    it('rejects missing or non-exact confirmation with 400', async () => {
        await request(app)
            .delete('/auth/account')
            .set('Authorization', AUTH_HEADER)
            .send({ confirmation: 'delete' })
            .expect(400);

        expect(sandbox.auth.admin.deleteUser).not.toHaveBeenCalled();
    });

    it('rejects IDOR and partial-delete tampering payloads with 400 (strict schema)', async () => {
        // Attempt to target another user
        await request(app)
            .delete('/auth/account')
            .set('Authorization', AUTH_HEADER)
            .set('X-Forwarded-For', '10.0.0.11')
            .send({ confirmation: 'DELETE', userId: 'victim-uuid-999' })
            .expect(400);

        // Attempt to request partial table deletion
        await request(app)
            .delete('/auth/account')
            .set('Authorization', AUTH_HEADER)
            .set('X-Forwarded-For', '10.0.0.12')
            .send({ confirmation: 'DELETE', tables: ['applications'] })
            .expect(400);

        expect(sandbox.auth.admin.deleteUser).not.toHaveBeenCalled();
    });

    it('rejects revoked session when live Supabase getUser check fails', async () => {
        sandbox.setAuthError({ message: 'Session revoked' });

        await request(app)
            .delete('/auth/account')
            .set('Authorization', AUTH_HEADER)
            .set('X-Forwarded-For', '10.0.0.13')
            .send({ confirmation: 'DELETE' })
            .expect(401);

        expect(sandbox.auth.admin.deleteUser).not.toHaveBeenCalled();
    });

    it('deletes strictly the authenticated user atomically and runs purge_user_data sweep', async () => {
        const res = await request(app)
            .delete('/auth/account')
            .set('Authorization', AUTH_HEADER)
            .set('X-Forwarded-For', '10.0.0.14')
            .send({ confirmation: 'DELETE' })
            .expect(200);

        expect(res.body.ok).toBe(true);
        expect(sandbox.auth.admin.deleteUser).toHaveBeenCalledTimes(1);
        expect(sandbox.auth.admin.deleteUser).toHaveBeenCalledWith('user-uuid-123');
        expect(sandbox.rpc).toHaveBeenCalledWith('purge_user_data', { p_user_id: 'user-uuid-123' });
    });
});
