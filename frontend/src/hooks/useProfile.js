import { useToast } from '../components/ToastProvider';
import { useState, useCallback } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import apiClient, { getAccessToken } from '../services/apiClient';
import { QUERY_KEYS, profileQuery } from '../queries/queryDefinitions';

export function resolveCvFilename(cvName, fallback) {
    const cleaned = (cvName || '')
        .trim()
        .replace(/[\\/:*?"<>|]+/g, '_')
        .trim();
    const base = cleaned || fallback;
    return /\.pdf$/i.test(base) ? base : `${base}.pdf`;
}

export function useProfile() {
    const { addToast } = useToast();
    const queryClient = useQueryClient();
    const [isGeneratingCV, setIsGeneratingCV] = useState(false);

    const { data: profile = {}, isLoading: loading, error: queryError } = useQuery({
        ...profileQuery,
        enabled: !!getAccessToken(),
    });

    const error = queryError ? 'Failed to load profile data.' : null;

    const updateProfileMutation = useMutation({
        mutationFn: (updatedProfile) => apiClient.put('/api/profile', updatedProfile)
    });

    const setProfile = useCallback((updater) => {
        queryClient.setQueryData(QUERY_KEYS.PROFILE, updater);
    }, [queryClient]);

    const handleProfileChange = useCallback((field, value) => {
        let updated;
        queryClient.setQueryData(QUERY_KEYS.PROFILE, (prev = {}) => {
            updated = { ...prev };
            if (field.includes('.')) {
                const [parent, child] = field.split('.');
                updated[parent] = { ...updated[parent], [child]: value };
            } else {
                updated[field] = value;
            }
            return updated;
        });
        if (updated) {
            updateProfileMutation.mutate(updated);
        }
    }, [queryClient, updateProfileMutation]);

    const handleMakeCV = useCallback(async (overrideCvData = null, overrideCvName = null) => {
        setIsGeneratingCV(true);
        try {
            const response = await apiClient.post(
                '/api/cv/generate',
                {
                    cvData: overrideCvData || profile.cvData,
                    personalInfo: {
                        name: profile.name,
                        email: profile.email,
                        roles: profile.roles,
                        phone: profile.phone,
                        linkedin: profile.linkedin,
                        github: profile.github || profile.website
                    }
                },
                { responseType: 'arraybuffer' }
            );

            const url = window.URL.createObjectURL(
                new Blob([response.data], { type: 'application/pdf' })
            );
            const link = document.createElement('a');
            link.href = url;
            const fallbackName = `${(profile.name || 'CV').replace(/\s+/g, '_')}_CV.pdf`;
            link.setAttribute(
                'download',
                resolveCvFilename(overrideCvName ?? profile.cv, fallbackName)
            );
            document.body.appendChild(link);
            link.click();
            link.parentNode.removeChild(link);
        } catch (err) {
            console.error("Failed to generate CV", err);
            addToast("Failed to generate CV", 'error');
        } finally {
            setIsGeneratingCV(false);
        }
    }, [profile, addToast]);

    const handlePreviewCV = useCallback(async (themeId, overrideCvData = null) => {
        try {
            const response = await apiClient.post(
                '/api/cv/preview-jsonresume',
                {
                    themeId,
                    cvData: overrideCvData || profile.cvData,
                    personalInfo: {
                        name: profile.name,
                        email: profile.email,
                        roles: profile.roles,
                        phone: profile.phone,
                        linkedin: profile.linkedin,
                        github: profile.github || profile.website
                    }
                }
            );
            return response.data; // html string
        } catch (err) {
            console.error("Failed to preview CV", err);
            throw err;
        }
    }, [profile]);

    const handleDownloadJSONResumeCV = useCallback(async (themeId, overrideCvData = null, overrideCvName = null) => {
        setIsGeneratingCV(true);
        try {
            const response = await apiClient.post(
                '/api/cv/generate-jsonresume',
                {
                    themeId,
                    cvData: overrideCvData || profile.cvData,
                    personalInfo: {
                        name: profile.name,
                        email: profile.email,
                        roles: profile.roles,
                        phone: profile.phone,
                        linkedin: profile.linkedin,
                        github: profile.github || profile.website
                    }
                },
                { responseType: 'arraybuffer' }
            );

            const url = window.URL.createObjectURL(
                new Blob([response.data], { type: 'application/pdf' })
            );
            const link = document.createElement('a');
            link.href = url;
            const fallbackName = `${(profile.name || 'CV').replace(/\s+/g, '_')}_${themeId}_CV.pdf`;
            link.setAttribute(
                'download',
                resolveCvFilename(overrideCvName ?? profile.cv, fallbackName)
            );
            document.body.appendChild(link);
            link.click();
            link.parentNode.removeChild(link);
            window.URL.revokeObjectURL(url);
        } catch (err) {
            console.error("Failed to generate JSONResume CV", err);
            addToast("Failed to generate JSONResume CV", 'error');
        } finally {
            setIsGeneratingCV(false);
        }
    }, [profile, addToast]);

    return {
        profile,
        loading,
        error,
        handleProfileChange,
        setProfile,
        handleMakeCV,
        handlePreviewCV,
        handleDownloadJSONResumeCV,
        isGeneratingCV
    };
}
