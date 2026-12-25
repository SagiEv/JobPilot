const express = require('express');
const router = express.Router();

const userController = require('../controllers/user.controller');
const { authenticate } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { createRateLimiter, getClientIp } = require('../middleware/rateLimit');
const { asyncHandler } = require('../middleware/asyncHandler');
const {
    signupSchema,
    loginSchema,
    refreshTokenSchema,
    forgotPasswordSchema,
    deleteAccountSchema,
} = require('../schemas/userSchemas');

const FORGOT_PASSWORD_LIMIT_MESSAGE = 'Too many password reset requests. Please wait a few minutes and try again.';
const DELETE_ACCOUNT_LIMIT_MESSAGE = 'Too many account deletion attempts. Please wait a few minutes and try again.';

const forgotPasswordEmailLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 5,
    message: FORGOT_PASSWORD_LIMIT_MESSAGE,
    keyGenerator: (req) => `${getClientIp(req)}:${String(req.body?.email || '').trim().toLowerCase()}`,
});

const forgotPasswordIpLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 20,
    message: FORGOT_PASSWORD_LIMIT_MESSAGE,
});

// Public Routes
router.post('/signup', validate(signupSchema), asyncHandler(userController.signup));
router.post('/login', validate(loginSchema), asyncHandler(userController.login));
router.post('/refresh', validate(refreshTokenSchema), asyncHandler(userController.refreshToken));
router.post(
    '/forgot-password',
    validate(forgotPasswordSchema),
    forgotPasswordIpLimiter,
    forgotPasswordEmailLimiter,
    asyncHandler(userController.forgotPassword)
);

const deleteAccountLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 5,
    message: DELETE_ACCOUNT_LIMIT_MESSAGE,
    keyGenerator: (req) => `${req.user?.id || 'anon'}:${getClientIp(req)}`,
});

// Protected Routes
router.get('/profile', authenticate, asyncHandler(userController.getCurrentUser));

router.delete(
    '/account',
    authenticate,
    deleteAccountLimiter,
    validate(deleteAccountSchema),
    asyncHandler(userController.deleteAccount)
);

module.exports = router;