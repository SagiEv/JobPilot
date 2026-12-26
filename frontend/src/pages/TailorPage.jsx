import React, { useState, useMemo, useEffect } from 'react';
import { useSettings } from '../hooks/useSettings';
import { useIntegrationStatus } from '../hooks/useIntegrationStatus';
import { useTailor } from '../hooks/useTailor';
import { useProfile } from '../hooks/useProfile';
import { useCvVersions } from '../hooks/useCvVersions';
import { useTokenEstimate } from '../hooks/useTokenEstimate';
import ProviderBadge from '../components/ProviderBadge';
import { useAiHealth, navigateToSettings, prettyProviderName } from '../components/AiHealthProvider';
import { useToast } from '../components/ToastProvider';
import InlineSpinner from '../components/InlineSpinner';
import TailoredCvModal from '../components/TailoredCvModal';
import SaveTailoredVersionModal from '../components/SaveTailoredVersionModal';
import AiCandidateNudge from '../components/onboarding/AiCandidateNudge';
import SnapJobFallbackCallout, { isDesktopBrowser } from '../components/SnapJobFallbackCallout';
import QuickPasteButton from '../components/QuickPasteButton';
import { FileTextIcon, ZapIcon, EditIcon, AlertTriangleIcon } from '../components/Icons';
import { SNAPJOB_EXTENSION_URL } from '../utils/constants';
import { parseJobJson } from '../utils/jobInputNormalizer';
import { getErrorHelpUrl, getAiErrorHelpUrl } from '../utils/errorHelpLinks';
import '../styles/tailor-page.css';

const DEEP_PIPELINE_STAGES = [
    '1. Strategy & Scoring',
    '2. CV Restructurer',
    '3. ATS Audit & Polish',
];

const FOCUS_CHIP_LABELS = {
    full: 'Full Tailor',
    skills: 'Focus: Matching Skills',
    reorder: 'Focus: Reorder by Relevance',
    summary: 'Focus: Summary Only',
};

const TailorPage = () => {
    const { settings, saveAiRouting, loading: settingsLoading } = useSettings();
    const { addToast } = useToast() || {};
    const { hasAnyAiKey, getFeatureAiState } = useIntegrationStatus();
    const { getProviderHealth } = useAiHealth();
    const tailorAi = getFeatureAiState('cvTailoring');
    const activeProvider = tailorAi.provider || settings?.ai_routing?.cvTailoring?.provider || 'groq';
    const aiReady = tailorAi.canExecute;
    const isBlockedInvalid = tailorAi.isInvalid;
    const activeProviderHealth = hasAnyAiKey ? getProviderHealth(activeProvider) : null;
    const initialPipelineMode = settings?.ai_routing?.cvTailoring?.pipeline_mode || 'standard';

    const { profile, loading: profileLoading, handleProfileChange } = useProfile();
    const {
        versions: cvVersions,
        maxVersions: maxCvVersions,
        defaultVersion,
        loading: cvVersionsLoading,
        canCreateMore: canCreateCvVersion,
        isFallbackMode: isVersionsFallback,
        createVersion,
    } = useCvVersions();

    const { state, actions, refs } = useTailor(
        aiReady,
        activeProvider,
        initialPipelineMode,
        profile,
        defaultVersion?.id || null
    );
    const { fileInputRef } = refs;
    const {
        jobUrl,
        jobDescription,
        jobMetadata,
        isFetchingJob,
        isFetchBlocked,
        failedFetchReason,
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
        savedVersionName,
        recentRuns,
        activeRunId,
        isStudioOpen,
        studioInitialTab,
        isProcessing,
        statusMessage,
        progress,
        elapsedSeconds,
        errorMsg,
        normalizedJobTextForAi,
    } = state;

    const [showRecentMenu, setShowRecentMenu] = useState(false);
    const [showQuickSaveModal, setShowQuickSaveModal] = useState(false);

    const selectedCvVersion = useMemo(
        () => cvVersions.find((v) => v.id === selectedCvVersionId) || defaultVersion || null,
        [cvVersions, selectedCvVersionId, defaultVersion]
    );

    const profileForTokenEstimate = useMemo(
        () =>
            selectedCvVersion?.cvData
                ? { ...profile, cvData: selectedCvVersion.cvData }
                : profile,
        [profile, selectedCvVersion]
    );

    const isTokenSourceLoading = Boolean(useProfileCv && (profileLoading || cvVersionsLoading));

    const tokenEstimate = useTokenEstimate(
        normalizedJobTextForAi || jobDescription,
        jobUrl,
        cvFile,
        useProfileCv,
        profileForTokenEstimate,
        isTokenSourceLoading
    );
    const estimatedTokens = typeof tokenEstimate === 'number' ? tokenEstimate : (tokenEstimate?.tokens ?? 0);
    const isCalculatingTokens = typeof tokenEstimate === 'number' ? false : Boolean(tokenEstimate?.isCalculating);

    const [urlInputError, setUrlInputError] = useState('');
    const showDesktopSnapJobHint = isDesktopBrowser();

    // Allow Ctrl+V of SnapJob / structured job JSON anywhere on TailorPage (never triggers URL auto-fetch)
    useEffect(() => {
        if (isStudioOpen || showQuickSaveModal || isProcessing) return undefined;

        const handleWindowPaste = (e) => {
            if (e.defaultPrevented) return;
            const clipboardText =
                e.clipboardData?.getData('text/plain') || e.clipboardData?.getData('text') || '';
            const parsed = parseJobJson(clipboardText);
            if (!parsed) return;
            e.preventDefault();
            setUrlInputError('');
            actions.applyParsedJobJson(parsed);
        };

        window.addEventListener('paste', handleWindowPaste);
        return () => window.removeEventListener('paste', handleWindowPaste);
    }, [isStudioOpen, showQuickSaveModal, isProcessing, actions]);

    const handleFetchClick = () => {
        if (!jobUrl.trim()) {
            const msg = jobUrl.length > 0
                ? 'Job URL cannot be blank or spaces only.'
                : 'Enter a job posting URL first.';
            setUrlInputError(msg);
            addToast?.(msg, 'warn');
            return;
        }
        setUrlInputError('');
        actions.handleFetchJobUrl();
    };

    const hasResult = Boolean(output && !isProcessing);
    const hasHeaderActions = Boolean((recentRuns && recentRuns.length > 0) || hasResult);
    const canSaveVersion = !isVersionsFallback && typeof createVersion === 'function';

    return (
        <div className="section page-shell" id="sec-tailor">
            {/* Pinned Compact Header */}
            <div className={`page-topbar-shell tailor-header-shell${hasHeaderActions ? '' : ' desktop-only'}`}>
                <div className="page-topbar tailor-header">
                    <div className="page-topbar__heading desktop-only">
                        <h2 className="section-title">Tailor Your CV</h2>
                    </div>
                    <div className="page-topbar__actions tailor-header__actions">
                    {recentRuns && recentRuns.length > 0 && (
                        <div className="tailor-recent-wrap">
                            <button
                                type="button"
                                className="btn btn-sm"
                                onClick={() => setShowRecentMenu((v) => !v)}
                            >
                                Recent ({recentRuns.length}) ▾
                            </button>
                            {showRecentMenu && (
                                <div className="tailor-recent-menu" data-testid="recent-runs-menu">
                                    <div className="tailor-recent-list">
                                        {recentRuns.map((run) => {
                                            const title =
                                                run.jobMetadata?.roleTitle ||
                                                run.report?.job_title ||
                                                'Tailored CV';
                                            const company = run.jobMetadata?.company;
                                            return (
                                                <button
                                                    key={run.id}
                                                    type="button"
                                                    className={`tailor-recent-item ${run.id === activeRunId ? 'active' : ''}`}
                                                    onClick={() => {
                                                        actions.loadRecentRun(run.id, true);
                                                        setShowRecentMenu(false);
                                                    }}
                                                >
                                                    <div className="tailor-recent-title">
                                                        <span>{title}{company ? ` · ${company}` : ''}</span>
                                                        {run.scores && (
                                                            <span className="tailor-recent-score">
                                                                {run.scores.overall}→{run.scores.projected}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div className="tailor-recent-meta">
                                                        <span className={run.savedVersionName ? 'saved' : 'temp'}>
                                                            {run.savedVersionName ? `✓ Saved (${run.savedVersionName})` : '● Temporary'}
                                                        </span>
                                                    </div>
                                                </button>
                                            );
                                        })}
                                    </div>
                                    <div className="tailor-recent-footer">
                                        <span>Browser cache (last 5 runs) · Save as a CV Version to keep permanently.</span>
                                        <button
                                            type="button"
                                            className="tailor-clear-link"
                                            onClick={() => {
                                                actions.clearRecentRuns();
                                                setShowRecentMenu(false);
                                            }}
                                        >
                                            Clear
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}
                    {hasResult && (
                        <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            onClick={() => actions.openStudio('overview')}
                        >
                            ✦ Open Tailored CV{isDraftModified ? ' (Edited)' : ''}
                        </button>
                    )}
                </div>
                </div>
            </div>

            <div className="page-scroll-body tailor-scroll-body">
            <AiCandidateNudge compact />

            <div className="tailor-compact-grid">
                {/* Card 1: Job Source */}
                <div className="card" data-tour="tailor-job-input">
                    <div className="tailor-card-head">
                        <div className="card-title">Job Source</div>
                        <span className="tailor-hint-badge">URL · Plain text · JSON</span>
                    </div>

                    <div className="tailor-url-row">
                        <input
                            className={`field-input${(urlInputError || failedFetchReason) ? ' field-input--error' : ''}`}
                            aria-invalid={Boolean(urlInputError || failedFetchReason)}
                            type="url"
                            placeholder="https://jobs..."
                            aria-label="Job Posting URL"
                            value={jobUrl}
                            onChange={(e) => {
                                actions.setJobUrl(e.target.value);
                                if (urlInputError) setUrlInputError('');
                            }}
                            onPaste={(e) => {
                                if (urlInputError) setUrlInputError('');
                                actions.handleJobUrlPaste(e);
                            }}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleFetchClick();
                                }
                            }}
                        />
                        <button
                            type="button"
                            className="btn"
                            disabled={isFetchingJob || isFetchBlocked}
                            title={isFetchBlocked ? failedFetchReason : undefined}
                            onClick={handleFetchClick}
                        >
                            {isFetchingJob ? 'Fetching…' : isFetchBlocked ? 'Unavailable' : 'Fetch'}
                        </button>
                    </div>
                    {urlInputError && (
                        <div className="field-error-msg" role="alert">
                            {urlInputError}
                        </div>
                    )}
                    {!failedFetchReason && showDesktopSnapJobHint && (
                        <div className="tailor-snapjob-hint" data-testid="tailor-snapjob-hint">
                            <img
                                src="/snapjob-icon.png"
                                alt=""
                                aria-hidden="true"
                                width="16"
                                height="16"
                                className="tailor-snapjob-hint__icon"
                            />
                            <span>
                                Tip: Capture any job in 1s with{' '}
                                <a
                                    href={SNAPJOB_EXTENSION_URL}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="tailor-snapjob-hint__link"
                                >
                                    SnapJob Chrome Extension ↗
                                </a>{' '}
                                (<kbd className="jp-kbd">Alt</kbd>+<kbd className="jp-kbd">Shift</kbd>+<kbd className="jp-kbd">C</kbd>, then <kbd className="jp-kbd">Ctrl</kbd>+<kbd className="jp-kbd">V</kbd> here).
                            </span>
                        </div>
                    )}
                    {failedFetchReason && (
                        <>
                            <div className="app-link-fetch-error" role="alert" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                <AlertTriangleIcon size={13} />
                                <span>{failedFetchReason}</span>
                                <a
                                    href={getErrorHelpUrl('url-fetch-blocked')}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="error-help-link"
                                >
                                    Learn why ↗
                                </a>
                            </div>
                            <SnapJobFallbackCallout
                                jobUrl={jobUrl}
                                pasteTarget="anywhere here to auto-fill"
                            />
                        </>
                    )}

                    {jobMetadata && (jobMetadata.roleTitle || jobMetadata.company || jobMetadata.location) && (
                        <div className="tailor-meta-bar" data-testid="job-metadata-bar">
                            {jobMetadata.source && (
                                <span className="tailor-meta-source">{jobMetadata.source}</span>
                            )}
                            {jobMetadata.roleTitle && (
                                <span className="tailor-meta-pill">
                                    <strong>{jobMetadata.roleTitle}</strong>
                                </span>
                            )}
                            {jobMetadata.company && (
                                <>
                                    {jobMetadata.roleTitle && <span className="tailor-meta-sep">·</span>}
                                    <span className="tailor-meta-pill">{jobMetadata.company}</span>
                                </>
                            )}
                            {jobMetadata.location && (
                                <>
                                    <span className="tailor-meta-sep">·</span>
                                    <span className="tailor-meta-pill">{jobMetadata.location}</span>
                                </>
                            )}
                            <button
                                type="button"
                                className="tailor-meta-clear"
                                title="Clear job metadata"
                                aria-label="Clear job metadata"
                                onClick={actions.clearJobMetadata}
                            >
                                ✕
                            </button>
                        </div>
                    )}

                    <div className="tailor-desc-label-row">
                        <div className="field-label">Job Requirements</div>
                        <div className="tailor-desc-label-actions">
                            <QuickPasteButton
                                variant="label"
                                label="Paste"
                                ariaLabel="Paste into Job Requirements"
                                title="Paste from clipboard into Job Requirements"
                                onPasteText={(text) => {
                                    setUrlInputError('');
                                    actions.setJobDescription(text);
                                }}
                            />
                            {(jobDescription || jobUrl || jobMetadata) && (
                                <button
                                    type="button"
                                    className="tailor-clear-link"
                                    onClick={actions.clearJobInput}
                                >
                                    Clear
                                </button>
                            )}
                        </div>
                    </div>

                    <textarea
                        className="textarea tailor-textarea"
                        placeholder="Paste job description text or structured job JSON here..."
                        value={jobDescription}
                        onChange={(e) => actions.setJobDescription(e.target.value)}
                        onPaste={actions.handleJobPaste}
                    />
                </div>

                {/* Card 2: CV & Tailoring Config */}
                <div className="card" data-tour="tailor-cv-source">
                    <div className="tailor-card-head">
                        <div className="card-title">Your CV &amp; Settings</div>
                    </div>

                    <div className="field-label" style={{ marginBottom: '5px' }}>CV Source</div>
                    <div className="tailor-segmented" role="radiogroup" aria-label="CV Source">
                        <button
                            type="button"
                            role="radio"
                            aria-checked={useProfileCv}
                            className={`tailor-seg-btn ${useProfileCv ? 'active' : ''}`}
                            onClick={() => actions.setUseProfileCv(true)}
                        >
                            My CVs
                        </button>
                        <button
                            type="button"
                            role="radio"
                            aria-checked={!useProfileCv}
                            className={`tailor-seg-btn ${!useProfileCv ? 'active' : ''}`}
                            onClick={() => actions.setUseProfileCv(false)}
                        >
                            Upload PDF
                        </button>
                    </div>

                    {useProfileCv ? (
                        <div className="tailor-cv-status">
                            {cvVersions && cvVersions.length > 0 ? (
                                <select
                                    className="tailor-cv-version-select"
                                    aria-label="My CV Version"
                                    value={selectedCvVersion?.id || ''}
                                    onChange={(e) => actions.setSelectedCvVersionId(e.target.value)}
                                >
                                    {cvVersions.map((v) => (
                                        <option key={v.id} value={v.id}>
                                            {v.isDefault ? `★ ${v.name} (Default)` : v.name}
                                        </option>
                                    ))}
                                </select>
                            ) : (
                                <span>✓ Using Default CV</span>
                            )}
                            <button
                                type="button"
                                className="tailor-cv-link"
                                onClick={() =>
                                    window.dispatchEvent(new CustomEvent('jobpilot:navigate', { detail: 'cv-editor' }))
                                }
                            >
                                CV Editor ↗
                            </button>
                        </div>
                    ) : (
                        <div
                            className="tailor-drop-compact"
                            onClick={() => refs.fileInputRef.current?.click()}
                        >
                            <span className="tailor-drop-compact__name">{cvFile ? <><FileTextIcon size={14} /> <span className="tailor-drop-compact__text">{cvFile.name}</span></> : 'Drop or click to upload PDF'}</span>
                            {cvFile && (
                                <button
                                    type="button"
                                    className="tailor-meta-clear"
                                    aria-label="Remove uploaded CV"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        actions.clearCvFile();
                                    }}
                                >
                                    ✕
                                </button>
                            )}
                            <input
                                type="file"
                                ref={fileInputRef}
                                accept=".pdf"
                                style={{ display: 'none' }}
                                onChange={actions.handleFileUpload}
                            />
                        </div>
                    )}

                    <div className="tailor-config-row" data-tour="tailor-focus-mode">
                        <div className="field-label">Tailoring Focus</div>
                        <select
                            className="field-input"
                            value={tailorFocus}
                            onChange={(e) => actions.setTailorFocus(e.target.value)}
                        >
                            <option value="full">Full tailor — all sections (recommended)</option>
                            <option value="skills">Highlight matching skills</option>
                            <option value="reorder">Reorder experience &amp; projects by relevance</option>
                            <option value="summary">Adjust summary / objective only</option>
                        </select>
                    </div>

                    <div className="tailor-config-row">
                        <div className="field-label">
                            <span>Pipeline Mode</span>
                            {pipelineMode !== initialPipelineMode ? (
                                <span
                                    onClick={async () => {
                                        try {
                                            const newRouting = {
                                                ...settings.ai_routing,
                                                cvTailoring: {
                                                    ...settings.ai_routing?.cvTailoring,
                                                    pipeline_mode: pipelineMode,
                                                },
                                            };
                                            await saveAiRouting(newRouting);
                                        } catch (e) {
                                            console.error('Failed to save default mode', e);
                                            addToast?.('Failed to save default tailoring mode. Please try again.', 'error');
                                        }
                                    }}
                                    style={{ fontSize: '11px', color: '#3b82f6', fontWeight: 700, cursor: 'pointer' }}
                                >
                                    Set as Default
                                </span>
                            ) : (
                                <span style={{ fontSize: '11px', color: '#10b981', fontWeight: 700 }}>
                                    ✓ Default
                                </span>
                            )}
                        </div>
                        <div className="tailor-segmented">
                            <button
                                type="button"
                                title="3-stage pipeline: Strategy & Scoring → CV Restructurer → ATS Audit & Polish"
                                className={`tailor-seg-btn ${pipelineMode === 'standard' ? 'active' : ''}`}
                                onClick={() => actions.setPipelineMode('standard')}
                            >
                                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke={pipelineMode === 'standard' ? '#8b5cf6' : 'currentColor'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M9.5 2A2.5 2.5 0 0 1 12 4.5v15a2.5 2.5 0 0 1-4.96.44 2.5 2.5 0 0 1-2.96-3.08 3 3 0 0 1-.34-5.58 2.5 2.5 0 0 1 1.32-4.24 2.5 2.5 0 0 1 1.98-3A2.5 2.5 0 0 1 9.5 2Z" />
                                    <path d="M14.5 2A2.5 2.5 0 0 0 12 4.5v15a2.5 2.5 0 0 0 4.96.44 2.5 2.5 0 0 0 2.96-3.08 3 3 0 0 0 .34-5.58 2.5 2.5 0 0 0-1.32-4.24 2.5 2.5 0 0 0-1.98-3A2.5 2.5 0 0 0 14.5 2Z" />
                                </svg>
                                Deep
                            </button>
                            <button
                                type="button"
                                title="Single-shot tailoring (1 LLM call — fastest & lowest quota usage)"
                                className={`tailor-seg-btn ${pipelineMode === 'fast' ? 'active' : ''}`}
                                onClick={() => actions.setPipelineMode('fast')}
                            >
                                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke={pipelineMode === 'fast' ? '#eab308' : 'currentColor'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
                                </svg>
                                Fast
                            </button>
                        </div>
                    </div>
                </div>

                {/* Card 3: Compact AI Engine Bar */}
                <div className="card tailor-engine-card" data-tour="tailor-engine">
                    <div className="tailor-engine-top">
                        <div className="tailor-engine-meta">
                            <ProviderBadge feature="cvTailoring" />
                            {hasAnyAiKey && (
                                <span className="tailor-token-pill">
                                    {isCalculatingTokens ? (
                                        <>
                                            <InlineSpinner size="xs" tone="inherit" label="Calculating tokens" />
                                            <span>Calculating tokens…</span>
                                        </>
                                    ) : (
                                        `~${estimatedTokens.toLocaleString()} ctx tokens`
                                    )}
                                </span>
                            )}
                            {!hasAnyAiKey && !settingsLoading && (
                                <span style={{ fontSize: '12.5px', color: '#666' }}>
                                    API key not configured —{' '}
                                    <span
                                        className="ai-settings-link"
                                        role="button"
                                        style={{ color: '#0f6e56', cursor: 'pointer', textDecoration: 'underline' }}
                                        onClick={() => navigateToSettings('ai')}
                                    >
                                        go to Settings
                                    </span>
                                </span>
                            )}
                        </div>

                        {hasAnyAiKey && (
                            <div className="tailor-agents-compact">
                                {pipelineMode === 'fast' ? (
                                    <span className="tailor-fast-chip" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}><ZapIcon size={12} /> Fast · Single-Shot</span>
                                ) : (
                                    DEEP_PIPELINE_STAGES.map((name) => (
                                        <span key={name} className="ai-agent-chip">{name}</span>
                                    ))
                                )}
                                {tailorFocus && tailorFocus !== 'full' && (
                                    <span className="ai-agent-chip">
                                        {FOCUS_CHIP_LABELS[tailorFocus] || tailorFocus}
                                    </span>
                                )}
                            </div>
                        )}

                        <button
                            id="run-ai-tailor-btn"
                            type="button"
                            className={`btn btn-primary tailor-run-btn${!aiReady && !settingsLoading ? (isBlockedInvalid ? ' btn-ai-blocked btn-ai-blocked--invalid' : ' btn-ai-blocked') : ''}`}
                            onClick={actions.runAITailor}
                            disabled={isProcessing || isFetchingJob || !aiReady || settingsLoading}
                            title={!aiReady && !settingsLoading ? (tailorAi.blockReason || undefined) : undefined}
                        >
                            {isProcessing ? 'Running pipeline…' : '✦ Run AI Tailor'}
                        </button>
                    </div>

                    {isProcessing && (
                        <div className="tailor-progress-strip" data-testid="tailor-progress-strip">
                            <div className="tailor-progress-top">
                                <span className="tailor-spinner" />
                                <span className="tailor-progress-label">
                                    {progress?.step > 0 && progress?.totalSteps > 1
                                        ? `Step ${progress.step}/${progress.totalSteps} · ${progress.label}`
                                        : (progress?.label || statusMessage || 'Tailoring your CV…')}
                                </span>
                                {elapsedSeconds > 0 && (
                                    <span className="tailor-elapsed-pill">{elapsedSeconds}s</span>
                                )}
                            </div>
                            <div className="tailor-progress-track">
                                <div
                                    className={`tailor-progress-fill ${!progress?.step ? 'indeterminate' : ''}`}
                                    style={
                                        progress?.step > 0 && progress?.totalSteps > 0
                                            ? { width: `${Math.min(95, Math.round((progress.step / progress.totalSteps) * 100))}%` }
                                            : undefined
                                    }
                                />
                            </div>
                            {progress?.fallbackNotice && (
                                <div className="tailor-fallback-pill" data-testid="live-fallback-notice" style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                                    <ZapIcon size={12} /> {progress.fallbackNotice}
                                </div>
                            )}
                        </div>
                    )}

                    {(errorMsg || activeProviderHealth) && (
                        <div className="tailor-error-banner" role="alert" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}>
                            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', flex: 1 }}>
                                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ marginTop: '1px', flexShrink: 0 }}>
                                    <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                                    <line x1="12" y1="9" x2="12" y2="13" />
                                    <line x1="12" y1="17" x2="12.01" y2="17" />
                                </svg>
                                <span>{errorMsg || activeProviderHealth?.message}</span>
                            </div>
                            <div className="ai-health-banner__actions">
                                {isBlockedInvalid && tailorAi.alternativeProvider && (
                                    <button
                                        type="button"
                                        className="btn btn-sm"
                                        onClick={async () => {
                                            try {
                                                const nextProv = tailorAi.alternativeProvider;
                                                await saveAiRouting({
                                                    ...settings?.ai_routing,
                                                    cvTailoring: {
                                                        ...(settings?.ai_routing?.cvTailoring || {}),
                                                        provider: nextProv,
                                                        model: '',
                                                    },
                                                });
                                            } catch {
                                                addToast?.('Failed to switch AI provider. Please try again.', 'error');
                                            }
                                        }}
                                    >
                                        Switch to {prettyProviderName(tailorAi.alternativeProvider)}
                                    </button>
                                )}
                                <button
                                    type="button"
                                    className="btn btn-sm"
                                    onClick={() => navigateToSettings('ai', activeProvider)}
                                >
                                    {isBlockedInvalid ? 'Update Key in Settings' : 'Open AI Settings'}
                                </button>
                                <a
                                    href={getAiErrorHelpUrl(activeProviderHealth?.status, errorMsg || activeProviderHealth?.message)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="error-help-link"
                                >
                                    Learn why ↗
                                </a>
                            </div>
                        </div>
                    )}

                    {hasResult && (
                        <div className="tailor-result-strip" data-testid="tailor-result-strip">
                            <div className="tailor-result-summary">
                                <strong>Tailored CV Ready</strong>
                                {scores && (
                                    <span className="tailor-score-badge">
                                        Score {scores.overall} → {scores.projected}
                                    </span>
                                )}
                                {(report?.job_title || jobMetadata?.roleTitle) && (
                                    <span style={{ color: 'var(--t2)' }}>
                                        Target: {report?.job_title || jobMetadata?.roleTitle}
                                        {jobMetadata?.company ? ` @ ${jobMetadata.company}` : ''}
                                    </span>
                                )}
                                {savedVersionName ? (
                                    <span
                                        className="studio-saved-badge"
                                        title={`Saved as CV version "${savedVersionName}"`}
                                    >
                                        ✓ Saved
                                    </span>
                                ) : (
                                    <span
                                        className="studio-draft-badge"
                                        title="Temporary browser cache — click Save Version to keep permanently"
                                    >
                                        ● Temporary
                                    </span>
                                )}
                                {report?.fallback_used && report?.provider_used && (
                                    <span className="tailor-fallback-badge" title={report.fallback_notice || ''} style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                        <ZapIcon size={11} /> via {report.provider_used} (fallback)
                                    </span>
                                )}
                                {isDraftModified && (
                                    <span className="tailor-hint-badge">Edited</span>
                                )}
                            </div>
                            <div className="tailor-result-actions">
                                <button
                                    type="button"
                                    className="btn btn-sm btn-primary"
                                    onClick={() => actions.openStudio('overview')}
                                >
                                    View Output
                                </button>
                                <button
                                    type="button"
                                    className="btn btn-sm"
                                    style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                                    onClick={() => actions.openStudio('edit')}
                                >
                                    <EditIcon size={13} /> Edit Tailored CV
                                </button>
                                {canSaveVersion && (
                                    <button
                                        type="button"
                                        className="btn btn-sm"
                                        onClick={() => setShowQuickSaveModal(true)}
                                    >
                                        Save Version
                                    </button>
                                )}
                                <button type="button" className="btn btn-sm" onClick={actions.handleCopy}>
                                    Copy MD
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            </div>
            </div>

            <TailoredCvModal
                isOpen={isStudioOpen}
                initialTab={studioInitialTab}
                onClose={actions.closeStudio}
                draftCvData={draftCvData}
                draftPersonalInfo={draftPersonalInfo}
                isModified={isDraftModified}
                rawMarkdown={currentMarkdown}
                report={report}
                scores={scores}
                jobMetadata={jobMetadata}
                onUpdateSection={actions.updateDraftSection}
                onUpdatePersonalInfo={actions.updateDraftPersonalInfo}
                onResetDraft={actions.resetDraftToAi}
                onApplySectionToMaster={
                    handleProfileChange
                        ? (key, val) => handleProfileChange(`cvData.${key}`, val)
                        : null
                }
                onCopyMarkdown={actions.handleCopy}
                onDownloadMarkdown={actions.handleDownload}
                cvVersions={cvVersions}
                maxCvVersions={maxCvVersions}
                canCreateCvVersion={canCreateCvVersion}
                savedVersionName={savedVersionName}
                onSaveAsCvVersion={canSaveVersion ? createVersion : null}
                onSavedAsCvVersion={actions.markCurrentRunSaved}
            />

            {canSaveVersion && (
                <SaveTailoredVersionModal
                    isOpen={showQuickSaveModal}
                    onClose={() => setShowQuickSaveModal(false)}
                    versions={cvVersions}
                    maxVersions={maxCvVersions}
                    canCreateMore={canCreateCvVersion}
                    draftCvData={draftCvData}
                    draftPersonalInfo={draftPersonalInfo}
                    jobMetadata={jobMetadata}
                    report={report}
                    onSaveVersion={createVersion}
                    onSaved={actions.markCurrentRunSaved}
                />
            )}
        </div>
    );
};

export default TailorPage;
