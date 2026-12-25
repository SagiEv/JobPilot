const logger = require('../utils/logger');

// Centralized error logic
const errorHandler = (err, req, res, next) => {
    let statusCode = err.status || 500;
    let message = err.message || 'Internal Server Error';

    // Calendar scheduling conflict (409)
    if (err.code === 'CONFLICTING_EVENT') {
        statusCode = 409;
        return res.status(409).json({
            status: 'error',
            error: message,
            message,
            code: err.code,
            conflictData: err.conflictData,
        });
    }

    // Expected scraper/fetchability rejections (422) — log quietly unless served from negative cache
    if (statusCode === 422 || err.code === 'SITE_NOT_FETCHABLE' || err.code === 'JOB_EXPIRED') {
        if (!err.fromNegativeCache) {
            logger.warn(
                { url: req?.body?.url, code: err.code || 'SITE_NOT_FETCHABLE' },
                '[SCRAPER] Job URL not fetchable'
            );
        }
        return res.status(422).json({
            status: 'error',
            code: err.code || 'SITE_NOT_FETCHABLE',
            message,
        });
    }

    // Supabase unique constraint error
    if (err.code === '23505') {
        statusCode = 409;
        message = 'Resource already exists.';
    }

    if (statusCode >= 500) {
        logger.error({ err, statusCode, code: err.code }, '[Error]');
    } else {
        logger.warn({ statusCode, code: err.code, message }, '[Error]');
    }

    const response = {
        status: 'error',
        message,
    };

    // Include machine-readable error code if present (e.g. 'INVALID_API_KEY')
    if (err.code && err.code !== '23505') {
        response.code = err.code;
    }

    // Include additional details if present (e.g. Zod validation issues)
    if (err.details) {
        response.details = err.details;
    }

    // Include stack trace in development
    if (process.env.NODE_ENV === 'development') {
        response.stack = err.stack;
    }

    return res.status(statusCode).json(response);
};

module.exports = { errorHandler };