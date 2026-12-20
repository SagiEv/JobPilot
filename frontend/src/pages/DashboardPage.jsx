import { useToast } from '../components/ToastProvider';
import React, { useState, useMemo, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useApplications } from '../hooks/useApplications';
import { useDailyStats } from '../hooks/useDailyStats';
import { useEvents } from '../hooks/useEvents';
import { useNotifications } from '../hooks/useNotifications';
import { useRss } from '../hooks/useRss';
import { useScrapedJobs } from '../hooks/useScrapedJobs';
import apiClient from '../services/apiClient';
import ProviderBadge from '../components/ProviderBadge';
import InlineSpinner from '../components/InlineSpinner';
import ConflictModal from '../components/ConflictModal';
import ApplicationSearchPicker from '../components/ApplicationSearchPicker';
import LocalizedDateInput from '../components/LocalizedDateInput';
import ApplicationDetailPage from './ApplicationDetailPage';
import { useSettings } from '../hooks/useSettings';
import {
    formatDate,
    formatTimeInTimezone,
    getTodayInTimezone,
    toDateStringInTimezone,
    zonedDateTimeToIso,
    isActiveStatus,
} from '../utils/helpers';
import { normalizeMultilineText } from '../utils/textNormalizer';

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
    const { settings } = useSettings();
    const {
        applications,
        loading: appsLoading,
        updateApplication,
        conflict,
        handleConflictResolution,
        dismissedGhostings,
        dismissGhosting
    } = useApplications();
    const { data: dailyStats, isLoading: dailyStatsLoading } = useDailyStats();
    const { events, loading: eventsLoading, addEvent } = useEvents();
    const { jobs: rssJobs, jobsLoading: rssLoading } = useRss();
    const { scrapedJobs, loading: scrapedJobsLoading, toggleBookmark, markAsSeen, removeJob } = useScrapedJobs();

    const mergedJobs = useMemo(() => {
        const rss = (rssJobs || []).map(job => ({ ...job, source: 'rss' }));
        const scraped = (scrapedJobs || []).filter(job => !job.seen).map(job => ({ ...job, source: 'scraper' }));
        return [...rss, ...scraped].sort((a, b) => {
            const dateA = new Date(a.published_at || a.created_at).getTime();
            const dateB = new Date(b.published_at || b.created_at).getTime();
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
    const { notifications, isLoading: notifLoading, markAllRead, markRead, revertNotification, unrevertNotification } = useNotifications();
    // Calendar state
    const [currentDate, setCurrentDate] = useState(new Date());
    const [hoveredDay, setHoveredDay] = useState(null);
    const [pinnedDay, setPinnedDay] = useState(null);
    const [popoverLayout, setPopoverLayout] = useState({
        top: 12,
        left: 12,
        maxHeight: 340,
        placement: 'top',
        arrowLeft: 24
    });
    const calendarRef = useRef(null);
    const popoverRef = useRef(null);
    const dayCellRefs = useRef({});
    const hoverCloseTimerRef = useRef(null);
    const [now, setNow] = useState(() => new Date());

    const activePopoverDate = pinnedDay || hoveredDay;

    const clearHoverCloseTimer = useCallback(() => {
        if (hoverCloseTimerRef.current) {
            clearTimeout(hoverCloseTimerRef.current);
            hoverCloseTimerRef.current = null;
        }
    }, []);

    const scheduleHoverClose = useCallback((dateStr) => {
        clearHoverCloseTimer();
        hoverCloseTimerRef.current = setTimeout(() => {
            setHoveredDay((prev) => (prev === dateStr ? null : prev));
        }, 150);
    }, [clearHoverCloseTimer]);

    const closeCalendarPopover = useCallback(() => {
        clearHoverCloseTimer();
        setPinnedDay(null);
        setHoveredDay(null);
    }, [clearHoverCloseTimer]);

    useEffect(() => () => clearHoverCloseTimer(), [clearHoverCloseTimer]);

    useEffect(() => {
        if (!pinnedDay) return;
        const handleClickOutside = (e) => {
            const inCalendar = calendarRef.current && calendarRef.current.contains(e.target);
            const inPopover = popoverRef.current && popoverRef.current.contains(e.target);
            if (!inCalendar && !inPopover) {
                closeCalendarPopover();
            }
        };
        const handleKeyDown = (e) => {
            if (e.key === 'Escape') {
                closeCalendarPopover();
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [pinnedDay, closeCalendarPopover]);

    const updatePopoverPosition = useCallback(() => {
        if (!activePopoverDate) return;
        const anchorEl = dayCellRefs.current[activePopoverDate];
        const popoverEl = popoverRef.current;
        if (!anchorEl || !popoverEl) return;

        const VIEWPORT_MARGIN = 12;
        const GAP = 10;
        const DEFAULT_MAX_HEIGHT = 340;
        const rect = anchorEl.getBoundingClientRect();
        const vw = window.innerWidth || 1024;
        const vh = window.innerHeight || 768;

        const dialogEl = popoverEl.querySelector('[role="dialog"]') || popoverEl;
        const popWidth = Math.min(340, Math.max(260, dialogEl.offsetWidth || 300));
        const contentHeight = dialogEl.scrollHeight || dialogEl.offsetHeight || 200;
        const desiredHeight = Math.min(DEFAULT_MAX_HEIGHT, contentHeight);

        const spaceAbove = rect.top - VIEWPORT_MARGIN - GAP;
        const spaceBelow = vh - rect.bottom - VIEWPORT_MARGIN - GAP;

        let placement;
        let maxHeight;
        let top;

        if (spaceAbove >= desiredHeight) {
            placement = 'top';
            maxHeight = Math.min(DEFAULT_MAX_HEIGHT, Math.max(120, spaceAbove));
            const renderedHeight = Math.min(contentHeight, maxHeight);
            top = Math.max(VIEWPORT_MARGIN, rect.top - GAP - renderedHeight);
        } else if (spaceBelow >= desiredHeight || spaceBelow >= spaceAbove) {
            placement = 'bottom';
            maxHeight = Math.min(DEFAULT_MAX_HEIGHT, Math.max(120, spaceBelow));
            top = Math.min(vh - VIEWPORT_MARGIN - Math.min(contentHeight, maxHeight), rect.bottom + GAP);
            top = Math.max(VIEWPORT_MARGIN, top);
        } else {
            placement = 'top';
            maxHeight = Math.max(120, spaceAbove);
            const renderedHeight = Math.min(contentHeight, maxHeight);
            top = Math.max(VIEWPORT_MARGIN, rect.top - GAP - renderedHeight);
        }

        const anchorCenterX = rect.left + rect.width / 2;
        const rawLeft = anchorCenterX - popWidth / 2;
        const left = Math.max(VIEWPORT_MARGIN, Math.min(rawLeft, vw - popWidth - VIEWPORT_MARGIN));
        const arrowLeft = Math.max(16, Math.min(anchorCenterX - left, popWidth - 16));

        setPopoverLayout({ top, left, maxHeight, placement, arrowLeft });
    }, [activePopoverDate]);

    useLayoutEffect(() => {
        if (!activePopoverDate) return;
        updatePopoverPosition();
        const handleReposition = () => updatePopoverPosition();
        window.addEventListener('resize', handleReposition);
        window.addEventListener('scroll', handleReposition, true);
        return () => {
            window.removeEventListener('resize', handleReposition);
            window.removeEventListener('scroll', handleReposition, true);
        };
    }, [activePopoverDate, updatePopoverPosition, events]);

    useEffect(() => {
        const timerId = setInterval(() => setNow(new Date()), 30000);
        return () => clearInterval(timerId);
    }, []);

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
    const [composedMessage, setComposedMessage] = useState('');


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
        try {
            const res = await unrevertNotification(notifId);
            const restored = res.restoredStatus || 'previous status';
            addToast(`Revert undone. Status restored to ${restored}.`, 'success');
        } catch (err) {
            console.error(err);
            const errMsg = err.response?.data?.message || err.message || 'Failed to undo revert';
            addToast(errMsg, 'error');
        }
    };

    const handleFalseAlarm = async (update) => {
        try {
            const res = await revertNotification(update.id);
            const prevStatus = res.previousStatus || 'previous status';
            const toastId = Date.now();

            addToast(
                <span style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <span>Status reverted to <strong>{prevStatus}</strong>.</span>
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
            const errMsg = err.response?.data?.message || err.message || 'Failed to revert status';
            addToast(errMsg, 'error');
        }
    };

    // Calendar logic
    const daysInMonth = new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 0).getDate();
    const firstDayOfMonth = new Date(currentDate.getFullYear(), currentDate.getMonth(), 1).getDay();
    const prevMonth = () => setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1));
    const nextMonth = () => setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1));
    const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

    // Filter events
    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);
    const upcomingInterviews = (events || [])
        .filter(e => e.type === 'interview' && new Date(e.date) >= startOfToday)
        .sort((a, b) => new Date(a.date) - new Date(b.date));

    const handleEventSubmit = async (e) => {
        e.preventDefault();
        // Combine date + time in the user's configured timezone into a canonical UTC ISO string
        const finalDate = zonedDateTimeToIso(
            eventForm.date,
            eventForm.allDay ? '' : eventForm.time,
            settings?.timezone
        );

        await addEvent({
            ...eventForm,
            details: normalizeMultilineText(eventForm.details),
            date: finalDate,
            allDay: eventForm.allDay,
        });
        setIsEventModalOpen(false);
        setEventForm({ title: '', date: '', time: '', allDay: false, type: 'generic', details: '' });
    };

    const handleInterviewSubmit = async (e) => {
        e.preventDefault();
        // Parse comma-separated interviewers into array
        const parsedInterviewers = interviewForm.interviewers
            .split(',')
            .map(i => i.trim())
            .filter(i => i);
            
        // Convert date + time in the user's configured timezone to UTC ISO string
        const finalDate = zonedDateTimeToIso(
            interviewForm.date,
            interviewForm.time,
            settings?.timezone
        );

        const { application_search, time, ...payload } = interviewForm;

        await addEvent({
            ...payload,
            details: normalizeMultilineText(interviewForm.details),
            date: finalDate,
            type: 'interview',
            interviewers: parsedInterviewers,
            application_id: interviewForm.application_id ? parseInt(interviewForm.application_id) : null
        });
        setIsInterviewModalOpen(false);
        setInterviewForm({ title: '', company: '', date: '', time: '', type: 'phone', details: '', interviewers: '', application_id: '', application_search: '' });
    };



    const handleGenerateMessage = async () => {
        if(!emailComposer.jobLink && !emailComposer.description) {
            addToast("Please provide a job link or description.", 'warn');
            return;
        }
        setIsComposing(true);
        setComposedMessage('');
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
            if(emailComposer.cvFile) formData.append('cvFile', emailComposer.cvFile);

            const res = await apiClient.post('/api/messages/generate', formData, {
                headers: { 'Content-Type': 'multipart/form-data' }
            });
            setComposedMessage(res.data.message);
        } catch(err) {
            console.error(err);
            const serverError = err.response?.data?.message || err.response?.data?.detail || err.response?.data?.error || err.message;
            addToast(`Failed to generate message: ${serverError}`, 'error');
        } finally {
            setIsComposing(false);
        }
    };

    const selectedQuickApp = viewingAppId ? (applications || []).find(a => a.id === viewingAppId) : null;
    if (viewingAppId && selectedQuickApp) {
        return (
            <>
                <ApplicationDetailPage
                    app={selectedQuickApp}
                    onBack={() => setViewingAppId(null)}
                    onUpdate={updateApplication}
                    dismissedGhostings={dismissedGhostings}
                    dismissGhosting={dismissGhosting}
                    backLabel="Back to Dashboard"
                />
                {conflict && <ConflictModal conflict={conflict} onResolve={handleConflictResolution} />}
            </>
        );
    }

    return (
        <div className="section dashboard-page" style={{ padding: '2rem', display: 'flex', flexDirection: 'column', gap: '2rem' }}>
            <div className="dashboard-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1.5rem', flexWrap: 'wrap' }}>
                <div className="desktop-only">
                    <h1 style={{ fontSize: '2rem', fontWeight: 600, color: '#1a1a1a', margin: 0 }}>Welcome back, Job Hunter!</h1>
                    <p style={{ color: '#666', marginTop: '0.5rem', marginBottom: 0 }}>Here is your career command center overview.</p>
                </div>

                {/* Quick Application Search */}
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

                <div className="dashboard-daily-stats" style={{ display: 'flex', gap: '1.5rem', backgroundColor: '#fff', padding: '1rem', borderRadius: '12px', boxShadow: '0 4px 15px rgba(0,0,0,0.05)' }}>
                    <div className="dashboard-daily-stat" style={{ textAlign: 'center' }}>
                        <div className="dashboard-daily-stat-val" style={{ color: '#0f6e56' }}>
                            {dailyStatsLoading ? (
                                <InlineSpinner size="sm" tone="green" label="Loading applied today" />
                            ) : (
                                stats.appliedToday
                            )}
                        </div>
                        <div style={{ fontSize: '0.85rem', color: '#666' }}>Applied Today</div>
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
                        <div style={{ fontSize: '0.85rem', color: '#666' }}>Rejected Today</div>
                    </div>
                </div>
            </div>

            <div className="dashboard-top-grid">
                {/* Notifications & Recent Updates */}
                <div className="card" style={{ padding: '1.5rem', borderRadius: '12px', boxShadow: '0 4px 20px rgba(0,0,0,0.05)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', marginBottom: '1rem' }}>
                        <h2 style={{ fontSize: '1.25rem', margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path><path d="M13.73 21a2 2 0 0 1-3.46 0"></path></svg>
                            Notifications & Updates
                        </h2>
                        {notifications.length > 0 && (
                            <button type="button" className="btn btn-sm" style={{ color: '#0f6e56', whiteSpace: 'nowrap' }} onClick={() => markAllRead()}>
                                Mark all as read
                            </button>
                        )}
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', maxHeight: '260px', overflowY: 'auto', paddingRight: '0.5rem' }} className="custom-scrollbar">
                        {notifications.length === 0 ? (
                            <div style={{ textAlign: 'center', padding: '2rem 0', color: '#888', fontSize: '0.9rem' }}>
                                {notifLoading ? <InlineSpinner size="sm" tone="green" label="Loading notifications" /> : 'No notifications yet. Email sync updates will appear here.'}
                            </div>
                        ) : notifications.map(update => {
                            const isRevertible = update.application_id && (update.type === 'email_sync' || update.body?.includes('Status updated to'));
                            const isReverted = Boolean(update.reverted || update.metadata?.reverted || update.title?.startsWith('[Reverted]'));

                            return (
                                <div key={update.id} onClick={() => { if (!update.read) markRead(update.id); }} style={{
                                    display: 'flex', gap: '1rem', padding: '1rem',
                                    backgroundColor: update.read ? '#f8f9fa' : '#f0fdf4',
                                    borderRadius: '8px',
                                    borderLeft: `4px solid ${isReverted ? '#94a3b8' : update.read ? '#ccc' : '#0f6e56'}`,
                                    transition: 'background 0.2s',
                                    cursor: update.read ? 'default' : 'pointer',
                                    alignItems: 'flex-start'
                                }}>
                                    <div style={{ flex: 1 }}>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
                                            <div style={{ fontSize: '0.95rem', fontWeight: update.read ? 400 : 600, color: '#333', lineHeight: '1.4' }}>
                                                {update.title}
                                            </div>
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
                                                        ✓ Reverted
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
                                                        title="Discard status change and revert to previous status"
                                                    >
                                                        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                                            <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                                                            <path d="M3 3v5h5" />
                                                        </svg>
                                                        False Alarm
                                                    </button>
                                                )
                                            )}
                                        </div>
                                        {update.body && <div style={{ fontSize: '0.8rem', color: '#666', marginTop: '0.25rem' }}>{update.body}</div>}
                                        <div style={{ fontSize: '0.75rem', color: '#888', marginTop: '0.25rem' }}>{timeAgo(update.created_at)}</div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>

                {/* Calendar */}
                <div className="card" style={{ padding: '1.5rem', borderRadius: '12px', boxShadow: '0 4px 20px rgba(0,0,0,0.05)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                        <h2 style={{ fontSize: '1.25rem', margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
                            Upcoming Events
                        </h2>
                        <button
                            className="btn btn-sm btn-primary"
                            onClick={() => {
                                setEventForm({
                                    title: '',
                                    date: getTodayInTimezone(settings?.timezone),
                                    time: '',
                                    allDay: false,
                                    type: 'generic',
                                    details: '',
                                });
                                setIsEventModalOpen(true);
                            }}
                        >
                            + Add Event
                        </button>
                    </div>
                    
                    {/* Simple Calendar */}
                    <div ref={calendarRef}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                            <button className="btn btn-sm" onClick={prevMonth}>&lt;</button>
                            <div style={{ fontWeight: 'bold' }}>{monthNames[currentDate.getMonth()]} {currentDate.getFullYear()}</div>
                            <button className="btn btn-sm" onClick={nextMonth}>&gt;</button>
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '2px', textAlign: 'center', fontSize: '0.8rem' }}>
                            {['Su','Mo','Tu','We','Th','Fr','Sa'].map(d => <div key={d} style={{ fontWeight: 'bold', color: '#888' }}>{d}</div>)}
                            {Array.from({ length: firstDayOfMonth }).map((_, i) => <div key={`empty-${i}`} />)}
                            {Array.from({ length: daysInMonth }).map((_, i) => {
                                const day = i + 1;
                                const dateStr = `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                                const todayStr = getTodayInTimezone(settings?.timezone);
                                const isToday = dateStr === todayStr;
                                const dayEvents = events.filter(e => {
                                    if (!e.date) return false;
                                    return localDateStr(e.date) === dateStr;
                                });
                                const hasEvent = dayEvents.length > 0;
                                const isPinned = pinnedDay === dateStr;
                                const isHovered = hoveredDay === dateStr;

                                const handleDayClick = () => {
                                    if (!hasEvent) return;
                                    clearHoverCloseTimer();
                                    if (isPinned) {
                                        setPinnedDay(null);
                                        setHoveredDay(null);
                                        return;
                                    }
                                    setPinnedDay(dateStr);
                                    setHoveredDay(null);
                                };

                                return (
                                    <div
                                        key={day}
                                        ref={(el) => {
                                            if (el) {
                                                dayCellRefs.current[dateStr] = el;
                                            } else {
                                                delete dayCellRefs.current[dateStr];
                                            }
                                        }}
                                        style={{ position: 'relative', display: 'inline-block' }}
                                        onMouseEnter={() => {
                                            if (!hasEvent) return;
                                            clearHoverCloseTimer();
                                            if (!pinnedDay) setHoveredDay(dateStr);
                                        }}
                                        onMouseLeave={() => {
                                            if (!hasEvent || pinnedDay) return;
                                            scheduleHoverClose(dateStr);
                                        }}
                                    >
                                        <div
                                            onClick={handleDayClick}
                                            style={{
                                                padding: '0.25rem',
                                                borderRadius: isToday ? '50%' : '4px',
                                                backgroundColor: hasEvent ? '#0f6e56' : 'transparent',
                                                color: hasEvent ? '#fff' : (isToday ? '#0f6e56' : '#333'),
                                                fontWeight: hasEvent || isToday ? 'bold' : 'normal',
                                                border: isToday ? (hasEvent ? '2px solid #fff' : '2px solid #0f6e56') : '2px solid transparent',
                                                cursor: hasEvent ? 'pointer' : 'default',
                                                transition: 'transform 0.1s ease',
                                                transform: (isHovered || isPinned) ? 'scale(1.15)' : 'scale(1)',
                                                width: '32px',
                                                height: '32px',
                                                display: 'flex',
                                                alignItems: 'center',
                                                justifyContent: 'center',
                                                margin: '0 auto',
                                                boxSizing: 'border-box'
                                            }}
                                        >
                                            {day}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                    {(() => {
                        if (!activePopoverDate) return null;
                        const activeDayEvents = events.filter((e) => e.date && localDateStr(e.date) === activePopoverDate);
                        if (activeDayEvents.length === 0) return null;
                        const isPinnedPopover = pinnedDay === activePopoverDate;
                        const popoverNode = (
                            <div
                                ref={popoverRef}
                                className="calendar-event-popover-wrapper"
                                onMouseEnter={clearHoverCloseTimer}
                                onMouseLeave={() => {
                                    if (!isPinnedPopover) {
                                        scheduleHoverClose(activePopoverDate);
                                    }
                                }}
                                style={{
                                    position: 'fixed',
                                    top: `${popoverLayout.top}px`,
                                    left: `${popoverLayout.left}px`,
                                    zIndex: 1100,
                                }}
                            >
                                {/* Directional pointer arrow outside scroll container so overflow never clips it */}
                                <div
                                    aria-hidden="true"
                                    style={{
                                        position: 'absolute',
                                        left: `${popoverLayout.arrowLeft}px`,
                                        transform: 'translateX(-50%)',
                                        width: 0,
                                        height: 0,
                                        borderLeft: '6px solid transparent',
                                        borderRight: '6px solid transparent',
                                        pointerEvents: 'none',
                                        ...(popoverLayout.placement === 'bottom'
                                            ? { top: '-6px', borderBottom: '6px solid #1a1a2e' }
                                            : { bottom: '-6px', borderTop: '6px solid #1a1a2e' })
                                    }}
                                />
                                <div
                                    role="dialog"
                                    aria-label={`Events on ${formatDate(activePopoverDate, settings?.timezone)}`}
                                    style={{
                                        position: 'relative',
                                        backgroundColor: '#1a1a2e',
                                        color: '#f0f0f0',
                                        borderRadius: '10px',
                                        padding: '0.75rem',
                                        minWidth: '260px',
                                        maxWidth: '340px',
                                        maxHeight: `${popoverLayout.maxHeight}px`,
                                        overflowY: 'auto',
                                        boxShadow: '0 10px 28px rgba(0,0,0,0.32)',
                                        fontSize: '0.8rem',
                                        textAlign: 'left',
                                        display: 'flex',
                                        flexDirection: 'column',
                                        gap: '0.6rem'
                                    }}
                                >
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid rgba(255,255,255,0.12)', paddingBottom: '0.4rem' }}>
                                        <span style={{ fontSize: '0.74rem', color: '#94a3b8', fontWeight: 600 }}>
                                            {formatDate(activePopoverDate, settings?.timezone)}
                                        </span>
                                        {isPinnedPopover && (
                                            <button
                                                type="button"
                                                aria-label="Close event details"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    closeCalendarPopover();
                                                }}
                                                style={{
                                                    background: 'transparent',
                                                    border: 'none',
                                                    color: '#cbd5e1',
                                                    cursor: 'pointer',
                                                    fontSize: '0.85rem',
                                                    lineHeight: 1,
                                                    padding: '2px 4px'
                                                }}
                                            >
                                                ✕
                                            </button>
                                        )}
                                    </div>
                                    {activeDayEvents.map((ev, idx) => {
                                        const isInterview = ev.type === 'interview';
                                        const linkedAppId = ev.application_id ? Number(ev.application_id) : null;

                                        return (
                                            <div
                                                key={ev.id ?? idx}
                                                style={{
                                                    borderBottom: idx < activeDayEvents.length - 1 ? '1px solid rgba(255,255,255,0.1)' : 'none',
                                                    paddingBottom: idx < activeDayEvents.length - 1 ? '0.6rem' : 0,
                                                }}
                                            >
                                                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.4rem', marginBottom: '0.3rem' }}>
                                                    <span style={{
                                                        fontSize: '0.7rem',
                                                        padding: '1px 6px',
                                                        borderRadius: '999px',
                                                        backgroundColor: isInterview ? '#0f6e56' : '#3b4a6b',
                                                        color: '#fff',
                                                        textTransform: 'capitalize',
                                                        flexShrink: 0,
                                                        marginTop: '2px'
                                                    }}>{ev.type || 'event'}</span>
                                                    <span style={{ fontWeight: 600, fontSize: '0.84rem', lineHeight: 1.35, whiteSpace: 'normal', wordBreak: 'break-word', flex: 1 }}>
                                                        {ev.title || ev.company || 'Event'}
                                                    </span>
                                                </div>
                                                {ev.company && isInterview && (
                                                    <div style={{ color: '#cbd5e1', marginBottom: '0.2rem', wordBreak: 'break-word' }}>🏢 {ev.company}</div>
                                                )}
                                                <div style={{ color: '#68d391' }}>🕐 {formatTimeInTimezone(ev.date, settings?.timezone)}</div>
                                                {ev.details && (
                                                    <div style={{ color: '#cbd5e1', marginTop: '0.25rem', whiteSpace: 'pre-wrap', wordBreak: 'break-word', lineHeight: 1.4 }}>
                                                        📝 {normalizeMultilineText(ev.details)}
                                                    </div>
                                                )}
                                                {ev.interviewers && ev.interviewers.length > 0 && (
                                                    <div style={{ color: '#a0aec0', marginTop: '0.25rem', wordBreak: 'break-word' }}>
                                                        👤 {Array.isArray(ev.interviewers) ? ev.interviewers.join(', ') : ev.interviewers}
                                                    </div>
                                                )}
                                                {isInterview && (
                                                    <div
                                                        style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', marginTop: '0.55rem' }}
                                                        onClick={(e) => e.stopPropagation()}
                                                    >
                                                        <button
                                                            type="button"
                                                            className="btn btn-sm"
                                                            disabled={!linkedAppId}
                                                            title={linkedAppId ? "Open application's details page" : 'No linked application'}
                                                            onClick={() => {
                                                                if (!linkedAppId) return;
                                                                closeCalendarPopover();
                                                                window.dispatchEvent(new CustomEvent('jobpilot:navigate', {
                                                                    detail: { tab: 'applications', appId: linkedAppId }
                                                                }));
                                                            }}
                                                            style={{
                                                                backgroundColor: linkedAppId ? '#fff' : 'rgba(255,255,255,0.12)',
                                                                color: linkedAppId ? '#1a1a2e' : '#94a3b8',
                                                                border: 'none',
                                                                fontSize: '0.74rem',
                                                                padding: '4px 9px',
                                                                fontWeight: 600,
                                                                cursor: linkedAppId ? 'pointer' : 'not-allowed'
                                                            }}
                                                        >
                                                            See Application Details
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className="btn btn-sm btn-primary"
                                                            onClick={() => {
                                                                closeCalendarPopover();
                                                                window.dispatchEvent(new CustomEvent('jobpilot:navigate', {
                                                                    detail: 'interview'
                                                                }));
                                                            }}
                                                            style={{
                                                                fontSize: '0.74rem',
                                                                padding: '4px 9px'
                                                            }}
                                                        >
                                                            Prepare
                                                        </button>
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        );
                        return createPortal(popoverNode, document.body);
                    })()}
                </div>

                {/* Upcoming Interviews */}
                <div className="card" style={{ padding: '1.5rem', borderRadius: '12px', boxShadow: '0 4px 20px rgba(0,0,0,0.05)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                        <h2 style={{ fontSize: '1.25rem', margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>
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

                    {eventsLoading ? (
                        <div className="section-inline-loader section-inline-loader--compact">
                            <InlineSpinner size="sm" tone="green" label="Loading interviews" />
                            <span>Loading interviews…</span>
                        </div>
                    ) : upcomingInterviews.slice(0,3).length > 0 ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                            {upcomingInterviews.slice(0,3).map((interview, idx) => {
                                const interviewDateObj = new Date(interview.date);
                                const isSameDay = localDateStr(interviewDateObj) === localDateStr(now);
                                const hasPassedToday = isSameDay && !isNaN(interviewDateObj.getTime()) && now.getTime() >= interviewDateObj.getTime();
                                return (
                                    <div
                                        key={interview.id ?? idx}
                                        style={{
                                            display: 'flex',
                                            justifyContent: 'space-between',
                                            alignItems: 'center',
                                            padding: '1rem',
                                            border: hasPassedToday ? '1px solid rgba(26, 108, 245, 0.35)' : '1px solid #eaeaea',
                                            backgroundColor: hasPassedToday ? 'rgba(26, 108, 245, 0.04)' : 'transparent',
                                            borderRadius: '8px'
                                        }}
                                    >
                                        <div>
                                            <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                                                <span>{interview.title || interview.company}</span>
                                                {hasPassedToday && (
                                                    <span style={{
                                                        fontSize: '0.7rem',
                                                        fontWeight: 600,
                                                        padding: '2px 7px',
                                                        borderRadius: '999px',
                                                        backgroundColor: 'rgba(26, 108, 245, 0.12)',
                                                        color: '#1a6cf5'
                                                    }}>
                                                        Time passed
                                                    </span>
                                                )}
                                            </div>
                                            <div style={{ fontSize: '0.9rem', color: '#666' }}>{interview.company} • {interview.type}</div>
                                            {hasPassedToday && (
                                                <div style={{ fontSize: '0.78rem', color: '#1a6cf5', marginTop: '0.2rem' }}>
                                                    Done with this interview? Capture your insights while fresh.
                                                </div>
                                            )}
                                        </div>
                                        <div style={{ textAlign: 'right', display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.25rem' }}>
                                            <div style={{ color: '#0f6e56', fontWeight: 500 }}>{formatDate(interview.date, settings?.timezone)}</div>
                                            <div style={{ fontSize: '0.85rem', color: '#888' }}>{formatTimeInTimezone(interview.date, settings?.timezone)}</div>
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
                                                    style={{ marginTop: '4px', padding: '3px 10px', fontSize: '0.8rem', backgroundColor: '#1a6cf5', borderColor: '#1a6cf5' }}
                                                    title="Fill in interview insights for this interview"
                                                >
                                                    Fill Insights
                                                </button>
                                            ) : (
                                                <button className="btn btn-sm btn-primary" onClick={() => window.dispatchEvent(new CustomEvent('jobpilot:navigate', { detail: 'interview' }))} style={{ marginTop: '4px', padding: '2px 8px', fontSize: '0.8rem' }}>Get Ready</button>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    ) : (
                        <div style={{ textAlign: 'center', padding: '1rem 0', color: '#888' }}>
                            <p>No upcoming interviews scheduled.</p>
                        </div>
                    )}
                </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '1.5rem' }}>
                {/* Role Suggestions (RSS Feeds) */}
                <div className="card" style={{ padding: '1.5rem', borderRadius: '12px', border: '1px solid #e0e0e0', backgroundColor: '#fff', boxShadow: '0 4px 20px rgba(0,0,0,0.05)', display: 'flex', flexDirection: 'column' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                        <h2 style={{ fontSize: '1.1rem', color: '#333', margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#0f6e56" strokeWidth="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon></svg>
                            Role Suggestions
                        </h2>
                        {mergedJobs.length > 0 && (
                            <span className="count-badge" style={{ backgroundColor: '#e6f4f1', color: '#0f6e56' }}>
                                {mergedJobs.length} New
                            </span>
                        )}
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                        <p style={{ color: '#888', fontSize: '0.9rem', margin: 0 }}>
                            Fresh opportunities discovered via Google Alerts and Career Site Scraping.
                        </p>
                        
                        {mergedJobs.filter(j => j.source === 'scraper').length > 0 && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                                {selectedJobs.length > 0 && (
                                    <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                                        <span style={{ fontSize: '0.85rem', color: '#0f6e56', fontWeight: 500, marginRight: '0.5rem' }}>{selectedJobs.length} selected</span>
                                        <button className="btn btn-sm" onClick={handleBulkStar} style={{ color: '#0f6e56', padding: '0.2rem 0.5rem' }}>⭐ Star selected</button>
                                        <button className="btn btn-sm" onClick={handleBulkSeen} style={{ color: '#0f6e56', padding: '0.2rem 0.5rem' }}>👁 Mark seen</button>
                                        <button className="btn btn-sm" onClick={handleBulkRemove} style={{ color: 'var(--danger-c)', padding: '0.2rem 0.5rem' }}>✕ Remove selected</button>
                                    </div>
                                )}
                                <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', cursor: 'pointer', color: '#555' }}>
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

                    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '1rem', maxHeight: '400px', overflowY: 'auto', paddingRight: '0.5rem' }} className="custom-scrollbar">
                        {rssLoading || scrapedJobsLoading ? (
                            <div className="section-inline-loader">
                                <InlineSpinner size="sm" tone="green" label="Loading suggestions" />
                                <span>Loading suggestions…</span>
                            </div>
                        ) : mergedJobs.length === 0 ? (
                            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', backgroundColor: '#f9f9f9', borderRadius: '8px', padding: '2rem 1rem', height: '100%', textAlign: 'center' }}>
                                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#ccc" strokeWidth="2" style={{ marginBottom: '1rem' }}><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg>
                                <span style={{ color: '#aaa', fontSize: '0.9rem' }}>No new jobs found right now.</span>
                                <span style={{ color: '#aaa', fontSize: '0.8rem', marginTop: '0.25rem' }}>Make sure your RSS feeds and Scraper sites are active in the Search tab.</span>
                            </div>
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
                                                        onChange={() => {}} 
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
                                        {job.company && <span style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>🏢 {stripEmojis(job.company)}</span>}
                                    </div>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 'auto', paddingTop: '0.5rem', borderTop: '1px dashed #eaeaea' }}>
                                        <div style={{ fontSize: '0.75rem', color: '#888' }}>
                                            {timeAgo(job.published_at || job.created_at)}
                                        </div>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                            {job.source === 'scraper' && (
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
                                                        style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '0 4px', fontSize: '1rem', opacity: 0.6 }}
                                                        title="Mark as Seen"
                                                    >
                                                        👁
                                                    </button>
                                                    <button 
                                                        onClick={(e) => { e.stopPropagation(); removeJob(job.id); }} 
                                                        style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '0 4px', fontSize: '1rem', opacity: 0.6, color: 'var(--danger-c)' }}
                                                        title="Dismiss"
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

                {/* Fast Mail Creation */}
                <div className="card" style={{ padding: '1.5rem', borderRadius: '12px', border: '1px solid #e0e0e0', backgroundColor: '#fff', boxShadow: '0 4px 20px rgba(0,0,0,0.05)' }}>
                    <h2 style={{ fontSize: '1.1rem', color: '#333', marginBottom: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"></path><polyline points="22,6 12,13 2,6"></polyline></svg>
                        Quick Message Sender
                    </h2>
                    <div style={{ marginBottom: '1rem' }}><ProviderBadge feature="mailCreator" /></div>
                    <p style={{ color: '#888', fontSize: '0.9rem', marginBottom: '1rem' }}>Instantly generate referral requests or application messages.</p>
                    
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                        <div style={{ display: 'flex', gap: '1rem' }}>
                            <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.9rem' }}>
                                <input type="radio" name="purpose" value="referral" checked={emailComposer.purpose === 'referral'} onChange={() => setEmailComposer({...emailComposer, purpose: 'referral'})} /> Ask for Referral
                            </label>
                            <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.9rem' }}>
                                <input type="radio" name="purpose" value="application" checked={emailComposer.purpose === 'application'} onChange={() => setEmailComposer({...emailComposer, purpose: 'application'})} /> Application Message
                            </label>
                            <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                <span style={{ fontSize: '0.85rem', color: '#555' }}>Language:</span>
                                <select className="field-input" style={{ padding: '0.2rem 0.5rem', height: 'auto' }} value={emailComposer.language} onChange={e => setEmailComposer({...emailComposer, language: e.target.value})}>
                                    <option value="En">English</option>
                                    <option value="He">Hebrew</option>
                                </select>
                            </div>
                        </div>

                        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                            <input type="text" className="field-input" placeholder="Job Link" value={emailComposer.jobLink} onChange={e => setEmailComposer({...emailComposer, jobLink: e.target.value})} style={{ flex: 1, minWidth: '200px' }} />
                            <div style={{ flex: 1, minWidth: '200px' }}>
                                <input 
                                    type="text" 
                                    list="app-search-list" 
                                    placeholder="🔍 Or select application..." 
                                    className="field-input"
                                    onChange={(e) => {
                                        const selected = applications.find(a => `${a.COMPANY || 'Unknown'} - ${a.ROLE_ID || a.TITLE || 'Unknown'}` === e.target.value);
                                        if (selected) {
                                            setEmailComposer(prev => ({
                                                ...prev,
                                                jobLink: selected.LINK || prev.jobLink,
                                                description: selected.INFO || selected.DESCRIPTION || prev.description,
                                            }));
                                            e.target.value = ''; 
                                        }
                                    }}
                                />
                                <datalist id="app-search-list">
                                    {applications.map(a => (
                                        <option key={a.id} value={`${a.COMPANY || 'Unknown'} - ${a.ROLE_ID || a.TITLE || 'Unknown'}`} />
                                    ))}
                                </datalist>
                            </div>
                        </div>

                        <textarea className="textarea" placeholder="Job Description (Optional if fetched)" value={emailComposer.description} onChange={e => setEmailComposer({...emailComposer, description: e.target.value})} style={{ minHeight: '60px' }}></textarea>
                        
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                            <input type="text" className="field-input" placeholder="Recipient Full Name" value={emailComposer.addresseeName} onChange={e => setEmailComposer({...emailComposer, addresseeName: e.target.value})} />
                            <input type="email" className="field-input" placeholder="Recipient Email" value={emailComposer.recipientEmail} onChange={e => setEmailComposer({...emailComposer, recipientEmail: e.target.value})} />
                        </div>
                        <input type="text" className="field-input" placeholder="GitHub Portfolio (Optional)" value={emailComposer.githubPortfolio} onChange={e => setEmailComposer({...emailComposer, githubPortfolio: e.target.value})} />

                        <div>
                            <label style={{ fontSize: '0.85rem', color: '#555', marginBottom: '0.25rem', display: 'block' }}>Upload CV (Optional):</label>
                            <input type="file" className="field-input" accept=".pdf" onChange={e => setEmailComposer({...emailComposer, cvFile: e.target.files[0]})} />
                            <div style={{ fontSize: '0.8rem', color: '#0f6e56', marginTop: '0.5rem' }}>
                                ✨ Your profile data (Skills, Projects, Experience) will be automatically used to personalize the message fit!
                            </div>
                        </div>

                        <button className="btn btn-primary" onClick={handleGenerateMessage} disabled={isComposing}>
                            {isComposing ? 'Generating...' : 'Generate Message'}
                        </button>

                        {composedMessage && (
                            <div style={{ marginTop: '1rem', padding: '1rem', backgroundColor: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: '8px' }}>
                                <div style={{ fontWeight: 'bold', fontSize: '0.9rem', marginBottom: '0.5rem', color: '#0369a1' }}>Generated Message:</div>
                                <div style={{ fontSize: '0.9rem', whiteSpace: 'pre-wrap', color: '#333' }}>{composedMessage}</div>
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* Add Event Modal */}
            {isEventModalOpen && (
                <div className="modal-overlay" onClick={() => setIsEventModalOpen(false)}>
                    <div className="modal" onClick={e => e.stopPropagation()}>
                        <div className="modal-header">
                            <h2>Add Event</h2>
                            <button className="modal-close" onClick={() => setIsEventModalOpen(false)}>✕</button>
                        </div>
                        <form onSubmit={handleEventSubmit}>
                            <div className="modal-body">
                                <div className="modal-section">
                                    <label>Event Title</label>
                                    <input className="field-input" required value={eventForm.title} onChange={e => setEventForm({...eventForm, title: e.target.value})} />
                                </div>
                                <div className="modal-section">
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                                        <label style={{ margin: 0 }}>Date {eventForm.allDay ? '' : '& Time'}</label>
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
                                            onChange={val => setEventForm({ ...eventForm, date: val })}
                                            timezone={settings?.timezone}
                                            ariaLabel="Event Date"
                                            required
                                        />
                                    ) : (
                                        <div style={{ display: 'flex', gap: '0.75rem' }}>
                                            <LocalizedDateInput
                                                id="event-date"
                                                value={eventForm.date}
                                                onChange={val => setEventForm({ ...eventForm, date: val })}
                                                timezone={settings?.timezone}
                                                ariaLabel="Event Date"
                                                required
                                                style={{ flex: 1 }}
                                            />
                                            <input
                                                type="text"
                                                inputMode="numeric"
                                                list="dashboard-time-slots"
                                                className="field-input"
                                                value={eventForm.time}
                                                onChange={e => setEventForm({ ...eventForm, time: e.target.value })}
                                                pattern="^([01]?\d|2[0-3]):[0-5]\d$"
                                                title="Enter time in 24-hour HH:mm format (e.g. 14:30)"
                                                style={{ flex: 1 }}
                                                placeholder="HH:mm (optional)"
                                                dir="ltr"
                                            />
                                        </div>
                                    )}
                                </div>
                                <div className="modal-section">
                                    <label>Details</label>
                                    <textarea className="textarea" value={eventForm.details} onChange={e => setEventForm({...eventForm, details: e.target.value})}></textarea>
                                </div>
                            </div>
                            <div className="modal-footer">
                                <button type="button" className="btn" onClick={() => setIsEventModalOpen(false)}>Cancel</button>
                                <button type="submit" className="btn btn-primary">Save Event</button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Add Interview Modal */}
            {isInterviewModalOpen && (
                <div className="modal-overlay" onClick={() => setIsInterviewModalOpen(false)}>
                    <div className="modal" onClick={e => e.stopPropagation()}>
                        <div className="modal-header">
                            <h2>Schedule Interview</h2>
                            <button className="modal-close" onClick={() => setIsInterviewModalOpen(false)}>✕</button>
                        </div>
                        <form onSubmit={handleInterviewSubmit}>
                            <div className="modal-body">
                                <div className="modal-section">
                                    <label>Interview Title</label>
                                    <input className="field-input" required value={interviewForm.title} onChange={e => setInterviewForm({...interviewForm, title: e.target.value})} placeholder="e.g. First Round Technical" />
                                </div>
                                <div className="modal-section">
                                    <label>Company</label>
                                    <input className="field-input" required value={interviewForm.company} onChange={e => setInterviewForm({...interviewForm, company: e.target.value})} />
                                </div>
                                <div className="modal-section">
                                    <label htmlFor="interview-date">Date &amp; Time</label>
                                    <div style={{ display: 'flex', gap: '0.75rem' }}>
                                        <LocalizedDateInput
                                            id="interview-date"
                                            value={interviewForm.date}
                                            onChange={val => setInterviewForm({ ...interviewForm, date: val })}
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
                                            className="field-input"
                                            required
                                            value={interviewForm.time}
                                            onChange={e => setInterviewForm({ ...interviewForm, time: e.target.value })}
                                            pattern="^([01]?\d|2[0-3]):[0-5]\d$"
                                            title="Enter time in 24-hour HH:mm format (e.g. 14:30)"
                                            placeholder="HH:mm"
                                            aria-label="Interview Time"
                                            style={{ flex: 0.7 }}
                                            dir="ltr"
                                        />
                                    </div>
                                </div>
                                <div className="modal-section">
                                    <label>Type</label>
                                    <select className="field-input" value={interviewForm.type} onChange={e => setInterviewForm({...interviewForm, type: e.target.value})}>
                                        <option value="phone">Phone Screen</option>
                                        <option value="technical">Technical</option>
                                        <option value="behavioral">Behavioral</option>
                                        <option value="onsite">On-site</option>
                                    </select>
                                </div>
                                <div className="modal-section">
                                    <label>Interviewers (comma separated)</label>
                                    <input className="field-input" value={interviewForm.interviewers} onChange={e => setInterviewForm({...interviewForm, interviewers: e.target.value})} placeholder="e.g. John Doe, Jane Smith" />
                                </div>
                                <div className="modal-section">
                                    <label>Link to Application</label>
                                    <input 
                                        type="text" 
                                        list="add-interview-app-list" 
                                        placeholder="🔍 Search application..." 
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
                                <div className="modal-section">
                                    <label>Details (Optional)</label>
                                    <textarea className="textarea" value={interviewForm.details} onChange={e => setInterviewForm({...interviewForm, details: e.target.value})}></textarea>
                                </div>
                            </div>
                            <div className="modal-footer">
                                <button type="button" className="btn" onClick={() => setIsInterviewModalOpen(false)}>Cancel</button>
                                <button type="submit" className="btn btn-primary">Save Interview</button>
                            </div>
                        </form>
                    </div>
                </div>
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
