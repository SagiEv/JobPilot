const express = require('express');
const router = express.Router();
const multer = require('multer');
const csvController = require('../controllers/csv.controller');
const { authenticate } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/asyncHandler');
const AppError = require('../utils/AppError');

const ALLOWED_EXTENSIONS = ['.csv', '.xlsx', '.xls'];
const ALLOWED_MIME_TYPES = new Set([
    'text/csv',
    'application/csv',
    'text/plain',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/octet-stream',
]);

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 50 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        const lowerName = (file.originalname || '').toLowerCase();
        const hasAllowedExt = ALLOWED_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
        if (hasAllowedExt || ALLOWED_MIME_TYPES.has(file.mimetype)) {
            if (!hasAllowedExt && file.mimetype === 'application/octet-stream') {
                return cb(new AppError('Only CSV, XLSX, and XLS files are allowed', 400), false);
            }
            cb(null, true);
        } else {
            cb(new AppError('Only CSV, XLSX, and XLS files are allowed', 400), false);
        }
    }
});

router.post('/upload', authenticate, upload.single('file'), asyncHandler(csvController.uploadAndParse));

module.exports = router;
