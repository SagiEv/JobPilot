import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import apiClient from '../services/apiClient';
import { useToast } from './ToastProvider';
import { useAiHealth } from './AiHealthProvider';

const JobContext = createContext();

export const useJobs = () => useContext(JobContext);

export const JobProvider = ({ children }) => {
    const [jobs, setJobs] = useState({});
    const [lastTailorResult, setLastTailorResult] = useState(null);
    const pollingIntervals = useRef({});
    const { addToast, removeToast } = useToast();
    const { reportAiError, reportAiSuccessMeta } = useAiHealth();

    const startJob = useCallback((jobId, onComplete = null, jobName = null, onProgress = null) => {
        setJobs(prev => ({ ...prev, [jobId]: { status: 'pending' } }));
        
        let toastId = null;
        if (jobName) {
            toastId = addToast(`Processing: ${jobName}...`, 'processing');
        }

        if (pollingIntervals.current[jobId]) return;

        let consecutiveErrors = 0;
        const MAX_CONSECUTIVE_POLL_ERRORS = 3;

        const stopPolling = () => {
            if (pollingIntervals.current[jobId]) {
                clearInterval(pollingIntervals.current[jobId]);
                delete pollingIntervals.current[jobId];
            }
            if (toastId) removeToast(toastId);
        };

        const poll = async () => {
            try {
                const response = await apiClient.get(`/api/tailor/jobs/${jobId}`);
                consecutiveErrors = 0;
                const jobData = response.data;

                setJobs(prev => ({ ...prev, [jobId]: jobData }));

                const isTimeout = new Date() - new Date(jobData.created_at) > 300000;
                if (jobData.status !== 'completed' && jobData.status !== 'failed' && !isTimeout) {
                    if (onProgress && jobData.progress) {
                        try {
                            onProgress(jobData);
                        } catch (e) {
                            console.error("onProgress callback failed", e);
                        }
                    }
                }
                if (jobData.status === 'completed' || jobData.status === 'failed' || isTimeout) {
                    if (isTimeout && jobData.status === 'pending') jobData.status = 'failed';
                    if (isTimeout) jobData.error_message = 'The request timed out. The backend might have restarted or the AI service is unreachable.';
                    stopPolling();
                    
                    if (onComplete) {
                        try {
                            onComplete(jobData);
                        } catch (e) {
                            console.error("onComplete callback failed", e);
                        }
                    }
                    
                    if (jobData.status === 'completed') {
                        setLastTailorResult(jobData.result_data);
                        const report = jobData.result_data?.tailoring_report;
                        if (report) {
                            reportAiSuccessMeta({
                                provider_used: report.provider_used,
                                requested_provider: report.requested_provider,
                                fallback_used: report.fallback_used,
                                fallback_reason: report.fallback_reason,
                                warnings: report.provider_warnings || [],
                            });
                        }
                        addToast('Your AI task is ready! Click to view.', 'success', () => {
                            window.dispatchEvent(new CustomEvent('jobpilot:navigate', { detail: 'tailor' }));
                        });
                    } else {
                        reportAiError(jobData);
                    }
                }
            } catch (err) {
                console.error("Polling error:", err);
                consecutiveErrors += 1;
                const status = err?.response?.status;
                const isPermanent = status === 401 || status === 403 || status === 404;
                if (isPermanent || consecutiveErrors >= MAX_CONSECUTIVE_POLL_ERRORS) {
                    stopPolling();
                    const errorMessage = isPermanent
                        ? 'Your AI task could not be found or your session expired. Please try again.'
                        : 'Lost connection while checking AI task progress. Please try again.';
                    const failedJob = { status: 'failed', error_message: errorMessage };
                    setJobs(prev => ({ ...prev, [jobId]: failedJob }));
                    if (onComplete) {
                        try {
                            onComplete(failedJob);
                        } catch (e) {
                            console.error("onComplete callback failed", e);
                        }
                    }
                    addToast(errorMessage, 'error');
                }
            }
        };

        pollingIntervals.current[jobId] = setInterval(poll, 3000);
        poll(); 

    }, [addToast, removeToast, reportAiError, reportAiSuccessMeta]);

    useEffect(() => {
        const intervals = pollingIntervals.current;
        return () => {
            Object.values(intervals).forEach(clearInterval);
        };
    }, []);

    return (
        <JobContext.Provider value={{ jobs, startJob, lastTailorResult, setLastTailorResult }}>
            {children}
        </JobContext.Provider>
    );
};
