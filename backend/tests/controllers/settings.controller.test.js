'use strict';

jest.mock('../../services/settings.service');

const settingsService = require('../../services/settings.service');
const controller = require('../../controllers/settings.controller');
const { buildReqRes } = require('../helpers/factories');

describe('settings.controller', () => {
    beforeEach(() => jest.clearAllMocks());

    describe('getSettings', () => {
        it('should return data', async () => {
            const { req, res } = buildReqRes();
            settingsService.getSettings.mockResolvedValue({ timezone: 'UTC' });
            await controller.getSettings(req, res);
            expect(settingsService.getSettings).toHaveBeenCalledWith(req.user.id, req.supabase);
            expect(res.json).toHaveBeenCalledWith({ timezone: 'UTC' });
        });

        it('should throw on error', async () => {
            const { req, res } = buildReqRes();
            settingsService.getSettings.mockRejectedValue(new Error('fail'));
            await expect(controller.getSettings(req, res)).rejects.toThrow();
        });
    });

    describe('putSettings', () => {
        it('should return data', async () => {
            const { req, res } = buildReqRes({ body: { timezone: 'UTC' } });
            settingsService.saveSettings.mockResolvedValue({ timezone: 'UTC' });
            await controller.putSettings(req, res);
            expect(settingsService.saveSettings).toHaveBeenCalledWith(req.user.id, { timezone: 'UTC' }, req.supabase);
            expect(res.json).toHaveBeenCalledWith({ timezone: 'UTC' });
        });
    });

    describe('testSmtpConnection', () => {
        it('should delegate to settingsService.testSmtpConnection', async () => {
            const payload = { smtp_email: 'a@b.com', smtp_host: 'imap.gmail.com', smtp_port: 993, smtp_password: 'pass' };
            const { req, res } = buildReqRes({ body: payload });
            settingsService.testSmtpConnection.mockResolvedValue({ success: true });
            await controller.testSmtpConnection(req, res);
            expect(settingsService.testSmtpConnection).toHaveBeenCalledWith(req.user.id, payload, req.supabase);
            expect(res.json).toHaveBeenCalledWith({ success: true });
        });

        it('should propagate errors from settingsService.testSmtpConnection', async () => {
            const { req, res } = buildReqRes({ body: {} });
            settingsService.testSmtpConnection.mockRejectedValue(new Error('No password provided'));
            await expect(controller.testSmtpConnection(req, res)).rejects.toThrow('No password provided');
        });
    });

    describe('getEmailLogs', () => {
        it('should delegate to settingsService.getEmailLogs with req.query.limit and req.supabase', async () => {
            const { req, res } = buildReqRes({ query: { limit: '10' } });
            settingsService.getEmailLogs.mockResolvedValue([{ id: 1 }]);
            await controller.getEmailLogs(req, res);
            expect(settingsService.getEmailLogs).toHaveBeenCalledWith(req.user.id, '10', req.supabase);
            expect(res.json).toHaveBeenCalledWith([{ id: 1 }]);
        });

        it('should propagate errors from settingsService.getEmailLogs', async () => {
            const { req, res } = buildReqRes({ query: {} });
            settingsService.getEmailLogs.mockRejectedValue(new Error('db fail'));
            await expect(controller.getEmailLogs(req, res)).rejects.toThrow('db fail');
        });
    });

    describe('testAiToken', () => {
        it('should delegate to settingsService.testAiToken', async () => {
            const { req, res } = buildReqRes({ body: { provider: 'groq' } });
            settingsService.testAiToken.mockResolvedValue({ success: true, provider: 'groq' });
            await controller.testAiToken(req, res);
            expect(settingsService.testAiToken).toHaveBeenCalledWith(req.user.id, 'groq', req.supabase);
            expect(res.json).toHaveBeenCalledWith({ success: true, provider: 'groq' });
        });

        it('should propagate errors from settingsService.testAiToken', async () => {
            const { req, res } = buildReqRes({ body: {} });
            settingsService.testAiToken.mockRejectedValue(new Error('Provider is required.'));
            await expect(controller.testAiToken(req, res)).rejects.toThrow('Provider is required.');
        });
    });
});
