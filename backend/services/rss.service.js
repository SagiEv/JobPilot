const rssRepo = require('../repositories/rss.repository');
const { pollFeedsForUser, pollSingleFeed } = require('./rssPoller.service');
const { validateSafeHttpUrl } = require('../utils/scraper.util');
const { buildHealthResetPatch } = require('../utils/sourceHealth.util');
const AppError = require('../utils/AppError');

const MAX_RSS_FEEDS_PER_USER = Math.max(1, Number(process.env.MAX_RSS_FEEDS_PER_USER) || 20);

const getFeeds = async (userId, supabaseClient) => {
    const { data, error } = await rssRepo.findFeedsByUser(userId, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);
    return data;
};

const addFeed = async (userId, feedData, supabaseClient) => {
    const existingRes = await rssRepo.findFeedsByUser(userId, supabaseClient);
    if (existingRes?.error) {
        throw new AppError(existingRes.error.message, existingRes.error.status || 400, existingRes.error.code);
    }
    if ((existingRes?.data || []).length >= MAX_RSS_FEEDS_PER_USER) {
        throw new AppError(`Maximum of ${MAX_RSS_FEEDS_PER_USER} RSS feeds allowed per user.`, 400);
    }

    const payload = { ...feedData };
    if (payload.url) {
        payload.url = validateSafeHttpUrl(payload.url);
    }

    const { data, error } = await rssRepo.createFeed(userId, payload, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);

    // Trigger a non-blocking initial poll so telemetry & matches appear immediately
    if (data && data.enabled !== false && process.env.NODE_ENV !== 'test') {
        Promise.resolve().then(() => pollSingleFeed(data)).catch(() => {});
    }

    return data;
};

const updateFeed = async (userId, id, updateData, supabaseClient) => {
    const payload = { ...updateData, updated_at: new Date().toISOString() };
    if (typeof payload.url === 'string' && payload.url.trim()) {
        payload.url = validateSafeHttpUrl(payload.url);
    }
    if (payload.url || payload.enabled === true) {
        Object.assign(payload, buildHealthResetPatch('rss'));
    }

    const { data, error } = await rssRepo.updateFeed(userId, id, payload, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);
    return data;
};

const deleteFeed = async (userId, id, supabaseClient) => {
    const { error } = await rssRepo.removeFeed(userId, id, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);
    return { success: true };
};

const pollUserFeeds = async (userId) => {
    return await pollFeedsForUser(userId);
};

const getJobs = async (userId, supabaseClient) => {
    const { data, error } = await rssRepo.findJobsByUser(userId, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);
    return data;
};

const updateJob = async (userId, id, updatePayload = {}, supabaseClient) => {
    const patch = {};
    if (typeof updatePayload?.seen === 'boolean') {
        patch.seen = updatePayload.seen;
    }
    if (typeof updatePayload?.bookmarked === 'boolean') {
        patch.bookmarked = updatePayload.bookmarked;
    }
    // Backward-compatible default when PATCH body is omitted (markJobSeen)
    if (Object.keys(patch).length === 0) {
        patch.seen = true;
    }

    const { data, error } = await rssRepo.updateJob(userId, id, patch, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);
    return data;
};

const markJobSeen = async (userId, id, supabaseClient) => {
    return await updateJob(userId, id, { seen: true }, supabaseClient);
};

const dismissJob = async (userId, id, supabaseClient) => {
    const { error } = await rssRepo.dismissJob(userId, id, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);
    return { success: true };
};

module.exports = {
    getFeeds,
    addFeed,
    updateFeed,
    deleteFeed,
    pollUserFeeds,
    getJobs,
    updateJob,
    markJobSeen,
    dismissJob,
    MAX_RSS_FEEDS_PER_USER,
};
