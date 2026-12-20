'use strict';

jest.mock('../../services/searchSettings.service');
jest.mock('../../services/searchScraper.service');
jest.mock('../../services/job.service');
const searchService = require('../../services/searchSettings.service');
const scraperService = require('../../services/searchScraper.service');
const jobService = require('../../services/job.service');
const controller = require('../../controllers/searchSettings.controller');
const { buildReqRes } = require('../helpers/factories');

describe('searchSettings.controller', () => {
    beforeEach(() => jest.clearAllMocks());

    describe('getSettings', () => {
        it('should return data', async () => {
            const { req, res } = buildReqRes();
            searchService.getSettings.mockResolvedValue({ keywords: 'node' });
            await controller.getSettings(req, res);
            expect(res.json).toHaveBeenCalledWith({ keywords: 'node' });
        });

        it('should throw on error', async () => {
            const { req, res } = buildReqRes();
            searchService.getSettings.mockRejectedValue(new Error('fail'));
            await expect(controller.getSettings(req, res)).rejects.toThrow();
        });
    });

    describe('putSettings', () => {
        it('should return data', async () => {
            const { req, res } = buildReqRes({ body: { keywords: 'react' } });
            searchService.saveSettings.mockResolvedValue({ id: 1 });
            await controller.putSettings(req, res);
            expect(res.json).toHaveBeenCalledWith({ id: 1 });
        });
    });

    describe('getSites', () => {
        it('should return data', async () => {
            const { req, res } = buildReqRes();
            searchService.getSites.mockResolvedValue([{ id: 1 }]);
            await controller.getSites(req, res);
            expect(res.json).toHaveBeenCalledWith([{ id: 1 }]);
        });
    });

    describe('postSite', () => {
        it('should return data', async () => {
            const { req, res } = buildReqRes({ body: { url: 'linkedin.com' } });
            searchService.addSite.mockResolvedValue({ id: 1 });
            await controller.postSite(req, res);
            expect(res.json).toHaveBeenCalledWith({ id: 1 });
        });
    });

    describe('putSite', () => {
        it('should return updated data', async () => {
            const { req, res } = buildReqRes({ params: { id: 1 }, body: {} });
            searchService.updateSite.mockResolvedValue({ id: 1 });
            await controller.putSite(req, res);
            expect(res.json).toHaveBeenCalledWith({ id: 1 });
        });
    });

    describe('deleteSite', () => {
        it('should return result', async () => {
            const { req, res } = buildReqRes({ params: { id: 1 } });
            searchService.deleteSite.mockResolvedValue({ success: true });
            await controller.deleteSite(req, res);
            expect(res.json).toHaveBeenCalledWith({ success: true });
        });
    });

    describe('runSearch (async 202 polling)', () => {
        it('creates an async career_search job and responds with 202', async () => {
            const { req, res } = buildReqRes();
            jobService.createJob.mockResolvedValue('job-abc-123');
            scraperService.runSearchForUserAsync.mockResolvedValue(undefined);

            await controller.runSearch(req, res);

            expect(jobService.createJob).toHaveBeenCalledWith(req.user.id, 'career_search', req.supabase);
            expect(res.status).toHaveBeenCalledWith(202);
            expect(res.json).toHaveBeenCalledWith({ jobId: 'job-abc-123', status: 'pending' });
            expect(scraperService.runSearchForUserAsync).toHaveBeenCalledWith(req.user.id, 'job-abc-123', req.supabase);
        });

        it('returns live progress on pending poll via getRunSearchStatus', async () => {
            const { req, res } = buildReqRes({ params: { id: 'job-abc-123' } });
            jobService.getJob.mockResolvedValue({ id: 'job-abc-123', user_id: req.user.id, status: 'pending' });
            jobService.getJobProgress.mockReturnValue({ step: 2, totalSteps: 5, label: 'Scraping JFrog (2/5)…' });

            await controller.getRunSearchStatus(req, res);

            expect(res.json).toHaveBeenCalledWith({
                id: 'job-abc-123',
                user_id: req.user.id,
                status: 'pending',
                progress: { step: 2, totalSteps: 5, label: 'Scraping JFrog (2/5)…' },
            });
        });

        it('rejects getRunSearchStatus with 403 for another user', async () => {
            const { req, res } = buildReqRes({ params: { id: 'job-abc-123' } });
            jobService.getJob.mockResolvedValue({ id: 'job-abc-123', user_id: 'other-user', status: 'completed' });

            await expect(controller.getRunSearchStatus(req, res)).rejects.toMatchObject({ status: 403 });
        });
    });
});
