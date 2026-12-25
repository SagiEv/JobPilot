import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import apiClient, { getAccessToken } from '../services/apiClient';
import { useToast } from '../components/ToastProvider';
import { normalizeMultilineText } from '../utils/textNormalizer';
import { getFriendlyApiError } from '../utils/inputValidation';

export function useApplicationHistory(applicationId, { enabled = true } = {}) {
    const queryClient = useQueryClient();
    const { addToast } = useToast() || {};

    const { data: history = [], isLoading } = useQuery({
        enabled: Boolean(enabled) && !!getAccessToken() && !!applicationId,
        queryKey: ['applicationHistory', applicationId],
        queryFn: async () => {
            const { data } = await apiClient.get(`/api/applications/${applicationId}/history`);
            return data || [];
        }
    });

    const addNoteMutation = useMutation({
        mutationFn: async ({ notes, withWho }) => {
            await apiClient.post(`/api/applications/${applicationId}/history/note`, {
                notes: normalizeMultilineText(notes),
                with_who: withWho?.trim() || ''
            });
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['applicationHistory', applicationId] });
            addToast?.('Note added to activity log', 'success');
        },
        onError: (err) => {
            addToast?.(`Failed to add note: ${getFriendlyApiError(err, 'Please try again.')}`, 'error');
        }
    });

    const addNote = async (notes, withWho) => {
        return addNoteMutation.mutateAsync({ notes, withWho });
    };

    return { history, isLoading, addNote };
}
