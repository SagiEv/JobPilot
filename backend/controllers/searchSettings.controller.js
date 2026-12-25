const searchService = require('../services/searchSettings.service');
const scraperService = require('../services/searchScraper.service');
const scrapedJobsService = require('../services/scrapedJobs.service');
const jobService = require('../services/job.service');
const logger = require('../utils/logger');

exports.getSettings = async (req, res) => {
    const data = await searchService.getSettings(req.user.id, req.supabase);
    res.json(data);
};

exports.putSettings = async (req, res) => {
    const data = await searchService.saveSettings(req.user.id, req.body, req.supabase);
    res.json(data);
};

exports.getSites = async (req, res) => {
    const data = await searchService.getSites(req.user.id, req.supabase);
    res.json(data);
};

exports.postSite = async (req, res) => {
    const data = await searchService.addSite(req.user.id, req.body, req.supabase);
    res.json(data);
};

exports.putSite = async (req, res) => {
    const data = await searchService.updateSite(req.user.id, req.params.id, req.body, req.supabase);
    res.json(data);
};

exports.deleteSite = async (req, res) => {
    const result = await searchService.deleteSite(req.user.id, req.params.id, req.supabase);
    res.json(result);
};

/* ── Scraped Jobs & Search Execution ──────────────────────────────────── */

exports.runSearch = async (req, res) => {
    const userId = req.user.id;
    const jobId = await jobService.createJob(userId, 'career_search', req.supabase);

    res.status(202).json({ jobId, status: 'pending' });

    scraperService
        .runSearchForUserAsync(userId, jobId, req.supabase)
        .catch((err) => logger.error({ err, userId, jobId }, 'Async career search background error'));
};

exports.getRunSearchStatus = async (req, res) => {
    const job = await jobService.getJobForUser(req.user.id, req.params.id, req.supabase);
    res.json(job);
};

exports.getScrapedJobs = async (req, res) => {
    const data = await scrapedJobsService.getJobsByUser(req.user.id, req.supabase);
    res.status(200).json(data);
};

exports.updateScrapedJob = async (req, res) => {
    const data = await scrapedJobsService.updateJob(req.user.id, req.params.id, req.body, req.supabase);
    res.status(200).json(data);
};

exports.deleteScrapedJob = async (req, res) => {
    const result = await scrapedJobsService.deleteJob(req.user.id, req.params.id, req.supabase);
    res.status(200).json(result);
};

exports.bulkDeleteScrapedJobs = async (req, res) => {
    const result = await scrapedJobsService.deleteJobsBatch(req.user.id, req.body?.ids, req.supabase);
    res.status(200).json(result);
};