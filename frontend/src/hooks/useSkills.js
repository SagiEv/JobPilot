import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import apiClient, { getAccessToken } from '../services/apiClient';
import { QUERY_KEYS, skillsQuery } from '../queries/queryDefinitions';

export function useSkills({ enabled = true } = {}) {
    const queryClient = useQueryClient();

    const { data: skills = [], isLoading: loading, error: queryError, refetch } = useQuery({
        ...skillsQuery,
        enabled: enabled && !!getAccessToken(),
    });

    const addSkillMutation = useMutation({
        mutationFn: async ({ name, category, level }) => {
            const { data } = await apiClient.post('/api/skills', { name, category, level });
            return data;
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.SKILLS });
        }
    });

    const deleteSkillMutation = useMutation({
        mutationFn: async (id) => {
            await apiClient.delete(`/api/skills/${id}`);
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.SKILLS });
        }
    });

    const addSkill = async (name, category = 'Technical', level = 'Intermediate') => {
        if (!name.trim()) return;
        return addSkillMutation.mutateAsync({ name: name.trim(), category, level });
    };

    const deleteSkill = async (id) => {
        return deleteSkillMutation.mutateAsync(id);
    };

    return {
        skills,
        loading,
        error: queryError ? 'Failed to load skills.' : null,
        refetch,
        addSkill,
        deleteSkill,
    };
}