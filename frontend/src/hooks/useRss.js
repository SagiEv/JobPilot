import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import apiClient, { getAccessToken } from '../services/apiClient';
import { QUERY_KEYS, rssFeedsQuery, rssJobsQuery } from '../queries/queryDefinitions';
import { useToast } from '../components/ToastProvider';
import { getFriendlyApiError } from '../utils/inputValidation';

export function useRss() {
    const queryClient = useQueryClient();
    const { addToast } = useToast() || {};

    // Fetch Feeds
    const { data: feeds = [], isLoading: feedsLoading } = useQuery({
        ...rssFeedsQuery,
        enabled: !!getAccessToken(),
    });

    // Fetch Jobs
    const { data: jobs = [], isLoading: jobsLoading } = useQuery({
        ...rssJobsQuery,
        enabled: !!getAccessToken(),
    });

    // Add Feed
    const addFeedMutation = useMutation({
        mutationFn: async ({ url, category }) => {
            const { data } = await apiClient.post('/api/rss-feeds/feeds', { url, category, enabled: true });
            return data;
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.RSS_FEEDS });
            // Initial non-blocking poll on server populates telemetry/jobs shortly after creation
            setTimeout(() => {
                queryClient.invalidateQueries({ queryKey: QUERY_KEYS.RSS_FEEDS });
                queryClient.invalidateQueries({ queryKey: QUERY_KEYS.RSS_JOBS });
            }, 3000);
        },
    });

    // Update Feed
    const updateFeedMutation = useMutation({
        mutationFn: async ({ id, payload }) => {
            const { data } = await apiClient.put(`/api/rss-feeds/feeds/${id}`, payload);
            return data;
        },
        onSuccess: () => queryClient.invalidateQueries({ queryKey: QUERY_KEYS.RSS_FEEDS }),
    });

    // Delete Feed
    const deleteFeedMutation = useMutation({
        mutationFn: async (id) => {
            await apiClient.delete(`/api/rss-feeds/feeds/${id}`);
        },
        onSuccess: () => queryClient.invalidateQueries({ queryKey: QUERY_KEYS.RSS_FEEDS }),
    });

    // Manual Poll Now
    const pollFeedsMutation = useMutation({
        mutationFn: async () => {
            const { data } = await apiClient.post('/api/rss-feeds/poll');
            return data;
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.RSS_FEEDS });
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.RSS_JOBS });
        },
    });

    const markRssJobSeenMutation = useMutation({
        mutationFn: async (id) => {
            const { data } = await apiClient.patch(`/api/rss-feeds/jobs/${id}`, { seen: true });
            return data;
        },
        onMutate: async (id) => {
            await queryClient.cancelQueries({ queryKey: QUERY_KEYS.RSS_JOBS });
            const previousJobs = queryClient.getQueryData(QUERY_KEYS.RSS_JOBS);
            queryClient.setQueryData(QUERY_KEYS.RSS_JOBS, (old) =>
                old ? old.map((job) => (job.id === id ? { ...job, seen: true } : job)) : old
            );
            return { previousJobs };
        },
        onSuccess: (updated, id) => {
            if (updated && typeof updated === 'object') {
                queryClient.setQueryData(QUERY_KEYS.RSS_JOBS, (old) =>
                    old ? old.map((job) => (job.id === id ? { ...job, ...updated } : job)) : old
                );
            }
        },
        onError: (err, _id, ctx) => {
            if (ctx?.previousJobs) queryClient.setQueryData(QUERY_KEYS.RSS_JOBS, ctx.previousJobs);
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.RSS_JOBS });
            addToast?.(getFriendlyApiError(err, 'Failed to update job status.'), 'error');
        },
    });

    const toggleRssJobBookmarkMutation = useMutation({
        mutationFn: async ({ id, bookmarked }) => {
            const { data } = await apiClient.patch(`/api/rss-feeds/jobs/${id}`, { bookmarked });
            return data;
        },
        onMutate: async ({ id, bookmarked }) => {
            await queryClient.cancelQueries({ queryKey: QUERY_KEYS.RSS_JOBS });
            const previousJobs = queryClient.getQueryData(QUERY_KEYS.RSS_JOBS);
            queryClient.setQueryData(QUERY_KEYS.RSS_JOBS, (old) =>
                old ? old.map((job) => (job.id === id ? { ...job, bookmarked } : job)) : old
            );
            return { previousJobs };
        },
        onSuccess: (updated, { id }) => {
            if (updated && typeof updated === 'object') {
                queryClient.setQueryData(QUERY_KEYS.RSS_JOBS, (old) =>
                    old ? old.map((job) => (job.id === id ? { ...job, ...updated } : job)) : old
                );
            }
        },
        onError: (err, _vars, ctx) => {
            if (ctx?.previousJobs) queryClient.setQueryData(QUERY_KEYS.RSS_JOBS, ctx.previousJobs);
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.RSS_JOBS });
            addToast?.(getFriendlyApiError(err, 'Failed to update bookmark.'), 'error');
        },
    });

    const dismissRssJobMutation = useMutation({
        mutationFn: async (id) => {
            await apiClient.delete(`/api/rss-feeds/jobs/${id}`);
        },
        onMutate: async (id) => {
            await queryClient.cancelQueries({ queryKey: QUERY_KEYS.RSS_JOBS });
            const previousJobs = queryClient.getQueryData(QUERY_KEYS.RSS_JOBS);
            queryClient.setQueryData(QUERY_KEYS.RSS_JOBS, (old) =>
                old ? old.filter((job) => job.id !== id) : old
            );
            return { previousJobs };
        },
        onError: (err, _id, ctx) => {
            if (ctx?.previousJobs) queryClient.setQueryData(QUERY_KEYS.RSS_JOBS, ctx.previousJobs);
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.RSS_JOBS });
            addToast?.(getFriendlyApiError(err, 'Failed to dismiss job.'), 'error');
        },
    });

    const addFeed = async (url, category = 'General') => {
        if (!url) return;
        return addFeedMutation.mutateAsync({ url, category });
    };

    const toggleFeed = async (id, currentStatus) => {
        updateFeedMutation.mutate({ id, payload: { enabled: !currentStatus } });
    };

    const deleteFeed = async (id) => {
        deleteFeedMutation.mutate(id);
    };

    const updateFeed = async (id, url, category) => {
        updateFeedMutation.mutate({ id, payload: { url, category } });
    };

    const pollFeeds = async () => {
        return pollFeedsMutation.mutateAsync();
    };

    const markRssJobSeen = (id) => {
        markRssJobSeenMutation.mutate(id);
    };

    const toggleRssJobBookmark = (id, currentBookmarked) => {
        toggleRssJobBookmarkMutation.mutate({ id, bookmarked: !currentBookmarked });
    };

    const dismissRssJob = (id) => {
        dismissRssJobMutation.mutate(id);
    };

    return {
        feeds,
        jobs,
        feedsLoading,
        jobsLoading,
        isPolling: pollFeedsMutation.isPending,
        addFeed,
        toggleFeed,
        deleteFeed,
        updateFeed,
        pollFeeds,
        markRssJobSeen,
        toggleRssJobBookmark,
        dismissRssJob,
    };
}
