'use strict';

jest.mock('../../services/rss.service');
const rssService = require('../../services/rss.service');
const controller = require('../../controllers/rss.controller');
const { buildReqRes } = require('../helpers/factories');

describe('rss.controller', () => {
    beforeEach(() => jest.clearAllMocks());

    describe('getFeeds', () => {
        it('should return data', async () => {
            const { req, res } = buildReqRes();
            rssService.getFeeds.mockResolvedValue([{ id: 1 }]);
            await controller.getFeeds(req, res);
            expect(res.json).toHaveBeenCalledWith([{ id: 1 }]);
        });

        it('should throw on error', async () => {
            const { req, res } = buildReqRes();
            rssService.getFeeds.mockRejectedValue(new Error('fail'));
            await expect(controller.getFeeds(req, res)).rejects.toThrow();
        });
    });

    describe('postFeed', () => {
        it('should return data', async () => {
            const { req, res } = buildReqRes({ body: { url: 'https://example.com/feed.xml' } });
            rssService.addFeed.mockResolvedValue({ id: 1 });
            await controller.postFeed(req, res);
            expect(res.json).toHaveBeenCalledWith({ id: 1 });
        });
    });

    describe('putFeed', () => {
        it('should return updated data', async () => {
            const { req, res } = buildReqRes({ params: { id: 1 }, body: {} });
            rssService.updateFeed.mockResolvedValue({ id: 1 });
            await controller.putFeed(req, res);
            expect(res.json).toHaveBeenCalledWith({ id: 1 });
        });
    });

    describe('deleteFeed', () => {
        it('should return result', async () => {
            const { req, res } = buildReqRes({ params: { id: 1 } });
            rssService.deleteFeed.mockResolvedValue({ success: true });
            await controller.deleteFeed(req, res);
            expect(res.json).toHaveBeenCalledWith({ success: true });
        });
    });

    describe('pollFeeds', () => {
        it('should return poll summary', async () => {
            const { req, res } = buildReqRes();
            rssService.pollUserFeeds.mockResolvedValue({ polled: 1, newJobs: 2 });
            await controller.pollFeeds(req, res);
            expect(res.json).toHaveBeenCalledWith({ polled: 1, newJobs: 2 });
        });
    });

    describe('getJobs', () => {
        it('should return data', async () => {
            const { req, res } = buildReqRes();
            rssService.getJobs.mockResolvedValue([{ id: 1 }]);
            await controller.getJobs(req, res);
            expect(res.json).toHaveBeenCalledWith([{ id: 1 }]);
        });
    });

    describe('patchJob', () => {
        it('routes explicit bookmark/seen updates to updateJob', async () => {
            const { req, res } = buildReqRes({ params: { id: 5 }, body: { bookmarked: true } });
            rssService.updateJob.mockResolvedValue({ id: 5, bookmarked: true });
            await controller.patchJob(req, res);
            expect(rssService.updateJob).toHaveBeenCalledWith(req.user.id, 5, { bookmarked: true }, req.supabase);
            expect(res.json).toHaveBeenCalledWith({ id: 5, bookmarked: true });
        });
    });
});
