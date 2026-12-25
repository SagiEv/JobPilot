const express = require('express');
const router = express.Router({ mergeParams: true });
const applicationHistoryController = require('../controllers/applicationHistory.controller');
const { authenticate } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { asyncHandler } = require('../middleware/asyncHandler');
const { addHistoryNoteSchema } = require('../schemas/applicationHistorySchemas');

router.get('/', authenticate, asyncHandler(applicationHistoryController.getHistory));
router.post('/note', authenticate, validate(addHistoryNoteSchema), asyncHandler(applicationHistoryController.addNote));

module.exports = router;
