'use strict';

jest.mock('../../repositories/rss.repository');
const rssRepo = require('../../repositories/rss.repository');
const rssService = require('../../services/rss.service');

describe('rss.service (per-user multi-tenant)', () => {
    const userId = 'user-123';
    const mockClient = { from: jest.fn() };

    beforeEach(() => jest.clearAllMocks());

    describe('getFeeds', () => {
        it('should return feeds scoped to userId', async () => {
            rssRepo.findFeedsByUser.mockResolvedValue({ data: [{ id: 1, user_id: userId }], error: null });
            const result = await rssService.getFeeds(userId, mockClient);
            expect(result).toEqual([{ id: 1, user_id: userId }]);
            expect(rssRepo.findFeedsByUser).toHaveBeenCalledWith(userId, mockClient);
        });

        it('should throw on error', async () => {
            rssRepo.findFeedsByUser.mockResolvedValue({ data: null, error: { message: 'fail' } });
            await expect(rssService.getFeeds(userId, mockClient)).rejects.toThrow('fail');
        });
    });

    describe('addFeed', () => {
        it('should create feed scoped to userId', async () => {
            rssRepo.findFeedsByUser.mockResolvedValue({ data: [], error: null });
            rssRepo.createFeed.mockResolvedValue({ data: { id: 2, user_id: userId }, error: null });
            const result = await rssService.addFeed(userId, { url: 'rss.com' }, mockClient);
            expect(result.id).toBe(2);
            expect(rssRepo.createFeed).toHaveBeenCalledWith(userId, { url: 'rss.com' }, mockClient);
        });

        it('should reject when user hits MAX_RSS_FEEDS_PER_USER cap', async () => {
            const fullList = Array.from({ length: rssService.MAX_RSS_FEEDS_PER_USER }, (_, i) => ({ id: i + 1 }));
            rssRepo.findFeedsByUser.mockResolvedValue({ data: fullList, error: null });
            await expect(rssService.addFeed(userId, { url: 'rss.com' }, mockClient))
                .rejects.toThrow(/Maximum of/);
            expect(rssRepo.createFeed).not.toHaveBeenCalled();
        });

        it('should throw on error', async () => {
            rssRepo.findFeedsByUser.mockResolvedValue({ data: [], error: null });
            rssRepo.createFeed.mockResolvedValue({ data: null, error: { message: 'fail' } });
            await expect(rssService.addFeed(userId, {}, mockClient)).rejects.toThrow('fail');
        });
    });

    describe('updateFeed', () => {
        it('should set updated_at and scope to userId', async () => {
            rssRepo.updateFeed.mockResolvedValue({ data: { id: 1 }, error: null });
            const result = await rssService.updateFeed(userId, 1, { category: 'Backend' }, mockClient);
            expect(result.id).toBe(1);
            expect(rssRepo.updateFeed).toHaveBeenCalledWith(
                userId,
                1,
                expect.objectContaining({ category: 'Backend', updated_at: expect.any(String) }),
                mockClient
            );
        });

        it('should throw on error', async () => {
            rssRepo.updateFeed.mockResolvedValue({ data: null, error: { message: 'fail' } });
            await expect(rssService.updateFeed(userId, 1, {}, mockClient)).rejects.toThrow('fail');
        });
    });

    describe('deleteFeed', () => {
        it('should return { success: true } scoped to userId', async () => {
            rssRepo.removeFeed.mockResolvedValue({ error: null });
            const result = await rssService.deleteFeed(userId, 1, mockClient);
            expect(result).toEqual({ success: true });
            expect(rssRepo.removeFeed).toHaveBeenCalledWith(userId, 1, mockClient);
        });

        it('should throw on error', async () => {
            rssRepo.removeFeed.mockResolvedValue({ error: { message: 'fail' } });
            await expect(rssService.deleteFeed(userId, 1, mockClient)).rejects.toThrow('fail');
        });
    });

    describe('getJobs', () => {
        it('should return jobs scoped to userId', async () => {
            rssRepo.findJobsByUser.mockResolvedValue({ data: [{ id: 1, user_id: userId }], error: null });
            const result = await rssService.getJobs(userId, mockClient);
            expect(result).toEqual([{ id: 1, user_id: userId }]);
            expect(rssRepo.findJobsByUser).toHaveBeenCalledWith(userId, mockClient);
        });

        it('should throw on error', async () => {
            rssRepo.findJobsByUser.mockResolvedValue({ data: null, error: { message: 'fail' } });
            await expect(rssService.getJobs(userId, mockClient)).rejects.toThrow('fail');
        });
    });

    describe('markJobSeen & dismissJob', () => {
        it('marks an RSS job as seen scoped to userId', async () => {
            rssRepo.updateJob.mockResolvedValue({ data: { id: 9, seen: true }, error: null });
            const res = await rssService.markJobSeen(userId, 9, mockClient);
            expect(res).toEqual({ id: 9, seen: true });
            expect(rssRepo.updateJob).toHaveBeenCalledWith(userId, 9, { seen: true }, mockClient);
        });

        it('soft-dismisses an RSS job scoped to userId', async () => {
            rssRepo.dismissJob.mockResolvedValue({ error: null });
            const res = await rssService.dismissJob(userId, 9, mockClient);
            expect(res).toEqual({ success: true });
            expect(rssRepo.dismissJob).toHaveBeenCalledWith(userId, 9, mockClient);
        });
    });
});
