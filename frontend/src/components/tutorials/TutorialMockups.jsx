import React, { useState } from 'react';

/* ============================================================================
 * Shared Platform Micro-Icons & Helpers (mirrors JobPilot's exact SVGs)
 * ============================================================================ */
const MockBrandMark = () => (
    <img
        src="/icon.ico"
        alt=""
        aria-hidden="true"
        className="tut-mock__brand-icon"
        width="16"
        height="16"
        draggable={false}
    />
);

const BellMiniIcon = () => (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
        <path d="M13.73 21a2 2 0 0 1-3.46 0" />
    </svg>
);

const ClockMiniIcon = () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="10" />
        <polyline points="12 6 12 12 16 14" />
    </svg>
);

const UndoMiniIcon = () => (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
        <path d="M3 3v5h5" />
    </svg>
);

const LockMiniIcon = () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
        <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </svg>
);

const AlertMiniIcon = () => (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#d97706" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
        <line x1="12" y1="9" x2="12" y2="13" />
        <line x1="12" y1="17" x2="12.01" y2="17" />
    </svg>
);

const BrainMiniIcon = () => (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M9.5 2A2.5 2.5 0 0 1 12 4.5v15a2.5 2.5 0 0 1-4.96.44 2.5 2.5 0 0 1-2.96-3.08 3 3 0 0 1-.34-5.58 2.5 2.5 0 0 1 1.32-4.24 2.5 2.5 0 0 1 1.98-3A2.5 2.5 0 0 1 9.5 2Z" />
        <path d="M14.5 2A2.5 2.5 0 0 0 12 4.5v15a2.5 2.5 0 0 0 4.96.44 2.5 2.5 0 0 0 2.96-3.08 3 3 0 0 0 .34-5.58 2.5 2.5 0 0 0-1.32-4.24 2.5 2.5 0 0 0-1.98-3A2.5 2.5 0 0 0 14.5 2Z" />
    </svg>
);

const ZapMiniIcon = () => (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
    </svg>
);

const ProviderMiniIcon = ({ provider }) => {
    switch (provider) {
        case 'groq':
            return (
                <svg width="13" height="13" viewBox="0 0 560 400" fill="currentColor" aria-hidden="true">
                    <path d="M47.7883.05664c-5.5135 0-9.9914 4.47795-9.9914 9.99146 0 5.5134 4.4779 9.9914 9.9914 9.9914 5.5135 0 9.9914-4.478 9.9914-9.9914 0-5.51351-4.4779-9.977466-9.9914-9.99146Zm0 16.23256c-3.4424 0-6.2411-2.7987-6.2411-6.2411 0-3.44246 2.7987-6.24118 6.2411-6.24118s6.2411 2.79872 6.2411 6.24118c0 3.4424-2.7987 6.2411-6.2411 6.2411ZM10.0759.000524C4.56244-.05545.056498 4.38052.000524 9.894-.05545 15.4075 4.38052 19.9274 9.894 19.9694h3.4704v-3.7363h-3.2885c-3.44241.042-6.26912-2.7148-6.3111-6.1712-.04198-3.44241 2.71476-6.26911 6.17118-6.31109h.13992c3.4424 0 6.2552 2.79872 6.2552 6.24114v9.19375c0 3.4145-2.7848 6.1992-6.1992 6.2412-1.63726 0-3.19055-.6717-4.33803-1.8332l-2.64479 2.6448c1.83316 1.8472 4.32402 2.8967 6.92682 2.9247h.1399c5.4436-.084 9.8236-4.492 9.8515-9.9355V9.74007C19.9274 4.32454 15.5054.000524 10.0899.000524h-.014ZM79.9987 28.744V9.79671c-.14-5.41552-4.562-9.739545-9.9775-9.739545C64.5077.00119 59.9878 4.43716 59.9458 9.95064c-.0559 5.51346 4.38 10.03336 9.8935 10.07536h3.4704v-3.7363h-3.2885c-3.4424.042-6.2691-2.7147-6.3111-6.1711-.042-3.44247 2.7148-6.26917 6.1712-6.31115h.1399c3.4425 0 6.2552 2.79872 6.2552 6.24115V28.716l3.7223.042v-.014ZM22.9202 20.0255h3.7223v-9.9914c0-3.44245 2.7988-6.24117 6.2412-6.24117 1.1335 0 2.197.30786 3.1206.83962l1.8751-3.24652C36.4101.532423 34.7029.05664 32.8977.05664c-5.5135 0-9.9915 4.47795-9.9915 9.99146v9.9914l.014-.014Z" transform="translate(100.0, 134.3817337793672) scale(4.500073129185994)" />
                </svg>
            );
        case 'gemini':
            return (
                <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M11.04 19.32Q12 21.51 12 24q0-2.49.93-4.68.96-2.19 2.58-3.81t3.81-2.55Q21.51 12 24 12q-2.49 0-4.68-.93a12.3 12.3 0 0 1-3.81-2.58 12.3 12.3 0 0 1-2.58-3.81Q12 2.49 12 0q0 2.49-.93 4.68a12.3 12.3 0 0 1-2.58 3.81 12.3 12.3 0 0 1-3.81 2.58Q2.49 12 0 12q2.49 0 4.68.93.96.39 1.77.93.81.54 1.5 1.23.69.69 1.23 1.5t.93 1.77Z" />
                </svg>
            );
        case 'openai':
            return (
                <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                    <path d="M14.949 6.547a3.94 3.94 0 0 0-.348-3.273 4.11 4.11 0 0 0-4.4-1.934A4.1 4.1 0 0 0 8.423.2 4.15 4.15 0 0 0 6.305.086a4.1 4.1 0 0 0-1.891.948 4.04 4.04 0 0 0-1.158 1.753 4.1 4.1 0 0 0-1.563.679A4 4 0 0 0 .554 4.72a3.99 3.99 0 0 0 .502 4.731 3.94 3.94 0 0 0 .346 3.274 4.11 4.11 0 0 0 4.402 1.933c.382.425.852.764 1.377.995.526.231 1.095.35 1.67.346 1.78.002 3.358-1.132 3.901-2.804a4.1 4.1 0 0 0 1.563-.68 4 4 0 0 0 1.14-1.253 3.99 3.99 0 0 0-.506-4.716" />
                </svg>
            );
        case 'claude':
        default:
            return (
                <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M17.3041 3.541h-3.6718l6.696 16.918H24Zm-10.6082 0L0 20.459h3.7442l1.3693-3.5527h7.0052l1.3693 3.5528h3.7442L10.5363 3.541Z" />
                </svg>
            );
    }
};

const MiniRingMeter = ({ pct, color, size = 62, stroke = 6 }) => {
    const radius = (size - stroke) / 2;
    const circumference = 2 * Math.PI * radius;
    const clamped = Math.max(0, Math.min(100, pct));
    const offset = circumference - (clamped / 100) * circumference;

    return (
        <div className="tut-ring-wrap" style={{ width: size, height: size }}>
            <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ transform: 'rotate(-90deg)' }}>
                <circle
                    cx={size / 2}
                    cy={size / 2}
                    r={radius}
                    fill="none"
                    stroke="var(--bg3)"
                    strokeWidth={stroke}
                />
                <circle
                    cx={size / 2}
                    cy={size / 2}
                    r={radius}
                    fill="none"
                    stroke={color}
                    strokeWidth={stroke}
                    strokeDasharray={circumference}
                    strokeDashoffset={offset}
                    strokeLinecap="round"
                    style={{ transition: 'stroke-dashoffset 0.35s ease' }}
                />
            </svg>
            <span className="tut-ring-pct">{pct}%</span>
        </div>
    );
};

/* ============================================================================
 * 1. Interactive Notifications -> Applications Table Sync Mockup
 *    Mirrors DashboardPage Notifications card + ApplicationsPage table
 * ============================================================================ */
const INITIAL_SYNC_APPS = [
    { id: 'stripe', company: 'Stripe', role: 'Full-Stack Engineer', status: 'Applied', source: 'Auto-Added (LinkedIn)', updated: 'Just now' },
    { id: 'figma', company: 'Figma', role: 'Product Engineer', status: 'Rejected', source: 'Email Sync', updated: '2m ago' },
    { id: 'wiz', company: 'Wiz', role: 'Senior Frontend Engineer', status: 'Interviewing', source: 'Manual', updated: 'Yesterday' },
];

const NotificationsSyncMockup = () => {
    const [scenarioFilter, setScenarioFilter] = useState('all');
    const [suggestedState, setSuggestedState] = useState('pending'); // 'pending' | 'added' | 'dismissed'
    const [autoAddedUndone, setAutoAddedUndone] = useState(false);
    const [rejectedUndone, setRejectedUndone] = useState(false);
    const [highlightedId, setHighlightedId] = useState(null);

    const rows = [
        ...(suggestedState === 'added'
            ? [{ id: 'monday', company: 'Monday.com', role: 'Senior Frontend Engineer', status: 'Applied', source: 'Confirmed Suggestion', updated: 'Just now' }]
            : []),
        ...INITIAL_SYNC_APPS
            .filter((r) => !(r.id === 'stripe' && autoAddedUndone))
            .map((r) => {
                if (r.id === 'figma' && rejectedUndone) {
                    return { ...r, status: 'Applied', source: 'Reverted via Undo', updated: 'Just now' };
                }
                return r;
            }),
    ];

    const flashRow = (id) => {
        setHighlightedId(id);
        setTimeout(() => setHighlightedId((prev) => (prev === id ? null : prev)), 1500);
    };

    const resetDemo = () => {
        setScenarioFilter('all');
        setSuggestedState('pending');
        setAutoAddedUndone(false);
        setRejectedUndone(false);
        setHighlightedId(null);
    };

    const showCard = (type) => scenarioFilter === 'all' || scenarioFilter === type;

    return (
        <div className="tut-mock tut-mock--sync" data-testid="mockup-notifications-sync">
            <div className="tut-mock__bar">
                <div className="tut-mock__bar-left">
                    <MockBrandMark />
                    <span className="tut-mock__title">Live Sync: Dashboard Notifications ↔ Applications Table</span>
                </div>
                <div className="tut-mock__bar-actions">
                    <div className="tut-seg" role="tablist" aria-label="Notification scenario filter">
                        {[
                            { id: 'all', label: 'All (3)' },
                            { id: 'suggested', label: 'Suggested' },
                            { id: 'added', label: 'Auto-Added' },
                            { id: 'rejected', label: 'Rejected' },
                        ].map((tab) => (
                            <button
                                key={tab.id}
                                type="button"
                                role="tab"
                                aria-selected={scenarioFilter === tab.id}
                                className={`tut-seg__btn${scenarioFilter === tab.id ? ' is-active' : ''}`}
                                onClick={() => setScenarioFilter(tab.id)}
                            >
                                {tab.label}
                            </button>
                        ))}
                    </div>
                    <button type="button" className="tut-mini-btn tut-mini-btn--ghost" onClick={resetDemo}>
                        Reset
                    </button>
                </div>
            </div>

            <div className="tut-mock__body tut-sync-grid">
                {/* Left: Authentic DashboardPage Notifications & Updates Card */}
                <div className="tut-jp-card tut-sync-col">
                    <div className="tut-jp-card__head">
                        <span className="tut-jp-card__title">
                            <BellMiniIcon />
                            Notifications &amp; Updates
                        </span>
                        <span className="tut-jp-card__link">Mark all as read</span>
                    </div>

                    {showCard('suggested') && (
                        <div className={`tut-notif tut-notif--amber${suggestedState !== 'pending' ? ' is-resolved' : ''}`}>
                            <div className="tut-notif__top">
                                <span className="tut-pill tut-pill--amber">Suggested</span>
                                <span className="tut-notif__time">4m ago</span>
                            </div>
                            <div className="tut-notif__title">Monday.com — Senior Frontend Engineer</div>
                            <div className="tut-notif__desc">
                                {suggestedState === 'pending' && 'Recruiter reply detected from talent@monday.com (not yet in Applications).'}
                                {suggestedState === 'added' && 'Confirmed! Added to your Applications Table.'}
                                {suggestedState === 'dismissed' && 'Dismissed — not added to your tracker.'}
                            </div>
                            <div className="tut-notif__actions">
                                {suggestedState === 'pending' ? (
                                    <>
                                        <button
                                            type="button"
                                            className="tut-mini-btn tut-mini-btn--primary"
                                            onClick={() => { setSuggestedState('added'); flashRow('monday'); }}
                                        >
                                            + Add Application
                                        </button>
                                        <button
                                            type="button"
                                            className="tut-mini-btn"
                                            onClick={() => setSuggestedState('dismissed')}
                                        >
                                            Dismiss
                                        </button>
                                    </>
                                ) : (
                                    <button type="button" className="tut-mini-btn tut-mini-btn--ghost" onClick={() => setSuggestedState('pending')}>
                                        Restore Suggestion
                                    </button>
                                )}
                            </div>
                        </div>
                    )}

                    {showCard('added') && (
                        <div className={`tut-notif tut-notif--green${autoAddedUndone ? ' is-resolved' : ''}`}>
                            <div className="tut-notif__top">
                                <span className="tut-pill tut-pill--green">Application Added</span>
                                <span className="tut-notif__time">Just now</span>
                            </div>
                            <div className="tut-notif__title">Stripe — Full-Stack Engineer</div>
                            <div className="tut-notif__desc">
                                {autoAddedUndone
                                    ? 'Undone — auto-created row removed from Applications Table.'
                                    : 'LinkedIn application confirmation auto-created an "Applied" row.'}
                            </div>
                            <div className="tut-notif__actions">
                                {!autoAddedUndone ? (
                                    <>
                                        <button type="button" className="tut-mini-btn" onClick={() => flashRow('stripe')}>
                                            View in Table
                                        </button>
                                        <button
                                            type="button"
                                            className="tut-mini-btn tut-mini-btn--undo"
                                            onClick={() => setAutoAddedUndone(true)}
                                        >
                                            <UndoMiniIcon />
                                            Undo Auto-Add
                                        </button>
                                    </>
                                ) : (
                                    <button
                                        type="button"
                                        className="tut-mini-btn tut-mini-btn--ghost"
                                        onClick={() => { setAutoAddedUndone(false); flashRow('stripe'); }}
                                    >
                                        Re-apply Auto-Add
                                    </button>
                                )}
                            </div>
                        </div>
                    )}

                    {showCard('rejected') && (
                        <div className={`tut-notif ${rejectedUndone ? 'is-resolved' : 'tut-notif--green'}`}>
                            <div className="tut-notif__top">
                                <span className={`tut-pill ${rejectedUndone ? 'tut-pill--info' : 'tut-pill--danger'}`}>
                                    {rejectedUndone ? 'Reverted to Applied' : 'Status → Rejected'}
                                </span>
                                <span className="tut-notif__time">2m ago</span>
                            </div>
                            <div className="tut-notif__title">Figma — Product Engineer</div>
                            <div className="tut-notif__desc">
                                {rejectedUndone
                                    ? 'Undo applied! Status restored to Applied in the Applications Table.'
                                    : 'Matched recruiter email: "Unfortunately we will not be moving forward..."'}
                            </div>
                            <div className="tut-notif__actions">
                                <button type="button" className="tut-mini-btn" onClick={() => flashRow('figma')}>
                                    View in Table
                                </button>
                                <button
                                    type="button"
                                    className={`tut-mini-btn ${rejectedUndone ? 'tut-mini-btn--primary' : 'tut-mini-btn--undo'}`}
                                    onClick={() => { setRejectedUndone((v) => !v); flashRow('figma'); }}
                                >
                                    {!rejectedUndone && <UndoMiniIcon />}
                                    {rejectedUndone ? 'Re-apply Rejected' : 'Undo Status'}
                                </button>
                            </div>
                        </div>
                    )}
                </div>

                {/* Right: Authentic ApplicationsPage Table Card */}
                <div className="tut-jp-card tut-sync-col">
                    <div className="tut-jp-card__head">
                        <span className="tut-jp-card__title">Applications Table ({rows.length} rows)</span>
                        <span className="tut-pill tut-pill--neutral">Live Sync</span>
                    </div>
                    <div className="tut-table-wrap">
                        <table className="tut-table">
                            <thead>
                                <tr>
                                    <th>Company &amp; Role</th>
                                    <th>Status</th>
                                    <th>Source</th>
                                </tr>
                            </thead>
                            <tbody>
                                {rows.map((r) => (
                                    <tr key={r.id} className={highlightedId === r.id ? 'is-flash' : ''}>
                                        <td>
                                            <div className="tut-table__company">{r.company}</div>
                                            <div className="tut-table__role">{r.role}</div>
                                        </td>
                                        <td>
                                            <span className={`tut-status tut-status--${r.status.toLowerCase()}`}>
                                                {r.status}
                                                <span className="tut-status__caret" aria-hidden="true">▾</span>
                                            </span>
                                        </td>
                                        <td>
                                            <div className="tut-table__source">{r.source}</div>
                                            <div className="tut-table__time">{r.updated}</div>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        </div>
    );
};

/* ============================================================================
 * 2. Dashboard Overview Mockup (Command Strip + Calendar + Upcoming + Suggestions)
 * ============================================================================ */
const DashboardOverviewMockup = () => {
    const [selectedDay, setSelectedDay] = useState(19);
    const events = {
        19: { company: 'Wix', stage: 'Technical Interview', time: '14:00 – 15:00' },
        24: { company: 'Stripe', stage: 'Hiring Manager Call', time: '11:30 – 12:15' },
    };
    const activeEvent = events[selectedDay];

    return (
        <div className="tut-mock">
            <div className="tut-mock__bar">
                <div className="tut-mock__bar-left">
                    <MockBrandMark />
                    <span className="tut-mock__title">Dashboard Command Center</span>
                </div>
                <div className="tut-dash-pulse">
                    <span className="tut-dash-pulse__stat"><strong>3</strong> Applied Today</span>
                    <span className="tut-dash-pulse__sep" />
                    <span className="tut-dash-pulse__stat tut-dash-pulse__stat--danger"><strong>1</strong> Rejected</span>
                </div>
            </div>
            <div className="tut-mock__body">
                <div className="tut-dash-cmdbar">
                    <span className="tut-mini-btn">+ Add Contact</span>
                    <span className="tut-mini-btn">Quick Search</span>
                    <span className="tut-mini-btn tut-mini-btn--primary">+ Add Application</span>
                </div>

                <div className="tut-dash-grid">
                    <div className="tut-jp-card">
                        <div className="tut-jp-card__head">
                            <span className="tut-jp-card__title">March 2026</span>
                            <span className="tut-mock__subhead-inline">Click 19 or 24</span>
                        </div>
                        <div className="tut-cal-weekdays">
                            {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((wd) => (
                                <span key={wd}>{wd}</span>
                            ))}
                        </div>
                        <div className="tut-mini-cal">
                            {[15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28].map((d) => {
                                const hasEv = Boolean(events[d]);
                                return (
                                    <button
                                        key={d}
                                        type="button"
                                        className={`tut-cal-day${hasEv ? ' has-event' : ''}${selectedDay === d ? ' is-selected' : ''}`}
                                        onClick={() => hasEv && setSelectedDay(d)}
                                        disabled={!hasEv}
                                    >
                                        {d}
                                        {hasEv && <span className="tut-cal-dot" />}
                                    </button>
                                );
                            })}
                        </div>
                        {activeEvent && (
                            <div className="tut-cal-popover">
                                <div>
                                    <strong>{activeEvent.company}</strong>
                                    <span> · {activeEvent.stage}</span>
                                </div>
                                <span className="tut-cal-popover__time">
                                    <ClockMiniIcon />
                                    {activeEvent.time}
                                </span>
                            </div>
                        )}
                    </div>

                    <div className="tut-dash-right-stack">
                        <div className="tut-jp-card">
                            <div className="tut-jp-card__head">
                                <span className="tut-jp-card__title">
                                    <ClockMiniIcon />
                                    Upcoming Interviews
                                </span>
                                <span className="tut-pill tut-pill--info">+ Add</span>
                            </div>
                            <div className="tut-up-row">
                                <div>
                                    <strong>Wix — Technical</strong>
                                    <small>Thu, Mar 19 · 14:00</small>
                                </div>
                                <div className="tut-up-btns">
                                    <span className="tut-pill tut-pill--info">Get Ready</span>
                                    <span className="tut-pill tut-pill--green">Fill Insights</span>
                                </div>
                            </div>
                        </div>

                        <div className="tut-jp-card">
                            <div className="tut-jp-card__head">
                                <span className="tut-jp-card__title">Role Suggestions &amp; Quick Outreach</span>
                                <span className="tut-pill tut-pill--green">91% Fit</span>
                            </div>
                            <div className="tut-up-row">
                                <div>
                                    <strong>Wiz — Frontend Eng</strong>
                                    <small>Warm referral: Maya Cohen</small>
                                </div>
                                <span className="tut-mini-btn">Draft Msg</span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

/* ============================================================================
 * 3. Interactive New Application & Fetch Auto-Fill Mockup
 *    Mirrors ApplicationsPage + New Application Modal & SnapJobFallbackCallout
 * ============================================================================ */
const NewAppAutoFillMockup = () => {
    const [mode, setMode] = useState('working'); // 'working' | 'blocked'
    const [fetched, setFetched] = useState(false);
    const [pastedViaSnap, setPastedViaSnap] = useState(false);

    const switchMode = (next) => {
        setMode(next);
        setFetched(false);
        setPastedViaSnap(false);
    };

    const isFilled = (mode === 'working' && fetched) || (mode === 'blocked' && pastedViaSnap);

    return (
        <div className="tut-mock" data-testid="mockup-new-app-autofill">
            <div className="tut-mock__bar">
                <div className="tut-mock__bar-left">
                    <MockBrandMark />
                    <span className="tut-mock__title">+ New Application — URL Fetch Auto-Fill</span>
                </div>
                <div className="tut-seg" role="tablist" aria-label="Auto-fill scenario">
                    <button
                        type="button"
                        role="tab"
                        aria-selected={mode === 'working'}
                        className={`tut-seg__btn${mode === 'working' ? ' is-active' : ''}`}
                        onClick={() => switchMode('working')}
                    >
                        Public ATS URL
                    </button>
                    <button
                        type="button"
                        role="tab"
                        aria-selected={mode === 'blocked'}
                        className={`tut-seg__btn${mode === 'blocked' ? ' is-active' : ''}`}
                        onClick={() => switchMode('blocked')}
                    >
                        Blocked Site → SnapJob
                    </button>
                </div>
            </div>

            <div className="tut-mock__body">
                <div className="tut-modal-shell">
                    <div className="tut-modal-shell__head">
                        <strong>Add New Application</strong>
                        <span className="tut-modal-shell__close" aria-hidden="true">✕</span>
                    </div>

                    <div className="tut-modal-shell__body">
                        <div className="tut-field">
                            <label>Job Link</label>
                            <div className="tut-form-url-row">
                                <div className="tut-fake-input tut-fake-input--url">
                                    {mode === 'working'
                                        ? 'https://boards.greenhouse.io/wiz/jobs/482910'
                                        : 'https://company.wd5.myworkdayjobs.com/en-US/Careers/job/4419'}
                                </div>
                                <button
                                    type="button"
                                    className="tut-mini-btn tut-mini-btn--primary"
                                    onClick={() => setFetched(true)}
                                >
                                    Fetch Auto-Fill
                                </button>
                            </div>
                        </div>

                        {mode === 'working' && fetched && (
                            <div className="tut-banner tut-banner--green">
                                ✓ Auto-filled 4 empty fields (Company, Role, Location, Description). Your existing personal note was preserved.
                            </div>
                        )}

                        {mode === 'blocked' && fetched && !pastedViaSnap && (
                            <div className="tut-snap-fallback">
                                <img src="/snapjob-icon.png" alt="" className="tut-snap-fallback__icon" width="28" height="28" />
                                <div className="tut-snap-fallback__body">
                                    <div className="tut-snap-fallback__title">
                                        ⚠ This Workday portal blocks server-side scraping. Capture it in 1 second with SnapJob.
                                    </div>
                                    <div className="tut-snap-fallback__desc">
                                        Press <kbd className="jp-kbd">Alt</kbd>+<kbd className="jp-kbd">Shift</kbd>+<kbd className="jp-kbd">C</kbd> on the job page, then <kbd className="jp-kbd">Ctrl</kbd>+<kbd className="jp-kbd">V</kbd> here.
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    className="tut-mini-btn tut-mini-btn--primary"
                                    onClick={() => setPastedViaSnap(true)}
                                >
                                    Simulate SnapJob Paste (Ctrl+V)
                                </button>
                            </div>
                        )}

                        {mode === 'blocked' && pastedViaSnap && (
                            <div className="tut-banner tut-banner--green">
                                ✓ Pasted structured job payload from SnapJob! All 4 fields filled cleanly.
                            </div>
                        )}

                        <div className="tut-form-grid">
                            <div className="tut-field">
                                <label>Company *</label>
                                <div className={`tut-fake-input${isFilled ? ' is-filled' : ''}`}>
                                    {isFilled ? (mode === 'working' ? 'Wiz' : 'Datadog') : 'Waiting for fetch or manual input…'}
                                </div>
                            </div>
                            <div className="tut-field">
                                <label>Role ID / Title *</label>
                                <div className={`tut-fake-input${isFilled ? ' is-filled' : ''}`}>
                                    {isFilled ? (mode === 'working' ? 'Senior Full-Stack Engineer' : 'Staff Frontend Engineer') : 'Waiting for fetch or manual input…'}
                                </div>
                            </div>
                            <div className="tut-field">
                                <label>Location</label>
                                <div className={`tut-fake-input${isFilled ? ' is-filled' : ''}`}>
                                    {isFilled ? (mode === 'working' ? 'Tel Aviv · Hybrid' : 'New York / Remote') : '—'}
                                </div>
                            </div>
                            <div className="tut-field">
                                <label>Your Notes (Pre-typed — Never Overwritten)</label>
                                <div className="tut-fake-input is-user">
                                    Referred by Maya Cohen — highlight React + Node scaling project
                                </div>
                            </div>
                        </div>

                        <div className="tut-field" style={{ marginTop: 8 }}>
                            <label>Job Description</label>
                            <div className={`tut-fake-input tut-fake-input--area${isFilled ? ' is-filled' : ''}`}>
                                {isFilled
                                    ? 'Build cloud-security web experiences using React, TypeScript, Node.js, and PostgreSQL. Collaborate with product & design teams…'
                                    : 'Click "Fetch Auto-Fill" above to extract the job description automatically.'}
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

/* ============================================================================
 * 4. Interactive Pipeline Filters & CSV Conflict Resolver Mockup
 *    Mirrors ApplicationsPage 4 stat-cards + CsvImportConflictModal
 * ============================================================================ */
const CsvConflictMockup = () => {
    const [activeFilter, setActiveFilter] = useState('Active');
    const [resolution, setResolution] = useState('merge');

    const statCards = [
        { label: 'Active', count: 9, color: 'var(--accent)', isDanger: false },
        { label: 'Interviews', count: 4, color: 'var(--success-c)', isDanger: false },
        { label: 'Archived', count: 5, color: 'var(--danger-c)', isDanger: true },
        { label: 'Total Tracking', count: 18, color: 'var(--t1)', isDanger: false },
    ];

    return (
        <div className="tut-mock">
            <div className="tut-mock__bar">
                <div className="tut-mock__bar-left">
                    <MockBrandMark />
                    <span className="tut-mock__title">Pipeline Filters &amp; CSV Duplicate Conflict Resolver</span>
                </div>
            </div>
            <div className="tut-mock__body">
                <div className="tut-stat-strip">
                    {statCards.map((k) => {
                        const isSelected = activeFilter === k.label;
                        return (
                            <button
                                key={k.label}
                                type="button"
                                className={`tut-stat-card${isSelected ? (k.isDanger ? ' is-selected-danger' : ' is-selected') : ''}`}
                                onClick={() => setActiveFilter(k.label)}
                            >
                                <strong className="tut-stat-card__num" style={{ color: k.color }}>{k.count}</strong>
                                <span className="tut-stat-card__lbl">{k.label}</span>
                            </button>
                        );
                    })}
                </div>

                <div className="tut-modal-shell">
                    <div className="tut-modal-shell__head">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <AlertMiniIcon />
                            <div>
                                <strong>Duplicate / Similar Data Detected</strong>
                                <div className="tut-modal-shell__sub">applications.csv · 4 rows</div>
                            </div>
                        </div>
                        <span className="tut-modal-shell__close" aria-hidden="true">✕</span>
                    </div>

                    <div className="tut-modal-shell__body">
                        <div className="tut-conflict-alert">
                            <strong>2 of 4 rows already match existing applications.</strong>
                            <div>Dates are compared by calendar day (<code>2026-03-14</code> = <code>2026-03-14 16:42</code>). Empty CSV cells never erase your saved JDs or notes.</div>
                        </div>

                        <div className="tut-conflict-chips">
                            <span className="tut-pill tut-pill--neutral">1 Identical</span>
                            <span className="tut-pill tut-pill--amber">1 With Differences</span>
                            <span className="tut-pill tut-pill--green">2 Brand New</span>
                        </div>

                        <div className="tut-diff-card">
                            <div className="tut-diff-card__title">Wiz — Senior Full-Stack Engineer</div>
                            <div className="tut-diff-line">
                                <strong>Status:</strong>{' '}
                                <span className="tut-diff-old">Applied</span>
                                <span className="tut-diff-arrow"> → </span>
                                <span className="tut-diff-new">Interviewing</span>
                            </div>
                            <div className="tut-diff-line">
                                <strong>Job Description:</strong>{' '}
                                <span className="tut-diff-keep">Existing 420-word JD preserved (CSV cell empty)</span>
                            </div>
                        </div>

                        <div className="tut-conflict-actions">
                            {[
                                { id: 'skip', label: 'Keep Existing' },
                                { id: 'merge', label: 'Merge & Overwrite' },
                                { id: 'add', label: 'Add as New Row' },
                            ].map((opt) => (
                                <button
                                    key={opt.id}
                                    type="button"
                                    className={`tut-mini-btn${resolution === opt.id ? ' tut-mini-btn--primary' : ''}`}
                                    onClick={() => setResolution(opt.id)}
                                >
                                    {opt.label}
                                </button>
                            ))}
                        </div>
                        <div className="tut-conflict-outcome">
                            {resolution === 'skip' && 'Result: CSV row skipped; existing Wiz record stays "Applied".'}
                            {resolution === 'merge' && 'Result: Status updates to "Interviewing" while keeping your saved JD & notes intact.'}
                            {resolution === 'add' && 'Result: Keeps original row and appends a second Wiz row from the CSV.'}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

/* ============================================================================
 * 5. Interactive CV Formatting Do vs. Don't + Section Reorder Mockup
 *    Mirrors CVEditorPage preview sheet & Section Order controls
 * ============================================================================ */
const CvFormattingMockup = () => {
    const [goodMode, setGoodMode] = useState(true);
    const [sections, setSections] = useState(['Summary', 'Experience', 'Projects', 'Education', 'Skills']);

    const moveSection = (idx, dir) => {
        const next = idx + dir;
        if (next < 0 || next >= sections.length) return;
        setSections((prev) => {
            const copy = [...prev];
            [copy[idx], copy[next]] = [copy[next], copy[idx]];
            return copy;
        });
    };

    return (
        <div className="tut-mock">
            <div className="tut-mock__bar">
                <div className="tut-mock__bar-left">
                    <MockBrandMark />
                    <span className="tut-mock__title">CV Structure Preview &amp; Section Ordering</span>
                </div>
                <div className="tut-seg">
                    <button
                        type="button"
                        className={`tut-seg__btn${goodMode ? ' is-active' : ''}`}
                        onClick={() => setGoodMode(true)}
                    >
                        ✓ Recommended Format
                    </button>
                    <button
                        type="button"
                        className={`tut-seg__btn${!goodMode ? ' is-active' : ''}`}
                        onClick={() => setGoodMode(false)}
                    >
                        ✕ Unstructured Wall of Text
                    </button>
                </div>
            </div>

            <div className="tut-mock__body tut-cv-grid">
                <div className={`tut-cv-sheet ${goodMode ? 'is-good' : 'is-bad'}`}>
                    {goodMode ? (
                        <>
                            <div className="tut-cv-sheet__header">
                                <div className="tut-cv-sheet__name">Alex Rivera</div>
                                <div className="tut-cv-sheet__contact">alex@example.com · Tel Aviv · github.com/alexr</div>
                            </div>
                            <div className="tut-cv-h">EXPERIENCE</div>
                            <div className="tut-cv-role">
                                <strong>Senior Full-Stack Engineer | Wiz</strong>
                                <span>2023 – Present</span>
                            </div>
                            <ul className="tut-cv-ul">
                                <li>Cut dashboard load latency by 42% using React Query caching and code splitting.</li>
                                <li>Architected real-time webhook pipeline handling 120K daily events in Node.js.</li>
                            </ul>
                            <div className="tut-cv-h" style={{ marginTop: 10 }}>SKILLS</div>
                            <div className="tut-cv-skills">
                                <strong>Frontend:</strong> React, TypeScript, Vite &nbsp;·&nbsp; <strong>Backend:</strong> Node.js, PostgreSQL, FastAPI
                            </div>
                        </>
                    ) : (
                        <div className="tut-cv-bad-text">
                            worked at wiz from 2023 doing frontend and backend stuff improved performance and built pipelines with react node postgres also did computer science at tel aviv university skills react node python sql aws
                        </div>
                    )}
                </div>

                <div className="tut-jp-card">
                    <div className="tut-jp-card__head">
                        <span className="tut-jp-card__title">Section Order</span>
                        <span className="tut-mock__subhead-inline">Click ↑ / ↓</span>
                    </div>
                    <div className="tut-order-list">
                        {sections.map((sec, idx) => (
                            <div key={sec} className="tut-order-item">
                                <span className="tut-order-item__label">
                                    <span className="tut-order-grip" aria-hidden="true">⋮⋮</span>
                                    {idx + 1}. {sec}
                                </span>
                                <div className="tut-order-btns">
                                    <button type="button" className="tut-icon-btn" onClick={() => moveSection(idx, -1)} disabled={idx === 0} aria-label={`Move ${sec} up`}>↑</button>
                                    <button type="button" className="tut-icon-btn" onClick={() => moveSection(idx, 1)} disabled={idx === sections.length - 1} aria-label={`Move ${sec} down`}>↓</button>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            </div>
        </div>
    );
};

/* ============================================================================
 * 6. Interactive Add Interview Insight Form -> Resulting Company Dossier Mockup
 *    Mirrors InterviewInsightsPage master-detail Company Dossier + Modal
 * ============================================================================ */
const InterviewDossierMockup = () => {
    const [decision, setDecision] = useState('passed');
    const [savedRound, setSavedRound] = useState(true);
    const [activeRoundTab, setActiveRoundTab] = useState('technical'); // 'hr' | 'technical' | 'all'

    const hrKeep = ['Clear 90-second background pitch aligned with product team'];
    const hrImprove = ['Ask sharper questions about engineering roadmap & team size'];

    const techKeep = [
        'Drew clean React state flow diagram before writing code',
        'Clarified edge cases and time complexity upfront',
    ];
    const techImprove = [
        'Practice memoization trade-offs under time pressure',
        'Prepare tighter 2-minute STAR story for technical disagreement',
    ];

    const shownKeep = activeRoundTab === 'hr'
        ? hrKeep
        : activeRoundTab === 'technical'
            ? (savedRound ? techKeep : [])
            : [...hrKeep, ...(savedRound ? techKeep : [])];

    const shownImprove = activeRoundTab === 'hr'
        ? hrImprove
        : activeRoundTab === 'technical'
            ? (savedRound ? techImprove : [])
            : [...hrImprove, ...(savedRound ? techImprove : [])];

    return (
        <div className="tut-mock" data-testid="mockup-interview-dossier">
            <div className="tut-mock__bar">
                <div className="tut-mock__bar-left">
                    <MockBrandMark />
                    <span className="tut-mock__title">Add Interview Insight Form → Resulting Company Dossier</span>
                </div>
            </div>

            <div className="tut-mock__body tut-dossier-split">
                {/* Left: Add Insight Form Card */}
                <div className="tut-jp-card">
                    <div className="tut-jp-card__head">
                        <span className="tut-jp-card__title">1. Add Interview Insight</span>
                    </div>
                    <div className="tut-mini-form-grid">
                        <div className="tut-field">
                            <label>Linked Application</label>
                            <div className="tut-fake-input is-filled">Wix — Senior Frontend Engineer</div>
                        </div>
                        <div className="tut-field">
                            <label>Stage / Round &amp; Date</label>
                            <div className="tut-fake-input is-filled">Technical Interview · 2026-03-19</div>
                        </div>
                    </div>

                    <div className="tut-field" style={{ marginTop: 8 }}>
                        <label>Decision (Click to test)</label>
                        <div className="tut-decision-row">
                            {['pending', 'passed', 'failed'].map((d) => (
                                <button
                                    key={d}
                                    type="button"
                                    className={`tut-dec-btn tut-dec-btn--${d}${decision === d ? ' is-active' : ''}`}
                                    onClick={() => setDecision(d)}
                                >
                                    {d === 'passed' ? '✓ Passed' : d === 'failed' ? '✕ Failed' : '◷ Pending'}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="tut-field" style={{ marginTop: 8 }}>
                        <label>Keep Doing (1 takeaway per line)</label>
                        <div className="tut-fake-textarea tut-fake-textarea--green">
                            {techKeep.join('\n')}
                        </div>
                    </div>

                    <div className="tut-field" style={{ marginTop: 8 }}>
                        <label>To Improve (1 takeaway per line)</label>
                        <div className="tut-fake-textarea tut-fake-textarea--amber">
                            {techImprove.join('\n')}
                        </div>
                    </div>

                    <div style={{ marginTop: 10, display: 'flex', gap: 8 }}>
                        <button
                            type="button"
                            className="tut-mini-btn tut-mini-btn--primary"
                            onClick={() => { setSavedRound(true); setActiveRoundTab('technical'); }}
                        >
                            {savedRound ? '✓ Synced to Dossier →' : 'Save Round to Dossier →'}
                        </button>
                        {savedRound && (
                            <button
                                type="button"
                                className="tut-mini-btn tut-mini-btn--ghost"
                                onClick={() => setSavedRound(false)}
                            >
                                Unsave
                            </button>
                        )}
                    </div>
                </div>

                {/* Right: Authentic Master-Detail Company Dossier */}
                <div className="tut-jp-card">
                    <div className="tut-jp-card__head">
                        <span className="tut-jp-card__title">2. Company Dossier Workspace</span>
                    </div>
                    <div className="tut-dossier-frame">
                        <div className="tut-ii-rail">
                            <div className="tut-ii-rail__head">Companies · 2</div>
                            <div className="tut-rail-item is-active">
                                <strong>Wix</strong>
                                <small>{savedRound ? '2 rounds' : '1 round'}</small>
                            </div>
                            <div className="tut-rail-item">
                                <strong>Stripe</strong>
                                <small>1 round</small>
                            </div>
                        </div>

                        <div className="tut-dossier-main">
                            <div className="tut-round-tabs" role="tablist" aria-label="Company dossier rounds">
                                <button
                                    type="button"
                                    role="tab"
                                    aria-selected={activeRoundTab === 'hr'}
                                    className={`tut-round-pill${activeRoundTab === 'hr' ? ' is-active' : ''}`}
                                    onClick={() => setActiveRoundTab('hr')}
                                >
                                    ✓ HR Screen
                                </button>
                                {savedRound && (
                                    <button
                                        type="button"
                                        role="tab"
                                        aria-selected={activeRoundTab === 'technical'}
                                        className={`tut-round-pill tut-round-pill--${decision}${activeRoundTab === 'technical' ? ' is-active' : ''}`}
                                        onClick={() => setActiveRoundTab('technical')}
                                    >
                                        {decision === 'passed' ? '✓' : decision === 'failed' ? '✕' : '◷'} Technical
                                    </button>
                                )}
                                <button
                                    type="button"
                                    role="tab"
                                    aria-selected={activeRoundTab === 'all'}
                                    className={`tut-round-pill${activeRoundTab === 'all' ? ' is-active' : ''}`}
                                    onClick={() => setActiveRoundTab('all')}
                                >
                                    All Rounds
                                </button>
                            </div>

                            <div className="tut-dossier-panels">
                                <div className="tut-insight-panel tut-insight-panel--green">
                                    <div className="tut-insight-panel__title">Keep Doing ({shownKeep.length})</div>
                                    <ul>
                                        {shownKeep.length > 0
                                            ? shownKeep.map((item, i) => <li key={i}>{item}</li>)
                                            : <li className="is-muted">Save the Technical round on the left to see its points here.</li>}
                                    </ul>
                                </div>
                                <div className="tut-insight-panel tut-insight-panel--amber">
                                    <div className="tut-insight-panel__title">To Improve ({shownImprove.length})</div>
                                    <ul>
                                        {shownImprove.length > 0
                                            ? shownImprove.map((item, i) => <li key={i}>{item}</li>)
                                            : <li className="is-muted">Save the Technical round on the left to see its points here.</li>}
                                    </ul>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

/* ============================================================================
 * 7. Interactive Interview Flashcards Mockup
 *    Mirrors InterviewInsightsPage dark stage + elevated flashcards-card
 * ============================================================================ */
const FLASHCARDS_DEMO = [
    { company: 'Wix', round: 'Technical Interview', type: 'keep', text: 'Draw a clean state flow diagram before coding — interviewers loved the clarity.' },
    { company: 'Wix', round: 'Technical Interview', type: 'improve', text: 'Practice explaining React memoization trade-offs concisely under time pressure.' },
    { company: 'Stripe', round: 'System Design', type: 'keep', text: 'Clarified idempotency keys and retry backoffs before diving into database schema.' },
    { company: 'Stripe', round: 'System Design', type: 'improve', text: 'Estimate read/write QPS numbers in the first 3 minutes to anchor partitioning choices.' },
];

const InterviewFlashcardsMockup = () => {
    const [idx, setIdx] = useState(0);
    const card = FLASHCARDS_DEMO[idx];

    return (
        <div className="tut-mock">
            <div className="tut-mock__bar">
                <div className="tut-mock__bar-left">
                    <MockBrandMark />
                    <span className="tut-mock__title">Pre-Interview Flashcard Deck</span>
                </div>
                <span className="tut-pill tut-pill--neutral">{idx + 1} / {FLASHCARDS_DEMO.length}</span>
            </div>
            <div className="tut-mock__body tut-flash-stage">
                <div className={`tut-flash-card tut-flash-card--${card.type}`}>
                    <div className="tut-flash-card__badge">
                        {card.type === 'keep' ? '✓ Keep Doing' : '▲ To Improve'}
                    </div>
                    <p className="tut-flash-card__text">{card.text}</p>
                    <div className="tut-flash-card__footer">
                        <span>{card.company}</span>
                        <span>·</span>
                        <span>{card.round}</span>
                    </div>
                </div>
                <div className="tut-flash-nav">
                    <button
                        type="button"
                        className="tut-flash-btn"
                        onClick={() => setIdx((i) => (i - 1 + FLASHCARDS_DEMO.length) % FLASHCARDS_DEMO.length)}
                    >
                        ← Previous Card
                    </button>
                    <button
                        type="button"
                        className="tut-flash-btn tut-flash-btn--primary"
                        onClick={() => setIdx((i) => (i + 1) % FLASHCARDS_DEMO.length)}
                    >
                        Next Card →
                    </button>
                </div>
            </div>
        </div>
    );
};

/* ============================================================================
 * 8. Network Referral Flow Mockup
 *    Mirrors NetworkPage .net-card avatar & badge -> Applications -> Search -> Analytics
 * ============================================================================ */
const NetworkFlowMockup = () => (
    <div className="tut-mock">
        <div className="tut-mock__bar">
            <div className="tut-mock__bar-left">
                <MockBrandMark />
                <span className="tut-mock__title">Cross-App Referral Flow</span>
            </div>
        </div>
        <div className="tut-mock__body tut-flow-row">
            <div className="tut-jp-card tut-flow-card">
                <div className="tut-net-mini-head">
                    <div className="tut-net-avatar">MC</div>
                    <div>
                        <strong className="tut-net-mini-name">Maya Cohen</strong>
                        <div className="tut-net-mini-co">Wiz ↗</div>
                    </div>
                </div>
                <span className="tut-pill tut-pill--info">Colleague</span>
                <small>Engineering Manager · via Daniel</small>
            </div>
            <div className="tut-flow-arrow" aria-hidden="true">→</div>
            <div className="tut-jp-card tut-flow-card">
                <span className="tut-pill tut-pill--green">2. Applications</span>
                <strong>Referral Autocomplete</strong>
                <small>1-click contact link inside + New Application</small>
            </div>
            <div className="tut-flow-arrow" aria-hidden="true">→</div>
            <div className="tut-jp-card tut-flow-card">
                <span className="tut-pill tut-pill--amber">3. Auto Search</span>
                <strong>Warm Match Alert</strong>
                <small>Highlights Wiz roles automatically</small>
            </div>
            <div className="tut-flow-arrow" aria-hidden="true">→</div>
            <div className="tut-jp-card tut-flow-card">
                <span className="tut-pill tut-pill--info">4. Analytics</span>
                <strong className="tut-kpi-accent">+2.8× Lift</strong>
                <small>Referral vs. cold interview conversion</small>
            </div>
        </div>
    </div>
);

/* ============================================================================
 * 9. Interactive Analytics Funnel Toggle Mockup
 *    Exact replica of AnalyticsPage SVG RingMeter cards + an-toggle-group
 * ============================================================================ */
const AnalyticsFunnelMockup = () => {
    const [mode, setMode] = useState('company'); // 'company' | 'app'
    const cards = mode === 'company'
        ? [
            { label: 'Interview Rate', pct: 46, color: '#d97706', count: '11 companies', sep: '→' },
            { label: 'Offer Conversion', pct: 18, color: '#0f6e56', count: '2 of 11 interviewed', sep: '·' },
            { label: 'Rejection Rate', pct: 38, color: '#a32d2d', count: '9 companies', sep: '·' },
            { label: 'Ghosted Rate', pct: 17, color: '#64748b', count: '4 companies', sep: null },
        ]
        : [
            { label: 'Interview Rate', pct: 23, color: '#d97706', count: '7 applications', sep: '→' },
            { label: 'Offer Rate', pct: 6, color: '#0f6e56', count: '2 applications', sep: '→' },
            { label: 'Rejection Rate', pct: 42, color: '#a32d2d', count: '13 applications', sep: '·' },
            { label: 'Awaiting Reply', pct: 29, color: '#9499ae', count: '9 applications', sep: null },
        ];

    return (
        <div className="tut-mock">
            <div className="tut-mock__bar">
                <div className="tut-mock__bar-left">
                    <MockBrandMark />
                    <span className="tut-mock__title">Conversion Funnel</span>
                </div>
                <div className="tut-seg">
                    <button
                        type="button"
                        className={`tut-seg__btn${mode === 'company' ? ' is-active' : ''}`}
                        onClick={() => setMode('company')}
                    >
                        Overall (By Company)
                    </button>
                    <button
                        type="button"
                        className={`tut-seg__btn${mode === 'app' ? ' is-active' : ''}`}
                        onClick={() => setMode('app')}
                    >
                        Current Snapshot (By App)
                    </button>
                </div>
            </div>
            <div className="tut-mock__body">
                <div className="tut-an-funnel-row">
                    {cards.map((c) => (
                        <React.Fragment key={c.label}>
                            <div className="tut-an-funnel-card">
                                <MiniRingMeter pct={c.pct} color={c.color} />
                                <div className="tut-an-funnel-label">{c.label}</div>
                                <div className="tut-an-funnel-count">{c.count}</div>
                            </div>
                            {c.sep && <div className="tut-an-funnel-sep" aria-hidden="true">{c.sep}</div>}
                        </React.Fragment>
                    ))}
                </div>
                <div className="tut-mock__footnote">
                    {mode === 'company'
                        ? 'Deduplicates multiple applications at the same company (31 apps across 24 unique companies).'
                        : 'Counts every individual application row independently (31 total applications).'}
                </div>
            </div>
        </div>
    );
};

/* ============================================================================
 * 10. Interactive AI CV Tailoring Pipeline Mockup
 *     Mirrors TailorPage Deep/Fast segmented switch, progress strip & score badge
 * ============================================================================ */
const AiTailorPipelineMockup = () => {
    const [mode, setMode] = useState('deep'); // 'deep' | 'fast'

    return (
        <div className="tut-mock">
            <div className="tut-mock__bar">
                <div className="tut-mock__bar-left">
                    <MockBrandMark />
                    <span className="tut-mock__title">CV Tailoring Studio — Pipeline &amp; ATS Lift</span>
                </div>
                <div className="tut-seg">
                    <button
                        type="button"
                        className={`tut-seg__btn tut-seg__btn--icon${mode === 'deep' ? ' is-active' : ''}`}
                        onClick={() => setMode('deep')}
                    >
                        <BrainMiniIcon />
                        Deep (3-Stage)
                    </button>
                    <button
                        type="button"
                        className={`tut-seg__btn tut-seg__btn--icon${mode === 'fast' ? ' is-active' : ''}`}
                        onClick={() => setMode('fast')}
                    >
                        <ZapMiniIcon />
                        Fast (Single-Shot)
                    </button>
                </div>
            </div>
            <div className="tut-mock__body tut-pipe-layout">
                <div className="tut-jp-card">
                    <div className="tut-tailor-progress">
                        <div className="tut-tailor-progress__top">
                            <span>{mode === 'deep' ? 'Step 3/3 · ATS Audit & Polish' : 'Step 1/1 · Single-Shot Tailor'}</span>
                            <strong>100%</strong>
                        </div>
                        <div className="tut-tailor-progress__track">
                            <div className="tut-tailor-progress__fill" style={{ width: '100%' }} />
                        </div>
                    </div>

                    <div className="tut-pipe-stages">
                        {mode === 'deep' ? (
                            <>
                                <div className="tut-pipe-step"><strong>1. Strategy &amp; Scoring</strong><small>Extracts JD keywords &amp; maps truthful matches from your CV + Portfolio</small></div>
                                <div className="tut-pipe-step"><strong>2. CV Restructurer</strong><small>Rewrites bullets &amp; reorders highlights for maximum recruiter impact</small></div>
                                <div className="tut-pipe-step"><strong>3. ATS Audit &amp; Polish</strong><small>Verifies clean structure, metrics, and zero invented claims</small></div>
                            </>
                        ) : (
                            <div className="tut-pipe-step"><strong>1. Single-Shot Tailor</strong><small>One fast LLM pass for quick adjustments (~3× fewer tokens, ~6s latency)</small></div>
                        )}
                    </div>
                </div>

                <div className="tut-jp-card tut-ats-card">
                    <span className="tut-tailor-score-badge">
                        Score 71 → {mode === 'deep' ? '90' : '84'}
                    </span>
                    <div className="tut-ats-scores">
                        <span className="tut-ats-old">71</span>
                        <span className="tut-ats-arrow">→</span>
                        <span className="tut-ats-new">{mode === 'deep' ? '90' : '84'}</span>
                    </div>
                    <span className="tut-pill tut-pill--green">{mode === 'deep' ? '+19 pts · Best Quality' : '+13 pts · Fastest'}</span>
                    <div className="tut-ats-kws">
                        {['React', 'TypeScript', 'Node.js', 'PostgreSQL'].map((kw) => (
                            <span key={kw} className="tut-ats-kw">✓ {kw}</span>
                        ))}
                    </div>
                </div>
            </div>
        </div>
    );
};

/* ============================================================================
 * 11. Auto Search Radar + Copyable Google Alerts RSS Queries
 *     Mirrors SearchPage sp-tabs & schedule pill
 * ============================================================================ */
const RSS_SAMPLE_QUERIES = [
    {
        label: 'ATS Boards (High Precision)',
        query: '(site:boards.greenhouse.io OR site:jobs.lever.co OR site:comeet.com) ("Full Stack" OR "Frontend Engineer") -intern -director',
    },
    {
        label: 'Broad Hiring Alerts',
        query: '("Software Engineer" OR "Full-Stack") ("React" OR "Node.js") ("careers" OR "hiring") -intern -staff',
    },
];

const AutoSearchRadarMockup = () => {
    const [copiedIdx, setCopiedIdx] = useState(null);

    const handleCopy = (text, idx) => {
        if (navigator?.clipboard?.writeText) {
            navigator.clipboard.writeText(text).catch(() => {});
        }
        setCopiedIdx(idx);
        setTimeout(() => setCopiedIdx((prev) => (prev === idx ? null : prev)), 1500);
    };

    return (
        <div className="tut-mock">
            <div className="tut-mock__bar">
                <div className="tut-mock__bar-left">
                    <MockBrandMark />
                    <span className="tut-mock__title">Auto Job Search &amp; Ready Google Alerts Queries</span>
                </div>
                <span className="tut-sp-schedule-pill">
                    <span className="tut-sp-schedule-dot" />
                    Auto-polling · Active
                </span>
            </div>
            <div className="tut-mock__body">
                <div className="tut-sp-tabs-bar">
                    <span className="tut-sp-tab is-active">Matches Queue <span className="tut-sp-badge">12</span></span>
                    <span className="tut-sp-tab">Career Sites <span className="tut-sp-badge">5</span></span>
                    <span className="tut-sp-tab">RSS Feeds <span className="tut-sp-badge">3</span></span>
                </div>

                <div className="tut-flow-row" style={{ marginBottom: 12 }}>
                    <div className="tut-jp-card tut-flow-card">
                        <span className="tut-pill tut-pill--info">Career Sites</span>
                        <strong>Direct ATS Scraper</strong>
                        <small>Greenhouse · Lever · Comeet</small>
                    </div>
                    <div className="tut-flow-arrow" aria-hidden="true">+</div>
                    <div className="tut-jp-card tut-flow-card">
                        <span className="tut-pill tut-pill--amber">RSS Feeds</span>
                        <strong>Google Alerts RSS</strong>
                        <small>Scheduled + Poll Now</small>
                    </div>
                    <div className="tut-flow-arrow" aria-hidden="true">→</div>
                    <div className="tut-jp-card tut-flow-card">
                        <span className="tut-pill tut-pill--green">Shared Filters</span>
                        <strong>Unified Matches Queue</strong>
                        <small>Include / Exclude + Fit Score</small>
                    </div>
                </div>

                <div className="tut-jp-card">
                    <div className="tut-jp-card__head">
                        <span className="tut-jp-card__title">Copyable Google Alerts RSS Recipes</span>
                    </div>
                    <div className="tut-query-list">
                        {RSS_SAMPLE_QUERIES.map((item, idx) => (
                            <div key={item.label} className="tut-query-row">
                                <div className="tut-query-content">
                                    <span className="tut-query-label">{item.label}</span>
                                    <code>{item.query}</code>
                                </div>
                                <button
                                    type="button"
                                    className="tut-mini-btn"
                                    onClick={() => handleCopy(item.query, idx)}
                                >
                                    {copiedIdx === idx ? '✓ Copied' : 'Copy'}
                                </button>
                            </div>
                        ))}
                    </div>
                </div>
            </div>
        </div>
    );
};

/* ============================================================================
 * 12. AI Providers Comparison & Fallback Diagram
 *     Mirrors SettingsPage provider-tabs-container + real SVG provider icons
 * ============================================================================ */
const PROVIDERS_DATA = [
    { id: 'groq', name: 'Groq', tier: 'free', speed: 'Ultra-fast', configured: true, bestFor: 'Fast tailoring, email classification, instant replies' },
    { id: 'gemini', name: 'Google Gemini', tier: 'free', speed: 'Fast', configured: true, bestFor: 'Long CVs, Deep 3-stage tailoring, free fallback' },
    { id: 'openai', name: 'OpenAI', tier: 'paid', speed: 'Fast', configured: false, bestFor: 'Polished executive phrasing & nuanced JD matching' },
    { id: 'claude', name: 'Anthropic Claude', tier: 'paid', speed: 'Balanced', configured: false, bestFor: 'Highest-precision Deep CV tailoring & analysis' },
];

const AiProvidersRoutingMockup = () => {
    const [tierFilter, setTierFilter] = useState('all');
    const visible = PROVIDERS_DATA.filter((p) => tierFilter === 'all' || p.tier === tierFilter);

    return (
        <div className="tut-mock">
            <div className="tut-mock__bar">
                <div className="tut-mock__bar-left">
                    <MockBrandMark />
                    <span className="tut-mock__title">Settings → AI Integration (BYOK &amp; Fallback)</span>
                </div>
                <div className="tut-seg">
                    {[
                        { id: 'all', label: 'All (4)' },
                        { id: 'free', label: 'Free Tier' },
                        { id: 'paid', label: 'Paid API' },
                    ].map((t) => (
                        <button
                            key={t.id}
                            type="button"
                            className={`tut-seg__btn${tierFilter === t.id ? ' is-active' : ''}`}
                            onClick={() => setTierFilter(t.id)}
                        >
                            {t.label}
                        </button>
                    ))}
                </div>
            </div>
            <div className="tut-mock__body">
                <div className="tut-prov-tabs-bar">
                    {PROVIDERS_DATA.map((p, idx) => (
                        <span key={p.id} className={`tut-prov-tab${idx === 0 ? ' is-active' : ''}`}>
                            <ProviderMiniIcon provider={p.id} />
                            <span>{p.name.replace('Google ', '').replace('Anthropic ', '')}</span>
                            <span className={`tut-prov-dot${p.configured ? ' is-configured' : ''}`} />
                        </span>
                    ))}
                </div>

                <div className="tut-prov-grid">
                    {visible.map((p) => (
                        <div key={p.id} className="tut-jp-card tut-prov-card">
                            <div className="tut-prov-head">
                                <span className="tut-prov-name">
                                    <ProviderMiniIcon provider={p.id} />
                                    <strong>{p.name}</strong>
                                </span>
                                <span className={`tut-pill ${p.tier === 'free' ? 'tut-pill--green' : 'tut-pill--neutral'}`}>
                                    {p.tier === 'free' ? 'Free Tier' : 'Paid'}
                                </span>
                            </div>
                            <div className="tut-prov-speed">Speed: {p.speed}</div>
                            <div className="tut-prov-desc">{p.bestFor}</div>
                        </div>
                    ))}
                </div>

                <div className="tut-fallback-bar">
                    <span className="tut-pill tut-pill--info">CV Tailoring</span>
                    <span>→</span>
                    <span className="tut-pill tut-pill--green">
                        <ProviderMiniIcon provider="groq" />
                        Primary (Groq)
                    </span>
                    <span>— if 429 / quota —→</span>
                    <span className="tut-pill tut-pill--amber">
                        <ProviderMiniIcon provider="gemini" />
                        Auto-Fallback (Gemini)
                    </span>
                </div>
            </div>
        </div>
    );
};

/* ============================================================================
 * 13. Email Security & Forwarding Pipeline Mockup
 *     Mirrors SettingsPage Mail SMTP Integration & amber email-security-callout
 * ============================================================================ */
const EmailSecurityFlowMockup = () => (
    <div className="tut-mock">
        <div className="tut-mock__bar">
            <div className="tut-mock__bar-left">
                <MockBrandMark />
                <span className="tut-mock__title">Zero-Exposure Email Forwarding Architecture</span>
            </div>
            <span className="tut-pill tut-pill--green">✓ Connected</span>
        </div>
        <div className="tut-mock__body">
            <div className="tut-sec-callout-bar">
                <LockMiniIcon />
                <span>Recommended Setup: Keep your primary inbox 100% private using Gmail XML auto-forwarding into a dedicated proxy inbox.</span>
            </div>
            <div className="tut-flow-row">
                <div className="tut-jp-card tut-flow-card">
                    <span className="tut-pill tut-pill--neutral">Private</span>
                    <strong>Personal Inbox</strong>
                    <small>Never connected to JobPilot</small>
                </div>
                <div className="tut-flow-arrow" aria-hidden="true">→</div>
                <div className="tut-jp-card tut-flow-card">
                    <span className="tut-pill tut-pill--amber">Gmail XML</span>
                    <strong>Job-Only Filter</strong>
                    <small>Forwards ATS &amp; recruiter mail only</small>
                </div>
                <div className="tut-flow-arrow" aria-hidden="true">→</div>
                <div className="tut-jp-card tut-flow-card">
                    <span className="tut-pill tut-pill--info">Isolated</span>
                    <strong>Dedicated Proxy Inbox</strong>
                    <small>App Password (encrypted IMAP)</small>
                </div>
                <div className="tut-flow-arrow" aria-hidden="true">→</div>
                <div className="tut-jp-card tut-flow-card">
                    <span className="tut-pill tut-pill--green">Synced</span>
                    <strong>Tracker + Undo</strong>
                    <small>Auto-adds, updates &amp; logs</small>
                </div>
            </div>
        </div>
    </div>
);

/* ============================================================================
 * 14. SnapJob Keyboard Shortcuts Mockup
 *     Mirrors SettingsPage Extensions tab hero & numbered steps
 * ============================================================================ */
const SnapJobShortcutsMockup = () => (
    <div className="tut-mock">
        <div className="tut-mock__bar">
            <div className="tut-mock__bar-left">
                <img src="/snapjob-icon.png" alt="" className="tut-mock__brand-icon" width="18" height="18" />
                <span className="tut-mock__title">SnapJob for Chrome — 2-Shortcut Capture</span>
            </div>
            <span className="tut-pill tut-pill--green">Recommended</span>
        </div>
        <div className="tut-mock__body">
            <div className="tut-ext-steps-grid">
                <div className="tut-jp-card tut-ext-step">
                    <span className="tut-ext-step__num">1</span>
                    <div>
                        <strong>Open Any Job Page</strong>
                        <small>LinkedIn, Workday, Greenhouse, Lever, Comeet…</small>
                    </div>
                </div>
                <div className="tut-jp-card tut-ext-step">
                    <span className="tut-ext-step__num">2</span>
                    <div>
                        <div className="tut-kbd-row">
                            <kbd className="jp-kbd">Alt</kbd> + <kbd className="jp-kbd">Shift</kbd> + <kbd className="jp-kbd">C</kbd>
                        </div>
                        <small>Captures Company, Role, Location, URL &amp; full JD</small>
                    </div>
                </div>
                <div className="tut-jp-card tut-ext-step">
                    <span className="tut-ext-step__num">3</span>
                    <div>
                        <div className="tut-kbd-row">
                            <kbd className="jp-kbd">Ctrl</kbd> + <kbd className="jp-kbd">V</kbd>
                        </div>
                        <small>Auto-fills New Application or AI Tailor instantly</small>
                    </div>
                </div>
            </div>
        </div>
    </div>
);

const MOCKUP_REGISTRY = {
    'notifications-sync': NotificationsSyncMockup,
    'dashboard-overview': DashboardOverviewMockup,
    'new-app-autofill': NewAppAutoFillMockup,
    'csv-conflict-diff': CsvConflictMockup,
    'cv-formatting': CvFormattingMockup,
    'interview-dossier': InterviewDossierMockup,
    'interview-flashcards': InterviewFlashcardsMockup,
    'network-flow': NetworkFlowMockup,
    'analytics-funnel': AnalyticsFunnelMockup,
    'ai-tailor-pipeline': AiTailorPipelineMockup,
    'auto-search-radar': AutoSearchRadarMockup,
    'ai-providers-routing': AiProvidersRoutingMockup,
    'email-security-flow': EmailSecurityFlowMockup,
    'snapjob-shortcuts': SnapJobShortcutsMockup,
};

const TutorialMockupRenderer = ({ id, caption }) => {
    const Component = MOCKUP_REGISTRY[id];
    if (!Component) return null;
    return (
        <figure className="tut-mockup-figure">
            <Component />
            {caption && <figcaption className="tut-mockup-caption">{caption}</figcaption>}
        </figure>
    );
};

export default TutorialMockupRenderer;
