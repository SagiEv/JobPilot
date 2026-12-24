import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import apiClient, { getAccessToken } from '../services/apiClient';
import { QUERY_KEYS, rssFeedsQuery, rssJobsQuery } from '../queries/queryDefinitions';

export function useRss() {
    const queryClient = useQueryClient();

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
        onSuccess: () => queryClient.invalidateQueries({ queryKey: QUERY_KEYS.RSS_FEEDS })
    });

    // Update Feed
    const updateFeedMutation = useMutation({
        mutationFn: async ({ id, payload }) => {
            const { data } = await apiClient.put(`/api/rss-feeds/feeds/${id}`, payload);
            return data;
        },
        onSuccess: () => queryClient.invalidateQueries({ queryKey: QUERY_KEYS.RSS_FEEDS })
    });

    // Delete Feed
    const deleteFeedMutation = useMutation({
        mutationFn: async (id) => {
            await apiClient.delete(`/api/rss-feeds/feeds/${id}`);
        },
        onSuccess: () => queryClient.invalidateQueries({ queryKey: QUERY_KEYS.RSS_FEEDS })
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
        onError: (_err, _id, ctx) => {
            if (ctx?.previousJobs) queryClient.setQueryData(QUERY_KEYS.RSS_JOBS, ctx.previousJobs);
        },
        onSettled: () => queryClient.invalidateQueries({ queryKey: QUERY_KEYS.RSS_JOBS }),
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
        onError: (_err, _id, ctx) => {
            if (ctx?.previousJobs) queryClient.setQueryData(QUERY_KEYS.RSS_JOBS, ctx.previousJobs);
        },
        onSettled: () => queryClient.invalidateQueries({ queryKey: QUERY_KEYS.RSS_JOBS }),
    });

    const addFeed = async (url, category = 'General') => {
        if (!url) return;
        addFeedMutation.mutate({ url, category });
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

    const markRssJobSeen = (id) => {
        markRssJobSeenMutation.mutate(id);
    };

    const dismissRssJob = (id) => {
        dismissRssJobMutation.mutate(id);
    };

    return {
        feeds,
        jobs,
        feedsLoading,
        jobsLoading,
        addFeed,
        toggleFeed,
        deleteFeed,
        updateFeed,
        markRssJobSeen,
        dismissRssJob,
    };
}
