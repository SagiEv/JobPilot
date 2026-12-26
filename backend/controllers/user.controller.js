const userService = require('../services/user.service.js');
const { parseAllowedOrigins } = require('../middleware/cors');

const resolveAllowedOrigin = (req) => {
    const allowedOrigins = parseAllowedOrigins();
    const requestOrigin = (req.headers?.origin || '').trim().replace(/\/+$/, '');

    let baseOrigin = 'http://localhost:3000';
    if (allowedOrigins.length > 0) {
        baseOrigin = allowedOrigins.includes(requestOrigin) ? requestOrigin : allowedOrigins[0];
    } else if (/^https?:\/\/[^/\s]+$/i.test(requestOrigin)) {
        baseOrigin = requestOrigin;
    }

    return baseOrigin;
};

const resolveSignupRedirectUrl = (req) => `${resolveAllowedOrigin(req)}/`;
const resolveRecoveryRedirectUrl = (req) => `${resolveAllowedOrigin(req)}/?recovery=1`;

exports.signup = async (req, res) => {
    const { email, password, captchaToken } = req.body;
    const emailRedirectTo = resolveSignupRedirectUrl(req);
    const result = await userService.registerUser(email, password, {
        emailRedirectTo,
        ...(captchaToken ? { captchaToken } : {}),
    });
    res.status(201).json(result);
};

exports.login = async (req, res) => {
    const { email, password, captchaToken } = req.body;
    const result = captchaToken
        ? await userService.loginUser(email, password, { captchaToken })
        : await userService.loginUser(email, password);
    res.status(200).json(result);
};

exports.refreshToken = async (req, res) => {
    const { refresh_token } = req.body;
    const session = await userService.refreshUserSession(refresh_token);
    res.status(200).json(session);
};

exports.forgotPassword = async (req, res) => {
    const { email, captchaToken } = req.body;
    const redirectTo = resolveRecoveryRedirectUrl(req);
    const result = captchaToken
        ? await userService.requestPasswordReset(email, redirectTo, { captchaToken })
        : await userService.requestPasswordReset(email, redirectTo);
    res.status(200).json(result);
};

exports.deleteAccount = async (req, res) => {
    // Strictly derives target user from the authenticated JWT — never from body/params/query
    const result = await userService.deleteUserAccount(req.user.id, req.token);
    res.status(200).json(result);
};