const rssService = require('../services/rss.service');

exports.getFeeds = async (req, res) => {
    const data = await rssService.getFeeds(req.user.id, req.supabase);
    res.json(data);
};

exports.postFeed = async (req, res) => {
    const data = await rssService.addFeed(req.user.id, req.body, req.supabase);
    res.json(data);
};

exports.putFeed = async (req, res) => {
    const data = await rssService.updateFeed(req.user.id, req.params.id, req.body, req.supabase);
    res.json(data);
};

exports.deleteFeed = async (req, res) => {
    const result = await rssService.deleteFeed(req.user.id, req.params.id, req.supabase);
    res.json(result);
};

exports.pollFeeds = async (req, res) => {
    const summary = await rssService.pollUserFeeds(req.user.id);
    res.json(summary);
};

exports.getJobs = async (req, res) => {
    const data = await rssService.getJobs(req.user.id, req.supabase);
    res.json(data);
};

exports.patchJob = async (req, res) => {
    const hasExplicitBody = req.body && (typeof req.body.seen === 'boolean' || typeof req.body.bookmarked === 'boolean');
    const data = hasExplicitBody
        ? await rssService.updateJob(req.user.id, req.params.id, req.body, req.supabase)
        : await rssService.markJobSeen(req.user.id, req.params.id, req.supabase);
    res.json(data);
};

exports.deleteJob = async (req, res) => {
    const result = await rssService.dismissJob(req.user.id, req.params.id, req.supabase);
    res.json(result);
};
