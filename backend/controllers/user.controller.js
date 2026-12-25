const userService = require('../services/user.service.js');
const { parseAllowedOrigins } = require('../middleware/cors');

const resolveRecoveryRedirectUrl = (req) => {
    const allowedOrigins = parseAllowedOrigins();
    const requestOrigin = (req.headers.origin || '').trim().replace(/\/+$/, '');

    let baseOrigin = 'http://localhost:3000';
    if (allowedOrigins.length > 0) {
        baseOrigin = allowedOrigins.includes(requestOrigin) ? requestOrigin : allowedOrigins[0];
    } else if (/^https?:\/\/[^/\s]+$/i.test(requestOrigin)) {
        baseOrigin = requestOrigin;
    }

    return `${baseOrigin}/?recovery=1`;
};

exports.signup = async (req, res) => {
    const { email, password } = req.body;
    const result = await userService.registerUser(email, password);
    res.status(201).json(result);
};

exports.login = async (req, res) => {
    const { email, password } = req.body;
    const result = await userService.loginUser(email, password);
    res.status(200).json(result);
};

exports.refreshToken = async (req, res) => {
    const { refresh_token } = req.body;
    const session = await userService.refreshUserSession(refresh_token);
    res.status(200).json(session);
};

exports.forgotPassword = async (req, res) => {
    const { email } = req.body;
    const redirectTo = resolveRecoveryRedirectUrl(req);
    const result = await userService.requestPasswordReset(email, redirectTo);
    res.status(200).json(result);
};

exports.getCurrentUser = (req, res) => {
    res.json({ user: req.user });
};

exports.deleteAccount = async (req, res) => {
    // Strictly derives target user from the authenticated JWT — never from body/params/query
    const result = await userService.deleteUserAccount(req.user.id, req.token);
    res.status(200).json(result);
};