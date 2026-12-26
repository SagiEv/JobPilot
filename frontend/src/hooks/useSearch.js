import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import apiClient, { getAccessToken } from '../services/apiClient';
import { QUERY_KEYS, searchSettingsQuery } from '../queries/queryDefinitions';
import { useToast } from '../components/ToastProvider';
import { getFriendlyApiError } from '../utils/inputValidation';

export function useSearch() {
    const queryClient = useQueryClient();
    const { addToast } = useToast() || {};

    const { data: searchSettings = {
        id: null,
        keywords: [],
        excludeKeywords: [],
        targetSites: [],
        email: '',
        scheduleFrequency: 'Manual only',
        lastResults: []
    }, isLoading: loading } = useQuery({
        ...searchSettingsQuery,
        enabled: !!getAccessToken(),
    });

    const saveSettingsMutation = useMutation({
        mutationFn: async ({ snapshot }) => {
            const payload = {
                id: snapshot.id,
                keywords: snapshot.keywords,
                exclude_keywords: snapshot.excludeKeywords,
                email: snapshot.email,
                schedule_frequency: snapshot.scheduleFrequency,
                last_results: snapshot.lastResults
            };
            const { data } = await apiClient.put('/api/search-settings', payload);
            return data;
        },
        onSuccess: (data) => {
            // First save (INSERT) -> we get a generated id back. Ensure we cache it.
            if (data && data.id) {
                queryClient.setQueryData(QUERY_KEYS.SEARCH_SETTINGS, (old) => {
                    if (!old) return old;
                    return { ...old, id: data.id };
                });
            }
        },
        onError: (err, vars) => {
            if (vars?.previous !== undefined) {
                queryClient.setQueryData(QUERY_KEYS.SEARCH_SETTINGS, vars.previous);
            }
            addToast?.(getFriendlyApiError(err, 'Failed to save search settings.'), 'error');
        }
    });

    const addSiteMutation = useMutation({
        mutationFn: async ({ name, url }) => {
            const { data } = await apiClient.post('/api/search-settings/sites', { name, url, enabled: true });
            return data;
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.SEARCH_SETTINGS });
        }
    });

    const updateSiteMutation = useMutation({
        mutationFn: async ({ id, payload }) => {
            await apiClient.put(`/api/search-settings/sites/${id}`, payload);
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.SEARCH_SETTINGS });
        },
        onError: (err, vars) => {
            if (vars?.previous !== undefined) {
                queryClient.setQueryData(QUERY_KEYS.SEARCH_SETTINGS, vars.previous);
            }
            addToast?.(getFriendlyApiError(err, 'Failed to update career site.'), 'error');
        }
    });

    const removeSiteMutation = useMutation({
        mutationFn: async ({ id }) => {
            await apiClient.delete(`/api/search-settings/sites/${id}`);
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.SEARCH_SETTINGS });
        },
        onError: (err, vars) => {
            if (vars?.previous !== undefined) {
                queryClient.setQueryData(QUERY_KEYS.SEARCH_SETTINGS, vars.previous);
            }
            addToast?.(getFriendlyApiError(err, 'Failed to remove career site.'), 'error');
        }
    });

    const updateSettings = async (key, value) => {
        const previous = queryClient.getQueryData(QUERY_KEYS.SEARCH_SETTINGS);
        let next;
        queryClient.setQueryData(QUERY_KEYS.SEARCH_SETTINGS, (prev) => {
            if (!prev) return prev;
            next = { ...prev, [key]: value };
            return next;
        });
        if (next && key !== 'targetSites') {
            await saveSettingsMutation.mutateAsync({ snapshot: next, previous });
        }
    };

    const addTag = (type, tag) => {
        if (!tag.trim()) return;
        const key = type === 'keyword' ? 'keywords' : 'excludeKeywords';
        const previous = queryClient.getQueryData(QUERY_KEYS.SEARCH_SETTINGS);
        let next;
        queryClient.setQueryData(QUERY_KEYS.SEARCH_SETTINGS, (prev) => {
            if (!prev) return prev;
            next = { ...prev, [key]: [...prev[key], tag.trim()] };
            return next;
        });
        if (next) {
            setTimeout(() => saveSettingsMutation.mutate({ snapshot: next, previous }), 0);
        }
    };

    const removeTag = (type, index) => {
        const key = type === 'keyword' ? 'keywords' : 'excludeKeywords';
        const previous = queryClient.getQueryData(QUERY_KEYS.SEARCH_SETTINGS);
        let next;
        queryClient.setQueryData(QUERY_KEYS.SEARCH_SETTINGS, (prev) => {
            if (!prev) return prev;
            next = { ...prev, [key]: prev[key].filter((_, i) => i !== index) };
            return next;
        });
        if (next) {
            setTimeout(() => saveSettingsMutation.mutate({ snapshot: next, previous }), 0);
        }
    };

    const toggleSite = async (id) => {
        const site = searchSettings.targetSites.find(s => s.id === id);
        if (!site) return;

        const previous = queryClient.getQueryData(QUERY_KEYS.SEARCH_SETTINGS);
        const nextEnabled = !site.enabled;
        // Optimistic
        queryClient.setQueryData(QUERY_KEYS.SEARCH_SETTINGS, (prev) => {
            if (!prev) return prev;
            return {
                ...prev,
                targetSites: prev.targetSites.map(s => s.id === id ? { ...s, enabled: nextEnabled } : s)
            };
        });

        updateSiteMutation.mutate({ id, payload: { enabled: nextEnabled }, previous });
    };

    const bulkToggleSites = async (ids, enabled) => {
        if (!Array.isArray(ids) || ids.length === 0) return;
        const idSet = new Set(ids);
        const previous = queryClient.getQueryData(QUERY_KEYS.SEARCH_SETTINGS);

        queryClient.setQueryData(QUERY_KEYS.SEARCH_SETTINGS, (prev) => {
            if (!prev) return prev;
            return {
                ...prev,
                targetSites: prev.targetSites.map((s) => (idSet.has(s.id) ? { ...s, enabled } : s)),
            };
        });

        const results = await Promise.allSettled(
            ids.map((id) => apiClient.put(`/api/search-settings/sites/${id}`, { enabled }))
        );
        const failed = results.filter((r) => r.status === 'rejected').length;
        const succeeded = results.length - failed;

        if (failed > 0) {
            if (previous !== undefined && succeeded === 0) {
                queryClient.setQueryData(QUERY_KEYS.SEARCH_SETTINGS, previous);
            }
            addToast?.(
                succeeded > 0
                    ? `${enabled ? 'Enabled' : 'Disabled'} ${succeeded} site${succeeded === 1 ? '' : 's'} (${failed} failed).`
                    : `Failed to ${enabled ? 'enable' : 'disable'} career sites.`,
                succeeded > 0 ? 'warn' : 'error'
            );
        } else if (succeeded > 0) {
            addToast?.(`${enabled ? 'Enabled' : 'Disabled'} ${succeeded} career site${succeeded === 1 ? '' : 's'}`, 'success');
        }

        queryClient.invalidateQueries({ queryKey: QUERY_KEYS.SEARCH_SETTINGS });
    };

    const addSite = async (name, url) => {
        if (!name || !url) return;
        return addSiteMutation.mutateAsync({ name, url });
    };

    const removeSite = async (id) => {
        const previous = queryClient.getQueryData(QUERY_KEYS.SEARCH_SETTINGS);
        // Optimistic
        queryClient.setQueryData(QUERY_KEYS.SEARCH_SETTINGS, (prev) => {
            if (!prev) return prev;
            return {
                ...prev,
                targetSites: prev.targetSites.filter(s => s.id !== id)
            };
        });
        removeSiteMutation.mutate({ id, previous });
    };

    const updateSite = async (id, name, url) => {
        const previous = queryClient.getQueryData(QUERY_KEYS.SEARCH_SETTINGS);
        // Optimistic
        queryClient.setQueryData(QUERY_KEYS.SEARCH_SETTINGS, (prev) => {
            if (!prev) return prev;
            return {
                ...prev,
                targetSites: prev.targetSites.map(s => s.id === id ? { ...s, name, url } : s)
            };
        });
        updateSiteMutation.mutate({ id, payload: { name, url }, previous });
    };

    const clearResults = () => {
        const previous = queryClient.getQueryData(QUERY_KEYS.SEARCH_SETTINGS);
        let next;
        queryClient.setQueryData(QUERY_KEYS.SEARCH_SETTINGS, (prev) => {
            if (!prev) return prev;
            next = { ...prev, lastResults: [] };
            return next;
        });
        if (next) {
            setTimeout(() => saveSettingsMutation.mutate({ snapshot: next, previous }), 0);
        }
    };

    const [searchProgress, setSearchProgress] = useState(null);

    const runSearchMutation = useMutation({
        mutationFn: async () => {
            setSearchProgress(null);
            const { data } = await apiClient.post('/api/search-settings/run-search');

            // Backward-compatible: if backend returned a synchronous summary directly
            if (!data?.jobId) {
                return data;
            }

            const pollIntervalMs = 2000;
            const maxAttempts = 150; // 5 minutes ceiling
            for (let attempt = 0; attempt < maxAttempts; attempt++) {
                await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
                const { data: job } = await apiClient.get(`/api/search-settings/run-search/${data.jobId}`);

                if (job?.progress) {
                    setSearchProgress(job.progress);
                }

                if (job?.status === 'completed') {
                    return job.result_data || { totalFound: 0, sitesScraped: 0 };
                }
                if (job?.status === 'failed') {
                    throw new Error(job.error_message || 'Search failed');
                }
            }

            throw new Error('Search timed out. Check back in a moment for newly scraped matches.');
        },
        onSettled: () => {
            setSearchProgress(null);
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.SEARCH_SETTINGS });
            queryClient.invalidateQueries({ queryKey: ['scrapedJobs'] });
        }
    });

    const runSearch = async () => {
        return runSearchMutation.mutateAsync();
    };

    return { 
        loading, 
        searchSettings, 
        updateSettings, 
        addTag, 
        removeTag, 
        addSite, 
        removeSite, 
        updateSite, 
        toggleSite, 
        bulkToggleSites,
        clearResults,
        runSearch,
        searchProgress,
        isSearching: runSearchMutation.isPending
    };
}