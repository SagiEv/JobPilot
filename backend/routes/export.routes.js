'use strict';

const express = require('express');
const router = express.Router();
const exportController = require('../controllers/export.controller');
const { authenticate } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/asyncHandler');
const { createRateLimiter } = require('../middleware/rateLimit');

const exportRateLimit = createRateLimiter({
    windowMs: 60 * 1000,
    max: 15,
    message: 'Too many export requests. Please wait a moment and try again.',
    keyGenerator: (req) => req.user?.id || req.ip,
});

router.use(authenticate, exportRateLimit);

router.get('/applications', asyncHandler(exportController.exportApplications));
router.get('/interviews', asyncHandler(exportController.exportInterviews));
router.get('/contacts', asyncHandler(exportController.exportContacts));
router.get('/all', asyncHandler(exportController.exportAll));

module.exports = router;
