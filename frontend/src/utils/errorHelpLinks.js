export const getErrorHelpUrl = (slug = '') => (
    slug ? `/tutorials/errors/${slug}` : '/tutorials/errors'
);

export const getAiErrorHelpUrl = (codeOrStatus, fallbackMessage = '') => {
    const normalized = String(codeOrStatus || '').toLowerCase();
    if (normalized === 'invalid_api_key' || normalized === 'invalid' || normalized === 'no_api_key') {
        return getErrorHelpUrl('ai-invalid-key');
    }
    if (normalized === 'quota_exceeded' || normalized === 'quota') {
        return getErrorHelpUrl('ai-quota-limit');
    }
    if (normalized === 'rate_limited' || normalized === 'rate_limit') {
        return getErrorHelpUrl('ai-rate-limited');
    }
    if (normalized === 'service_overloaded' || normalized === 'overloaded' || normalized === 'high_demand') {
        return getErrorHelpUrl('ai-high-demand');
    }
    if (normalized === 'payload_too_large' || normalized === 'too_large') {
        return getErrorHelpUrl('ai-request-too-large');
    }
    const lowerMsg = String(fallbackMessage || '').toLowerCase();
    if (lowerMsg.includes('invalid') && lowerMsg.includes('key')) return getErrorHelpUrl('ai-invalid-key');
    if (lowerMsg.includes('quota')) return getErrorHelpUrl('ai-quota-limit');
    if (lowerMsg.includes('rate limit') || lowerMsg.includes('429')) return getErrorHelpUrl('ai-rate-limited');
    if (lowerMsg.includes('high demand') || lowerMsg.includes('overloaded')) return getErrorHelpUrl('ai-high-demand');
    if (lowerMsg.includes('too large')) return getErrorHelpUrl('ai-request-too-large');
    if (lowerMsg.includes('timed out') || lowerMsg.includes('timeout')) return getErrorHelpUrl('ai-task-timeout');
    return getErrorHelpUrl('ai-invalid-key');
};
