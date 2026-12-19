import React from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useAuthSession } from '../useAuthSession';
import { restoreSession } from '../../services/authService';
import { prefetchInitialData } from '../../services/prefetchService';

vi.mock('../../services/authService', () => ({
    restoreSession: vi.fn(),
}));

vi.mock('../../services/prefetchService', () => ({
    prefetchInitialData: vi.fn(),
}));

vi.mock('../../supabaseClient', () => ({
    supabase: {
        auth: {
            onAuthStateChange: vi.fn(() => ({
                data: { subscription: { unsubscribe: vi.fn() } },
            })),
        },
    },
}));

describe('useAuthSession', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('unlocks authenticated session immediately without blocking on prefetchInitialData', async () => {
        restoreSession.mockResolvedValue({ id: 'user-1' });
        prefetchInitialData.mockImplementation(() => new Promise(() => {}));

        const queryClient = new QueryClient();
        const wrapper = ({ children }) => (
            <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
        );

        const { result } = renderHook(() => useAuthSession(), { wrapper });

        await waitFor(() => {
            expect(result.current.isInitialising).toBe(false);
            expect(result.current.isAuthenticated).toBe(true);
        });

        expect(prefetchInitialData).toHaveBeenCalledWith(queryClient);
    });

    it('enters password recovery mode instead of unlocking dashboard on recovery URL', async () => {
        window.history.pushState({}, '', '/?recovery=1');
        restoreSession.mockResolvedValue({ id: 'user-1' });

        const queryClient = new QueryClient();
        const wrapper = ({ children }) => (
            <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
        );

        const { result } = renderHook(() => useAuthSession(), { wrapper });

        await waitFor(() => {
            expect(result.current.isInitialising).toBe(false);
            expect(result.current.isPasswordRecovery).toBe(true);
            expect(result.current.isAuthenticated).toBe(false);
        });

        window.history.pushState({}, '', '/');
    });
});
