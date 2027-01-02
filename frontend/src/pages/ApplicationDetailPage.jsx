import React, { useState, useMemo, useEffect, useContext, useRef, useCallback } from 'react';
import { QueryClientContext } from '@tanstack/react-query';
import RejectModal from '../components/RejectModal';
import { RescheduleEventModal, CancelEventModal } from '../components/EventActionModals';
import LocalizedDateInput from '../components/LocalizedDateInput';
import ModalPortal from '../components/ModalPortal';
import ContactAutocompleteInput from '../components/ContactAutocompleteInput';
import SnapJobFallbackCallout from '../components/SnapJobFallbackCallout';
import { useToast } from '../components/ToastProvider';
import { useConfirm } from '../components/ConfirmProvider';
import { statusBadgeClass, formatDate, getTodayInTimezone, calculateCalendarDaysDiff, isActiveStatus, isArchivedStatus, getTextDirection, isIsraelTimezone } from '../utils/helpers';
import { normalizeMultilineText } from '../utils/textNormalizer';
import { fetchJobFromUrl } from '../services/dataService';
import { parseApplicationJson } from '../utils/applicationJsonParser';
import { getErrorHelpUrl } from '../utils/errorHelpLinks';
import {
    getFriendlyApiError,
    validateEntityName,
    validateCvFileName,
    validateProseText,
    validateOptionalUrl,
    extractApiValidationError,
} from '../utils/inputValidation';
import {
    normalizeFetchUrl,
    looksLikeJobUrl,
    getFailedUrlReason,
    recordFailedUrl,
    FAILED_URL_TTL_MS,
    TRANSIENT_FAILED_URL_TTL_MS,
} from '../utils/jobFetchGuard';
import { buildApplicationProgress } from '../utils/applicationProgress';
import { useSettings } from '../hooks/useSettings';
import { useApplicationHistory } from '../hooks/useApplicationHistory';
import { useEvents } from '../hooks/useEvents';
import { useInterviews } from '../hooks/useInterviews';
import { GHOSTING_THRESHOLD_DAYS, INTERVIEW_STAGES as STAGES } from '../utils/constants';
import RoleFitAnalysis from '../components/RoleFitAnalysis';
import InlineSpinner from '../components/InlineSpinner';
import apiClient from '../services/apiClient';
import { QUERY_KEYS, applicationDetailQuery } from '../queries/queryDefinitions';
import { getUserScopedKey } from '../utils/userScopedStorage';
import {
    ClipboardIcon,
    PhoneIcon,
    FileTextIcon,
    LaptopIcon,
    AwardIcon,
    TrophyIcon,
    UndoIcon,
    ArrowLeftIcon,
    ArrowLeftRightIcon,
    AlertTriangleIcon,
    GhostIcon,
    EditIcon,
    TrashIcon,
    UserIcon,
} from '../components/Icons';

// ── Status pipeline order ─────────────────────────────────────────────────────
const STATUS_PIPELINE = [
    { label: 'Applied', icon: <ClipboardIcon size={13} /> },
    { label: 'Screening', icon: <PhoneIcon size={13} /> },
    { label: 'Assessment', icon: <FileTextIcon size={13} /> },
    { label: 'Interviewing', icon: <LaptopIcon size={13} /> },
    { label: 'Offer', icon: <AwardIcon size={13} /> },
    { label: 'Hired', icon: <TrophyIcon size={13} /> },
];

const ALL_STATUSES = [
    ...STATUS_PIPELINE,
    { label: 'Rejected', icon: '✕' },
    { label: 'Withdrawn', icon: <UndoIcon size={13} /> },
    { label: 'Ignored', icon: <GhostIcon size={14} /> }
];

// ── Tiny icon helpers ─────────────────────────────────────────────────────────
const IconCal = () => (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" width="15" height="15">
        <rect x="2" y="4" width="16" height="14" rx="2" />
        <path d="M2 8h16M7 2v4M13 2v4" />
    </svg>
);
const IconPin = () => (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" width="15" height="15">
        <path d="M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z" />
        <path d="M10 11v7M7 18h6" />
    </svg>
);
const IconUser = () => (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" width="15" height="15">
        <circle cx="10" cy="6" r="4" />
        <path d="M2 18c0-4 3.6-7 8-7s8 3 8 7" />
    </svg>
);
const IconFile = () => (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" width="15" height="15">
        <path d="M6 2h6l4 4v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z" />
        <path d="M12 2v4h4M8 13h4M8 10h4M8 7h2" />
    </svg>
);
const IconLink = () => (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" width="15" height="15">
        <path d="M11 5h4v4M15 5l-6 6M9 6H5a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h7a2 2 0 0 0 2-2v-4" />
    </svg>
);
const IconChevronDown = ({ size = 16 }) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" width={size} height={size} aria-hidden="true">
        <polyline points="6 9 12 15 18 9" />
    </svg>
);


// ── Company initial avatar ────────────────────────────────────────────────────
function CompanyAvatar({ name }) {

    const initials = name
        ? name.split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase()
        : '?';
    // deterministic hue from name
    const hue = [...(name || '')].reduce((acc, c) => acc + c.charCodeAt(0), 0) % 360;
    return (
        <div className="adp-avatar" style={{ '--avatar-hue': hue }}>
            {initials}
        </div>
    );
}

const STEP_ICONS = {
    applied: <ClipboardIcon size={13} />,
    screening: <PhoneIcon size={13} />,
    assessment: <FileTextIcon size={13} />,
    interviewing: <LaptopIcon size={13} />,
    offer: <AwardIcon size={13} />,
    hired: <TrophyIcon size={13} />,
    rejected: '✕',
    withdrawn: <UndoIcon size={15} />,
    ignored: <GhostIcon size={16} />,
};

function getStepTooltip(step, timezone) {
    const formattedDate = step.date ? formatDate(step.date, timezone) : '';
    const rounds = step.interviewRounds || [];
    const stageTrail = step.stages?.length > 0 ? step.stages.join(' → ') : '';
    if (step.state === 'bypassed') return `${step.label} · Skipped / not logged`;
    if (step.state === 'unreached') return `${step.label} · Not reached`;
    if (step.state === 'future') {
        if (rounds.length > 0) {
            const summary = rounds
                .map((r) => `${r.date ? `${formatDate(r.date, timezone)} ` : ''}${r.label}`)
                .join(' → ');
            return `${step.label} · ${summary}`;
        }
        return step.label;
    }
    const parts = [step.label];
    if (rounds.length > 0) {
        parts.push(
            rounds
                .map((r) => `${r.date ? `${formatDate(r.date, timezone)} ` : ''}${r.label}${r.upcoming ? ' (Upcoming)' : ''}`)
                .join(' → ')
        );
    } else if (stageTrail) {
        parts.push(stageTrail);
    }
    if (formattedDate && rounds.length === 0) parts.push(formattedDate);
    return parts.join(' · ');
}

function getStepSubLabel(step) {
    const completed = step.completedInterviewCount || 0;
    const upcoming = step.upcomingInterviewCount || 0;
    if (completed > 0 && upcoming > 0) {
        return `${completed} ${completed === 1 ? 'interview' : 'interviews'} · ${upcoming} upcoming`;
    }
    if (completed > 0) {
        return `${completed} ${completed === 1 ? 'interview' : 'interviews'}`;
    }
    if (upcoming > 0) {
        return `${upcoming} scheduled`;
    }
    if (step.stages?.length > 0 && (step.state === 'done' || step.state === 'active')) {
        return step.stages.length === 1
            ? step.stages[0]
            : `${step.stages[step.stages.length - 1]} +${step.stages.length - 1}`;
    }
    return '';
}

// ── Status stepper ────────────────────────────────────────────────────────────
function StatusStepper({ steps = [], timezone }) {
    return (
        <div className="adp-stepper">
            {steps.map((step) => {
                const icon = step.state === 'done' ? '✓' : (STEP_ICONS[step.key] || null);
                const lineClass = step.connectorToNext && step.connectorToNext !== 'future'
                    ? ` adp-step-line--${step.connectorToNext}`
                    : '';
                const subLabel = getStepSubLabel(step);
                const rounds = step.interviewRounds || [];
                const completedCount = step.completedInterviewCount || 0;
                const hasPopover =
                    rounds.length > 0 ||
                    (step.stages?.length > 0 && (step.state === 'done' || step.state === 'active'));

                return (
                    <React.Fragment key={step.key}>
                        <div
                            className={`adp-step adp-step--${step.state}${hasPopover ? ' adp-step--has-popover' : ''}`}
                            data-step-key={step.key}
                            data-step-state={step.state}
                            tabIndex={hasPopover ? 0 : undefined}
                            title={getStepTooltip(step, timezone)}
                        >
                            <div className="adp-step-dot-wrap">
                                <div className="adp-step-dot">{icon}</div>
                                {completedCount > 0 && (
                                    <span
                                        className="adp-step-count-badge"
                                        data-testid="adp-interview-count-badge"
                                        aria-label={`${completedCount} ${completedCount === 1 ? 'interview' : 'interviews'}`}
                                    >
                                        {completedCount}
                                    </span>
                                )}
                            </div>
                            <span>{step.label}</span>
                            {subLabel && (
                                <small className="adp-step-sub" data-testid="adp-interview-stages-sub">
                                    {subLabel}
                                </small>
                            )}
                            {hasPopover && (
                                <div className="adp-step-popover" role="tooltip" data-testid="adp-interview-popover">
                                    <div className="adp-step-popover__header">
                                        {rounds.length > 0
                                            ? `Interviews (${rounds.length})`
                                            : `Interview Stages (${step.stages.length})`}
                                    </div>
                                    {rounds.length > 0 ? (
                                        <ul className="adp-step-popover__list">
                                            {rounds.map((r) => (
                                                <li key={r.id} className="adp-step-popover__item">
                                                    <span className="adp-step-popover__date">
                                                        {r.date ? formatDate(r.date, timezone) : '—'}
                                                    </span>
                                                    <span className="adp-step-popover__title" dir={getTextDirection(r.label)}>
                                                        {r.label}
                                                    </span>
                                                    {r.upcoming && (
                                                        <span className="adp-upcoming-pill">Upcoming</span>
                                                    )}
                                                </li>
                                            ))}
                                        </ul>
                                    ) : null}
                                    {step.stages?.length > 0 && (
                                        <div className="adp-step-popover__stages">
                                            Stages: {step.stages.join(' → ')}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                        {step.connectorToNext !== null && (
                            <div className={`adp-step-line${lineClass}`} />
                        )}
                    </React.Fragment>
                );
            })}
        </div>
    );
}

// ── Main component ────────────────────────────────────────────────────────────
const ApplicationDetailPage = ({ app, onBack, onUpdate, onUpdateDetails, onDelete, onReanalyzeFit, isReanalyzingFit = false, contacts, cvVersions, dismissedGhostings = {}, dismissGhosting = () => { }, backLabel = 'Back to Tracker', onHydrateInfo }) => {
    const { addToast } = useToast();
    const confirm = useConfirm();
    const { settings } = useSettings();
    const queryClient = useContext(QueryClientContext);
    const effectiveContacts = useMemo(
        () => (Array.isArray(contacts) ? contacts : (queryClient?.getQueryData?.(QUERY_KEYS.CONTACTS) || [])),
        [contacts, queryClient]
    );
    const effectiveCvVersions = useMemo(
        () => (Array.isArray(cvVersions) ? cvVersions : (queryClient?.getQueryData?.(QUERY_KEYS.CV_VERSIONS)?.versions || [])),
        [cvVersions, queryClient]
    );
    const [isDeletingApp, setIsDeletingApp] = useState(false);
    const [isEditDetailsModalOpen, setIsEditDetailsModalOpen] = useState(false);
    const [isSavingDetails, setIsSavingDetails] = useState(false);
    const [isFetchingEditLink, setIsFetchingEditLink] = useState(false);
    const [editFailedFetchVersion, setEditFailedFetchVersion] = useState(0);
    const [editDetailsForm, setEditDetailsForm] = useState({
        company: '',
        role_id: '',
        location: '',
        link: '',
        referal: '',
        cv_file: '',
        info: '',
    });
    const [editDetailsErrors, setEditDetailsErrors] = useState({});
    const editInfoTextareaRef = useRef(null);
    const scrollBodyRef = useRef(null);
    const focusInfoOnOpenRef = useRef(false);
    const initialEditDetailsRef = useRef(null);
    const editDetailsFormRef = useRef(editDetailsForm);
    const isFetchingEditLinkRef = useRef(false);
    const editActiveFetchIdRef = useRef(0);

    useEffect(() => {
        editDetailsFormRef.current = editDetailsForm;
    }, [editDetailsForm]);

    const networkCompanies = useMemo(() => {
        const seen = new Set();
        const result = [];
        for (const c of effectiveContacts) {
            const comp = (c?.company || '').trim();
            if (!comp) continue;
            const key = comp.toLowerCase();
            if (!seen.has(key)) {
                seen.add(key);
                result.push(comp);
            }
        }
        return result.sort((a, b) => a.localeCompare(b));
    }, [effectiveContacts]);

    const normalizedEditLink = useMemo(
        () => normalizeFetchUrl(editDetailsForm.link),
        [editDetailsForm.link]
    );
    const editLinkFailure = useMemo(
        () => (normalizedEditLink ? getFailedUrlReason(normalizedEditLink) : null),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [normalizedEditLink, editFailedFetchVersion]
    );
    const isEditFetchBlocked = Boolean(editLinkFailure);
    const [isActivityLogOpen, setIsActivityLogOpen] = useState(false);
    const { history, isLoading: historyLoading, addNote } = useApplicationHistory(app.id, { enabled: true });
    const { events, updateEvent } = useEvents();
    const { interviews = [] } = useInterviews();
    const [reschedulingEvent, setReschedulingEvent] = useState(null);
    const [cancelingEvent, setCancelingEvent] = useState(null);
    const [isMutatingEvent, setIsMutatingEvent] = useState(false);
    const linkedInsights = useMemo(
        () => (interviews || [])
            .filter(i => i.application_id != null && Number(i.application_id) === Number(app.id))
            .sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0)),
        [interviews, app.id]
    );

    useEffect(() => {
        if (scrollBodyRef.current) {
            scrollBodyRef.current.scrollTop = 0;
        }
        const scrollContainer = document.querySelector('.content');
        if (scrollContainer) {
            scrollContainer.scrollTop = 0;
        }
    }, [app.id]);
    const [isEditing, setIsEditing] = useState(false);
    const [isRejectModalOpen, setIsRejectModalOpen] = useState(false);
    const [isRejectionReasonModalOpen, setIsRejectionReasonModalOpen] = useState(false);
    const [retroRejectReason, setRetroRejectReason] = useState('');
    const [retroAutoReject, setRetroAutoReject] = useState(false);
    const [dismissedRejectionPrompts, setDismissedRejectionPrompts] = useState(() => {
        try {
            return JSON.parse(localStorage.getItem(getUserScopedKey('dismissedRejectionReasonPrompts')) || '{}');
        } catch {
            return {};
        }
    });

    const dismissRejectionPrompt = (appId) => {
        setDismissedRejectionPrompts(prev => {
            const next = { ...prev, [appId]: true };
            try {
                localStorage.setItem(getUserScopedKey('dismissedRejectionReasonPrompts'), JSON.stringify(next));
            } catch {
                // ignore storage write errors
            }
            return next;
        });
        addToast('Reminder dismissed for this application', 'info');
    };

    const openRejectionReasonModal = () => {
        setRetroRejectReason(app.REJECTION_REASON || '');
        setRetroAutoReject(Boolean(app.AUTOMATIC_REJECTION));
        setIsRejectionReasonModalOpen(true);
    };

    const handleSaveRejectionReason = (e) => {
        e.preventDefault();
        const cleanedReason = normalizeMultilineText(retroRejectReason);
        if (!cleanedReason && !retroAutoReject && !(app.REJECTION_REASON || '').trim()) {
            const msg = 'Enter a rejection reason or check "Automatically rejected".';
            setRetroRejectError(msg);
            addToast?.(msg, 'warn');
            return;
        }
        setRetroRejectError('');
        onUpdate(
            app.id,
            app.STATUS,
            app.STAGE,
            null,
            cleanedReason,
            retroAutoReject
        );
        setIsRejectionReasonModalOpen(false);
    };


    const [tempStatus, setTempStatus] = useState(app.STATUS);
    const [tempStage, setTempStage] = useState(app.STAGE);
    const [tempDate, setTempDate] = useState(() => getTodayInTimezone(settings?.timezone));
    const [tempNotes, setTempNotes] = useState('');
    const [tempWithWho, setTempWithWho] = useState('');

    const [newNote, setNewNote] = useState('');
    const [noteError, setNoteError] = useState('');
    const [withWho, setWithWho] = useState('');
    const noteTextareaRef = useRef(null);
    const [retroRejectError, setRetroRejectError] = useState('');
    const [expandedEvents, setExpandedEvents] = useState({});

    const combinedHistory = useMemo(() => {
        const appEvents = (events || [])
            .filter(e => e.application_id != null && Number(e.application_id) === Number(app.id))
            .map(e => {
                const isCanceled = e.status === 'canceled';
                return {
                    id: `event-${e.id}`,
                    event_type: e.type === 'interview'
                        ? (isCanceled ? 'Interview Canceled' : 'Interview Scheduled')
                        : (isCanceled ? 'Event Canceled' : 'Event'),
                    event_date: e.date,
                    notes: e.details,
                    with_who: Array.isArray(e.interviewers) ? e.interviewers.join(', ') : e.interviewers,
                    title: e.title,
                    isEvent: true,
                    type: e.type,
                    eventStatus: e.status || 'scheduled',
                    cancelReason: e.cancelReason || e.cancel_reason || '',
                    rawEvent: e,
                };
            });
        return [...(history || []), ...appEvents].sort((a, b) => new Date(b.event_date) - new Date(a.event_date));
    }, [history, events, app.id]);

    const handleConfirmRescheduleEvent = async (patch) => {
        if (!reschedulingEvent || !updateEvent || isMutatingEvent) return;
        setIsMutatingEvent(true);
        try {
            await updateEvent(reschedulingEvent.id, patch);
            addToast?.(`Rescheduled "${reschedulingEvent.title || 'event'}"`, 'success');
            setReschedulingEvent(null);
        } catch (err) {
            addToast?.(getFriendlyApiError(err, 'Failed to reschedule event.'), 'error');
        } finally {
            setIsMutatingEvent(false);
        }
    };

    const handleConfirmCancelEvent = async ({ status, cancelReason, nextAppStatus }) => {
        if (!cancelingEvent || !updateEvent || isMutatingEvent) return;
        setIsMutatingEvent(true);
        try {
            await updateEvent(cancelingEvent.id, { status, cancelReason });
            if (nextAppStatus && nextAppStatus !== 'keep') {
                onUpdate(app.id, nextAppStatus, app.STAGE, getTodayInTimezone(settings?.timezone));
            }
            addToast?.(`${cancelingEvent.type === 'interview' ? 'Interview' : 'Event'} marked as canceled`, 'info');
            setCancelingEvent(null);
        } catch (err) {
            addToast?.(getFriendlyApiError(err, 'Failed to cancel event.'), 'error');
        } finally {
            setIsMutatingEvent(false);
        }
    };

    const syncNoteTextareaHeight = (el) => {
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
    };

    // Lazy-fetch full job description (`info`) only when omitted on archived rows
    const [hydratedState, setHydratedState] = useState(null); // { appId, info, failed } | null
    const [hydrateNonce, setHydrateNonce] = useState(0);
    const hasHydratedForApp = hydratedState !== null && hydratedState.appId === app?.id;
    const isHydrateFailed = hasHydratedForApp && Boolean(hydratedState.failed);
    const isFetchingInfo = Boolean(app?.id && app?.INFO_OMITTED && !app?.INFO && !hasHydratedForApp);

    useEffect(() => {
        if (!app?.id || !app?.INFO_OMITTED || app?.INFO) return;
        let cancelled = false;
        const fetchDetail = queryClient
            ? queryClient.fetchQuery(applicationDetailQuery(app.id)).then((fullApp) => fullApp?.INFO || '')
            : apiClient.get(`/api/applications/${app.id}`).then(({ data }) => data?.info || '');

        fetchDetail
            .then((fetchedInfo) => {
                if (cancelled) return;
                setHydratedState({ appId: app.id, info: fetchedInfo, failed: false });
                onHydrateInfo?.(app.id, fetchedInfo);
            })
            .catch(() => {
                if (!cancelled) {
                    setHydratedState({ appId: app.id, info: '', failed: true });
                }
            });
        return () => { cancelled = true; };
    }, [app?.id, app?.INFO_OMITTED, app?.INFO, onHydrateInfo, queryClient, hydrateNonce]);

    const handleRetryHydrateInfo = () => {
        setHydratedState(null);
        setHydrateNonce((n) => n + 1);
    };

    const resolvedInfo = app?.INFO || (hasHydratedForApp ? hydratedState.info : '');

    const toggleEvent = (id) => {
        setExpandedEvents(prev => ({ ...prev, [id]: !prev[id] }));
    };

    const handleConfirm = () => {
        const finalStage = tempStatus?.toLowerCase() === 'interviewing' ? tempStage : '';
        onUpdate(app.id, tempStatus, finalStage, tempDate, undefined, undefined, normalizeMultilineText(tempNotes), tempWithWho.trim());
        setIsEditing(false);
        setTempNotes('');
        setTempWithWho('');
    };

    const handleCancel = () => {
        setTempStatus(app.STATUS);
        setTempStage(app.STAGE);
        setTempDate(getTodayInTimezone(settings?.timezone));
        setTempNotes('');
        setTempWithWho('');
        setIsEditing(false);
    };

    const handleAddNote = async (e) => {
        e.preventDefault();
        const normalizedNote = normalizeMultilineText(newNote);
        if (!normalizedNote) {
            const msg = newNote.length > 0
                ? 'Note cannot be blank or spaces only.'
                : 'Please enter a note before adding.';
            setNoteError(msg);
            addToast?.(msg, 'warn');
            return;
        }
        setNoteError('');
        try {
            await addNote(normalizedNote, withWho.trim());
            setNewNote('');
            setWithWho('');
            if (noteTextareaRef.current) {
                noteTextareaRef.current.style.height = '';
            }
        } catch {
            // useApplicationHistory mutation already surfaces an error toast
        }
    };

    const handleNoteComposerKeyDown = (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
            handleAddNote(e);
        }
    };

    const isMacPlatform = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || '');

    const effectiveStatus = isEditing ? (tempStatus || app.STATUS || 'Applied') : (app.STATUS || 'Applied');
    const effectiveStage = isEditing ? (tempStage || '') : (app.STAGE || '');
    const applicationProgress = useMemo(
        () => buildApplicationProgress({
            currentStatus: effectiveStatus,
            currentStage: effectiveStage,
            history,
            events,
            interviews,
            appId: app.id,
            appliedDate: app.APPLIED_DATE || app.DATE,
        }),
        [effectiveStatus, effectiveStage, history, events, interviews, app.id, app.APPLIED_DATE, app.DATE]
    );

    const jobLink = app.LINK
        ? (app.LINK.startsWith('http') ? app.LINK : `https://${app.LINK}`)
        : null;

    const isAppActive = isActiveStatus(app.STATUS);
    const daysSinceActivity = app.LAST_ACTIVITY_DATE
        ? Math.max(0, calculateCalendarDaysDiff(new Date(), app.LAST_ACTIVITY_DATE, settings?.timezone))
        : 0;
    const isGhosting = isAppActive && daysSinceActivity >= GHOSTING_THRESHOLD_DAYS && !dismissedGhostings[app.id];
    const isNonAutoRejected = app.STATUS?.toLowerCase() === 'rejected' && !app.AUTOMATIC_REJECTION;
    const openEditDetailsModal = ({ focusDescription = false } = {}) => {
        const snapshot = {
            company: app.COMPANY || '',
            role_id: app.ROLE_ID || '',
            location: app.LOCATION || '',
            link: app.LINK || '',
            referal: app.REFERAL || '',
            cv_file: app.CV_FILE || '',
            info: resolvedInfo || '',
        };
        initialEditDetailsRef.current = snapshot;
        editDetailsFormRef.current = snapshot;
        setEditDetailsForm(snapshot);
        setEditDetailsErrors({});
        focusInfoOnOpenRef.current = focusDescription;
        setIsEditDetailsModalOpen(true);
    };

    const handleFetchEditJobLink = useCallback(async (overrideUrl = null, { isAuto = false } = {}) => {
        const rawUrl = (overrideUrl ?? editDetailsFormRef.current.link ?? '').trim();
        if (!rawUrl) {
            if (!isAuto) addToast?.('Paste a job URL first.', 'warn');
            return;
        }
        const normalizedUrl = normalizeFetchUrl(rawUrl);
        if (!normalizedUrl) {
            if (!isAuto) addToast?.('Please enter a valid http(s) job link.', 'warn');
            return;
        }
        const knownFailure = getFailedUrlReason(normalizedUrl);
        if (knownFailure) {
            if (!isAuto) addToast?.(knownFailure, 'error');
            return;
        }
        if (isFetchingEditLinkRef.current) return;

        const currentForm = editDetailsFormRef.current;
        if (isAuto) {
            const allFilled =
                currentForm.company.trim() &&
                currentForm.role_id.trim() &&
                currentForm.location.trim() &&
                currentForm.info.trim();
            if (allFilled) return;
        }

        const fetchId = ++editActiveFetchIdRef.current;
        isFetchingEditLinkRef.current = true;
        setIsFetchingEditLink(true);
        try {
            const res = await fetchJobFromUrl(normalizedUrl);
            if (editActiveFetchIdRef.current !== fetchId) return;
            const job = res?.job || {};
            const latest = editDetailsFormRef.current;
            const filledLabels = [];
            const nextPatch = { link: job.jobLink || normalizedUrl };

            if (!latest.company.trim() && job.company) {
                nextPatch.company = job.company;
                filledLabels.push('Company');
            }
            if (!latest.role_id.trim() && job.roleTitle) {
                nextPatch.role_id = job.roleTitle;
                filledLabels.push('Role');
            }
            if (!latest.location.trim() && job.location) {
                nextPatch.location = job.location;
                filledLabels.push('Location');
            }
            if (!latest.info.trim() && job.description) {
                nextPatch.info = normalizeMultilineText(job.description);
                filledLabels.push('Description');
            }

            setEditDetailsForm((prev) => ({ ...prev, ...nextPatch }));
            setEditDetailsErrors((prev) => {
                const copy = { ...prev };
                Object.keys(nextPatch).forEach((k) => { delete copy[k]; });
                return copy;
            });

            if (filledLabels.length > 0) {
                addToast?.(`Auto-filled ${filledLabels.join(', ')} from job link`, 'success');
            } else if (!isAuto) {
                addToast?.('All extractable fields are already filled.', 'info');
            }
        } catch (err) {
            if (editActiveFetchIdRef.current !== fetchId) return;
            const statusCode = err.response?.status;
            const errCode = err.response?.data?.code;
            const msg = extractApiValidationError(err, 'This site could not be fetched automatically.');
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
            setEditFailedFetchVersion((v) => v + 1);
            addToast?.(msg, 'error');
        } finally {
            if (editActiveFetchIdRef.current === fetchId) {
                isFetchingEditLinkRef.current = false;
                setIsFetchingEditLink(false);
            }
        }
    }, [addToast]);

    useEffect(() => {
        if (isEditDetailsModalOpen && focusInfoOnOpenRef.current) {
            focusInfoOnOpenRef.current = false;
            editInfoTextareaRef.current?.focus();
        }
    }, [isEditDetailsModalOpen]);

    const handleSaveDetails = async (e) => {
        e.preventDefault();
        if (!onUpdateDetails || isSavingDetails) return;

        const initial = initialEditDetailsRef.current || {};
        const changed = (field) => editDetailsForm[field] !== (initial[field] ?? '');

        const errors = {};
        const payload = {};

        if (changed('company') || !editDetailsForm.company.trim()) {
            const companyCheck = validateEntityName(editDetailsForm.company, {
                label: 'Company',
                required: true,
                minLen: 2,
                maxLen: 120,
            });
            if (!companyCheck.valid) errors.company = companyCheck.error;
            else if (changed('company')) payload.company = companyCheck.value;
        }

        if (changed('role_id') || !editDetailsForm.role_id.trim()) {
            const roleCheck = validateEntityName(editDetailsForm.role_id, {
                label: 'Role ID / Title',
                required: true,
                minLen: 2,
                maxLen: 200,
            });
            if (!roleCheck.valid) errors.role_id = roleCheck.error;
            else if (changed('role_id')) payload.role_id = roleCheck.value;
        }

        if (changed('location')) {
            const locationCheck = validateEntityName(editDetailsForm.location, {
                label: 'Location',
                required: false,
                minLen: 2,
                maxLen: 120,
                requireLetter: true,
            });
            if (!locationCheck.valid) errors.location = locationCheck.error;
            else payload.location = locationCheck.value;
        }

        if (changed('link')) {
            const linkCheck = validateOptionalUrl(editDetailsForm.link, { label: 'Job Link' });
            if (!linkCheck.valid) errors.link = linkCheck.error;
            else payload.link = linkCheck.value;
        }

        if (changed('referal')) {
            const referralCheck = validateEntityName(editDetailsForm.referal, {
                label: 'Referral Name',
                required: false,
                minLen: 2,
                maxLen: 120,
                requireLetter: true,
            });
            if (!referralCheck.valid) errors.referal = referralCheck.error;
            else payload.referal = referralCheck.value;
        }

        if (changed('cv_file')) {
            const cvCheck = validateCvFileName(editDetailsForm.cv_file, {
                label: 'CV File Applied',
                required: false,
            });
            if (!cvCheck.valid) errors.cv_file = cvCheck.error;
            else payload.cv_file = cvCheck.value;
        }

        if (changed('info')) {
            const infoCheck = validateProseText(editDetailsForm.info, {
                label: 'Description',
                required: false,
                minLen: 10,
                maxLen: 20000,
            });
            if (!infoCheck.valid) errors.info = infoCheck.error;
            else payload.info = infoCheck.value;
        }

        if (Object.keys(errors).length > 0) {
            setEditDetailsErrors(errors);
            addToast?.(Object.values(errors)[0], 'warn');
            return;
        }

        if (Object.keys(payload).length === 0) {
            setIsEditDetailsModalOpen(false);
            return;
        }

        setIsSavingDetails(true);
        try {
            await onUpdateDetails(app.id, payload);
            if ('info' in payload) {
                setHydratedState({ appId: app.id, info: payload.info, failed: false });
                onHydrateInfo?.(app.id, payload.info);
            }
            setIsEditDetailsModalOpen(false);
        } catch {
            // Error toast is already surfaced by useApplications.updateApplicationDetails
        } finally {
            setIsSavingDetails(false);
        }
    };

    const handleDeleteApplication = async () => {
        if (!onDelete || isDeletingApp) return;
        const confirmed = confirm
            ? await confirm(
                `Permanently delete your application for ${app.COMPANY}${app.ROLE_ID ? ` (${app.ROLE_ID})` : ''}? This also removes its activity history and cannot be undone.`,
                {
                    title: 'Delete Application',
                    buttons: [
                        { text: 'Cancel', value: false, style: 'secondary' },
                        { text: 'Delete', value: true, style: 'danger' },
                    ],
                }
            )
            : true;
        if (!confirmed) return;

        setIsDeletingApp(true);
        try {
            await onDelete(app.id);
            onBack?.();
        } catch {
            // Error toast is already surfaced by useApplications.deleteApplication
        } finally {
            setIsDeletingApp(false);
        }
    };

    const needsRejectionReason = isNonAutoRejected && !(app.REJECTION_REASON || '').trim() && !dismissedRejectionPrompts[app.id];

    return (
        <div className="adp-root section">
            <div className="adp-sticky-header">
            {/* ── Top navigation ── */}
            <div className="adp-nav">
                <button
                    type="button"
                    className="adp-btn-back"
                    onClick={onBack}
                    aria-label={backLabel}
                    title={backLabel}
                >
                    <ArrowLeftIcon size={15} className="adp-btn-back-icon" />
                    <span className="adp-btn-back-label">{backLabel}</span>
                </button>
                <div className="adp-nav__actions">
                    {onDelete && (
                        <button
                            type="button"
                            className="adp-btn-delete"
                            onClick={handleDeleteApplication}
                            disabled={isDeletingApp}
                            title="Delete application"
                            aria-label={isDeletingApp ? 'Deleting' : 'Delete'}
                        >
                            <TrashIcon size={14} /> <span className="adp-btn-text">{isDeletingApp ? 'Deleting…' : 'Delete'}</span>
                        </button>
                    )}
                    {onUpdateDetails && (
                        <button
                            type="button"
                            className="adp-btn-edit-details"
                            onClick={() => openEditDetailsModal()}
                            title="Edit application details"
                            aria-label="Edit Details"
                        >
                            <EditIcon size={14} /> <span className="adp-btn-text">Edit Details</span>
                        </button>
                    )}
                    {app.COMPANY && isIsraelTimezone(settings?.timezone) && (
                        <button
                            type="button"
                            className="adp-btn-insight-link"
                            onClick={() => window.dispatchEvent(new CustomEvent('jobpilot:navigate', {
                                detail: {
                                    tab: 'recon',
                                    reconDraft: {
                                        appId: app.id,
                                        company: app.COMPANY,
                                        role: app.ROLE_ID || '',
                                    },
                                }
                            }))}
                            title={`Open Company Intel for ${app.COMPANY}`}
                            aria-label="Company Intel"
                            data-short-label="Intel"
                        >
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="14" height="14" aria-hidden="true">
                                <circle cx="11" cy="11" r="8" />
                                <line x1="21" y1="21" x2="16.65" y2="16.65" />
                            </svg>
                            <span className="adp-btn-text">Company Intel</span>
                        </button>
                    )}
                    {linkedInsights.length > 0 && (
                        <button
                            type="button"
                            className="adp-btn-insight-link"
                            onClick={() => window.dispatchEvent(new CustomEvent('jobpilot:navigate', {
                                detail: { tab: 'interview', insightId: linkedInsights[0].id }
                            }))}
                            title={linkedInsights.length === 1
                                ? 'Open linked interview insight'
                                : `Open ${linkedInsights.length} linked interview insights`}
                            aria-label={linkedInsights.length === 1 ? 'View Insight' : `View Insights (${linkedInsights.length})`}
                            data-short-label={linkedInsights.length === 1 ? 'Insight' : `Insights (${linkedInsights.length})`}
                        >
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="14" height="14" aria-hidden="true">
                                <path d="M9 18h6" />
                                <path d="M10 22h4" />
                                <path d="M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z" />
                            </svg>
                            <span className="adp-btn-text">{linkedInsights.length === 1 ? 'View Insight' : `View Insights (${linkedInsights.length})`}</span>
                        </button>
                    )}
                    {jobLink && (
                        <a
                            href={jobLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="adp-btn-job-link"
                            title="View Job Posting"
                            aria-label="View Job Posting"
                            data-short-label="Job"
                        >
                            <IconLink /> <span className="adp-btn-text">View Job Posting</span>
                        </a>
                    )}
                </div>
            </div>

            {/* ── Hero header ── */}
            <div className="adp-hero">
                <div className="adp-hero-identity">
                    <CompanyAvatar name={app.COMPANY} />
                    <div className="adp-hero-text">
                        <h1 className="adp-company">{app.COMPANY}</h1>
                        {app.ROLE_ID && (
                            <p className="adp-role">{app.ROLE_ID}</p>
                        )}
                    </div>
                </div>
                <div className="adp-hero-status">
                    {!isEditing ? (
                        <div className="adp-status-display">
                            <div className="adp-status-badges">
                                <span className={`badge ${statusBadgeClass(app.STATUS)} adp-badge-lg`}>
                                    {app.STATUS || 'Applied'}
                                </span>
                                {app.STAGE && (
                                    <span className="badge adp-badge-lg adp-stage-badge">
                                        {app.STAGE}
                                    </span>
                                )}
                            </div>
                            <div className="adp-status-actions">
                                {!isArchivedStatus(app.STATUS) && (
                                    <button
                                        type="button"
                                        title="Quick Reject"
                                        className="adp-btn-quick-reject"
                                        onClick={() => setIsRejectModalOpen(true)}
                                    >
                                        ✕
                                    </button>
                                )}
                                <button
                                    type="button"
                                    className="adp-btn-edit"
                                    onClick={() => {
                                        setTempStatus(app.STATUS);
                                        setTempStage(app.STAGE);
                                        setTempDate(getTodayInTimezone(settings?.timezone));
                                        setIsEditing(true);
                                    }}
                                >
                                    <ArrowLeftRightIcon size={13} /> Update
                                </button>
                            </div>
                        </div>
                    ) : (
                        <div className="adp-status-edit">
                            <div className="adp-status-edit-fields">
                                <select
                                    className="adp-select"
                                    value={ALL_STATUSES.find(opt => opt.label.toLowerCase() === tempStatus?.toLowerCase())?.label || tempStatus || 'Applied'}
                                    onChange={e => {
                                        if (e.target.value === 'Rejected') {
                                            setIsEditing(false);
                                            setIsRejectModalOpen(true);
                                        } else {
                                            setTempStatus(e.target.value);
                                        }
                                    }}
                                >
                                    {ALL_STATUSES.map(s => (
                                        <option key={s.label} value={s.label}>{s.label}</option>
                                    ))}
                                </select>
                                {tempStatus?.toLowerCase() === 'interviewing' && (
                                    <select
                                        className="adp-select"
                                        value={tempStage || ''}
                                        onChange={e => setTempStage(e.target.value)}
                                    >
                                        <option value="">- No Stage -</option>
                                        {tempStage && !STAGES.includes(tempStage) && (
                                            <option value={tempStage}>{tempStage}</option>
                                        )}
                                        {STAGES.map(s => (
                                            <option key={s} value={s}>{s}</option>
                                        ))}
                                    </select>
                                )}
                                <LocalizedDateInput
                                    value={tempDate}
                                    onChange={setTempDate}
                                    timezone={settings?.timezone}
                                    ariaLabel="Status Update Date"
                                    style={{ width: '150px', margin: 0 }}
                                />
                            </div>
                            <div className="adp-status-edit-actions">
                                <button className="btn btn-primary btn-sm" onClick={handleConfirm}>Confirm</button>
                                <button className="btn btn-sm" onClick={handleCancel}>Cancel</button>
                            </div>
                        </div>
                    )}
                </div>
            </div>
            </div>

            <div className="adp-scroll-body" ref={scrollBodyRef}>
            {/* ── Screening / HR Notes (outside hero for stable layout) ── */}
            {isEditing && (
                tempStatus?.toLowerCase() === 'screening' ||
                tempStage === 'HR Interview' ||
                tempStage === 'Recruiter / HR Screen'
            ) && (
                    <div style={{ padding: '16px', background: 'var(--bg)', borderRadius: 'var(--r-lg)', border: '1px solid var(--border)', marginBottom: '14px', boxShadow: '0 1px 6px rgba(0,0,0,.05)' }}>
                        <h4 style={{ margin: '0 0 10px 0', fontSize: '13px', color: 'var(--t1)' }}>Screening / HR Notes (Optional)</h4>
                        <div style={{ display: 'flex', gap: '10px' }}>
                            <input
                                type="text"
                                className="field-input"
                                placeholder="Recruiter Name"
                                value={tempWithWho}
                                onChange={e => setTempWithWho(e.target.value)}
                                style={{ margin: 0, fontSize: '12px', padding: '8px', flex: '0 0 200px' }}
                            />
                            <textarea
                                className="textarea"
                                placeholder="Topics discussed, salary expectations, next steps..."
                                value={tempNotes}
                                onChange={e => setTempNotes(e.target.value)}
                                dir={getTextDirection(tempNotes)}
                                style={{ minHeight: '44px', margin: 0, fontSize: '12px', padding: '8px', flex: 1, textAlign: getTextDirection(tempNotes) === 'rtl' ? 'right' : 'left' }}
                            />
                        </div>
                    </div>
                )}

            {/* ── Progress stepper ── */}
            <div className="adp-stepper-card">
                <p className="adp-stepper-label">Application Progress</p>
                <StatusStepper steps={applicationProgress.steps} timezone={settings?.timezone} />
            </div>

            {/* ── Stat chips row ── */}
            <div className="adp-stats-row">
                <div className="adp-stat-chip">
                    <span className="adp-stat-icon"><IconCal /></span>
                    <div>
                        <div className="adp-stat-lbl">Last Updated</div>
                        <div className="adp-stat-val">
                            {formatDate(app.LAST_STATUS_DATE || app.DATE, settings?.timezone) || 'N/A'}
                        </div>
                        {(() => {
                            const lastUpdatedFmt = formatDate(app.LAST_STATUS_DATE || app.DATE, settings?.timezone);
                            const appliedFmt = formatDate(app.APPLIED_DATE || app.DATE, settings?.timezone);
                            return appliedFmt && lastUpdatedFmt && appliedFmt !== lastUpdatedFmt ? (
                                <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '2px' }}>
                                    Applied {appliedFmt}
                                </div>
                            ) : null;
                        })()}
                    </div>
                </div>
                <div className="adp-stat-chip">
                    <span className="adp-stat-icon"><IconPin /></span>
                    <div>
                        <div className="adp-stat-lbl">Location</div>
                        <div className="adp-stat-val">{app.LOCATION || 'Remote / N/A'}</div>
                    </div>
                </div>
                <div className="adp-stat-chip">
                    <span className="adp-stat-icon"><IconUser /></span>
                    <div>
                        <div className="adp-stat-lbl">Referral</div>
                        <div className="adp-stat-val">{app.REFERAL || 'None'}</div>
                    </div>
                </div>
                <div className="adp-stat-chip">
                    <span className="adp-stat-icon"><IconFile /></span>
                    <div>
                        <div className="adp-stat-lbl">CV Used</div>
                        <div className="adp-stat-val">{app.CV_FILE || 'None'}</div>
                    </div>
                </div>
            </div>

            {/* ── Rejection Details ── */}
            {app.STATUS?.toLowerCase() === 'rejected' && (app.REJECTION_REASON || app.AUTOMATIC_REJECTION) && (
                <div style={{ marginTop: '20px', padding: '15px', background: 'rgba(239, 68, 68, 0.05)', border: '1px solid rgba(239, 68, 68, 0.2)', borderRadius: '8px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                        <h3 style={{ margin: 0, fontSize: '14px', color: 'var(--danger-c)' }}>Rejection Details</h3>
                        {!app.AUTOMATIC_REJECTION && (
                            <button
                                type="button"
                                className="btn btn-sm"
                                onClick={openRejectionReasonModal}
                                style={{ padding: '2px 8px', fontSize: '11px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                            >
                                <EditIcon size={11} /> Edit
                            </button>
                        )}
                    </div>
                    {app.REJECTION_REASON && <p style={{ margin: '0 0 4px 0', fontSize: '13px', color: 'var(--text-main)', whiteSpace: 'pre-wrap' }}><strong>Reason:</strong> {normalizeMultilineText(app.REJECTION_REASON)}</p>}
                    {app.AUTOMATIC_REJECTION && <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-muted)' }}><em>Automatically Rejected</em></p>}
                </div>
            )}

            <div className="adp-activity-wrap">
                {/* ── Activity Log ── */}
                <div className="card adp-activity-card">
                    <button
                        type="button"
                        className="adp-activity-header"
                        aria-expanded={isActivityLogOpen}
                        onClick={() => setIsActivityLogOpen(prev => !prev)}
                    >
                        <div className="adp-activity-header__left">
                            <h2 className="section-title adp-activity-header__title">Activity Log</h2>
                            {!historyLoading && combinedHistory.length > 0 && (
                                <span className="adp-activity-header__count" aria-label={`${combinedHistory.length} activity entries`}>
                                    {combinedHistory.length}
                                </span>
                            )}
                        </div>
                        <span className={`adp-activity-chevron${isActivityLogOpen ? ' is-open' : ''}`}>
                            <IconChevronDown size={16} />
                        </span>
                    </button>

                    <div
                        className={`adp-activity-collapse${isActivityLogOpen ? ' is-open' : ''}`}
                        aria-hidden={!isActivityLogOpen}
                    >
                        <div className="adp-activity-collapse__inner">
                            <div className="adp-activity-body">
                                <div className="activity-timeline adp-activity-timeline">
                                    {historyLoading ? (
                                        <div className="section-inline-loader section-inline-loader--compact">
                                            <InlineSpinner size="xs" label="Loading history" />
                                            <span>Loading history…</span>
                                        </div>
                                    ) : combinedHistory.length === 0 ? (
                                        <p className="adp-activity-empty">No activity logged yet.</p>
                                    ) : (
                                        <div className="adp-timeline-list">
                                            {combinedHistory.map((evt, idx) => {
                                                const prevEvt = combinedHistory[idx + 1];
                                                const diffDays = prevEvt
                                                    ? Math.abs(calculateCalendarDaysDiff(evt.event_date, prevEvt.event_date, settings?.timezone))
                                                    : 0;

                                                const isNoteEvt = evt.event_type === 'Note';
                                                const isCanceledEvt = evt.isEvent && evt.eventStatus === 'canceled';
                                                const isLinkedInsightEvt = evt.interview_id != null;
                                                const isMostRecentInterview = evt.event_type === 'Interview Scheduled' && idx === combinedHistory.findIndex(e => e.event_type === 'Interview Scheduled');
                                                const displayTitle = evt.event_type === 'Application Added' || evt.event_type === 'Initial Import'
                                                    ? 'Application Submitted'
                                                    : (isLinkedInsightEvt && evt.event_type === 'Interview'
                                                        ? 'Interview Insight Added'
                                                        : evt.event_type);
                                                const displayNotes = (evt.notes && !evt.notes.includes('Migrated to new status') && !evt.notes.includes('Application created') && !(isLinkedInsightEvt && evt.notes === 'Interview insight added'))
                                                    ? normalizeMultilineText(evt.notes)
                                                    : null;
                                                const displayWithWho = (evt.with_who && !(isLinkedInsightEvt && (evt.with_who === evt.interviews?.company || evt.with_who === app.COMPANY)))
                                                    ? evt.with_who
                                                    : null;
                                                const noteSubject = isNoteEvt && displayWithWho ? displayWithWho : null;
                                                const showInterviewer = !isNoteEvt && Boolean(displayWithWho);
                                                const hasDetails = Boolean(displayNotes || showInterviewer || (isCanceledEvt && evt.cancelReason));
                                                const isExpanded = expandedEvents[evt.id] !== undefined ? expandedEvents[evt.id] : (isMostRecentInterview || isNoteEvt || (isCanceledEvt && Boolean(evt.cancelReason)));

                                                const diffDaysFromToday = calculateCalendarDaysDiff(evt.event_date, new Date(), settings?.timezone);
                                                const isFuture = !isCanceledEvt && diffDaysFromToday > 0;

                                                return (
                                                    <div key={evt.id} className={`adp-timeline-item${isCanceledEvt ? ' adp-timeline-item--canceled' : ''}`}>
                                                        <div className="adp-timeline-rail">
                                                            <div className={`adp-timeline-dot${isFuture ? ' adp-timeline-dot--future' : ''}${isCanceledEvt ? ' adp-timeline-dot--canceled' : ''}`} />
                                                            {idx < combinedHistory.length - 1 && (
                                                                <div className={`adp-timeline-line${isFuture ? ' adp-timeline-line--future' : ''}`} />
                                                            )}
                                                        </div>
                                                        <div className="adp-timeline-content">
                                                            <div className="adp-timeline-row">
                                                                <div className="adp-timeline-main">
                                                                    <div
                                                                        className={`adp-timeline-title${hasDetails ? ' adp-timeline-title--clickable' : ''}`}
                                                                        onClick={() => hasDetails && toggleEvent(evt.id)}
                                                                    >
                                                                        {noteSubject ? (
                                                                            <>
                                                                                <span className="adp-note-pill">Note</span>
                                                                                <span dir={getTextDirection(noteSubject)}>{noteSubject}</span>
                                                                            </>
                                                                        ) : (
                                                                            <span className={isCanceledEvt ? 'adp-timeline-title-struck' : undefined}>
                                                                                {displayTitle}
                                                                                {evt.title ? ` - ${evt.title}` : ''}
                                                                                {evt.interviews?.stage ? ` - ${evt.interviews.stage}` : ''}
                                                                            </span>
                                                                        )}
                                                                        {isCanceledEvt && <span className="adp-canceled-pill">Canceled</span>}
                                                                        {isFuture && <span className="adp-upcoming-pill">Upcoming</span>}
                                                                        {hasDetails && (
                                                                            <span className={`adp-timeline-chevron${isExpanded ? ' is-open' : ''}`}>
                                                                                <IconChevronDown size={13} />
                                                                            </span>
                                                                        )}
                                                                        {evt.isEvent && evt.rawEvent && updateEvent && (
                                                                            <span
                                                                                className="adp-timeline-evt-actions"
                                                                                onClick={(e) => e.stopPropagation()}
                                                                            >
                                                                                <button
                                                                                    type="button"
                                                                                    className="adp-timeline-evt-btn"
                                                                                    onClick={() => setReschedulingEvent(evt.rawEvent)}
                                                                                >
                                                                                    Reschedule
                                                                                </button>
                                                                                {!isCanceledEvt && (
                                                                                    <button
                                                                                        type="button"
                                                                                        className="adp-timeline-evt-btn adp-timeline-evt-btn--danger"
                                                                                        onClick={() => setCancelingEvent(evt.rawEvent)}
                                                                                    >
                                                                                        Cancel
                                                                                    </button>
                                                                                )}
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                    {(evt.new_status || evt.new_stage) && (
                                                                        <div className="adp-timeline-sub">
                                                                            {evt.new_status && <span>Status: {evt.new_status} </span>}
                                                                            {evt.new_stage && <span>• Stage: {evt.new_stage}</span>}
                                                                        </div>
                                                                    )}
                                                                    {hasDetails && (
                                                                        <div className={`adp-timeline-details-collapse${isExpanded ? ' is-open' : ''}`}>
                                                                            <div className="adp-timeline-details-collapse__inner">
                                                                                <div className="adp-timeline-details">
                                                                                    {isCanceledEvt && evt.cancelReason && (
                                                                                        <div className="adp-timeline-cancel-reason" dir={getTextDirection(evt.cancelReason)}>
                                                                                            <strong>Canceled:</strong> {evt.cancelReason}
                                                                                        </div>
                                                                                    )}
                                                                                    {displayNotes && (() => {
                                                                                        const noteDir = getTextDirection(displayNotes);
                                                                                        return (
                                                                                            <div
                                                                                                dir={noteDir}
                                                                                                className="adp-timeline-note-box"
                                                                                                style={{
                                                                                                    whiteSpace: 'pre-wrap',
                                                                                                    textAlign: noteDir === 'rtl' ? 'right' : 'left',
                                                                                                }}
                                                                                            >
                                                                                                {displayNotes}
                                                                                            </div>
                                                                                        );
                                                                                    })()}
                                                                                    {showInterviewer && (
                                                                                        <div className="adp-timeline-who">
                                                                                            <UserIcon size={11} /> Interviewer(s): {displayWithWho}
                                                                                        </div>
                                                                                    )}
                                                                                </div>
                                                                            </div>
                                                                        </div>
                                                                    )}
                                                                </div>
                                                                <div className="adp-timeline-date-col">
                                                                    <div className="adp-timeline-date">
                                                                        {formatDate(evt.event_date, settings?.timezone)}
                                                                    </div>
                                                                    {isFuture ? (
                                                                        <div className="adp-timeline-delta adp-timeline-delta--future">
                                                                            {diffDaysFromToday === 1 ? 'Tomorrow' : `In ${diffDaysFromToday} days`}
                                                                        </div>
                                                                    ) : (diffDays > 0 && (
                                                                        <div className="adp-timeline-delta">
                                                                            {diffDays} {diffDays === 1 ? 'day' : 'days'} later
                                                                        </div>
                                                                    ))}
                                                                </div>
                                                            </div>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>

                                <form onSubmit={handleAddNote} noValidate className="adp-note-form">
                                    <div className={`adp-note-composer${noteError ? ' adp-note-composer--error' : ''}`}>
                                        <input
                                            type="text"
                                            className="adp-note-composer__subject"
                                            placeholder="Subject or title (optional)"
                                            aria-label="Note subject or title"
                                            value={withWho}
                                            onChange={e => setWithWho(e.target.value)}
                                            onKeyDown={handleNoteComposerKeyDown}
                                            dir={getTextDirection(withWho)}
                                            style={{ textAlign: getTextDirection(withWho) === 'rtl' ? 'right' : 'left' }}
                                        />
                                        <textarea
                                            ref={noteTextareaRef}
                                            className="adp-note-composer__textarea"
                                            aria-invalid={Boolean(noteError)}
                                            placeholder="Add a note..."
                                            value={newNote}
                                            onChange={e => {
                                                setNewNote(e.target.value);
                                                syncNoteTextareaHeight(e.target);
                                                if (noteError) setNoteError('');
                                            }}
                                            onKeyDown={handleNoteComposerKeyDown}
                                            rows={2}
                                            dir={getTextDirection(newNote)}
                                            style={{ textAlign: getTextDirection(newNote) === 'rtl' ? 'right' : 'left' }}
                                            required
                                        />
                                        <div className="adp-note-composer__footer">
                                            <span className="adp-note-composer__hint">
                                                <kbd>{isMacPlatform ? '⌘' : 'Ctrl'}</kbd>
                                                <span>+</span>
                                                <kbd>Enter</kbd>
                                                <span>to save</span>
                                            </span>
                                            <button
                                                type="submit"
                                                className={`btn btn-primary btn-sm adp-note-composer__submit${!newNote.trim() ? ' is-idle' : ''}`}
                                            >
                                                Add Note
                                            </button>
                                        </div>
                                    </div>
                                    {noteError && <div role="alert" className="field-error-msg">{noteError}</div>}
                                </form>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '20px', marginTop: '20px' }}>
                {/* ── Role Fit Analysis ── */}
                <RoleFitAnalysis
                    app={app}
                    onReanalyze={onReanalyzeFit}
                    isReanalyzing={isReanalyzingFit}
                    hasJobDescription={Boolean(resolvedInfo && resolvedInfo.trim())}
                />
                {/* ── Notes card ── */}
                <div className="adp-notes-card" style={{ margin: 0 }}>
                    <div className="adp-notes-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <span className="adp-notes-icon"><FileTextIcon size={16} /></span>
                            <h2 className="adp-notes-title">Description</h2>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            {onUpdateDetails && (
                                <button
                                    type="button"
                                    className="btn btn-sm"
                                    style={{ padding: '4px 8px', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '4px' }}
                                    onClick={() => openEditDetailsModal({ focusDescription: true })}
                                >
                                    <EditIcon size={12} /> {resolvedInfo ? 'Edit Description' : 'Add Description'}
                                </button>
                            )}
                            {resolvedInfo && (
                                <button
                                    className="btn btn-sm"
                                    style={{ padding: '4px 8px', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '4px' }}
                                    onClick={async () => {
                                        try {
                                            if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
                                            await navigator.clipboard.writeText(resolvedInfo);
                                            addToast?.("Description copied to clipboard!", 'success');
                                        } catch {
                                            addToast?.('Could not copy description to clipboard.', 'error');
                                        }
                                    }}
                                >
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
                                    Copy
                                </button>
                            )}
                        </div>
                    </div>
                    <div className="adp-notes-body">
                        {isFetchingInfo ? (
                            <div className="section-inline-loader" style={{ padding: '12px 0' }}>
                                <InlineSpinner size="sm" label="Loading job description" />
                            </div>
                        ) : isHydrateFailed ? (
                            <div role="alert" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap', color: 'var(--danger-c)', fontSize: '13px' }}>
                                <span>Could not load job description.</span>
                                <button type="button" className="btn btn-sm" onClick={handleRetryHydrateInfo}>
                                    Retry
                                </button>
                            </div>
                        ) : resolvedInfo
                            ? (() => {
                                const cleanInfo = normalizeMultilineText(resolvedInfo);
                                return (
                                    <p
                                        className="adp-notes-text"
                                        dir={getTextDirection(cleanInfo)}
                                        style={{ textAlign: getTextDirection(cleanInfo) === 'rtl' ? 'right' : 'left' }}
                                    >
                                        {cleanInfo}
                                    </p>
                                );
                            })()
                            : <p className="adp-notes-empty">No description provided for this job.</p>
                        }
                    </div>
                </div>

            </div>

            {/* ── Sticky Bottom Ghosting Suggestion Bar ── */}
            {isGhosting && (
                <div className="adp-ghosting-bar" role="status" aria-live="polite">
                    <div className="adp-ghosting-bar__content">
                        <span className="adp-ghosting-bar__icon" aria-hidden="true">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="18" height="18">
                                <path d="M9 10h.01M15 10h.01M12 2a8 8 0 0 0-8 8v12l3-3 2.5 2.5L12 19l2.5 2.5L17 19l3 3V10a8 8 0 0 0-8-8z" />
                            </svg>
                        </span>
                        <div className="adp-ghosting-bar__text">
                            <h4 className="adp-ghosting-bar__title">No updates in a while</h4>
                            <p className="adp-ghosting-bar__desc">
                                It's been {daysSinceActivity} days since the last activity on this application. Would you like to mark it as Ignored/Ghosting to keep your active list clean?
                            </p>
                        </div>
                    </div>
                    <div className="adp-ghosting-bar__actions">
                        <button className="btn btn-sm" onClick={() => dismissGhosting(app.id)}>Dismiss</button>
                        <button className="btn btn-sm btn-primary" onClick={() => onUpdate(app.id, 'Ignored', app.STAGE)}>Mark as Ignored</button>
                    </div>
                </div>
            )}

            {/* ── Sticky Bottom Rejection Reason Suggestion Bar ── */}
            {needsRejectionReason && (
                <div className="adp-ghosting-bar adp-ghosting-bar--rejection" role="status" aria-live="polite">
                    <div className="adp-ghosting-bar__content">
                        <span className="adp-ghosting-bar__icon" aria-hidden="true">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="18" height="18">
                                <circle cx="12" cy="12" r="10" />
                                <line x1="12" y1="8" x2="12" y2="12" />
                                <line x1="12" y1="16" x2="12.01" y2="16" />
                            </svg>
                        </span>
                        <div className="adp-ghosting-bar__text">
                            <h4 className="adp-ghosting-bar__title">Missing rejection reason</h4>
                            <p className="adp-ghosting-bar__desc">
                                This application was rejected without a recorded reason. Add one to track feedback and patterns.
                            </p>
                        </div>
                    </div>
                    <div className="adp-ghosting-bar__actions">
                        <button type="button" className="btn btn-sm" onClick={() => dismissRejectionPrompt(app.id)}>Dismiss</button>
                        <button type="button" className="btn btn-sm btn-primary" onClick={openRejectionReasonModal}>Add Reason</button>
                    </div>
                </div>
            )}
            </div>

            {/* ── Edit Application Details Modal (matches New Application modal layout) ── */}
            {isEditDetailsModalOpen && (
                <ModalPortal>
                <div className="modal-overlay" onClick={() => !isSavingDetails && setIsEditDetailsModalOpen(false)}>
                    <div className="modal modal--wide" role="dialog" aria-modal="true" aria-label="Edit Application Details" onClick={(e) => e.stopPropagation()}>
                        <div className="modal-header">
                            <h2>Edit Application</h2>
                            <button
                                type="button"
                                className="modal-close"
                                onClick={() => setIsEditDetailsModalOpen(false)}
                                disabled={isSavingDetails}
                            >
                                ✕
                            </button>
                        </div>
                        <form onSubmit={handleSaveDetails} noValidate>
                            <div className="modal-body">
                                <div className="modal-section">
                                    <label htmlFor="edit-app-link">Job Link <span style={{ opacity: 0.55, fontWeight: 400 }}>(optional — paste URL to auto-fill)</span></label>
                                    <div className="app-link-fetch-row">
                                        <input
                                            id="edit-app-link"
                                            className={`field-input${editDetailsErrors.link ? ' field-input--error' : ''}`}
                                            aria-invalid={Boolean(editDetailsErrors.link)}
                                            value={editDetailsForm.link}
                                            onChange={(e) => {
                                                const nextVal = e.target.value;
                                                setEditDetailsForm((prev) => ({ ...prev, link: nextVal }));
                                                if (editDetailsErrors.link) setEditDetailsErrors((prev) => ({ ...prev, link: null }));
                                            }}
                                            onPaste={(e) => {
                                                const pastedText = e.clipboardData?.getData('text/plain') || '';
                                                const trimmedPaste = pastedText.trim();
                                                if (!trimmedPaste || trimmedPaste.startsWith('{') || trimmedPaste.startsWith('[') || parseApplicationJson(pastedText)) return;
                                                const pastedUrl = looksLikeJobUrl(pastedText);
                                                if (!pastedUrl) return;
                                                e.preventDefault();
                                                editDetailsFormRef.current = { ...editDetailsFormRef.current, link: pastedUrl };
                                                setEditDetailsForm((prev) => ({ ...prev, link: pastedUrl }));
                                                handleFetchEditJobLink(pastedUrl, { isAuto: true });
                                            }}
                                            placeholder="https://..."
                                            dir="auto"
                                            disabled={isFetchingEditLink}
                                        />
                                        <button
                                            type="button"
                                            className="btn app-link-fetch-btn"
                                            onClick={() => handleFetchEditJobLink()}
                                            disabled={isFetchingEditLink || isSavingDetails || isEditFetchBlocked}
                                            title={
                                                isEditFetchBlocked
                                                    ? 'This URL could not be fetched automatically. Enter a different link to retry.'
                                                    : 'Fetch empty company, role, location & description fields from this job link'
                                            }
                                        >
                                            {isFetchingEditLink ? (
                                                <>
                                                    <InlineSpinner size="xs" tone="inherit" label="Fetching job details" />
                                                    <span>Fetching…</span>
                                                </>
                                            ) : isEditFetchBlocked ? (
                                                'Unavailable'
                                            ) : (
                                                'Fetch'
                                            )}
                                        </button>
                                    </div>
                                    {editDetailsErrors.link && <div role="alert" className="field-error-msg">{editDetailsErrors.link}</div>}
                                    {editLinkFailure && (
                                        <>
                                            <div className="app-link-fetch-error" role="alert" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                                <AlertTriangleIcon size={13} />
                                                <span>{editLinkFailure}</span>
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
                                                jobUrl={editDetailsForm.link}
                                                pasteTarget="here to auto-fill empty fields"
                                            />
                                        </>
                                    )}
                                </div>

                                <div className="modal-grid-2">
                                    {/* Left column: Core Role & Location */}
                                    <div className="modal-col">
                                        <div className="modal-section">
                                            <label htmlFor="edit-app-company">Company *</label>
                                            <input
                                                id="edit-app-company"
                                                className={`field-input${editDetailsErrors.company ? ' field-input--error' : ''}`}
                                                aria-invalid={Boolean(editDetailsErrors.company)}
                                                list={networkCompanies.length > 0 ? 'edit-network-company-suggestions' : undefined}
                                                value={editDetailsForm.company}
                                                onChange={(e) => {
                                                    setEditDetailsForm((prev) => ({ ...prev, company: e.target.value }));
                                                    if (editDetailsErrors.company) setEditDetailsErrors((prev) => ({ ...prev, company: null }));
                                                }}
                                                placeholder="e.g. Google"
                                                dir="auto"
                                                required
                                            />
                                            {editDetailsErrors.company && <div role="alert" className="field-error-msg">{editDetailsErrors.company}</div>}
                                            {networkCompanies.length > 0 && (
                                                <datalist id="edit-network-company-suggestions">
                                                    {networkCompanies.map((company) => (
                                                        <option key={company} value={company} />
                                                    ))}
                                                </datalist>
                                            )}
                                        </div>
                                        <div className="modal-section">
                                            <label htmlFor="edit-app-role">Role ID / Title *</label>
                                            <input
                                                id="edit-app-role"
                                                className={`field-input${editDetailsErrors.role_id ? ' field-input--error' : ''}`}
                                                aria-invalid={Boolean(editDetailsErrors.role_id)}
                                                value={editDetailsForm.role_id}
                                                onChange={(e) => {
                                                    setEditDetailsForm((prev) => ({ ...prev, role_id: e.target.value }));
                                                    if (editDetailsErrors.role_id) setEditDetailsErrors((prev) => ({ ...prev, role_id: null }));
                                                }}
                                                placeholder="e.g. Frontend Engineer"
                                                dir="auto"
                                                required
                                            />
                                            {editDetailsErrors.role_id && <div role="alert" className="field-error-msg">{editDetailsErrors.role_id}</div>}
                                        </div>
                                        <div className="modal-section">
                                            <label htmlFor="edit-app-location">Location <span style={{ opacity: 0.55, fontWeight: 400 }}>(optional)</span></label>
                                            <input
                                                id="edit-app-location"
                                                className={`field-input${editDetailsErrors.location ? ' field-input--error' : ''}`}
                                                aria-invalid={Boolean(editDetailsErrors.location)}
                                                value={editDetailsForm.location}
                                                onChange={(e) => {
                                                    setEditDetailsForm((prev) => ({ ...prev, location: e.target.value }));
                                                    if (editDetailsErrors.location) setEditDetailsErrors((prev) => ({ ...prev, location: null }));
                                                }}
                                                placeholder="e.g. Tel Aviv / Remote"
                                                dir="auto"
                                            />
                                            {editDetailsErrors.location && <div role="alert" className="field-error-msg">{editDetailsErrors.location}</div>}
                                        </div>
                                    </div>

                                    {/* Right column: Referral, CV & Description */}
                                    <div className="modal-col">
                                        <div className="modal-section">
                                            <label htmlFor="edit-app-referral">Referral Name <span style={{ opacity: 0.55, fontWeight: 400 }}>(optional — type or pick from network)</span></label>
                                            <ContactAutocompleteInput
                                                id="edit-app-referral"
                                                contacts={effectiveContacts}
                                                value={editDetailsForm.referal}
                                                companyContext={editDetailsForm.company}
                                                onChange={(val) => {
                                                    setEditDetailsForm((prev) => ({ ...prev, referal: val }));
                                                    if (editDetailsErrors.referal) setEditDetailsErrors((prev) => ({ ...prev, referal: null }));
                                                }}
                                                onSelectContact={(contact) => {
                                                    setEditDetailsForm((prev) => ({
                                                        ...prev,
                                                        referal: contact.name || prev.referal,
                                                        company: prev.company.trim() ? prev.company : (contact.company || prev.company),
                                                    }));
                                                    if (editDetailsErrors.referal) setEditDetailsErrors((prev) => ({ ...prev, referal: null }));
                                                }}
                                                placeholder="e.g. Jane Smith"
                                                ariaLabel="Referral Name"
                                            />
                                            {editDetailsErrors.referal && <div role="alert" className="field-error-msg">{editDetailsErrors.referal}</div>}
                                        </div>
                                        <div className="modal-section">
                                            <label htmlFor="edit-app-cv">CV File Applied <span style={{ opacity: 0.55, fontWeight: 400 }}>(optional)</span></label>
                                            <input
                                                id="edit-app-cv"
                                                className={`field-input${editDetailsErrors.cv_file ? ' field-input--error' : ''}`}
                                                aria-invalid={Boolean(editDetailsErrors.cv_file)}
                                                list={effectiveCvVersions.length > 0 ? 'edit-cv-version-suggestions' : undefined}
                                                value={editDetailsForm.cv_file}
                                                onChange={(e) => {
                                                    setEditDetailsForm((prev) => ({ ...prev, cv_file: e.target.value }));
                                                    if (editDetailsErrors.cv_file) setEditDetailsErrors((prev) => ({ ...prev, cv_file: null }));
                                                }}
                                                placeholder="e.g. John_Doe_Resume_Backend.pdf"
                                                dir="auto"
                                            />
                                            {effectiveCvVersions.length > 0 && (
                                                <datalist id="edit-cv-version-suggestions">
                                                    {effectiveCvVersions.map((v) => (
                                                        <option key={v.id} value={v.name} />
                                                    ))}
                                                </datalist>
                                            )}
                                            {editDetailsErrors.cv_file && <div role="alert" className="field-error-msg">{editDetailsErrors.cv_file}</div>}
                                        </div>
                                        <div className="modal-section">
                                            <label htmlFor="edit-app-info">Description <span style={{ opacity: 0.55, fontWeight: 400 }}>(optional)</span></label>
                                            <textarea
                                                ref={editInfoTextareaRef}
                                                id="edit-app-info"
                                                className={`textarea${editDetailsErrors.info ? ' textarea--error' : ''}`}
                                                aria-invalid={Boolean(editDetailsErrors.info)}
                                                style={{ minHeight: '94px' }}
                                                value={editDetailsForm.info}
                                                onChange={(e) => {
                                                    setEditDetailsForm((prev) => ({ ...prev, info: e.target.value }));
                                                    if (editDetailsErrors.info) setEditDetailsErrors((prev) => ({ ...prev, info: null }));
                                                }}
                                                placeholder="Job description, notes, etc."
                                                dir={getTextDirection(editDetailsForm.info)}
                                            />
                                            {editDetailsErrors.info && <div role="alert" className="field-error-msg">{editDetailsErrors.info}</div>}
                                        </div>
                                    </div>
                                </div>
                            </div>
                            <div className="modal-footer">
                                <button
                                    type="button"
                                    className="btn"
                                    onClick={() => setIsEditDetailsModalOpen(false)}
                                    disabled={isSavingDetails}
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="btn btn-primary"
                                    disabled={isSavingDetails}
                                >
                                    {isSavingDetails ? 'Saving…' : 'Save Changes'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
                </ModalPortal>
            )}

            {/* ── Retro-Fill Rejection Reason Modal ── */}
            {isRejectionReasonModalOpen && (
                <div className="modal-overlay" onClick={() => setIsRejectionReasonModalOpen(false)}>
                    <div className="modal" onClick={(e) => e.stopPropagation()}>
                        <div className="modal-header">
                            <h2>Rejection Reason: {app.COMPANY}</h2>
                            <button type="button" className="modal-close" onClick={() => setIsRejectionReasonModalOpen(false)}>✕</button>
                        </div>
                        <form onSubmit={handleSaveRejectionReason} noValidate>
                            <div className="modal-body">
                                <div className="modal-section">
                                    <label htmlFor="retroRejectReason">Rejection Reason / Comments</label>
                                    <textarea
                                        id="retroRejectReason"
                                        className={`textarea${retroRejectError ? ' textarea--error' : ''}`}
                                        aria-invalid={Boolean(retroRejectError)}
                                        style={{ minHeight: '90px' }}
                                        value={retroRejectReason}
                                        onChange={e => {
                                            setRetroRejectReason(e.target.value);
                                            if (retroRejectError) setRetroRejectError('');
                                        }}
                                        placeholder="e.g. They went with an internal candidate"
                                        dir={getTextDirection(retroRejectReason)}
                                        autoFocus
                                    />
                                    {retroRejectError && <div role="alert" className="field-error-msg">{retroRejectError}</div>}
                                </div>
                                <div className="modal-section" style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                                    <input
                                        type="checkbox"
                                        id="retroAutoRejectCheck"
                                        checked={retroAutoReject}
                                        onChange={e => {
                                            setRetroAutoReject(e.target.checked);
                                            if (retroRejectError) setRetroRejectError('');
                                        }}
                                        style={{ width: '16px', height: '16px', cursor: 'pointer' }}
                                    />
                                    <label htmlFor="retroAutoRejectCheck" style={{ margin: 0, cursor: 'pointer' }}>
                                        Automatically rejected (e.g. CV screening failed without call)
                                    </label>
                                </div>
                            </div>
                            <div className="modal-footer">
                                <button type="button" className="btn" onClick={() => { setRetroRejectError(''); setIsRejectionReasonModalOpen(false); }}>Cancel</button>
                                <button
                                    type="submit"
                                    className="btn btn-primary"
                                >
                                    Save Reason
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {reschedulingEvent && (
                <RescheduleEventModal
                    event={reschedulingEvent}
                    timezone={settings?.timezone}
                    isSubmitting={isMutatingEvent}
                    onConfirm={handleConfirmRescheduleEvent}
                    onClose={() => setReschedulingEvent(null)}
                />
            )}

            {cancelingEvent && (
                <CancelEventModal
                    event={cancelingEvent}
                    timezone={settings?.timezone}
                    allowAppStatusUpdate
                    isSubmitting={isMutatingEvent}
                    onConfirm={handleConfirmCancelEvent}
                    onClose={() => setCancelingEvent(null)}
                />
            )}

            <RejectModal
                isOpen={isRejectModalOpen}
                companyName={app.COMPANY}
                timezone={settings?.timezone}
                onClose={() => setIsRejectModalOpen(false)}
                onConfirm={({ reason, autoReject, date }) => {
                    onUpdate(
                        app.id,
                        'Rejected',
                        app.STAGE,
                        date,
                        reason,
                        autoReject
                    );
                    setIsRejectModalOpen(false);
                }}
            />
        </div>
    );
};

export default ApplicationDetailPage;