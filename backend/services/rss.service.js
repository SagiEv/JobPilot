const rssRepo = require('../repositories/rss.repository');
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

    const { data, error } = await rssRepo.createFeed(userId, feedData, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);
    return data;
};

const updateFeed = async (userId, id, updateData, supabaseClient) => {
    const payload = { ...updateData, updated_at: new Date().toISOString() };
    const { data, error } = await rssRepo.updateFeed(userId, id, payload, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);
    return data;
};

const deleteFeed = async (userId, id, supabaseClient) => {
    const { error } = await rssRepo.removeFeed(userId, id, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);
    return { success: true };
};

const getJobs = async (userId, supabaseClient) => {
    const { data, error } = await rssRepo.findJobsByUser(userId, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);
    return data;
};

const markJobSeen = async (userId, id, supabaseClient) => {
    const { data, error } = await rssRepo.updateJob(userId, id, { seen: true }, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);
    return data;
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
    getJobs,
    markJobSeen,
    dismissJob,
    MAX_RSS_FEEDS_PER_USER,
};
