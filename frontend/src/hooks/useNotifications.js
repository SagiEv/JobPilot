import { useEffect, useCallback } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import apiClient, { getAccessToken } from '../services/apiClient';
import {
    QUERY_KEYS,
    notificationsQuery,
    unreadCountQuery,
    removeApplicationFromCache,
    refreshSingleApplicationInCache,
} from '../queries/queryDefinitions';

const MAX_SINGLE_APP_PATCHES = 5;

// Per-QueryClient tracking avoids duplicate sync across mounted hook instances
// while staying isolated across test runs (WeakMap is GC'd with each QueryClient).
const syncStateByClient = new WeakMap();

const getSyncState = (queryClient) => {
    let state = syncStateByClient.get(queryClient);
    if (!state) {
        state = {
            initialized: false,
            seenIds: new Set(),
            lastUnreadCount: null,
        };
        syncStateByClient.set(queryClient, state);
    }
    return state;
};

const isActiveMutatingNotification = (notif) => {
    if (!notif || !notif.application_id) return false;
    if (notif.reverted || notif.metadata?.reverted || notif.title?.startsWith('[Reverted]')) {
        return false;
    }
    return (
        notif.type === 'email_app_created' ||
        notif.type === 'email_sync' ||
        Boolean(notif.body?.includes('Status updated to'))
    );
};

const syncMutatingNotificationsToCache = (queryClient, notifications) => {
    if (!queryClient || !Array.isArray(notifications)) return;
    const state = getSyncState(queryClient);
    const mutating = notifications.filter(isActiveMutatingNotification);
    const cachedApps = queryClient.getQueryData(QUERY_KEYS.APPLICATIONS);
    const appIdsToSync = new Set();

    if (!state.initialized) {
        state.initialized = true;
        for (const n of mutating) {
            state.seenIds.add(n.id);
            // If APPLICATIONS was already cached before notifications loaded, detect drift
            // for unread auto-added apps or status updates without reloading the full list.
            if (!n.read && Array.isArray(cachedApps)) {
                const cached = cachedApps.find((a) => a.id === n.application_id);
                if (n.type === 'email_app_created' && !cached) {
                    appIdsToSync.add(n.application_id);
                } else if (
                    n.type === 'email_sync' &&
                    n.metadata?.new_status &&
                    cached &&
                    cached.STATUS !== n.metadata.new_status
                ) {
                    appIdsToSync.add(n.application_id);
                }
            }
        }
    } else {
        for (const n of mutating) {
            if (!state.seenIds.has(n.id)) {
                state.seenIds.add(n.id);
                appIdsToSync.add(n.application_id);
            }
        }
    }

    if (appIdsToSync.size === 0) return;

    if (appIdsToSync.size > MAX_SINGLE_APP_PATCHES) {
        queryClient.invalidateQueries({ queryKey: QUERY_KEYS.APPLICATIONS });
    } else {
        for (const appId of appIdsToSync) {
            refreshSingleApplicationInCache(queryClient, appId);
        }
    }

    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.DAILY_STATS, refetchType: 'all' });
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.ANALYTICS_METRICS });
};

export function useNotifications({ includeList = true } = {}) {
    const queryClient = useQueryClient();

    const {
        data: notifications = [],
        isLoading,
        isFetched: isNotificationsFetched,
        error,
        refetch,
    } = useQuery({
        ...notificationsQuery,
        enabled: includeList && !!getAccessToken(),
        refetchInterval: 120_000, // auto-poll every 2 min while tab is active
        refetchIntervalInBackground: false,
    });

    const { data: unreadCountData } = useQuery({
        ...unreadCountQuery,
        enabled: !!getAccessToken(),
        refetchInterval: 120_000,
        refetchIntervalInBackground: false,
    });

    const unreadCount = unreadCountData ?? 0;

    // When the notifications list loads or updates via 2-min poll, surgically patch
    // only the affected application rows into React Query cache (zero full-list reload).
    useEffect(() => {
        if (!includeList || !isNotificationsFetched) return;
        syncMutatingNotificationsToCache(queryClient, notifications);
    }, [includeList, isNotificationsFetched, notifications, queryClient]);

    // When only the Sidebar badge is mounted (`includeList: false`, e.g. user is on Applications tab),
    // detect unreadCount increments and fetch the notification list to surgically patch affected rows.
    useEffect(() => {
        if (unreadCountData === undefined) return;
        const state = getSyncState(queryClient);
        const prev = state.lastUnreadCount;
        state.lastUnreadCount = unreadCountData;

        if (!includeList && prev !== null && unreadCountData > prev && getAccessToken()) {
            queryClient
                .fetchQuery({ ...notificationsQuery, staleTime: 0 })
                .then((latest) => syncMutatingNotificationsToCache(queryClient, latest))
                .catch(() => {});
        }
    }, [includeList, unreadCountData, queryClient]);

    const markReadMutation = useMutation({
        mutationFn: (id) => apiClient.put(`/api/notifications/${id}/read`),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.NOTIFICATIONS });
        },
    });

    const markAllReadMutation = useMutation({
        mutationFn: () => apiClient.put('/api/notifications/read-all'),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.NOTIFICATIONS });
        },
    });

    const markRead = (id) => markReadMutation.mutate(id);
    const markAllRead = () => markAllReadMutation.mutate();

    const revertMutation = useMutation({
        mutationFn: async (id) => {
            const res = await apiClient.post(`/api/notifications/${id}/revert`);
            return res.data;
        },
        onSuccess: (res) => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.NOTIFICATIONS });
            if (res?.action === 'deleted' && res?.applicationId != null) {
                removeApplicationFromCache(queryClient, res.applicationId);
            } else if (res?.applicationId != null) {
                refreshSingleApplicationInCache(queryClient, res.applicationId);
            }
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.DAILY_STATS, refetchType: 'all' });
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.ANALYTICS_METRICS });
        },
    });

    const unrevertMutation = useMutation({
        mutationFn: async (id) => {
            const res = await apiClient.post(`/api/notifications/${id}/unrevert`);
            return res.data;
        },
        onSuccess: (res) => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.NOTIFICATIONS });
            if (res?.applicationId != null) {
                refreshSingleApplicationInCache(queryClient, res.applicationId);
            }
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.DAILY_STATS, refetchType: 'all' });
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.ANALYTICS_METRICS });
        },
    });

    const dismissMutation = useMutation({
        mutationFn: async (id) => {
            const res = await apiClient.post(`/api/notifications/${id}/dismiss`);
            return res.data;
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.NOTIFICATIONS });
        },
    });

    const acceptMutation = useMutation({
        mutationFn: async ({ id, applicationId }) => {
            const res = await apiClient.post(`/api/notifications/${id}/accept`, { applicationId });
            return res.data;
        },
        onSuccess: (_res, variables) => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.NOTIFICATIONS });
            const appId = variables?.applicationId;
            if (appId != null) {
                const cachedApps = queryClient.getQueryData(QUERY_KEYS.APPLICATIONS);
                const existsInCache = Array.isArray(cachedApps) && cachedApps.some((a) => a.id === appId);
                if (!existsInCache) {
                    refreshSingleApplicationInCache(queryClient, appId);
                }
            }
        },
    });

    const ensureApplicationCached = useCallback((appId) => {
        if (appId == null) return;
        const cachedApps = queryClient.getQueryData(QUERY_KEYS.APPLICATIONS);
        const existsInList = Array.isArray(cachedApps) && cachedApps.some((a) => a.id === appId);
        if (!existsInList) {
            refreshSingleApplicationInCache(queryClient, appId);
        }
    }, [queryClient]);

    const revertNotification = (id) => revertMutation.mutateAsync(id);
    const unrevertNotification = (id) => unrevertMutation.mutateAsync(id);
    const dismissSuggestion = (id) => dismissMutation.mutateAsync(id);
    const acceptSuggestion = (payload) => acceptMutation.mutateAsync(payload);

    return {
        notifications,
        unreadCount,
        isLoading,
        error,
        refetch,
        markRead,
        markAllRead,
        revertNotification,
        unrevertNotification,
        dismissSuggestion,
        acceptSuggestion,
        ensureApplicationCached,
        isReverting: revertMutation.isPending,
        isUnreverting: unrevertMutation.isPending,
        isDismissing: dismissMutation.isPending,
        isAccepting: acceptMutation.isPending,
    };
}
