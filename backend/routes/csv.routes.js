const express = require('express');
const router = express.Router();
const multer = require('multer');
const csvController = require('../controllers/csv.controller');
const { authenticate } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/asyncHandler');

const ALLOWED_EXTENSIONS = ['.csv', '.xlsx', '.xls', '.vcf'];
const ALLOWED_MIME_TYPES = new Set([
    'text/csv',
    'application/csv',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/vcard',
    'text/x-vcard',
    'text/directory',
]);

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 50 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        const lowerName = (file.originalname || '').toLowerCase();
        const hasAllowedExt = ALLOWED_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
        if (hasAllowedExt || ALLOWED_MIME_TYPES.has(file.mimetype)) {
            cb(null, true);
        } else {
            cb(new Error('Only CSV, XLSX, XLS, and VCF files are allowed'), false);
        }
    }
});

router.post('/upload', authenticate, upload.single('file'), asyncHandler(csvController.uploadAndParse));

module.exports = router;
