const userRepository = require('../repositories/user.repository.js');
const { verifyLiveSession, evictTokenFromAuthCache } = require('../utils/authSession.util');
const { assertDeliverableEmailDomain } = require('../utils/emailDomainGuard.util');
const AppError = require('../utils/AppError');
const logger = require('../utils/logger');

const PASSWORD_RESET_RESPONSE_MESSAGE =
    'If a password-based account exists for this email, a reset link has been sent. Please check your inbox and spam folder.';

const SAFE_USER_ID_RE = /^[a-zA-Z0-9_-]{4,128}$/;
const deletingUsers = new Set();

const registerUser = async (email, password, options = {}) => {
    const normalizedEmail = String(email || '').trim().toLowerCase();
    await assertDeliverableEmailDomain(normalizedEmail);

    const signUpOptions = {};
    if (options.emailRedirectTo) signUpOptions.emailRedirectTo = options.emailRedirectTo;
    if (options.captchaToken) signUpOptions.captchaToken = options.captchaToken;

    const { data, error } = Object.keys(signUpOptions).length > 0
        ? await userRepository.signUp(normalizedEmail, password, signUpOptions)
        : await userRepository.signUp(normalizedEmail, password);
    if (error) throw new AppError(error.message, error.status || 400, error.code);
    return data;
};

const loginUser = async (email, password, options = {}) => {
    const { data, error } = options.captchaToken
        ? await userRepository.signIn(email, password, { captchaToken: options.captchaToken })
        : await userRepository.signIn(email, password);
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

const requestPasswordReset = async (email, redirectTo, options = {}) => {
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

    const { error } = options.captchaToken
        ? await userRepository.resetPasswordForEmail(normalizedEmail, redirectTo, options.captchaToken)
        : await userRepository.resetPasswordForEmail(normalizedEmail, redirectTo);
    if (error) {
        if (error.status === 429 || error.code === 'over_email_send_rate_limit') {
            logger.warn({ error: error.message, code: error.code }, '[AUTH] Supabase password reset rate limit hit');
        } else {
            logger.error({ error: error.message, code: error.code }, '[AUTH] resetPasswordForEmail failed');
        }
    }

    return neutralResponse;
};

const deleteUserAccount = async (userId, token) => {
    if (!userId || !SAFE_USER_ID_RE.test(String(userId))) {
        throw new AppError('Invalid authenticated user', 401, 'INVALID_USER');
    }

    if (deletingUsers.has(userId)) {
        throw new AppError('Account deletion is already in progress', 409, 'ACCOUNT_DELETION_IN_PROGRESS');
    }

    deletingUsers.add(userId);
    try {
        // 1. Live session verification (bypasses 60s auth cache & local JWT fast-path)
        let liveUser;
        try {
            liveUser = await verifyLiveSession(token);
        } catch {
            throw new AppError('Your session has expired or been revoked. Please sign in again.', 401, 'SESSION_REVOKED');
        }

        // Strict identity match prevents any token/ID mismatch
        if (!liveUser?.id || liveUser.id !== userId) {
            throw new AppError('Authenticated user mismatch', 401, 'USER_MISMATCH');
        }

        // 2. Atomic deletion of auth.users (+ ON DELETE CASCADE across all 22 user-owned tables)
        const { error: deleteErr } = await userRepository.deleteAuthUser(liveUser.id);
        if (deleteErr) {
            logger.error(
                {
                    userId: liveUser.id,
                    error: deleteErr.message,
                    status: deleteErr.status,
                    code: deleteErr.code,
                },
                '[AUTH] Failed to delete auth user'
            );
            throw new AppError('Failed to delete account. No data was permanently removed — please try again.', 500, 'ACCOUNT_DELETE_FAILED');
        }

        // 3. Idempotent safety sweep (handles environments where FK migration has not run yet)
        try {
            const { error: sweepErr } = await userRepository.purgeUserDataSweep(liveUser.id);
            if (sweepErr) {
                logger.warn({ userId: liveUser.id, error: sweepErr.message }, '[AUTH] Post-delete safety sweep warning');
            }
        } catch (sweepException) {
            logger.warn({ userId: liveUser.id, error: sweepException.message }, '[AUTH] Post-delete safety sweep threw');
        }

        // 4. Immediately evict deleted user's token from the 60s auth cache
        evictTokenFromAuthCache(token);

        logger.info({ userId: liveUser.id }, '[AUTH] Account permanently deleted');
        return {
            ok: true,
            message: 'Your account and all associated data have been permanently deleted.',
        };
    } finally {
        deletingUsers.delete(userId);
    }
};

module.exports = {
    registerUser,
    loginUser,
    refreshUserSession,
    requestPasswordReset,
    deleteUserAccount,
    PASSWORD_RESET_RESPONSE_MESSAGE,
};
