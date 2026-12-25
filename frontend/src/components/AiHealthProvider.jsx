import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { useToast } from './ToastProvider';
import { isRawTransportErrorMessage } from '../utils/inputValidation';

const STORAGE_KEY = 'jobpilot_ai_health_v1';

export const AI_ERROR_CODES = {
    INVALID_API_KEY: 'INVALID_API_KEY',
    DAILY_QUOTA_EXCEEDED: 'DAILY_QUOTA_EXCEEDED',
    RATE_LIMIT_RPM: 'RATE_LIMIT_RPM',
    PROVIDER_OVERLOADED: 'PROVIDER_OVERLOADED',
    CONTEXT_TOO_LARGE: 'CONTEXT_TOO_LARGE',
    SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
    AI_NOT_CONFIGURED: 'AI_NOT_CONFIGURED',
    AI_ERROR: 'AI_ERROR',
};

const PROVIDER_LABELS = {
    groq: 'Groq',
    openai: 'OpenAI',
    claude: 'Claude',
    gemini: 'Gemini',
};

export const prettyProviderName = (provider) => {
    if (!provider || typeof provider !== 'string') return 'AI';
    return PROVIDER_LABELS[provider.toLowerCase()] || (provider.charAt(0).toUpperCase() + provider.slice(1));
};

export const formatRetryWindow = (seconds) => {
    if (!seconds || !Number.isFinite(Number(seconds)) || Number(seconds) <= 0) return '';
    const s = Math.round(Number(seconds));
    if (s < 90) return `~${s}s`;
    const mins = Math.round(s / 60);
    if (mins < 90) return `~${mins}m`;
    const hrs = Math.round(mins / 60);
    return `~${hrs}h`;
};

export const navigateToSettings = (settingsTab = 'ai', settingsProvider = null) => {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(
        new CustomEvent('jobpilot:navigate', {
            detail: {
                tab: 'settings',
                settingsTab,
                ...(settingsProvider ? { settingsProvider } : {}),
            },
        })
    );
};

const readStoredHealth = () => {
    try {
        if (typeof window === 'undefined' || !window.sessionStorage) return {};
        const raw = window.sessionStorage.getItem(STORAGE_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return {};
        const now = Date.now();
        const cleaned = {};
        for (const [provider, entry] of Object.entries(parsed)) {
            if (!entry || typeof entry !== 'object') continue;
            if (entry.retryUntil && now >= entry.retryUntil) continue;
            cleaned[provider] = entry;
        }
        return cleaned;
    } catch {
        return {};
    }
};

const writeStoredHealth = (map) => {
    try {
        if (typeof window === 'undefined' || !window.sessionStorage) return;
        if (!map || Object.keys(map).length === 0) {
            window.sessionStorage.removeItem(STORAGE_KEY);
        } else {
            window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(map));
        }
    } catch {
        // Ignore sessionStorage quota/access errors
    }
};

const statusFromCode = (code) => {
    switch (code) {
        case AI_ERROR_CODES.INVALID_API_KEY:
            return 'invalid';
        case AI_ERROR_CODES.DAILY_QUOTA_EXCEEDED:
            return 'quota_exceeded';
        case AI_ERROR_CODES.RATE_LIMIT_RPM:
            return 'rate_limited';
        case AI_ERROR_CODES.PROVIDER_OVERLOADED:
            return 'overloaded';
        default:
            return null;
    }
};

const defaultCooldownMs = (code, retryAfterSeconds) => {
    if (code === AI_ERROR_CODES.INVALID_API_KEY) return null; // Persists until fixed or re-tested
    if (retryAfterSeconds && Number.isFinite(Number(retryAfterSeconds)) && Number(retryAfterSeconds) > 0) {
        // Cap UI badge cooldown at 6 hours
        return Math.min(Number(retryAfterSeconds) * 1000, 6 * 60 * 60 * 1000);
    }
    if (code === AI_ERROR_CODES.DAILY_QUOTA_EXCEEDED) return 30 * 60 * 1000;
    if (code === AI_ERROR_CODES.RATE_LIMIT_RPM) return 60 * 1000;
    if (code === AI_ERROR_CODES.PROVIDER_OVERLOADED) return 3 * 60 * 1000;
    return null;
};

/**
 * Parse an Axios error, async job failure object, or structured error payload into
 * a normalized descriptor `{ code, provider, message, retryAfterSeconds, suggestedProvider, warnings }`.
 */
export const parseAiErrorPayload = (input, fallbackProvider = null) => {
    if (!input) {
        return {
            code: AI_ERROR_CODES.AI_ERROR,
            provider: fallbackProvider,
            message: 'The AI service encountered an error.',
            retryAfterSeconds: null,
            suggestedProvider: null,
            warnings: [],
        };
    }

    // Axios error shape: err.response.data = { status: 'error', message, code, details: { ... } }
    const data = input?.response?.data || (input?.result_data ? { ...input.result_data, message: input.error_message || input.message } : input);
    const details = (data?.details && !Array.isArray(data.details)) ? data.details : {};

    const rawCode = data?.code || data?.error_code || details?.error_code || null;
    const provider = (details?.provider || data?.provider || fallbackProvider || null)?.toLowerCase() || null;
    const retryAfterSeconds = details?.retryAfterSeconds ?? data?.retry_after_seconds ?? data?.retryAfterSeconds ?? null;
    const suggestedProvider = (details?.suggestedProvider || data?.suggested_provider || data?.suggested_model || null)?.toLowerCase() || null;
    const warnings = Array.isArray(details?.warnings)
        ? details.warnings
        : (Array.isArray(data?.warnings) ? data.warnings : []);
    const candidateMsg = data?.error || data?.message || input?.error_message || input?.message || '';
    const rawMsg = (candidateMsg && !isRawTransportErrorMessage(candidateMsg))
        ? candidateMsg
        : 'The AI service encountered an error. Please try again.';

    // Infer code from message if caller returned an older/plain string error
    let code = rawCode;
    if (!code) {
        const lower = String(rawMsg).toLowerCase();
        if (
            input?.response?.status === 401 ||
            lower.includes('invalid_api_key') ||
            lower.includes('invalid api key') ||
            lower.includes('invalid or revoked') ||
            lower.includes('api key not valid') ||
            lower.includes('authentication failed')
        ) {
            code = AI_ERROR_CODES.INVALID_API_KEY;
        } else if (lower.includes('daily') || lower.includes('quota') || lower.includes('credit balance')) {
            code = AI_ERROR_CODES.DAILY_QUOTA_EXCEEDED;
        } else if (input?.response?.status === 429 || lower.includes('rate limit') || lower.includes('429') || lower.includes('too many requests')) {
            code = AI_ERROR_CODES.RATE_LIMIT_RPM;
        } else if (
            input?.response?.status === 503 ||
            lower.includes('503') ||
            lower.includes('high demand') ||
            lower.includes('overloaded') ||
            lower.includes('service busy')
        ) {
            code = AI_ERROR_CODES.PROVIDER_OVERLOADED;
        } else if (input?.response?.status === 413 || lower.includes('413') || lower.includes('too large')) {
            code = AI_ERROR_CODES.CONTEXT_TOO_LARGE;
        } else if (lower.includes('not configured')) {
            code = AI_ERROR_CODES.AI_NOT_CONFIGURED;
        } else {
            code = AI_ERROR_CODES.AI_ERROR;
        }
    }

    return {
        code,
        provider,
        message: rawMsg,
        retryAfterSeconds,
        suggestedProvider,
        warnings,
    };
};

const DEFAULT_CONTEXT = {
    healthByProvider: {},
    getProviderHealth: () => null,
    markProviderHealthy: () => {},
    clearProviderHealth: () => {},
    clearAllHealth: () => {},
    reportAiError: (err, opts) => parseAiErrorPayload(err, opts?.fallbackProvider),
    reportAiSuccessMeta: () => {},
    reportTokenTestResult: () => {},
};

const AiHealthContext = createContext(DEFAULT_CONTEXT);

export const useAiHealth = () => useContext(AiHealthContext) || DEFAULT_CONTEXT;

export const AiHealthProvider = ({ children }) => {
    const toastCtx = useToast();
    const addToast = toastCtx?.addToast;
    const [healthByProvider, setHealthByProvider] = useState(() => readStoredHealth());

    useEffect(() => {
        writeStoredHealth(healthByProvider);
    }, [healthByProvider]);

    const updateProviderEntry = useCallback((provider, entry) => {
        if (!provider) return;
        const key = String(provider).toLowerCase();
        setHealthByProvider((prev) => {
            if (!entry) {
                if (!(key in prev)) return prev;
                const next = { ...prev };
                delete next[key];
                return next;
            }
            return { ...prev, [key]: entry };
        });
    }, []);

    const getProviderHealth = useCallback((provider) => {
        if (!provider) return null;
        const entry = healthByProvider[String(provider).toLowerCase()];
        if (!entry) return null;
        if (entry.retryUntil && Date.now() >= entry.retryUntil) {
            return null;
        }
        return entry;
    }, [healthByProvider]);

    const markProviderHealthy = useCallback((provider) => {
        if (!provider) return;
        updateProviderEntry(provider, null);
    }, [updateProviderEntry]);

    const clearProviderHealth = useCallback((provider) => {
        if (!provider) return;
        updateProviderEntry(provider, null);
    }, [updateProviderEntry]);

    const clearAllHealth = useCallback(() => {
        setHealthByProvider({});
        writeStoredHealth({});
    }, []);

    const recordIssue = useCallback((provider, code, message, retryAfterSeconds = null) => {
        const status = statusFromCode(code);
        if (!provider || !status) return;
        const cooldownMs = defaultCooldownMs(code, retryAfterSeconds);
        updateProviderEntry(provider, {
            status,
            code,
            message,
            updatedAt: Date.now(),
            retryUntil: cooldownMs ? Date.now() + cooldownMs : null,
        });
    }, [updateProviderEntry]);

    const reportAiError = useCallback((errorOrPayload, { fallbackProvider = null, silent = false } = {}) => {
        const parsed = parseAiErrorPayload(errorOrPayload, fallbackProvider);
        const { code, provider, message, retryAfterSeconds, suggestedProvider, warnings } = parsed;
        const provLabel = prettyProviderName(provider);
        const suggestedLabel = suggestedProvider ? prettyProviderName(suggestedProvider) : null;

        // Record health for any warned providers plus the primary failing provider
        for (const w of warnings || []) {
            if (w?.provider && w?.error_code) {
                recordIssue(w.provider, w.error_code, w.message, w.retry_after_seconds);
            }
        }
        if (provider) {
            recordIssue(provider, code, message, retryAfterSeconds);
        }

        if (silent || !addToast) return parsed;

        const toastId = `ai-health-${provider || 'any'}-${code}`;
        const retryHint = formatRetryWindow(retryAfterSeconds);

        if (code === AI_ERROR_CODES.INVALID_API_KEY) {
            addToast(
                `Your ${provLabel} API key is invalid or revoked. Please update it in Settings.`,
                'error',
                null,
                toastId,
                {
                    duration: 9000,
                    actionLabel: 'Update Key',
                    onAction: () => navigateToSettings('ai', provider),
                }
            );
        } else if (code === AI_ERROR_CODES.AI_NOT_CONFIGURED) {
            addToast(
                'No AI API key configured. Add a provider key in Settings to use AI features.',
                'warn',
                null,
                toastId,
                {
                    duration: 8500,
                    actionLabel: 'Open Settings',
                    onAction: () => navigateToSettings('ai'),
                }
            );
        } else if (code === AI_ERROR_CODES.DAILY_QUOTA_EXCEEDED) {
            const waitPart = retryHint ? ` (resets in ${retryHint})` : '';
            const switchPart = suggestedLabel ? ` Try switching to ${suggestedLabel}.` : ' Try another provider or check your quota.';
            addToast(
                `${provLabel} reached its usage quota limit${waitPart}.${switchPart}`,
                'warn',
                null,
                toastId,
                {
                    duration: 9000,
                    actionLabel: 'Open Settings',
                    onAction: () => navigateToSettings('ai', provider),
                }
            );
        } else if (code === AI_ERROR_CODES.RATE_LIMIT_RPM) {
            const waitPart = retryHint ? ` Wait ${retryHint}` : ' Wait a moment';
            const switchPart = suggestedLabel ? ` or switch to ${suggestedLabel}.` : ' or switch provider.';
            addToast(
                `${provLabel} rate limit reached.${waitPart}${switchPart}`,
                'warn',
                null,
                toastId,
                {
                    duration: 8500,
                    actionLabel: 'Open Settings',
                    onAction: () => navigateToSettings('ai', provider),
                }
            );
        } else if (code === AI_ERROR_CODES.PROVIDER_OVERLOADED) {
            const switchPart = suggestedLabel ? ` You can switch to ${suggestedLabel} in Settings.` : ' Please try again shortly.';
            addToast(
                `${provLabel} servers are experiencing high demand right now.${switchPart}`,
                'warn',
                null,
                toastId,
                {
                    duration: 8500,
                    actionLabel: suggestedLabel ? 'Switch Provider' : 'Open Settings',
                    onAction: () => navigateToSettings('ai', provider),
                }
            );
        } else if (code === AI_ERROR_CODES.CONTEXT_TOO_LARGE) {
            addToast(
                `Request is too large for ${provLabel}. Try shorter input or Fast mode.`,
                'warn',
                null,
                toastId,
                { duration: 7500 }
            );
        } else {
            addToast(message || `Error communicating with ${provLabel}.`, 'error', null, toastId);
        }

        return parsed;
    }, [addToast, recordIssue]);

    const reportAiSuccessMeta = useCallback((aiMeta) => {
        if (!aiMeta || typeof aiMeta !== 'object') return;
        const usedProvider = aiMeta.provider_used || aiMeta.provider;
        const requestedProvider = aiMeta.requested_provider;
        const warnings = Array.isArray(aiMeta.warnings)
            ? aiMeta.warnings
            : (Array.isArray(aiMeta.provider_warnings) ? aiMeta.provider_warnings : []);

        const usedLower = usedProvider ? usedProvider.toLowerCase() : null;
        if (usedLower) {
            markProviderHealthy(usedLower);
        }

        let notifiedInvalidPrimary = false;
        for (const w of warnings) {
            if (!w?.provider || !w?.error_code) continue;
            const warnProv = w.provider.toLowerCase();
            // If the same provider succeeded via an internal fallback model (e.g. gemini-3.8-flash 503
            // -> gemini-3.5-flash-lite 200), don't flag the entire provider as degraded for 3 minutes.
            if (usedLower && warnProv === usedLower && w.error_code !== AI_ERROR_CODES.INVALID_API_KEY) {
                continue;
            }
            recordIssue(w.provider, w.error_code, w.message, w.retry_after_seconds);

            if (w.error_code === AI_ERROR_CODES.INVALID_API_KEY && addToast) {
                notifiedInvalidPrimary = true;
                const badLabel = prettyProviderName(w.provider);
                const usedLabel = prettyProviderName(usedProvider);
                addToast(
                    `Your ${badLabel} API key failed authentication — completed using ${usedLabel} instead.`,
                    'warn',
                    null,
                    `ai-fallback-invalid-${w.provider}`,
                    {
                        duration: 9000,
                        actionLabel: 'Update Key',
                        onAction: () => navigateToSettings('ai', w.provider),
                    }
                );
            }
        }

        if (
            !notifiedInvalidPrimary &&
            aiMeta.fallback_used &&
            requestedProvider &&
            usedProvider &&
            requestedProvider.toLowerCase() !== usedProvider.toLowerCase() &&
            addToast
        ) {
            const reqLabel = prettyProviderName(requestedProvider);
            const usedLabel = prettyProviderName(usedProvider);
            const reason = aiMeta.fallback_reason;
            const reasonText =
                reason === AI_ERROR_CODES.DAILY_QUOTA_EXCEEDED
                    ? 'reached its daily quota'
                    : reason === AI_ERROR_CODES.RATE_LIMIT_RPM
                        ? 'hit its rate limit'
                        : 'was experiencing high demand';
            addToast(
                `${reqLabel} ${reasonText} — completed using ${usedLabel} instead.`,
                'info',
                null,
                `ai-fallback-${requestedProvider}-${usedProvider}`,
                { duration: 7500 }
            );
        }
    }, [addToast, markProviderHealthy, recordIssue]);

    const reportTokenTestResult = useCallback((provider, result) => {
        if (!provider || !result) return;
        const provLabel = prettyProviderName(provider);
        if (result.success) {
            markProviderHealthy(provider);
            addToast?.(`${provLabel} API key is valid and ready to use.`, 'success', null, `ai-test-ok-${provider}`);
        } else {
            reportAiError(
                {
                    code: result.error_code || AI_ERROR_CODES.INVALID_API_KEY,
                    provider,
                    message: result.error || `Your ${provLabel} API key appears invalid.`,
                },
                { fallbackProvider: provider }
            );
        }
    }, [addToast, markProviderHealthy, reportAiError]);

    return (
        <AiHealthContext.Provider
            value={{
                healthByProvider,
                getProviderHealth,
                markProviderHealthy,
                clearProviderHealth,
                clearAllHealth,
                reportAiError,
                reportAiSuccessMeta,
                reportTokenTestResult,
            }}
        >
            {children}
        </AiHealthContext.Provider>
    );
};
