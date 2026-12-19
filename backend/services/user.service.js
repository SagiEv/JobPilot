const userRepository = require('../repositories/user.repository.js');
const AppError = require('../utils/AppError');
const logger = require('../utils/logger');

const PASSWORD_RESET_RESPONSE_MESSAGE =
    'If a password-based account exists for this email, a password reset link has been sent. If you sign in with Google, use Google Sign-In instead — no password is needed.';

const registerUser = async (email, password) => {
    const { data, error } = await userRepository.signUp(email, password);
    if (error) throw new AppError(error.message, error.status || 400, error.code);
    return data;
};

const loginUser = async (email, password) => {
    const { data, error } = await userRepository.signIn(email, password);
    if (error) throw new AppError(error.message, error.status || 401, error.code);
    return {
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
        user: data.user,
    };
};

const refreshUserSession = async (refresh_token) => {
    const { data, error } = await userRepository.refresh(refresh_token);
    if (error) throw new AppError(error.message, error.status || 401, error.code);
    return data.session;
};

const requestPasswordReset = async (email, redirectTo) => {
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const neutralResponse = { ok: true, message: PASSWORD_RESET_RESPONSE_MESSAGE };

    let accountInfo;
    try {
        accountInfo = await userRepository.getAuthProvidersByEmail(normalizedEmail);
    } catch (err) {
        logger.warn({ error: err.message }, '[AUTH] Failed to lookup providers before password reset');
        return neutralResponse;
    }

    if (!accountInfo) {
        return neutralResponse;
    }

    const providers = Array.isArray(accountInfo.providers) ? accountInfo.providers : [];
    const hasEmailProvider = providers.includes('email');
    const hasGoogleProvider = providers.includes('google');

    // Only send password reset emails for confirmed non-Google email/password accounts
    if (!accountInfo.emailConfirmed || !hasEmailProvider || hasGoogleProvider) {
        return neutralResponse;
    }

    const { error } = await userRepository.resetPasswordForEmail(normalizedEmail, redirectTo);
    if (error) {
        if (error.status === 429 || error.code === 'over_email_send_rate_limit') {
            throw new AppError('Too many password reset requests. Please wait a few minutes and try again.', 429, error.code);
        }
        logger.error({ error: error.message, code: error.code }, '[AUTH] resetPasswordForEmail failed');
    }

    return neutralResponse;
};

module.exports = {
    registerUser,
    loginUser,
    refreshUserSession,
    requestPasswordReset,
    PASSWORD_RESET_RESPONSE_MESSAGE
};
