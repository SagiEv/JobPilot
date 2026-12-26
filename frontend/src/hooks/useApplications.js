import { useState, useMemo, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import apiClient, { getAccessToken } from '../services/apiClient';
import { uploadCSV } from '../services/dataService';
import { useToast } from '../components/ToastProvider';
import { isActiveStatus, isArchivedStatus } from '../utils/helpers';
import { normalizeMultilineText } from '../utils/textNormalizer';
import { applyColumnMappingToRows } from '../utils/csvApplicationMapper';
import { detectCsvDuplicates, buildMergeOverwritePatch } from '../utils/csvDuplicateDetector';
import { getFriendlyApiError } from '../utils/inputValidation';
import { getUserScopedKey } from '../utils/userScopedStorage';
import {
    QUERY_KEYS,
    applicationsQuery,
    fromDbApplication as fromDb,
    upsertApplicationInCache,
    removeApplicationFromCache,
} from '../queries/queryDefinitions';

export { fromDb };
export const fetchApplications = applicationsQuery.queryFn;

const toDb = (app) => {
    const data = {
        company: app.COMPANY || '',
        role_id: app.ROLE_ID || '',
        date: app.DATE || null,
        status: app.STATUS || '',
        stage: app.STAGE || '',
        location: app.LOCATION || '',
        info: normalizeMultilineText(app.INFO || ''),
        referal: app.REFERAL || '',
        link: app.LINK || '',
        cv_file: app.CV_FILE || '',
        rejection_reason: normalizeMultilineText(app.REJECTION_REASON || ''),
        automatic_rejection: app.AUTOMATIC_REJECTION || false
    };
    if (typeof app.id === 'number') data.id = app.id;
    return data;
};

export function useApplications() {
    const queryClient = useQueryClient();
    const { addToast } = useToast() || {};
    const [isUploadingCsv, setIsUploadingCsv] = useState(false);
    const [conflict, setConflict] = useState(null);
    const [pendingCsvImport, setPendingCsvImport] = useState(null);
    const [pendingCsvConflict, setPendingCsvConflict] = useState(null);
    const [dismissedGhostings, setDismissedGhostings] = useState(() => {
        try {
            return JSON.parse(localStorage.getItem(getUserScopedKey('dismissedGhostings')) || '{}');
        } catch {
            return {};
        }
    });

    const dismissGhosting = (appId) => {
        setDismissedGhostings(prev => {
            const next = { ...prev, [appId]: true };
            localStorage.setItem(getUserScopedKey('dismissedGhostings'), JSON.stringify(next));
            return next;
        });
        addToast?.('Reminder dismissed for this application', 'info');
    };

    const { data: applications = [], isLoading: loading, error: queryError, refetch } = useQuery({
        ...applicationsQuery,
        enabled: !!getAccessToken(),
    });

    const updateApplicationMutation = useMutation({
        mutationFn: async ({ id, newStatus, newStage, date, eventDate, rejectionReason, automaticRejection, conflictResolution, notes, withWho }) => {
            const payload = {};
            if (newStatus !== undefined) payload.status = newStatus;
            if (newStage !== undefined) payload.stage = newStage;
            if (date) payload.date = date;
            if (eventDate) payload.event_date = eventDate;
            if (rejectionReason !== undefined) payload.rejection_reason = normalizeMultilineText(rejectionReason);
            if (automaticRejection !== undefined) payload.automatic_rejection = automaticRejection;
            if (conflictResolution !== undefined) payload.conflict_resolution = conflictResolution;
            if (notes !== undefined) payload.notes = normalizeMultilineText(notes);
            if (withWho !== undefined) payload.with_who = withWho;
            const { data } = await apiClient.put(`/api/applications/${id}`, payload);
            return data;
        },
        onMutate: async (newApp) => {
            await queryClient.cancelQueries({ queryKey: QUERY_KEYS.APPLICATIONS });
            await queryClient.cancelQueries({ queryKey: QUERY_KEYS.DAILY_STATS });
            const previousApps = queryClient.getQueryData(QUERY_KEYS.APPLICATIONS);
            queryClient.setQueryData(QUERY_KEYS.APPLICATIONS, (old) => 
                old?.map(app => app.id === newApp.id ? { 
                    ...app, 
                    ...(newApp.newStatus !== undefined && !newApp.eventDate ? { STATUS: newApp.newStatus } : {}),
                    ...(newApp.newStage !== undefined && !newApp.eventDate ? { STAGE: newApp.newStage } : {})
                } : app)
            );
            return { previousApps };
        },
        onSuccess: (updatedApp, variables, context) => {
            const prevApp = context?.previousApps?.find(a => a.id === variables.id);
            const company = updatedApp?.company || prevApp?.COMPANY || 'Application';
            const finalStatus = updatedApp?.status || variables.newStatus;
            const finalStage = updatedApp?.stage ?? variables.newStage;
            const statusLower = (finalStatus || '').toLowerCase();

            queryClient.setQueryData(QUERY_KEYS.APPLICATIONS, (old) => 
                old?.map(app => app.id === variables.id ? { 
                    ...app, 
                    STATUS: updatedApp.status, 
                    STAGE: updatedApp.stage,
                    DATE: updatedApp.date,
                    LAST_ACTIVITY_DATE: updatedApp.last_activity_date || app.LAST_ACTIVITY_DATE,
                    LAST_STATUS_DATE: updatedApp.last_status_date || app.LAST_STATUS_DATE,
                    REJECTION_REASON: updatedApp.rejection_reason,
                    AUTOMATIC_REJECTION: updatedApp.automatic_rejection ?? app.AUTOMATIC_REJECTION
                } : app)
            );

            const wasAlreadyRejected = (prevApp?.STATUS || '').toLowerCase() === 'rejected';
            if (wasAlreadyRejected && statusLower === 'rejected' && (variables.rejectionReason !== undefined || variables.automaticRejection !== undefined)) {
                addToast?.(`Updated rejection details for ${company}`, 'success');
            } else if (statusLower === 'rejected' || statusLower === 'ignored' || statusLower === 'withdrawn') {
                addToast?.(`Marked ${company} as ${finalStatus}`, 'info');
            } else if (prevApp && prevApp.STATUS === finalStatus && finalStage && prevApp.STAGE !== finalStage) {
                addToast?.(`Updated ${company} stage to ${finalStage}`, 'success');
            } else if (finalStatus && finalStage && statusLower === 'interviewing') {
                addToast?.(`Updated ${company} to ${finalStatus} (${finalStage})`, 'success');
            } else if (finalStatus) {
                addToast?.(`Updated ${company} status to ${finalStatus}`, 'success');
            } else {
                addToast?.(`Updated ${company}`, 'success');
            }
        },
        onError: (err, newApp, context) => {
            if (context?.previousApps) {
                queryClient.setQueryData(QUERY_KEYS.APPLICATIONS, context.previousApps);
            }
            if (err.response?.data?.code === 'CONFLICTING_EVENT') {
                setConflict({
                    appId: newApp.id,
                    newStatus: newApp.newStatus,
                    newStage: newApp.newStage,
                    eventDate: newApp.eventDate,
                    rejectionReason: newApp.rejectionReason,
                    automaticRejection: newApp.automaticRejection,
                    notes: newApp.notes,
                    withWho: newApp.withWho,
                    conflictData: err.response.data.conflictData
                });
            } else {
                addToast?.(`Failed to update application: ${getFriendlyApiError(err, 'Please try again.')}`, 'error');
            }
        },
        onSettled: (data, error, variables) => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.APPLICATIONS });
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.DAILY_STATS, refetchType: 'all' });
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.ANALYTICS_METRICS });
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.APPLICATION_HISTORY(variables.id) });
        }
    });

    const addApplicationMutation = useMutation({
        mutationFn: async (newApp) => {
            const dbData = toDb(newApp);
            const { data } = await apiClient.post('/api/applications', dbData);
            return data;
        },
        onSuccess: (createdApp, newApp) => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.APPLICATIONS });
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.DAILY_STATS, refetchType: 'all' });
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.ANALYTICS_METRICS });
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.NOTIFICATIONS });
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.NOTIFICATIONS_UNREAD });
            const company = createdApp?.company || newApp?.COMPANY || 'Application';
            addToast?.(`Added application for ${company}`, 'success');
        }
    });

    const bulkAddMutation = useMutation({
        mutationFn: async (payload) => {
            const body = Array.isArray(payload)
                ? { applications: payload }
                : {
                    applications: payload?.applications || [],
                    updates: payload?.updates || [],
                };
            const { data } = await apiClient.post('/api/applications/bulk', body);
            return data;
        },
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.APPLICATIONS });
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.DAILY_STATS, refetchType: 'all' });
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.ANALYTICS_METRICS });
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.NOTIFICATIONS });
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.NOTIFICATIONS_UNREAD });
        }
    });

    const updateApplicationDetailsMutation = useMutation({
        mutationFn: async ({ id, fields }) => {
            const payload = {};
            if (fields.company !== undefined) payload.company = fields.company;
            if (fields.role_id !== undefined) payload.role_id = fields.role_id;
            if (fields.location !== undefined) payload.location = fields.location;
            if (fields.link !== undefined) payload.link = fields.link;
            if (fields.referal !== undefined) payload.referal = fields.referal;
            if (fields.cv_file !== undefined) payload.cv_file = fields.cv_file;
            if (fields.info !== undefined) payload.info = normalizeMultilineText(fields.info);
            const { data } = await apiClient.put(`/api/applications/${id}`, payload);
            return data;
        },
        onSuccess: (updatedRow, variables) => {
            if (updatedRow) {
                upsertApplicationInCache(queryClient, fromDb(updatedRow));
            }
            const company = updatedRow?.company || variables?.fields?.company || 'Application';
            addToast?.(`Updated details for ${company}`, 'success');
        },
        onError: (err) => {
            addToast?.(`Failed to update details: ${getFriendlyApiError(err, 'Please try again.')}`, 'error');
        },
        onSettled: (_data, _error, variables) => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.APPLICATIONS });
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.APPLICATION_DETAIL(variables.id) });
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.ANALYTICS_METRICS });
        }
    });

    const deleteApplicationMutation = useMutation({
        mutationFn: async (id) => {
            await apiClient.delete(`/api/applications/${id}`);
            return id;
        },
        onMutate: async (id) => {
            await queryClient.cancelQueries({ queryKey: QUERY_KEYS.APPLICATIONS });
            await queryClient.cancelQueries({ queryKey: QUERY_KEYS.DAILY_STATS });
            const previousApps = queryClient.getQueryData(QUERY_KEYS.APPLICATIONS);
            const targetApp = previousApps?.find((a) => a.id === id);
            removeApplicationFromCache(queryClient, id);
            return { previousApps, targetCompany: targetApp?.COMPANY || 'Application' };
        },
        onSuccess: (_id, _vars, context) => {
            addToast?.(`Deleted application for ${context?.targetCompany || 'Application'}`, 'info');
        },
        onError: (err, _id, context) => {
            if (context?.previousApps) {
                queryClient.setQueryData(QUERY_KEYS.APPLICATIONS, context.previousApps);
            }
            addToast?.(`Failed to delete application: ${getFriendlyApiError(err, 'Please try again.')}`, 'error');
        },
        onSettled: () => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.APPLICATIONS });
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.DAILY_STATS, refetchType: 'all' });
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.ANALYTICS_METRICS });
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.NOTIFICATIONS });
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.NOTIFICATIONS_UNREAD });
        }
    });

    const reanalyzeFitMutation = useMutation({
        mutationFn: async (id) => {
            const { data } = await apiClient.post(`/api/applications/${id}/analyze-fit`);
            return data;
        },
        onSuccess: (updatedRow) => {
            if (updatedRow) {
                upsertApplicationInCache(queryClient, fromDb(updatedRow));
            }
            if (updatedRow?.ai_status === 'completed') {
                addToast?.('Role-Fit analysis refreshed.', 'success');
            } else if (updatedRow?.ai_status === 'failed') {
                addToast?.(
                    `Profile match refreshed; AI breakdown unavailable (${updatedRow.ai_error || 'provider error'}).`,
                    'warn'
                );
            } else {
                addToast?.('Profile match estimate refreshed (add an AI key in Settings for AI breakdown).', 'info');
            }
        },
        onError: (err) => {
            addToast?.(`Failed to analyze Role-Fit: ${getFriendlyApiError(err, 'Please try again.')}`, 'error');
        },
        onSettled: (_data, _error, id) => {
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.APPLICATIONS });
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.APPLICATION_DETAIL(id) });
            queryClient.invalidateQueries({ queryKey: QUERY_KEYS.ANALYTICS_METRICS });
        }
    });

    const updateApplication = async (id, newStatus, newStage, customDate = null, rejectionReason = undefined, automaticRejection = undefined, notes = undefined, withWho = undefined) => {
        updateApplicationMutation.mutate({ 
            id, 
            newStatus, 
            newStage, 
            eventDate: customDate || undefined,
            rejectionReason,
            automaticRejection,
            notes,
            withWho
        });
    };

    const handleConflictResolution = (resolution) => {
        if (!conflict) return;
        if (resolution === 'abort') {
            setConflict(null);
            addToast?.('Update cancelled', 'info');
            return;
        }
        updateApplicationMutation.mutate({
            id: conflict.appId,
            newStatus: conflict.newStatus,
            newStage: conflict.newStage,
            eventDate: conflict.eventDate,
            rejectionReason: conflict.rejectionReason,
            automaticRejection: conflict.automaticRejection,
            notes: conflict.notes,
            withWho: conflict.withWho,
            conflictResolution: resolution
        });
        setConflict(null);
    };

    const isAddingRef = useRef(false);

    const addApplication = async (newApp) => {
        if (isAddingRef.current || addApplicationMutation.isPending) return;
        isAddingRef.current = true;
        try {
            return await addApplicationMutation.mutateAsync(newApp);
        } finally {
            isAddingRef.current = false;
        }
    };

    const stats = useMemo(() => ({
        total: applications.length,
        active: applications.filter(a => isActiveStatus(a.STATUS)).length,
        archived: applications.filter(a => isArchivedStatus(a.STATUS)).length,
        interview: applications.filter(a => a.STATUS?.toLowerCase().includes('interview') || a.STATUS?.toLowerCase().includes('phone')).length,
        offer: applications.filter(a => a.STATUS?.toLowerCase().includes('offer')).length
    }), [applications]);

    const commitCsvImport = async ({ insertRows = [], updatePatches = [] }) => {
        try {
            const dbData = insertRows.map(toDb);
            await bulkAddMutation.mutateAsync({ applications: dbData, updates: updatePatches });

            setPendingCsvImport(null);
            setPendingCsvConflict(null);

            const parts = [];
            if (insertRows.length > 0) {
                parts.push(`added ${insertRows.length} new application${insertRows.length === 1 ? '' : 's'}`);
            }
            if (updatePatches.length > 0) {
                parts.push(`updated ${updatePatches.length} existing application${updatePatches.length === 1 ? '' : 's'}`);
            }
            if (parts.length > 0) {
                addToast?.(`Spreadsheet import complete: ${parts.join(' and ')}`, 'success');
            } else {
                addToast?.('No changes were needed from the spreadsheet.', 'info');
            }
            return { status: 'imported', insertedCount: insertRows.length, updatedCount: updatePatches.length };
        } catch (err) {
            const msg = getFriendlyApiError(err, 'Please check the file and try again.');
            addToast?.(`Import failed: ${msg}`, 'error');
            return { status: 'error', error: msg };
        }
    };

    const confirmCsvImport = async (normalizedRows, meta = {}) => {
        const effectiveTz = meta.timezone || pendingCsvImport?.timezone;
        const filename = meta.filename || pendingCsvImport?.filename || '';
        const analysis = detectCsvDuplicates(normalizedRows, applications, effectiveTz);

        if (analysis.hasConflicts) {
            setPendingCsvImport(null);
            setPendingCsvConflict({
                filename,
                normalizedRows,
                analysis,
                timezone: effectiveTz,
            });
            return { status: 'conflict', analysis };
        }

        return await commitCsvImport({ insertRows: normalizedRows, updatePatches: [] });
    };

    const resolveCsvConflict = async (mode) => {
        if (!pendingCsvConflict) return { status: 'idle' };
        if (mode === 'abort') {
            setPendingCsvConflict(null);
            addToast?.('Spreadsheet import cancelled.', 'info');
            return { status: 'aborted' };
        }

        const { normalizedRows, analysis, timezone } = pendingCsvConflict;
        if (mode === 'skip_duplicates') {
            const insertRows = analysis.uniqueNew.map((item) => item.row);
            return await commitCsvImport({ insertRows, updatePatches: [] });
        }

        if (mode === 'overwrite') {
            const insertRows = analysis.uniqueNew.map((item) => item.row);
            const updatePatches = analysis.conflicting
                .map(({ row, existing }) => buildMergeOverwritePatch(row, existing, timezone))
                .filter(Boolean);
            return await commitCsvImport({ insertRows, updatePatches });
        }

        // 'add_all'
        return await commitCsvImport({ insertRows: normalizedRows, updatePatches: [] });
    };

    const cancelCsvImport = () => {
        setPendingCsvImport(null);
        setPendingCsvConflict(null);
    };

    const handleUpload = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;

        setIsUploadingCsv(true);
        try {
            const result = await uploadCSV(file, 'applications');
            const rows = Array.isArray(result.data) ? result.data : [];
            const headers = Array.isArray(result.headers)
                ? result.headers
                : (rows[0] ? Object.keys(rows[0]) : []);

            if (result.analysis?.needsManualMapping) {
                setPendingCsvImport({
                    filename: result.filename || file.name,
                    headers,
                    rows,
                    autoMapping: result.analysis.autoMapping || {},
                    timezone: result.timezone,
                });
                return;
            }

            let normalized;
            if (result.analysis?.autoMapping) {
                normalized = applyColumnMappingToRows(rows, result.analysis.autoMapping, result.timezone);
            } else {
                normalized = rows.map(row => ({
                    COMPANY: row.COMPANY || row.company || row['Company'] || '',
                    ROLE_ID: row.ROLE_ID || row.role_id || row['Role ID'] || '',
                    DATE: row.DATE || row.date || row['Date'] || '',
                    STATUS: row.STATUS || row.status || row['Status'] || '',
                    STAGE: row.STAGE || row.stage || row['Stage'] || '',
                    LOCATION: row.LOCATION || row.location || row['Location'] || '',
                    INFO: normalizeMultilineText(row.INFO || row.info || row['Info'] || ''),
                    REFERAL: row.REFERAL || row.referal || row['Referral'] || '',
                    LINK: row.LINK || row.link || row['Link'] || '',
                    CV_FILE: row.CV_FILE || row.cv_file || row['CV File'] || row['CV_FILE'] || row['cv_file'] || row['cv file'] || ''
                }));
            }

            await confirmCsvImport(normalized, {
                filename: result.filename || file.name,
                timezone: result.timezone,
            });
        } catch (err) {
            const msg = getFriendlyApiError(err, 'Please check the file and try again.');
            addToast?.(`Import failed: ${msg}`, 'error');
        } finally {
            setIsUploadingCsv(false);
            e.target.value = null;
        }
    };

    const updateAppStatus = async (id, newStatus) => {
        updateApplicationMutation.mutate({ id, newStatus });
    };

    const updateApplicationDetails = async (id, fields) => {
        return await updateApplicationDetailsMutation.mutateAsync({ id, fields });
    };

    const deleteApplication = async (id) => {
        return await deleteApplicationMutation.mutateAsync(id);
    };

    const reanalyzeFit = async (id) => {
        return await reanalyzeFitMutation.mutateAsync(id);
    };

    return {
        applications,
        stats,
        loading,
        error: queryError ? 'Failed to load applications.' : null,
        refetch,
        isAdding: addApplicationMutation.isPending,
        isUpdatingDetails: updateApplicationDetailsMutation.isPending,
        isDeleting: deleteApplicationMutation.isPending,
        isReanalyzingFit: reanalyzeFitMutation.isPending,
        isUploadingCsv: isUploadingCsv || bulkAddMutation.isPending,
        isImportingCsv: bulkAddMutation.isPending,
        pendingCsvImport,
        pendingCsvConflict,
        confirmCsvImport,
        resolveCsvConflict,
        cancelCsvImport,
        handleUpload,
        updateAppStatus,
        updateApplication,
        updateApplicationDetails,
        addApplication,
        deleteApplication,
        reanalyzeFit,
        conflict,
        handleConflictResolution,
        dismissedGhostings,
        dismissGhosting,
    };
}
