import React, { useState, useEffect } from 'react';
import { useSettings } from '../hooks/useSettings';
import { authService } from '../services/authService';
import { downloadExportFile } from '../services/dataService';
import InlineSpinner from '../components/InlineSpinner';
import ModalPortal from '../components/ModalPortal';
import { AlertTriangleIcon, ChromeWebStoreIcon, ClockIcon, DownloadIcon, LockIcon } from '../components/Icons';
import { SNAPJOB_EXTENSION_URL } from '../utils/constants';
import {
    DEFAULT_GMAIL_FILTER_LABEL,
    getForwardingFilters,
    downloadGmailFiltersXml,
} from '../utils/gmailFilterGenerator';
import { validateOptionalEmail, getFriendlyApiError, getFriendlyAuthError } from '../utils/inputValidation';
import { getErrorHelpUrl } from '../utils/errorHelpLinks';
import { TIMEZONE_OPTIONS, isIsraelTimezone } from '../utils/helpers';
import { useToast } from '../components/ToastProvider';
import { useConfirm } from '../components/ConfirmProvider';
import { useAiHealth } from '../components/AiHealthProvider';
import { useOnboarding } from '../components/onboarding/OnboardingProvider';
import ProviderKeyGuide from '../components/onboarding/ProviderKeyGuide';
import AiCandidateNudge from '../components/onboarding/AiCandidateNudge';
import { CORE_TOUR_LIST, POWER_TOUR_LIST, EMAIL_SECURITY_GUIDE } from '../components/onboarding/tourConfigs';


// ── Icons ────────────────────────────────────────────────────────────────────
const GroqIcon = () => (
    <svg width="20" height="16" viewBox="85 125 390 165" fill="currentColor" style={{ flexShrink: 0, color: '#f55036' }}>
        <g><path d="M47.7883.05664c-5.5135 0-9.9914 4.47795-9.9914 9.99146 0 5.5134 4.4779 9.9914 9.9914 9.9914 5.5135 0 9.9914-4.478 9.9914-9.9914 0-5.51351-4.4779-9.977466-9.9914-9.99146Zm0 16.23256c-3.4424 0-6.2411-2.7987-6.2411-6.2411 0-3.44246 2.7987-6.24118 6.2411-6.24118s6.2411 2.79872 6.2411 6.24118c0 3.4424-2.7987 6.2411-6.2411 6.2411ZM10.0759.000524C4.56244-.05545.056498 4.38052.000524 9.894-.05545 15.4075 4.38052 19.9274 9.894 19.9694h3.4704v-3.7363h-3.2885c-3.44241.042-6.26912-2.7148-6.3111-6.1712-.04198-3.44241 2.71476-6.26911 6.17118-6.31109h.13992c3.4424 0 6.2552 2.79872 6.2552 6.24114v9.19375c0 3.4145-2.7848 6.1992-6.1992 6.2412-1.63726 0-3.19055-.6717-4.33803-1.8332l-2.64479 2.6448c1.83316 1.8472 4.32402 2.8967 6.92682 2.9247h.1399c5.4436-.084 9.8236-4.492 9.8515-9.9355V9.74007C19.9274 4.32454 15.5054.000524 10.0899.000524h-.014ZM79.9987 28.744V9.79671c-.14-5.41552-4.562-9.739545-9.9775-9.739545C64.5077.00119 59.9878 4.43716 59.9458 9.95064c-.0559 5.51346 4.38 10.03336 9.8935 10.07536h3.4704v-3.7363h-3.2885c-3.4424.042-6.2691-2.7147-6.3111-6.1711-.042-3.44247 2.7148-6.26917 6.1712-6.31115h.1399c3.4425 0 6.2552 2.79872 6.2552 6.24115V28.716l3.7223.042v-.014ZM22.9202 20.0255h3.7223v-9.9914c0-3.44245 2.7988-6.24117 6.2412-6.24117 1.1335 0 2.197.30786 3.1206.83962l1.8751-3.24652C36.4101.532423 34.7029.05664 32.8977.05664c-5.5135 0-9.9915 4.47795-9.9915 9.99146v9.9914l.014-.014Z" transform="translate(100.0, 134.3817337793672) scale(4.500073129185994) translate(-5.3290591032649146e-08, -5.3290591032649146e-08)" /></g>
    </svg>
);

const OpenAIIcon = () => (
    <svg width="18" height="18" viewBox="0 0 16 16" fill="currentColor" style={{ flexShrink: 0, color: '#10a37f' }}>
        <path d="M14.949 6.547a3.94 3.94 0 0 0-.348-3.273 4.11 4.11 0 0 0-4.4-1.934A4.1 4.1 0 0 0 8.423.2 4.15 4.15 0 0 0 6.305.086a4.1 4.1 0 0 0-1.891.948 4.04 4.04 0 0 0-1.158 1.753 4.1 4.1 0 0 0-1.563.679A4 4 0 0 0 .554 4.72a3.99 3.99 0 0 0 .502 4.731 3.94 3.94 0 0 0 .346 3.274 4.11 4.11 0 0 0 4.402 1.933c.382.425.852.764 1.377.995.526.231 1.095.35 1.67.346 1.78.002 3.358-1.132 3.901-2.804a4.1 4.1 0 0 0 1.563-.68 4 4 0 0 0 1.14-1.253 3.99 3.99 0 0 0-.506-4.716m-6.097 8.406a3.05 3.05 0 0 1-1.945-.694l.096-.054 3.23-1.838a.53.53 0 0 0 .265-.455v-4.49l1.366.778q.02.011.025.035v3.722c-.003 1.653-1.361 2.992-3.037 2.996m-6.53-2.75a2.95 2.95 0 0 1-.36-2.01l.095.057L5.29 12.09a.53.53 0 0 0 .527 0l3.949-2.246v1.555a.05.05 0 0 1-.022.041L6.473 13.3c-1.454.826-3.311.335-4.15-1.098m-.85-6.94A3.02 3.02 0 0 1 3.07 3.949v3.785a.51.51 0 0 0 .262.451l3.93 2.237-1.366.779a.05.05 0 0 1-.048 0L2.585 9.342a2.98 2.98 0 0 1-1.113-4.094zm11.216 2.571L8.747 5.576l1.362-.776a.05.05 0 0 1 .048 0l3.265 1.86a3 3 0 0 1 1.173 1.207 2.96 2.96 0 0 1-.27 3.2 3.05 3.05 0 0 1-1.36.997V8.279a.52.52 0 0 0-.276-.445m1.36-2.015-.097-.057-3.226-1.855a.53.53 0 0 0-.53 0L6.249 6.153V4.598a.04.04 0 0 1 .019-.04L9.533 2.7a3.07 3.07 0 0 1 3.257.139c.474.325.843.778 1.066 1.303.223.526.289 1.103.191 1.664zM5.503 8.575 4.139 7.8a.05.05 0 0 1-.026-.037V4.049c0-.57.166-1.127.476-1.607s.752-.864 1.275-1.105a3.08 3.08 0 0 1 1.942-.693l-.096.054-3.23 1.838a.53.53 0 0 0-.265.455v4.49Z" />
    </svg>
);

const ClaudeIcon = () => (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" style={{ flexShrink: 0, color: '#d97757' }}>
        <path d="M17.3041 3.541h-3.6718l6.696 16.918H24Zm-10.6082 0L0 20.459h3.7442l1.3693-3.5527h7.0052l1.3693 3.5528h3.7442L10.5363 3.541Z" />
    </svg>
);

const GeminiIcon = () => (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" style={{ flexShrink: 0, color: '#1a73e8' }}>
        <path d="M11.04 19.32Q12 21.51 12 24q0-2.49.93-4.68.96-2.19 2.58-3.81t3.81-2.55Q21.51 12 24 12q-2.49 0-4.68-.93a12.3 12.3 0 0 1-3.81-2.58 12.3 12.3 0 0 1-2.58-3.81Q12 2.49 12 0q0 2.49-.93 4.68a12.3 12.3 0 0 1-2.58 3.81 12.3 12.3 0 0 1-3.81 2.58Q2.49 12 0 12q2.49 0 4.68.93.96.39 1.77.93.81.54 1.5 1.23.69.69 1.23 1.5t.93 1.77Z" />
    </svg>
);

const PROVIDER_CONFIGS = {
    groq: {
        name: 'Groq',
        placeholder: 'gsk_...',
        regex: /^gsk_.{20,}$/,
        icon: <GroqIcon />
    },
    openai: {
        name: 'OpenAI',
        placeholder: 'sk-...',
        regex: /^sk-.{20,}$/,
        icon: <OpenAIIcon />
    },
    claude: {
        name: 'Claude',
        placeholder: 'sk-ant-...',
        regex: /^sk-ant-.{20,}$/,
        icon: <ClaudeIcon />
    },
    gemini: {
        name: 'Gemini',
        placeholder: 'AIza...',
        regex: /^AIza.{30,}$/,
        icon: <GeminiIcon />
    }
};

const ProviderIcon = ({ provider }) => {
    return PROVIDER_CONFIGS[provider]?.icon || null;
};

const DisabledNoAiIcon = () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ opacity: 0.65, flexShrink: 0 }}>
        <circle cx="12" cy="12" r="9" />
        <line x1="5.6" y1="5.6" x2="18.4" y2="18.4" />
    </svg>
);

const InfoCircleIcon = () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10" />
        <line x1="12" y1="16" x2="12" y2="12" />
        <line x1="12" y1="8" x2="12.01" y2="8" />
    </svg>
);

const CustomSelect = ({ value, options, onChange, disabled, placeholder }) => {
    const [open, setOpen] = useState(false);
    
    // options format: [{ value: 'groq', label: 'Groq', icon: <GroqIcon /> }]
    const selectedOpt = options.find(o => o.value === value);

    return (
        <div className="custom-select-container">
            <div 
                className={`field-input custom-select-trigger ${disabled ? 'disabled' : ''}`}
                onClick={() => !disabled && setOpen(!open)}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: disabled ? 'not-allowed' : 'pointer' }}
            >
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    {selectedOpt?.icon}
                    {selectedOpt?.label || placeholder || 'Select...'}
                </div>
                <ChevronIcon open={open} />
            </div>
            
            {open && (
                <>
                    <div style={{ position: 'fixed', inset: 0, zIndex: 9 }} onClick={() => setOpen(false)} />
                    <div className="custom-select-dropdown" style={{ position: 'absolute', top: '100%', left: 0, right: 0, background: '#fff', border: '1px solid var(--border)', borderRadius: 'var(--r)', marginTop: '4px', zIndex: 10, boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }}>
                        {options.map(opt => (
                            <div 
                                key={opt.value}
                                className="custom-select-option"
                                style={{ padding: '8px 12px', display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', borderBottom: '1px solid var(--border2)' }}
                                onClick={() => { onChange(opt.value); setOpen(false); }}
                            >
                                {opt.icon}
                                {opt.label}
                            </div>
                        ))}
                    </div>
                </>
            )}
        </div>
    );
};

const KeyIcon = () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="7.5" cy="15.5" r="5.5" /><path d="M21 2l-9.6 9.6M15.5 7.5L19 11" />
    </svg>
);

const CheckIcon = () => (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="20 6 9 17 4 12" />
    </svg>
);

const TrashIcon = () => (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="3 6 5 6 21 6" /><path d="M19 6l-1 14H6L5 6" /><path d="M10 11v6M14 11v6" /><path d="M9 6V4h6v2" />
    </svg>
);

const MailIcon = () => (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0 }}>
        <path d="M4 7L10.2 11.65C11.267 12.45 12.733 12.45 13.8 11.65L20 7" stroke="#0f6e56" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="3" y="5" width="18" height="14" rx="2" stroke="#0f6e56" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
);

const ChevronIcon = ({ open }) => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ transition: 'transform .2s', transform: open ? 'rotate(180deg)' : 'rotate(0deg)' }}>
        <polyline points="6 9 12 15 18 9" />
    </svg>
);

// ── IMAP provider presets ─────────────────────────────────────────────────────
const PRESETS = {
    'gmail.com':       { host: 'imap.gmail.com',           port: 993 },
    'googlemail.com':  { host: 'imap.gmail.com',           port: 993 },
    'outlook.com':     { host: 'outlook.office365.com',    port: 993 },
    'hotmail.com':     { host: 'outlook.office365.com',    port: 993 },
    'live.com':        { host: 'outlook.office365.com',    port: 993 },
    'yahoo.com':       { host: 'imap.mail.yahoo.com',      port: 993 },
    'icloud.com':      { host: 'imap.mail.me.com',         port: 993 },
};

const STATUS_COLORS = {
    interview:   { bg: '#eefdf8', color: '#0f6e56' },
    offer:       { bg: '#eef5ff', color: '#1a6cf5' },
    rejected:    { bg: '#fff0f0', color: '#a32d2d' },
    assessment:  { bg: '#fffbeb', color: '#92400e' },
    follow_up:   { bg: '#f5f0ff', color: '#6d28d9' },
    unknown:     { bg: '#f4f4f5', color: '#71717a' },
};

const GITHUB_REPO_URL = 'https://github.com/SagiEv/JobPilot';
const GITHUB_NEW_ISSUE_URL = 'https://github.com/SagiEv/JobPilot/issues/new';
const VALID_SETTINGS_TABS = ['general', 'ai', 'mail', 'extensions', 'about'];

// ── Main Component ────────────────────────────────────────────────────────────
const SettingsPage = ({
    initialMainTab = null,
    initialProviderTab = null,
    onInitialSettingsConsumed = null,
}) => {
    const { addToast } = useToast();
    const confirm = useConfirm();
    const onboarding = useOnboarding();
    const {
        getProviderHealth,
        clearProviderHealth,
        reportTokenTestResult,
    } = useAiHealth();
    const {
        settings: rawSettings, loading, saving,
        saveAiToken, saveAiRouting, saveTimezone,
        saveSmtpSettings, testSmtpConnection, testing, testResult, setTestResult,
        getEmailLogs, testAiToken,
    } = useSettings();
    const settings = rawSettings || {};

    // UI Navigation state
    const [activeMainTab, setActiveMainTab] = useState(
        initialMainTab && VALID_SETTINGS_TABS.includes(initialMainTab) ? initialMainTab : 'general'
    );
    const [activeProviderTab, setActiveProviderTab] = useState(
        initialProviderTab && PROVIDER_CONFIGS[initialProviderTab] ? initialProviderTab : 'groq'
    );
    const initNavKey = initialMainTab || initialProviderTab
        ? `${initialMainTab || ''}:${initialProviderTab || ''}`
        : null;
    const [consumedInitNavKey, setConsumedInitNavKey] = useState(initNavKey);

    if (initNavKey && initNavKey !== consumedInitNavKey) {
        setConsumedInitNavKey(initNavKey);
        if (initialMainTab && VALID_SETTINGS_TABS.includes(initialMainTab)) {
            setActiveMainTab(initialMainTab);
        }
        if (initialProviderTab && PROVIDER_CONFIGS[initialProviderTab]) {
            setActiveProviderTab(initialProviderTab);
        }
    }

    useEffect(() => {
        if (initNavKey && consumedInitNavKey === initNavKey) {
            onInitialSettingsConsumed?.();
        }
    }, [initNavKey, consumedInitNavKey, onInitialSettingsConsumed]);

    // AI Integration state
    const [tokenInputs, setTokenInputs] = useState({});
    const [showInputs, setShowInputs] = useState({});
    const [showTokens, setShowTokens] = useState({});
    const [testingTokens, setTestingTokens] = useState({});
    const [tokenTestResults, setTokenTestResults] = useState({});

    // SMTP form state
    const [smtpForm, setSmtpForm] = useState({
        smtp_email: '', smtp_host: '', smtp_port: 993,
        smtp_password: '', smtp_poll_interval_min: 15, smtp_enabled: false,
        smtp_auto_create_linkedin: true, smtp_suggest_missing_apps: true, smtp_auto_create_interviews: true, smtp_suggest_calendar_events: true,
    });
    const [smtpDirty, setSmtpDirty]     = useState(false);
    const [showPassword, setShowPassword] = useState(false);
    const [smtpExpanded, setSmtpExpanded] = useState(false);

    // Email logs state
    const [logs, setLogs]               = useState([]);
    const [logsLoading, setLogsLoading] = useState(false);
    const [logsOpen, setLogsOpen]       = useState(false);

    // Ready-made forwarding filters helper state
    const [filtersHelperOpen, setFiltersHelperOpen] = useState(false);
    const [isMobileFiltersViewport, setIsMobileFiltersViewport] = useState(() => {
        if (typeof window === 'undefined' || !window.matchMedia) return false;
        return window.matchMedia('(max-width: 768px), (orientation: landscape) and (max-height: 500px) and (max-width: 960px)').matches;
    });
    const [filterForwardEmailOverride, setFilterForwardEmailOverride] = useState(null);
    const [filterForwardEmailError, setFilterForwardEmailError] = useState('');
    const [filterLabel, setFilterLabel] = useState(DEFAULT_GMAIL_FILTER_LABEL);
    const [includeHebrewOverride, setIncludeHebrewOverride] = useState(null);
    const [copiedFilterId, setCopiedFilterId] = useState(null);

    useEffect(() => {
        if (typeof window === 'undefined' || !window.matchMedia) return undefined;
        const mq = window.matchMedia('(max-width: 768px), (orientation: landscape) and (max-height: 500px) and (max-width: 960px)');
        const onChange = (e) => setIsMobileFiltersViewport(e.matches);
        mq.addEventListener?.('change', onChange);
        return () => mq.removeEventListener?.('change', onChange);
    }, []);

    useEffect(() => {
        if (!filtersHelperOpen || isMobileFiltersViewport) return undefined;
        const onKeyDown = (e) => {
            if (e.key === 'Escape') setFiltersHelperOpen(false);
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [filtersHelperOpen, isMobileFiltersViewport]);

    // Account & Security state
    const [authProviders, setAuthProviders] = useState([]);
    const [passwordForm, setPasswordForm] = useState({ newPassword: '', confirmPassword: '' });
    const [passwordLoading, setPasswordLoading] = useState(false);
    const [passwordExpanded, setPasswordExpanded] = useState(false);
    const [guidesExpanded, setGuidesExpanded] = useState(false);

    useEffect(() => {
        const onExpandGuides = () => {
            setActiveMainTab('general');
            setGuidesExpanded(true);
        };
        window.addEventListener('jobpilot:open-guides', onExpandGuides);
        return () => window.removeEventListener('jobpilot:open-guides', onExpandGuides);
    }, []);

    useEffect(() => {
        let isMounted = true;
        const loadProviders = async () => {
            try {
                const providers = await authService.getAuthProviders?.();
                if (isMounted && Array.isArray(providers)) {
                    setAuthProviders(providers);
                }
            } catch {
                // Non-critical metadata lookup
            }
        };
        void loadProviders();
        return () => { isMounted = false; };
    }, []);

    const hasEmailProvider = authProviders.includes('email');
    const hasGoogleProvider = authProviders.includes('google');
    const isGoogleOnlyAccount = hasGoogleProvider && !hasEmailProvider;

    const [passwordError, setPasswordError] = useState('');
    const [tokenInputErrors, setTokenInputErrors] = useState({});
    const [smtpErrors, setSmtpErrors] = useState({});

    const handleChangePassword = async (e) => {
        e.preventDefault();
        if (!passwordForm.newPassword.trim() || !passwordForm.confirmPassword.trim()) {
            const msg = 'Please fill in both password fields.';
            setPasswordError(msg);
            return flash('warn', msg);
        }
        if (passwordForm.newPassword !== passwordForm.confirmPassword) {
            const msg = 'Passwords do not match.';
            setPasswordError(msg);
            return flash('warn', msg);
        }
        if (passwordForm.newPassword.length < 8) {
            const msg = 'Password must be at least 8 characters.';
            setPasswordError(msg);
            return flash('warn', msg);
        }
        setPasswordError('');
        setPasswordLoading(true);
        try {
            await authService.changePassword(passwordForm.newPassword);
            setAuthProviders((prev) => (prev.includes('email') ? prev : [...prev, 'email']));
            flash('success', isGoogleOnlyAccount ? 'Password set successfully.' : 'Password updated successfully.');
            setPasswordForm({ newPassword: '', confirmPassword: '' });
            setPasswordExpanded(false);
        } catch (err) {
            const msg = getFriendlyAuthError(err, 'Failed to update password.');
            setPasswordError(msg);
            flash('error', msg);
        } finally {
            setPasswordLoading(false);
        }
    };

    const [loggingOut, setLoggingOut] = useState(false);
    const [deleteModalOpen, setDeleteModalOpen] = useState(false);
    const [deleteConfirmText, setDeleteConfirmText] = useState('');
    const [deletingAccount, setDeletingAccount] = useState(false);
    const [deleteAccountError, setDeleteAccountError] = useState('');

    const handleLogout = async () => {
        if (loggingOut) return;
        if (!(await confirm('Are you sure you want to log out?'))) return;
        setLoggingOut(true);
        try {
            await authService.logout();
        } catch {
            flash('error', 'Failed to log out.');
            setLoggingOut(false);
        }
    };

    const openDeleteAccountModal = () => {
        setDeleteConfirmText('');
        setDeleteAccountError('');
        setDeleteModalOpen(true);
    };

    const closeDeleteAccountModal = () => {
        if (deletingAccount) return;
        setDeleteModalOpen(false);
        setDeleteConfirmText('');
        setDeleteAccountError('');
    };

    const handleDeleteAccountSubmit = async (e) => {
        e.preventDefault();
        if (deletingAccount || deleteConfirmText !== 'DELETE') return;
        setDeletingAccount(true);
        setDeleteAccountError('');
        try {
            await authService.deleteAccount('DELETE');
            setDeleteModalOpen(false);
            flash('success', 'Your account and all associated data have been permanently deleted.');
        } catch (err) {
            const msg = getFriendlyApiError(err, 'Failed to delete account. Please try again.');
            setDeleteAccountError(msg);
            setDeletingAccount(false);
        }
    };

    // Data Export state (key of currently downloading export, or null)
    const [exportingKey, setExportingKey] = useState(null);

    const handleExportDownload = async (key, endpoint, fallbackFilename, label) => {
        if (exportingKey) return;
        setExportingKey(key);
        try {
            await downloadExportFile(endpoint, fallbackFilename);
            flash('success', `${label} exported successfully.`);
        } catch (err) {
            flash('error', err?.response?.data?.message || `Failed to export ${label.toLowerCase()}.`);
        } finally {
            setExportingKey(null);
        }
    };

    // Sync SMTP form from loaded settings
    const [prevSettings, setPrevSettings] = useState(null);
    if (!loading && rawSettings && rawSettings !== prevSettings) {
        setPrevSettings(rawSettings);
        setSmtpForm(f => ({
            ...f,
            smtp_email:            rawSettings.smtp_email || '',
            smtp_host:             rawSettings.smtp_host  || '',
            smtp_port:             rawSettings.smtp_port  || 993,
            smtp_poll_interval_min: rawSettings.smtp_poll_interval_min || 15,
            smtp_enabled:          rawSettings.smtp_enabled || false,
            smtp_auto_create_linkedin: rawSettings.smtp_auto_create_linkedin !== false,
            smtp_suggest_missing_apps: rawSettings.smtp_suggest_missing_apps !== false,
            smtp_auto_create_interviews: rawSettings.smtp_auto_create_interviews !== false,
            smtp_suggest_calendar_events: rawSettings.smtp_suggest_calendar_events !== false,
        }));
        // Auto-expand if already configured
        if (rawSettings.smtp_email) setSmtpExpanded(true);
    }

    // ── Helpers ──────────────────────────────────────────────────────────────
    const flash = (type, msg) => {
        addToast(msg, type);
    };

    const setSmtpField = (key, value) => {
        setSmtpForm(f => ({ ...f, [key]: value }));
        setSmtpDirty(true);
        setTestResult?.(null);
        setSmtpErrors(prev => (prev[key] ? { ...prev, [key]: null } : prev));

        // Auto-fill host/port when user types an email
        if (key === 'smtp_email') {
            const domain = value.split('@')[1]?.toLowerCase();
            if (domain && PRESETS[domain]) {
                setSmtpForm(f => ({ ...f, smtp_email: value, ...PRESETS[domain] }));
                setSmtpErrors(prev => ({ ...prev, smtp_host: null, smtp_port: null }));
            }
        }
    };

    const handleSmtpSave = async () => {
        const errors = {};
        const trimmedEmail = String(smtpForm.smtp_email || '').trim();
        const trimmedHost = String(smtpForm.smtp_host || '').trim();
        const portNum = Number(smtpForm.smtp_port);

        if (trimmedEmail) {
            const emailCheck = validateOptionalEmail(trimmedEmail, { label: 'Email Address' });
            if (!emailCheck.valid) errors.smtp_email = emailCheck.error;
            if (!trimmedHost) {
                errors.smtp_host = 'IMAP Host is required when an email address is set.';
            }
        }
        if (trimmedHost && (/[\s/:]/.test(trimmedHost) || !trimmedHost.includes('.'))) {
            errors.smtp_host = 'Enter a valid IMAP hostname (e.g. imap.gmail.com).';
        }
        if (smtpForm.smtp_port !== '' && smtpForm.smtp_port != null && (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535)) {
            errors.smtp_port = 'Port must be a number between 1 and 65535.';
        }

        if (Object.keys(errors).length > 0) {
            setSmtpErrors(errors);
            flash('warn', Object.values(errors)[0]);
            return;
        }
        setSmtpErrors({});

        try {
            const payload = {
                smtp_email:             trimmedEmail || null,
                smtp_host:              trimmedHost  || null,
                smtp_port:              portNum || 993,
                smtp_poll_interval_min: Number(smtpForm.smtp_poll_interval_min) || 15,
                smtp_enabled:           smtpForm.smtp_enabled,
                smtp_auto_create_linkedin: Boolean(smtpForm.smtp_auto_create_linkedin),
                smtp_suggest_missing_apps: Boolean(smtpForm.smtp_suggest_missing_apps),
                smtp_auto_create_interviews: Boolean(smtpForm.smtp_auto_create_interviews),
                smtp_suggest_calendar_events: Boolean(smtpForm.smtp_suggest_calendar_events),
            };
            if (smtpForm.smtp_password) payload.smtp_password = smtpForm.smtp_password;
            await saveSmtpSettings(payload);
            setSmtpDirty(false);
            setSmtpForm(f => ({ ...f, smtp_password: '' }));
            flash('success', 'Mail settings saved.');
        } catch (err) {
            flash('error', getFriendlyApiError(err, 'Failed to save mail settings.'));
        }
    };

    const handleTest = async () => {
        const override = {
            smtp_email:    smtpForm.smtp_email,
            smtp_host:     smtpForm.smtp_host,
            smtp_port:     Number(smtpForm.smtp_port),
            smtp_password: smtpForm.smtp_password || undefined,
        };
        await testSmtpConnection(override);
    };

    const handleLoadLogs = async () => {
        if (logsOpen) { setLogsOpen(false); return; }
        setLogsOpen(true);
        setLogsLoading(true);
        try {
            const data = await getEmailLogs(30);
            setLogs(data || []);
        } catch (err) {
            setLogs([]);
            flash('error', getFriendlyApiError(err, 'Failed to load email logs.'));
        } finally {
            setLogsLoading(false);
        }
    };

    const smtpConnected = !!(settings.smtp_email && settings.smtp_password_set);
    const defaultIncludeHebrew = isIsraelTimezone(settings.timezone);
    const includeHebrewFilters =
        includeHebrewOverride !== null ? includeHebrewOverride : defaultIncludeHebrew;
    const effectiveFilterForwardEmail =
        filterForwardEmailOverride !== null ? filterForwardEmailOverride : (smtpForm.smtp_email || '');
    const forwardingFilters = getForwardingFilters({ includeHebrew: includeHebrewFilters });

    const handleCopyFilterQuery = async (filter) => {
        try {
            if (navigator?.clipboard?.writeText) {
                await navigator.clipboard.writeText(filter.query);
            } else {
                const ta = document.createElement('textarea');
                ta.value = filter.query;
                ta.style.position = 'fixed';
                ta.style.opacity = '0';
                document.body.appendChild(ta);
                ta.select();
                document.execCommand('copy');
                document.body.removeChild(ta);
            }
            setCopiedFilterId(filter.id);
            flash('success', `Copied "${filter.name}" query to clipboard.`);
            setTimeout(() => {
                setCopiedFilterId((prev) => (prev === filter.id ? null : prev));
            }, 2200);
        } catch {
            flash('error', 'Could not copy to clipboard.');
        }
    };

    const renderForwardingFiltersBody = (isModal = false) => (
        <div className={`email-filters-helper__body${isModal ? ' email-filters-helper__body--modal' : ''}`}>
            <p className="email-filters-helper__desc">
                Download a personalized Gmail filter file (with your own dedicated inbox) or copy the 2 precision queries to paste into Gmail, Outlook, or Yahoo.
            </p>

            <div className="email-filters-helper__fields">
                <div>
                    <label className="field-label" htmlFor="filter-forward-email" style={{ marginBottom: 3, fontSize: '11.5px' }}>
                        Forward-to Email (your dedicated inbox)
                    </label>
                    <input
                        id="filter-forward-email"
                        type="email"
                        className={`field-input${filterForwardEmailError ? ' field-input--error' : ''}`}
                        aria-invalid={Boolean(filterForwardEmailError)}
                        placeholder="yourname.jobs@gmail.com"
                        value={effectiveFilterForwardEmail}
                        onChange={(e) => {
                            setFilterForwardEmailOverride(e.target.value);
                            if (filterForwardEmailError) setFilterForwardEmailError('');
                        }}
                        autoComplete="off"
                    />
                    {filterForwardEmailError && (
                        <div role="alert" className="field-error-msg" style={{ marginTop: 3 }}>
                            {filterForwardEmailError}
                        </div>
                    )}
                </div>

                <div>
                    <label className="field-label" htmlFor="filter-gmail-label" style={{ marginBottom: 3, fontSize: '11.5px' }}>
                        Gmail Label
                    </label>
                    <input
                        id="filter-gmail-label"
                        type="text"
                        className="field-input"
                        placeholder={DEFAULT_GMAIL_FILTER_LABEL}
                        value={filterLabel}
                        onChange={(e) => setFilterLabel(e.target.value)}
                    />
                </div>
            </div>

            <label className="email-filters-helper__check">
                <input
                    type="checkbox"
                    checked={includeHebrewFilters}
                    onChange={(e) => setIncludeHebrewOverride(e.target.checked)}
                />
                <span>Include Hebrew recruiter keywords</span>
            </label>

            <div className="email-filters-helper__download-row">
                <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={handleDownloadGmailFiltersXml}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                >
                    <DownloadIcon size={13} />
                    Download Gmail XML (.xml)
                </button>
            </div>

            <ol className="email-filters-helper__howto">
                <li>First add &amp; verify your dedicated address in <strong>Gmail → Settings → Forwarding and POP/IMAP</strong>.</li>
                <li>Open <strong>Settings → Filters and Blocked Addresses → Import filters</strong>.</li>
                <li>Select <code>jobpilot-gmail-filters.xml</code> and click <strong>Create filters</strong>.</li>
            </ol>

            <div className="email-filters-helper__queries">
                <div className="email-filters-helper__subhead">Or copy queries individually (paste into &ldquo;Has the words&rdquo;):</div>
                {forwardingFilters.map((filter) => (
                    <div key={filter.id} className="email-filter-card">
                        <div className="email-filter-card__top">
                            <div>
                                <div className="email-filter-card__name">{filter.name}</div>
                                <div className="email-filter-card__desc">{filter.description}</div>
                            </div>
                            <button
                                type="button"
                                className="btn btn-sm"
                                onClick={() => handleCopyFilterQuery(filter)}
                                style={{ flexShrink: 0 }}
                            >
                                {copiedFilterId === filter.id ? 'Copied ✓' : 'Copy'}
                            </button>
                        </div>
                        <code className="email-filter-card__code">{filter.query}</code>
                    </div>
                ))}
            </div>
        </div>
    );

    const handleDownloadGmailFiltersXml = () => {
        const trimmedEmail = effectiveFilterForwardEmail.trim();
        if (trimmedEmail) {
            const check = validateOptionalEmail(trimmedEmail, { label: 'Forward-to email' });
            if (!check.valid) {
                setFilterForwardEmailError(check.error);
                flash('warn', check.error);
                return;
            }
        }
        setFilterForwardEmailError('');
        downloadGmailFiltersXml({
            forwardTo: trimmedEmail,
            label: filterLabel,
            includeHebrew: includeHebrewFilters,
        });
        flash(
            'success',
            trimmedEmail
                ? `Downloaded jobpilot-gmail-filters.xml forwarding to ${trimmedEmail}. Make sure this address is verified in Gmail → Forwarding first.`
                : 'Downloaded jobpilot-gmail-filters.xml (without forwardTo — attach your forwarding address in Gmail after importing).'
        );
    };

    // ── Render ────────────────────────────────────────────────────────────────
    return (
        <div className="section settings-page">
            {/* Pinned Compact Header + Tabs Bar */}
            <div className="settings-topbar-shell">
                <div className="settings-topbar">
                    <div className="settings-header">
                        <h1 className="settings-title desktop-only">Settings</h1>
                        <p className="settings-subtitle">Manage your account, exports, AI keys, and email sync.</p>
                    </div>

                    <div className="settings-tabs-container">
                        <button className={`settings-tab ${activeMainTab === 'general' ? 'active' : ''}`} onClick={() => setActiveMainTab('general')}>General</button>
                        <button className={`settings-tab ${activeMainTab === 'ai' ? 'active' : ''}`} onClick={() => setActiveMainTab('ai')}>AI Integration</button>
                        <button className={`settings-tab ${activeMainTab === 'mail' ? 'active' : ''}`} onClick={() => setActiveMainTab('mail')}>Mail SMTP Integration</button>
                        <button className={`settings-tab ${activeMainTab === 'extensions' ? 'active' : ''}`} onClick={() => setActiveMainTab('extensions')}>Extensions</button>
                        <button className={`settings-tab ${activeMainTab === 'about' ? 'active' : ''}`} onClick={() => setActiveMainTab('about')}>About</button>
                    </div>
                </div>
            </div>

            <div className="settings-scroll-body">
            <div className="settings-grid">

                {/* =========================================================================
                    TAB: GENERAL (Compact 2-Column Bento + Bottom Collapsible Tutorial Bar)
                   ========================================================================= */}
                {activeMainTab === 'general' && (
                    <div className="settings-general-stack">
                        <div className="settings-general-grid">
                            {/* LEFT CARD: Account & Security + Localization */}
                            <div className="card settings-card settings-compact-card" data-tour="settings-general-account">
                                <div className="settings-card-eyebrow">Account &amp; Security</div>

                                {authProviders.length > 0 && (
                                    <div className="settings-service-row settings-compact-row">
                                        <div className="settings-service-info">
                                            <div className="settings-service-name">Sign-In Methods</div>
                                            <div className="settings-service-desc">Linked authentication methods.</div>
                                        </div>
                                        <div className="settings-service-status" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                            {hasGoogleProvider && (
                                                <span className="token-badge token-badge-active"><CheckIcon /> Google</span>
                                            )}
                                            {hasEmailProvider && (
                                                <span className="token-badge token-badge-active"><CheckIcon /> Email &amp; Password</span>
                                            )}
                                        </div>
                                    </div>
                                )}

                                <div className="settings-compact-row">
                                    <div className="settings-service-row">
                                        <div className="settings-service-info">
                                            <div className="settings-service-name">{isGoogleOnlyAccount ? 'Set Password' : 'Change Password'}</div>
                                            <div className="settings-service-desc">
                                                {isGoogleOnlyAccount
                                                    ? 'Add a password for email & password sign-in.'
                                                    : 'Update your account password.'}
                                            </div>
                                        </div>
                                        <div className="settings-service-status">
                                            <button className="btn btn-sm" onClick={() => setPasswordExpanded(v => !v)} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                                                {passwordExpanded ? 'Cancel' : (isGoogleOnlyAccount ? 'Set Password' : 'Change')} <ChevronIcon open={passwordExpanded} />
                                            </button>
                                        </div>
                                    </div>
                                    <div
                                        style={{
                                            maxHeight: passwordExpanded ? '340px' : '0',
                                            opacity: passwordExpanded ? 1 : 0,
                                            overflow: 'hidden',
                                            transition: 'max-height 0.25s ease, opacity 0.25s ease, margin-top 0.25s ease',
                                            marginTop: passwordExpanded ? '10px' : '0'
                                        }}
                                    >
                                        <form className="smtp-form-grid" style={{ marginTop: 0 }} onSubmit={handleChangePassword} noValidate>
                                            <div className="smtp-field smtp-field-full">
                                                <label className="field-label">New Password</label>
                                                <input
                                                    className={`field-input${passwordError ? ' field-input--error' : ''}`}
                                                    aria-invalid={Boolean(passwordError)}
                                                    type="password"
                                                    placeholder="Enter new password"
                                                    value={passwordForm.newPassword}
                                                    onChange={e => {
                                                        setPasswordForm(f => ({ ...f, newPassword: e.target.value }));
                                                        if (passwordError) setPasswordError('');
                                                    }}
                                                    minLength={6}
                                                    disabled={passwordLoading}
                                                />
                                            </div>
                                            <div className="smtp-field smtp-field-full">
                                                <label className="field-label">Confirm Password</label>
                                                <input
                                                    className={`field-input${passwordError ? ' field-input--error' : ''}`}
                                                    aria-invalid={Boolean(passwordError)}
                                                    type="password"
                                                    placeholder="Confirm new password"
                                                    value={passwordForm.confirmPassword}
                                                    onChange={e => {
                                                        setPasswordForm(f => ({ ...f, confirmPassword: e.target.value }));
                                                        if (passwordError) setPasswordError('');
                                                    }}
                                                    minLength={6}
                                                    disabled={passwordLoading}
                                                />
                                            </div>
                                            {passwordError && (
                                                <div className="smtp-field smtp-field-full">
                                                    <div role="alert" className="field-error-msg" style={{ marginTop: 0 }}>{passwordError}</div>
                                                </div>
                                            )}
                                            <div className="smtp-field smtp-field-full" style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                                                <button type="submit" className="btn btn-primary btn-sm" disabled={passwordLoading}>
                                                    {passwordLoading ? 'Updating...' : (isGoogleOnlyAccount ? 'Set Password' : 'Update Password')}
                                                </button>
                                            </div>
                                        </form>
                                    </div>
                                </div>

                                <div className="settings-service-row settings-compact-row">
                                    <div className="settings-service-info">
                                        <div className="settings-card-sublabel">Localization</div>
                                        <div className="settings-service-name">Timezone</div>
                                        <div className="settings-service-desc">Used for dates and interview reminders.</div>
                                    </div>
                                    <div className="settings-service-status">
                                        {loading ? (
                                            <InlineSpinner size="sm" label="Loading timezone" />
                                        ) : (
                                            <select
                                                className="field-input settings-timezone-select"
                                                value={settings.timezone || 'Asia/Jerusalem'}
                                                onChange={async (e) => {
                                                    try {
                                                        await saveTimezone(e.target.value);
                                                        setIncludeHebrewOverride(null);
                                                        flash('success', 'Timezone updated.');
                                                    } catch {
                                                        flash('error', 'Failed to update timezone.');
                                                    }
                                                }}
                                                disabled={saving}
                                            >
                                                {TIMEZONE_OPTIONS.map((opt) => (
                                                    <option key={opt.value} value={opt.value}>
                                                        {opt.label}
                                                    </option>
                                                ))}
                                            </select>
                                        )}
                                    </div>
                                </div>

                                <div className="settings-service-row settings-compact-row">
                                    <div className="settings-service-info">
                                        <div className="settings-service-name">Log Out</div>
                                        <div className="settings-service-desc">Sign out on this device.</div>
                                    </div>
                                    <div className="settings-service-status">
                                        <button className="btn btn-sm btn-danger-ghost" onClick={handleLogout} disabled={loggingOut} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                            <TrashIcon /> {loggingOut ? 'Logging out…' : 'Log Out'}
                                        </button>
                                    </div>
                                </div>

                                <div className="settings-service-row settings-compact-row settings-compact-row--last settings-danger-row">
                                    <div className="settings-service-info">
                                        <div className="settings-service-name settings-danger-row__title">Delete Account</div>
                                        <div className="settings-service-desc">Permanently erase your account and all stored data.</div>
                                    </div>
                                    <div className="settings-service-status">
                                        <button
                                            type="button"
                                            className="btn btn-sm btn-danger-solid"
                                            onClick={openDeleteAccountModal}
                                            disabled={deletingAccount}
                                        >
                                            Delete Account
                                        </button>
                                    </div>
                                </div>
                            </div>

                            {/* RIGHT CARD: Data Export */}
                            <div className="card settings-card settings-compact-card" data-tour="settings-general-export">
                                <div className="settings-card-eyebrow">Data Export</div>

                                <div className="settings-service-row settings-compact-row">
                                    <div className="settings-service-info">
                                        <div className="settings-service-name">Job Applications</div>
                                        <div className="settings-service-desc">Summary KPIs, filterable tracker &amp; status pills.</div>
                                    </div>
                                    <div className="settings-service-status settings-export-btns">
                                        <button
                                            type="button"
                                            className="btn btn-sm btn-export-excel-solid"
                                            disabled={Boolean(exportingKey)}
                                            onClick={() => handleExportDownload('apps-xlsx', '/api/export/applications', 'JobPilot_Applications.xlsx', 'Applications Excel')}
                                        >
                                            {exportingKey === 'apps-xlsx' && <InlineSpinner size="xs" tone="light" label="Exporting applications" />}
                                            Excel (.xlsx)
                                        </button>
                                    </div>
                                </div>

                                <div className="settings-service-row settings-compact-row">
                                    <div className="settings-service-info">
                                        <div className="settings-service-name">Interview Insights</div>
                                        <div className="settings-service-desc">Rounds, AI analysis &amp; auto RTL/LTR layout.</div>
                                    </div>
                                    <div className="settings-service-status settings-export-btns">
                                        <button
                                            type="button"
                                            className="btn btn-primary btn-sm"
                                            disabled={Boolean(exportingKey)}
                                            onClick={() => handleExportDownload('interviews-docx', '/api/export/interviews?format=docx', 'JobPilot_Interview_Insights.docx', 'Interview Insights Word report')}
                                        >
                                            {exportingKey === 'interviews-docx' && <InlineSpinner size="xs" tone="light" label="Exporting interview insights Word document" />}
                                            Word (.docx)
                                        </button>
                                        <button
                                            type="button"
                                            className="btn btn-sm btn-export-excel-solid"
                                            disabled={Boolean(exportingKey)}
                                            onClick={() => handleExportDownload('interviews-xlsx', '/api/export/interviews?format=xlsx', 'JobPilot_Interview_Insights.xlsx', 'Interview Insights Excel')}
                                        >
                                            {exportingKey === 'interviews-xlsx' && <InlineSpinner size="xs" tone="light" label="Exporting interview insights Excel" />}
                                            Excel (.xlsx)
                                        </button>
                                    </div>
                                </div>

                                <div className="settings-service-row settings-compact-row">
                                    <div className="settings-service-info">
                                        <div className="settings-service-name">Network Edge Contacts</div>
                                        <div className="settings-service-desc">Contact directory with links or phone vCard.</div>
                                    </div>
                                    <div className="settings-service-status settings-export-btns">
                                        <button
                                            type="button"
                                            className="btn btn-sm btn-export-excel-solid"
                                            disabled={Boolean(exportingKey)}
                                            onClick={() => handleExportDownload('contacts-xlsx', '/api/export/contacts?format=xlsx', 'JobPilot_Network_Contacts.xlsx', 'Network Contacts Excel')}
                                        >
                                            {exportingKey === 'contacts-xlsx' && <InlineSpinner size="xs" tone="light" label="Exporting contacts Excel" />}
                                            Excel (.xlsx)
                                        </button>
                                        <button
                                            type="button"
                                            className="btn btn-sm btn-export-vcard"
                                            disabled={Boolean(exportingKey)}
                                            onClick={() => handleExportDownload('contacts-vcf', '/api/export/contacts?format=vcf', 'JobPilot_Network_Contacts.vcf', 'Network Contacts vCard')}
                                        >
                                            {exportingKey === 'contacts-vcf' && <InlineSpinner size="xs" tone="light" label="Exporting contacts vCard" />}
                                            vCard (.vcf)
                                        </button>
                                    </div>
                                </div>

                                <div className="settings-service-row settings-compact-row settings-compact-row--last">
                                    <div className="settings-service-info">
                                        <div className="settings-service-name">Full Workspace Backup</div>
                                        <div className="settings-service-desc">All sheets combined in one workbook.</div>
                                    </div>
                                    <div className="settings-service-status settings-export-btns">
                                        <button
                                            type="button"
                                            className="btn btn-sm btn-export-excel-solid"
                                            disabled={Boolean(exportingKey)}
                                            onClick={() => handleExportDownload('all-xlsx', '/api/export/all', 'JobPilot_Workspace.xlsx', 'Full Workspace Excel')}
                                        >
                                            {exportingKey === 'all-xlsx' && <InlineSpinner size="xs" tone="light" label="Exporting full workspace" />}
                                            Export All (.xlsx)
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* BOTTOM COMPACT BAR: Tutorial & Onboarding (Guides collapsed by default) */}
                        {onboarding && (
                            <div className="card settings-card settings-tutorial-bar" data-testid="settings-tutorial-hub" data-tour="settings-general-tutorials">
                                <div className="settings-tutorial-bar__top">
                                    <div className="settings-service-info">
                                        <div className="settings-card-eyebrow" style={{ marginBottom: 4 }}>Tutorial &amp; Onboarding</div>
                                        <div className="settings-service-desc" style={{ marginTop: 0 }}>
                                            Re-run Quick Setup, adjust contextual tips, or replay any page walkthrough.
                                        </div>
                                    </div>

                                    <div className="settings-tutorial-bar__controls">
                                        <label className="onb-inline-toggle" htmlFor="onb-empty-tips-toggle">
                                            <span>Empty tips</span>
                                            <span className="smtp-toggle" style={{ transform: 'scale(0.8)' }}>
                                                <input
                                                    id="onb-empty-tips-toggle"
                                                    type="checkbox"
                                                    checked={onboarding.state?.showEmptyGuides !== false}
                                                    onChange={(e) => onboarding.updatePreferences({ showEmptyGuides: e.target.checked })}
                                                />
                                                <span className="smtp-toggle-track" />
                                            </span>
                                        </label>

                                        <label className="onb-inline-toggle" htmlFor="onb-page-prompts-toggle">
                                            <span>Page prompts</span>
                                            <span className="smtp-toggle" style={{ transform: 'scale(0.8)' }}>
                                                <input
                                                    id="onb-page-prompts-toggle"
                                                    type="checkbox"
                                                    checked={onboarding.state?.showPagePrompts !== false}
                                                    onChange={(e) => onboarding.updatePreferences({ showPagePrompts: e.target.checked })}
                                                />
                                                <span className="smtp-toggle-track" />
                                            </span>
                                        </label>

                                        <button
                                            type="button"
                                            className="btn btn-primary btn-sm"
                                            onClick={() => onboarding.openWizard()}
                                        >
                                            Open Quick Setup
                                        </button>
                                        <button
                                            type="button"
                                            className="btn btn-sm"
                                            onClick={() => setGuidesExpanded((v) => !v)}
                                            aria-expanded={guidesExpanded}
                                        >
                                            {guidesExpanded ? 'Hide Guides' : `Browse Guides (${CORE_TOUR_LIST.length + POWER_TOUR_LIST.length})`} <ChevronIcon open={guidesExpanded} />
                                        </button>
                                    </div>
                                </div>

                                {guidesExpanded && (
                                    <div className="onb-hub-drawer">
                                        <div className="onb-hub-grid">
                                            <div>
                                                <div className="onb-hub-col-title">Core Workspace Guides</div>
                                                <div className="onb-hub-list onb-hub-list--compact">
                                                    {CORE_TOUR_LIST.map((tour) => {
                                                        const done = (onboarding.state?.completedTours || []).includes(tour.id);
                                                        return (
                                                            <button
                                                                key={tour.id}
                                                                type="button"
                                                                className="onb-hub-tour-btn"
                                                                onClick={() => onboarding.startTour(tour.id)}
                                                            >
                                                                <span className="onb-hub-tour-btn__title">{tour.title}</span>
                                                                <span className={`onb-hub-tour-btn__status${done ? ' is-done' : ''}`}>
                                                                    {done ? '✓' : '→'}
                                                                </span>
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </div>

                                            <div>
                                                <div className="onb-hub-col-title">Power Tools &amp; Automations</div>
                                                <div className="onb-hub-list onb-hub-list--compact">
                                                    {POWER_TOUR_LIST.map((tour) => {
                                                        const done = (onboarding.state?.completedTours || []).includes(tour.id);
                                                        return (
                                                            <button
                                                                key={tour.id}
                                                                type="button"
                                                                className="onb-hub-tour-btn"
                                                                onClick={() => onboarding.startTour(tour.id)}
                                                            >
                                                                <span className="onb-hub-tour-btn__title">{tour.title}</span>
                                                                <span className={`onb-hub-tour-btn__status${done ? ' is-done' : ''}`}>
                                                                    {done ? '✓' : '→'}
                                                                </span>
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        </div>
                                        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 10 }}>
                                            <button
                                                type="button"
                                                className="onb-text-btn"
                                                onClick={() => {
                                                    onboarding.resetOnboarding();
                                                    flash('success', 'Tutorial progress and tips have been reset.');
                                                }}
                                            >
                                                Reset Progress
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                )}

                {/* =========================================================================
                    TAB: AI INTEGRATION
                   ========================================================================= */}
                {activeMainTab === 'ai' && (
                    <>
                    <AiCandidateNudge compact />
                    <div className="ai-integration-layout">
                        {/* LEFT COLUMN: Providers + Status Summary */}
                        <div data-tour="settings-ai-providers" className="settings-ai-col">
                            <div className="settings-section-label">AI Providers</div>
                            <div className="provider-tabs-container">
                                {Object.keys(PROVIDER_CONFIGS).map(provider => {
                                    const isSet = settings[`${provider}_token_set`];
                                    const runtimeHealth = isSet ? getProviderHealth(provider) : null;
                                    const dotClass = !isSet
                                        ? ''
                                        : runtimeHealth?.status === 'invalid'
                                            ? 'invalid'
                                            : runtimeHealth
                                                ? 'limited'
                                                : 'configured';
                                    return (
                                        <button 
                                            key={provider}
                                            className={`provider-tab ${activeProviderTab === provider ? 'active' : ''}`}
                                            onClick={() => {
                                                setActiveProviderTab(provider);
                                                setTokenTestResults(prev => ({...prev, [provider]: null}));
                                            }}
                                        >
                                            <ProviderIcon provider={provider} />
                                            <span style={{ textTransform: 'capitalize' }}>{PROVIDER_CONFIGS[provider].name}</span>
                                            <span className={`provider-status-dot ${dotClass}`} style={{ marginLeft: 4 }} />
                                        </button>
                                    );
                                })}
                            </div>

                            {/* Active Provider Content */}
                            {(() => {
                                const provider = activeProviderTab;
                                const config = PROVIDER_CONFIGS[provider];
                                const isSet = settings[`${provider}_token_set`];
                                const preview = settings[`${provider}_token_preview`];
                                const maskedPreview = preview ? (showTokens[provider] ? preview : preview.slice(0, 10) + '••••••••••••••••••') : null;
                                const showInput = showInputs[provider];
                                const tokenInput = tokenInputs[provider] || '';

                                const runtimeHealth = isSet ? getProviderHealth(provider) : null;

                                let badge;
                                if (loading) {
                                    badge = <InlineSpinner size="xs" label={`Loading ${config.name} key status`} />;
                                } else if (isSet) {
                                    if (tokenTestResults[provider]) {
                                        if (tokenTestResults[provider].success) {
                                            badge = <span className="token-badge token-badge-active"><CheckIcon /> Valid</span>;
                                        } else {
                                            badge = <span className="token-badge" style={{ background: '#fff0f0', color: '#a32d2d', border: '1px solid #fca5a5', display: 'inline-flex', alignItems: 'center', gap: '4px' }}><AlertTriangleIcon size={12} /> {tokenTestResults[provider].error || 'Invalid'}</span>;
                                        }
                                    } else if (runtimeHealth?.status === 'invalid') {
                                        badge = <span className="token-badge" style={{ background: '#fff0f0', color: '#a32d2d', border: '1px solid #fca5a5', display: 'inline-flex', alignItems: 'center', gap: '4px' }}><AlertTriangleIcon size={12} /> Invalid key</span>;
                                    } else if (runtimeHealth) {
                                        const limitLabel = runtimeHealth.status === 'quota_exceeded'
                                            ? 'Quota limit'
                                            : runtimeHealth.status === 'rate_limited'
                                                ? 'Rate limited'
                                                : 'High demand';
                                        badge = <span className="token-badge" style={{ background: '#fffbeb', color: '#b45309', border: '1px solid #fde68a', display: 'inline-flex', alignItems: 'center', gap: '4px' }}><ClockIcon size={12} /> {limitLabel}</span>;
                                    } else {
                                        badge = <span className="token-badge token-badge-active"><CheckIcon /> Connected</span>;
                                    }
                                } else {
                                    badge = <span className="token-badge token-badge-missing">Not set</span>;
                                }

                                return (
                                    <div className="card settings-card">
                                        <div className="settings-service-row">
                                            <div className="settings-service-info">
                                                <div className="settings-service-name" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                                    <span>{config.name} API Key</span>
                                                    <ProviderKeyGuide provider={provider} align="left" label="How to get key" />
                                                </div>
                                                <div className="settings-service-desc">
                                                    Configure your {provider} API token for AI features.
                                                </div>
                                            </div>
                                            <div className="settings-service-status">
                                                {badge}
                                            </div>
                                        </div>

                                        {loading ? (
                                            <div className="section-inline-loader section-inline-loader--compact">
                                                <InlineSpinner size="sm" label={`Loading ${config.name} configuration`} />
                                            </div>
                                        ) : (
                                        <>
                                        {isSet && !showInput && (
                                            <div className="token-preview-row">
                                                <div className="token-preview-label"><KeyIcon /> Saved key</div>
                                                <code className="token-preview-value">{maskedPreview}</code>
                                                <button className="btn btn-sm" onClick={() => setShowTokens(prev => ({...prev, [provider]: !prev[provider]}))}>{showTokens[provider] ? 'Hide' : 'Show'}</button>
                                                <button className="btn btn-sm" onClick={async () => {
                                                    setTestingTokens(prev => ({...prev, [provider]: true}));
                                                    setTokenTestResults(prev => ({...prev, [provider]: null}));
                                                    const res = await testAiToken(provider);
                                                    setTokenTestResults(prev => ({...prev, [provider]: res}));
                                                    reportTokenTestResult(provider, res);
                                                    setTestingTokens(prev => ({...prev, [provider]: false}));
                                                }} disabled={testingTokens[provider]}>{testingTokens[provider] ? 'Testing...' : 'Test'}</button>
                                                <button className="btn btn-sm" onClick={() => { setShowInputs(prev => ({...prev, [provider]: true})); setTokenInputs(prev => ({...prev, [provider]: ''})); }}>Replace</button>
                                                <button className="btn btn-sm btn-danger-ghost" onClick={async () => {
                                                    if (!(await confirm(`Remove the saved ${provider} API key?`))) return;
                                                    try {
                                                        await saveAiToken(provider, '');
                                                        clearProviderHealth(provider);
                                                        flash('success', `${provider} API key removed.`);
                                                        setTokenTestResults(prev => ({...prev, [provider]: null}));
                                                    }
                                                    catch { flash('error', 'Failed to remove key.'); }
                                                }} disabled={saving}><TrashIcon /> Remove</button>
                                            </div>
                                        )}

                                        {(!isSet || showInput) && (
                                            <div className="token-input-section">
                                                <div className="field-label" style={{ marginBottom: 6 }}>
                                                    {isSet ? 'Enter new key to replace' : `Paste your ${provider} API key`}
                                                </div>
                                                <form className="token-input-row" onSubmit={async (e) => {
                                                    e.preventDefault();
                                                    const token = tokenInput.trim();
                                                    if (!token) {
                                                        const msg = tokenInput.length > 0
                                                            ? 'API key cannot be blank or spaces only.'
                                                            : `Please paste your ${config.name} API key first.`;
                                                        setTokenInputErrors(prev => ({ ...prev, [provider]: msg }));
                                                        return flash('warn', msg);
                                                    }
                                                    if (config.regex && !config.regex.test(token)) {
                                                        const msg = `Invalid ${config.name} token structure. Please check your key.`;
                                                        setTokenInputErrors(prev => ({ ...prev, [provider]: msg }));
                                                        return flash('warn', msg);
                                                    }
                                                    setTokenInputErrors(prev => ({ ...prev, [provider]: null }));
                                                    try {
                                                        await saveAiToken(provider, token);
                                                        clearProviderHealth(provider);
                                                        setTokenInputs(prev => ({...prev, [provider]: ''})); 
                                                        setShowInputs(prev => ({...prev, [provider]: false}));
                                                        setTokenTestResults(prev => ({...prev, [provider]: { success: true }}));
                                                        flash('success', `${config.name} API key saved successfully.`);
                                                    } catch (err) {
                                                        const msg = getFriendlyApiError(
                                                            err,
                                                            `Failed to save ${config.name} key. Please check your key and try again.`
                                                        );
                                                        setTokenInputErrors(prev => ({ ...prev, [provider]: msg }));
                                                        flash('error', msg); 
                                                    }
                                                }} noValidate>
                                                    <input
                                                        className={`field-input token-input${tokenInputErrors[provider] ? ' field-input--error' : ''}`}
                                                        aria-invalid={Boolean(tokenInputErrors[provider])}
                                                        type="password"
                                                        placeholder={config.placeholder}
                                                        value={tokenInput}
                                                        onChange={e => {
                                                            setTokenInputs(prev => ({...prev, [provider]: e.target.value}));
                                                            if (tokenInputErrors[provider]) setTokenInputErrors(prev => ({ ...prev, [provider]: null }));
                                                        }}
                                                        autoComplete="off"
                                                        spellCheck={false}
                                                    />
                                                    <button className="btn btn-primary" type="submit" disabled={saving}>
                                                        {saving ? 'Saving…' : 'Save Key'}
                                                    </button>
                                                    {showInput && <button type="button" className="btn" onClick={() => { setShowInputs(prev => ({...prev, [provider]: false})); setTokenInputs(prev => ({...prev, [provider]: ''})); setTokenInputErrors(prev => ({ ...prev, [provider]: null })); }}>Cancel</button>}
                                                </form>
                                                {tokenInputErrors[provider] && (
                                                    <div role="alert" className="field-error-msg">{tokenInputErrors[provider]}</div>
                                                )}
                                            </div>
                                        )}
                                        </>
                                        )}
                                    </div>
                                );
                            })()}

                            {/* Compact Provider Status & Cross-Provider Fallback summary */}
                            {(() => {
                                const allKeys = Object.keys(PROVIDER_CONFIGS);
                                const activeCount = allKeys.filter((p) => settings[`${p}_token_set`]).length;
                                return (
                                    <div className="card settings-card settings-ai-summary-card" data-tour="settings-ai-fallback">
                                        <div className="settings-ai-summary-head">
                                            <span>Provider Status &amp; Automatic Fallback</span>
                                            <span className={`settings-ai-summary-count${activeCount > 0 ? ' is-active' : ''}`}>
                                                {activeCount} / {allKeys.length} connected
                                            </span>
                                        </div>
                                        <p className="settings-service-desc" style={{ margin: '4px 0 10px' }}>
                                            Connecting 2+ providers lets JobPilot automatically fall back if one hits a rate limit or daily quota.
                                        </p>
                                        <div className="settings-ai-summary-pills">
                                            {allKeys.map((p) => {
                                                const connected = Boolean(settings[`${p}_token_set`]);
                                                return (
                                                    <button
                                                        key={p}
                                                        type="button"
                                                        className={`settings-ai-pill${connected ? ' is-connected' : ''}${activeProviderTab === p ? ' is-selected' : ''}`}
                                                        onClick={() => {
                                                            setActiveProviderTab(p);
                                                            setTokenTestResults((prev) => ({ ...prev, [p]: null }));
                                                        }}
                                                    >
                                                        <span>{connected ? '✓' : '○'}</span>
                                                        <span>{PROVIDER_CONFIGS[p].name}</span>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                );
                            })()}
                        </div>

                        {/* RIGHT COLUMN: Compact Single-Row AI Feature Routing */}
                        <div data-tour="settings-ai-routing" className="settings-ai-col">
                            <div className="settings-section-label">AI Feature Routing</div>
                            <div className="card settings-card settings-routing-card">
                                <div className="settings-routing-subtitle">
                                    Choose which connected provider powers each AI feature.
                                </div>
                                {loading ? (
                                    <div className="section-inline-loader">
                                        <InlineSpinner size="md" label="Loading AI feature routing" />
                                    </div>
                                ) : ['cvTailoring', 'mailCreator', 'interviewInsights', 'jobFitAnalysis', 'rssClassification'].map(feature => {
                                    const isRssFeature = feature === 'rssClassification';
                                    const availableProviders = Object.keys(PROVIDER_CONFIGS).filter(p => settings[`${p}_token_set`]);
                                    const rawRouting = settings.ai_routing?.[feature];
                                    const routing = isRssFeature
                                        ? (rawRouting || { provider: 'disabled', model: '', enabled: false })
                                        : (rawRouting || { provider: 'groq', model: '', enabled: true });

                                    const isRssAiDisabled = isRssFeature && (
                                        routing.enabled !== true ||
                                        routing.provider === 'disabled' ||
                                        !availableProviders.includes(routing.provider)
                                    );

                                    const featureDisplayNames = {
                                        cvTailoring: 'CV Tailoring',
                                        mailCreator: 'Mail Creator',
                                        interviewInsights: 'Interview Insights',
                                        jobFitAnalysis: 'Job Fit Analysis',
                                        rssClassification: 'RSS Classification',
                                    };

                                    const providerOptions = availableProviders.map(p => ({
                                        value: p,
                                        label: PROVIDER_CONFIGS[p].name,
                                        icon: PROVIDER_CONFIGS[p].icon
                                    }));

                                    const customOptions = isRssFeature
                                        ? [
                                            { value: 'disabled', label: 'Disabled', icon: <DisabledNoAiIcon /> },
                                            ...providerOptions,
                                        ]
                                        : providerOptions;

                                    const selectValue = isRssFeature
                                        ? (isRssAiDisabled ? 'disabled' : routing.provider)
                                        : routing.provider;

                                    const rssInfoText = isRssAiDisabled
                                        ? 'RSS feeds still run automatically without AI — new items are matched using your Search & Exclude keywords. Pick a provider here to optionally filter out non-job articles and enrich role tags.'
                                        : 'AI runs after your Search & Exclude keywords to filter out non-job articles (news/blogs) and enrich category & seniority. If AI is unavailable, matching jobs are still saved.';

                                    return (
                                        <div key={feature} className="ai-routing-row">
                                            <div className="ai-routing-row__inner">
                                                <div className="ai-routing-label">
                                                    <div className="settings-service-name ai-routing-label__title">
                                                        <span>{featureDisplayNames[feature] || feature.replace(/([A-Z])/g, ' $1').trim()}</span>
                                                        {isRssAiDisabled && (
                                                            <span className="ai-routing-disabled-pill">No AI</span>
                                                        )}
                                                        {isRssFeature && (
                                                            <span className="ai-routing-info-wrap">
                                                                <button
                                                                    type="button"
                                                                    className="ai-routing-info-btn"
                                                                    aria-label="How RSS classification works"
                                                                    title={rssInfoText}
                                                                >
                                                                    <InfoCircleIcon />
                                                                </button>
                                                                <span className="ai-routing-info-popover" role="tooltip">
                                                                    {rssInfoText}
                                                                </span>
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>
                                                <div className="ai-routing-controls">
                                                    <div className="ai-routing-select">
                                                        {customOptions.length > 0 ? (
                                                            <CustomSelect
                                                                value={selectValue}
                                                                options={customOptions}
                                                                onChange={async (newVal) => {
                                                                    const nextEntry = isRssFeature
                                                                        ? (newVal === 'disabled'
                                                                            ? { ...routing, provider: 'disabled', enabled: false }
                                                                            : { ...routing, provider: newVal, enabled: true })
                                                                        : { ...routing, provider: newVal };
                                                                    const newRouting = { ...settings.ai_routing, [feature]: nextEntry };
                                                                    try {
                                                                        await saveAiRouting(newRouting);
                                                                        flash(
                                                                            'success',
                                                                            isRssFeature && newVal === 'disabled'
                                                                                ? 'RSS AI classification disabled — feeds will use keyword filtering.'
                                                                                : 'Routing updated.'
                                                                        );
                                                                    } catch {
                                                                        flash('error', 'Failed to update routing.');
                                                                    }
                                                                }}
                                                                disabled={saving}
                                                            />
                                                        ) : (
                                                            <CustomSelect
                                                                value=""
                                                                options={[]}
                                                                placeholder="No keys set"
                                                                disabled={true}
                                                            />
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    </div>
                    </>
                )}

                {/* =========================================================================
                    TAB: MAIL SMTP (Compact 2-Column with Security Side Card)
                   ========================================================================= */}
                {activeMainTab === 'mail' && (
                    <>
                        <div className="settings-section-label">Mail SMTP Integration</div>
                        <div className="settings-mail-layout">
                        <div className="card settings-card settings-mail-card" data-tour="settings-mail-config">
                            {/* Header row */}
                            <div className="settings-service-row settings-mail-header">
                                <div className="settings-service-icon" style={{ backgroundColor: '#eefdf8', borderColor: 'rgba(15,110,86,.2)' }}>
                                    <MailIcon />
                                </div>
                                <div className="settings-service-info">
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                        <div className="settings-service-name">Email Auto-Sync</div>
                                        {settings.smtp_last_polled_at && (
                                            <span className="settings-mail-polled-meta">
                                                Last polled: {new Date(settings.smtp_last_polled_at).toLocaleString()}
                                            </span>
                                        )}
                                    </div>
                                    <div className="settings-service-desc">
                                        Connect your inbox via IMAP to poll recruiter emails and auto-update application statuses.
                                    </div>
                                </div>
                                <div className="settings-service-status" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                    {loading ? (
                                        <InlineSpinner size="xs" label="Loading mail sync status" />
                                    ) : smtpConnected ? (
                                        <span className="token-badge token-badge-active"><CheckIcon /> Connected</span>
                                    ) : (
                                        <span className="token-badge token-badge-missing">Not set</span>
                                    )}
                                    <button className="btn btn-sm" onClick={() => setSmtpExpanded(v => !v)} disabled={loading}
                                        style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                                        {smtpExpanded ? 'Hide' : 'Configure'} <ChevronIcon open={smtpExpanded} />
                                    </button>
                                </div>
                            </div>

                            {/* Expanded form */}
                            <div
                                style={{
                                    maxHeight: smtpExpanded ? '1600px' : '0',
                                    opacity: smtpExpanded ? 1 : 0,
                                    overflow: 'hidden',
                                    transition: 'max-height 0.25s ease-in-out, opacity 0.25s ease-in-out'
                                }}
                            >
                                <div className="token-input-section smtp-compact-section" style={{ borderTopColor: smtpExpanded ? 'var(--border)' : 'transparent', transition: 'border-color 0.25s ease-in-out' }}>
                                    {/* Compact grouped automation toggles */}
                                    <div className="smtp-toggles-group" data-tour="settings-mail-toggles">
                                        <div className="smtp-toggle-row">
                                            <div className="smtp-polling-bar__text">
                                                <span className="field-label" style={{ marginBottom: 0 }}>Enable Auto-Polling</span>
                                                <span className="token-input-hint" style={{ marginTop: 0 }}>
                                                    Automatically polls your inbox on schedule.
                                                </span>
                                            </div>
                                            <label className="smtp-toggle" htmlFor="smtp-enabled-toggle">
                                                <input
                                                    id="smtp-enabled-toggle"
                                                    type="checkbox"
                                                    checked={smtpForm.smtp_enabled}
                                                    onChange={e => setSmtpField('smtp_enabled', e.target.checked)}
                                                />
                                                <span className="smtp-toggle-track" />
                                            </label>
                                        </div>

                                        <div className="smtp-toggle-row">
                                            <div className="smtp-polling-bar__text">
                                                <span className="field-label" style={{ marginBottom: 0 }}>Auto-Create LinkedIn Applications</span>
                                                <span className="token-input-hint" style={{ marginTop: 0 }}>
                                                    Auto-fetch job details and save new applications from LinkedIn confirmation emails.
                                                </span>
                                            </div>
                                            <label className="smtp-toggle" htmlFor="smtp-auto-create-linkedin-toggle">
                                                <input
                                                    id="smtp-auto-create-linkedin-toggle"
                                                    type="checkbox"
                                                    checked={smtpForm.smtp_auto_create_linkedin}
                                                    onChange={e => setSmtpField('smtp_auto_create_linkedin', e.target.checked)}
                                                />
                                                <span className="smtp-toggle-track" />
                                            </label>
                                        </div>

                                        <div className="smtp-toggle-row">
                                            <div className="smtp-polling-bar__text">
                                                <span className="field-label" style={{ marginBottom: 0 }}>Suggest Missing Applications</span>
                                                <span className="token-input-hint" style={{ marginTop: 0 }}>
                                                    Notify to add applications detected in non-LinkedIn or unmatched emails.
                                                </span>
                                            </div>
                                            <label className="smtp-toggle" htmlFor="smtp-suggest-missing-apps-toggle">
                                                <input
                                                    id="smtp-suggest-missing-apps-toggle"
                                                    type="checkbox"
                                                    checked={smtpForm.smtp_suggest_missing_apps}
                                                    onChange={e => setSmtpField('smtp_suggest_missing_apps', e.target.checked)}
                                                />
                                                <span className="smtp-toggle-track" />
                                            </label>
                                        </div>

                                        <div className="smtp-toggle-row">
                                            <div className="smtp-polling-bar__text">
                                                <span className="field-label" style={{ marginBottom: 0 }}>Auto-Add Interviews from Calendar Invites</span>
                                                <span className="token-input-hint" style={{ marginTop: 0 }}>
                                                    Automatically schedules interviews from .ics calendar invites with one-click undo.
                                                </span>
                                            </div>
                                            <label className="smtp-toggle" htmlFor="smtp-auto-create-interviews-toggle">
                                                <input
                                                    id="smtp-auto-create-interviews-toggle"
                                                    type="checkbox"
                                                    checked={smtpForm.smtp_auto_create_interviews}
                                                    onChange={e => setSmtpField('smtp_auto_create_interviews', e.target.checked)}
                                                />
                                                <span className="smtp-toggle-track" />
                                            </label>
                                        </div>

                                        <div className="smtp-toggle-row">
                                            <div className="smtp-polling-bar__text">
                                                <span className="field-label" style={{ marginBottom: 0 }}>Suggest Non-Interview Calendar Events</span>
                                                <span className="token-input-hint" style={{ marginTop: 0 }}>
                                                    Suggest adding career workshops, meetups, timed assessments, or invites to your calendar with one-click dismiss.
                                                </span>
                                            </div>
                                            <label className="smtp-toggle" htmlFor="smtp-suggest-calendar-events-toggle">
                                                <input
                                                    id="smtp-suggest-calendar-events-toggle"
                                                    type="checkbox"
                                                    checked={smtpForm.smtp_suggest_calendar_events}
                                                    onChange={e => setSmtpField('smtp_suggest_calendar_events', e.target.checked)}
                                                />
                                                <span className="smtp-toggle-track" />
                                            </label>
                                        </div>
                                    </div>

                                    {/* Compact 2-row Form Grid */}
                                    <div className="smtp-form-grid smtp-form-grid--compact">
                                        <div className="smtp-row-connection">
                                            <div className="smtp-field">
                                                <label className="field-label" htmlFor="smtp-email">Email Address</label>
                                                <input
                                                    id="smtp-email"
                                                    className={`field-input${smtpErrors.smtp_email ? ' field-input--error' : ''}`}
                                                    aria-invalid={Boolean(smtpErrors.smtp_email)}
                                                    type="email"
                                                    placeholder="you@gmail.com"
                                                    value={smtpForm.smtp_email}
                                                    onChange={e => setSmtpField('smtp_email', e.target.value)}
                                                    autoComplete="off"
                                                />
                                                {smtpErrors.smtp_email && <div role="alert" className="field-error-msg">{smtpErrors.smtp_email}</div>}
                                            </div>

                                            <div className="smtp-field">
                                                <label className="field-label" htmlFor="smtp-host">IMAP Host</label>
                                                <input
                                                    id="smtp-host"
                                                    className={`field-input${smtpErrors.smtp_host ? ' field-input--error' : ''}`}
                                                    aria-invalid={Boolean(smtpErrors.smtp_host)}
                                                    type="text"
                                                    placeholder="imap.gmail.com"
                                                    value={smtpForm.smtp_host}
                                                    onChange={e => setSmtpField('smtp_host', e.target.value)}
                                                    autoComplete="off"
                                                />
                                                {smtpErrors.smtp_host && <div role="alert" className="field-error-msg">{smtpErrors.smtp_host}</div>}
                                            </div>

                                            <div className="smtp-field">
                                                <label className="field-label" htmlFor="smtp-port">Port</label>
                                                <input
                                                    id="smtp-port"
                                                    className={`field-input${smtpErrors.smtp_port ? ' field-input--error' : ''}`}
                                                    aria-invalid={Boolean(smtpErrors.smtp_port)}
                                                    type="number"
                                                    placeholder="993"
                                                    value={smtpForm.smtp_port}
                                                    onChange={e => setSmtpField('smtp_port', e.target.value)}
                                                />
                                                {smtpErrors.smtp_port && <div role="alert" className="field-error-msg">{smtpErrors.smtp_port}</div>}
                                            </div>
                                        </div>
                                        <div className="token-input-hint smtp-row-hint">
                                            Host &amp; port auto-fill for Gmail, Outlook, and Yahoo.
                                        </div>

                                        <div className="smtp-row-auth">
                                            <div className="smtp-field" style={{ position: 'relative' }}>
                                                <label className="field-label" htmlFor="smtp-password">
                                                    App Password {settings.smtp_password_set && !smtpForm.smtp_password && (
                                                        <span className="token-badge token-badge-active" style={{ fontSize: 10, marginLeft: 6 }}>
                                                            <CheckIcon /> Saved
                                                        </span>
                                                    )}
                                                </label>
                                                <div style={{ display: 'flex', gap: 6 }}>
                                                    <input
                                                        id="smtp-password"
                                                        className="field-input"
                                                        type={showPassword ? 'text' : 'password'}
                                                        placeholder={settings.smtp_password_set ? '••••••••••••••••' : 'Enter app password'}
                                                        value={smtpForm.smtp_password}
                                                        onChange={e => setSmtpField('smtp_password', e.target.value)}
                                                        autoComplete="new-password"
                                                        style={{ flex: 1, minWidth: 0 }}
                                                    />
                                                    <button type="button" className="btn btn-sm" onClick={() => setShowPassword(v => !v)}>
                                                        {showPassword ? 'Hide' : 'Show'}
                                                    </button>
                                                </div>
                                                <div className="token-input-hint">
                                                    Use an <strong>App Password</strong>, not your main password.{' '}
                                                    {smtpForm.smtp_email?.includes('gmail') && (
                                                        <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noopener noreferrer">Generate for Gmail →</a>
                                                    )}
                                                </div>
                                            </div>

                                            <div className="smtp-field">
                                                <label className="field-label" htmlFor="smtp-interval">Poll Interval</label>
                                                <select
                                                    id="smtp-interval"
                                                    className="field-input"
                                                    value={smtpForm.smtp_poll_interval_min}
                                                    onChange={e => setSmtpField('smtp_poll_interval_min', Number(e.target.value))}
                                                >
                                                    <option value={5}>Every 5 minutes</option>
                                                    <option value={15}>Every 15 minutes</option>
                                                    <option value={30}>Every 30 minutes</option>
                                                    <option value={60}>Every hour</option>
                                                    <option value={360}>Every 6 hours</option>
                                                </select>
                                            </div>
                                        </div>
                                    </div>

                                    {/* Test result banner */}
                                    {testResult && (
                                        <div
                                            className={`settings-toast ${testResult.success ? 'toast-success' : 'toast-error'}`}
                                            role={testResult.success ? 'status' : 'alert'}
                                            style={{ marginTop: 10 }}
                                        >
                                            {testResult.success ? (
                                                <><CheckIcon /> Connection successful!</>
                                            ) : (
                                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                                    <AlertTriangleIcon size={14} />
                                                    <span>{testResult.error || 'Connection failed. Please verify your email, host, port, and App Password.'}</span>
                                                    <a
                                                        href={getErrorHelpUrl('imap-auth-failed')}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        className="error-help-link"
                                                    >
                                                        Troubleshooting ↗
                                                    </a>
                                                </span>
                                            )}
                                        </div>
                                    )}

                                    {/* Action buttons + Email Logs toggle in one row */}
                                    <div className="smtp-footer-bar">
                                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                                            <button
                                                id="test-smtp-btn"
                                                className="btn btn-sm"
                                                onClick={handleTest}
                                                disabled={testing || !smtpForm.smtp_email || !smtpForm.smtp_host}
                                            >
                                                {testing ? 'Testing…' : 'Test Connection'}
                                            </button>
                                            <button
                                                id="save-smtp-btn"
                                                className="btn btn-primary btn-sm"
                                                onClick={handleSmtpSave}
                                                disabled={saving || (!smtpDirty && !smtpForm.smtp_password)}
                                            >
                                                {saving ? 'Saving…' : 'Save Settings'}
                                            </button>
                                        </div>
                                        {smtpConnected && (
                                            <button
                                                type="button"
                                                className="btn btn-sm"
                                                onClick={handleLoadLogs}
                                                style={{ display: 'flex', alignItems: 'center', gap: 5 }}
                                            >
                                                {logsOpen ? 'Hide' : 'View'} Email Logs <ChevronIcon open={logsOpen} />
                                            </button>
                                        )}
                                    </div>
                                </div>
                            </div>

                            {/* Email Logs button when collapsed + logs drawer */}
                            {smtpConnected && !smtpExpanded && (
                                <div style={{ marginTop: 12, borderTop: '1px solid var(--border)', paddingTop: 12 }}>
                                    <button
                                        type="button"
                                        className="btn btn-sm"
                                        onClick={handleLoadLogs}
                                        style={{ display: 'flex', alignItems: 'center', gap: 5 }}
                                    >
                                        {logsOpen ? 'Hide' : 'View'} Email Logs <ChevronIcon open={logsOpen} />
                                    </button>
                                </div>
                            )}

                            {smtpConnected && (
                                <div
                                    style={{
                                        maxHeight: logsOpen ? '420px' : '0',
                                        opacity: logsOpen ? 1 : 0,
                                        overflow: 'hidden',
                                        transition: 'max-height 0.25s ease-in-out, opacity 0.25s ease-in-out'
                                    }}
                                >
                                    <div style={{ marginTop: 10 }}>
                                        {logsLoading ? (
                                            <div className="section-inline-loader section-inline-loader--compact">
                                                <InlineSpinner size="xs" label="Loading email logs" />
                                                <span>Loading…</span>
                                            </div>
                                        ) : logs.length === 0 ? (
                                            <div className="token-input-hint" style={{ padding: '12px 0' }}>No emails processed yet.</div>
                                        ) : (
                                            <div className="smtp-logs-list">
                                                {logs.map(log => {
                                                    const sc = STATUS_COLORS[log.classified_status] || STATUS_COLORS.unknown;
                                                    const isMatched = Boolean(log.application_id || log.matched_company);
                                                    return (
                                                        <div key={log.id} className="smtp-log-row">
                                                            <div className="smtp-log-meta">
                                                                <span className="smtp-log-from">{log.from_address}</span>
                                                                <span className="smtp-log-date">
                                                                    {log.received_at ? new Date(log.received_at).toLocaleDateString() : '—'}
                                                                </span>
                                                            </div>
                                                            <div className="smtp-log-subject">{log.subject || '(no subject)'}</div>
                                                            <div className="smtp-log-footer">
                                                                {log.matched_company && (
                                                                    <span className="smtp-log-match">
                                                                        {log.matched_company}{log.matched_role ? ` · ${log.matched_role}` : ''}
                                                                    </span>
                                                                )}
                                                                <span className="smtp-log-status" style={{ background: sc.bg, color: sc.color }}>
                                                                    {log.classified_status}
                                                                </span>
                                                                <span
                                                                    className="smtp-log-confidence"
                                                                    title={isMatched ? 'Application match confidence' : 'No matching application found in JobPilot'}
                                                                >
                                                                    {isMatched ? `${Math.round((log.confidence_score || 0) * 100)}%` : 'Unmatched'}
                                                                </span>
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>

                        <aside className="email-security-callout" data-tour="settings-mail-security" data-testid="email-security-callout">
                            <div className="email-security-callout__head">
                                <LockIcon size={15} />
                                <span>{EMAIL_SECURITY_GUIDE.title}</span>
                            </div>
                            <p className="email-security-callout__body">{EMAIL_SECURITY_GUIDE.summary}</p>
                            <ol className="email-security-callout__steps">
                                {EMAIL_SECURITY_GUIDE.steps.map((s, idx) => (
                                    <li key={idx}>{s}</li>
                                ))}
                            </ol>

                            <div className="email-filters-helper" data-testid="email-forwarding-filters">
                                <button
                                    type="button"
                                    className="email-filters-helper__toggle"
                                    aria-expanded={isMobileFiltersViewport ? filtersHelperOpen : undefined}
                                    aria-haspopup={!isMobileFiltersViewport ? 'dialog' : undefined}
                                    onClick={() => setFiltersHelperOpen((v) => !v)}
                                >
                                    <span>Ready-Made Forwarding Filters (Gmail XML &amp; Copy)</span>
                                    {isMobileFiltersViewport && <ChevronIcon open={filtersHelperOpen} />}
                                </button>

                                {isMobileFiltersViewport && (
                                    <div
                                        className={`email-filters-helper__collapse${filtersHelperOpen ? ' is-open' : ''}`}
                                        aria-hidden={!filtersHelperOpen}
                                    >
                                        <div className="email-filters-helper__collapse-inner">
                                            {renderForwardingFiltersBody(false)}
                                        </div>
                                    </div>
                                )}

                                {!isMobileFiltersViewport && filtersHelperOpen && (
                                    <ModalPortal>
                                        <div
                                            className="modal-overlay email-filters-modal-overlay"
                                            role="dialog"
                                            aria-modal="true"
                                            aria-label="Ready-Made Forwarding Filters"
                                            onClick={(e) => {
                                                if (e.target === e.currentTarget) setFiltersHelperOpen(false);
                                            }}
                                        >
                                            <div
                                                className="modal modal--wide email-filters-modal"
                                                onClick={(e) => e.stopPropagation()}
                                            >
                                                <div className="modal-header">
                                                    <div>
                                                        <h2 style={{ margin: 0, fontSize: '1.1rem' }}>Ready-Made Forwarding Filters</h2>
                                                        <div style={{ fontSize: '12px', color: 'var(--t2)', marginTop: '2px' }}>
                                                            Gmail XML export &amp; copyable recruiter filter queries
                                                        </div>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        className="modal-close"
                                                        aria-label="Close forwarding filters"
                                                        onClick={() => setFiltersHelperOpen(false)}
                                                    >
                                                        ✕
                                                    </button>
                                                </div>
                                                <div className="modal-body">
                                                    {renderForwardingFiltersBody(true)}
                                                </div>
                                                <div className="modal-footer">
                                                    <button
                                                        type="button"
                                                        className="btn"
                                                        onClick={() => setFiltersHelperOpen(false)}
                                                    >
                                                        Close
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    </ModalPortal>
                                )}
                            </div>
                        </aside>
                        </div>
                    </>
                )}

                {/* =========================================================================
                    TAB: EXTENSIONS (Companion Browser Tools)
                   ========================================================================= */}
                {activeMainTab === 'extensions' && (
                    <div className="settings-general-stack">
                        <div className="card settings-card settings-compact-card">
                            <div className="settings-card-eyebrow">Companion Browser Extension</div>

                            <div className="settings-extension-hero">
                                <div className="settings-extension-hero__brand">
                                    <img
                                        src="/snapjob-icon.png"
                                        alt="SnapJob extension icon"
                                        className="settings-extension-icon"
                                        width="52"
                                        height="52"
                                    />
                                    <div className="settings-extension-hero__info">
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                            <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: 'var(--t1)' }}>
                                                SnapJob for Chrome
                                            </h3>
                                            <span className="token-badge token-badge-active">Recommended</span>
                                        </div>
                                        <p style={{ margin: '6px 0 0', fontSize: '13px', color: 'var(--t2)', lineHeight: 1.55, maxWidth: '600px' }}>
                                            Built specifically for JobPilot to eliminate manual copy-pasting. Whenever you&apos;re viewing a job posting on LinkedIn, Greenhouse, Lever, or any company careers page, capture the company, role, location, job link, and full description in a single shortcut — then paste it straight into JobPilot.
                                        </p>
                                    </div>
                                </div>
                                <a
                                    href={SNAPJOB_EXTENSION_URL}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="btn btn-primary settings-extension-cta"
                                    style={{ whiteSpace: 'nowrap', textDecoration: 'none' }}
                                >
                                    <ChromeWebStoreIcon size={18} />
                                    <span>Get SnapJob for Chrome ↗</span>
                                </a>
                            </div>

                            <div className="settings-extension-steps">
                                <div className="settings-extension-step">
                                    <span className="settings-extension-step__num">1</span>
                                    <div>
                                        <div className="settings-service-name">Open any job posting</div>
                                        <div className="settings-service-desc">Works on LinkedIn, Greenhouse, Lever, Comeet, Workday, and company career sites.</div>
                                    </div>
                                </div>
                                <div className="settings-extension-step">
                                    <span className="settings-extension-step__num">2</span>
                                    <div>
                                        <div className="settings-service-name">
                                            Press <kbd className="jp-kbd">Alt</kbd> + <kbd className="jp-kbd">Shift</kbd> + <kbd className="jp-kbd">C</kbd>
                                        </div>
                                        <div className="settings-service-desc">SnapJob extracts the structured company, role title, location, URL, and description to your clipboard.</div>
                                    </div>
                                </div>
                                <div className="settings-extension-step">
                                    <span className="settings-extension-step__num">3</span>
                                    <div>
                                        <div className="settings-service-name">
                                            Press <kbd className="jp-kbd">Ctrl</kbd> + <kbd className="jp-kbd">V</kbd> in JobPilot
                                        </div>
                                        <div className="settings-service-desc">Paste directly on the Applications page (or inside New Application) and every field auto-fills instantly.</div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {/* =========================================================================
                    TAB: ABOUT (Version, Open Source, Bug Reports, Terms & Privacy)
                   ========================================================================= */}
                {activeMainTab === 'about' && (
                    <div className="settings-general-grid">
                        <div className="card settings-card settings-compact-card">
                            <div className="settings-card-eyebrow">About JobPilot</div>

                            <div className="settings-service-row settings-compact-row">
                                <div className="settings-service-info">
                                    <div className="settings-service-name">JobPilot v2.0</div>
                                    <div className="settings-service-desc">Career command center for tracking applications, tailoring CVs, and organizing interview insights.</div>
                                </div>
                            </div>

                            <div className="settings-service-row settings-compact-row">
                                <div className="settings-service-info">
                                    <div className="settings-service-name">Tutorials &amp; User Guide</div>
                                    <div className="settings-service-desc">Step-by-step guides, interactive feature demos, setup walkthroughs, and troubleshooting Q&amp;A.</div>
                                </div>
                                <div className="settings-service-status">
                                    <a
                                        href="/tutorials"
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="btn btn-sm"
                                        style={{ textDecoration: 'none' }}
                                        data-testid="settings-open-tutorials-link"
                                    >
                                        Open Tutorials ↗
                                    </a>
                                </div>
                            </div>

                            <div className="settings-service-row settings-compact-row">
                                <div className="settings-service-info">
                                    <div className="settings-service-name">Open Source on GitHub</div>
                                    <div className="settings-service-desc">Browse the source code, release notes, and documentation.</div>
                                </div>
                                <div className="settings-service-status">
                                    <a
                                        href={GITHUB_REPO_URL}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="btn btn-sm"
                                        style={{ textDecoration: 'none' }}
                                    >
                                        GitHub Repo ↗
                                    </a>
                                </div>
                            </div>

                            <div className="settings-service-row settings-compact-row settings-compact-row--last">
                                <div className="settings-service-info">
                                    <div className="settings-service-name">Found a Bug or Have an Idea?</div>
                                    <div className="settings-service-desc">Report issues or request improvements directly on GitHub Issues.</div>
                                </div>
                                <div className="settings-service-status">
                                    <a
                                        href={GITHUB_NEW_ISSUE_URL}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="btn btn-primary btn-sm"
                                        style={{ textDecoration: 'none' }}
                                    >
                                        Report a Bug ↗
                                    </a>
                                </div>
                            </div>
                        </div>

                        <div className="card settings-card settings-compact-card">
                            <div className="settings-card-eyebrow">Legal &amp; Privacy</div>

                            <div className="settings-service-row settings-compact-row">
                                <div className="settings-service-info">
                                    <div className="settings-service-name">Privacy Policy</div>
                                    <div className="settings-service-desc">How JobPilot handles your account data, CV files, API keys, and optional email sync.</div>
                                </div>
                                <div className="settings-service-status">
                                    <a
                                        href="/privacy.html"
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="btn btn-sm"
                                        style={{ textDecoration: 'none' }}
                                    >
                                        Read Policy ↗
                                    </a>
                                </div>
                            </div>

                            <div className="settings-service-row settings-compact-row settings-compact-row--last">
                                <div className="settings-service-info">
                                    <div className="settings-service-name">Terms of Service</div>
                                    <div className="settings-service-desc">Usage terms, BYOK API responsibility, and service disclaimers.</div>
                                </div>
                                <div className="settings-service-status">
                                    <a
                                        href="/terms.html"
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="btn btn-sm"
                                        style={{ textDecoration: 'none' }}
                                    >
                                        Read Terms ↗
                                    </a>
                                </div>
                            </div>
                        </div>
                    </div>
                )}

            </div>
            </div>

            {deleteModalOpen && (
                <ModalPortal>
                    <div className="modal-overlay" onClick={closeDeleteAccountModal}>
                        <div
                            className="modal delete-account-modal"
                            role="dialog"
                            aria-modal="true"
                            aria-labelledby="delete-account-modal-title"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="modal-header">
                                <h2 id="delete-account-modal-title" style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', color: '#b91c1c' }}>
                                    <AlertTriangleIcon size={18} />
                                    Delete Account Permanently
                                </h2>
                                <button
                                    type="button"
                                    className="modal-close"
                                    onClick={closeDeleteAccountModal}
                                    disabled={deletingAccount}
                                    aria-label="Close delete account dialog"
                                >
                                    ✕
                                </button>
                            </div>
                            <form onSubmit={handleDeleteAccountSubmit}>
                                <div className="modal-body">
                                    <div className="delete-account-warning">
                                        <strong>This action cannot be undone.</strong> Deleting your account permanently erases all of your JobPilot data in a single atomic operation:
                                        <ul>
                                            <li>All job applications, status history, and calendar events</li>
                                            <li>All saved CV versions, skills, career goals, and portfolio projects</li>
                                            <li>All interview insights, AI reports, and networking contacts</li>
                                            <li>All encrypted AI API keys, IMAP credentials, RSS/search settings, and email logs</li>
                                            <li>Your JobPilot login account and local cache on this device</li>
                                        </ul>
                                    </div>

                                    <div className="delete-account-export-bar">
                                        <span>Want a backup first?</span>
                                        <button
                                            type="button"
                                            className="btn btn-sm"
                                            disabled={Boolean(exportingKey) || deletingAccount}
                                            onClick={() => handleExportDownload('all-xlsx', '/api/export/all', 'JobPilot_Workspace.xlsx', 'Full Workspace Excel')}
                                        >
                                            {exportingKey === 'all-xlsx' ? 'Exporting…' : 'Export Workspace (.xlsx)'}
                                        </button>
                                    </div>

                                    <div className="modal-section" style={{ marginBottom: 0 }}>
                                        <label htmlFor="delete-account-confirm-input">
                                            Type <strong>DELETE</strong> to confirm permanent deletion:
                                        </label>
                                        <input
                                            id="delete-account-confirm-input"
                                            type="text"
                                            className={`field-input${deleteAccountError ? ' field-input--error' : ''}`}
                                            value={deleteConfirmText}
                                            onChange={(e) => {
                                                setDeleteConfirmText(e.target.value);
                                                if (deleteAccountError) setDeleteAccountError('');
                                            }}
                                            placeholder="DELETE"
                                            autoComplete="off"
                                            spellCheck={false}
                                            disabled={deletingAccount}
                                            autoFocus
                                        />
                                        {deleteAccountError && (
                                            <div role="alert" className="field-error-msg">
                                                {deleteAccountError}
                                            </div>
                                        )}
                                    </div>
                                </div>
                                <div className="modal-footer">
                                    <button
                                        type="button"
                                        className="btn"
                                        onClick={closeDeleteAccountModal}
                                        disabled={deletingAccount}
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="submit"
                                        className="btn btn-danger-solid"
                                        disabled={deleteConfirmText !== 'DELETE' || deletingAccount}
                                    >
                                        {deletingAccount ? 'Deleting account…' : 'Permanently Delete Account'}
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>
                </ModalPortal>
            )}
        </div>
    );
};

export default SettingsPage;
