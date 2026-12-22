const express = require('express');
const router = express.Router();
const cvController = require('../controllers/cv.controller');
const cvVersionsController = require('../controllers/cvVersions.controller');
const { authenticate } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/asyncHandler');
const { createPdfUpload, createCvFileUpload } = require('../utils/cvInputGuard.util');

const uploadPdf = createPdfUpload();
const uploadCvFile = createCvFileUpload();

router.post('/generate', authenticate, asyncHandler(cvController.generateCv));
router.post('/preview-jsonresume', authenticate, asyncHandler(cvController.previewCvJsonResume));
router.post('/generate-jsonresume', authenticate, asyncHandler(cvController.generateCvJsonResume));

// CV Versions (max 10 per user)
router.get('/versions', authenticate, asyncHandler(cvVersionsController.listVersions));
router.post('/versions', authenticate, asyncHandler(cvVersionsController.createVersion));
router.post('/versions/import-pdf', authenticate, uploadPdf.single('cv_file'), asyncHandler(cvVersionsController.importPdfVersion));
router.post('/versions/import-file', authenticate, uploadCvFile.single('cv_file'), asyncHandler(cvVersionsController.importCvFileVersion));
router.put('/versions/:id', authenticate, asyncHandler(cvVersionsController.updateVersion));
router.patch('/versions/:id/default', authenticate, asyncHandler(cvVersionsController.setDefaultVersion));
router.delete('/versions/:id', authenticate, asyncHandler(cvVersionsController.deleteVersion));

module.exports = router;
