import { useMemo, useCallback } from 'react';
import { useSettings } from './useSettings';

export const AI_PROVIDER_KEYS = ['groq', 'openai', 'claude', 'gemini'];

/**
 * Pure derived integration readiness hook built on top of the cached `useSettings()` query.
 * Performs zero additional network requests.
 */
export function useIntegrationStatus() {
    const { settings, loading } = useSettings();

    const configuredProviders = useMemo(
        () => AI_PROVIDER_KEYS.filter((p) => Boolean(settings?.[`${p}_token_set`])),
        [settings]
    );

    const hasAnyAiKey = configuredProviders.length > 0;

    const resolveFeatureProvider = useCallback(
        (feature) => {
            if (!hasAnyAiKey) return null;
            const routed = settings?.ai_routing?.[feature]?.provider;
            if (routed && settings?.[`${routed}_token_set`]) {
                return routed;
            }
            return configuredProviders[0] || null;
        },
        [hasAnyAiKey, settings, configuredProviders]
    );

    const isFeatureAiReady = useCallback(
        (feature) => Boolean(resolveFeatureProvider(feature)),
        [resolveFeatureProvider]
    );

    const isEmailConfigured = Boolean(settings?.smtp_email && settings?.smtp_password_set);
    const isEmailSyncActive = isEmailConfigured && Boolean(settings?.smtp_enabled);

    return {
        settings,
        loading,
        configuredProviders,
        hasAnyAiKey,
        resolveFeatureProvider,
        isFeatureAiReady,
        isEmailConfigured,
        isEmailSyncActive,
    };
}
