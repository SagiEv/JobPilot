const express = require('express');
const router = express.Router();
const tailorController = require('../controllers/tailor.controller');
const { authenticate } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/asyncHandler');
const { createPdfUpload } = require('../utils/cvInputGuard.util');

const upload = createPdfUpload();

router.post('/', authenticate, upload.single('cv_file'), asyncHandler(tailorController.tailorCv));
router.post('/fetch-job', authenticate, asyncHandler(tailorController.fetchJobFromUrl));
router.get('/jobs/:id', authenticate, asyncHandler(tailorController.getJobStatus));

module.exports = router;
