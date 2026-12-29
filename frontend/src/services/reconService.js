import apiClient from './apiClient';

export const fetchReconSources = async () => {
    const res = await apiClient.get('/api/recon/sources');
    return res.data;
};

export const suggestReconCompanies = async ({ query, sources, limit = 10, signal } = {}) => {
    const params = { q: query, limit };
    if (Array.isArray(sources) && sources.length > 0) {
        params.sources = sources.join(',');
    }
    const res = await apiClient.get('/api/recon/suggest', { params, signal });
    return res.data;
};

export const gatherReconInterviews = async ({
    applicationId = null,
    roleTitle = '',
    jobInfo = '',
    targets = [],
    forceRefresh = false,
    startPage = 1,
    maxPages = 20,
} = {}) => {
    const res = await apiClient.post('/api/recon/gather', {
        applicationId,
        roleTitle,
        jobInfo,
        targets,
        forceRefresh,
        startPage,
        maxPages,
    });
    return res.data;
};

export const fetchReconCuration = async (scopeKey) => {
    const res = await apiClient.get('/api/recon/curation', {
        params: { scopeKey },
    });
    return res.data;
};

export const syncReconCuration = async ({ scopeKey, items }) => {
    const res = await apiClient.put('/api/recon/curation', {
        scopeKey,
        items,
    });
    return res.data;
};
