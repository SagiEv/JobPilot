'use strict';

jest.mock('../../services/tailor.service');
jest.mock('../../services/job.service');

const tailorService = require('../../services/tailor.service');
const jobService = require('../../services/job.service');
const controller = require('../../controllers/tailor.controller');
const { buildReqRes } = require('../helpers/factories');

describe('tailor.controller', () => {
    beforeEach(() => jest.clearAllMocks());

    describe('tailorCv', () => {
        it('should return 400 when job_description is missing', async () => {
            const { req, res } = buildReqRes({ body: {} });
            await expect(controller.tailorCv(req, res)).rejects.toThrow();
        });

        it('should return 202 with jobId on success', async () => {
            const { req, res } = buildReqRes({
                body: { job_description: 'SWE role', mode: 'full', use_profile_cv: 'true' },
            });
            jobService.createJob.mockResolvedValue('job-uuid');
            tailorService.runTailoringAsync.mockResolvedValue(undefined);

            await controller.tailorCv(req, res);

            expect(jobService.createJob).toHaveBeenCalledWith('user-uuid-123', 'tailor_cv', undefined);
            expect(res.status).toHaveBeenCalledWith(202);
            expect(res.json).toHaveBeenCalledWith({ jobId: 'job-uuid', status: 'pending' });
        });

        it('should return 500 on unexpected error', async () => {
            const { req, res } = buildReqRes({
                body: { job_description: 'test' },
            });
            jobService.createJob.mockRejectedValue(new Error('DB fail'));

            await expect(controller.tailorCv(req, res)).rejects.toThrow();
        });
    });

    describe('fetchJobFromUrl', () => {
        it('should return 400 when url is missing', async () => {
            const { req, res } = buildReqRes({ body: {} });
            await expect(controller.fetchJobFromUrl(req, res)).rejects.toThrow();
        });

        it('should return scraped job data on success', async () => {
            const { req, res } = buildReqRes({
                body: { url: 'https://boards.greenhouse.io/acme/jobs/1' },
            });
            tailorService.fetchJobFromUrl.mockResolvedValue({
                source: 'jina',
                job: { roleTitle: 'SWE', company: 'Acme', description: 'Build cool things' },
            });

            await controller.fetchJobFromUrl(req, res);

            expect(tailorService.fetchJobFromUrl).toHaveBeenCalledWith('https://boards.greenhouse.io/acme/jobs/1');
            expect(res.json).toHaveBeenCalledWith(
                expect.objectContaining({
                    success: true,
                    source: 'jina',
                    job: expect.objectContaining({ roleTitle: 'SWE' }),
                })
            );
        });

        it('should return 422 JSON cleanly without throwing on SITE_NOT_FETCHABLE', async () => {
            const { req, res } = buildReqRes({
                body: { url: 'https://play-perfect.com/careers/job' },
            });
            const err = Object.assign(new Error('Blocked by security check'), {
                status: 422,
                code: 'SITE_NOT_FETCHABLE',
            });
            tailorService.fetchJobFromUrl.mockRejectedValue(err);

            await controller.fetchJobFromUrl(req, res);

            expect(res.status).toHaveBeenCalledWith(422);
            expect(res.json).toHaveBeenCalledWith({
                status: 'error',
                code: 'SITE_NOT_FETCHABLE',
                message: 'Blocked by security check',
            });
        });
    });

    describe('getJobStatus', () => {
        it('should delegate to jobService.getJobForUser and return job data', async () => {
            const { req, res } = buildReqRes({ params: { id: 'job-123' } });
            jobService.getJobForUser.mockResolvedValue({ id: 'job-123', user_id: 'user-uuid-123', status: 'completed' });

            await controller.getJobStatus(req, res);

            expect(jobService.getJobForUser).toHaveBeenCalledWith('user-uuid-123', 'job-123', req.supabase);
            expect(res.json).toHaveBeenCalledWith(
                expect.objectContaining({ id: 'job-123', status: 'completed' })
            );
        });

        it('should return live progress hydrated by jobService.getJobForUser', async () => {
            const { req, res } = buildReqRes({ params: { id: 'job-456' } });
            jobService.getJobForUser.mockResolvedValue({
                id: 'job-456',
                user_id: 'user-uuid-123',
                status: 'pending',
                progress: {
                    step: 2,
                    totalSteps: 3,
                    label: 'Tailoring CV sections to fit the role…',
                    fallbackUsed: true,
                    fallbackNotice: 'Gemini is at daily quota — switched to Groq…',
                },
            });

            await controller.getJobStatus(req, res);

            expect(res.json).toHaveBeenCalledWith(
                expect.objectContaining({
                    id: 'job-456',
                    status: 'pending',
                    progress: expect.objectContaining({ step: 2, fallbackUsed: true }),
                })
            );
        });

        it('should propagate 403 when user does not own job', async () => {
            const { req, res } = buildReqRes({ params: { id: 'job-123' } });
            const err = Object.assign(new Error('Unauthorized'), { status: 403 });
            jobService.getJobForUser.mockRejectedValue(err);

            await expect(controller.getJobStatus(req, res)).rejects.toMatchObject({ status: 403 });
        });

        it('should throw when job not found', async () => {
            const { req, res } = buildReqRes({ params: { id: 'bad' } });
            jobService.getJobForUser.mockRejectedValue(new Error('Not found'));

            await expect(controller.getJobStatus(req, res)).rejects.toThrow();
        });
    });
});
