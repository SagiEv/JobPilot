const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/searchSettings.controller');
const { authenticate } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { asyncHandler } = require('../middleware/asyncHandler');
const {
    updateSearchSettingsSchema,
    createSearchSiteSchema,
    updateSearchSiteSchema,
    updateScrapedJobSchema,
    bulkDeleteScrapedJobsSchema,
} = require('../schemas/searchSettingsSchemas');

router.get('/', authenticate, asyncHandler(ctrl.getSettings));
router.put('/', authenticate, validate(updateSearchSettingsSchema), asyncHandler(ctrl.putSettings));
router.get('/sites', authenticate, asyncHandler(ctrl.getSites));
router.post('/sites', authenticate, validate(createSearchSiteSchema), asyncHandler(ctrl.postSite));
router.put('/sites/:id', authenticate, validate(updateSearchSiteSchema), asyncHandler(ctrl.putSite));
router.delete('/sites/:id', authenticate, asyncHandler(ctrl.deleteSite));
router.post('/run-search', authenticate, asyncHandler(ctrl.runSearch));
router.get('/run-search/:id', authenticate, asyncHandler(ctrl.getRunSearchStatus));

// Scraped Jobs
router.get('/scraped-jobs', authenticate, asyncHandler(ctrl.getScrapedJobs));
router.post('/scraped-jobs/bulk-delete', authenticate, validate(bulkDeleteScrapedJobsSchema), asyncHandler(ctrl.bulkDeleteScrapedJobs));
router.patch('/scraped-jobs/:id', authenticate, validate(updateScrapedJobSchema), asyncHandler(ctrl.updateScrapedJob));
router.delete('/scraped-jobs/:id', authenticate, asyncHandler(ctrl.deleteScrapedJob));

module.exports = router;