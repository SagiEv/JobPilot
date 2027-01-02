const express = require('express');
const router = express.Router();
const notificationsController = require('../controllers/notifications.controller');
const { authenticate } = require('../middleware/auth');
const { asyncHandler } = require('../middleware/asyncHandler');
const { validate } = require('../middleware/validate');
const { revertNotificationSchema, acceptSuggestionSchema } = require('../schemas/notificationSchemas');

router.get('/', authenticate, asyncHandler(notificationsController.getAll));
router.get('/unread-count', authenticate, asyncHandler(notificationsController.getUnreadCount));
router.put('/:id/read', authenticate, asyncHandler(notificationsController.markRead));
router.put('/read-all', authenticate, asyncHandler(notificationsController.markAllRead));
router.post('/:id/revert', authenticate, validate(revertNotificationSchema), asyncHandler(notificationsController.revertNotification));
router.post('/:id/unrevert', authenticate, asyncHandler(notificationsController.unrevertNotification));
router.post('/:id/dismiss', authenticate, asyncHandler(notificationsController.dismissSuggestion));
router.post('/:id/accept', authenticate, validate(acceptSuggestionSchema), asyncHandler(notificationsController.acceptSuggestion));

module.exports = router;
