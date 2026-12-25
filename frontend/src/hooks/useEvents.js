import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import apiClient, { getAccessToken } from '../services/apiClient';
import { QUERY_KEYS, eventsQuery } from '../queries/queryDefinitions';

export function useEvents() {
    const queryClient = useQueryClient();

    const { data: events = [], isLoading: loading, refetch } = useQuery({
        ...eventsQuery,
        enabled: !!getAccessToken(),
    });

    const addEventMutation = useMutation({
        mutationFn: async (newEvent) => {
            const { data } = await apiClient.post('/api/events', newEvent);
            return data;
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.EVENTS });
        }
    });

    const updateEventMutation = useMutation({
        mutationFn: async ({ id, updatedEvent }) => {
            const { data } = await apiClient.put(`/api/events/${id}`, updatedEvent);
            return data;
        },
        onSuccess: (updated) => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.EVENTS });
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.ANALYTICS_METRICS });
            if (updated?.application_id) {
                queryClient.invalidateQueries({ queryKey: QUERY_KEYS.APPLICATION_HISTORY(updated.application_id) });
            }
        }
    });

    const deleteEventMutation = useMutation({
        mutationFn: async (id) => {
            await apiClient.delete(`/api/events/${id}`);
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.EVENTS });
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.ANALYTICS_METRICS });
        }
    });

    const addEvent = async (newEvent) => {
        return addEventMutation.mutateAsync(newEvent);
    };

    const updateEvent = async (id, updatedEvent) => {
        return updateEventMutation.mutateAsync({ id, updatedEvent });
    };

    const deleteEvent = async (id) => {
        return deleteEventMutation.mutateAsync(id);
    };

    return {
        events,
        loading,
        addEvent,
        updateEvent,
        deleteEvent,
        refetch
    };
}
