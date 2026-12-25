// all data-fetching logic here
import apiClient from './apiClient';

export const uploadCSV = async (file, type = '') => {
    const formData = new FormData();
    formData.append('file', file);
    if (type) {
        formData.append('type', type);
    }
    const response = await apiClient.post('/api/csv/upload', formData);
    return response.data;
};

export const saveApplications = (applications) =>
    apiClient.post('/api/applications/save', { applications }).then(r => r.data);

export const checkHealth = () =>
    apiClient.get('/api/health', {
        timeout: 5000,
        _skipMaintenanceTrigger: true,
        _skipAuthRefresh: true,
    }).then(r => r.data);

export const fetchJobFromUrl = async (url) => {
    const response = await apiClient.post('/api/tailor/fetch-job', { url });
    return response.data;
};

export const runTailor = async (jobDescription, mode = 'full', cvFile = null, useProfileCv = true, pipelineMode = 'standard', cvVersionId = null) => {
    const cleanJobDescription = jobDescription ? jobDescription.replace(/[ \t]+/g, ' ').replace(/\n\s*\n/g, '\n').trim() : '';
    const formData = new FormData();
    formData.append('job_description', cleanJobDescription);
    formData.append('mode', mode);
    formData.append('use_profile_cv', useProfileCv);
    formData.append('pipeline_mode', pipelineMode);
    if (useProfileCv && cvVersionId && cvVersionId !== 'profile-fallback') {
        formData.append('cv_version_id', cvVersionId);
    }
    if (cvFile && !useProfileCv) formData.append('cv_file', cvFile);

    const response = await apiClient.post('/api/tailor', formData);
    return response.data;
};

/**
 * Download a binary export (Excel, Word .docx, or vCard .vcf) from `/api/export/*`
 * and trigger a native browser file download.
 */
export const downloadExportFile = async (endpoint, fallbackFilename) => {
    const response = await apiClient.get(endpoint, { responseType: 'blob' });
    const disposition = response.headers?.['content-disposition'] || '';
    const match = disposition.match(/filename="?([^";\n]+)"?/i);
    const filename = (match && match[1]) ? match[1].trim() : fallbackFilename;

    const blob = response.data instanceof Blob ? response.data : new Blob([response.data]);
    const url = window.URL.createObjectURL(blob);
    try {
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
    } finally {
        setTimeout(() => window.URL.revokeObjectURL(url), 1000);
    }
    return filename;
};