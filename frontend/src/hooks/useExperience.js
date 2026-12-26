import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import apiClient, { getAccessToken } from '../services/apiClient';
import { QUERY_KEYS, experienceQuery } from '../queries/queryDefinitions';
import { useToast } from '../components/ToastProvider';
import { getFriendlyApiError } from '../utils/inputValidation';

export function useExperience({ enabled = true } = {}) {
    const queryClient = useQueryClient();
    const { addToast } = useToast() || {};

    const { data: { projects = [] } = {}, isLoading: loading, error: queryError, refetch } = useQuery({
        ...experienceQuery,
        enabled: enabled && !!getAccessToken(),
    });

    const addProjectMutation = useMutation({
        mutationFn: async (data) => {
            const bullets = data.summary.split('\n').filter(l => l.trim());
            const { summary, ...rest } = data;
            const res = await apiClient.post('/api/experience/projects', { ...rest, bullets });
            return res.data;
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.EXPERIENCE });
        }
    });

    const updateProjectMutation = useMutation({
        mutationFn: async ({ id, updatedData }) => {
            const bullets = updatedData.summary.split('\n').filter(l => l.trim());
            const { summary, ...rest } = updatedData;
            const payload = { ...rest, bullets };
            await apiClient.put(`/api/experience/projects/${id}`, payload);
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.EXPERIENCE });
        }
    });

    const deleteProjectMutation = useMutation({
        mutationFn: async (id) => {
            await apiClient.delete(`/api/experience/projects/${id}`);
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.EXPERIENCE });
        }
    });


    const addProject = async (data) => {
        return addProjectMutation.mutateAsync(data);
    };

    const updateProject = async (id, updatedData) => {
        // Optimistic update with rollback on error
        const previous = queryClient.getQueryData(QUERY_KEYS.EXPERIENCE);
        const bullets = updatedData.summary.split('\n').filter(l => l.trim());
        const { summary, ...rest } = updatedData;
        const payload = { ...rest, bullets };
        
        queryClient.setQueryData(QUERY_KEYS.EXPERIENCE, (old) => {
            if (!old) return old;
            return {
                ...old,
                projects: old.projects.map(p => p.id === id ? { ...p, ...payload } : p)
            };
        });
        
        try {
            return await updateProjectMutation.mutateAsync({ id, updatedData });
        } catch (err) {
            if (previous !== undefined) {
                queryClient.setQueryData(QUERY_KEYS.EXPERIENCE, previous);
            }
            addToast?.(getFriendlyApiError(err, 'Failed to update project.'), 'error');
            throw err;
        }
    };

    const deleteProject = async (id) => {
        // Optimistic update with rollback on error
        const previous = queryClient.getQueryData(QUERY_KEYS.EXPERIENCE);
        queryClient.setQueryData(QUERY_KEYS.EXPERIENCE, (old) => {
            if (!old) return old;
            return {
                ...old,
                projects: old.projects.filter(p => p.id !== id)
            };
        });
        
        try {
            return await deleteProjectMutation.mutateAsync(id);
        } catch (err) {
            if (previous !== undefined) {
                queryClient.setQueryData(QUERY_KEYS.EXPERIENCE, previous);
            }
            addToast?.(getFriendlyApiError(err, 'Failed to delete project.'), 'error');
            throw err;
        }
    };


    return {
        projects,
        loading,
        error: queryError ? 'Failed to load portfolio projects.' : null,
        refetch,
        addProject,
        updateProject,
        deleteProject
    };
}