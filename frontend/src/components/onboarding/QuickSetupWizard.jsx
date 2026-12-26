import React, { useState, useRef, useLayoutEffect, useEffect, useCallback } from 'react';
import { useOnboarding } from './OnboardingProvider';
import { useCvVersions } from '../../hooks/useCvVersions';
import { useApplications } from '../../hooks/useApplications';
import { useSettings } from '../../hooks/useSettings';
import { useProfile } from '../../hooks/useProfile';
import { useSkills } from '../../hooks/useSkills';
import { SKILL_CATEGORIES } from '../candidate-data/SkillsSection';
import { useExperience } from '../../hooks/useExperience';
import { useToast } from '../ToastProvider';
import CsvColumnMappingModal from '../CsvColumnMappingModal';
import CsvImportConflictModal from '../CsvImportConflictModal';
import CvImportReview from '../CvImportReview';
import ProviderKeyGuide from './ProviderKeyGuide';
import { DEFAULT_TIMEZONE, TIMEZONE_OPTIONS, detectBrowserTimezoneOption } from '../../utils/helpers';
import { getFriendlyApiError } from '../../utils/inputValidation';

const hasPopulatedCvData = (cvData) => {
    if (!cvData || typeof cvData !== 'object') return false;
    return Object.values(cvData).some(
        (val) => typeof val === 'string' && val.replace(/<[^>]+>/g, '').trim().length > 0
    );
};

const PROVIDER_META = {
    groq: { label: 'Groq (Free tier)', placeholder: 'gsk_...', regex: /^gsk_.{20,}$/ },
    gemini: { label: 'Google Gemini (Free tier)', placeholder: 'AIza...', regex: /^AIza.{30,}$/ },
    openai: { label: 'OpenAI (Paid API)', placeholder: 'sk-...', regex: /^sk-.{20,}$/ },
    claude: { label: 'Anthropic Claude (Paid API)', placeholder: 'sk-ant-...', regex: /^sk-ant-.{20,}$/ },
};

const QuickSetupWizard = () => {
    const onboarding = useOnboarding();
    const { addToast } = useToast();
    const { versions: cvVersions = [], defaultVersion, importCvFile, updateVersion } = useCvVersions();
    const { profile = {}, handleProfileChange } = useProfile();
    const { skills = [], addSkill } = useSkills();
    const { projects = [] } = useExperience();
    const {
        handleUpload,
        isUploadingCsv,
        isImportingCsv,
        pendingCsvImport,
        pendingCsvConflict,
        confirmCsvImport,
        resolveCsvConflict,
        cancelCsvImport,
    } = useApplications();
    const { settings, saveAiToken, saveTimezone, saving: savingSettings } = useSettings();

    const [step, setStep] = useState(0);
    const [stepDirection, setStepDirection] = useState('forward');
    const [timezoneOverride, setTimezoneOverride] = useState(null);
    const [timezoneSaved, setTimezoneSaved] = useState(false);
    const [cvUploading, setCvUploading] = useState(false);
    const [importedCvName, setImportedCvName] = useState('');
    const [importedCvResult, setImportedCvResult] = useState(null);
    const [appsImported, setAppsImported] = useState(false);

    const [wantsAi, setWantsAi] = useState(false);
    const [selectedProvider, setSelectedProvider] = useState('groq');
    const [apiKeyInput, setApiKeyInput] = useState('');
    const [aiSavedProvider, setAiSavedProvider] = useState('');
    const [enablePagePrompts, setEnablePagePrompts] = useState(true);

    // Inline quick-entry state for Step 5 (Candidate Data)
    const [targetRolesInput, setTargetRolesInput] = useState(() => String(profile?.roles || ''));
    const [savedRolesLocally, setSavedRolesLocally] = useState(false);
    const [skillInput, setSkillInput] = useState('');
    const [skillCategory, setSkillCategory] = useState('Languages');
    const [savingSkill, setSavingSkill] = useState(false);
    const [addedSkillsCount, setAddedSkillsCount] = useState(0);

    const cvInputRef = useRef(null);
    const sheetInputRef = useRef(null);
    const wizardRef = useRef(null);
    const bodyRef = useRef(null);
    const innerRef = useRef(null);
    const prevBodyHeightRef = useRef(null);
    const heightTimerRef = useRef(null);
    const [apiKeyError, setApiKeyError] = useState('');

    const isWizardOpen = Boolean(onboarding && onboarding.isWizardOpen);

    const captureCurrentBodyHeight = useCallback(() => {
        const body = bodyRef.current;
        if (!body) return;
        const rectHeight = body.getBoundingClientRect?.().height || body.offsetHeight || 0;
        if (rectHeight > 0) {
            prevBodyHeightRef.current = rectHeight;
        }
    }, []);

    const goToStep = useCallback((nextStepOrUpdater) => {
        captureCurrentBodyHeight();
        setStep((prev) => {
            const next = typeof nextStepOrUpdater === 'function' ? nextStepOrUpdater(prev) : nextStepOrUpdater;
            if (next !== prev) {
                setStepDirection(next > prev ? 'forward' : 'backward');
            }
            return next;
        });
    }, [captureCurrentBodyHeight]);

    const animateBodyHeight = useCallback(() => {
        const body = bodyRef.current;
        const inner = innerRef.current;
        if (!body || !inner) return;

        const prefersReducedMotion =
            typeof window !== 'undefined' &&
            typeof window.matchMedia === 'function' &&
            window.matchMedia('(prefers-reduced-motion: reduce)').matches;

        if (prefersReducedMotion) {
            body.style.height = '';
            body.style.overflowY = '';
            return;
        }

        const fromHeight = prevBodyHeightRef.current;
        const innerHeight = inner.offsetHeight || inner.scrollHeight || 0;
        if (!innerHeight) return;

        const computed = typeof window !== 'undefined' && typeof window.getComputedStyle === 'function'
            ? window.getComputedStyle(body)
            : null;
        const padY = computed
            ? (parseFloat(computed.paddingTop) || 0) + (parseFloat(computed.paddingBottom) || 0)
            : 0;
        const naturalHeight = innerHeight + padY;

        // Clamp target height to the available viewport budget inside .onb-wizard
        let maxBodyHeight = naturalHeight;
        const wizard = wizardRef.current;
        if (wizard && typeof window !== 'undefined' && window.innerHeight > 0) {
            const chromeHeight = Array.from(wizard.children)
                .filter((el) => el !== body)
                .reduce((sum, el) => sum + (el.getBoundingClientRect?.().height || el.offsetHeight || 0), 0);
            const budget = Math.floor(window.innerHeight * 0.92) - chromeHeight - 4;
            if (budget > 160) {
                maxBodyHeight = Math.min(naturalHeight, budget);
            }
        }

        if (!fromHeight || Math.abs(fromHeight - maxBodyHeight) < 2) {
            prevBodyHeightRef.current = maxBodyHeight;
            return;
        }

        if (heightTimerRef.current) {
            clearTimeout(heightTimerRef.current);
            heightTimerRef.current = null;
        }

        body.style.transition = 'none';
        body.style.height = `${Math.round(fromHeight)}px`;
        body.style.overflowY = 'hidden';
        // Force reflow so the browser commits the starting height before transitioning
        void body.offsetHeight;

        body.style.transition = '';
        body.style.height = `${Math.round(maxBodyHeight)}px`;
        prevBodyHeightRef.current = maxBodyHeight;

        const releaseHeight = () => {
            if (!bodyRef.current) return;
            bodyRef.current.style.height = '';
            bodyRef.current.style.overflowY = '';
            prevBodyHeightRef.current =
                bodyRef.current.getBoundingClientRect?.().height || bodyRef.current.offsetHeight || maxBodyHeight;
            if (heightTimerRef.current) {
                clearTimeout(heightTimerRef.current);
                heightTimerRef.current = null;
            }
        };

        const onTransitionEnd = (e) => {
            if (e.target === body && e.propertyName === 'height') {
                body.removeEventListener('transitionend', onTransitionEnd);
                releaseHeight();
            }
        };
        body.addEventListener('transitionend', onTransitionEnd);
        heightTimerRef.current = setTimeout(() => {
            body.removeEventListener('transitionend', onTransitionEnd);
            releaseHeight();
        }, 320);
    }, []);

    useEffect(() => () => {
        if (heightTimerRef.current) {
            clearTimeout(heightTimerRef.current);
        }
    }, []);

    const hasAnyKeyNow =
        Boolean(aiSavedProvider) ||
        Boolean(
            settings?.groq_token_set ||
            settings?.gemini_token_set ||
            settings?.openai_token_set ||
            settings?.claude_token_set
        );

    const showCandidateStep = Boolean(wantsAi || hasAnyKeyNow);
    const totalSteps = showCandidateStep ? 5 : 4;
    const currentStep = Math.min(step, totalSteps - 1);

    useLayoutEffect(() => {
        if (!isWizardOpen) {
            prevBodyHeightRef.current = null;
            return;
        }
        if (bodyRef.current) {
            bodyRef.current.scrollTop = 0;
        }
        animateBodyHeight();
    }, [isWizardOpen, currentStep, wantsAi, hasAnyKeyNow, importedCvResult, appsImported, animateBodyHeight]);

    const selectedTimezone =
        timezoneOverride ||
        settings?.timezone ||
        detectBrowserTimezoneOption() ||
        DEFAULT_TIMEZONE;

    const handleTimezoneChange = async (e) => {
        const nextTz = e.target.value;
        setTimezoneOverride(nextTz);
        setTimezoneSaved(false);
        if (typeof saveTimezone !== 'function') return;
        try {
            await saveTimezone(nextTz);
            setTimezoneSaved(true);
        } catch {
            addToast('Failed to update timezone.', 'error');
        }
    };

    if (!isWizardOpen) return null;

    const handleCvFileChange = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        setCvUploading(true);
        try {
            const created = await importCvFile({
                file,
                name: file.name,
                setAsDefault: true,
                replaceVersionId: importedCvResult?.id || null,
                fillEmptyProfile: true,
            });
            setImportedCvName(created?.name || file.name);
            setImportedCvResult(created || { name: file.name, cvData: {} });
            addToast(`Imported "${created?.name || file.name}" as your active CV!`, 'success');
        } catch (err) {
            addToast(getFriendlyApiError(err, 'Failed to import CV file.'), 'error');
        } finally {
            setCvUploading(false);
            if (cvInputRef.current) cvInputRef.current.value = '';
        }
    };

    const handleUpdateImportedCvData = async (versionId, nextCvData) => {
        if (typeof updateVersion !== 'function' || !versionId) return;
        await updateVersion({ id: versionId, cvData: nextCvData });
        setImportedCvResult((prev) => (prev ? { ...prev, cvData: nextCvData } : prev));
    };

    const handleSheetFileChange = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            await handleUpload(e);
            setAppsImported(true);
        } catch {
            // useApplications already displays toast
        } finally {
            if (sheetInputRef.current) sheetInputRef.current.value = '';
        }
    };

    const handleSaveAiKey = async (e) => {
        e.preventDefault();
        const trimmed = apiKeyInput.trim();
        const meta = PROVIDER_META[selectedProvider];
        if (!trimmed) {
            const msg = apiKeyInput.length > 0
                ? 'API key cannot be blank or spaces only.'
                : 'Paste your API key before connecting.';
            setApiKeyError(msg);
            addToast(msg, 'warn');
            return;
        }
        if (meta?.regex && !meta.regex.test(trimmed)) {
            const msg = `Key format doesn't match ${selectedProvider}. Click (i) to check how to get one.`;
            setApiKeyError(msg);
            addToast(msg, 'error');
            return;
        }
        setApiKeyError('');
        try {
            await saveAiToken(selectedProvider, trimmed);
            setAiSavedProvider(selectedProvider);
            setApiKeyInput('');
            addToast(`${selectedProvider.toUpperCase()} API key connected!`, 'success');
        } catch (err) {
            const msg = err?.response?.data?.error || 'Could not validate or save API key.';
            setApiKeyError(msg);
            addToast(msg, 'error');
        }
    };

    const handleSaveTargetRoles = (e) => {
        e.preventDefault();
        const trimmed = targetRolesInput.trim();
        if (!trimmed) {
            addToast('Enter at least one target role title first.', 'warn');
            return;
        }
        if (typeof handleProfileChange === 'function') {
            handleProfileChange('roles', trimmed);
        }
        setSavedRolesLocally(true);
        addToast('Saved target roles to Candidate Data.', 'success');
    };

    const handleQuickAddSkill = async (e) => {
        e.preventDefault();
        const trimmed = skillInput.trim();
        if (!trimmed || typeof addSkill !== 'function') return;
        setSavingSkill(true);
        try {
            await addSkill(trimmed, skillCategory);
            setSkillInput('');
            setAddedSkillsCount((c) => c + 1);
            addToast(`Added skill "${trimmed}" to Candidate Data.`, 'success');
        } catch (err) {
            addToast(err?.response?.data?.message || 'Failed to add skill.', 'error');
        } finally {
            setSavingSkill(false);
        }
    };

    const handleFinish = ({ openCandidateData = false, candidateSubTab = 'career', startTour = false } = {}) => {
        onboarding.updatePreferences({ showPagePrompts: enablePagePrompts });
        onboarding.completeWizard({ startPageTour: startTour && !openCandidateData });
        if (openCandidateData) {
            window.dispatchEvent(
                new CustomEvent('jobpilot:navigate', {
                    detail: { tab: 'candidate-data', subTab: candidateSubTab },
                })
            );
        }
    };

    const hasCvReady = Boolean(
        importedCvName ||
        defaultVersion?.name ||
        cvVersions.length > 0 ||
        hasPopulatedCvData(defaultVersion?.cvData) ||
        hasPopulatedCvData(profile?.cvData)
    );
    const activeCvLabel =
        importedCvName ||
        defaultVersion?.name ||
        cvVersions[0]?.name ||
        profile?.cv ||
        'Active CV';

    const hasCareerGoals = Boolean(
        savedRolesLocally ||
        String(profile?.roles || '').trim() ||
        (Array.isArray(profile?.experiences) && profile.experiences.length > 0)
    );
    const totalSkillsCount = Math.max(skills.length, addedSkillsCount);
    const hasSkills = totalSkillsCount > 0;
    const hasProjects = projects.length > 0;

    const firstIncompleteSubTab = !hasCvReady
        ? 'cv'
        : !hasCareerGoals
            ? 'career'
            : !hasSkills
                ? 'skills'
                : !hasProjects
                    ? 'portfolio'
                    : 'career';

    const stepTitles = [
        'Welcome to JobPilot',
        'Load Your Existing CV (PDF or DOCX)',
        'Import Your Applications Sheet (Optional)',
        'Optional: AI Setup',
        'Complete Your Candidate Data',
    ];

    return (
        <>
            <div
                className="onb-wizard-overlay"
                role="dialog"
                aria-modal="true"
                aria-label="JobPilot Quick Setup Wizard"
                data-testid="quick-setup-wizard"
            >
                <div className="onb-wizard" ref={wizardRef}>
                    <div className="onb-wizard__header">
                        <div key={`hdr-${currentStep}`} className="onb-wizard__header-text">
                            <div className="onb-wizard__eyebrow">Quick Setup · Step {currentStep + 1} of {totalSteps}</div>
                            <h2 className="onb-wizard__title">{stepTitles[currentStep]}</h2>
                        </div>
                        <button
                            type="button"
                            className="modal-close"
                            onClick={onboarding.remindLaterWizard}
                            aria-label="Close setup wizard"
                            title="Remind me later"
                        >
                            ×
                        </button>
                    </div>

                    <div className="onb-wizard__progress" aria-hidden="true">
                        {Array.from({ length: totalSteps }).map((_, idx) => (
                            <div
                                key={idx}
                                className={`onb-wizard__step-bar ${
                                    idx < currentStep ? 'is-done' : idx === currentStep ? 'is-active' : ''
                                }`}
                            />
                        ))}
                    </div>

                    <div className="onb-wizard__body" ref={bodyRef}>
                        <div
                            key={currentStep}
                            ref={innerRef}
                            className={`onb-wizard__step-inner onb-wizard__step-inner--${stepDirection}`}
                            data-testid="wizard-step-panel"
                            data-direction={stepDirection}
                        >
                        {currentStep === 0 && (
                            <>
                                <p className="onb-wizard__lead">
                                    Let&apos;s get your workspace ready in under a minute. Everything here is optional — you can skip any step or replay this guide anytime in <strong>Settings → General</strong>.
                                </p>
                                <div className="onb-tier-grid">
                                    <div className="onb-tier-card">
                                        <div className="onb-tier-card__label">Core Workspace</div>
                                        <ul>
                                            <li><strong>Applications Tracker</strong> — add roles or import sheets</li>
                                            <li><strong>CV Editor</strong> — import PDF/DOCX &amp; export themes</li>
                                            <li><strong>Interview Insights</strong> — track rounds &amp; reflections</li>
                                            <li><strong>Network Edge &amp; Analytics</strong> — contacts &amp; funnel stats</li>
                                        </ul>
                                    </div>
                                    <div className="onb-tier-card onb-tier-card--power">
                                        <div className="onb-tier-card__label">Power Tools (Optional)</div>
                                        <ul>
                                            <li><strong>AI CV Tailoring</strong> — match resumes to any job link</li>
                                            <li><strong>Auto Job Search</strong> — career site &amp; RSS monitoring</li>
                                            <li><strong>Candidate Data</strong> — career profile read by AI</li>
                                            <li><strong>Email Auto-Sync</strong> — auto-update statuses via IMAP</li>
                                        </ul>
                                    </div>
                                </div>

                                <div className="onb-tz-row" data-testid="wizard-timezone-picker">
                                    <div className="onb-tz-row__text">
                                        <label htmlFor="onb-timezone-select" className="onb-tz-row__label">
                                            Your Timezone
                                        </label>
                                        <span className="onb-tz-row__hint">
                                            Sets date formats, interview reminders, and mail filter language defaults.
                                        </span>
                                    </div>
                                    <div className="onb-tz-row__control">
                                        <select
                                            id="onb-timezone-select"
                                            className="field-input onb-tz-select"
                                            value={selectedTimezone}
                                            onChange={handleTimezoneChange}
                                            disabled={savingSettings}
                                        >
                                            {TIMEZONE_OPTIONS.map((opt) => (
                                                <option key={opt.value} value={opt.value}>
                                                    {opt.label}
                                                </option>
                                            ))}
                                        </select>
                                        {timezoneSaved && (
                                            <span className="onb-tz-saved" role="status">✓ Saved</span>
                                        )}
                                    </div>
                                </div>
                            </>
                        )}

                        {currentStep === 1 && (
                            <>
                                <p className="onb-wizard__lead">
                                    Upload your current resume as a <strong>.pdf</strong> or <strong>.docx</strong> file to automatically populate your CV Editor and fill empty contact details.
                                </p>

                                {!importedCvResult ? (
                                    <div
                                        className="onb-dropzone"
                                        onClick={() => !cvUploading && cvInputRef.current?.click()}
                                        role="button"
                                        tabIndex={0}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter' || e.key === ' ') {
                                                e.preventDefault();
                                                if (!cvUploading) cvInputRef.current?.click();
                                            }
                                        }}
                                    >
                                        <div className="onb-dropzone__title">
                                            {cvUploading ? 'Importing & parsing your CV…' : 'Click to upload PDF or Word (.docx) CV'}
                                        </div>
                                        <div className="onb-dropzone__sub">
                                            Max 5 MB · Auto-detects Summary, Skills, Experience, Projects &amp; Education
                                        </div>
                                    </div>
                                ) : (
                                    <CvImportReview
                                        inline
                                        importedVersion={importedCvResult}
                                        profile={profile}
                                        onSavePersonalInfo={handleProfileChange}
                                        onUpdateCvData={handleUpdateImportedCvData}
                                        onReupload={() => !cvUploading && cvInputRef.current?.click()}
                                    />
                                )}
                                <input
                                    ref={cvInputRef}
                                    type="file"
                                    accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                                    style={{ display: 'none' }}
                                    onChange={handleCvFileChange}
                                />

                                {!importedCvResult && (
                                    <div className="onb-callout">
                                        Prefer starting from scratch? Skip this step and build your resume directly inside <strong>CV Editor</strong> with 6 ATS-friendly PDF themes.
                                    </div>
                                )}
                            </>
                        )}

                        {currentStep === 2 && (
                            <>
                                <p className="onb-wizard__lead">
                                    Already tracking applications in Excel or Google Sheets? Import your <strong>.csv</strong> or <strong>.xlsx</strong> file right now — you&apos;ll be able to verify column mappings before saving.
                                </p>

                                <div
                                    className="onb-dropzone"
                                    onClick={() => !(isUploadingCsv || isImportingCsv) && sheetInputRef.current?.click()}
                                    role="button"
                                    tabIndex={0}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter' || e.key === ' ') {
                                            e.preventDefault();
                                            if (!(isUploadingCsv || isImportingCsv)) sheetInputRef.current?.click();
                                        }
                                    }}
                                >
                                    <div className="onb-dropzone__title">
                                        {isUploadingCsv || isImportingCsv
                                            ? 'Reading spreadsheet…'
                                            : 'Click to upload Applications (.csv or .xlsx)'}
                                    </div>
                                    <div className="onb-dropzone__sub">
                                        Supports custom columns (Company, Role, Status, Link, Date, Referral)
                                    </div>
                                    <input
                                        ref={sheetInputRef}
                                        type="file"
                                        accept=".csv,.xlsx,.xls"
                                        style={{ display: 'none' }}
                                        onChange={handleSheetFileChange}
                                    />
                                </div>

                                {appsImported && !pendingCsvImport && (
                                    <div className="onb-success-box">
                                        <span>✓ Spreadsheet uploaded! You can inspect or edit entries anytime in Applications.</span>
                                    </div>
                                )}

                                <div className="onb-callout">
                                    Starting fresh? No problem — click <strong>Next</strong> and add jobs one-by-one (or paste a job link to auto-fill details).
                                </div>

                                <div className="onb-callout" style={{ background: '#f8fafc', borderColor: '#cbd5e1' }}>
                                    <strong>Optional Tip — Faster Job Logging with SnapJob:</strong> Install the{' '}
                                    <a
                                        href="https://chromewebstore.google.com/detail/snapjob-%E2%80%94-job-description/denapoknnomfomnehagmhninkdhblaeh"
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        style={{ fontWeight: 600 }}
                                    >
                                        SnapJob Chrome Extension ↗
                                    </a>{' '}
                                    (built for JobPilot). On any job posting, press <kbd className="jp-kbd">Alt</kbd>+<kbd className="jp-kbd">Shift</kbd>+<kbd className="jp-kbd">C</kbd>, then press <kbd className="jp-kbd">Ctrl</kbd>+<kbd className="jp-kbd">V</kbd> directly on the Applications page (or inside New Application) to auto-fill every field in one second.
                                </div>
                            </>
                        )}

                        {currentStep === 3 && (
                            <>
                                <p className="onb-wizard__lead">
                                    JobPilot works completely fine without AI. If you want <strong>CV Tailoring</strong>, <strong>AI Role-Fit Analysis</strong>, <strong>Mail Creation</strong>, or <strong>Interview Insights</strong>, connect a free or paid API key below.
                                </p>

                                <div className="onb-ai-toggle-row">
                                    <div>
                                        <strong style={{ fontSize: '13.5px', display: 'block' }}>Planning to use AI features?</strong>
                                        <span style={{ fontSize: '12px', color: 'var(--t2)' }}>
                                            Groq and Google Gemini both offer free tiers to get started.
                                        </span>
                                    </div>
                                    <label className="smtp-toggle" htmlFor="onb-wants-ai-toggle">
                                        <input
                                            id="onb-wants-ai-toggle"
                                            type="checkbox"
                                            checked={wantsAi || hasAnyKeyNow}
                                            onChange={(e) => {
                                                captureCurrentBodyHeight();
                                                setWantsAi(e.target.checked);
                                            }}
                                        />
                                        <span className="smtp-toggle-track" />
                                    </label>
                                </div>

                                {(wantsAi || hasAnyKeyNow) && (
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                        {hasAnyKeyNow ? (
                                            <div className="onb-success-box">
                                                <span>✓ AI provider connected! You can manage or add more keys in Settings → AI Integration.</span>
                                            </div>
                                        ) : (
                                            <form
                                                onSubmit={handleSaveAiKey}
                                                style={{
                                                    display: 'flex',
                                                    flexDirection: 'column',
                                                    gap: '10px',
                                                    padding: '12px',
                                                    border: '1px solid var(--border)',
                                                    borderRadius: 'var(--r)',
                                                    background: 'var(--bg)',
                                                }}
                                            >
                                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                                                    <select
                                                        className="field-input"
                                                        aria-label="Select AI provider"
                                                        value={selectedProvider}
                                                        onChange={(e) => setSelectedProvider(e.target.value)}
                                                        style={{ width: 'auto', minWidth: '210px' }}
                                                    >
                                                        {Object.entries(PROVIDER_META).map(([key, meta]) => (
                                                            <option key={key} value={key}>{meta.label}</option>
                                                        ))}
                                                    </select>
                                                    <ProviderKeyGuide
                                                        provider={selectedProvider}
                                                        align="right"
                                                        label="How to get key"
                                                    />
                                                </div>
                                                <div style={{ display: 'flex', gap: '8px' }}>
                                                    <input
                                                        type="password"
                                                        className={`field-input${apiKeyError ? ' field-input--error' : ''}`}
                                                        aria-invalid={Boolean(apiKeyError)}
                                                        placeholder={PROVIDER_META[selectedProvider]?.placeholder}
                                                        value={apiKeyInput}
                                                        onChange={(e) => {
                                                            setApiKeyInput(e.target.value);
                                                            if (apiKeyError) setApiKeyError('');
                                                        }}
                                                        autoComplete="off"
                                                        style={{ flex: 1 }}
                                                    />
                                                    <button
                                                        type="submit"
                                                        className="btn btn-primary btn-sm"
                                                        disabled={savingSettings}
                                                    >
                                                        {savingSettings ? 'Saving…' : 'Connect'}
                                                    </button>
                                                </div>
                                                {apiKeyError && <div role="alert" className="field-error-msg" style={{ marginTop: 0 }}>{apiKeyError}</div>}
                                            </form>
                                        )}

                                        <div className="onb-callout">
                                            <strong>Next step:</strong> Fill in your <strong>Candidate Data</strong> (CV, Target Roles, Skills &amp; Portfolio) so built-in Role-Fit scoring and AI tools have accurate context from day one.
                                        </div>
                                    </div>
                                )}

                                {!showCandidateStep && (
                                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', color: 'var(--t2)', cursor: 'pointer', marginTop: '4px' }}>
                                        <input
                                            type="checkbox"
                                            checked={enablePagePrompts}
                                            onChange={(e) => setEnablePagePrompts(e.target.checked)}
                                        />
                                        Offer quick arrow guides when I visit each page for the first time
                                    </label>
                                )}
                            </>
                        )}

                        {currentStep === 4 && (
                            <>
                                <p className="onb-wizard__lead">
                                    Your <strong>Candidate Data</strong> powers built-in Role-Fit scoring and AI-powered tools across JobPilot. Review what&apos;s ready and fill in quick details below (you can edit everything anytime in <strong>Candidate Data</strong>).
                                </p>

                                <div className="onb-candidate-checklist" data-testid="wizard-candidate-checklist">
                                    {/* 1. CV */}
                                    <div className={`onb-cand-item${hasCvReady ? ' is-done' : ''}`} data-testid="wizard-cand-cv">
                                        <div className="onb-cand-item__top">
                                            <div className="onb-cand-item__title">
                                                <span className={`onb-cand-badge${hasCvReady ? ' is-done' : ''}`}>
                                                    {hasCvReady ? '✓ Imported' : 'Pending'}
                                                </span>
                                                <strong>CV</strong>
                                            </div>
                                            {!hasCvReady && (
                                                <button
                                                    type="button"
                                                    className="btn btn-sm"
                                                    onClick={() => goToStep(1)}
                                                >
                                                    Upload CV
                                                </button>
                                            )}
                                        </div>
                                        <div className="onb-cand-item__desc">
                                            {hasCvReady
                                                ? <>Already imported: <strong>{activeCvLabel}</strong> (set as your default CV).</>
                                                : 'Upload a PDF/DOCX CV in Step 2 or build one later in CV Editor.'}
                                        </div>
                                    </div>

                                    {/* 2. Career & Goals */}
                                    <div className={`onb-cand-item${hasCareerGoals ? ' is-done' : ''}`} data-testid="wizard-cand-career">
                                        <div className="onb-cand-item__top">
                                            <div className="onb-cand-item__title">
                                                <span className={`onb-cand-badge${hasCareerGoals ? ' is-done' : ''}`}>
                                                    {hasCareerGoals ? '✓ Saved' : 'Optional'}
                                                </span>
                                                <strong>Career &amp; Target Roles</strong>
                                            </div>
                                        </div>
                                        <form className="onb-cand-inline-form" onSubmit={handleSaveTargetRoles}>
                                            <input
                                                type="text"
                                                className="field-input"
                                                aria-label="Target Roles"
                                                placeholder="e.g. Full Stack Engineer, Backend Developer"
                                                value={targetRolesInput}
                                                onChange={(e) => setTargetRolesInput(e.target.value)}
                                            />
                                            <button type="submit" className="btn btn-sm">
                                                Save
                                            </button>
                                        </form>
                                    </div>

                                    {/* 3. Skills */}
                                    <div className={`onb-cand-item${hasSkills ? ' is-done' : ''}`} data-testid="wizard-cand-skills">
                                        <div className="onb-cand-item__top">
                                            <div className="onb-cand-item__title">
                                                <span className={`onb-cand-badge${hasSkills ? ' is-done' : ''}`}>
                                                    {hasSkills ? `✓ ${totalSkillsCount} added` : 'Optional'}
                                                </span>
                                                <strong>Skills</strong>
                                            </div>
                                        </div>
                                        <form className="onb-cand-inline-form" onSubmit={handleQuickAddSkill}>
                                            <select
                                                className="field-input"
                                                aria-label="Skill category"
                                                value={skillCategory}
                                                onChange={(e) => setSkillCategory(e.target.value)}
                                                style={{ width: 'auto', flexShrink: 0 }}
                                            >
                                                {SKILL_CATEGORIES.map((cat) => (
                                                    <option key={cat} value={cat}>{cat}</option>
                                                ))}
                                            </select>
                                            <input
                                                type="text"
                                                className="field-input"
                                                aria-label="Add a skill"
                                                placeholder="e.g. Python, React, PostgreSQL"
                                                value={skillInput}
                                                onChange={(e) => setSkillInput(e.target.value)}
                                            />
                                            <button
                                                type="submit"
                                                className="btn btn-sm"
                                                disabled={savingSkill || !skillInput.trim()}
                                            >
                                                {savingSkill ? 'Adding…' : 'Add'}
                                            </button>
                                        </form>
                                    </div>

                                    {/* 4. Project Portfolio */}
                                    <div className={`onb-cand-item${hasProjects ? ' is-done' : ''}`} data-testid="wizard-cand-portfolio">
                                        <div className="onb-cand-item__top">
                                            <div className="onb-cand-item__title">
                                                <span className={`onb-cand-badge${hasProjects ? ' is-done' : ''}`}>
                                                    {hasProjects ? `✓ ${projects.length} added` : 'Optional'}
                                                </span>
                                                <strong>Project Portfolio</strong>
                                            </div>
                                        </div>
                                        <div className="onb-cand-item__desc">
                                            {hasProjects
                                                ? `${projects.length} project${projects.length === 1 ? '' : 's'} ready in your portfolio.`
                                                : 'Add key projects & tech stacks in Candidate Data → Portfolio to boost Role-Fit & CV Tailoring.'}
                                        </div>
                                    </div>
                                </div>

                                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', color: 'var(--t2)', cursor: 'pointer', marginTop: '2px' }}>
                                    <input
                                        type="checkbox"
                                        checked={enablePagePrompts}
                                        onChange={(e) => setEnablePagePrompts(e.target.checked)}
                                    />
                                    Offer quick arrow guides when I visit each page for the first time
                                </label>
                            </>
                        )}
                        </div>
                    </div>

                    <div className="onb-wizard__footer">
                        <div className="onb-wizard__footer-left">
                            <button
                                type="button"
                                className="onb-text-btn"
                                onClick={onboarding.skipWizard}
                            >
                                Skip tutorial
                            </button>
                            <button
                                type="button"
                                className="onb-text-btn"
                                onClick={onboarding.remindLaterWizard}
                            >
                                Remind me later
                            </button>
                        </div>

                        <div className="onb-wizard__footer-right">
                            {currentStep > 0 && (
                                <button
                                    type="button"
                                    className="btn btn-sm"
                                    onClick={() => goToStep((s) => Math.max(0, s - 1))}
                                >
                                    Back
                                </button>
                            )}
                            {currentStep < totalSteps - 1 ? (
                                <button
                                    type="button"
                                    className="btn btn-primary btn-sm"
                                    onClick={() => goToStep((s) => Math.min(totalSteps - 1, s + 1))}
                                >
                                    Next →
                                </button>
                            ) : (
                                <>
                                    <button
                                        type="button"
                                        className="btn btn-sm"
                                        onClick={() => handleFinish({ startTour: false })}
                                    >
                                        Finish
                                    </button>
                                    {showCandidateStep && (
                                        <button
                                            type="button"
                                            className="btn btn-sm"
                                            onClick={() => handleFinish({ openCandidateData: true, candidateSubTab: firstIncompleteSubTab })}
                                        >
                                            Open Candidate Data →
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        className="btn btn-primary btn-sm"
                                        onClick={() => handleFinish({ startTour: true })}
                                    >
                                        Finish &amp; Start Page Tour
                                    </button>
                                </>
                            )}
                        </div>
                    </div>
                </div>
            </div>

            {pendingCsvImport && (
                <CsvColumnMappingModal
                    pendingImport={pendingCsvImport}
                    timezone={settings?.timezone}
                    isImporting={isImportingCsv}
                    onCancel={cancelCsvImport}
                    onConfirm={async (normalizedRows) => {
                        const res = await confirmCsvImport(normalizedRows, {
                            filename: pendingCsvImport.filename,
                            timezone: pendingCsvImport.timezone,
                        });
                        if (res?.status === 'imported') {
                            setAppsImported(true);
                        }
                    }}
                />
            )}

            {pendingCsvConflict && (
                <CsvImportConflictModal
                    pendingConflict={pendingCsvConflict}
                    isImporting={isImportingCsv}
                    onResolve={async (mode) => {
                        const res = await resolveCsvConflict?.(mode);
                        if (res?.status === 'imported') {
                            setAppsImported(true);
                        }
                    }}
                />
            )}
        </>
    );
};

export default QuickSetupWizard;
