import React, { useState, useMemo } from 'react';
import ModalPortal from './ModalPortal';
import LocalizedDateInput from './LocalizedDateInput';
import ApplicationSearchPicker from './ApplicationSearchPicker';
import {
    formatDate,
    formatTimeInTimezone,
    getTodayInTimezone,
    toDateStringInTimezone,
    zonedDateTimeToIso,
    getTextDirection,
} from '../utils/helpers';

const TIME_24H_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function extractTimeHHmm(dateVal, timezone) {
    const formatted = formatTimeInTimezone(dateVal, timezone);
    if (formatted && TIME_24H_RE.test(formatted.trim())) {
        return formatted.trim();
    }
    return '10:00';
}

export function RescheduleEventModal({
    event,
    timezone,
    isSubmitting = false,
    onConfirm,
    onClose,
}) {
    const isAllDay = Boolean(event?.allDay || event?.all_day);
    const isCanceled = event?.status === 'canceled';
    const [dateStr, setDateStr] = useState(
        () => toDateStringInTimezone(event?.date, timezone) || getTodayInTimezone(timezone)
    );
    const [timeStr, setTimeStr] = useState(() => (isAllDay ? '' : extractTimeHHmm(event?.date, timezone)));
    const [error, setError] = useState('');

    if (!event) return null;

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!dateStr) {
            setError('Please select a new date.');
            return;
        }
        if (!isAllDay && !TIME_24H_RE.test(timeStr.trim())) {
            setError('Enter time in 24-hour HH:mm format (e.g. 14:30).');
            return;
        }
        setError('');
        const isoDate = zonedDateTimeToIso(dateStr, isAllDay ? '' : timeStr.trim(), timezone);
        await onConfirm({
            date: isoDate,
            status: 'scheduled',
            cancelReason: '',
        });
    };

    return (
        <ModalPortal>
            <div className="modal-overlay" onClick={() => !isSubmitting && onClose?.()}>
                <div
                    className="modal"
                    role="dialog"
                    aria-modal="true"
                    aria-label={isCanceled ? 'Reschedule & Restore Event' : 'Reschedule Event'}
                    onClick={(e) => e.stopPropagation()}
                    style={{ maxWidth: '440px' }}
                >
                    <div className="modal-header">
                        <h2>{isCanceled ? 'Reschedule & Restore' : 'Reschedule Event'}</h2>
                        <button
                            type="button"
                            className="modal-close"
                            disabled={isSubmitting}
                            onClick={onClose}
                            aria-label="Close"
                        >
                            ✕
                        </button>
                    </div>
                    <form onSubmit={handleSubmit} noValidate>
                        <div className="modal-body">
                            <div className="evt-modal-summary">
                                <div className="evt-modal-summary__title" dir={getTextDirection(event.title || event.company)}>
                                    {event.title || event.company || 'Event'}
                                </div>
                                <div className="evt-modal-summary__meta">
                                    {event.company ? `${event.company} · ` : ''}
                                    Currently {formatDate(event.date, timezone)}
                                    {!isAllDay ? ` at ${formatTimeInTimezone(event.date, timezone)}` : ''}
                                </div>
                            </div>

                            <div className="modal-section" style={{ marginTop: '12px' }}>
                                <label htmlFor="reschedule-date">New Date{!isAllDay ? ' & Time' : ''} *</label>
                                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                                    <LocalizedDateInput
                                        id="reschedule-date"
                                        className={`field-input${error ? ' field-input--error' : ''}`}
                                        value={dateStr}
                                        onChange={(val) => {
                                            setDateStr(val);
                                            if (error) setError('');
                                        }}
                                    />
                                    {!isAllDay && (
                                        <input
                                            type="text"
                                            className={`field-input${error ? ' field-input--error' : ''}`}
                                            aria-label="New Time"
                                            placeholder="HH:mm"
                                            value={timeStr}
                                            onChange={(e) => {
                                                setTimeStr(e.target.value);
                                                if (error) setError('');
                                            }}
                                            style={{ width: '96px', flexShrink: 0 }}
                                        />
                                    )}
                                </div>
                                {error && <div role="alert" className="field-error-msg">{error}</div>}
                            </div>
                        </div>
                        <div className="modal-footer">
                            <button type="button" className="btn" disabled={isSubmitting} onClick={onClose}>
                                Cancel
                            </button>
                            <button type="submit" className="btn btn-primary" disabled={isSubmitting}>
                                {isSubmitting
                                    ? 'Saving…'
                                    : (isCanceled ? 'Restore & Reschedule' : 'Save New Time')}
                            </button>
                        </div>
                    </form>
                </div>
            </div>
        </ModalPortal>
    );
}

export function CancelEventModal({
    event,
    timezone,
    allowAppStatusUpdate = false,
    isSubmitting = false,
    onConfirm,
    onClose,
}) {
    const isInterview = event?.type === 'interview';
    const hasLinkedApp = Boolean(allowAppStatusUpdate && isInterview && event?.application_id);
    const [cancelReason, setCancelReason] = useState(event?.cancelReason || '');
    const [nextAppStatus, setNextAppStatus] = useState('keep');

    if (!event) return null;

    const handleSubmit = async (e) => {
        e.preventDefault();
        await onConfirm({
            status: 'canceled',
            cancelReason: cancelReason.trim(),
            nextAppStatus: hasLinkedApp ? nextAppStatus : 'keep',
        });
    };

    return (
        <ModalPortal>
            <div className="modal-overlay" onClick={() => !isSubmitting && onClose?.()}>
                <div
                    className="modal"
                    role="dialog"
                    aria-modal="true"
                    aria-label={isInterview ? 'Cancel Interview' : 'Cancel Event'}
                    onClick={(e) => e.stopPropagation()}
                    style={{ maxWidth: '460px' }}
                >
                    <div className="modal-header">
                        <h2>{isInterview ? 'Cancel Interview' : 'Cancel Event'}</h2>
                        <button
                            type="button"
                            className="modal-close"
                            disabled={isSubmitting}
                            onClick={onClose}
                            aria-label="Close"
                        >
                            ✕
                        </button>
                    </div>
                    <form onSubmit={handleSubmit} noValidate>
                        <div className="modal-body">
                            <div className="evt-modal-summary evt-modal-summary--warn">
                                <div className="evt-modal-summary__title" dir={getTextDirection(event.title || event.company)}>
                                    {event.title || event.company || 'Event'}
                                </div>
                                <div className="evt-modal-summary__meta">
                                    {event.company ? `${event.company} · ` : ''}
                                    {formatDate(event.date, timezone)}
                                    {!(event.allDay || event.all_day) ? ` at ${formatTimeInTimezone(event.date, timezone)}` : ''}
                                </div>
                            </div>

                            <div className="modal-section" style={{ marginTop: '12px' }}>
                                <label htmlFor="cancel-event-reason">
                                    Reason <span style={{ opacity: 0.6, fontWeight: 400 }}>(optional)</span>
                                </label>
                                <input
                                    id="cancel-event-reason"
                                    type="text"
                                    className="field-input"
                                    placeholder="e.g. Company canceled and hasn't rescheduled"
                                    value={cancelReason}
                                    onChange={(e) => setCancelReason(e.target.value)}
                                    dir={getTextDirection(cancelReason)}
                                    maxLength={300}
                                />
                            </div>

                            {hasLinkedApp && (
                                <div className="modal-section" style={{ marginTop: '12px' }}>
                                    <label>Application status after canceling</label>
                                    <div className="evt-cancel-status-opts" role="radiogroup" aria-label="Application status after canceling">
                                        {[
                                            { value: 'keep', label: 'Keep unchanged (Recommended)' },
                                            { value: 'Ignored', label: 'Mark as Ignored (Ghosted)' },
                                            { value: 'Rejected', label: 'Mark as Rejected' },
                                            { value: 'Withdrawn', label: 'Mark as Withdrawn' },
                                        ].map((opt) => (
                                            <label
                                                key={opt.value}
                                                className={`evt-cancel-status-opt${nextAppStatus === opt.value ? ' is-selected' : ''}`}
                                            >
                                                <input
                                                    type="radio"
                                                    name="cancel-app-status"
                                                    value={opt.value}
                                                    checked={nextAppStatus === opt.value}
                                                    onChange={() => setNextAppStatus(opt.value)}
                                                />
                                                <span>{opt.label}</span>
                                            </label>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                        <div className="modal-footer">
                            <button type="button" className="btn" disabled={isSubmitting} onClick={onClose}>
                                Keep Scheduled
                            </button>
                            <button
                                type="submit"
                                className="btn btn-danger"
                                disabled={isSubmitting}
                                style={{ backgroundColor: 'var(--danger-c)', color: '#fff', borderColor: 'var(--danger-c)' }}
                            >
                                {isSubmitting
                                    ? 'Canceling…'
                                    : (isInterview ? 'Cancel Interview' : 'Cancel Event')}
                            </button>
                        </div>
                    </form>
                </div>
            </div>
        </ModalPortal>
    );
}

export function LinkEventToApplicationModal({
    event,
    applications = [],
    appsLoading = false,
    timezone,
    isSubmitting = false,
    onConfirm,
    onClose,
}) {
    const [selectedApp, setSelectedApp] = useState(null);
    const [error, setError] = useState('');

    // Prioritize applications matching the event's company at the top of the picker
    const prioritizedApps = useMemo(() => {
        const companyHint = String(event?.company || '').trim().toLowerCase();
        if (!companyHint) return applications;
        return [...applications].sort((a, b) => {
            const aComp = String(a?.COMPANY || '').trim().toLowerCase();
            const bComp = String(b?.COMPANY || '').trim().toLowerCase();
            const aMatch = aComp === companyHint ? 2 : (aComp.includes(companyHint) || companyHint.includes(aComp) ? 1 : 0);
            const bMatch = bComp === companyHint ? 2 : (bComp.includes(companyHint) || companyHint.includes(bComp) ? 1 : 0);
            return bMatch - aMatch;
        });
    }, [applications, event?.company]);

    const suggestedMatches = useMemo(() => {
        const companyHint = String(event?.company || '').trim().toLowerCase();
        if (!companyHint) return [];
        return prioritizedApps
            .filter((a) => {
                const c = String(a?.COMPANY || '').trim().toLowerCase();
                return c && (c === companyHint || c.includes(companyHint) || companyHint.includes(c));
            })
            .slice(0, 3);
    }, [prioritizedApps, event?.company]);

    if (!event) return null;

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!selectedApp?.id) {
            setError('Please select an application to link.');
            return;
        }
        setError('');
        await onConfirm(selectedApp);
    };

    return (
        <ModalPortal>
            <div className="modal-overlay" onClick={() => !isSubmitting && onClose?.()}>
                <div
                    className="modal"
                    role="dialog"
                    aria-modal="true"
                    aria-label="Link Interview to Application"
                    onClick={(e) => e.stopPropagation()}
                    style={{ maxWidth: '480px', overflow: 'visible' }}
                >
                    <div className="modal-header">
                        <h2>Link to Application</h2>
                        <button
                            type="button"
                            className="modal-close"
                            disabled={isSubmitting}
                            onClick={onClose}
                            aria-label="Close"
                        >
                            ✕
                        </button>
                    </div>
                    <form onSubmit={handleSubmit} noValidate>
                        <div className="modal-body" style={{ overflow: 'visible' }}>
                            <div className="evt-modal-summary">
                                <div className="evt-modal-summary__title" dir={getTextDirection(event.title || event.company)}>
                                    {event.title || event.company || 'Interview'}
                                </div>
                                <div className="evt-modal-summary__meta">
                                    {event.company ? `${event.company} · ` : ''}
                                    {formatDate(event.date, timezone)}
                                    {!(event.allDay || event.all_day) ? ` at ${formatTimeInTimezone(event.date, timezone)}` : ''}
                                </div>
                            </div>

                            {suggestedMatches.length > 0 && !selectedApp && (
                                <div className="modal-section" style={{ marginTop: '12px' }}>
                                    <label>Suggested match{suggestedMatches.length > 1 ? 'es' : ''}</label>
                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '4px' }}>
                                        {suggestedMatches.map((app) => (
                                            <button
                                                key={app.id}
                                                type="button"
                                                className="btn btn-sm"
                                                onClick={() => {
                                                    setSelectedApp(app);
                                                    if (error) setError('');
                                                }}
                                                style={{
                                                    fontSize: '12px',
                                                    background: 'var(--accent-light)',
                                                    color: 'var(--accent-dark)',
                                                    borderColor: 'rgba(26, 108, 245, 0.25)',
                                                }}
                                            >
                                                {app.COMPANY}{app.ROLE_ID ? ` — ${app.ROLE_ID}` : ''}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}

                            <div className="modal-section" style={{ marginTop: '12px' }}>
                                <label htmlFor="link-event-app-picker">Application *</label>
                                <ApplicationSearchPicker
                                    id="link-event-app-picker"
                                    variant="modal"
                                    applications={prioritizedApps}
                                    loading={appsLoading}
                                    timezone={timezone}
                                    selectedApp={selectedApp}
                                    onSelect={(app) => {
                                        setSelectedApp(app);
                                        if (error) setError('');
                                    }}
                                    onClearSelection={() => setSelectedApp(null)}
                                    placeholder="Search by company, role, or status..."
                                    ariaLabel="Select application to link"
                                    showDate
                                    showStage
                                    maxResults={10}
                                />
                                {error && <div role="alert" className="field-error-msg">{error}</div>}
                            </div>
                        </div>
                        <div className="modal-footer">
                            <button type="button" className="btn" disabled={isSubmitting} onClick={onClose}>
                                Cancel
                            </button>
                            <button type="submit" className="btn btn-primary" disabled={isSubmitting || !selectedApp}>
                                {isSubmitting ? 'Linking…' : 'Link to Application'}
                            </button>
                        </div>
                    </form>
                </div>
            </div>
        </ModalPortal>
    );
}

