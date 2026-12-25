import { useState, useEffect, useRef, useCallback } from 'react';
import { useQueryClient, onlineManager } from '@tanstack/react-query';
import { checkBackendHealth } from '../services/apiService';
import {
    BACKEND_UNREACHABLE_EVENT,
    BACKEND_REACHABLE_EVENT,
} from '../services/apiClient';

export const BACKOFF_STEPS_SEC = [15, 30, 60, 120];
export const MAX_AUTO_RETRIES = 5;
export const MID_SESSION_THROTTLE_MS = 10000;
export const MANUAL_RETRY_COOLDOWN_SEC = 3;
export const INITIAL_RETRY_DELAY_MS = 1200;
export const JITTER_RATIO = 0.25;
export const BROADCAST_CHANNEL_NAME = 'jobpilot-backend-health';
export const LAST_PROBE_STORAGE_KEY = 'jobpilot:health:lastProbeAt';

const extractMaintenancePayload = (errorOrDetail) => {
    const status = errorOrDetail?.response?.status ?? errorOrDetail?.status ?? null;
    const data = errorOrDetail?.response?.data ?? errorOrDetail?.data ?? null;
    const isExplicit = status === 503 && Boolean(data?.maintenance);
    return {
        isExplicit,
        message: isExplicit && typeof data?.message === 'string' && data.message.trim()
            ? data.message.trim()
            : null,
        eta: isExplicit && typeof data?.eta === 'string' && data.eta.trim()
            ? data.eta.trim()
            : null,
    };
};

const readSharedLastProbeAt = () => {
    try {
        const raw = window.localStorage?.getItem(LAST_PROBE_STORAGE_KEY);
        const parsed = Number(raw);
        return Number.isFinite(parsed) ? parsed : 0;
    } catch {
        return 0;
    }
};

const writeSharedLastProbeAt = (ts) => {
    try {
        window.localStorage?.setItem(LAST_PROBE_STORAGE_KEY, String(ts));
    } catch {
        // Ignore storage errors in restricted environments
    }
};

export const computeJitteredDelaySec = (attemptIndex, randomFn = Math.random) => {
    const base = BACKOFF_STEPS_SEC[Math.min(attemptIndex, BACKOFF_STEPS_SEC.length - 1)];
    const jitterFactor = 1 + (randomFn() * 2 - 1) * JITTER_RATIO;
    return Math.max(5, Math.round(base * jitterFactor));
};

export function useBackendHealth({ onRecovered = null, randomFn = Math.random } = {}) {
    const queryClient = useQueryClient();
    const [status, setStatus] = useState('checking'); // 'checking' | 'connected' | 'maintenance'
    const [isOffline, setIsOffline] = useState(() =>
        typeof navigator !== 'undefined' ? navigator.onLine === false : false
    );
    const [isRetrying, setIsRetrying] = useState(false);
    const [autoRetryPaused, setAutoRetryPaused] = useState(false);
    const [nextRetryInSec, setNextRetryInSec] = useState(null);
    const [retryCooldownSec, setRetryCooldownSec] = useState(0);
    const [lastCheckedAt, setLastCheckedAt] = useState(null);
    const [maintenanceMessage, setMaintenanceMessage] = useState(null);
    const [maintenanceEta, setMaintenanceEta] = useState(null);

    const statusRef = useRef(status);
    const isMountedRef = useRef(true);
    const probeInFlightRef = useRef(false);
    const lastProbeAtRef = useRef(0);
    const autoRetryCountRef = useRef(0);
    const autoRetryPausedRef = useRef(false);
    const pausedReactQueryRef = useRef(false);
    const onRecoveredRef = useRef(onRecovered);
    const randomFnRef = useRef(randomFn);

    const retryTimeoutRef = useRef(null);
    const countdownIntervalRef = useRef(null);
    const cooldownIntervalRef = useRef(null);
    const initialRetryTimeoutRef = useRef(null);
    const channelRef = useRef(null);

    useEffect(() => { statusRef.current = status; }, [status]);
    useEffect(() => { onRecoveredRef.current = onRecovered; }, [onRecovered]);
    useEffect(() => { randomFnRef.current = randomFn; }, [randomFn]);

    const clearRetryTimers = useCallback(() => {
        if (retryTimeoutRef.current != null) {
            window.clearTimeout(retryTimeoutRef.current);
            retryTimeoutRef.current = null;
        }
        if (countdownIntervalRef.current != null) {
            window.clearInterval(countdownIntervalRef.current);
            countdownIntervalRef.current = null;
        }
        setNextRetryInSec(null);
    }, []);

    const broadcastState = useCallback((payload) => {
        try {
            channelRef.current?.postMessage(payload);
        } catch {
            // BroadcastChannel unavailable or closed
        }
    }, []);

    const restoreReactQueryOnline = useCallback(() => {
        if (!pausedReactQueryRef.current) return;
        pausedReactQueryRef.current = false;
        const browserOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
        onlineManager.setOnline(browserOnline);
    }, []);

    const handleConnected = useCallback(({ fromBroadcast = false } = {}) => {
        if (!isMountedRef.current) return;
        const wasMaintenance = statusRef.current === 'maintenance';
        clearRetryTimers();
        autoRetryCountRef.current = 0;
        autoRetryPausedRef.current = false;
        setAutoRetryPaused(false);
        setMaintenanceMessage(null);
        setMaintenanceEta(null);
        setLastCheckedAt(new Date());
        statusRef.current = 'connected';
        setStatus('connected');

        if (wasMaintenance) {
            restoreReactQueryOnline();
            if (!fromBroadcast) {
                broadcastState({ type: 'recovered' });
            }
            queryClient.invalidateQueries();
            onRecoveredRef.current?.();
        }
    }, [broadcastState, clearRetryTimers, queryClient, restoreReactQueryOnline]);

    const scheduleAutoRetryRef = useRef(null);

    const enterMaintenance = useCallback(({
        message = null,
        eta = null,
        fromBroadcast = false,
        incrementRetryCount = false,
    } = {}) => {
        if (!isMountedRef.current) return;
        const wasAlreadyMaintenance = statusRef.current === 'maintenance';
        statusRef.current = 'maintenance';
        setStatus('maintenance');
        setLastCheckedAt(new Date());
        if (message !== undefined) setMaintenanceMessage(message);
        if (eta !== undefined) setMaintenanceEta(eta);

        if (!pausedReactQueryRef.current) {
            pausedReactQueryRef.current = true;
            onlineManager.setOnline(false);
            queryClient.cancelQueries();
        }

        if (!fromBroadcast && !wasAlreadyMaintenance) {
            broadcastState({ type: 'maintenance', message, eta });
        }

        if (incrementRetryCount) {
            autoRetryCountRef.current += 1;
        }

        if (autoRetryCountRef.current >= MAX_AUTO_RETRIES) {
            clearRetryTimers();
            autoRetryPausedRef.current = true;
            setAutoRetryPaused(true);
            return;
        }

        autoRetryPausedRef.current = false;
        setAutoRetryPaused(false);
        scheduleAutoRetryRef.current?.();
    }, [broadcastState, clearRetryTimers, queryClient]);

    const runHealthProbe = useCallback(async ({
        force = false,
        fromAutoRetry = false,
    } = {}) => {
        if (!isMountedRef.current) return false;
        if (probeInFlightRef.current) return false;

        const now = Date.now();
        if (!force) {
            const sharedLast = readSharedLastProbeAt();
            const recentTs = Math.max(lastProbeAtRef.current, sharedLast);
            if (now - recentTs < MID_SESSION_THROTTLE_MS) {
                if (statusRef.current === 'maintenance' && fromAutoRetry) {
                    scheduleAutoRetryRef.current?.();
                }
                return false;
            }
        }

        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            setIsOffline(true);
            enterMaintenance({ incrementRetryCount: fromAutoRetry });
            return false;
        }

        probeInFlightRef.current = true;
        lastProbeAtRef.current = now;
        writeSharedLastProbeAt(now);
        setIsRetrying(true);

        try {
            await checkBackendHealth();
            handleConnected();
            return true;
        } catch (err) {
            const { message, eta } = extractMaintenancePayload(err);
            enterMaintenance({
                message,
                eta,
                incrementRetryCount: fromAutoRetry,
            });
            return false;
        } finally {
            probeInFlightRef.current = false;
            if (isMountedRef.current) {
                setIsRetrying(false);
            }
        }
    }, [enterMaintenance, handleConnected]);

    const scheduleAutoRetry = useCallback(() => {
        clearRetryTimers();
        if (!isMountedRef.current) return;
        if (statusRef.current !== 'maintenance') return;
        if (autoRetryPausedRef.current) return;
        if (typeof document !== 'undefined' && document.hidden) return;
        if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

        const delaySec = computeJitteredDelaySec(autoRetryCountRef.current, randomFnRef.current);
        let remaining = delaySec;
        setNextRetryInSec(remaining);

        countdownIntervalRef.current = window.setInterval(() => {
            remaining -= 1;
            if (remaining > 0) {
                setNextRetryInSec(remaining);
            } else {
                setNextRetryInSec(null);
                if (countdownIntervalRef.current != null) {
                    window.clearInterval(countdownIntervalRef.current);
                    countdownIntervalRef.current = null;
                }
            }
        }, 1000);

        retryTimeoutRef.current = window.setTimeout(() => {
            clearRetryTimers();
            void runHealthProbe({ force: false, fromAutoRetry: true });
        }, delaySec * 1000);
    }, [clearRetryTimers, runHealthProbe]);

    useEffect(() => {
        scheduleAutoRetryRef.current = scheduleAutoRetry;
    }, [scheduleAutoRetry]);

    const startManualCooldown = useCallback(() => {
        if (cooldownIntervalRef.current != null) {
            window.clearInterval(cooldownIntervalRef.current);
        }
        let remaining = MANUAL_RETRY_COOLDOWN_SEC;
        setRetryCooldownSec(remaining);
        cooldownIntervalRef.current = window.setInterval(() => {
            remaining -= 1;
            if (remaining > 0) {
                setRetryCooldownSec(remaining);
            } else {
                setRetryCooldownSec(0);
                window.clearInterval(cooldownIntervalRef.current);
                cooldownIntervalRef.current = null;
            }
        }, 1000);
    }, []);

    const retryNow = useCallback(async () => {
        if (probeInFlightRef.current || retryCooldownSec > 0) return false;
        clearRetryTimers();
        autoRetryCountRef.current = 0;
        autoRetryPausedRef.current = false;
        setAutoRetryPaused(false);
        startManualCooldown();
        return runHealthProbe({ force: true, fromAutoRetry: false });
    }, [clearRetryTimers, retryCooldownSec, runHealthProbe, startManualCooldown]);

    // 1. Initial health check (with 1 anti-flake confirmation retry unless explicit 503 maintenance)
    useEffect(() => {
        isMountedRef.current = true;
        let cancelled = false;

        const initialCheck = async () => {
            const now = Date.now();
            lastProbeAtRef.current = now;
            writeSharedLastProbeAt(now);
            try {
                await checkBackendHealth();
                if (!cancelled) handleConnected();
            } catch (firstErr) {
                if (cancelled) return;
                const firstMeta = extractMaintenancePayload(firstErr);
                if (firstMeta.isExplicit || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
                    enterMaintenance({ message: firstMeta.message, eta: firstMeta.eta });
                    return;
                }
                initialRetryTimeoutRef.current = window.setTimeout(async () => {
                    if (cancelled) return;
                    try {
                        await checkBackendHealth();
                        if (!cancelled) handleConnected();
                    } catch (secondErr) {
                        if (cancelled) return;
                        const secondMeta = extractMaintenancePayload(secondErr);
                        enterMaintenance({ message: secondMeta.message, eta: secondMeta.eta });
                    }
                }, INITIAL_RETRY_DELAY_MS);
            }
        };

        void initialCheck();

        return () => {
            cancelled = true;
            isMountedRef.current = false;
            clearRetryTimers();
            if (initialRetryTimeoutRef.current != null) {
                window.clearTimeout(initialRetryTimeoutRef.current);
                initialRetryTimeoutRef.current = null;
            }
            if (cooldownIntervalRef.current != null) {
                window.clearInterval(cooldownIntervalRef.current);
                cooldownIntervalRef.current = null;
            }
            restoreReactQueryOnline();
        };
    }, [clearRetryTimers, enterMaintenance, handleConnected, restoreReactQueryOnline]);

    // 2. Passive mid-session API outage/recovery signals, visibility, online/offline, and cross-tab sync
    useEffect(() => {
        const handleUnreachable = (event) => {
            const detail = event?.detail || {};
            const meta = extractMaintenancePayload(detail);
            if (meta.isExplicit) {
                enterMaintenance({ message: meta.message, eta: meta.eta });
                return;
            }
            if (statusRef.current === 'maintenance') return;
            void runHealthProbe({ force: false, fromAutoRetry: false });
        };

        const handleReachable = () => {
            if (statusRef.current !== 'connected') {
                handleConnected();
            }
        };

        const handleOffline = () => {
            setIsOffline(true);
            clearRetryTimers();
        };

        const handleOnline = () => {
            setIsOffline(false);
            if (statusRef.current === 'maintenance') {
                autoRetryCountRef.current = 0;
                autoRetryPausedRef.current = false;
                setAutoRetryPaused(false);
                void runHealthProbe({ force: false, fromAutoRetry: false });
            }
        };

        const handleVisibilityChange = () => {
            if (statusRef.current !== 'maintenance') return;
            if (document.hidden) {
                clearRetryTimers();
            } else if (!autoRetryPausedRef.current) {
                scheduleAutoRetryRef.current?.();
            }
        };

        window.addEventListener(BACKEND_UNREACHABLE_EVENT, handleUnreachable);
        window.addEventListener(BACKEND_REACHABLE_EVENT, handleReachable);
        window.addEventListener('offline', handleOffline);
        window.addEventListener('online', handleOnline);
        document.addEventListener('visibilitychange', handleVisibilityChange);

        let bc = null;
        if (typeof window !== 'undefined' && typeof window.BroadcastChannel === 'function') {
            try {
                bc = new window.BroadcastChannel(BROADCAST_CHANNEL_NAME);
                channelRef.current = bc;
                bc.onmessage = (msg) => {
                    const data = msg?.data;
                    if (!data) return;
                    if (data.type === 'recovered') {
                        handleConnected({ fromBroadcast: true });
                    } else if (data.type === 'maintenance') {
                        enterMaintenance({
                            message: data.message ?? null,
                            eta: data.eta ?? null,
                            fromBroadcast: true,
                        });
                    }
                };
            } catch {
                channelRef.current = null;
            }
        }

        return () => {
            window.removeEventListener(BACKEND_UNREACHABLE_EVENT, handleUnreachable);
            window.removeEventListener(BACKEND_REACHABLE_EVENT, handleReachable);
            window.removeEventListener('offline', handleOffline);
            window.removeEventListener('online', handleOnline);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            if (bc) {
                try { bc.close(); } catch { /* ignore */ }
                channelRef.current = null;
            }
        };
    }, [clearRetryTimers, enterMaintenance, handleConnected, runHealthProbe]);

    return {
        status,
        isMaintenance: status === 'maintenance',
        isOffline,
        isRetrying,
        autoRetryPaused,
        nextRetryInSec,
        retryCooldownSec,
        lastCheckedAt,
        maintenanceMessage,
        maintenanceEta,
        retryNow,
    };
}
