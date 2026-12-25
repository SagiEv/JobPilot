import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '../components/ToastProvider';
import { AiHealthProvider, useAiHealth, AI_ERROR_CODES } from '../components/AiHealthProvider';
import SetupGateIndicator from '../components/SetupGateIndicator';
import Sidebar from '../components/layout/Sidebar';
import ProviderBadge from '../components/ProviderBadge';

let mockSettingsState = {
    settings: {
        groq_token_set: false,
        openai_token_set: false,
        claude_token_set: false,
        gemini_token_set: false,
        ai_routing: {},
        timezone: 'Asia/Jerusalem',
        smtp_email: null,
        smtp_password_set: false,
        smtp_enabled: false,
    },
    loading: false,
    saveAiRouting: vi.fn().mockResolvedValue({}),
};

vi.mock('../hooks/useSettings', () => ({
    useSettings: () => mockSettingsState,
}));

vi.mock('../hooks/useNotifications', () => ({
    useNotifications: () => ({ unreadCount: 0, notifications: [] }),
}));

vi.mock('../services/prefetchService', () => ({
    prefetchTabData: vi.fn(),
}));

const renderWithProviders = (ui) => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
        <QueryClientProvider client={queryClient}>
            <ToastProvider>
                <AiHealthProvider>{ui}</AiHealthProvider>
            </ToastProvider>
        </QueryClientProvider>
    );
};

describe('Integration gating & AI health feedback', () => {
    beforeEach(() => {
        window.sessionStorage.clear();
        mockSettingsState = {
            settings: {
                groq_token_set: false,
                openai_token_set: false,
                claude_token_set: false,
                gemini_token_set: false,
                ai_routing: {},
                timezone: 'Asia/Jerusalem',
                smtp_email: null,
                smtp_password_set: false,
                smtp_enabled: false,
            },
            loading: false,
            saveAiRouting: vi.fn().mockResolvedValue({}),
        };
    });

    it('SetupGateIndicator reveals informative tooltip on hover and triggers onClick', () => {
        const onClick = vi.fn();
        render(
            <SetupGateIndicator
                type="ai"
                interactive
                tooltip="Configure an AI key in Settings."
                onClick={onClick}
            />
        );
        const btn = screen.getByRole('button', { name: 'Configure an AI key in Settings.' });
        expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

        fireEvent.mouseEnter(btn);
        expect(screen.getByRole('tooltip')).toHaveTextContent('Configure an AI key in Settings.');

        fireEvent.mouseLeave(btn);
        expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

        fireEvent.click(btn);
        expect(onClick).toHaveBeenCalledTimes(1);
    });

    it('Sidebar displays AI setup icon on CV Tailoring only when no AI keys are configured', () => {
        const setActiveTab = vi.fn();
        const { rerender } = renderWithProviders(
            <Sidebar activeTab="dashboard" setActiveTab={setActiveTab} backendStatus="connected" isOpen={false} onClose={vi.fn()} />
        );

        const indicator = screen.getByRole('button', { name: /CV Tailoring requires an AI API key/i });
        expect(indicator).toBeInTheDocument();

        const navSpy = vi.fn();
        window.addEventListener('jobpilot:navigate', navSpy);
        fireEvent.click(indicator);
        window.removeEventListener('jobpilot:navigate', navSpy);

        expect(navSpy).toHaveBeenCalledTimes(1);
        expect(navSpy.mock.calls[0][0].detail).toMatchObject({ tab: 'settings', settingsTab: 'ai' });

        // Once a key is configured, indicator disappears
        mockSettingsState = {
            ...mockSettingsState,
            settings: { ...mockSettingsState.settings, gemini_token_set: true },
        };
        rerender(
            <QueryClientProvider client={new QueryClient()}>
                <ToastProvider>
                    <AiHealthProvider>
                        <Sidebar activeTab="dashboard" setActiveTab={setActiveTab} backendStatus="connected" isOpen={false} onClose={vi.fn()} />
                    </AiHealthProvider>
                </ToastProvider>
            </QueryClientProvider>
        );
        expect(screen.queryByRole('button', { name: /CV Tailoring requires an AI API key/i })).not.toBeInTheDocument();
    });

    it('ProviderBadge prompts setup when no keys exist and lists only configured providers when keys exist', () => {
        const { unmount } = renderWithProviders(<ProviderBadge feature="mailCreator" />);
        expect(screen.getByText('Set up AI key')).toBeInTheDocument();
        unmount();

        mockSettingsState = {
            ...mockSettingsState,
            settings: {
                ...mockSettingsState.settings,
                gemini_token_set: true,
                openai_token_set: true,
            },
        };
        renderWithProviders(<ProviderBadge feature="mailCreator" />);
        // Falls back cleanly to configured provider instead of red "Groq Missing Key"
        const badgeBtn = screen.getByRole('button', { name: /OpenAI/i });
        expect(badgeBtn).toBeInTheDocument();
        fireEvent.click(badgeBtn);
        expect(screen.getByRole('menu')).toBeInTheDocument();
        expect(screen.getByText('Gemini')).toBeInTheDocument();
        expect(screen.getByText('Manage keys in Settings →')).toBeInTheDocument();
        expect(screen.queryByText('Groq')).not.toBeInTheDocument();
        fireEvent.keyDown(window, { key: 'Escape' });
        expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    });

    it('AiHealthProvider reports invalid token with actionable Update Key toast and updates ProviderBadge', async () => {
        mockSettingsState = {
            ...mockSettingsState,
            settings: { ...mockSettingsState.settings, gemini_token_set: true },
        };

        const Trigger = () => {
            const { reportAiError, reportTokenTestResult } = useAiHealth();
            return (
                <div>
                    <ProviderBadge feature="mailCreator" />
                    <button
                        type="button"
                        onClick={() =>
                            reportAiError({
                                response: {
                                    status: 401,
                                    data: {
                                        code: AI_ERROR_CODES.INVALID_API_KEY,
                                        message: 'Your Gemini API key appears invalid or revoked.',
                                        details: { provider: 'gemini' },
                                    },
                                },
                            })
                        }
                    >
                        Fail Invalid
                    </button>
                    <button
                        type="button"
                        onClick={() => reportTokenTestResult('gemini', { success: true })}
                    >
                        Pass Test
                    </button>
                </div>
            );
        };

        renderWithProviders(<Trigger />);

        fireEvent.click(screen.getByText('Fail Invalid'));
        expect(await screen.findByText(/Gemini API key is invalid or revoked/i)).toBeInTheDocument();
        expect(screen.getByText(/Invalid key/i)).toBeInTheDocument();

        const navSpy = vi.fn();
        window.addEventListener('jobpilot:navigate', navSpy);
        fireEvent.click(screen.getByRole('button', { name: 'Update Key' }));
        window.removeEventListener('jobpilot:navigate', navSpy);
        expect(navSpy.mock.calls[0][0].detail).toEqual({
            tab: 'settings',
            settingsTab: 'ai',
            settingsProvider: 'gemini',
        });

        // Passing a manual test clears the invalid state
        fireEvent.click(screen.getByText('Pass Test'));
        await waitFor(() => {
            expect(screen.queryByText(/Invalid key/i)).not.toBeInTheDocument();
        });
    });

    it('AiHealthProvider displays quota & high-demand feedback and fallback notices', async () => {
        const Trigger = () => {
            const { reportAiError, reportAiSuccessMeta } = useAiHealth();
            return (
                <div>
                    <button
                        type="button"
                        onClick={() =>
                            reportAiError({
                                response: {
                                    status: 429,
                                    data: {
                                        code: AI_ERROR_CODES.DAILY_QUOTA_EXCEEDED,
                                        message: 'Gemini reached daily limit',
                                        details: { provider: 'gemini', retryAfterSeconds: 3600, suggestedProvider: 'groq' },
                                    },
                                },
                            })
                        }
                    >
                        Trigger Quota
                    </button>
                    <button
                        type="button"
                        onClick={() =>
                            reportAiSuccessMeta({
                                requested_provider: 'gemini',
                                provider_used: 'groq',
                                fallback_used: true,
                                fallback_reason: AI_ERROR_CODES.PROVIDER_OVERLOADED,
                                warnings: [],
                            })
                        }
                    >
                        Trigger Fallback
                    </button>
                </div>
            );
        };

        renderWithProviders(<Trigger />);

        fireEvent.click(screen.getByText('Trigger Quota'));
        expect(await screen.findByText(/Gemini reached its usage quota limit/i)).toBeInTheDocument();
        expect(screen.getByText(/Try switching to Groq/i)).toBeInTheDocument();

        fireEvent.click(screen.getByText('Trigger Fallback'));
        expect(await screen.findByText(/Gemini was experiencing high demand — completed using Groq instead/i)).toBeInTheDocument();
    });

    it('AiHealthProvider does NOT flag provider overloaded when same-provider internal fallback succeeds', async () => {
        mockSettingsState = {
            ...mockSettingsState,
            settings: { ...mockSettingsState.settings, gemini_token_set: true },
        };

        const Trigger = () => {
            const { reportAiSuccessMeta, getProviderHealth } = useAiHealth();
            const health = getProviderHealth('gemini');
            return (
                <div>
                    <div data-testid="gemini-health-status">{health ? health.status : 'healthy'}</div>
                    <button
                        type="button"
                        onClick={() =>
                            reportAiSuccessMeta({
                                requested_provider: 'gemini',
                                provider_used: 'gemini',
                                fallback_used: false,
                                warnings: [
                                    {
                                        provider: 'gemini',
                                        error_code: AI_ERROR_CODES.PROVIDER_OVERLOADED,
                                        message: 'Google Gemini is experiencing high demand right now.',
                                    },
                                ],
                            })
                        }
                    >
                        Same-Provider Recovery
                    </button>
                    <button
                        type="button"
                        onClick={() =>
                            reportAiSuccessMeta({
                                requested_provider: 'gemini',
                                provider_used: 'groq',
                                fallback_used: true,
                                fallback_reason: AI_ERROR_CODES.PROVIDER_OVERLOADED,
                                warnings: [
                                    {
                                        provider: 'gemini',
                                        error_code: AI_ERROR_CODES.PROVIDER_OVERLOADED,
                                        message: 'Google Gemini is experiencing high demand right now.',
                                    },
                                ],
                            })
                        }
                    >
                        Cross-Provider Failover
                    </button>
                </div>
            );
        };

        renderWithProviders(<Trigger />);
        expect(screen.getByTestId('gemini-health-status')).toHaveTextContent('healthy');

        // Same-provider fallback (e.g. gemini-3.8-flash 503 -> gemini-3.5-flash-lite 200) keeps provider healthy
        fireEvent.click(screen.getByText('Same-Provider Recovery'));
        await waitFor(() => {
            expect(screen.getByTestId('gemini-health-status')).toHaveTextContent('healthy');
        });

        // Cross-provider failover (gemini -> groq) DOES mark gemini as overloaded
        fireEvent.click(screen.getByText('Cross-Provider Failover'));
        await waitFor(() => {
            expect(screen.getByTestId('gemini-health-status')).toHaveTextContent('overloaded');
        });
    });

    it('Sidebar displays invalid-key indicator when all configured keys are marked invalid', async () => {
        mockSettingsState = {
            ...mockSettingsState,
            settings: { ...mockSettingsState.settings, gemini_token_set: true },
        };

        const Wrapper = () => {
            const { reportTokenTestResult } = useAiHealth();
            return (
                <>
                    <button type="button" onClick={() => reportTokenTestResult('gemini', { success: false, error_code: AI_ERROR_CODES.INVALID_API_KEY, error: 'Invalid' })}>
                        Mark Invalid
                    </button>
                    <Sidebar activeTab="dashboard" setActiveTab={vi.fn()} backendStatus="connected" isOpen={false} onClose={vi.fn()} />
                </>
            );
        };

        renderWithProviders(<Wrapper />);
        expect(screen.queryByRole('button', { name: /CV Tailoring has an invalid AI API key/i })).not.toBeInTheDocument();

        fireEvent.click(screen.getByText('Mark Invalid'));
        const invalidIndicator = await screen.findByRole('button', { name: /CV Tailoring has an invalid AI API key/i });
        expect(invalidIndicator).toBeInTheDocument();

        const navSpy = vi.fn();
        window.addEventListener('jobpilot:navigate', navSpy);
        fireEvent.click(invalidIndicator);
        window.removeEventListener('jobpilot:navigate', navSpy);
        expect(navSpy.mock.calls[0][0].detail).toEqual({
            tab: 'settings',
            settingsTab: 'ai',
            settingsProvider: 'gemini',
        });
    });
});
