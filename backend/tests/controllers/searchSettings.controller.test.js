'use strict';

jest.mock('../../services/searchSettings.service');
jest.mock('../../services/searchScraper.service');
jest.mock('../../services/scrapedJobs.service');
jest.mock('../../services/job.service');
const searchService = require('../../services/searchSettings.service');
const scraperService = require('../../services/searchScraper.service');
const scrapedJobsService = require('../../services/scrapedJobs.service');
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
            jobService.getJobForUser.mockResolvedValue({
                id: 'job-abc-123',
                user_id: req.user.id,
                status: 'pending',
                progress: { step: 2, totalSteps: 5, label: 'Scraping JFrog (2/5)…' },
            });

            await controller.getRunSearchStatus(req, res);

            expect(jobService.getJobForUser).toHaveBeenCalledWith(req.user.id, 'job-abc-123', req.supabase);
            expect(res.json).toHaveBeenCalledWith({
                id: 'job-abc-123',
                user_id: req.user.id,
                status: 'pending',
                progress: { step: 2, totalSteps: 5, label: 'Scraping JFrog (2/5)…' },
            });
        });

        it('propagates 403 from jobService.getJobForUser for another user', async () => {
            const { req, res } = buildReqRes({ params: { id: 'job-abc-123' } });
            const err = Object.assign(new Error('Unauthorized'), { status: 403 });
            jobService.getJobForUser.mockRejectedValue(err);

            await expect(controller.getRunSearchStatus(req, res)).rejects.toMatchObject({ status: 403 });
        });
    });

    describe('scrapedJobs RLS pass-through', () => {
        it('forwards req.supabase on updateScrapedJob, deleteScrapedJob, and bulkDeleteScrapedJobs', async () => {
            const fakeSupabase = { authClient: true };

            const updateCtx = buildReqRes({ params: { id: '42' }, body: { bookmarked: true } });
            updateCtx.req.supabase = fakeSupabase;
            scrapedJobsService.updateJob.mockResolvedValue({ id: 42, bookmarked: true });
            await controller.updateScrapedJob(updateCtx.req, updateCtx.res);
            expect(scrapedJobsService.updateJob).toHaveBeenCalledWith(updateCtx.req.user.id, '42', { bookmarked: true }, fakeSupabase);

            const delCtx = buildReqRes({ params: { id: '42' } });
            delCtx.req.supabase = fakeSupabase;
            scrapedJobsService.deleteJob.mockResolvedValue({ message: 'Job deleted successfully' });
            await controller.deleteScrapedJob(delCtx.req, delCtx.res);
            expect(scrapedJobsService.deleteJob).toHaveBeenCalledWith(delCtx.req.user.id, '42', fakeSupabase);

            const bulkCtx = buildReqRes({ body: { ids: [1, 2] } });
            bulkCtx.req.supabase = fakeSupabase;
            scrapedJobsService.deleteJobsBatch.mockResolvedValue({ message: 'Jobs deleted successfully', deletedCount: 2 });
            await controller.bulkDeleteScrapedJobs(bulkCtx.req, bulkCtx.res);
            expect(scrapedJobsService.deleteJobsBatch).toHaveBeenCalledWith(bulkCtx.req.user.id, [1, 2], fakeSupabase);
        });
    });
});
