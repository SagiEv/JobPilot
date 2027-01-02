import { useToast } from '../components/ToastProvider';
import { useConfirm } from '../components/ConfirmProvider';
import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { useApplications } from '../hooks/useApplications';
import { useDailyStats } from '../hooks/useDailyStats';
import { useEvents } from '../hooks/useEvents';
import { useNotifications } from '../hooks/useNotifications';
import { useRss } from '../hooks/useRss';
import { useScrapedJobs } from '../hooks/useScrapedJobs';
import { useSearch } from '../hooks/useSearch';
import apiClient from '../services/apiClient';
import SetupGateIndicator from '../components/SetupGateIndicator';
import { useAiHealth, navigateToSettings } from '../components/AiHealthProvider';
import InlineSpinner from '../components/InlineSpinner';
import ConflictModal from '../components/ConflictModal';
import ApplicationSearchPicker from '../components/ApplicationSearchPicker';
import DashboardCalendar from '../components/DashboardCalendar';
import { RescheduleEventModal, CancelEventModal, LinkEventToApplicationModal } from '../components/EventActionModals';
import GeneratedMessageModal from '../components/GeneratedMessageModal';
import QuickMessageSender from '../components/QuickMessageSender';
import ModalPortal from '../components/ModalPortal';
import LocalizedDateInput from '../components/LocalizedDateInput';
import ApplicationDetailPage from './ApplicationDetailPage';
import { useSettings } from '../hooks/useSettings';
import { useIntegrationStatus } from '../hooks/useIntegrationStatus';
import AiCandidateNudge from '../components/onboarding/AiCandidateNudge';
import { StarIcon, EyeIcon, BuildingIcon } from '../components/Icons';
import {
    readMessageHistory,
    writeMessageHistory,
    createCachedMessageEntry,
    prependCachedMessage,
    updateCachedMessageText,
} from '../utils/messageHistoryCache';
import {
    formatDate,
    formatTimeInTimezone,
    getTodayInTimezone,
    toDateStringInTimezone,
    zonedDateTimeToIso,
    isActiveStatus,
} from '../utils/helpers';
import { normalizeMultilineText } from '../utils/textNormalizer';
import { validateEntityName, extractApiValidationError } from '../utils/inputValidation';

const TIME_24H_RE = /^([01]?\d|2[0-3]):[0-5]\d$/;

const TIME_SLOTS_24H = Array.from({ length: 48 }, (_, idx) => {
    const hh = String(Math.floor(idx / 2)).padStart(2, '0');
    const mm = idx % 2 === 0 ? '00' : '30';
    return `${hh}:${mm}`;
});

const stripEmojis = (str) => {
    if (!str) return str;
    return str.replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}]/gu, '').trim();
};

const DashboardPage = () => {
    const { addToast, removeToast } = useToast();
    const confirm = useConfirm();
    const { settings, saveAiRouting } = useSettings();
    const {
        loading: settingsLoading,
        getFeatureAiState,
        isEmailConfigured,
        isEmailSyncActive,
    } = useIntegrationStatus();
    const { reportAiError, reportAiSuccessMeta, getProviderHealth } = useAiHealth();
    const {
        applications,
        loading: appsLoading,
        updateApplication,
        updateApplicationDetails,
        deleteApplication,
        reanalyzeFit,
        isReanalyzingFit,
        conflict,
        handleConflictResolution,
        dismissedGhostings,
        dismissGhosting
    } = useApplications();
    const { data: dailyStats, isLoading: dailyStatsLoading } = useDailyStats();
    const { events, loading: eventsLoading, addEvent, updateEvent, deleteEvent } = useEvents();
    const [reschedulingEvent, setReschedulingEvent] = useState(null);
    const [cancelingEvent, setCancelingEvent] = useState(null);
    const [linkingEvent, setLinkingEvent] = useState(null);
    const [isMutatingEvent, setIsMutatingEvent] = useState(false);
    const {
        feeds: rssFeeds,
        jobs: rssJobs,
        feedsLoading: rssFeedsLoading,
        jobsLoading: rssLoading,
        markRssJobSeen,
        dismissRssJob,
    } = useRss();
    const { scrapedJobs, loading: scrapedJobsLoading, toggleBookmark, markAsSeen, removeJob } = useScrapedJobs();
    const { searchSettings, loading: searchSettingsLoading } = useSearch();

    const isSearchConfigured = (rssFeeds?.length || 0) > 0 || (searchSettings?.targetSites?.length || 0) > 0;
    const searchConfigLoading = rssFeedsLoading || searchSettingsLoading;

    const handleNavigateToSearchConfig = useCallback(() => {
        window.dispatchEvent(new CustomEvent('jobpilot:navigate', {
            detail: { tab: 'search', subTab: 'config' },
        }));
    }, []);

    const mergedJobs = useMemo(() => {
        const normalizeSuggestionUrl = (raw = '') => {
            try {
                const parsed = new URL(raw);
                const pathname = parsed.pathname.length > 1 ? parsed.pathname.replace(/\/+$/, '') : parsed.pathname;
                return `${parsed.hostname.toLowerCase()}${pathname}`;
            } catch {
                return String(raw || '').trim().toLowerCase();
            }
        };

        const scraped = (scrapedJobs || [])
            .filter(job => !job.seen && !job.dismissed)
            .map(job => ({ ...job, source: 'scraper' }));
        const scrapedUrlSet = new Set(scraped.map(j => normalizeSuggestionUrl(j.url)).filter(Boolean));
        const rss = (rssJobs || [])
            .filter(job => !job.seen && !job.dismissed && !scrapedUrlSet.has(normalizeSuggestionUrl(job.url)))
            .map(job => ({ ...job, source: 'rss' }));

        return [...rss, ...scraped].sort((a, b) => {
            const dateA = new Date(a.published_at || a.created_at || a.scraped_at).getTime();
            const dateB = new Date(b.published_at || b.created_at || b.scraped_at).getTime();
            return dateB - dateA;
        });
    }, [rssJobs, scrapedJobs]);

    // Returns 'YYYY-MM-DD' in the user's configured timezone
    const localDateStr = useCallback(
        (date) => toDateStringInTimezone(date, settings?.timezone),
        [settings?.timezone]
    );

    const stats = useMemo(() => {
        const appliedToday = dailyStats?.appliedToday || 0;
        const rejectedToday = dailyStats?.rejectedToday || 0;
        if (appsLoading || !applications) return { active: 0, rejected: 0, appliedToday, rejectedToday };
        const apps = applications;
        return {
            active: apps.filter(a => isActiveStatus(a.STATUS)).length,
            rejected: apps.filter(a => a.STATUS === 'Rejected').length,
            appliedToday,
            rejectedToday
        };
    }, [applications, appsLoading, dailyStats]);

    // Quick Application View state
    const [viewingAppId, setViewingAppId] = useState(null);
    const { notifications, isLoading: notifLoading, markAllRead, markRead, revertNotification, unrevertNotification, dismissSuggestion, acceptSuggestion, ensureApplicationCached } = useNotifications();
    const [selectedInterviewAppByNotif, setSelectedInterviewAppByNotif] = useState({});
    const [acceptingInterviewNotifId, setAcceptingInterviewNotifId] = useState(null);
    const [revertedEphemeral, setRevertedEphemeral] = useState({});
    const revertTimersRef = useRef({});
    const [now, setNow] = useState(() => new Date());

    const clearRevertTimersFor = useCallback((notifId) => {
        const entry = revertTimersRef.current[notifId];
        if (entry) {
            if (entry.fadeTimer) clearTimeout(entry.fadeTimer);
            if (entry.removeTimer) clearTimeout(entry.removeTimer);
            delete revertTimersRef.current[notifId];
        }
    }, []);

    useEffect(() => {
        const timersMap = revertTimersRef.current;
        return () => {
            Object.keys(timersMap).forEach((id) => {
                if (timersMap[id]?.fadeTimer) clearTimeout(timersMap[id].fadeTimer);
                if (timersMap[id]?.removeTimer) clearTimeout(timersMap[id].removeTimer);
            });
        };
    }, []);

    const visibleNotifications = useMemo(() => {
        const isRevertedFlag = (n) => Boolean(n?.reverted || n?.metadata?.reverted || n?.title?.startsWith('[Reverted]'));
        const isResolvedSuggestion = (n) =>
            (n?.type === 'email_app_suggestion' || n?.type === 'email_interview_suggestion' || n?.type === 'email_event_suggestion') &&
            ['dismissed', 'accepted'].includes(n?.metadata?.suggestion_status);
        const activeFromServer = (notifications || []).filter(
            (n) => !isRevertedFlag(n) && !isResolvedSuggestion(n) && !revertedEphemeral[n.id]
        );
        const ephemeralItems = Object.values(revertedEphemeral).map(({ item, phase }) => ({
            ...item,
            reverted: true,
            _ephemeralPhase: phase,
        }));
        if (ephemeralItems.length === 0) return activeFromServer;
        return [...activeFromServer, ...ephemeralItems].sort(
            (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
        );
    }, [notifications, revertedEphemeral]);

    useEffect(() => {
        const timerId = setInterval(() => setNow(new Date()), 30000);
        return () => clearInterval(timerId);
    }, []);

    const todayStr = useMemo(
        () => getTodayInTimezone(settings?.timezone, now),
        [settings?.timezone, now]
    );

    // Modals state
    const [isEventModalOpen, setIsEventModalOpen] = useState(false);
    const [isInterviewModalOpen, setIsInterviewModalOpen] = useState(false);

    // Job Selection state
    const [selectedJobs, setSelectedJobs] = useState([]);

    const toggleJobSelection = (e, jobKey) => {
        e.stopPropagation();
        setSelectedJobs(prev => prev.includes(jobKey) ? prev.filter(id => id !== jobKey) : [...prev, jobKey]);
    };

    const handleSelectAllScraped = (e) => {
        if (e.target.checked) {
            const scrapedKeys = mergedJobs.filter(j => j.source === 'scraper').map(j => j.source + '-' + j.id);
            setSelectedJobs(scrapedKeys);
        } else {
            setSelectedJobs([]);
        }
    };

    const handleBulkRemove = () => {
        const scrapedIds = selectedJobs.filter(key => key.startsWith('scraper-')).map(key => parseInt(key.replace('scraper-', '')));
        scrapedIds.forEach(id => removeJob(id));
        setSelectedJobs([]);
    };

    const handleBulkSeen = () => {
        const scrapedIds = selectedJobs.filter(key => key.startsWith('scraper-')).map(key => parseInt(key.replace('scraper-', '')));
        scrapedIds.forEach(id => markAsSeen(id));
        setSelectedJobs([]);
    };

    const handleBulkStar = () => {
        const scrapedIds = selectedJobs.filter(key => key.startsWith('scraper-')).map(key => parseInt(key.replace('scraper-', '')));
        scrapedIds.forEach(id => {
            const job = scrapedJobs.find(j => j.id === id);
            if (job && !job.bookmarked) {
                toggleBookmark(id, false);
            }
        });
        setSelectedJobs([]);
    };

    // Event Form
    const [eventForm, setEventForm] = useState({ title: '', date: '', time: '', allDay: false, type: 'generic', details: '' });

    // Interview Form
    const [interviewForm, setInterviewForm] = useState({
        title: '', company: '', date: '', time: '', type: 'phone', details: '', interviewers: '', application_id: '', application_search: ''
    });

    const [emailComposer, setEmailComposer] = useState({
        purpose: 'referral', jobLink: '', description: '', addresseeName: '', cvFile: null, githubPortfolio: '', recipientEmail: '', language: 'En'
    });
    const [isComposing, setIsComposing] = useState(false);
    const [messageHistory, setMessageHistory] = useState(() => readMessageHistory());
    const [activeMessageId, setActiveMessageId] = useState(() => readMessageHistory()[0]?.id || null);
    const [isMessageModalOpen, setIsMessageModalOpen] = useState(false);
    const [isQuickMessageModalOpen, setIsQuickMessageModalOpen] = useState(false);
    const [messageAiError, setMessageAiError] = useState(null);

    const mailAi = getFeatureAiState('mailCreator');
    const activeMailProvider = mailAi.provider;
    const activeMailHealth = activeMailProvider ? getProviderHealth(activeMailProvider) : null;
    const needsMailAiSetup = mailAi.isUnconfigured;
    const isMailBlocked = !mailAi.canExecute;


    const timeAgo = (dateStr) => {
        if (!dateStr) return '';
        const diff = Date.now() - new Date(dateStr).getTime();
        const mins = Math.floor(diff / 60000);
        if (mins < 1) return 'Just now';
        if (mins < 60) return `${mins}m ago`;
        const hours = Math.floor(mins / 60);
        if (hours < 24) return `${hours}h ago`;
        const days = Math.floor(hours / 24);
        return `${days}d ago`;
    };

    const handleUndoRevert = async (notifId, toastId) => {
        if (toastId) removeToast(toastId);
        clearRevertTimersFor(notifId);
        setRevertedEphemeral((prev) => {
            if (!prev[notifId]) return prev;
            const next = { ...prev };
            delete next[notifId];
            return next;
        });
        try {
            const res = await unrevertNotification(notifId);
            if (res.action === 'restored') {
                addToast('Undo cancelled. Auto-added application restored.', 'success');
            } else if (res.action === 'interview_recreated') {
                addToast('Undo cancelled. Scheduled interview restored.', 'success');
            } else if (res.action === 'interview_update_reapplied') {
                addToast('Undo cancelled. Interview update reapplied.', 'success');
            } else if (res.action === 'interview_recanceled') {
                addToast('Undo cancelled. Interview marked canceled again.', 'success');
            } else {
                const restored = res.restoredStatus || 'previous status';
                addToast(`Revert undone. Status restored to ${restored}.`, 'success');
            }
        } catch (err) {
            console.error(err);
            addToast(extractApiValidationError(err, 'Failed to undo revert.'), 'error');
        }
    };

    const buildUndoConfirmation = useCallback((update) => {
        const meta = update?.metadata || {};
        const matchedApp = update?.application_id != null
            ? (applications || []).find((a) => String(a.id) === String(update.application_id))
            : null;
        const isAutoCreated = update?.type === 'email_app_created';

        const previewBoxStyle = {
            marginTop: '10px',
            padding: '10px 12px',
            borderRadius: '8px',
            backgroundColor: 'var(--bg2, #f6f7f9)',
            border: '1px solid var(--border, rgba(0,0,0,0.1))',
            fontSize: '13px',
            color: 'var(--t1, #111318)',
        };

        const listStyle = {
            margin: '6px 0 0 0',
            paddingLeft: '18px',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
            color: 'var(--t2, #5a6073)',
        };

        if (update?.type === 'email_interview_added') {
            const company = meta.company || matchedApp?.COMPANY || '';
            const eventTitle = meta.event_title || 'Scheduled Interview';
            const statusChanged = meta.status_changed || null;
            const prevStatus = statusChanged?.previous_status || 'Applied';
            const newStatus = statusChanged?.new_status || 'Interviewing';
            const whenFormatted = meta.event_date
                ? `${formatDate(meta.event_date, settings?.timezone)} at ${formatTimeInTimezone(meta.event_date, settings?.timezone)}`
                : '';

            return {
                message: (
                    <div>
                        <div>
                            Interview: <strong>{eventTitle}</strong>{company ? ` (${company})` : ''}
                        </div>
                        {whenFormatted && (
                            <div style={{ fontSize: '12.5px', color: 'var(--t2, #5a6073)', marginTop: '2px' }}>
                                {whenFormatted}
                            </div>
                        )}
                        <div style={previewBoxStyle}>
                            <div style={{ fontWeight: 600 }}>What will happen:</div>
                            <ul style={listStyle}>
                                <li><strong>Delete</strong> this auto-added interview from Upcoming Interviews & Calendar (and its Activity Log entry).</li>
                                {statusChanged && (
                                    <li>
                                        <strong>Status (if Undo Both):</strong>{' '}
                                        <strong>{newStatus}</strong> → <strong>{prevStatus}</strong>
                                    </li>
                                )}
                                <li>Remove this notification from your panel.</li>
                            </ul>
                        </div>
                    </div>
                ),
                options: {
                    title: 'Undo Auto-Added Interview?',
                    buttons: statusChanged
                        ? [
                            { text: 'Cancel', value: false, style: 'secondary' },
                            { text: 'Remove Interview Only', value: 'interview_only', style: 'secondary' },
                            { text: 'Undo Both', value: 'both', style: 'danger' },
                        ]
                        : [
                            { text: 'Cancel', value: false, style: 'secondary' },
                            { text: 'Remove Interview', value: 'interview_only', style: 'danger' },
                        ],
                },
            };
        }

        if (update?.type === 'email_interview_updated') {
            const prev = meta.previous_snapshot || {};
            const prevWhen = prev.date
                ? `${formatDate(prev.date, settings?.timezone)} at ${formatTimeInTimezone(prev.date, settings?.timezone)}`
                : '';
            return {
                message: (
                    <div>
                        <div>
                            Interview: <strong>{meta.event_title || prev.title || 'Scheduled Interview'}</strong>
                        </div>
                        <div style={previewBoxStyle}>
                            <div style={{ fontWeight: 600 }}>What will happen:</div>
                            <ul style={listStyle}>
                                <li>
                                    Restore previous interview details
                                    {prevWhen ? <> (<strong>{prevWhen}</strong>)</> : ''}.
                                </li>
                                <li>Remove this notification from your panel.</li>
                            </ul>
                        </div>
                    </div>
                ),
                options: {
                    title: 'Undo Interview Update?',
                    buttons: [
                        { text: 'Cancel', value: false, style: 'secondary' },
                        { text: 'Restore Previous', value: true, style: 'danger' },
                    ],
                },
            };
        }

        if (update?.type === 'email_interview_canceled') {
            return {
                message: (
                    <div>
                        <div>
                            Interview: <strong>{meta.event_title || 'Scheduled Interview'}</strong>
                        </div>
                        <div style={previewBoxStyle}>
                            <div style={{ fontWeight: 600 }}>What will happen:</div>
                            <ul style={listStyle}>
                                <li>Mark this interview back as <strong>Scheduled</strong> on your calendar.</li>
                                <li>Remove this notification from your panel.</li>
                            </ul>
                        </div>
                    </div>
                ),
                options: {
                    title: 'Undo Interview Cancellation?',
                    buttons: [
                        { text: 'Cancel', value: false, style: 'secondary' },
                        { text: 'Restore Scheduled', value: true, style: 'danger' },
                    ],
                },
            };
        }

        if (isAutoCreated) {
            const company = meta.company || matchedApp?.COMPANY || '';
            const role = meta.role_id || matchedApp?.ROLE_ID || '';
            const titleFallback = String(update?.title || '')
                .replace(/^(?:Application Added|Auto-Added):\s*/i, '')
                .trim();
            const appLabel = [company, role].filter(Boolean).join(' — ') || titleFallback || 'this application';

            return {
                message: (
                    <div>
                        <div>
                            Application: <strong>{appLabel}</strong>
                        </div>
                        <div style={previewBoxStyle}>
                            <div style={{ fontWeight: 600 }}>What will happen:</div>
                            <ul style={listStyle}>
                                <li><strong>Delete</strong> this auto-added application from your Applications tracker.</li>
                                <li>Remove this notification from your panel.</li>
                            </ul>
                        </div>
                    </div>
                ),
                options: {
                    title: 'Undo Auto-Added Application?',
                    buttons: [
                        { text: 'Cancel', value: false, style: 'secondary' },
                        { text: 'Remove Application', value: true, style: 'danger' },
                    ],
                },
            };
        }

        const company =
            matchedApp?.COMPANY ||
            meta.company ||
            String(update?.title || '').replace(/^[^:]+:\s*/, '').trim();
        const role = matchedApp?.ROLE_ID || meta.role_id || '';
        const appLabel = [company, role].filter(Boolean).join(' — ') || 'this application';
        const bodyStatus = String(update?.body || '').match(/Status updated to "([^"]+)"/i)?.[1] || '';
        const currentStatus = meta.new_status || meta.classified_status || bodyStatus || matchedApp?.STATUS || '';
        const previousStatus = meta.previous_status || 'Applied';
        const previousDateFormatted = meta.previous_date
            ? formatDate(meta.previous_date, settings?.timezone)
            : '';
        const clearsRejection =
            currentStatus.toLowerCase() === 'rejected' &&
            previousStatus.toLowerCase() !== 'rejected';

        return {
            message: (
                <div>
                    <div>
                        Application: <strong>{appLabel}</strong>
                    </div>
                    <div style={previewBoxStyle}>
                        <div style={{ fontWeight: 600 }}>What will happen:</div>
                        <ul style={listStyle}>
                            <li>
                                <strong>Status:</strong>{' '}
                                {currentStatus ? (
                                    <><strong>{currentStatus}</strong> → <strong>{previousStatus}</strong></>
                                ) : (
                                    <>Reverted to <strong>{previousStatus}</strong></>
                                )}
                            </li>
                            {previousDateFormatted && (
                                <li>
                                    <strong>Last Updated:</strong> Restored to {previousDateFormatted}
                                </li>
                            )}
                            <li>
                                <strong>Activity Log:</strong>{' '}
                                {clearsRejection
                                    ? 'Removes the auto-detected status update and clears rejection details.'
                                    : 'Removes the auto-detected status update.'}
                            </li>
                        </ul>
                    </div>
                </div>
            ),
            options: {
                title: 'Undo Status Update?',
                buttons: [
                    { text: 'Cancel', value: false, style: 'secondary' },
                    { text: 'Revert Status', value: true, style: 'danger' },
                ],
            },
        };
    }, [applications, settings?.timezone]);

    const handleFalseAlarm = async (update) => {
        const { message, options } = buildUndoConfirmation(update);
        const confirmed = await confirm(message, options);
        if (!confirmed) return;

        try {
            const revertScope = confirmed === 'interview_only' || confirmed === 'both' ? confirmed : undefined;
            const res = revertScope
                ? await revertNotification(update.id, { scope: revertScope })
                : await revertNotification(update.id);
            const isAutoCreatedUndo = res.action === 'deleted' || update.type === 'email_app_created';
            const isInterviewDeletedUndo = res.action === 'interview_deleted' || update.type === 'email_interview_added';
            const isInterviewRestoredUndo = res.action === 'interview_restored' || update.type === 'email_interview_updated';
            const isInterviewUncanceledUndo = res.action === 'interview_uncanceled' || update.type === 'email_interview_canceled';
            const prevStatus = res.previousStatus || 'previous status';
            const toastId = Date.now();

            // Show "✓ Reverted" briefly, then smoothly fade out & remove permanently
            clearRevertTimersFor(update.id);
            setRevertedEphemeral((prev) => ({
                ...prev,
                [update.id]: { item: { ...update, read: true, reverted: true }, phase: 'reverted' },
            }));

            const fadeTimer = setTimeout(() => {
                setRevertedEphemeral((prev) => {
                    if (!prev[update.id]) return prev;
                    return {
                        ...prev,
                        [update.id]: { ...prev[update.id], phase: 'fading' },
                    };
                });
            }, 3500);

            const removeTimer = setTimeout(() => {
                clearRevertTimersFor(update.id);
                setRevertedEphemeral((prev) => {
                    if (!prev[update.id]) return prev;
                    const next = { ...prev };
                    delete next[update.id];
                    return next;
                });
            }, 3950);

            revertTimersRef.current[update.id] = { fadeTimer, removeTimer };

            addToast(
                <span style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    {isAutoCreatedUndo ? (
                        <span>Removed auto-added application <strong>{res.deletedCompany || update.metadata?.company || ''}</strong>.</span>
                    ) : isInterviewDeletedUndo ? (
                        <span>
                            Removed auto-added interview
                            {res.statusReverted ? <> and reverted status to <strong>{prevStatus}</strong></> : ''}.
                        </span>
                    ) : isInterviewRestoredUndo ? (
                        <span>Restored previous interview details.</span>
                    ) : isInterviewUncanceledUndo ? (
                        <span>Interview restored to <strong>Scheduled</strong>.</span>
                    ) : (
                        <span>Status reverted to <strong>{prevStatus}</strong>.</span>
                    )}
                    <button
                        onClick={(e) => {
                            e.stopPropagation();
                            handleUndoRevert(update.id, toastId);
                        }}
                        style={{
                            background: '#fff',
                            border: 'none',
                            color: '#0f6e56',
                            padding: '2px 8px',
                            borderRadius: '4px',
                            cursor: 'pointer',
                            fontWeight: 600,
                            fontSize: '0.8rem',
                            boxShadow: '0 1px 3px rgba(0,0,0,0.15)'
                        }}
                    >
                        Undo
                    </button>
                </span>,
                'info',
                () => handleUndoRevert(update.id, toastId),
                toastId
            );
        } catch (err) {
            console.error(err);
            addToast(extractApiValidationError(err, 'Failed to revert update.'), 'error');
        }
    };

    const handleAcceptInterviewSuggestion = async (update) => {
        if (acceptingInterviewNotifId === update.id) return;
        const candidates = update.metadata?.candidate_applications || [];
        const rawSelection = selectedInterviewAppByNotif[update.id] ?? (candidates[0]?.id != null ? String(candidates[0].id) : '__none__');
        const applicationId = rawSelection === '__none__' || !rawSelection ? null : Number(rawSelection);

        setAcceptingInterviewNotifId(update.id);
        try {
            const res = await acceptSuggestion({
                id: update.id,
                applicationId,
                updateStatus: true,
            });
            if (res?.deduplicated) {
                addToast('Interview was already on your calendar — suggestion cleared.', 'info');
            } else {
                addToast(
                    res?.statusUpdated
                        ? 'Interview added to your calendar and application updated to Interviewing.'
                        : 'Interview added to your calendar.',
                    'success'
                );
            }
        } catch (err) {
            console.error(err);
            addToast(extractApiValidationError(err, 'Failed to add interview.'), 'error');
        } finally {
            setAcceptingInterviewNotifId(null);
        }
    };

    const handleAcceptEventSuggestion = async (update) => {
        if (acceptingInterviewNotifId === update.id) return;
        setAcceptingInterviewNotifId(update.id);
        try {
            const res = await acceptSuggestion({ id: update.id });
            if (res?.deduplicated) {
                addToast('Event was already on your calendar — suggestion cleared.', 'info');
            } else {
                addToast('Event added to your calendar.', 'success');
            }
        } catch (err) {
            console.error(err);
            addToast(extractApiValidationError(err, 'Failed to add event.'), 'error');
        } finally {
            setAcceptingInterviewNotifId(null);
        }
    };

    const handleDismissSuggestion = async (update) => {
        try {
            await dismissSuggestion(update.id);
            addToast(
                update.type === 'email_interview_suggestion'
                    ? 'Interview suggestion dismissed.'
                    : update.type === 'email_event_suggestion'
                        ? 'Event suggestion dismissed.'
                        : 'Application suggestion dismissed.',
                'info'
            );
        } catch (err) {
            console.error(err);
            addToast(extractApiValidationError(err, 'Failed to dismiss suggestion.'), 'error');
        }
    };

    const handleAddFromSuggestion = (update) => {
        const meta = update.metadata || {};
        window.dispatchEvent(
            new CustomEvent('jobpilot:navigate', {
                detail: {
                    tab: 'applications',
                    openNewModal: true,
                    newAppDraft: {
                        company: meta.company || '',
                        role_id: meta.role_id || '',
                        location: meta.location || '',
                        link: meta.link || '',
                        date: meta.date || update.created_at || '',
                        status: meta.status || 'Applied',
                        sourceNotificationId: update.id,
                    },
                },
            })
        );
    };

    const handleViewAutoAddedApp = (appId) => {
        if (!appId) return;
        ensureApplicationCached?.(appId);
        window.dispatchEvent(
            new CustomEvent('jobpilot:navigate', {
                detail: { tab: 'applications', appId },
            })
        );
    };

    const handleOpenAddEventModal = useCallback(() => {
        setEventForm({
            title: '',
            date: getTodayInTimezone(settings?.timezone),
            time: '',
            allDay: false,
            type: 'generic',
            details: '',
        });
        setIsEventModalOpen(true);
    }, [settings?.timezone]);

    // Filter upcoming interviews (memoized so unrelated Dashboard state updates don't re-sort)
    const upcomingInterviews = useMemo(() => {
        const startOfToday = new Date(now);
        startOfToday.setHours(0, 0, 0, 0);
        return (events || [])
            .filter(e => e.type === 'interview' && e.status !== 'canceled' && new Date(e.date) >= startOfToday)
            .sort((a, b) => new Date(a.date) - new Date(b.date));
    }, [events, now]);

    const handleConfirmRescheduleEvent = async (patch) => {
        if (!reschedulingEvent || isMutatingEvent) return;
        setIsMutatingEvent(true);
        try {
            await updateEvent(reschedulingEvent.id, patch);
            addToast(`Rescheduled "${reschedulingEvent.title || reschedulingEvent.company || 'event'}"`, 'success');
            setReschedulingEvent(null);
        } catch (err) {
            addToast(extractApiValidationError(err, 'Failed to reschedule event'), 'error');
        } finally {
            setIsMutatingEvent(false);
        }
    };

    const handleConfirmCancelEvent = async ({ status, cancelReason, nextAppStatus }) => {
        if (!cancelingEvent || isMutatingEvent) return;
        setIsMutatingEvent(true);
        try {
            await updateEvent(cancelingEvent.id, { status, cancelReason });
            if (nextAppStatus && nextAppStatus !== 'keep' && cancelingEvent.application_id) {
                const linkedApp = (applications || []).find((a) => Number(a.id) === Number(cancelingEvent.application_id));
                await updateApplication(
                    cancelingEvent.application_id,
                    nextAppStatus,
                    linkedApp?.STAGE || '',
                    getTodayInTimezone(settings?.timezone)
                );
            }
            addToast(
                `${cancelingEvent.type === 'interview' ? 'Interview' : 'Event'} marked as canceled`,
                'info'
            );
            setCancelingEvent(null);
        } catch (err) {
            addToast(extractApiValidationError(err, 'Failed to cancel event'), 'error');
        } finally {
            setIsMutatingEvent(false);
        }
    };

    const handleDeleteCanceledEvent = async (ev) => {
        if (!ev?.id || isMutatingEvent) return;
        if (!(await confirm(`Delete canceled event "${ev.title || ev.company || 'Event'}"?`))) return;
        setIsMutatingEvent(true);
        try {
            await deleteEvent(ev.id);
            addToast('Event deleted', 'success');
        } catch (err) {
            addToast(extractApiValidationError(err, 'Failed to delete event'), 'error');
        } finally {
            setIsMutatingEvent(false);
        }
    };

    const handleConfirmLinkApplication = async (selectedApp) => {
        if (!linkingEvent || !selectedApp?.id || isMutatingEvent) return;
        setIsMutatingEvent(true);
        try {
            await updateEvent(linkingEvent.id, { application_id: selectedApp.id });
            addToast(
                `Linked "${linkingEvent.title || 'Interview'}" to ${selectedApp.COMPANY}${selectedApp.ROLE_ID ? ` — ${selectedApp.ROLE_ID}` : ''}`,
                'success'
            );
            setLinkingEvent(null);
        } catch (err) {
            addToast(extractApiValidationError(err, 'Failed to link interview to application'), 'error');
        } finally {
            setIsMutatingEvent(false);
        }
    };

    const [eventFormErrors, setEventFormErrors] = useState({});
    const [interviewFormErrors, setInterviewFormErrors] = useState({});
    const [isMobileFabOpen, setIsMobileFabOpen] = useState(false);

    useEffect(() => {
        if (!isMobileFabOpen) return undefined;
        const onKeyDown = (e) => {
            if (e.key === 'Escape') setIsMobileFabOpen(false);
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [isMobileFabOpen]);

    const handleQuickNewContact = () => {
        setIsMobileFabOpen(false);
        window.dispatchEvent(new CustomEvent('jobpilot:navigate', {
            detail: { tab: 'network', openNewModal: true },
        }));
    };

    const handleQuickNewApplication = () => {
        setIsMobileFabOpen(false);
        window.dispatchEvent(new CustomEvent('jobpilot:navigate', {
            detail: { tab: 'applications', openNewModal: true },
        }));
    };

    const handleQuickOpenMessageModal = () => {
        setIsMobileFabOpen(false);
        setIsQuickMessageModalOpen(true);
    };

    const handleOpenMessageHistory = () => {
        if (!activeMessageId && messageHistory[0]) {
            setActiveMessageId(messageHistory[0].id);
        }
        setIsMessageModalOpen(true);
    };

    const handleEventSubmit = async (e) => {
        e.preventDefault();
        const errors = {};
        const titleCheck = validateEntityName(eventForm.title, {
            label: 'Event Title',
            required: true,
            minLen: 2,
            maxLen: 150,
        });
        if (!titleCheck.valid) errors.title = titleCheck.error;
        if (!eventForm.date) errors.date = 'Event Date is required.';
        if (!eventForm.allDay && eventForm.time && !TIME_24H_RE.test(eventForm.time.trim())) {
            errors.time = 'Enter time in 24-hour HH:mm format (e.g. 14:30).';
        }
        if (Object.keys(errors).length > 0) {
            setEventFormErrors(errors);
            addToast(Object.values(errors)[0], 'warn');
            return;
        }
        setEventFormErrors({});

        // Combine date + time in the user's configured timezone into a canonical UTC ISO string
        const finalDate = zonedDateTimeToIso(
            eventForm.date,
            eventForm.allDay ? '' : eventForm.time.trim(),
            settings?.timezone
        );

        try {
            await addEvent({
                ...eventForm,
                title: titleCheck.value,
                details: normalizeMultilineText(eventForm.details),
                date: finalDate,
                allDay: eventForm.allDay,
            });
            setIsEventModalOpen(false);
            setEventForm({ title: '', date: '', time: '', allDay: false, type: 'generic', details: '' });
            setEventFormErrors({});
        } catch (err) {
            addToast(extractApiValidationError(err, 'Failed to save event.'), 'error');
        }
    };

    const handleInterviewSubmit = async (e) => {
        e.preventDefault();
        const errors = {};
        const titleCheck = validateEntityName(interviewForm.title, {
            label: 'Interview Title',
            required: true,
            minLen: 2,
            maxLen: 150,
        });
        if (!titleCheck.valid) errors.title = titleCheck.error;

        const companyCheck = validateEntityName(interviewForm.company, {
            label: 'Company',
            required: true,
            minLen: 2,
            maxLen: 120,
        });
        if (!companyCheck.valid) errors.company = companyCheck.error;

        if (!interviewForm.date) errors.date = 'Interview Date is required.';
        if (!interviewForm.time || !interviewForm.time.trim()) {
            errors.time = 'Interview Time is required (HH:mm).';
        } else if (!TIME_24H_RE.test(interviewForm.time.trim())) {
            errors.time = 'Enter time in 24-hour HH:mm format (e.g. 14:30).';
        }

        if (Object.keys(errors).length > 0) {
            setInterviewFormErrors(errors);
            addToast(Object.values(errors)[0], 'warn');
            return;
        }
        setInterviewFormErrors({});

        // Parse comma-separated interviewers into array
        const parsedInterviewers = interviewForm.interviewers
            .split(',')
            .map(i => i.trim())
            .filter(i => i);

        // Convert date + time in the user's configured timezone to UTC ISO string
        const finalDate = zonedDateTimeToIso(
            interviewForm.date,
            interviewForm.time.trim(),
            settings?.timezone
        );

        const { application_search, time, ...payload } = interviewForm;

        try {
            await addEvent({
                ...payload,
                title: titleCheck.value,
                company: companyCheck.value,
                details: normalizeMultilineText(interviewForm.details),
                date: finalDate,
                type: 'interview',
                interviewers: parsedInterviewers,
                application_id: interviewForm.application_id ? parseInt(interviewForm.application_id) : null
            });
            setIsInterviewModalOpen(false);
            setInterviewForm({ title: '', company: '', date: '', time: '', type: 'phone', details: '', interviewers: '', application_id: '', application_search: '' });
            setInterviewFormErrors({});
        } catch (err) {
            addToast(extractApiValidationError(err, 'Failed to schedule interview.'), 'error');
        }
    };



    const handleGenerateMessage = async () => {
        if (!mailAi.canExecute) {
            return;
        }
        if (!emailComposer.jobLink && !emailComposer.description) {
            addToast("Please provide a job link or description.", 'warn');
            return;
        }
        setIsComposing(true);
        setMessageAiError(null);
        addToast("Generating your message, this might take a moment...", 'info');
        try {
            const formData = new FormData();
            formData.append('purpose', emailComposer.purpose);
            formData.append('jobLink', emailComposer.jobLink);
            formData.append('description', emailComposer.description);
            formData.append('addresseeName', emailComposer.addresseeName);
            formData.append('githubPortfolio', emailComposer.githubPortfolio);
            formData.append('recipientEmail', emailComposer.recipientEmail);
            formData.append('language', emailComposer.language);
            if (emailComposer.cvFile) formData.append('cvFile', emailComposer.cvFile);

            const res = await apiClient.post('/api/messages/generate', formData, {
                headers: { 'Content-Type': 'multipart/form-data' }
            });
            const generatedText = res.data?.message || '';
            if (res.data?.ai_meta) {
                reportAiSuccessMeta(res.data.ai_meta);
            }
            const entry = createCachedMessageEntry({
                message: generatedText,
                purpose: emailComposer.purpose,
                language: emailComposer.language,
                recipientName: emailComposer.addresseeName,
                recipientEmail: emailComposer.recipientEmail,
                jobLink: emailComposer.jobLink,
                description: emailComposer.description,
                provider: res.data?.ai_meta?.provider_used || activeMailProvider || '',
                timezone: settings?.timezone,
            });
            setMessageHistory((prev) => prependCachedMessage(prev, entry));
            setActiveMessageId(entry.id);
            setIsMessageModalOpen(true);
        } catch (err) {
            console.error(err);
            const parsed = reportAiError(err, { fallbackProvider: activeMailProvider });
            setMessageAiError(parsed);
        } finally {
            setIsComposing(false);
        }
    };

    const handleUpdateCachedMessage = (id, nextText) => {
        setMessageHistory((prev) => updateCachedMessageText(prev, id, nextText));
    };

    const handleClearMessageHistory = () => {
        setMessageHistory([]);
        setActiveMessageId(null);
        writeMessageHistory([]);
        setIsMessageModalOpen(false);
        addToast('Cleared cached generated messages.', 'info');
    };

    const selectedQuickApp = viewingAppId ? (applications || []).find(a => a.id === viewingAppId) : null;
    if (viewingAppId && selectedQuickApp) {
        return (
            <>
                <ApplicationDetailPage
                    app={selectedQuickApp}
                    onBack={() => setViewingAppId(null)}
                    onUpdate={updateApplication}
                    onUpdateDetails={updateApplicationDetails}
                    onDelete={deleteApplication}
                    onReanalyzeFit={reanalyzeFit}
                    isReanalyzingFit={isReanalyzingFit}
                    dismissedGhostings={dismissedGhostings}
                    dismissGhosting={dismissGhosting}
                    backLabel="Back to Dashboard"
                />
                {conflict && <ConflictModal conflict={conflict} onResolve={handleConflictResolution} />}
            </>
        );
    }

    return (
        <div className="section dashboard-page" style={{ display: 'flex', flexDirection: 'column' }}>
            <div className="dashboard-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
                <div className="desktop-only">
                    <h1 style={{ fontSize: '1.45rem', fontWeight: 600, color: '#1a1a1a', margin: 0, lineHeight: 1.2 }}>Welcome back, Job Hunter!</h1>
                    <p style={{ color: '#666', marginTop: '0.2rem', marginBottom: 0, fontSize: '0.85rem' }}>Here is your career command center overview.</p>
                </div>

                {/* Quick Command Strip: + Contact | Search | + Application */}
                <div className="dashboard-command-bar" data-tour="dashboard-command-bar">
                    <button
                        type="button"
                        className="btn dashboard-quick-btn dashboard-quick-btn--contact desktop-only-inline-flex"
                        onClick={handleQuickNewContact}
                        title="Add a new contact to Network Edge"
                        aria-label="New Contact"
                    >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                            <circle cx="8.5" cy="7" r="4" />
                            <line x1="20" y1="8" x2="20" y2="14" />
                            <line x1="23" y1="11" x2="17" y2="11" />
                        </svg>
                        <span>+ Contact</span>
                    </button>

                    <ApplicationSearchPicker
                        variant="dashboard"
                        applications={applications}
                        loading={appsLoading}
                        timezone={settings?.timezone}
                        placeholder="Quick search applications..."
                        ariaLabel="Quick search applications"
                        showRecentOnFocus
                        showDate
                        showStage
                        emptyListText="No applications tracked yet."
                        onSelect={(app) => setViewingAppId(app.id)}
                    />

                    <button
                        type="button"
                        className="btn dashboard-quick-btn dashboard-quick-btn--app desktop-only-inline-flex"
                        onClick={handleQuickNewApplication}
                        title="Track a new job application"
                        aria-label="New Application"
                    >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <rect x="2" y="7" width="20" height="14" rx="2" ry="2" />
                            <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
                        </svg>
                        <span className="dashboard-quick-btn__label-full">+ Application</span>
                        <span className="dashboard-quick-btn__label-short">+ App</span>
                    </button>
                </div>

                <div className="dashboard-daily-stats" style={{ display: 'flex', gap: '1rem', backgroundColor: '#fff', padding: '0.5rem 1rem', borderRadius: '10px', boxShadow: '0 2px 10px rgba(0,0,0,0.05)' }}>
                    <div className="dashboard-daily-stat" style={{ textAlign: 'center' }}>
                        <div className="dashboard-daily-stat-val" style={{ color: '#0f6e56' }}>
                            {dailyStatsLoading ? (
                                <InlineSpinner size="sm" tone="green" label="Loading applied today" />
                            ) : (
                                stats.appliedToday
                            )}
                        </div>
                        <div style={{ fontSize: '0.75rem', color: '#666' }}>Applied Today</div>
                    </div>
                    <div style={{ width: '1px', backgroundColor: '#eee' }}></div>
                    <div className="dashboard-daily-stat" style={{ textAlign: 'center' }}>
                        <div className="dashboard-daily-stat-val" style={{ color: '#e63946' }}>
                            {dailyStatsLoading ? (
                                <InlineSpinner size="sm" tone="danger" label="Loading rejected today" />
                            ) : (
                                stats.rejectedToday
                            )}
                        </div>
                        <div style={{ fontSize: '0.75rem', color: '#666' }}>Rejected Today</div>
                    </div>
                </div>
            </div>

            <AiCandidateNudge />

            <div className="dashboard-top-grid">
                {/* Notifications & Recent Updates */}
                <div className="card dashboard-top-card dashboard-notifications-card" data-tour="dashboard-notifications">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', marginBottom: '0.65rem', flexShrink: 0 }}>
                        <h2 style={{ fontSize: '1.08rem', margin: 0, display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path><path d="M13.73 21a2 2 0 0 1-3.46 0"></path></svg>
                            Notifications & Updates
                            {!settingsLoading && !isEmailConfigured && (
                                <SetupGateIndicator
                                    type="email"
                                    interactive
                                    size={14}
                                    placement="bottom"
                                    tooltip="Connect your email (IMAP) in Settings → Mail SMTP Integration to automatically receive recruiter status updates."
                                    ariaLabel="Email sync not configured. Open Mail Settings."
                                    onClick={() => navigateToSettings('mail')}
                                />
                            )}
                            {!settingsLoading && isEmailConfigured && !isEmailSyncActive && (
                                <SetupGateIndicator
                                    type="paused"
                                    interactive
                                    size={13}
                                    label="Sync paused"
                                    placement="bottom"
                                    tooltip="Email sync is configured but auto-polling is turned off. Click to enable it in Settings."
                                    ariaLabel="Email auto-sync is paused. Open Mail Settings."
                                    onClick={() => navigateToSettings('mail')}
                                />
                            )}
                        </h2>
                        {visibleNotifications.length > 0 && (
                            <button type="button" className="btn btn-sm" style={{ color: '#0f6e56', whiteSpace: 'nowrap', padding: '2px 8px' }} onClick={() => markAllRead()}>
                                Mark all as read
                            </button>
                        )}
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }} className="dashboard-card-scroll custom-scrollbar">
                        {visibleNotifications.length === 0 ? (
                            notifLoading ? (
                                <div style={{ textAlign: 'center', padding: '2rem 0', color: '#888', fontSize: '0.9rem' }}>
                                    <InlineSpinner size="sm" tone="green" label="Loading notifications" />
                                </div>
                            ) : !settingsLoading && !isEmailConfigured ? (
                                <div className="integration-setup-banner integration-setup-banner--centered integration-setup-banner--compact" data-testid="email-sync-setup-callout">
                                    <SetupGateIndicator
                                        type="email"
                                        size={13}
                                        tooltip="Connect your inbox via IMAP in Settings to enable automated status updates."
                                    />
                                    <div className="integration-setup-banner__title">
                                        Email integration not configured
                                    </div>
                                    <div className="integration-setup-banner__desc">
                                        Connect your email in Settings to automatically track recruiter replies, interview invites, and status updates here.
                                    </div>
                                    <button
                                        type="button"
                                        className="integration-setup-banner__cta"
                                        onClick={() => navigateToSettings('mail')}
                                    >
                                        Configure Email Sync →
                                    </button>
                                </div>
                            ) : (
                                <div style={{ textAlign: 'center', padding: '2rem 0', color: '#888', fontSize: '0.9rem' }}>
                                    No notifications yet. Email sync updates will appear here.
                                </div>
                            )
                        ) : visibleNotifications.map(update => {
                            const isAutoCreated = update.type === 'email_app_created' && Boolean(update.application_id);
                            const isSuggestion = update.type === 'email_app_suggestion';
                            const isInterviewSuggestion = update.type === 'email_interview_suggestion';
                            const isEventSuggestion = update.type === 'email_event_suggestion';
                            const isInterviewEventNotif =
                                update.type === 'email_interview_added' ||
                                update.type === 'email_interview_updated' ||
                                update.type === 'email_interview_canceled';
                            const isAnySuggestion = isSuggestion || isInterviewSuggestion || isEventSuggestion;
                            const canViewApp = !isAnySuggestion && Boolean(update.application_id);
                            const displayTitle = isAutoCreated && typeof update.title === 'string'
                                ? update.title.replace(/^Auto-Added:\s*/i, 'Application Added: ')
                                : update.title;
                            const isRevertible = !isAnySuggestion && (
                                isInterviewEventNotif ||
                                (update.application_id && (
                                    isAutoCreated ||
                                    update.type === 'email_sync' ||
                                    update.body?.includes('Status updated to')
                                ))
                            );
                            const isReverted = Boolean(update.reverted || update.metadata?.reverted || update.title?.startsWith('[Reverted]'));
                            const isFading = update._ephemeralPhase === 'fading';
                            const accentColor = isReverted
                                ? '#94a3b8'
                                : update.read
                                    ? '#ccc'
                                    : isAnySuggestion
                                        ? '#d97706'
                                        : update.type === 'email_interview_canceled'
                                            ? '#dc2626'
                                            : isInterviewEventNotif
                                                ? '#1a6cf5'
                                                : '#0f6e56';
                            const bgColor = update.read
                                ? '#f8f9fa'
                                : isAnySuggestion
                                    ? '#fffbeb'
                                    : update.type === 'email_interview_canceled'
                                        ? '#fef2f2'
                                        : isInterviewEventNotif
                                            ? '#eff6ff'
                                            : '#f0fdf4';
                            const interviewBadgeLabel = update.type === 'email_interview_added'
                                ? 'Interview'
                                : update.type === 'email_interview_updated'
                                    ? 'Updated'
                                    : update.type === 'email_interview_canceled'
                                        ? 'Canceled'
                                        : null;
                            const interviewCandidates = isInterviewSuggestion
                                ? (update.metadata?.candidate_applications || [])
                                : [];
                            const selectedInterviewAppVal = isInterviewSuggestion
                                ? (selectedInterviewAppByNotif[update.id] ?? (interviewCandidates[0]?.id != null ? String(interviewCandidates[0].id) : '__none__'))
                                : '';

                            return (
                                <div
                                    key={update.id}
                                    className={`dashboard-notif-item${isFading ? ' dashboard-notif-item--fading' : ''}`}
                                    onClick={() => { if (!update.read && !isReverted) markRead(update.id); }}
                                    style={{
                                        display: 'flex', gap: '0.75rem', padding: '0.65rem 0.85rem',
                                        backgroundColor: bgColor,
                                        borderRadius: '8px',
                                        borderLeft: `4px solid ${accentColor}`,
                                        cursor: update.read ? 'default' : 'pointer',
                                        alignItems: 'flex-start'
                                    }}>
                                    <div style={{ flex: 1 }}>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
                                            <div style={{ fontSize: '0.95rem', fontWeight: update.read ? 400 : 600, color: '#333', lineHeight: '1.4', display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                                                {isAnySuggestion && (
                                                    <span style={{
                                                        fontSize: '0.68rem',
                                                        padding: '1px 6px',
                                                        borderRadius: '10px',
                                                        backgroundColor: '#fef3c7',
                                                        color: '#92400e',
                                                        fontWeight: 600,
                                                        whiteSpace: 'nowrap',
                                                    }}>
                                                        {isInterviewSuggestion ? 'Choose App' : isEventSuggestion ? 'Event' : 'Suggested'}
                                                    </span>
                                                )}
                                                {interviewBadgeLabel && (
                                                    <span style={{
                                                        fontSize: '0.68rem',
                                                        padding: '1px 6px',
                                                        borderRadius: '10px',
                                                        backgroundColor: update.type === 'email_interview_canceled' ? '#fee2e2' : '#dbeafe',
                                                        color: update.type === 'email_interview_canceled' ? '#991b1b' : '#1e40af',
                                                        fontWeight: 600,
                                                        whiteSpace: 'nowrap',
                                                    }}>
                                                        {interviewBadgeLabel}
                                                    </span>
                                                )}
                                                <span>{displayTitle}</span>
                                            </div>
                                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', flexShrink: 0 }}>
                                                {canViewApp && !isReverted && (
                                                    <button
                                                        type="button"
                                                        className="btn btn-sm"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            if (!update.read) markRead(update.id);
                                                            handleViewAutoAddedApp(update.application_id);
                                                        }}
                                                        style={{
                                                            fontSize: '0.75rem',
                                                            padding: '2px 8px',
                                                            backgroundColor: '#fff',
                                                            border: '1px solid #86efac',
                                                            color: '#0f6e56',
                                                            borderRadius: '6px',
                                                            cursor: 'pointer',
                                                            fontWeight: 500,
                                                            whiteSpace: 'nowrap',
                                                        }}
                                                        title="Open this application"
                                                    >
                                                        View
                                                    </button>
                                                )}
                                                {isSuggestion && (
                                                    <>
                                                        <button
                                                            type="button"
                                                            className="btn btn-sm"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                handleAddFromSuggestion(update);
                                                            }}
                                                            style={{
                                                                fontSize: '0.75rem',
                                                                padding: '2px 8px',
                                                                backgroundColor: '#0f6e56',
                                                                border: '1px solid #0f6e56',
                                                                color: '#fff',
                                                                borderRadius: '6px',
                                                                cursor: 'pointer',
                                                                fontWeight: 500,
                                                                whiteSpace: 'nowrap',
                                                            }}
                                                            title="Review prefilled details and add this application"
                                                        >
                                                            Add Application
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className="btn btn-sm"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                handleDismissSuggestion(update);
                                                            }}
                                                            style={{
                                                                fontSize: '0.75rem',
                                                                padding: '2px 8px',
                                                                backgroundColor: '#fff',
                                                                border: '1px solid #cbd5e1',
                                                                color: '#64748b',
                                                                borderRadius: '6px',
                                                                cursor: 'pointer',
                                                                fontWeight: 500,
                                                                whiteSpace: 'nowrap',
                                                            }}
                                                            title="Dismiss this suggestion"
                                                        >
                                                            Dismiss
                                                        </button>
                                                    </>
                                                )}
                                                {isEventSuggestion && (
                                                    <>
                                                        <button
                                                            type="button"
                                                            className="btn btn-sm"
                                                            disabled={acceptingInterviewNotifId === update.id}
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                handleAcceptEventSuggestion(update);
                                                            }}
                                                            style={{
                                                                fontSize: '0.75rem',
                                                                padding: '2px 8px',
                                                                backgroundColor: '#0f6e56',
                                                                border: '1px solid #0f6e56',
                                                                color: '#fff',
                                                                borderRadius: '6px',
                                                                cursor: 'pointer',
                                                                fontWeight: 500,
                                                                whiteSpace: 'nowrap',
                                                            }}
                                                            title="Add this event to your JobPilot calendar"
                                                        >
                                                            {acceptingInterviewNotifId === update.id ? 'Adding…' : 'Add to Calendar'}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className="btn btn-sm"
                                                            disabled={acceptingInterviewNotifId === update.id}
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                handleDismissSuggestion(update);
                                                            }}
                                                            style={{
                                                                fontSize: '0.75rem',
                                                                padding: '2px 8px',
                                                                backgroundColor: '#fff',
                                                                border: '1px solid #cbd5e1',
                                                                color: '#64748b',
                                                                borderRadius: '6px',
                                                                cursor: 'pointer',
                                                                fontWeight: 500,
                                                                whiteSpace: 'nowrap',
                                                            }}
                                                            title="Dismiss if unrelated to your job search"
                                                        >
                                                            Dismiss
                                                        </button>
                                                    </>
                                                )}
                                                {isRevertible && (
                                                    isReverted ? (
                                                        <span style={{
                                                            fontSize: '0.72rem',
                                                            padding: '2px 8px',
                                                            borderRadius: '12px',
                                                            backgroundColor: '#e2e8f0',
                                                            color: '#64748b',
                                                            fontWeight: 500,
                                                            whiteSpace: 'nowrap',
                                                            flexShrink: 0
                                                        }}>
                                                            ✓ {isAutoCreated || update.type === 'email_interview_added' ? 'Removed' : 'Reverted'}
                                                        </span>
                                                    ) : (
                                                        <button
                                                            type="button"
                                                            className="btn btn-sm"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                handleFalseAlarm(update);
                                                            }}
                                                            style={{
                                                                fontSize: '0.75rem',
                                                                padding: '2px 8px',
                                                                backgroundColor: '#fff',
                                                                border: '1px solid #fca5a5',
                                                                color: '#dc2626',
                                                                borderRadius: '6px',
                                                                cursor: 'pointer',
                                                                display: 'inline-flex',
                                                                alignItems: 'center',
                                                                gap: '4px',
                                                                fontWeight: 500,
                                                                whiteSpace: 'nowrap',
                                                                flexShrink: 0,
                                                                transition: 'all 0.2s ease'
                                                            }}
                                                            onMouseEnter={(e) => {
                                                                e.currentTarget.style.backgroundColor = '#fef2f2';
                                                                e.currentTarget.style.borderColor = '#dc2626';
                                                            }}
                                                            onMouseLeave={(e) => {
                                                                e.currentTarget.style.backgroundColor = '#fff';
                                                                e.currentTarget.style.borderColor = '#fca5a5';
                                                            }}
                                                            title={
                                                                isAutoCreated
                                                                    ? 'Delete this added application'
                                                                    : update.type === 'email_interview_added'
                                                                        ? 'Remove this auto-added interview'
                                                                        : update.type === 'email_interview_updated'
                                                                            ? 'Restore previous interview details'
                                                                            : update.type === 'email_interview_canceled'
                                                                                ? 'Restore interview as scheduled'
                                                                                : 'Revert status change to previous status'
                                                            }
                                                        >
                                                            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                                                <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                                                                <path d="M3 3v5h5" />
                                                            </svg>
                                                            Undo
                                                        </button>
                                                    )
                                                )}
                                            </div>
                                        </div>
                                        {update.body && <div style={{ fontSize: '0.8rem', color: '#666', marginTop: '0.25rem' }}>{update.body}</div>}
                                        {isInterviewSuggestion && (
                                            <div
                                                onClick={(e) => e.stopPropagation()}
                                                style={{
                                                    display: 'flex',
                                                    flexWrap: 'wrap',
                                                    alignItems: 'center',
                                                    gap: '0.4rem',
                                                    marginTop: '0.5rem',
                                                }}
                                            >
                                                <select
                                                    aria-label="Select application for interview"
                                                    value={selectedInterviewAppVal}
                                                    onChange={(e) => {
                                                        const val = e.target.value;
                                                        setSelectedInterviewAppByNotif((prev) => ({
                                                            ...prev,
                                                            [update.id]: val,
                                                        }));
                                                    }}
                                                    style={{
                                                        flex: '1 1 180px',
                                                        minWidth: '160px',
                                                        fontSize: '0.78rem',
                                                        padding: '4px 8px',
                                                        borderRadius: '6px',
                                                        border: '1px solid #d97706',
                                                        backgroundColor: '#fff',
                                                        color: '#1f2937',
                                                    }}
                                                >
                                                    {interviewCandidates.map((cand) => (
                                                        <option key={cand.id} value={String(cand.id)}>
                                                            {cand.role_id || 'Untitled Role'} ({cand.status || 'Applied'})
                                                        </option>
                                                    ))}
                                                    <option value="__none__">Add without linking to an application</option>
                                                </select>
                                                <button
                                                    type="button"
                                                    className="btn btn-sm"
                                                    disabled={acceptingInterviewNotifId === update.id}
                                                    onClick={() => handleAcceptInterviewSuggestion(update)}
                                                    style={{
                                                        fontSize: '0.75rem',
                                                        padding: '4px 10px',
                                                        backgroundColor: '#0f6e56',
                                                        border: '1px solid #0f6e56',
                                                        color: '#fff',
                                                        borderRadius: '6px',
                                                        cursor: 'pointer',
                                                        fontWeight: 500,
                                                        whiteSpace: 'nowrap',
                                                    }}
                                                    title="Add this interview to your calendar and link to the selected application"
                                                >
                                                    {acceptingInterviewNotifId === update.id ? 'Adding…' : 'Confirm & Add'}
                                                </button>
                                                <button
                                                    type="button"
                                                    className="btn btn-sm"
                                                    disabled={acceptingInterviewNotifId === update.id}
                                                    onClick={() => handleDismissSuggestion(update)}
                                                    style={{
                                                        fontSize: '0.75rem',
                                                        padding: '4px 8px',
                                                        backgroundColor: '#fff',
                                                        border: '1px solid #cbd5e1',
                                                        color: '#64748b',
                                                        borderRadius: '6px',
                                                        cursor: 'pointer',
                                                        fontWeight: 500,
                                                        whiteSpace: 'nowrap',
                                                    }}
                                                    title="Dismiss this interview suggestion"
                                                >
                                                    Dismiss
                                                </button>
                                            </div>
                                        )}
                                        <div style={{ fontSize: '0.75rem', color: '#888', marginTop: '0.25rem' }}>{timeAgo(update.created_at)}</div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>

                {/* Calendar */}
                <DashboardCalendar
                    events={events}
                    timezone={settings?.timezone}
                    todayStr={todayStr}
                    onAddEventClick={handleOpenAddEventModal}
                    onRescheduleEvent={setReschedulingEvent}
                    onCancelEvent={setCancelingEvent}
                    onDeleteEvent={handleDeleteCanceledEvent}
                    onLinkApplication={setLinkingEvent}
                />

                {/* Upcoming Interviews */}
                <div className="card dashboard-top-card dashboard-interviews-card" data-tour="dashboard-events">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.65rem', flexShrink: 0 }}>
                        <h2 style={{ fontSize: '1.08rem', margin: 0, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>
                            Upcoming Interviews
                        </h2>
                        <button
                            className="btn btn-sm btn-primary"
                            onClick={() => {
                                setInterviewForm({
                                    title: '',
                                    company: '',
                                    date: getTodayInTimezone(settings?.timezone),
                                    time: '10:00',
                                    type: 'phone',
                                    details: '',
                                    interviewers: '',
                                    application_id: '',
                                    application_search: '',
                                });
                                setIsInterviewModalOpen(true);
                            }}
                        >
                            + Add Interview
                        </button>
                    </div>

                    <div className="dashboard-card-scroll custom-scrollbar">
                        {eventsLoading ? (
                            <div className="section-inline-loader section-inline-loader--compact">
                                <InlineSpinner size="sm" tone="green" label="Loading interviews" />
                                <span>Loading interviews…</span>
                            </div>
                        ) : upcomingInterviews.length > 0 ? (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                                {upcomingInterviews.slice(0, 6).map((interview, idx) => {
                                    const interviewDateObj = new Date(interview.date);
                                    const isSameDay = localDateStr(interviewDateObj) === localDateStr(now);
                                    const hasPassedToday = isSameDay && !isNaN(interviewDateObj.getTime()) && now.getTime() >= interviewDateObj.getTime();
                                    return (
                                        <div
                                            key={interview.id ?? idx}
                                            className="dashboard-interview-row"
                                            style={{
                                                display: 'flex',
                                                justifyContent: 'space-between',
                                                alignItems: 'center',
                                                padding: '0.65rem 0.8rem',
                                                border: hasPassedToday ? '1px solid rgba(26, 108, 245, 0.35)' : '1px solid #eaeaea',
                                                backgroundColor: hasPassedToday ? 'rgba(26, 108, 245, 0.04)' : 'transparent',
                                                borderRadius: '8px',
                                                gap: '0.5rem'
                                            }}
                                        >
                                            <div style={{ minWidth: 0 }}>
                                                <div style={{ fontWeight: 600, fontSize: '0.9rem', display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                                                    <span>{interview.title || interview.company}</span>
                                                    {hasPassedToday && (
                                                        <span style={{
                                                            fontSize: '0.68rem',
                                                            fontWeight: 600,
                                                            padding: '1px 6px',
                                                            borderRadius: '999px',
                                                            backgroundColor: 'rgba(26, 108, 245, 0.12)',
                                                            color: '#1a6cf5'
                                                        }}>
                                                            Time passed
                                                        </span>
                                                    )}
                                                </div>
                                                <div style={{ fontSize: '0.82rem', color: '#666' }}>{interview.company} • {interview.type}</div>
                                                {hasPassedToday && (
                                                    <div style={{ fontSize: '0.74rem', color: '#1a6cf5', marginTop: '0.15rem' }}>
                                                        Done with this interview? Capture your insights while fresh.
                                                    </div>
                                                )}
                                            </div>
                                            <div style={{ textAlign: 'right', display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.15rem', flexShrink: 0 }}>
                                                <div style={{ color: '#0f6e56', fontWeight: 500, fontSize: '0.84rem' }}>{formatDate(interview.date, settings?.timezone)}</div>
                                                <div style={{ fontSize: '0.78rem', color: '#888' }}>{formatTimeInTimezone(interview.date, settings?.timezone)}</div>
                                                <div className="dashboard-interview-actions">
                                                    {!interview.application_id && (
                                                        <button
                                                            type="button"
                                                            className="btn btn-sm dashboard-interview-hover-btn"
                                                            onClick={() => setLinkingEvent(interview)}
                                                            title="Link this interview to a tracked application"
                                                        >
                                                            Link App
                                                        </button>
                                                    )}
                                                    <button
                                                        type="button"
                                                        className="btn btn-sm dashboard-interview-hover-btn"
                                                        onClick={() => setReschedulingEvent(interview)}
                                                        title="Reschedule interview"
                                                    >
                                                        Reschedule
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="btn btn-sm dashboard-interview-hover-btn dashboard-interview-hover-btn--danger"
                                                        onClick={() => setCancelingEvent(interview)}
                                                        title="Cancel interview"
                                                    >
                                                        Cancel
                                                    </button>
                                                    {hasPassedToday ? (
                                                        <button
                                                            type="button"
                                                            className="btn btn-sm btn-primary"
                                                            onClick={() => window.dispatchEvent(new CustomEvent('jobpilot:navigate', {
                                                                detail: {
                                                                    tab: 'interview',
                                                                    newInsightDraft: {
                                                                        application_id: interview.application_id ? Number(interview.application_id) : null,
                                                                        company: interview.company || '',
                                                                        stage: interview.title || '',
                                                                        date: localDateStr(interview.date)
                                                                    }
                                                                }
                                                            }))}
                                                            style={{ marginTop: '2px', padding: '2px 9px', fontSize: '0.76rem', backgroundColor: '#1a6cf5', borderColor: '#1a6cf5' }}
                                                            title="Fill in interview insights for this interview"
                                                        >
                                                            Fill Insights
                                                        </button>
                                                    ) : (
                                                        <button className="btn btn-sm btn-primary" onClick={() => window.dispatchEvent(new CustomEvent('jobpilot:navigate', { detail: 'interview' }))} style={{ marginTop: '2px', padding: '2px 8px', fontSize: '0.76rem' }}>Get Ready</button>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        ) : (
                            <div style={{ textAlign: 'center', padding: '2rem 0', color: '#888', fontSize: '0.88rem' }}>
                                <p style={{ margin: 0 }}>No upcoming interviews scheduled.</p>
                            </div>
                        )}
                    </div>
                </div>
            </div>

            <div className="dashboard-bottom-grid">
                {/* Role Suggestions (RSS Feeds) */}
                <div className="card dashboard-bottom-card dashboard-roles-card" data-tour="dashboard-roles">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.45rem', flexShrink: 0 }}>
                        <h2 style={{ fontSize: '1.05rem', color: '#333', margin: 0, display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#0f6e56" strokeWidth="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon></svg>
                            Role Suggestions
                            {!searchConfigLoading && !isSearchConfigured && (
                                <SetupGateIndicator
                                    type="search"
                                    interactive
                                    size={14}
                                    placement="bottom"
                                    tooltip="Add company career sites or RSS feeds in Auto Search → Configure to automatically surface fresh role suggestions here."
                                    ariaLabel="Job search sources not configured. Open Auto Search settings."
                                    onClick={handleNavigateToSearchConfig}
                                />
                            )}
                        </h2>
                        {mergedJobs.length > 0 && (
                            <span className="count-badge" style={{ backgroundColor: '#e6f4f1', color: '#0f6e56' }}>
                                {mergedJobs.length} New
                            </span>
                        )}
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.6rem', gap: '0.5rem', flexWrap: 'wrap', flexShrink: 0 }}>
                        <p style={{ color: '#888', fontSize: '0.82rem', margin: 0 }}>
                            Fresh opportunities via Google Alerts &amp; Career Site Scraping.
                        </p>

                        {mergedJobs.filter(j => j.source === 'scraper').length > 0 && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                                {selectedJobs.length > 0 && (
                                    <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                                        <span style={{ fontSize: '0.78rem', color: '#0f6e56', fontWeight: 500 }}>{selectedJobs.length} selected</span>
                                        <button className="btn btn-sm" onClick={handleBulkStar} style={{ color: '#0f6e56', padding: '0.15rem 0.4rem', display: 'inline-flex', alignItems: 'center', gap: '4px' }}><StarIcon size={13} /> Star</button>
                                        <button className="btn btn-sm" onClick={handleBulkSeen} style={{ color: '#0f6e56', padding: '0.15rem 0.4rem', display: 'inline-flex', alignItems: 'center', gap: '4px' }}><EyeIcon size={13} /> Seen</button>
                                        <button className="btn btn-sm" onClick={handleBulkRemove} style={{ color: 'var(--danger-c)', padding: '0.15rem 0.4rem' }}>✕ Remove</button>
                                    </div>
                                )}
                                <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8rem', cursor: 'pointer', color: '#555' }}>
                                    <input
                                        type="checkbox"
                                        onChange={handleSelectAllScraped}
                                        checked={selectedJobs.length > 0 && selectedJobs.length === mergedJobs.filter(j => j.source === 'scraper').length}
                                    />
                                    Select All Scraped
                                </label>
                            </div>
                        )}
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }} className="dashboard-card-scroll custom-scrollbar">
                        {rssLoading || scrapedJobsLoading ? (
                            <div className="section-inline-loader">
                                <InlineSpinner size="sm" tone="green" label="Loading suggestions" />
                                <span>Loading suggestions…</span>
                            </div>
                        ) : mergedJobs.length === 0 ? (
                            !searchConfigLoading && !isSearchConfigured ? (
                                <div className="integration-setup-banner integration-setup-banner--centered" data-testid="search-sources-setup-callout">
                                    <SetupGateIndicator
                                        type="search"
                                        size={16}
                                        tooltip="Add career sites or RSS feeds in Auto Search to enable automated role suggestions."
                                    />
                                    <div style={{ fontWeight: 600, color: '#78350f' }}>
                                        Job search sources not configured
                                    </div>
                                    <div style={{ fontSize: '0.82rem', color: '#92400e', maxWidth: '300px' }}>
                                        Add company career sites or RSS feeds in Auto Search to automatically surface fresh role suggestions here.
                                    </div>
                                    <button
                                        type="button"
                                        className="integration-setup-banner__cta"
                                        onClick={handleNavigateToSearchConfig}
                                    >
                                        Configure Auto Search →
                                    </button>
                                </div>
                            ) : (
                                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', backgroundColor: '#f9f9f9', borderRadius: '8px', padding: '2rem 1rem', height: '100%', textAlign: 'center' }}>
                                    <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#ccc" strokeWidth="2" style={{ marginBottom: '1rem' }}><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                                    <span style={{ color: '#aaa', fontSize: '0.9rem' }}>No new jobs found right now.</span>
                                    <span style={{ color: '#aaa', fontSize: '0.8rem', marginTop: '0.25rem' }}>Make sure your RSS feeds and Scraper sites are active in the Search tab.</span>
                                </div>
                            )
                        ) : (
                            mergedJobs.map(job => (
                                <div key={job.source + '-' + job.id} style={{
                                    display: 'flex', flexDirection: 'column', padding: '1rem', backgroundColor: selectedJobs.includes(job.source + '-' + job.id) ? '#f4fbf9' : '#fcfcfc', border: `1px solid ${selectedJobs.includes(job.source + '-' + job.id) ? '#0f6e56' : '#eaeaea'}`, borderRadius: '8px', transition: 'all 0.2s ease', cursor: 'pointer'
                                }}
                                    onMouseEnter={e => { e.currentTarget.style.borderColor = '#0f6e56'; e.currentTarget.style.backgroundColor = '#f4fbf9'; }}
                                    onMouseLeave={e => {
                                        if (!selectedJobs.includes(job.source + '-' + job.id)) {
                                            e.currentTarget.style.borderColor = '#eaeaea';
                                            e.currentTarget.style.backgroundColor = '#fcfcfc';
                                        }
                                    }}
                                    onClick={() => window.open(job.url, '_blank')}
                                >
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.5rem' }}>
                                        <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-start' }}>
                                            {job.source === 'scraper' && (
                                                <div
                                                    onClick={(e) => { e.stopPropagation(); toggleJobSelection(e, job.source + '-' + job.id); }}
                                                    style={{ padding: '0 8px 8px 0', cursor: 'pointer', display: 'flex', alignItems: 'flex-start' }}
                                                >
                                                    <input
                                                        type="checkbox"
                                                        checked={selectedJobs.includes(job.source + '-' + job.id)}
                                                        onChange={() => { }}
                                                        style={{ marginTop: '0.2rem', cursor: 'pointer', pointerEvents: 'none' }}
                                                    />
                                                </div>
                                            )}
                                            <div style={{ fontWeight: 600, color: '#1a1a1a', fontSize: '0.95rem', lineHeight: '1.3' }}>{job.title}</div>
                                        </div>
                                        {job.source === 'scraper' ? (
                                            <span style={{ fontSize: '0.7rem', padding: '2px 6px', backgroundColor: '#e6f4f1', color: '#0f6e56', borderRadius: '4px', whiteSpace: 'nowrap', marginLeft: '0.5rem' }}>
                                                Scraped
                                            </span>
                                        ) : job.category ? (
                                            <span style={{ fontSize: '0.7rem', padding: '2px 6px', backgroundColor: '#e2e8f0', color: '#4a5568', borderRadius: '4px', whiteSpace: 'nowrap', marginLeft: '0.5rem' }}>
                                                {job.category}
                                            </span>
                                        ) : null}
                                    </div>
                                    <div style={{ fontSize: '0.85rem', color: '#555', marginBottom: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                        {job.company && <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}><BuildingIcon size={13} /> {stripEmojis(job.company)}</span>}
                                    </div>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 'auto', paddingTop: '0.5rem', borderTop: '1px dashed #eaeaea' }}>
                                        <div style={{ fontSize: '0.75rem', color: '#888' }}>
                                            {timeAgo(job.published_at || job.created_at)}
                                        </div>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                            {job.source === 'scraper' ? (
                                                <>
                                                    <button
                                                        onClick={(e) => { e.stopPropagation(); toggleBookmark(job.id, job.bookmarked); }}
                                                        style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '0 4px', display: 'flex', alignItems: 'center' }}
                                                        title="Bookmark"
                                                    >
                                                        <svg width="18" height="18" viewBox="0 0 24 24" fill={job.bookmarked ? '#eab308' : 'none'} stroke={job.bookmarked ? '#eab308' : '#888'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                            <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon>
                                                        </svg>
                                                    </button>
                                                    <button
                                                        onClick={(e) => { e.stopPropagation(); markAsSeen(job.id); }}
                                                        style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '0 4px', display: 'inline-flex', alignItems: 'center', color: '#64748b' }}
                                                        title="Mark as Seen"
                                                        aria-label="Mark as Seen"
                                                    >
                                                        <EyeIcon size={16} />
                                                    </button>
                                                    <button
                                                        onClick={(e) => { e.stopPropagation(); removeJob(job.id); }}
                                                        style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '0 4px', fontSize: '1rem', opacity: 0.6, color: 'var(--danger-c)' }}
                                                        title="Dismiss (don't show again)"
                                                        aria-label="Dismiss suggestion"
                                                    >
                                                        ✕
                                                    </button>
                                                </>
                                            ) : (
                                                <>
                                                    <button
                                                        onClick={(e) => { e.stopPropagation(); markRssJobSeen?.(job.id); }}
                                                        style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '0 4px', display: 'inline-flex', alignItems: 'center', color: '#64748b' }}
                                                        title="Mark as Seen"
                                                        aria-label="Mark as Seen"
                                                    >
                                                        <EyeIcon size={16} />
                                                    </button>
                                                    <button
                                                        onClick={(e) => { e.stopPropagation(); dismissRssJob?.(job.id); }}
                                                        style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '0 4px', fontSize: '1rem', opacity: 0.6, color: 'var(--danger-c)' }}
                                                        title="Dismiss (don't show again)"
                                                        aria-label="Dismiss suggestion"
                                                    >
                                                        ✕
                                                    </button>
                                                </>
                                            )}
                                            <a href={job.url} target="_blank" rel="noreferrer" style={{ fontSize: '0.8rem', color: '#0f6e56', fontWeight: 500, textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '0.25rem', marginLeft: '0.5rem' }} onClick={e => e.stopPropagation()}>
                                                Apply <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path><polyline points="15 3 21 3 21 9"></polyline><line x1="10" y1="14" x2="21" y2="3"></line></svg>
                                            </a>
                                        </div>
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                </div>

                {/* Fast Mail Creation (desktop inline card; on mobile accessible via '+' FAB modal) */}
                <QuickMessageSender
                    variant="card"
                    emailComposer={emailComposer}
                    setEmailComposer={setEmailComposer}
                    applications={applications}
                    isComposing={isComposing}
                    messageHistory={messageHistory}
                    onOpenHistory={handleOpenMessageHistory}
                    onGenerate={handleGenerateMessage}
                    needsMailAiSetup={needsMailAiSetup}
                    isMailBlocked={isMailBlocked}
                    mailAi={mailAi}
                    activeMailProvider={activeMailProvider}
                    activeMailHealth={activeMailHealth}
                    messageAiError={messageAiError}
                    setMessageAiError={setMessageAiError}
                    settings={settings}
                    settingsLoading={settingsLoading}
                    saveAiRouting={saveAiRouting}
                    addToast={addToast}
                />
            </div>

            <QuickMessageSender
                variant="modal"
                isOpen={isQuickMessageModalOpen}
                onClose={() => setIsQuickMessageModalOpen(false)}
                emailComposer={emailComposer}
                setEmailComposer={setEmailComposer}
                applications={applications}
                isComposing={isComposing}
                messageHistory={messageHistory}
                onOpenHistory={handleOpenMessageHistory}
                onGenerate={handleGenerateMessage}
                needsMailAiSetup={needsMailAiSetup}
                isMailBlocked={isMailBlocked}
                mailAi={mailAi}
                activeMailProvider={activeMailProvider}
                activeMailHealth={activeMailHealth}
                messageAiError={messageAiError}
                setMessageAiError={setMessageAiError}
                settings={settings}
                settingsLoading={settingsLoading}
                saveAiRouting={saveAiRouting}
                addToast={addToast}
            />

            <GeneratedMessageModal
                isOpen={isMessageModalOpen}
                onClose={() => setIsMessageModalOpen(false)}
                messages={messageHistory}
                activeId={activeMessageId}
                onSelectId={setActiveMessageId}
                onUpdateMessage={handleUpdateCachedMessage}
                onClearHistory={handleClearMessageHistory}
                onCopied={() => addToast('Message copied to clipboard!', 'success')}
            />

            {/* Add Event Modal */}
            {isEventModalOpen && (
                <ModalPortal>
                    <div className="modal-overlay" onClick={() => setIsEventModalOpen(false)}>
                        <div className="modal" onClick={e => e.stopPropagation()}>
                            <div className="modal-header">
                                <h2>Add Event</h2>
                                <button className="modal-close" onClick={() => setIsEventModalOpen(false)}>✕</button>
                            </div>
                            <form onSubmit={handleEventSubmit} noValidate>
                                <div className="modal-body">
                                    <div className="modal-section">
                                        <label>Event Title *</label>
                                        <input
                                            className={`field-input${eventFormErrors.title ? ' field-input--error' : ''}`}
                                            aria-invalid={Boolean(eventFormErrors.title)}
                                            required
                                            value={eventForm.title}
                                            onChange={e => {
                                                setEventForm({ ...eventForm, title: e.target.value });
                                                if (eventFormErrors.title) setEventFormErrors(prev => ({ ...prev, title: null }));
                                            }}
                                        />
                                        {eventFormErrors.title && <div role="alert" className="field-error-msg">{eventFormErrors.title}</div>}
                                    </div>
                                    <div className="modal-section">
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                                            <label style={{ margin: 0 }}>Date {eventForm.allDay ? '' : '& Time'} *</label>
                                            <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.85rem', color: '#555', cursor: 'pointer', fontWeight: 'normal' }}>
                                                <div
                                                    onClick={() => setEventForm(prev => ({ ...prev, allDay: !prev.allDay, time: '' }))}
                                                    style={{
                                                        width: '36px', height: '20px', borderRadius: '999px', position: 'relative', cursor: 'pointer',
                                                        backgroundColor: eventForm.allDay ? '#0f6e56' : '#ccc',
                                                        transition: 'background-color 0.2s ease'
                                                    }}
                                                >
                                                    <div style={{
                                                        position: 'absolute', top: '2px',
                                                        left: eventForm.allDay ? '18px' : '2px',
                                                        width: '16px', height: '16px', borderRadius: '50%',
                                                        backgroundColor: '#fff',
                                                        transition: 'left 0.2s ease',
                                                        boxShadow: '0 1px 3px rgba(0,0,0,0.2)'
                                                    }} />
                                                </div>
                                                All Day
                                            </label>
                                        </div>
                                        {eventForm.allDay ? (
                                            <LocalizedDateInput
                                                id="event-date"
                                                value={eventForm.date}
                                                onChange={val => {
                                                    setEventForm({ ...eventForm, date: val });
                                                    if (eventFormErrors.date) setEventFormErrors(prev => ({ ...prev, date: null }));
                                                }}
                                                timezone={settings?.timezone}
                                                ariaLabel="Event Date"
                                                required
                                            />
                                        ) : (
                                            <div style={{ display: 'flex', gap: '0.75rem' }}>
                                                <LocalizedDateInput
                                                    id="event-date"
                                                    value={eventForm.date}
                                                    onChange={val => {
                                                        setEventForm({ ...eventForm, date: val });
                                                        if (eventFormErrors.date) setEventFormErrors(prev => ({ ...prev, date: null }));
                                                    }}
                                                    timezone={settings?.timezone}
                                                    ariaLabel="Event Date"
                                                    required
                                                    style={{ flex: 1 }}
                                                />
                                                <input
                                                    type="text"
                                                    inputMode="numeric"
                                                    list="dashboard-time-slots"
                                                    className={`field-input${eventFormErrors.time ? ' field-input--error' : ''}`}
                                                    aria-invalid={Boolean(eventFormErrors.time)}
                                                    value={eventForm.time}
                                                    onChange={e => {
                                                        setEventForm({ ...eventForm, time: e.target.value });
                                                        if (eventFormErrors.time) setEventFormErrors(prev => ({ ...prev, time: null }));
                                                    }}
                                                    pattern="^([01]?\d|2[0-3]):[0-5]\d$"
                                                    title="Enter time in 24-hour HH:mm format (e.g. 14:30)"
                                                    style={{ flex: 1 }}
                                                    placeholder="HH:mm (optional)"
                                                    dir="ltr"
                                                />
                                            </div>
                                        )}
                                        {(eventFormErrors.date || eventFormErrors.time) && (
                                            <div role="alert" className="field-error-msg">{eventFormErrors.date || eventFormErrors.time}</div>
                                        )}
                                    </div>
                                    <div className="modal-section">
                                        <label>Details</label>
                                        <textarea className="textarea" value={eventForm.details} onChange={e => setEventForm({ ...eventForm, details: e.target.value })}></textarea>
                                    </div>
                                </div>
                                <div className="modal-footer">
                                    <button type="button" className="btn" onClick={() => setIsEventModalOpen(false)}>Cancel</button>
                                    <button type="submit" className="btn btn-primary">Save Event</button>
                                </div>
                            </form>
                        </div>
                    </div>
                </ModalPortal>
            )}

            {/* Add Interview Modal */}
            {isInterviewModalOpen && (
                <ModalPortal>
                    <div className="modal-overlay" onClick={() => setIsInterviewModalOpen(false)}>
                        <div className="modal modal--wide" onClick={e => e.stopPropagation()}>
                            <div className="modal-header">
                                <h2>Schedule Interview</h2>
                                <button className="modal-close" onClick={() => setIsInterviewModalOpen(false)}>✕</button>
                            </div>
                            <form onSubmit={handleInterviewSubmit} noValidate>
                                <div className="modal-body">
                                    <div className="modal-grid-2">
                                        <div className="modal-col">
                                            <div className="modal-section">
                                                <label>Interview Title *</label>
                                                <input
                                                    className={`field-input${interviewFormErrors.title ? ' field-input--error' : ''}`}
                                                    aria-invalid={Boolean(interviewFormErrors.title)}
                                                    required
                                                    value={interviewForm.title}
                                                    onChange={e => {
                                                        setInterviewForm({ ...interviewForm, title: e.target.value });
                                                        if (interviewFormErrors.title) setInterviewFormErrors(prev => ({ ...prev, title: null }));
                                                    }}
                                                    placeholder="e.g. First Round Technical"
                                                />
                                                {interviewFormErrors.title && <div role="alert" className="field-error-msg">{interviewFormErrors.title}</div>}
                                            </div>
                                            <div className="modal-section">
                                                <label>Company *</label>
                                                <input
                                                    className={`field-input${interviewFormErrors.company ? ' field-input--error' : ''}`}
                                                    aria-invalid={Boolean(interviewFormErrors.company)}
                                                    required
                                                    value={interviewForm.company}
                                                    onChange={e => {
                                                        setInterviewForm({ ...interviewForm, company: e.target.value });
                                                        if (interviewFormErrors.company) setInterviewFormErrors(prev => ({ ...prev, company: null }));
                                                    }}
                                                />
                                                {interviewFormErrors.company && <div role="alert" className="field-error-msg">{interviewFormErrors.company}</div>}
                                            </div>
                                            <div className="modal-section">
                                                <label htmlFor="interview-date">Date &amp; Time *</label>
                                                <div style={{ display: 'flex', gap: '0.5rem' }}>
                                                    <LocalizedDateInput
                                                        id="interview-date"
                                                        value={interviewForm.date}
                                                        onChange={val => {
                                                            setInterviewForm({ ...interviewForm, date: val });
                                                            if (interviewFormErrors.date) setInterviewFormErrors(prev => ({ ...prev, date: null }));
                                                        }}
                                                        timezone={settings?.timezone}
                                                        ariaLabel="Interview Date"
                                                        required
                                                        style={{ flex: 1.3 }}
                                                    />
                                                    <input
                                                        id="interview-time"
                                                        type="text"
                                                        inputMode="numeric"
                                                        list="dashboard-time-slots"
                                                        className={`field-input${interviewFormErrors.time ? ' field-input--error' : ''}`}
                                                        aria-invalid={Boolean(interviewFormErrors.time)}
                                                        required
                                                        value={interviewForm.time}
                                                        onChange={e => {
                                                            setInterviewForm({ ...interviewForm, time: e.target.value });
                                                            if (interviewFormErrors.time) setInterviewFormErrors(prev => ({ ...prev, time: null }));
                                                        }}
                                                        pattern="^([01]?\d|2[0-3]):[0-5]\d$"
                                                        title="Enter time in 24-hour HH:mm format (e.g. 14:30)"
                                                        placeholder="HH:mm"
                                                        aria-label="Interview Time"
                                                        style={{ flex: 0.7 }}
                                                        dir="ltr"
                                                    />
                                                </div>
                                                {(interviewFormErrors.date || interviewFormErrors.time) && (
                                                    <div role="alert" className="field-error-msg">{interviewFormErrors.date || interviewFormErrors.time}</div>
                                                )}
                                            </div>
                                        </div>
                                        <div className="modal-col">
                                            <div className="modal-section">
                                                <label>Type</label>
                                                <select className="field-input" value={interviewForm.type} onChange={e => setInterviewForm({ ...interviewForm, type: e.target.value })}>
                                                    <option value="phone">Phone Screen</option>
                                                    <option value="technical">Technical</option>
                                                    <option value="behavioral">Behavioral</option>
                                                    <option value="onsite">On-site</option>
                                                </select>
                                            </div>
                                            <div className="modal-section">
                                                <label>Interviewers <span style={{ opacity: 0.55, fontWeight: 400 }}>(optional, comma separated)</span></label>
                                                <input className="field-input" value={interviewForm.interviewers} onChange={e => setInterviewForm({ ...interviewForm, interviewers: e.target.value })} placeholder="e.g. John Doe, Jane Smith" />
                                            </div>
                                            <div className="modal-section">
                                                <label>Link to Application <span style={{ opacity: 0.55, fontWeight: 400 }}>(optional)</span></label>
                                                <input
                                                    type="text"
                                                    list="add-interview-app-list"
                                                    placeholder="Search application..."
                                                    className="field-input"
                                                    value={interviewForm.application_search || ''}
                                                    onChange={(e) => {
                                                        const val = e.target.value;
                                                        const selected = applications.find(a => `${a.COMPANY} - ${a.ROLE_ID}` === val);
                                                        setInterviewForm({
                                                            ...interviewForm,
                                                            application_search: val,
                                                            application_id: selected ? selected.id : '',
                                                            company: selected ? selected.COMPANY : interviewForm.company
                                                        });
                                                    }}
                                                />
                                                <datalist id="add-interview-app-list">
                                                    {applications.map(app => (
                                                        <option key={app.id} value={`${app.COMPANY} - ${app.ROLE_ID}`} />
                                                    ))}
                                                </datalist>
                                            </div>
                                        </div>
                                    </div>
                                    <div className="modal-section" style={{ marginTop: '10px' }}>
                                        <label>Details <span style={{ opacity: 0.55, fontWeight: 400 }}>(optional)</span></label>
                                        <textarea className="textarea" style={{ minHeight: '64px' }} value={interviewForm.details} onChange={e => setInterviewForm({ ...interviewForm, details: e.target.value })}></textarea>
                                    </div>
                                </div>
                                <div className="modal-footer">
                                    <button type="button" className="btn" onClick={() => setIsInterviewModalOpen(false)}>Cancel</button>
                                    <button type="submit" className="btn btn-primary">Save Interview</button>
                                </div>
                            </form>
                        </div>
                    </div>
                </ModalPortal>
            )}
            {/* Mobile Speed-Dial FAB (Option B) */}
            <ModalPortal>
                {isMobileFabOpen && (
                    <div
                        className="dashboard-fab-backdrop"
                        onClick={() => setIsMobileFabOpen(false)}
                        aria-hidden="true"
                    />
                )}
                <div className="dashboard-fab-wrap">
                    {isMobileFabOpen && (
                        <div className="dashboard-fab-menu" role="menu" aria-label="Quick create menu">
                            <button
                                type="button"
                                role="menuitem"
                                className="dashboard-fab-action dashboard-fab-action--message"
                                onClick={handleQuickOpenMessageModal}
                            >
                                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                    <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
                                    <polyline points="22,6 12,13 2,6" />
                                </svg>
                                <span>Quick Message</span>
                            </button>
                            <button
                                type="button"
                                role="menuitem"
                                className="dashboard-fab-action dashboard-fab-action--contact"
                                onClick={handleQuickNewContact}
                            >
                                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                    <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                                    <circle cx="8.5" cy="7" r="4" />
                                    <line x1="20" y1="8" x2="20" y2="14" />
                                    <line x1="23" y1="11" x2="17" y2="11" />
                                </svg>
                                <span>New Contact</span>
                            </button>
                            <button
                                type="button"
                                role="menuitem"
                                className="dashboard-fab-action dashboard-fab-action--app"
                                onClick={handleQuickNewApplication}
                            >
                                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                    <rect x="2" y="7" width="20" height="14" rx="2" ry="2" />
                                    <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
                                </svg>
                                <span>New Application</span>
                            </button>
                        </div>
                    )}
                    <button
                        type="button"
                        className={`dashboard-fab-trigger${isMobileFabOpen ? ' is-open' : ''}`}
                        aria-label="Quick actions"
                        aria-expanded={isMobileFabOpen}
                        onClick={() => setIsMobileFabOpen((v) => !v)}
                    >
                        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <line x1="12" y1="5" x2="12" y2="19" />
                            <line x1="5" y1="12" x2="19" y2="12" />
                        </svg>
                    </button>
                </div>
            </ModalPortal>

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

            {linkingEvent && (
                <LinkEventToApplicationModal
                    event={linkingEvent}
                    applications={applications}
                    appsLoading={appsLoading}
                    timezone={settings?.timezone}
                    isSubmitting={isMutatingEvent}
                    onConfirm={handleConfirmLinkApplication}
                    onClose={() => setLinkingEvent(null)}
                />
            )}

            <datalist id="dashboard-time-slots">
                {TIME_SLOTS_24H.map((slot) => (
                    <option key={slot} value={slot} />
                ))}
            </datalist>
        </div>
    );
};

export default DashboardPage;
