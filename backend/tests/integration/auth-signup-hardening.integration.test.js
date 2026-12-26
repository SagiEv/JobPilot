'use strict';

const request = require('supertest');
const app = require('../../server');
const { sandbox } = require('./setup.integration');

describe('Integration: Auth Signup Hardening (POST /auth/signup, /auth/login, /auth/forgot-password)', () => {
    const originalCorsOrigin = process.env.CORS_ORIGIN;

    beforeEach(() => {
        sandbox.reset();
        process.env.CORS_ORIGIN = 'https://jobpilot-tracker.vercel.app,http://localhost:3000';
    });

    afterAll(() => {
        if (originalCorsOrigin === undefined) {
            delete process.env.CORS_ORIGIN;
        } else {
            process.env.CORS_ORIGIN = originalCorsOrigin;
        }
    });

    it('rejects reserved and disposable domains with 400 before calling Supabase signUp', async () => {
        const reservedRes = await request(app)
            .post('/auth/signup')
            .set('X-Forwarded-For', '198.51.100.1')
            .send({ email: 'fake@example.com', password: 'password123' })
            .expect(400);

        expect(reservedRes.body.code).toBe('INVALID_EMAIL_DOMAIN');
        expect(reservedRes.body.message).toMatch(/real email/i);

        const disposableRes = await request(app)
            .post('/auth/signup')
            .set('X-Forwarded-For', '198.51.100.2')
            .send({ email: 'temp@mailinator.com', password: 'password123' })
            .expect(400);

        expect(disposableRes.body.code).toBe('DISPOSABLE_EMAIL_DOMAIN');
        expect(disposableRes.body.message).toMatch(/disposable/i);
        expect(sandbox.auth.signUp).not.toHaveBeenCalled();
    });

    it('forwards emailRedirectTo and captchaToken to Supabase signUp for valid email domains', async () => {
        sandbox.auth.signUp.mockResolvedValue({
            data: { user: { id: 'new-user-1', email: 'alice@gmail.com' }, session: null },
            error: null,
        });

        const res = await request(app)
            .post('/auth/signup')
            .set('X-Forwarded-For', '198.51.100.3')
            .set('Origin', 'https://jobpilot-tracker.vercel.app')
            .send({
                email: 'Alice@Gmail.com',
                password: 'password123',
                captchaToken: 'cf-turnstile-token-abc',
            })
            .expect(201);

        expect(res.body.user.id).toBe('new-user-1');
        expect(sandbox.auth.signUp).toHaveBeenCalledWith({
            email: 'alice@gmail.com',
            password: 'password123',
            options: {
                emailRedirectTo: 'https://jobpilot-tracker.vercel.app/',
                captchaToken: 'cf-turnstile-token-abc',
            },
        });
    });

    it('rate-limits repeated signups for the same IP+email after 3 attempts with 429', async () => {
        sandbox.auth.signUp.mockResolvedValue({
            data: { user: { id: 'u1' }, session: null },
            error: null,
        });

        const ip = '198.51.100.10';
        for (let i = 0; i < 3; i += 1) {
            await request(app)
                .post('/auth/signup')
                .set('X-Forwarded-For', ip)
                .send({ email: 'repeat@gmail.com', password: 'password123' })
                .expect(201);
        }

        const blocked = await request(app)
            .post('/auth/signup')
            .set('X-Forwarded-For', ip)
            .send({ email: 'repeat@gmail.com', password: 'password123' })
            .expect(429);

        expect(blocked.headers['retry-after']).toBeDefined();
        expect(sandbox.auth.signUp).toHaveBeenCalledTimes(3);
    });

    it('rate-limits signups per IP across distinct emails after 5 attempts with 429', async () => {
        sandbox.auth.signUp.mockResolvedValue({
            data: { user: { id: 'u2' }, session: null },
            error: null,
        });

        const ip = '198.51.100.11';
        for (let i = 0; i < 5; i += 1) {
            await request(app)
                .post('/auth/signup')
                .set('X-Forwarded-For', ip)
                .send({ email: `user${i}@gmail.com`, password: 'password123' })
                .expect(201);
        }

        const blocked = await request(app)
            .post('/auth/signup')
            .set('X-Forwarded-For', ip)
            .send({ email: 'user6@gmail.com', password: 'password123' })
            .expect(429);

        expect(blocked.headers['retry-after']).toBeDefined();
        expect(sandbox.auth.signUp).toHaveBeenCalledTimes(5);
    });

    it('forwards captchaToken on login and forgot-password routes', async () => {
        sandbox.auth.signInWithPassword.mockResolvedValue({
            data: {
                user: { id: 'u-login', email: 'bob@gmail.com' },
                session: { access_token: 'at', refresh_token: 'rt' },
            },
            error: null,
        });

        await request(app)
            .post('/auth/login')
            .set('X-Forwarded-For', '198.51.100.20')
            .send({ email: 'bob@gmail.com', password: 'password123', captchaToken: 'cf-login-1' })
            .expect(200);

        expect(sandbox.auth.signInWithPassword).toHaveBeenCalledWith({
            email: 'bob@gmail.com',
            password: 'password123',
            options: { captchaToken: 'cf-login-1' },
        });

        sandbox.onRpc('get_auth_user_providers', {
            data: [{ email_confirmed: true, providers: ['email'] }],
            error: null,
        });

        await request(app)
            .post('/auth/forgot-password')
            .set('X-Forwarded-For', '198.51.100.21')
            .set('Origin', 'https://jobpilot-tracker.vercel.app')
            .send({ email: 'bob@gmail.com', captchaToken: 'cf-reset-1' })
            .expect(200);

        expect(sandbox.auth.resetPasswordForEmail).toHaveBeenCalledWith('bob@gmail.com', {
            redirectTo: 'https://jobpilot-tracker.vercel.app/?recovery=1',
            captchaToken: 'cf-reset-1',
        });
    });
});
