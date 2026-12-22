const {
    AI_ERROR_CODES,
    resolveConfiguredProvider,
    findSuggestedProvider,
    normalizeAiError,
} = require('../../utils/aiErrorNormalizer');

describe('aiErrorNormalizer', () => {
    test('resolveConfiguredProvider prefers routed provider when configured, otherwise falls back', () => {
        const configs = { groq_token: null, gemini_token: 'AIza123', openai_token: null, claude_token: null };
        expect(resolveConfiguredProvider(configs, 'groq')).toBe('gemini');
        expect(resolveConfiguredProvider(configs, 'gemini')).toBe('gemini');
        expect(resolveConfiguredProvider({}, 'groq')).toBeNull();
    });

    test('findSuggestedProvider excludes failed provider and warned providers', () => {
        const configs = { groq_token: 'gsk_1', gemini_token: 'AIza_1', openai_token: 'sk_1' };
        expect(findSuggestedProvider(configs, 'gemini')).toBe('groq');
        expect(findSuggestedProvider(configs, 'gemini', [{ provider: 'groq' }])).toBe('openai');
    });

    test('normalizeAiError preserves structured Python error_code and computes suggestedProvider', () => {
        const axiosErr = {
            response: {
                status: 401,
                data: {
                    detail: {
                        error_code: 'INVALID_API_KEY',
                        provider: 'gemini',
                        message: 'Your Gemini API key appears invalid or revoked.',
                    },
                },
            },
        };
        const appErr = normalizeAiError(axiosErr, {
            provider: 'gemini',
            aiConfigs: { gemini_token: 'bad', groq_token: 'gsk_ok' },
        });
        expect(appErr.status).toBe(401);
        expect(appErr.code).toBe(AI_ERROR_CODES.INVALID_API_KEY);
        expect(appErr.details.provider).toBe('gemini');
        expect(appErr.details.suggestedProvider).toBe('groq');
        expect(appErr.detail.error_code).toBe(AI_ERROR_CODES.INVALID_API_KEY);
    });

    test('normalizeAiError classifies raw 429 daily quota strings', () => {
        const err = { message: '429 RESOURCE_EXHAUSTED: GenerateRequestsPerDayPerProjectPerModel-FreeTier' };
        const appErr = normalizeAiError(err, { provider: 'gemini', aiConfigs: { gemini_token: 'g' } });
        expect(appErr.status).toBe(429);
        expect(appErr.code).toBe(AI_ERROR_CODES.DAILY_QUOTA_EXCEEDED);
    });

    test('normalizeAiError classifies raw 503 overload strings', () => {
        const err = { response: { status: 503, data: { detail: '503 UNAVAILABLE high demand' } } };
        const appErr = normalizeAiError(err, { provider: 'claude' });
        expect(appErr.status).toBe(503);
        expect(appErr.code).toBe(AI_ERROR_CODES.PROVIDER_OVERLOADED);
    });
});
