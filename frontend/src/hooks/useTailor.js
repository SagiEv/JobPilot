import { useToast } from '../components/ToastProvider';
import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { runTailor, fetchJobFromUrl } from '../services/dataService';
import { useJobs } from '../components/JobProvider';
import { parseJobJson, formatJobInputForAi } from '../utils/jobInputNormalizer';
import { markdownToTailoredCvData, tailoredCvDataToMarkdown } from '../utils/tailoredCvMapper';
import {
    normalizeFetchUrl,
    looksLikeJobUrl,
    getFailedUrlReason,
    recordFailedUrl,
    FAILED_URL_TTL_MS,
    TRANSIENT_FAILED_URL_TTL_MS,
} from '../utils/jobFetchGuard';
import { getUserScopedKey } from '../utils/userScopedStorage';

const HISTORY_STORAGE_KEY = 'jobpilot_tailor_history_v1';
const LEGACY_DRAFT_KEY = 'jobpilot_tailored_draft_v1';
const MAX_LOCAL_RUNS = 5;

const getTailorStorageKey = () => getUserScopedKey(HISTORY_STORAGE_KEY);

const buildDefaultPersonalInfo = (profile = {}) => ({
    name: profile?.name || '',
    email: profile?.email || '',
    roles: profile?.roles || [],
    phone: profile?.phone || '',
    linkedin: profile?.linkedin || '',
    github: profile?.github || profile?.website || '',
});

const readLocalHistory = () => {
    try {
        const raw = window.localStorage.getItem(getTailorStorageKey());
        if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) return parsed.slice(0, MAX_LOCAL_RUNS);
        }
        // Migrate any legacy sessionStorage draft gracefully
        const legacyRaw = window.sessionStorage.getItem(LEGACY_DRAFT_KEY);
        if (legacyRaw) {
            const legacy = JSON.parse(legacyRaw);
            if (legacy?.output) {
                return [{
                    id: `run-${Date.now()}`,
                    createdAt: new Date().toISOString(),
                    ...legacy,
                    savedVersionId: null,
                    savedVersionName: null,
                }];
            }
        }
        return [];
    } catch {
        return [];
    }
};

const writeLocalHistory = (runs) => {
    try {
        const key = getTailorStorageKey();
        if (!runs || runs.length === 0) {
            window.localStorage.removeItem(key);
        } else {
            window.localStorage.setItem(key, JSON.stringify(runs.slice(0, MAX_LOCAL_RUNS)));
        }
    } catch {
        // Ignore localStorage quota/availability errors
    }
};

export const useTailor = (
    groqReady,
    activeProvider = 'AI',
    initialPipelineMode = 'standard',
    profile = {},
    defaultCvVersionId = null
) => {
    const { addToast } = useToast();
    const { startJob, lastTailorResult, setLastTailorResult } = useJobs();
    const initialHistory = useMemo(() => readLocalHistory(), []);
    const latestRun = initialHistory[0] || null;

    const [recentRuns, setRecentRuns] = useState(initialHistory);
    const [activeRunId, setActiveRunId] = useState(latestRun?.id || null);

    const [jobUrl, setJobUrl] = useState('');
    const [jobDescription, setJobDescription] = useState('');
    const [jobMetadata, setJobMetadata] = useState(latestRun?.jobMetadata || null);
    const [isFetchingJob, setIsFetchingJob] = useState(false);

    const [cvFile, setCvFile] = useState(null);
    const [useProfileCv, setUseProfileCv] = useState(true);
    const [selectedCvVersionIdState, setSelectedCvVersionId] = useState(null);
    const [tailorFocus, setTailorFocus] = useState('full');
    const [pipelineMode, setPipelineMode] = useState(initialPipelineMode);

    const [output, setOutput] = useState(latestRun?.output || '');
    const [report, setReport] = useState(latestRun?.report || null);
    const [scores, setScores] = useState(latestRun?.scores || null);
    const [draftCvData, setDraftCvData] = useState(latestRun?.draftCvData || null);
    const [draftPersonalInfoState, setDraftPersonalInfo] = useState(latestRun?.draftPersonalInfo || null);
    const [isDraftModified, setIsDraftModified] = useState(Boolean(latestRun?.isDraftModified));
    const [savedVersionId, setSavedVersionId] = useState(latestRun?.savedVersionId || null);
    const [savedVersionName, setSavedVersionName] = useState(latestRun?.savedVersionName || null);

    const selectedCvVersionId = selectedCvVersionIdState || defaultCvVersionId || null;

    const draftPersonalInfo = useMemo(() => {
        if (draftPersonalInfoState && (isDraftModified || draftPersonalInfoState.name)) {
            return draftPersonalInfoState;
        }
        return buildDefaultPersonalInfo(profile);
    }, [draftPersonalInfoState, isDraftModified, profile]);

    const [isStudioOpen, setIsStudioOpen] = useState(false);
    const [studioInitialTab, setStudioInitialTab] = useState('overview');

    const [isProcessing, setIsProcessing] = useState(false);
    const [statusMessage, setStatusMessage] = useState('');
    const [progress, setProgress] = useState(null);
    const [elapsedSeconds, setElapsedSeconds] = useState(0);
    const [errorMsg, setErrorMsg] = useState(null);
    const fileInputRef = useRef(null);

    // Pure client-side elapsed timer while tailoring is active (zero network cost)
    useEffect(() => {
        if (!isProcessing) return undefined;
        const startedAt = Date.now();
        const timer = setInterval(() => {
            setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000));
        }, 1000);
        return () => clearInterval(timer);
    }, [isProcessing]);

    // Sync if initial mode changes (e.g., settings loaded)
    const [prevInitialMode, setPrevInitialMode] = useState(initialPipelineMode);
    if (initialPipelineMode !== prevInitialMode) {
        setPrevInitialMode(initialPipelineMode);
        setPipelineMode(initialPipelineMode);
    }

    // Derive up-to-date recent runs list (reflecting live edits/saved state of active run)
    const effectiveRecentRuns = useMemo(() => {
        if (!activeRunId || (!output && !draftCvData)) return recentRuns;
        return recentRuns.map((r) =>
            r.id === activeRunId
                ? {
                    ...r,
                    output,
                    report,
                    scores,
                    draftCvData,
                    draftPersonalInfo,
                    isDraftModified,
                    jobMetadata,
                    savedVersionId,
                    savedVersionName,
                }
                : r
        );
    }, [
        recentRuns,
        activeRunId,
        output,
        report,
        scores,
        draftCvData,
        draftPersonalInfo,
        isDraftModified,
        jobMetadata,
        savedVersionId,
        savedVersionName,
    ]);

    // Persist 5-run ring buffer to localStorage (0 DB writes, no setState in effect)
    useEffect(() => {
        if (effectiveRecentRuns.length > 0) {
            writeLocalHistory(effectiveRecentRuns);
        }
    }, [effectiveRecentRuns]);

    // Restore state when a background job completes
    /* eslint-disable react-hooks/set-state-in-effect */
    useEffect(() => {
        if (lastTailorResult) {
            const tailoredMarkdown = lastTailorResult.tailored_cv || '';
            const nextDraftCvData = markdownToTailoredCvData(tailoredMarkdown);
            const nextPersonalInfo = buildDefaultPersonalInfo(profile);
            const nextScores = {
                overall: lastTailorResult.overall_score,
                projected: lastTailorResult.projected_score,
            };
            const nextReport = lastTailorResult.tailoring_report || null;
            const newRunId = `run-${Date.now()}`;
            const newRunEntry = {
                id: newRunId,
                createdAt: new Date().toISOString(),
                output: tailoredMarkdown || 'CV Tailored Successfully.',
                report: nextReport,
                scores: nextScores,
                draftCvData: nextDraftCvData,
                draftPersonalInfo: nextPersonalInfo,
                isDraftModified: false,
                jobMetadata,
                savedVersionId: null,
                savedVersionName: null,
            };

            setRecentRuns((prev) => {
                const next = [newRunEntry, ...prev].slice(0, MAX_LOCAL_RUNS);
                writeLocalHistory(next);
                return next;
            });
            setActiveRunId(newRunId);
            setOutput(newRunEntry.output);
            setReport(nextReport);
            setScores(nextScores);
            setDraftCvData(nextDraftCvData);
            setDraftPersonalInfo(nextPersonalInfo);
            setIsDraftModified(false);
            setSavedVersionId(null);
            setSavedVersionName(null);
            setIsProcessing(false);
            setStatusMessage('');
            setProgress(null);
            setElapsedSeconds(0);
            setStudioInitialTab('overview');
            setIsStudioOpen(true);
            setLastTailorResult(null);
        }
    }, [lastTailorResult, setLastTailorResult, profile, jobMetadata]);
    /* eslint-enable react-hooks/set-state-in-effect */

    const loadRecentRun = useCallback((runId, openModal = true) => {
        const target = effectiveRecentRuns.find((r) => r.id === runId);
        if (!target) return;
        setRecentRuns(effectiveRecentRuns);
        setActiveRunId(target.id);
        setOutput(target.output || '');
        setReport(target.report || null);
        setScores(target.scores || null);
        setDraftCvData(target.draftCvData || markdownToTailoredCvData(target.output || ''));
        setDraftPersonalInfo(target.draftPersonalInfo || buildDefaultPersonalInfo(profile));
        setIsDraftModified(Boolean(target.isDraftModified));
        setJobMetadata(target.jobMetadata || null);
        setSavedVersionId(target.savedVersionId || null);
        setSavedVersionName(target.savedVersionName || null);
        if (openModal) {
            setStudioInitialTab('overview');
            setIsStudioOpen(true);
        }
    }, [effectiveRecentRuns, profile]);

    const clearRecentRuns = useCallback(() => {
        setRecentRuns([]);
        writeLocalHistory([]);
        setActiveRunId(null);
        setOutput('');
        setReport(null);
        setScores(null);
        setDraftCvData(null);
        setIsDraftModified(false);
        setSavedVersionId(null);
        setSavedVersionName(null);
        addToast('Cleared temporary browser tailoring history.', 'info');
    }, [addToast]);

    const markCurrentRunSaved = useCallback((savedVersion) => {
        if (!savedVersion) return;
        setSavedVersionId(savedVersion.id || null);
        setSavedVersionName(savedVersion.name || null);
    }, []);

    const applyParsedJobJson = useCallback((parsed) => {
        if (parsed.jobLink) {
            setJobUrl(parsed.jobLink);
        }
        setJobMetadata({
            roleTitle: parsed.roleTitle,
            company: parsed.company,
            location: parsed.location,
            jobLink: parsed.jobLink,
            source: 'json',
        });
        setJobDescription(parsed.description || '');
        const label = [parsed.roleTitle, parsed.company].filter(Boolean).join(' @ ');
        addToast(label ? `Parsed JSON job posting: ${label}` : 'Parsed JSON job posting!', 'success');
    }, [addToast]);

    const handleJobDescriptionChange = useCallback((rawValue) => {
        const parsed = parseJobJson(rawValue);
        if (parsed) {
            applyParsedJobJson(parsed);
            return;
        }
        setJobDescription(rawValue);
    }, [applyParsedJobJson]);

    const handleJobPaste = useCallback((e) => {
        const pasted = e.clipboardData?.getData('text');
        if (!pasted) return;
        const parsed = parseJobJson(pasted);
        if (parsed) {
            e.preventDefault();
            applyParsedJobJson(parsed);
        }
    }, [applyParsedJobJson]);

    const clearJobMetadata = useCallback(() => {
        setJobMetadata(null);
    }, []);

    const clearJobInput = useCallback(() => {
        setJobUrl('');
        setJobDescription('');
        setJobMetadata(null);
    }, []);

    const [failedFetchVersion, setFailedFetchVersion] = useState(0);

    const normalizedJobUrl = useMemo(() => normalizeFetchUrl(jobUrl), [jobUrl]);
    const failedFetchReason = useMemo(
        () => (normalizedJobUrl ? getFailedUrlReason(normalizedJobUrl) : null),
        // failedFetchVersion intentionally invalidates memo on sessionStorage updates
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [normalizedJobUrl, failedFetchVersion]
    );
    const isFetchBlocked = Boolean(failedFetchReason);

    const handleFetchJobUrl = useCallback(async (overrideUrl = null) => {
        const targetUrl = String(overrideUrl ?? jobUrl).trim();
        if (!targetUrl) {
            addToast('Enter a job posting URL first.', 'warn');
            return null;
        }

        const parsedJson = parseJobJson(targetUrl);
        if (parsedJson) {
            applyParsedJobJson(parsedJson);
            return null;
        }

        const normalizedUrl = normalizeFetchUrl(targetUrl) || targetUrl;
        if (getFailedUrlReason(normalizedUrl)) {
            return null;
        }

        setIsFetchingJob(true);
        setErrorMsg(null);
        try {
            const res = await fetchJobFromUrl(normalizedUrl);
            const fetchedJob = res?.job || {};
            const meta = {
                roleTitle: fetchedJob.roleTitle || '',
                company: fetchedJob.company || '',
                location: fetchedJob.location || '',
                jobLink: fetchedJob.jobLink || normalizedUrl,
                source: res?.source || 'url',
            };
            setJobUrl(meta.jobLink);
            setJobMetadata(meta);
            setJobDescription(fetchedJob.description || '');

            const sourceLabel =
                res?.source === 'ats_api'
                    ? 'ATS API'
                    : res?.source === 'jsonld'
                        ? 'JobPosting metadata'
                        : res?.source === 'jina'
                            ? 'Jina Reader'
                            : 'page HTML';
            const titleLabel = [meta.roleTitle, meta.company].filter(Boolean).join(' @ ');
            addToast(
                titleLabel
                    ? `Fetched "${titleLabel}" via ${sourceLabel}`
                    : `Job description fetched via ${sourceLabel}`,
                'success'
            );
            return { metadata: meta, description: fetchedJob.description || '' };
        } catch (err) {
            const statusCode = err.response?.status;
            const errCode = err.response?.data?.code;
            const msg =
                err.response?.data?.message ||
                err.response?.data?.error ||
                err.message ||
                'Failed to fetch job description from URL.';
            const isPermanentFailure =
                errCode === 'SITE_NOT_FETCHABLE' ||
                statusCode === 422 ||
                statusCode === 400 ||
                statusCode === 403 ||
                statusCode === 404;
            recordFailedUrl(
                normalizedUrl,
                msg,
                isPermanentFailure ? FAILED_URL_TTL_MS : TRANSIENT_FAILED_URL_TTL_MS
            );
            setFailedFetchVersion((v) => v + 1);
            addToast(msg, 'error');
            setErrorMsg(msg);
            return null;
        } finally {
            setIsFetchingJob(false);
        }
    }, [jobUrl, addToast, applyParsedJobJson]);

    const handleJobUrlPaste = useCallback((e) => {
        const pasted = e.clipboardData?.getData('text/plain') || e.clipboardData?.getData('text') || '';
        const trimmed = pasted.trim();
        if (!trimmed) return;

        const parsed = parseJobJson(pasted);
        if (parsed) {
            e.preventDefault();
            applyParsedJobJson(parsed);
            return;
        }
        // Never auto-fetch JSON-like payloads pasted into the URL field
        if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
            return;
        }

        const pastedUrl = looksLikeJobUrl(trimmed);
        if (!pastedUrl) return;

        e.preventDefault();
        setJobUrl(pastedUrl);
        handleFetchJobUrl(pastedUrl);
    }, [applyParsedJobJson, handleFetchJobUrl]);

    const handleFileUpload = (e) => {
        const file = e.target.files[0];
        if (file) {
            setCvFile(file);
            setUseProfileCv(false);
        }
    };

    const clearCvFile = () => {
        setCvFile(null);
        if (fileInputRef.current) {
            fileInputRef.current.value = '';
        }
    };

    const normalizedJobTextForAi = useMemo(() => {
        return formatJobInputForAi({
            roleTitle: jobMetadata?.roleTitle || '',
            company: jobMetadata?.company || '',
            location: jobMetadata?.location || '',
            jobLink: jobUrl || jobMetadata?.jobLink || '',
            description: jobDescription,
        });
    }, [jobMetadata, jobUrl, jobDescription]);

    const runAITailor = async () => {
        if (!groqReady) return;
        if (!jobDescription.trim() && !jobUrl.trim()) {
            addToast('Please paste a job description, paste job JSON, or enter a job URL first.', 'warn');
            return;
        }

        let effectiveDescription = normalizedJobTextForAi;

        if (!jobDescription.trim() && jobUrl.trim()) {
            const fetched = await handleFetchJobUrl(jobUrl);
            if (!fetched || !fetched.description.trim()) {
                return;
            }
            effectiveDescription = formatJobInputForAi({
                ...fetched.metadata,
                description: fetched.description,
            });
        }

        const totalSteps = pipelineMode === 'fast' ? 1 : 3;
        setIsProcessing(true);
        setElapsedSeconds(0);
        setErrorMsg(null);
        setStatusMessage('Preparing your profile & matching relevant experience…');
        setProgress({
            step: 0,
            totalSteps,
            label: 'Preparing your profile & matching relevant experience…',
            requestedProvider: activeProvider,
            activeProvider,
            fallbackUsed: false,
            fallbackNotice: null,
        });

        try {
            const result = await runTailor(
                effectiveDescription,
                tailorFocus,
                cvFile,
                useProfileCv,
                pipelineMode,
                selectedCvVersionId
            );

            if (result.jobId) {
                startJob(
                    result.jobId,
                    (finalJobData) => {
                        setIsProcessing(false);
                        setStatusMessage('');
                        setProgress(null);
                        if (finalJobData.status !== 'completed') {
                            const errText = finalJobData.error_message || 'Unknown error';
                            const suggestion = finalJobData.result_data?.suggested_model
                                ? ` Suggestion: Try switching your AI model to ${finalJobData.result_data.suggested_model} in Settings.`
                                : '';
                            setErrorMsg('Failed to tailor CV: ' + errText + suggestion);
                        }
                    },
                    `CV Tailoring (${activeProvider})`,
                    (liveJobData) => {
                        if (liveJobData?.progress) {
                            setProgress(liveJobData.progress);
                            if (liveJobData.progress.label) {
                                setStatusMessage(liveJobData.progress.label);
                            }
                        }
                    }
                );
            } else {
                setIsProcessing(false);
                setStatusMessage('');
                setProgress(null);
                setErrorMsg('Error: Backend did not return a job ID.');
            }
        } catch (err) {
            setIsProcessing(false);
            setStatusMessage('');
            setProgress(null);
            setErrorMsg('Error connecting to the backend: ' + err.message);
        }
    };

    const currentMarkdown = useMemo(() => {
        if (isDraftModified && draftCvData) {
            return tailoredCvDataToMarkdown(draftCvData, draftPersonalInfo);
        }
        return output || '';
    }, [isDraftModified, draftCvData, draftPersonalInfo, output]);

    const handleDownload = () => {
        if (!currentMarkdown || isProcessing) return;
        const blob = new Blob([currentMarkdown], { type: 'text/markdown' });
        const url = window.URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        const suffix = [jobMetadata?.company, jobMetadata?.roleTitle]
            .filter(Boolean)
            .map((p) => p.replace(/[\\/:*?"<>|\s]+/g, '_'))
            .join('_');
        link.setAttribute('download', suffix ? `Tailored_CV_${suffix}.md` : 'Tailored_CV.md');
        document.body.appendChild(link);
        link.click();
        link.parentNode.removeChild(link);
        window.URL.revokeObjectURL(url);
    };

    const handleCopy = () => {
        if (!currentMarkdown || isProcessing) return;
        navigator.clipboard.writeText(currentMarkdown);
        addToast('Tailored CV copied to clipboard!', 'success');
    };

    const updateDraftSection = useCallback((sectionKey, htmlValue) => {
        setDraftCvData((prev) => ({ ...(prev || {}), [sectionKey]: htmlValue }));
        setIsDraftModified(true);
    }, []);

    const updateDraftPersonalInfo = useCallback((field, value) => {
        setDraftPersonalInfo((prev) => ({ ...(prev || buildDefaultPersonalInfo(profile)), [field]: value }));
        setIsDraftModified(true);
    }, [profile]);

    const resetDraftToAi = useCallback(() => {
        setDraftCvData(markdownToTailoredCvData(output));
        setDraftPersonalInfo(buildDefaultPersonalInfo(profile));
        setIsDraftModified(false);
    }, [output, profile]);

    const openStudio = useCallback((tab = 'overview') => {
        if (!draftCvData && output) {
            setDraftCvData(markdownToTailoredCvData(output));
        }
        setStudioInitialTab(tab);
        setIsStudioOpen(true);
    }, [draftCvData, output]);

    const closeStudio = useCallback(() => {
        setIsStudioOpen(false);
    }, []);

    return {
        state: {
            jobUrl,
            jobDescription,
            jobMetadata,
            isFetchingJob,
            cvFile,
            useProfileCv,
            selectedCvVersionId,
            tailorFocus,
            pipelineMode,
            output,
            currentMarkdown,
            report,
            scores,
            draftCvData,
            draftPersonalInfo,
            isDraftModified,
            savedVersionId,
            savedVersionName,
            recentRuns: effectiveRecentRuns,
            activeRunId,
            isStudioOpen,
            studioInitialTab,
            isProcessing,
            statusMessage,
            progress,
            elapsedSeconds,
            errorMsg,
            normalizedJobTextForAi,
            isFetchBlocked,
            failedFetchReason,
        },
        actions: {
            setJobUrl,
            setJobDescription: handleJobDescriptionChange,
            applyParsedJobJson,
            handleJobPaste,
            handleJobUrlPaste,
            clearJobMetadata,
            clearJobInput,
            handleFetchJobUrl,
            setUseProfileCv,
            setSelectedCvVersionId,
            setTailorFocus,
            setPipelineMode,
            handleFileUpload,
            clearCvFile,
            runAITailor,
            handleDownload,
            handleCopy,
            updateDraftSection,
            updateDraftPersonalInfo,
            resetDraftToAi,
            openStudio,
            closeStudio,
            loadRecentRun,
            clearRecentRuns,
            markCurrentRunSaved,
        },
        refs: { fileInputRef },
    };
};
