import { useMemo, useCallback } from 'react';
import { useSettings } from './useSettings';
import { useAiHealth, prettyProviderName } from '../components/AiHealthProvider';

export const AI_PROVIDER_KEYS = ['groq', 'openai', 'claude', 'gemini'];

/**
 * Pure derived integration readiness hook built on top of the cached `useSettings()` query
 * and session-scoped `useAiHealth()` state. Performs zero additional network requests.
 */
export function useIntegrationStatus() {
    const { settings, loading } = useSettings();
    const { getProviderHealth } = useAiHealth();

    const configuredProviders = useMemo(
        () => AI_PROVIDER_KEYS.filter((p) => Boolean(settings?.[`${p}_token_set`])),
        [settings]
    );

    const hasAnyAiKey = configuredProviders.length > 0;

    const isProviderInvalid = useCallback(
        (provider) => Boolean(provider && getProviderHealth(provider)?.status === 'invalid'),
        [getProviderHealth]
    );

    const usableProviders = useMemo(
        () => configuredProviders.filter((p) => !isProviderInvalid(p)),
        [configuredProviders, isProviderInvalid]
    );

    const hasAnyUsableAiKey = usableProviders.length > 0;

    const firstInvalidProvider = useMemo(
        () => configuredProviders.find((p) => isProviderInvalid(p)) || null,
        [configuredProviders, isProviderInvalid]
    );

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

    const getFeatureAiState = useCallback(
        (feature) => {
            if (loading) {
                return {
                    status: 'loading',
                    provider: null,
                    canExecute: false,
                    isInvalid: false,
                    isUnconfigured: false,
                    alternativeProvider: null,
                    blockReason: null,
                };
            }

            const provider = resolveFeatureProvider(feature);
            if (!provider) {
                return {
                    status: 'unconfigured',
                    provider: null,
                    canExecute: false,
                    isInvalid: false,
                    isUnconfigured: true,
                    alternativeProvider: null,
                    blockReason: 'Configure an AI API key in Settings → AI Integration to use this feature.',
                };
            }

            const alternativeProvider = usableProviders.find((p) => p !== provider) || null;
            if (isProviderInvalid(provider)) {
                const provLabel = prettyProviderName(provider);
                const altHint = alternativeProvider
                    ? ` or switch to ${prettyProviderName(alternativeProvider)}`
                    : '';
                return {
                    status: 'invalid',
                    provider,
                    canExecute: false,
                    isInvalid: true,
                    isUnconfigured: false,
                    alternativeProvider,
                    blockReason: `Your ${provLabel} API key is invalid. Update it in Settings${altHint}.`,
                };
            }

            return {
                status: 'ready',
                provider,
                canExecute: true,
                isInvalid: false,
                isUnconfigured: false,
                alternativeProvider,
                blockReason: null,
            };
        },
        [loading, resolveFeatureProvider, usableProviders, isProviderInvalid]
    );

    const isFeatureAiReady = useCallback(
        (feature) => getFeatureAiState(feature).canExecute,
        [getFeatureAiState]
    );

    const isEmailConfigured = Boolean(settings?.smtp_email && settings?.smtp_password_set);
    const isEmailSyncActive = isEmailConfigured && Boolean(settings?.smtp_enabled);

    return {
        settings,
        loading,
        configuredProviders,
        usableProviders,
        hasAnyAiKey,
        hasAnyUsableAiKey,
        firstInvalidProvider,
        isProviderInvalid,
        resolveFeatureProvider,
        getFeatureAiState,
        isFeatureAiReady,
        isEmailConfigured,
        isEmailSyncActive,
    };
}
