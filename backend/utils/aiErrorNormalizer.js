const AppError = require('./AppError');

const SUPPORTED_PROVIDERS = ['groq', 'openai', 'claude', 'gemini'];

const PROVIDER_LABELS = {
    groq: 'Groq',
    openai: 'OpenAI',
    claude: 'Claude',
    gemini: 'Gemini',
};

const AI_ERROR_CODES = {
    INVALID_API_KEY: 'INVALID_API_KEY',
    DAILY_QUOTA_EXCEEDED: 'DAILY_QUOTA_EXCEEDED',
    RATE_LIMIT_RPM: 'RATE_LIMIT_RPM',
    PROVIDER_OVERLOADED: 'PROVIDER_OVERLOADED',
    CONTEXT_TOO_LARGE: 'CONTEXT_TOO_LARGE',
    SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
    AI_NOT_CONFIGURED: 'AI_NOT_CONFIGURED',
    AI_ERROR: 'AI_ERROR',
};

const prettyProvider = (provider) => {
    if (!provider || typeof provider !== 'string') return 'AI';
    return PROVIDER_LABELS[provider.toLowerCase()] || (provider.charAt(0).toUpperCase() + provider.slice(1));
};

/**
 * Resolve a configured provider for a feature:
 * prefers routedProvider if its key exists, otherwise falls back to the first configured provider.
 */
const resolveConfiguredProvider = (aiConfigs, routedProvider = 'groq') => {
    const normalized = String(routedProvider || 'groq').toLowerCase();
    if (aiConfigs && aiConfigs[`${normalized}_token`]) {
        return normalized;
    }
    for (const candidate of SUPPORTED_PROVIDERS) {
        if (aiConfigs && aiConfigs[`${candidate}_token`]) {
            return candidate;
        }
    }
    return null;
};

/**
 * Find another configured provider different from failedProvider (and any providers listed in warnings).
 */
const findSuggestedProvider = (aiConfigs, failedProvider, warnings = []) => {
    if (!aiConfigs || typeof aiConfigs !== 'object') return null;
    const excluded = new Set();
    if (failedProvider) excluded.add(String(failedProvider).toLowerCase());
    if (Array.isArray(warnings)) {
        for (const w of warnings) {
            if (w?.provider) excluded.add(String(w.provider).toLowerCase());
        }
    }
    for (const candidate of SUPPORTED_PROVIDERS) {
        if (!excluded.has(candidate) && aiConfigs[`${candidate}_token`]) {
            return candidate;
        }
    }
    return null;
};

const classifyFromRawText = (rawText = '', provider = null, status = null) => {
    const lower = String(rawText || '').toLowerCase();
    const label = prettyProvider(provider);

    if (
        lower.includes('econnrefused') ||
        lower.includes('econnreset') ||
        lower.includes('enotfound') ||
        lower.includes('connection refused')
    ) {
        return {
            status: 503,
            code: AI_ERROR_CODES.SERVICE_UNAVAILABLE,
            message: 'AI Service is starting up or temporarily unavailable. Please try again in a moment.',
            retryAfterSeconds: 30,
        };
    }

    if (
        status === 401 ||
        status === 403 ||
        lower.includes('invalid_api_key') ||
        lower.includes('invalid api key') ||
        lower.includes('api_key_invalid') ||
        lower.includes('api key not valid') ||
        lower.includes('authentication_error') ||
        lower.includes('incorrect api key') ||
        lower.includes('unauthorized') ||
        lower.includes('invalid or revoked')
    ) {
        return {
            status: 401,
            code: AI_ERROR_CODES.INVALID_API_KEY,
            message: `Your ${label} API key appears invalid or revoked. Please update it in Settings.`,
            retryAfterSeconds: null,
        };
    }

    if (
        status === 413 ||
        lower.includes('413') ||
        lower.includes('payload too large') ||
        lower.includes('context_length_exceeded') ||
        lower.includes('maximum context length') ||
        lower.includes('prompt is too long')
    ) {
        return {
            status: 413,
            code: AI_ERROR_CODES.CONTEXT_TOO_LARGE,
            message: `The request is too large for ${label}. Try shorter input or switch provider.`,
            retryAfterSeconds: null,
        };
    }

    const isQuotaOrRate =
        status === 429 ||
        lower.includes('429') ||
        lower.includes('rate limit') ||
        lower.includes('rate_limit') ||
        lower.includes('resource_exhausted') ||
        lower.includes('quota');

    if (
        isQuotaOrRate &&
        (lower.includes('per day') ||
            lower.includes('requestsperday') ||
            lower.includes('daily limit') ||
            lower.includes('insufficient_quota') ||
            lower.includes('quota exceeded') ||
            lower.includes('free_tier_requests') ||
            lower.includes('credit balance'))
    ) {
        return {
            status: 429,
            code: AI_ERROR_CODES.DAILY_QUOTA_EXCEEDED,
            message: `${label} reached its usage quota limit. Try again later or switch AI provider.`,
            retryAfterSeconds: 1800,
        };
    }

    if (isQuotaOrRate) {
        return {
            status: 429,
            code: AI_ERROR_CODES.RATE_LIMIT_RPM,
            message: `${label} rate limit reached (too many requests). Please wait a moment or switch provider.`,
            retryAfterSeconds: 60,
        };
    }

    if (
        status === 503 ||
        status === 504 ||
        status === 529 ||
        lower.includes('503') ||
        lower.includes('529') ||
        lower.includes('504') ||
        lower.includes('unavailable') ||
        lower.includes('high demand') ||
        lower.includes('overloaded') ||
        lower.includes('service busy') ||
        lower.includes('timed out') ||
        lower.includes('timeout')
    ) {
        return {
            status: 503,
            code: AI_ERROR_CODES.PROVIDER_OVERLOADED,
            message: `${label} servers are currently experiencing high demand. Please try again shortly or switch provider.`,
            retryAfterSeconds: 120,
        };
    }

    return {
        status: 502,
        code: AI_ERROR_CODES.AI_ERROR,
        message: `${label} encountered an unexpected error. Please try again.`,
        retryAfterSeconds: null,
    };
};

/**
 * Normalize an error returned from the Python AI service (Axios error or stream error detail)
 * into a structured AppError with { code, details: { provider, retryAfterSeconds, suggestedProvider, warnings } }.
 */
const normalizeAiError = (err, { provider = null, aiConfigs = null, fallbackMessage = null } = {}) => {
    const responseStatus = err?.response?.status || err?.status_code || null;
    const rawDetail = err?.response?.data?.detail ?? err?.detail ?? err?.response?.data ?? err?.message;

    // 1. Already-structured object from Python error_classifier
    if (rawDetail && typeof rawDetail === 'object' && (rawDetail.error_code || rawDetail.error || rawDetail.message)) {
        const effProvider = (rawDetail.provider || provider || null)?.toLowerCase() || null;
        const warnings = Array.isArray(rawDetail.warnings) ? rawDetail.warnings : [];
        const suggestedProvider =
            rawDetail.suggested_provider ||
            rawDetail.suggested_model ||
            findSuggestedProvider(aiConfigs, effProvider, warnings);

        const code = rawDetail.error_code || classifyFromRawText(rawDetail.message || rawDetail.error, effProvider, responseStatus).code;
        const message = rawDetail.message || rawDetail.error || fallbackMessage || 'AI service error';
        const retryAfterSeconds = rawDetail.retry_after_seconds ?? null;

        let httpStatus = responseStatus;
        if (!httpStatus || httpStatus < 400) {
            if (code === AI_ERROR_CODES.INVALID_API_KEY) httpStatus = 401;
            else if (code === AI_ERROR_CODES.DAILY_QUOTA_EXCEEDED || code === AI_ERROR_CODES.RATE_LIMIT_RPM) httpStatus = 429;
            else if (code === AI_ERROR_CODES.PROVIDER_OVERLOADED || code === AI_ERROR_CODES.SERVICE_UNAVAILABLE) httpStatus = 503;
            else if (code === AI_ERROR_CODES.CONTEXT_TOO_LARGE) httpStatus = 413;
            else httpStatus = 502;
        }

        const appErr = new AppError(message, httpStatus, code, {
            provider: effProvider,
            retryAfterSeconds,
            suggestedProvider,
            warnings,
        });
        // Preserve structured detail for async job failure persistence
        appErr.detail = {
            error: message,
            message,
            error_code: code,
            provider: effProvider,
            retry_after_seconds: retryAfterSeconds,
            suggested_provider: suggestedProvider,
            suggested_model: suggestedProvider,
            warnings,
        };
        return appErr;
    }

    // 2. Unstructured string / network error
    const rawStr = typeof rawDetail === 'string' ? rawDetail : (err?.message || '');
    const classified = classifyFromRawText(rawStr, provider, responseStatus);
    const effProvider = provider ? String(provider).toLowerCase() : null;
    const suggestedProvider = findSuggestedProvider(aiConfigs, effProvider);
    const message = classified.code === AI_ERROR_CODES.AI_ERROR && fallbackMessage
        ? fallbackMessage
        : classified.message;

    const appErr = new AppError(message, classified.status, classified.code, {
        provider: effProvider,
        retryAfterSeconds: classified.retryAfterSeconds,
        suggestedProvider,
        warnings: [],
    });
    appErr.detail = {
        error: message,
        message,
        error_code: classified.code,
        provider: effProvider,
        retry_after_seconds: classified.retryAfterSeconds,
        suggested_provider: suggestedProvider,
        suggested_model: suggestedProvider,
        warnings: [],
    };
    return appErr;
};

module.exports = {
    AI_ERROR_CODES,
    SUPPORTED_PROVIDERS,
    prettyProvider,
    resolveConfiguredProvider,
    findSuggestedProvider,
    normalizeAiError,
};
