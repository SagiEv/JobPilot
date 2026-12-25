const express = require('express');
const router = express.Router();
const eventsController = require('../controllers/events.controller');
const { authenticate } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { asyncHandler } = require('../middleware/asyncHandler');
const { createEventSchema, updateEventSchema } = require('../schemas/eventSchemas');

router.get('/', authenticate, asyncHandler(eventsController.getAll));
router.post('/', authenticate, validate(createEventSchema), asyncHandler(eventsController.create));
router.put('/:id', authenticate, validate(updateEventSchema), asyncHandler(eventsController.update));
router.delete('/:id', authenticate, asyncHandler(eventsController.remove));

module.exports = router;
