const tailorService = require('../services/tailor.service');
const jobService = require('../services/job.service');
const AppError = require('../utils/AppError');
const logger = require('../utils/logger');

exports.tailorCv = async (req, res) => {
    const userId = req.user.id;
    const { job_description, mode, use_profile_cv, pipeline_mode, cv_version_id } = req.body;
    const cv_file = req.file;

    if (!job_description) {
        throw new AppError('job_description is required', 400);
    }

    const useProfile = use_profile_cv === 'true' || use_profile_cv === true;

    // 1. Create Job in DB
    const jobId = await jobService.createJob(userId, 'tailor_cv', req.supabase);

    // 2. Return Job ID immediately to frontend
    res.status(202).json({ jobId, status: 'pending' });

    // 3. Start async execution in background (do not await)
    tailorService.runTailoringAsync(
        userId,
        jobId,
        job_description,
        mode,
        useProfile,
        cv_file,
        req.supabase,
        pipeline_mode,
        cv_version_id || null
    ).catch((err) => logger.error({ err, userId, jobId }, 'Async tailoring background error'));
};

exports.fetchJobFromUrl = async (req, res) => {
    const { url } = req.body || {};
    if (!url || typeof url !== 'string' || !url.trim()) {
        throw new AppError('url is required', 400);
    }

    const result = await tailorService.fetchJobFromUrl(url.trim());
    res.json({ success: true, ...result });
};

exports.getJobStatus = async (req, res) => {
    const job = await jobService.getJobForUser(req.user.id, req.params.id, req.supabase);
    res.json(job);
};
