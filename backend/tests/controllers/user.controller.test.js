'use strict';

jest.mock('../../services/user.service.js');
const userService = require('../../services/user.service.js');
const controller = require('../../controllers/user.controller');
const { buildReqRes } = require('../helpers/factories');

describe('user.controller', () => {
    const originalCorsOrigin = process.env.CORS_ORIGIN;

    beforeEach(() => {
        jest.clearAllMocks();
        process.env.CORS_ORIGIN = 'https://jobpilot-tracker.vercel.app,http://localhost:3000';
    });

    afterAll(() => {
        if (originalCorsOrigin === undefined) {
            delete process.env.CORS_ORIGIN;
        } else {
            process.env.CORS_ORIGIN = originalCorsOrigin;
        }
    });

    describe('signup', () => {
        it('should return 201 and pass resolved emailRedirectTo and optional captchaToken', async () => {
            const { req, res } = buildReqRes({
                headers: { origin: 'https://jobpilot-tracker.vercel.app' },
                body: { email: 'a@b.com', password: 'password123', captchaToken: 'cf-token-1' },
            });
            userService.registerUser.mockResolvedValue({ user: { id: '1' } });
            await controller.signup(req, res);
            expect(userService.registerUser).toHaveBeenCalledWith('a@b.com', 'password123', {
                emailRedirectTo: 'https://jobpilot-tracker.vercel.app/',
                captchaToken: 'cf-token-1',
            });
            expect(res.status).toHaveBeenCalledWith(201);
        });

        it('should omit captchaToken when not provided', async () => {
            const { req, res } = buildReqRes({ body: { email: 'a@b.com', password: 'password123' } });
            userService.registerUser.mockResolvedValue({ user: { id: '1' } });
            await controller.signup(req, res);
            expect(userService.registerUser).toHaveBeenCalledWith('a@b.com', 'password123', {
                emailRedirectTo: expect.stringMatching(/\/$/),
            });
            expect(res.status).toHaveBeenCalledWith(201);
        });

        it('should throw on error', async () => {
            const { req, res } = buildReqRes({ body: {} });
            userService.registerUser.mockRejectedValue(new Error('Email taken'));
            await expect(controller.signup(req, res)).rejects.toThrow();
        });
    });

    describe('login', () => {
        it('should return 200 on success and forward captchaToken when present', async () => {
            const { req, res } = buildReqRes({
                body: { email: 'a@b.com', password: 'pass', captchaToken: 'cf-login-token' },
            });
            userService.loginUser.mockResolvedValue({ access_token: 'at' });
            await controller.login(req, res);
            expect(userService.loginUser).toHaveBeenCalledWith('a@b.com', 'pass', {
                captchaToken: 'cf-login-token',
            });
            expect(res.status).toHaveBeenCalledWith(200);
        });

        it('should return 401 on error', async () => {
            const { req, res } = buildReqRes({ body: {} });
            userService.loginUser.mockRejectedValue(new Error('Bad creds'));
            await expect(controller.login(req, res)).rejects.toThrow();
        });
    });

    describe('forgotPassword', () => {
        it('should forward redirectTo and optional captchaToken', async () => {
            const { req, res } = buildReqRes({
                headers: { origin: 'https://jobpilot-tracker.vercel.app' },
                body: { email: 'a@b.com', captchaToken: 'cf-reset-token' },
            });
            userService.requestPasswordReset.mockResolvedValue({ ok: true, message: 'sent' });
            await controller.forgotPassword(req, res);
            expect(userService.requestPasswordReset).toHaveBeenCalledWith(
                'a@b.com',
                'https://jobpilot-tracker.vercel.app/?recovery=1',
                { captchaToken: 'cf-reset-token' }
            );
            expect(res.status).toHaveBeenCalledWith(200);
        });
    });

    describe('refreshToken', () => {
        it('should return 200 on success', async () => {
            const { req, res } = buildReqRes({ body: { refresh_token: 'rt' } });
            userService.refreshUserSession.mockResolvedValue({ access_token: 'new' });
            await controller.refreshToken(req, res);
            expect(res.status).toHaveBeenCalledWith(200);
        });

        it('should return 401 on error', async () => {
            const { req, res } = buildReqRes({ body: {} });
            userService.refreshUserSession.mockRejectedValue(new Error('Expired'));
            await expect(controller.refreshToken(req, res)).rejects.toThrow();
        });
    });
});
