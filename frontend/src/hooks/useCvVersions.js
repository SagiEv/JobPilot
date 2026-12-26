import { useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import apiClient, { getAccessToken } from '../services/apiClient';
import { QUERY_KEYS, cvVersionsQuery } from '../queries/queryDefinitions';

export const MAX_CV_VERSIONS = 10;

export function useCvVersions({ enabled = true } = {}) {
    const queryClient = useQueryClient();

    const { data, isLoading: loading, error: queryError, refetch } = useQuery({
        ...cvVersionsQuery,
        enabled: enabled && !!getAccessToken(),
    });

    const versions = useMemo(() => data?.versions || [], [data]);
    const maxVersions = data?.maxVersions || MAX_CV_VERSIONS;
    const isFallbackMode = useMemo(() => versions.some((v) => v._fallback), [versions]);
    const defaultVersion = useMemo(
        () => versions.find((v) => v.isDefault) || versions[0] || null,
        [versions]
    );
    const canCreateMore = !isFallbackMode && versions.length < maxVersions;

    const invalidateVersionsOnly = () => {
        queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CV_VERSIONS });
    };

    const invalidateAll = () => {
        queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CV_VERSIONS });
        queryClient.invalidateQueries({ queryKey: QUERY_KEYS.PROFILE });
    };

    const createMutation = useMutation({
        mutationFn: async (payload) => {
            const res = await apiClient.post('/api/cv/versions', payload);
            return res.data;
        },
        onSuccess: (created, vars) => {
            if (created?.isDefault || vars?.setAsDefault) invalidateAll();
            else invalidateVersionsOnly();
        },
    });

    const importPdfMutation = useMutation({
        mutationFn: async ({ file, name, setAsDefault = false, replaceVersionId = null }) => {
            const formData = new FormData();
            formData.append('cv_file', file);
            if (name) formData.append('name', name);
            if (setAsDefault) formData.append('setAsDefault', 'true');
            if (replaceVersionId) formData.append('replaceVersionId', replaceVersionId);
            const res = await apiClient.post('/api/cv/versions/import-pdf', formData);
            return res.data;
        },
        onSuccess: (created, vars) => {
            if (created?.isDefault || vars?.setAsDefault || (created?.filledProfileFields?.length > 0)) {
                invalidateAll();
            } else {
                invalidateVersionsOnly();
            }
        },
    });

    const importCvFileMutation = useMutation({
        mutationFn: async ({
            file,
            name,
            setAsDefault = false,
            replaceVersionId = null,
            fillEmptyProfile = false,
        }) => {
            const formData = new FormData();
            formData.append('cv_file', file);
            if (name) formData.append('name', name);
            if (setAsDefault) formData.append('setAsDefault', 'true');
            if (replaceVersionId) formData.append('replaceVersionId', replaceVersionId);
            if (fillEmptyProfile) formData.append('fillEmptyProfile', 'true');
            const res = await apiClient.post('/api/cv/versions/import-file', formData);
            return res.data;
        },
        onSuccess: (created, vars) => {
            if (created?.isDefault || vars?.setAsDefault || (created?.filledProfileFields?.length > 0)) {
                invalidateAll();
            } else {
                invalidateVersionsOnly();
            }
        },
    });

    const updateMutation = useMutation({
        mutationFn: async ({ id, ...patch }) => {
            const res = await apiClient.put(`/api/cv/versions/${id}`, patch);
            return res.data;
        },
        onMutate: async ({ id, ...patch }) => {
            await queryClient.cancelQueries({ queryKey: QUERY_KEYS.CV_VERSIONS });
            queryClient.setQueryData(QUERY_KEYS.CV_VERSIONS, (prev) => {
                if (!prev?.versions) return prev;
                return {
                    ...prev,
                    versions: prev.versions.map((v) =>
                        v.id === id
                            ? {
                                ...v,
                                ...(patch.name !== undefined ? { name: patch.name } : {}),
                                ...(patch.cvData !== undefined ? { cvData: patch.cvData } : {}),
                            }
                            : v
                    ),
                };
            });
        },
        onSettled: (updated, _err, vars) => {
            if (updated?.isDefault || vars?.setAsDefault) invalidateAll();
            else invalidateVersionsOnly();
        },
    });

    const setDefaultMutation = useMutation({
        mutationFn: async (id) => {
            const res = await apiClient.patch(`/api/cv/versions/${id}/default`);
            return res.data;
        },
        onMutate: async (id) => {
            await queryClient.cancelQueries({ queryKey: QUERY_KEYS.CV_VERSIONS });
            queryClient.setQueryData(QUERY_KEYS.CV_VERSIONS, (prev) => {
                if (!prev?.versions) return prev;
                return {
                    ...prev,
                    versions: prev.versions
                        .map((v) => ({ ...v, isDefault: v.id === id }))
                        .sort((a, b) => Number(b.isDefault) - Number(a.isDefault)),
                };
            });
        },
        onSettled: invalidateAll,
    });

    const deleteMutation = useMutation({
        mutationFn: async (id) => {
            const res = await apiClient.delete(`/api/cv/versions/${id}`);
            return res.data;
        },
        onSuccess: (res) => {
            if (res?.newDefaultId) invalidateAll();
            else invalidateVersionsOnly();
        },
    });

    const isMutating =
        createMutation.isPending ||
        importPdfMutation.isPending ||
        importCvFileMutation.isPending ||
        updateMutation.isPending ||
        setDefaultMutation.isPending ||
        deleteMutation.isPending;

    return {
        versions,
        maxVersions,
        defaultVersion,
        canCreateMore,
        isFallbackMode,
        loading,
        error: queryError ? 'Failed to load CV versions.' : null,
        refetch,
        isMutating,
        createVersion: createMutation.mutateAsync,
        importPdfVersion: importPdfMutation.mutateAsync,
        importCvFile: importCvFileMutation.mutateAsync,
        updateVersion: updateMutation.mutateAsync,
        setDefaultVersion: setDefaultMutation.mutateAsync,
        deleteVersion: deleteMutation.mutateAsync,
    };
}
