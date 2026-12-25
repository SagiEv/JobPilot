const express = require('express');
const router = express.Router();
const rssController = require('../controllers/rss.controller');
const { authenticate } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { asyncHandler } = require('../middleware/asyncHandler');
const {
    createRssFeedSchema,
    updateRssFeedSchema,
    patchRssJobSchema,
} = require('../schemas/rssSchemas');

// Apply auth middleware to protect these routes
router.use(authenticate);

router.get('/feeds', asyncHandler(rssController.getFeeds));
router.post('/feeds', validate(createRssFeedSchema), asyncHandler(rssController.postFeed));
router.put('/feeds/:id', validate(updateRssFeedSchema), asyncHandler(rssController.putFeed));
router.delete('/feeds/:id', asyncHandler(rssController.deleteFeed));
router.post('/poll', asyncHandler(rssController.pollFeeds));

router.get('/jobs', asyncHandler(rssController.getJobs));
router.patch('/jobs/:id', validate(patchRssJobSchema), asyncHandler(rssController.patchJob));
router.delete('/jobs/:id', asyncHandler(rssController.deleteJob));

module.exports = router;
