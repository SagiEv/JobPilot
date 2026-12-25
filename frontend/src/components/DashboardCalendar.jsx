import React, { memo, useState, useMemo, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { BuildingIcon, ClockIcon, FileTextIcon, UserIcon } from './Icons';
import {
    formatDate,
    formatTimeInTimezone,
    toDateStringInTimezone,
} from '../utils/helpers';
import { normalizeMultilineText } from '../utils/textNormalizer';

const MONTH_NAMES = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
];

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

const DashboardCalendar = memo(({
    events = [],
    timezone,
    todayStr,
    onAddEventClick,
    onRescheduleEvent,
    onCancelEvent,
    onDeleteEvent,
    onLinkApplication,
}) => {
    const [currentDate, setCurrentDate] = useState(() => new Date());
    const [hoveredDay, setHoveredDay] = useState(null);
    const [pinnedDay, setPinnedDay] = useState(null);
    const [popoverLayout, setPopoverLayout] = useState({
        top: 12,
        left: 12,
        maxHeight: 340,
        placement: 'top',
        arrowLeft: 24,
    });

    const calendarRef = useRef(null);
    const popoverRef = useRef(null);
    const dayCellRefs = useRef({});
    const hoverCloseTimerRef = useRef(null);
    const repositionRafRef = useRef(null);

    const activePopoverDate = pinnedDay || hoveredDay;

    // Pre-index all events by local YYYY-MM-DD so hovering/rendering day cells is O(1)
    const eventsByDate = useMemo(() => {
        const map = new Map();
        for (const ev of events || []) {
            if (!ev?.date) continue;
            const key = toDateStringInTimezone(ev.date, timezone);
            if (!key) continue;
            const bucket = map.get(key);
            if (bucket) {
                bucket.push(ev);
            } else {
                map.set(key, [ev]);
            }
        }
        return map;
    }, [events, timezone]);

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

    useEffect(() => () => {
        clearHoverCloseTimer();
        if (repositionRafRef.current != null) {
            window.cancelAnimationFrame(repositionRafRef.current);
            repositionRafRef.current = null;
        }
    }, [clearHoverCloseTimer]);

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

        setPopoverLayout((prev) => (
            prev.top === top &&
            prev.left === left &&
            prev.maxHeight === maxHeight &&
            prev.placement === placement &&
            prev.arrowLeft === arrowLeft
                ? prev
                : { top, left, maxHeight, placement, arrowLeft }
        ));
    }, [activePopoverDate]);

    useLayoutEffect(() => {
        if (!activePopoverDate) return;
        updatePopoverPosition();

        const scheduleReposition = () => {
            if (repositionRafRef.current != null) return;
            repositionRafRef.current = window.requestAnimationFrame(() => {
                repositionRafRef.current = null;
                updatePopoverPosition();
            });
        };

        const handleScroll = (e) => {
            const target = e.target;
            if (
                target &&
                target !== document &&
                target !== window &&
                calendarRef.current &&
                !target.contains?.(calendarRef.current)
            ) {
                return;
            }
            scheduleReposition();
        };

        window.addEventListener('resize', scheduleReposition);
        window.addEventListener('scroll', handleScroll, true);
        return () => {
            window.removeEventListener('resize', scheduleReposition);
            window.removeEventListener('scroll', handleScroll, true);
            if (repositionRafRef.current != null) {
                window.cancelAnimationFrame(repositionRafRef.current);
                repositionRafRef.current = null;
            }
        };
    }, [activePopoverDate, updatePopoverPosition, eventsByDate]);

    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const firstDayOfMonth = new Date(year, month, 1).getDay();
    const monthPrefix = `${year}-${String(month + 1).padStart(2, '0')}-`;

    const prevMonth = () => setCurrentDate(new Date(year, month - 1, 1));
    const nextMonth = () => setCurrentDate(new Date(year, month + 1, 1));

    const activeDayEvents = activePopoverDate ? (eventsByDate.get(activePopoverDate) || []) : [];
    const isPinnedPopover = pinnedDay === activePopoverDate;

    const popoverNode = activePopoverDate && activeDayEvents.length > 0 ? (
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
                aria-label={`Events on ${formatDate(activePopoverDate, timezone)}`}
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
                        {formatDate(activePopoverDate, timezone)}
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
                    const isCanceled = ev.status === 'canceled';
                    const linkedAppId = ev.application_id ? Number(ev.application_id) : null;
                    const cancelReason = ev.cancelReason || ev.cancel_reason || '';

                    return (
                        <div
                            key={ev.id ?? idx}
                            style={{
                                borderBottom: idx < activeDayEvents.length - 1 ? '1px solid rgba(255,255,255,0.1)' : 'none',
                                paddingBottom: idx < activeDayEvents.length - 1 ? '0.6rem' : 0,
                                opacity: isCanceled ? 0.8 : 1,
                            }}
                        >
                            <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.4rem', marginBottom: '0.3rem', flexWrap: 'wrap' }}>
                                <span style={{
                                    fontSize: '0.7rem',
                                    padding: '1px 6px',
                                    borderRadius: '999px',
                                    backgroundColor: isCanceled ? '#64748b' : (isInterview ? '#0f6e56' : '#3b4a6b'),
                                    color: '#fff',
                                    textTransform: 'capitalize',
                                    flexShrink: 0,
                                    marginTop: '2px'
                                }}>{ev.type || 'event'}</span>
                                {isCanceled && (
                                    <span style={{
                                        fontSize: '0.68rem',
                                        padding: '1px 6px',
                                        borderRadius: '999px',
                                        backgroundColor: 'rgba(239, 68, 68, 0.22)',
                                        color: '#fca5a5',
                                        fontWeight: 700,
                                        textTransform: 'uppercase',
                                        letterSpacing: '0.03em',
                                        flexShrink: 0,
                                        marginTop: '2px',
                                    }}>Canceled</span>
                                )}
                                <span style={{
                                    fontWeight: 600,
                                    fontSize: '0.84rem',
                                    lineHeight: 1.35,
                                    whiteSpace: 'normal',
                                    wordBreak: 'break-word',
                                    flex: 1,
                                    textDecoration: isCanceled ? 'line-through' : 'none',
                                    color: isCanceled ? '#cbd5e1' : '#f0f0f0',
                                }}>
                                    {ev.title || ev.company || 'Event'}
                                </span>
                            </div>
                            {ev.company && isInterview && (
                                <div style={{ color: '#cbd5e1', marginBottom: '0.2rem', wordBreak: 'break-word', display: 'flex', alignItems: 'center', gap: '5px' }}><BuildingIcon size={12} /> {ev.company}</div>
                            )}
                            <div style={{ color: isCanceled ? '#94a3b8' : '#68d391', display: 'flex', alignItems: 'center', gap: '5px' }}><ClockIcon size={12} /> {formatTimeInTimezone(ev.date, timezone)}</div>
                            {isCanceled && cancelReason && (
                                <div style={{ color: '#fca5a5', fontSize: '0.75rem', marginTop: '0.25rem', lineHeight: 1.35 }}>
                                    Reason: {cancelReason}
                                </div>
                            )}
                            {ev.details && (
                                <div style={{ color: '#cbd5e1', marginTop: '0.25rem', whiteSpace: 'pre-wrap', wordBreak: 'break-word', lineHeight: 1.4, display: 'flex', alignItems: 'flex-start', gap: '5px' }}>
                                    <FileTextIcon size={12} style={{ marginTop: '3px' }} />
                                    <span>{normalizeMultilineText(ev.details)}</span>
                                </div>
                            )}
                            {ev.interviewers && ev.interviewers.length > 0 && (
                                <div style={{ color: '#a0aec0', marginTop: '0.25rem', wordBreak: 'break-word', display: 'flex', alignItems: 'center', gap: '5px' }}>
                                    <UserIcon size={12} /> {Array.isArray(ev.interviewers) ? ev.interviewers.join(', ') : ev.interviewers}
                                </div>
                            )}
                            <div
                                style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', marginTop: '0.55rem' }}
                                onClick={(e) => e.stopPropagation()}
                            >
                                {isInterview && (
                                    <>
                                        {linkedAppId ? (
                                            <button
                                                type="button"
                                                className="btn btn-sm"
                                                title="Open application's details page"
                                                onClick={() => {
                                                    closeCalendarPopover();
                                                    window.dispatchEvent(new CustomEvent('jobpilot:navigate', {
                                                        detail: { tab: 'applications', appId: linkedAppId }
                                                    }));
                                                }}
                                                style={{
                                                    backgroundColor: '#fff',
                                                    color: '#1a1a2e',
                                                    border: 'none',
                                                    fontSize: '0.73rem',
                                                    padding: '4px 8px',
                                                    fontWeight: 600,
                                                    cursor: 'pointer'
                                                }}
                                            >
                                                See Application Details
                                            </button>
                                        ) : onLinkApplication ? (
                                            <button
                                                type="button"
                                                className="btn btn-sm"
                                                title="Link this interview to a tracked application"
                                                onClick={() => {
                                                    closeCalendarPopover();
                                                    onLinkApplication(ev);
                                                }}
                                                style={{
                                                    backgroundColor: '#fff',
                                                    color: '#1a6cf5',
                                                    border: 'none',
                                                    fontSize: '0.73rem',
                                                    padding: '4px 8px',
                                                    fontWeight: 600,
                                                    cursor: 'pointer'
                                                }}
                                            >
                                                Link to Application
                                            </button>
                                        ) : (
                                            <button
                                                type="button"
                                                className="btn btn-sm"
                                                disabled
                                                title="No linked application"
                                                style={{
                                                    backgroundColor: 'rgba(255,255,255,0.12)',
                                                    color: '#94a3b8',
                                                    border: 'none',
                                                    fontSize: '0.73rem',
                                                    padding: '4px 8px',
                                                    fontWeight: 600,
                                                    cursor: 'not-allowed'
                                                }}
                                            >
                                                See Application Details
                                            </button>
                                        )}
                                        {!isCanceled && (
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
                                                    fontSize: '0.73rem',
                                                    padding: '4px 8px'
                                                }}
                                            >
                                                Prepare
                                            </button>
                                        )}
                                    </>
                                )}
                                {onRescheduleEvent && (
                                    <button
                                        type="button"
                                        className="btn btn-sm"
                                        onClick={() => {
                                            closeCalendarPopover();
                                            onRescheduleEvent(ev);
                                        }}
                                        style={{
                                            backgroundColor: 'rgba(255,255,255,0.14)',
                                            color: '#f8fafc',
                                            border: '1px solid rgba(255,255,255,0.18)',
                                            fontSize: '0.73rem',
                                            padding: '4px 8px',
                                            fontWeight: 600,
                                        }}
                                    >
                                        Reschedule
                                    </button>
                                )}
                                {!isCanceled && onCancelEvent && (
                                    <button
                                        type="button"
                                        className="btn btn-sm"
                                        onClick={() => {
                                            closeCalendarPopover();
                                            onCancelEvent(ev);
                                        }}
                                        style={{
                                            backgroundColor: 'rgba(239, 68, 68, 0.18)',
                                            color: '#fca5a5',
                                            border: '1px solid rgba(239, 68, 68, 0.35)',
                                            fontSize: '0.73rem',
                                            padding: '4px 8px',
                                            fontWeight: 600,
                                        }}
                                    >
                                        Cancel
                                    </button>
                                )}
                                {isCanceled && onDeleteEvent && (
                                    <button
                                        type="button"
                                        className="btn btn-sm"
                                        onClick={() => {
                                            closeCalendarPopover();
                                            onDeleteEvent(ev);
                                        }}
                                        style={{
                                            backgroundColor: 'rgba(239, 68, 68, 0.18)',
                                            color: '#fca5a5',
                                            border: '1px solid rgba(239, 68, 68, 0.35)',
                                            fontSize: '0.73rem',
                                            padding: '4px 8px',
                                            fontWeight: 600,
                                        }}
                                    >
                                        Delete
                                    </button>
                                )}
                            </div>
                        </div>
                    );
                })}
            </div>
        </div>
    ) : null;

    return (
        <div className="card dashboard-top-card dashboard-calendar-card" data-tour="dashboard-calendar">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem', flexShrink: 0 }}>
                <h2 style={{ fontSize: '1.05rem', margin: 0, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
                    Upcoming Events
                </h2>
                <button
                    className="btn btn-sm btn-primary"
                    onClick={onAddEventClick}
                >
                    + Add Event
                </button>
            </div>

            <div ref={calendarRef} style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', justifyContent: 'flex-start', gap: '0.2rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <button className="btn btn-sm" style={{ padding: '1px 7px' }} onClick={prevMonth}>&lt;</button>
                    <div style={{ fontWeight: 'bold', fontSize: '0.86rem' }}>{MONTH_NAMES[month]} {year}</div>
                    <button className="btn btn-sm" style={{ padding: '1px 7px' }} onClick={nextMonth}>&gt;</button>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '1px', textAlign: 'center', fontSize: '0.75rem' }}>
                    {WEEKDAYS.map((d) => <div key={d} style={{ fontWeight: 'bold', color: '#888', paddingBottom: '2px' }}>{d}</div>)}
                    {Array.from({ length: firstDayOfMonth }).map((_, i) => <div key={`empty-${i}`} />)}
                    {Array.from({ length: daysInMonth }).map((_, i) => {
                        const day = i + 1;
                        const dateStr = `${monthPrefix}${String(day).padStart(2, '0')}`;
                        const isToday = dateStr === todayStr;
                        const dayEvents = eventsByDate.get(dateStr) || [];
                        const hasEvent = dayEvents.length > 0;
                        const allCanceled = hasEvent && dayEvents.every((ev) => ev.status === 'canceled');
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
                                        padding: '0.1rem',
                                        borderRadius: isToday ? '50%' : '4px',
                                        backgroundColor: hasEvent ? (allCanceled ? '#94a3b8' : '#0f6e56') : 'transparent',
                                        color: hasEvent ? '#fff' : (isToday ? '#0f6e56' : '#333'),
                                        fontWeight: hasEvent || isToday ? 'bold' : 'normal',
                                        border: isToday ? (hasEvent ? '2px solid #fff' : '2px solid #0f6e56') : '2px solid transparent',
                                        cursor: hasEvent ? 'pointer' : 'default',
                                        transition: 'transform 0.1s ease',
                                        transform: (isHovered || isPinned) ? 'scale(1.12)' : 'scale(1)',
                                        width: '23px',
                                        height: '23px',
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
            {popoverNode && createPortal(popoverNode, document.body)}
        </div>
    );
});

DashboardCalendar.displayName = 'DashboardCalendar';

export default DashboardCalendar;
