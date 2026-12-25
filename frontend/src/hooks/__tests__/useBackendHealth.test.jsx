import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import {
    useBackendHealth,
    INITIAL_RETRY_DELAY_MS,
    MAX_AUTO_RETRIES,
    MID_SESSION_THROTTLE_MS,
    MANUAL_RETRY_COOLDOWN_SEC,
    LAST_PROBE_STORAGE_KEY,
} from '../useBackendHealth';
import { BACKEND_UNREACHABLE_EVENT } from '../../services/apiClient';

const mockCheckBackendHealth = vi.fn();

vi.mock('../../services/apiService', () => ({
    checkBackendHealth: (...args) => mockCheckBackendHealth(...args),
}));

const createWrapper = (queryClient) => ({ children }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
);

describe('useBackendHealth', () => {
    let queryClient;

    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-12-25T12:00:00Z'));
        vi.clearAllMocks();
        window.localStorage.removeItem(LAST_PROBE_STORAGE_KEY);
        onlineManager.setOnline(true);
        queryClient = new QueryClient({
            defaultOptions: { queries: { retry: false } },
        });
    });

    afterEach(() => {
        onlineManager.setOnline(true);
        vi.useRealTimers();
    });

    it('connects on healthy mount and performs zero background polling', async () => {
        mockCheckBackendHealth.mockResolvedValue({ status: 'ok' });

        const { result } = renderHook(() => useBackendHealth(), {
            wrapper: createWrapper(queryClient),
        });

        await act(async () => {
            await Promise.resolve();
        });

        expect(result.current.status).toBe('connected');
        expect(result.current.isMaintenance).toBe(false);
        expect(mockCheckBackendHealth).toHaveBeenCalledTimes(1);

        // Advancing 5 minutes should NOT fire any additional polls while connected
        await act(async () => {
            await vi.advanceTimersByTimeAsync(300000);
        });
        expect(mockCheckBackendHealth).toHaveBeenCalledTimes(1);
    });

    it('does not flash maintenance on a single transient initial error when confirmation succeeds', async () => {
        mockCheckBackendHealth
            .mockRejectedValueOnce(new Error('Network Error'))
            .mockResolvedValueOnce({ status: 'ok' });

        const { result } = renderHook(() => useBackendHealth(), {
            wrapper: createWrapper(queryClient),
        });

        await act(async () => {
            await Promise.resolve();
        });
        expect(result.current.status).toBe('checking');

        await act(async () => {
            await vi.advanceTimersByTimeAsync(INITIAL_RETRY_DELAY_MS + 10);
        });

        expect(result.current.status).toBe('connected');
        expect(result.current.isMaintenance).toBe(false);
        expect(mockCheckBackendHealth).toHaveBeenCalledTimes(2);
    });

    it('enters maintenance immediately on explicit 503 maintenance payload with custom message & ETA', async () => {
        mockCheckBackendHealth.mockRejectedValueOnce({
            response: {
                status: 503,
                data: {
                    status: 'maintenance',
                    maintenance: true,
                    message: 'Upgrading database indexes.',
                    eta: '10 minutes',
                },
            },
        });

        const cancelSpy = vi.spyOn(queryClient, 'cancelQueries');

        const { result } = renderHook(
            () => useBackendHealth({ randomFn: () => 0.5 }),
            { wrapper: createWrapper(queryClient) }
        );

        await act(async () => {
            await Promise.resolve();
        });

        expect(result.current.isMaintenance).toBe(true);
        expect(result.current.maintenanceMessage).toBe('Upgrading database indexes.');
        expect(result.current.maintenanceEta).toBe('10 minutes');
        expect(cancelSpy).toHaveBeenCalled();
        expect(onlineManager.isOnline()).toBe(false);
        // No 1.2s wait required for explicit maintenance payload
        expect(mockCheckBackendHealth).toHaveBeenCalledTimes(1);
    });

    it('throttles mid-session outage probes and recovers automatically with query invalidation', async () => {
        const onRecovered = vi.fn();
        const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

        mockCheckBackendHealth.mockResolvedValueOnce({ status: 'ok' });

        const { result } = renderHook(
            () => useBackendHealth({ onRecovered, randomFn: () => 0.5 }),
            { wrapper: createWrapper(queryClient) }
        );

        await act(async () => {
            await Promise.resolve();
        });
        expect(result.current.status).toBe('connected');

        // Advance past initial throttle window
        await act(async () => {
            await vi.advanceTimersByTimeAsync(MID_SESSION_THROTTLE_MS + 500);
        });

        // Two rapid failing API calls emit unreachable events -> only 1 health probe runs
        mockCheckBackendHealth.mockRejectedValueOnce(new Error('Network Error'));
        await act(async () => {
            window.dispatchEvent(new CustomEvent(BACKEND_UNREACHABLE_EVENT, { detail: { status: null } }));
            window.dispatchEvent(new CustomEvent(BACKEND_UNREACHABLE_EVENT, { detail: { status: 502 } }));
            await Promise.resolve();
        });

        expect(mockCheckBackendHealth).toHaveBeenCalledTimes(2);
        expect(result.current.isMaintenance).toBe(true);
        expect(result.current.nextRetryInSec).toBe(15);

        // Next scheduled backoff probe succeeds -> recovers cleanly
        mockCheckBackendHealth.mockResolvedValueOnce({ status: 'ok' });
        await act(async () => {
            await vi.advanceTimersByTimeAsync(15000);
            await Promise.resolve();
        });

        expect(result.current.status).toBe('connected');
        expect(result.current.isMaintenance).toBe(false);
        expect(onlineManager.isOnline()).toBe(true);
        expect(invalidateSpy).toHaveBeenCalled();
        expect(onRecovered).toHaveBeenCalledTimes(1);
    });

    it('caps auto-retries at MAX_AUTO_RETRIES and enforces manual retry cooldown', async () => {
        mockCheckBackendHealth.mockRejectedValue({
            response: { status: 503, data: { maintenance: true } },
        });

        const { result } = renderHook(
            () => useBackendHealth({ randomFn: () => 0.5 }),
            { wrapper: createWrapper(queryClient) }
        );

        await act(async () => {
            await Promise.resolve();
        });
        expect(result.current.isMaintenance).toBe(true);

        // Advance through all 5 backoff intervals (15 + 30 + 60 + 120 + 120 = 345s)
        for (const delay of [15000, 30000, 60000, 120000, 120000]) {
            await act(async () => {
                await vi.advanceTimersByTimeAsync(delay + 100);
                await Promise.resolve();
            });
        }

        expect(result.current.autoRetryPaused).toBe(true);
        expect(result.current.nextRetryInSec).toBeNull();
        const callsWhenPaused = mockCheckBackendHealth.mock.calls.length;
        expect(callsWhenPaused).toBe(1 + MAX_AUTO_RETRIES);

        // Leaving tab open another 10 minutes triggers ZERO extra health checks
        await act(async () => {
            await vi.advanceTimersByTimeAsync(600000);
        });
        expect(mockCheckBackendHealth).toHaveBeenCalledTimes(callsWhenPaused);

        // Manual retry triggers 1 probe and starts 3s cooldown preventing spam clicks
        await act(async () => {
            await result.current.retryNow();
        });
        expect(mockCheckBackendHealth).toHaveBeenCalledTimes(callsWhenPaused + 1);
        expect(result.current.retryCooldownSec).toBe(MANUAL_RETRY_COOLDOWN_SEC);

        await act(async () => {
            await result.current.retryNow();
        });
        expect(mockCheckBackendHealth).toHaveBeenCalledTimes(callsWhenPaused + 1);
    });
});
