'use strict';

const express = require('express');
const router = express.Router();
const reconController = require('../controllers/recon.controller');
const { authenticate } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/asyncHandler');
const { validate } = require('../middleware/validate');
const { createRateLimiter, getClientIp } = require('../middleware/rateLimit');
const {
    gatherReconSchema,
    suggestReconQuerySchema,
    curationQuerySchema,
    updateCurationSchema,
} = require('../schemas/reconSchemas');

const userOrIpKey = (req) => `${req.user?.id || 'anon'}:${getClientIp(req)}`;

const reconSourcesLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 60,
    message: 'Too many recon source checks. Please wait a moment and try again.',
    keyGenerator: userOrIpKey,
});

const reconSuggestLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 60,
    message: 'Too many company search requests. Please slow down briefly.',
    keyGenerator: userOrIpKey,
});

const reconGatherLimiter = createRateLimiter({
    windowMs: 10 * 60 * 1000,
    max: 15,
    message: 'Too many recon runs in a short period. Please wait a few minutes and try again.',
    keyGenerator: userOrIpKey,
});

const reconForceRefreshLimiter = createRateLimiter({
    windowMs: 10 * 60 * 1000,
    max: 5,
    message: 'Too many live refresh requests. Please wait a few minutes before forcing another refresh.',
    keyGenerator: userOrIpKey,
});

const reconCurationLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 60,
    message: 'Too many curation updates. Please slow down briefly.',
    keyGenerator: userOrIpKey,
});

const conditionalForceRefreshLimiter = (req, res, next) => {
    if (req.body?.forceRefresh === true) {
        return reconForceRefreshLimiter(req, res, next);
    }
    return next();
};

const validateQuery = (schema) => (req, res, next) => {
    try {
        req.validatedQuery = schema.parse(req.query || {});
        return next();
    } catch (error) {
        const issues = error?.issues || error?.errors || [];
        const formatted = Array.isArray(issues)
            ? issues.map((err) => ({
                field: err?.path ? err.path.join('.') : 'unknown',
                issue: err?.message || 'Invalid query parameter',
            }))
            : [];
        return res.status(400).json({
            status: 'error',
            message: 'Invalid query parameters',
            details: formatted,
        });
    }
};

router.get('/sources', authenticate, reconSourcesLimiter, asyncHandler(reconController.getSources));
router.get(
    '/suggest',
    authenticate,
    reconSuggestLimiter,
    validateQuery(suggestReconQuerySchema),
    asyncHandler(reconController.suggest)
);
router.post(
    '/gather',
    authenticate,
    validate(gatherReconSchema),
    reconGatherLimiter,
    conditionalForceRefreshLimiter,
    asyncHandler(reconController.gather)
);
router.get(
    '/curation',
    authenticate,
    reconCurationLimiter,
    validateQuery(curationQuerySchema),
    asyncHandler(reconController.getCuration)
);
router.put(
    '/curation',
    authenticate,
    reconCurationLimiter,
    validate(updateCurationSchema),
    asyncHandler(reconController.updateCuration)
);

router._limiters = {
    reconSourcesLimiter,
    reconSuggestLimiter,
    reconGatherLimiter,
    reconForceRefreshLimiter,
    reconCurationLimiter,
};

module.exports = router;
