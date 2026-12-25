const AppError = require('../utils/AppError');
// supabaseClient required lazily inside functions to avoid circular dependency issues

// Lightweight in-memory live progress store (0 extra DB writes during processing)
const PROGRESS_TTL_MS = 10 * 60 * 1000;
const progressMap = new Map();

function pruneExpiredProgress() {
    const now = Date.now();
    for (const [id, entry] of progressMap.entries()) {
        if (now - entry._updatedAt > PROGRESS_TTL_MS) {
            progressMap.delete(id);
        }
    }
}

function setJobProgress(jobId, patch) {
    if (!jobId || !patch || typeof patch !== 'object') return;
    if (progressMap.size > 100) pruneExpiredProgress();
    const prev = progressMap.get(jobId) || {};
    progressMap.set(jobId, {
        ...prev,
        ...patch,
        _updatedAt: Date.now(),
    });
}

function getJobProgress(jobId) {
    if (!jobId) return null;
    const entry = progressMap.get(jobId);
    if (!entry) return null;
    if (Date.now() - entry._updatedAt > PROGRESS_TTL_MS) {
        progressMap.delete(jobId);
        return null;
    }
    const { _updatedAt, ...clean } = entry;
    return clean;
}

function clearJobProgress(jobId) {
    if (jobId) progressMap.delete(jobId);
}

/**
 * Creates a new async job record
 * @param {string} userId - UUID of the user
 * @param {string} type - Job type (e.g. 'tailor_cv')
 * @returns {Promise<string>} jobId
 */
async function createJob(userId, type, client) {
    const { data, error } = await client
        .from('ai_jobs')
        .insert([{ user_id: userId, type: type, status: 'pending' }])
        .select('id')
        .single();
        
    if (error) {
        console.error('Error creating job:', error);
        throw new AppError('Failed to create background job', 400);
    }
    
    return data.id;
}

/**
 * Updates a job's status to completed with the result
 * @param {string} jobId - UUID of the job
 * @param {object} resultData - JSON data to save
 */
async function completeJob(jobId, resultData, client) {
    clearJobProgress(jobId);
    const { adminSupabase } = require('../supabaseClient');
    const { error } = await adminSupabase
        .from('ai_jobs')
        .update({ 
            status: 'completed', 
            result_data: resultData,
            updated_at: new Date().toISOString()
        })
        .eq('id', jobId);
        
    if (error) {
        console.error(`Error completing job ${jobId}:`, error);
    }
}

/**
 * Updates a job's status to failed with an error message and optional extra data
 * @param {string} jobId - UUID of the job
 * @param {string|object} errorMessage - Error details
 */
async function failJob(jobId, errorData, client) {
    clearJobProgress(jobId);
    let message = "Unknown error";
    let result_data = null;
    
    if (typeof errorData === 'string') {
        message = errorData;
    } else if (errorData && typeof errorData === 'object') {
        message = errorData.message || errorData.error || 'Unknown error';
        const meta = {};
        if (errorData.error_code) meta.error_code = errorData.error_code;
        if (errorData.provider) meta.provider = errorData.provider;
        if (errorData.retry_after_seconds != null) meta.retry_after_seconds = errorData.retry_after_seconds;
        if (errorData.suggested_model) meta.suggested_model = errorData.suggested_model;
        if (errorData.suggested_provider) meta.suggested_provider = errorData.suggested_provider;
        if (Array.isArray(errorData.warnings) && errorData.warnings.length > 0) meta.warnings = errorData.warnings;
        if (Object.keys(meta).length > 0) {
            result_data = meta;
        }
    }
    
    const { adminSupabase } = require('../supabaseClient');
    const { error } = await adminSupabase
        .from('ai_jobs')
        .update({ 
            status: 'failed', 
            error_message: message,
            result_data: result_data,
            updated_at: new Date().toISOString()
        })
        .eq('id', jobId);
        
    if (error) {
        console.error(`Error failing job ${jobId}:`, error);
    }
}

/**
 * Retrieves a job by ID
 * @param {string} jobId - UUID of the job
 */
async function getJob(jobId, client) {
    const { data, error } = await client
        .from('ai_jobs')
        .select('*')
        .eq('id', jobId)
        .single();
        
    if (error) {
        throw new AppError('Job not found', 400);
    }
    
    return data;
}

/**
 * Retrieves a job by ID, enforces ownership, and hydrates live in-memory progress
 * while the job is pending or processing.
 */
async function getJobForUser(userId, jobId, client) {
    const job = await getJob(jobId, client);

    if (job.user_id !== userId) {
        throw new AppError('Unauthorized', 403);
    }

    if (job.status === 'pending' || job.status === 'processing') {
        const progress = getJobProgress(jobId);
        if (progress) {
            return { ...job, progress };
        }
    }

    return job;
}

async function deleteOlderThan(daysAgo, client) {
    const days = Number(daysAgo);
    if (!Number.isFinite(days) || days <= 0) return { data: null, error: null };
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
    const db = client || require('../supabaseClient').adminSupabase;
    return await db
        .from('ai_jobs')
        .delete()
        .lt('created_at', cutoff);
}

module.exports = {
    createJob,
    completeJob,
    failJob,
    getJob,
    getJobForUser,
    deleteOlderThan,
    setJobProgress,
    getJobProgress,
    clearJobProgress,
};
