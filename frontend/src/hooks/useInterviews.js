import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import apiClient, { getAccessToken } from '../services/apiClient';
import { useToast } from '../components/ToastProvider';
import { useAiHealth } from '../components/AiHealthProvider';
import { QUERY_KEYS, interviewsQuery, aiReportsQuery } from '../queries/queryDefinitions';
import { normalizeLineArray } from '../utils/textNormalizer';
import { getFriendlyApiError } from '../utils/inputValidation';

export function useInterviews({ includeReports = false } = {}) {
    const queryClient = useQueryClient();
    const { addToast } = useToast() || {};
    const { reportAiError, reportAiSuccessMeta } = useAiHealth();

    const { data: interviews = [], isLoading: loading } = useQuery({
        ...interviewsQuery,
        enabled: !!getAccessToken(),
    });

    const addInterviewMutation = useMutation({
        mutationFn: async (interview) => {
            const { data } = await apiClient.post('/api/interviews', interview);
            return data;
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.INTERVIEWS });
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.APPLICATION_HISTORY() });
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.ANALYTICS_METRICS });
            addToast?.('Interview insight saved', 'success');
        },
        onError: (err) => {
            addToast?.(`Failed to save insight: ${getFriendlyApiError(err, 'Please try again.')}`, 'error');
        }
    });

    const updateInterviewMutation = useMutation({
        mutationFn: async ({ id, interview }) => {
            const { data } = await apiClient.put(`/api/interviews/${id}`, interview);
            return data;
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.INTERVIEWS });
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.APPLICATION_HISTORY() });
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.ANALYTICS_METRICS });
            addToast?.('Interview insight updated', 'success');
        },
        onError: (err) => {
            addToast?.(`Failed to update insight: ${getFriendlyApiError(err, 'Please try again.')}`, 'error');
        }
    });

    const deleteInterviewMutation = useMutation({
        mutationFn: async (id) => {
            await apiClient.delete(`/api/interviews/${id}`);
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.INTERVIEWS });
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.APPLICATION_HISTORY() });
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.ANALYTICS_METRICS });
            addToast?.('Interview insight deleted', 'info');
        },
        onError: (err) => {
            addToast?.(`Failed to delete insight: ${getFriendlyApiError(err, 'Please try again.')}`, 'error');
        }
    });

    const { data: aiReports = [], isLoading: loadingReports } = useQuery({
        ...aiReportsQuery,
        enabled: includeReports && !!getAccessToken(),
    });

    const generateAiReportMutation = useMutation({
        mutationFn: async () => {
            const { data } = await apiClient.post('/api/interviews/analyze');
            return data;
        },
        onSuccess: (data) => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.AI_REPORTS });
            if (data?.ai_meta) {
                reportAiSuccessMeta(data.ai_meta);
            }
        },
        onError: (err) => {
            reportAiError(err);
        }
    });

    const generateAiReport = async () => {
        return generateAiReportMutation.mutateAsync();
    };

    const normalizeDecision = (val) => (val === 'passed' || val === 'failed' ? val : null);
    const normalizeStage = (val) => (typeof val === 'string' ? (val.trim() || null) : (val ?? null));

    const addInterview = async (newInt) => {
        const interview = {
            ...newInt, // Spread first so it provides the company and date
            application_id: newInt.application_id ? Number(newInt.application_id) : null,
            stage: normalizeStage(newInt.stage),
            decision: normalizeDecision(newInt.decision),
            // Then define the arrays so they override the strings in newInt
            keep: normalizeLineArray(newInt.keep),
            improve: normalizeLineArray(newInt.improve)
        };
        return addInterviewMutation.mutateAsync(interview);
    };

    const updateInterview = async (id, updatedInt) => {
        const interview = { ...updatedInt };
        if (Object.prototype.hasOwnProperty.call(updatedInt, 'application_id')) {
            interview.application_id = updatedInt.application_id ? Number(updatedInt.application_id) : null;
        }
        if (Object.prototype.hasOwnProperty.call(updatedInt, 'stage')) {
            interview.stage = normalizeStage(updatedInt.stage);
        }
        if (Object.prototype.hasOwnProperty.call(updatedInt, 'decision')) {
            interview.decision = normalizeDecision(updatedInt.decision);
        }
        if (Object.prototype.hasOwnProperty.call(updatedInt, 'keep')) {
            interview.keep = normalizeLineArray(updatedInt.keep);
        }
        if (Object.prototype.hasOwnProperty.call(updatedInt, 'improve')) {
            interview.improve = normalizeLineArray(updatedInt.improve);
        }
        return updateInterviewMutation.mutateAsync({ id, interview });
    };

    const deleteInterview = async (id) => {
        return deleteInterviewMutation.mutateAsync(id);
    };

    return { 
        interviews, 
        loading, 
        addInterview, 
        updateInterview, 
        deleteInterview,
        aiReports,
        loadingReports,
        generateAiReport,
        isGeneratingReport: generateAiReportMutation.isPending
    };
}