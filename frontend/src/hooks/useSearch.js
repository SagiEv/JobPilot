import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import apiClient, { getAccessToken } from '../services/apiClient';

export function useSearch() {
    const queryClient = useQueryClient();

    const { data: searchSettings = {
        id: null,
        keywords: [],
        excludeKeywords: [],
        targetSites: [],
        email: '',
        scheduleFrequency: 'Manual only',
        lastResults: []
    }, isLoading: loading } = useQuery({
        enabled: !!getAccessToken(),
        queryKey: ['searchSettings'],
        queryFn: async () => {
            const [settingsRes, sitesRes] = await Promise.all([
                apiClient.get('/api/search-settings'),
                apiClient.get('/api/search-settings/sites')
            ]);

            return {
                ...(settingsRes.data && Object.keys(settingsRes.data).length > 0 ? {
                    id: settingsRes.data.id,
                    keywords: settingsRes.data.keywords || [],
                    excludeKeywords: settingsRes.data.exclude_keywords || [],
                    email: settingsRes.data.email || '',
                    scheduleFrequency: settingsRes.data.schedule_frequency || 'Manual only',
                    lastResults: settingsRes.data.last_results || []
                } : {
                    id: null,
                    keywords: [],
                    excludeKeywords: [],
                    email: '',
                    scheduleFrequency: 'Manual only',
                    lastResults: []
                }),
                targetSites: [...(sitesRes.data || [])].sort((a, b) => (a.id || 0) - (b.id || 0))
            };
        }
    });

    const saveSettingsMutation = useMutation({
        mutationFn: async (snapshot) => {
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
                queryClient.setQueryData(['searchSettings'], (old) => {
                    if (!old) return old;
                    return { ...old, id: data.id };
                });
            }
        }
    });

    const addSiteMutation = useMutation({
        mutationFn: async ({ name, url }) => {
            const { data } = await apiClient.post('/api/search-settings/sites', { name, url, enabled: true });
            return data;
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['searchSettings'] });
        }
    });

    const updateSiteMutation = useMutation({
        mutationFn: async ({ id, payload }) => {
            await apiClient.put(`/api/search-settings/sites/${id}`, payload);
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['searchSettings'] });
        }
    });

    const removeSiteMutation = useMutation({
        mutationFn: async (id) => {
            await apiClient.delete(`/api/search-settings/sites/${id}`);
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['searchSettings'] });
        }
    });

    const updateSettings = async (key, value) => {
        let next;
        queryClient.setQueryData(['searchSettings'], (prev) => {
            if (!prev) return prev;
            next = { ...prev, [key]: value };
            return next;
        });
        if (next && key !== 'targetSites') {
            await saveSettingsMutation.mutateAsync(next);
        }
    };

    const addTag = (type, tag) => {
        if (!tag.trim()) return;
        const key = type === 'keyword' ? 'keywords' : 'excludeKeywords';
        let next;
        queryClient.setQueryData(['searchSettings'], (prev) => {
            if (!prev) return prev;
            next = { ...prev, [key]: [...prev[key], tag.trim()] };
            return next;
        });
        if (next) {
            setTimeout(() => saveSettingsMutation.mutate(next), 0);
        }
    };

    const removeTag = (type, index) => {
        const key = type === 'keyword' ? 'keywords' : 'excludeKeywords';
        let next;
        queryClient.setQueryData(['searchSettings'], (prev) => {
            if (!prev) return prev;
            next = { ...prev, [key]: prev[key].filter((_, i) => i !== index) };
            return next;
        });
        if (next) {
            setTimeout(() => saveSettingsMutation.mutate(next), 0);
        }
    };

    const toggleSite = async (id) => {
        const site = searchSettings.targetSites.find(s => s.id === id);
        if (!site) return;

        const nextEnabled = !site.enabled;
        // Optimistic
        queryClient.setQueryData(['searchSettings'], (prev) => {
            if (!prev) return prev;
            return {
                ...prev,
                targetSites: prev.targetSites.map(s => s.id === id ? { ...s, enabled: nextEnabled } : s)
            };
        });

        updateSiteMutation.mutate({ id, payload: { enabled: nextEnabled } });
    };

    const addSite = async (name, url) => {
        if (!name || !url) return;
        return addSiteMutation.mutateAsync({ name, url });
    };

    const removeSite = async (id) => {
        // Optimistic
        queryClient.setQueryData(['searchSettings'], (prev) => {
            if (!prev) return prev;
            return {
                ...prev,
                targetSites: prev.targetSites.filter(s => s.id !== id)
            };
        });
        removeSiteMutation.mutate(id);
    };

    const updateSite = async (id, name, url) => {
        // Optimistic
        queryClient.setQueryData(['searchSettings'], (prev) => {
            if (!prev) return prev;
            return {
                ...prev,
                targetSites: prev.targetSites.map(s => s.id === id ? { ...s, name, url } : s)
            };
        });
        updateSiteMutation.mutate({ id, payload: { name, url } });
    };

    const clearResults = () => {
        let next;
        queryClient.setQueryData(['searchSettings'], (prev) => {
            if (!prev) return prev;
            next = { ...prev, lastResults: [] };
            return next;
        });
        if (next) {
            setTimeout(() => saveSettingsMutation.mutate(next), 0);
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
            queryClient.invalidateQueries({ queryKey: ['searchSettings'] });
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
        clearResults,
        runSearch,
        searchProgress,
        isSearching: runSearchMutation.isPending
    };
}