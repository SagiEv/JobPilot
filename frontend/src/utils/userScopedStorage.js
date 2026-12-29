import { getAccessToken } from '../services/apiClient';

/**
 * Decodes the JWT `sub` (Supabase user UUID) synchronously from the in-memory access token.
 * Returns null when unauthenticated or when the token is not a valid 3-part JWT.
 */
export const getCurrentUserId = () => {
    const token = getAccessToken?.();
    if (!token || typeof token !== 'string') return null;

    const parts = token.split('.');
    if (parts.length !== 3) return null;

    try {
        const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
        const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
        const json =
            typeof globalThis.atob === 'function'
                ? globalThis.atob(padded)
                : globalThis.Buffer?.from(padded, 'base64').toString('utf8');
        if (!json) return null;
        const payload = JSON.parse(json);
        return typeof payload?.sub === 'string' && payload.sub.trim() ? payload.sub.trim() : null;
    } catch {
        return null;
    }
};

export const USER_SCOPED_STORAGE_BASE_KEYS = [
    'jobpilot_message_history_v1',
    'jobpilot_tailor_history_v1',
    'jobpilot_recon_curation_v1',
    'jobpilot_recon_history_v1',
    'dismissedGhostings',
    'dismissedRejectionReasonPrompts',
    'jobpilot_onboarding_state_v1',
];

/**
 * Returns a localStorage key isolated to the currently authenticated user (`<baseKey>:<userId>`).
 * Falls back to `<baseKey>` when no JWT user is present (e.g., isolated unit tests).
 */
export const getUserScopedKey = (baseKey) => {
    const userId = getCurrentUserId();
    return userId ? `${baseKey}:${userId}` : baseKey;
};

/**
 * Permanently removes localStorage caches belonging ONLY to the currently authenticated user
 * (used after permanent account deletion; never touches another user's keys on the same browser).
 */
export const clearCurrentUserScopedStorage = () => {
    try {
        USER_SCOPED_STORAGE_BASE_KEYS.forEach((baseKey) => {
            window.localStorage.removeItem(getUserScopedKey(baseKey));
        });
    } catch {
        // Ignore storage errors (e.g., restricted/private browsing)
    }
};
