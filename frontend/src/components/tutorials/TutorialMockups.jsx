import React, { useState } from 'react';

/* ============================================================================
 * 1. Interactive Notifications -> Applications Table Sync Mockup
 *    Demonstrates Suggested, Auto-Added (LinkedIn), and Rejected + Undo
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
                    <span className="tut-mock__dot tut-mock__dot--red" />
                    <span className="tut-mock__dot tut-mock__dot--amber" />
                    <span className="tut-mock__dot tut-mock__dot--green" />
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
                {/* Left: Notifications Feed */}
                <div className="tut-sync-col">
                    <div className="tut-mock__subhead">Dashboard · Email Sync Notifications</div>

                    {showCard('suggested') && (
                        <div className={`tut-notif tut-notif--amber${suggestedState !== 'pending' ? ' is-resolved' : ''}`}>
                            <div className="tut-notif__top">
                                <span className="tut-pill tut-pill--amber">Suggested</span>
                                <span className="tut-notif__time">4m ago</span>
                            </div>
                            <div className="tut-notif__title">Monday.com — Senior Frontend Engineer</div>
                            <div className="tut-notif__desc">
                                {suggestedState === 'pending' && 'Recruiter reply detected from talent@monday.com (not yet in Applications).'}
                                {suggestedState === 'added' && 'Confirmed! Added to your Applications Table below.'}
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
                                            className="tut-mini-btn tut-mini-btn--danger-outline"
                                            onClick={() => setAutoAddedUndone(true)}
                                        >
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
                        <div className="tut-notif tut-notif--danger">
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
                                    className="tut-mini-btn tut-mini-btn--primary"
                                    onClick={() => { setRejectedUndone((v) => !v); flashRow('figma'); }}
                                >
                                    {rejectedUndone ? 'Re-apply Rejected' : 'Undo Status'}
                                </button>
                            </div>
                        </div>
                    )}
                </div>

                {/* Right: Synchronized Applications Table */}
                <div className="tut-sync-col">
                    <div className="tut-mock__subhead">
                        Applications Table ({rows.length} rows)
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
 * 2. Dashboard Overview Mockup (Calendar + Upcoming Interviews + Suggestions + Msg)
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
                    <span className="tut-mock__dot tut-mock__dot--red" />
                    <span className="tut-mock__dot tut-mock__dot--amber" />
                    <span className="tut-mock__dot tut-mock__dot--green" />
                    <span className="tut-mock__title">Dashboard Command Center</span>
                </div>
                <div className="tut-cmd-strip">
                    <span className="tut-pill tut-pill--neutral">+ Contact</span>
                    <span className="tut-pill tut-pill--neutral">Quick Search</span>
                    <span className="tut-pill tut-pill--info">+ Application</span>
                </div>
            </div>
            <div className="tut-mock__body tut-dash-grid">
                <div className="tut-dash-card">
                    <div className="tut-mock__subhead">Interactive Schedule (click 19 or 24)</div>
                    <div className="tut-mini-cal">
                        {[16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27].map((d) => {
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
                            <strong>{activeEvent.company}</strong> · {activeEvent.stage}
                            <span>{activeEvent.time}</span>
                        </div>
                    )}
                </div>

                <div className="tut-dash-card">
                    <div className="tut-mock__subhead">Upcoming Interviews</div>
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
                    <div className="tut-mock__subhead" style={{ marginTop: 10 }}>Role Suggestions &amp; Quick Outreach</div>
                    <div className="tut-up-row">
                        <div>
                            <strong>Wiz — Frontend Eng</strong>
                            <small>Fit 91% · Maya Cohen (Referral)</small>
                        </div>
                        <span className="tut-pill tut-pill--amber">Draft Msg</span>
                    </div>
                </div>
            </div>
        </div>
    );
};

/* ============================================================================
 * 3. Interactive New Application & Fetch Auto-Fill Mockup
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
                    <span className="tut-mock__dot tut-mock__dot--red" />
                    <span className="tut-mock__dot tut-mock__dot--amber" />
                    <span className="tut-mock__dot tut-mock__dot--green" />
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

                {mode === 'working' && fetched && (
                    <div className="tut-banner tut-banner--green">
                        ✓ Auto-filled 4 empty fields (Company, Role, Location, Description). Your existing personal note was preserved.
                    </div>
                )}

                {mode === 'blocked' && fetched && !pastedViaSnap && (
                    <div className="tut-banner tut-banner--amber">
                        <span>⚠ This Workday portal blocks server-side scraping. Capture it locally with SnapJob:</span>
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
                        <label>Role Title *</label>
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
    );
};

/* ============================================================================
 * 4. Interactive Pipeline Filters & CSV Conflict Resolver Mockup
 * ============================================================================ */
const CsvConflictMockup = () => {
    const [activeFilter, setActiveFilter] = useState('All');
    const [resolution, setResolution] = useState('merge');

    return (
        <div className="tut-mock">
            <div className="tut-mock__bar">
                <div className="tut-mock__bar-left">
                    <span className="tut-mock__dot tut-mock__dot--red" />
                    <span className="tut-mock__dot tut-mock__dot--amber" />
                    <span className="tut-mock__dot tut-mock__dot--green" />
                    <span className="tut-mock__title">Pipeline Filters &amp; CSV Duplicate Conflict Resolver</span>
                </div>
            </div>
            <div className="tut-mock__body">
                <div className="tut-kpi-strip">
                    {[
                        { label: 'All', count: 18 },
                        { label: 'Active', count: 9 },
                        { label: 'Interviews', count: 4 },
                        { label: 'Archived', count: 5 },
                    ].map((k) => (
                        <button
                            key={k.label}
                            type="button"
                            className={`tut-kpi-chip${activeFilter === k.label ? ' is-active' : ''}`}
                            onClick={() => setActiveFilter(k.label)}
                        >
                            <span>{k.label}</span>
                            <strong>{k.count}</strong>
                        </button>
                    ))}
                </div>

                <div className="tut-conflict-card">
                    <div className="tut-conflict-head">
                        <div>
                            <span className="tut-pill tut-pill--amber">Duplicate Match (Date-Only)</span>
                            <strong>Wiz · Senior Full-Stack Engineer</strong>
                        </div>
                        <small>CSV Date <code>2026-03-14</code> = Existing <code>2026-03-14 16:42</code></small>
                    </div>

                    <div className="tut-diff-rows">
                        <div className="tut-diff-row">
                            <span className="tut-diff-key">Status</span>
                            <span className="tut-diff-old">Applied</span>
                            <span className="tut-diff-arrow">→</span>
                            <span className="tut-diff-new">Interviewing</span>
                        </div>
                        <div className="tut-diff-row">
                            <span className="tut-diff-key">Job Description</span>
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
    );
};

/* ============================================================================
 * 5. Interactive CV Formatting Do vs. Don't + Section Reorder Mockup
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
                    <span className="tut-mock__dot tut-mock__dot--red" />
                    <span className="tut-mock__dot tut-mock__dot--amber" />
                    <span className="tut-mock__dot tut-mock__dot--green" />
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

                <div className="tut-order-box">
                    <div className="tut-mock__subhead">Section Order (click ↑ / ↓)</div>
                    {sections.map((sec, idx) => (
                        <div key={sec} className="tut-order-item">
                            <span>{idx + 1}. {sec}</span>
                            <div className="tut-order-btns">
                                <button type="button" className="tut-icon-btn" onClick={() => moveSection(idx, -1)} disabled={idx === 0} aria-label={`Move ${sec} up`}>↑</button>
                                <button type="button" className="tut-icon-btn" onClick={() => moveSection(idx, 1)} disabled={idx === sections.length - 1} aria-label={`Move ${sec} down`}>↓</button>
                            </div>
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
};

/* ============================================================================
 * 6. Interactive Add Interview Insight Form -> Resulting Company Dossier Mockup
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
                    <span className="tut-mock__dot tut-mock__dot--red" />
                    <span className="tut-mock__dot tut-mock__dot--amber" />
                    <span className="tut-mock__dot tut-mock__dot--green" />
                    <span className="tut-mock__title">Add Interview Insight Form → Resulting Company Dossier</span>
                </div>
            </div>

            <div className="tut-mock__body tut-dossier-split">
                {/* Left: Add Insight Form */}
                <div className="tut-dossier-form">
                    <div className="tut-mock__subhead">1. Add Interview Insight (Example)</div>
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

                {/* Right: Resulting Company Dossier */}
                <div className="tut-dossier-result">
                    <div className="tut-mock__subhead">2. Resulting Company Dossier View</div>
                    <div className="tut-dossier-frame">
                        <div className="tut-dossier-rail">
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
                    <span className="tut-mock__dot tut-mock__dot--red" />
                    <span className="tut-mock__dot tut-mock__dot--amber" />
                    <span className="tut-mock__dot tut-mock__dot--green" />
                    <span className="tut-mock__title">Pre-Interview Flashcard Deck</span>
                </div>
                <span className="tut-pill tut-pill--neutral">{idx + 1} / {FLASHCARDS_DEMO.length}</span>
            </div>
            <div className="tut-mock__body tut-flash-wrap">
                <div className={`tut-flash-card tut-flash-card--${card.type}`}>
                    <div className="tut-flash-card__meta">
                        <span className={`tut-pill ${card.type === 'keep' ? 'tut-pill--green' : 'tut-pill--amber'}`}>
                            {card.type === 'keep' ? '✓ Keep Doing' : '▲ To Improve'}
                        </span>
                        <span>{card.company} · {card.round}</span>
                    </div>
                    <p className="tut-flash-card__text">{card.text}</p>
                </div>
                <div className="tut-flash-nav">
                    <button
                        type="button"
                        className="tut-mini-btn"
                        onClick={() => setIdx((i) => (i - 1 + FLASHCARDS_DEMO.length) % FLASHCARDS_DEMO.length)}
                    >
                        ← Previous Card
                    </button>
                    <button
                        type="button"
                        className="tut-mini-btn tut-mini-btn--primary"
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
 * ============================================================================ */
const NetworkFlowMockup = () => (
    <div className="tut-mock">
        <div className="tut-mock__bar">
            <div className="tut-mock__bar-left">
                <span className="tut-mock__dot tut-mock__dot--red" />
                <span className="tut-mock__dot tut-mock__dot--amber" />
                <span className="tut-mock__dot tut-mock__dot--green" />
                <span className="tut-mock__title">Cross-App Referral Flow</span>
            </div>
        </div>
        <div className="tut-mock__body tut-flow-row">
            <div className="tut-flow-node">
                <span className="tut-pill tut-pill--info">1. Network Edge</span>
                <strong>Maya Cohen @ Wiz</strong>
                <small>Engineering Manager · via Daniel</small>
            </div>
            <div className="tut-flow-arrow" aria-hidden="true">→</div>
            <div className="tut-flow-node">
                <span className="tut-pill tut-pill--green">2. Applications</span>
                <strong>Referral Badge</strong>
                <small>1-click autocomplete in + New App</small>
            </div>
            <div className="tut-flow-arrow" aria-hidden="true">→</div>
            <div className="tut-flow-node">
                <span className="tut-pill tut-pill--amber">3. Auto Search</span>
                <strong>Warm Match Alert</strong>
                <small>Highlights Wiz roles automatically</small>
            </div>
            <div className="tut-flow-arrow" aria-hidden="true">→</div>
            <div className="tut-flow-node">
                <span className="tut-pill tut-pill--info">4. Analytics</span>
                <strong>+2.8× Interview Lift</strong>
                <small>Tracks referral vs. cold ROI</small>
            </div>
        </div>
    </div>
);

/* ============================================================================
 * 9. Interactive Analytics Funnel Toggle Mockup
 * ============================================================================ */
const AnalyticsFunnelMockup = () => {
    const [mode, setMode] = useState('company'); // 'company' | 'app'
    const data = mode === 'company'
        ? [
            { stage: 'Applied', count: 24, pct: 100 },
            { stage: 'Screening', count: 11, pct: 46 },
            { stage: 'Interviewing', count: 7, pct: 29 },
            { stage: 'Offer', count: 2, pct: 8 },
        ]
        : [
            { stage: 'Applied', count: 31, pct: 100 },
            { stage: 'Screening', count: 12, pct: 39 },
            { stage: 'Interviewing', count: 7, pct: 23 },
            { stage: 'Offer', count: 2, pct: 6 },
        ];

    return (
        <div className="tut-mock">
            <div className="tut-mock__bar">
                <div className="tut-mock__bar-left">
                    <span className="tut-mock__dot tut-mock__dot--red" />
                    <span className="tut-mock__dot tut-mock__dot--amber" />
                    <span className="tut-mock__dot tut-mock__dot--green" />
                    <span className="tut-mock__title">Conversion Funnel Mode</span>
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
                <div className="tut-funnel-list">
                    {data.map((d) => (
                        <div key={d.stage} className="tut-funnel-row">
                            <span className="tut-funnel-label">{d.stage}</span>
                            <div className="tut-funnel-track">
                                <div className="tut-funnel-fill" style={{ width: `${d.pct}%` }} />
                            </div>
                            <span className="tut-funnel-val"><strong>{d.count}</strong> ({d.pct}%)</span>
                        </div>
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
 * ============================================================================ */
const AiTailorPipelineMockup = () => {
    const [mode, setMode] = useState('deep'); // 'deep' | 'fast'

    return (
        <div className="tut-mock">
            <div className="tut-mock__bar">
                <div className="tut-mock__bar-left">
                    <span className="tut-mock__dot tut-mock__dot--red" />
                    <span className="tut-mock__dot tut-mock__dot--amber" />
                    <span className="tut-mock__dot tut-mock__dot--green" />
                    <span className="tut-mock__title">Tailoring Pipeline &amp; ATS Score Lift</span>
                </div>
                <div className="tut-seg">
                    <button
                        type="button"
                        className={`tut-seg__btn${mode === 'deep' ? ' is-active' : ''}`}
                        onClick={() => setMode('deep')}
                    >
                        Deep (3-Stage)
                    </button>
                    <button
                        type="button"
                        className={`tut-seg__btn${mode === 'fast' ? ' is-active' : ''}`}
                        onClick={() => setMode('fast')}
                    >
                        Fast (Single-Shot)
                    </button>
                </div>
            </div>
            <div className="tut-mock__body tut-pipe-layout">
                <div className="tut-pipe-stages">
                    {mode === 'deep' ? (
                        <>
                            <div className="tut-pipe-step"><strong>1. Strategy &amp; Gap Map</strong><small>Extracts JD keywords &amp; maps truthful matches from your CV + Portfolio</small></div>
                            <div className="tut-pipe-step"><strong>2. Content Restructurer</strong><small>Rewrites bullets &amp; reorders highlights for maximum recruiter impact</small></div>
                            <div className="tut-pipe-step"><strong>3. ATS Polish &amp; Audit</strong><small>Verifies clean structure, metrics, and zero invented claims</small></div>
                        </>
                    ) : (
                        <div className="tut-pipe-step"><strong>1. Single-Shot Tailor</strong><small>One fast LLM pass for quick adjustments (~3× fewer tokens, ~6s latency)</small></div>
                    )}
                </div>

                <div className="tut-ats-card">
                    <span className="tut-mock__subhead">ATS Role-Fit Lift</span>
                    <div className="tut-ats-scores">
                        <span className="tut-ats-old">71</span>
                        <span className="tut-ats-arrow">→</span>
                        <span className="tut-ats-new">{mode === 'deep' ? '90' : '84'}</span>
                    </div>
                    <span className="tut-pill tut-pill--green">{mode === 'deep' ? '+19 pts · Best Quality' : '+13 pts · Fastest'}</span>
                </div>
            </div>
        </div>
    );
};

/* ============================================================================
 * 11. Auto Search Radar + Copyable Google Alerts RSS Queries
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
                    <span className="tut-mock__dot tut-mock__dot--red" />
                    <span className="tut-mock__dot tut-mock__dot--amber" />
                    <span className="tut-mock__dot tut-mock__dot--green" />
                    <span className="tut-mock__title">Job Radar Pipeline &amp; Ready Google Alerts Queries</span>
                </div>
            </div>
            <div className="tut-mock__body">
                <div className="tut-flow-row" style={{ marginBottom: 14 }}>
                    <div className="tut-flow-node">
                        <span className="tut-pill tut-pill--info">Career Sites</span>
                        <strong>Direct ATS Scraper</strong>
                        <small>Greenhouse · Lever · Comeet</small>
                    </div>
                    <div className="tut-flow-arrow" aria-hidden="true">+</div>
                    <div className="tut-flow-node">
                        <span className="tut-pill tut-pill--amber">RSS Feeds</span>
                        <strong>Google Alerts RSS</strong>
                        <small>Scheduled + Poll Now</small>
                    </div>
                    <div className="tut-flow-arrow" aria-hidden="true">→</div>
                    <div className="tut-flow-node">
                        <span className="tut-pill tut-pill--green">Shared Filters</span>
                        <strong>Unified Matches Queue</strong>
                        <small>Include / Exclude + Fit Score</small>
                    </div>
                </div>

                <div className="tut-mock__subhead">Copyable Google Alerts RSS Recipes</div>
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
    );
};

/* ============================================================================
 * 12. AI Providers Comparison & Fallback Diagram
 * ============================================================================ */
const PROVIDERS_DATA = [
    { name: 'Groq', tier: 'free', speed: 'Ultra-fast', bestFor: 'Fast tailoring, email classification, instant replies' },
    { name: 'Google Gemini', tier: 'free', speed: 'Fast', bestFor: 'Long CVs, Deep 3-stage tailoring, free fallback' },
    { name: 'OpenAI', tier: 'paid', speed: 'Fast', bestFor: 'Polished executive phrasing & nuanced JD matching' },
    { name: 'Anthropic Claude', tier: 'paid', speed: 'Balanced', bestFor: 'Highest-precision Deep CV tailoring & analysis' },
];

const AiProvidersRoutingMockup = () => {
    const [tierFilter, setTierFilter] = useState('all');
    const visible = PROVIDERS_DATA.filter((p) => tierFilter === 'all' || p.tier === tierFilter);

    return (
        <div className="tut-mock">
            <div className="tut-mock__bar">
                <div className="tut-mock__bar-left">
                    <span className="tut-mock__dot tut-mock__dot--red" />
                    <span className="tut-mock__dot tut-mock__dot--amber" />
                    <span className="tut-mock__dot tut-mock__dot--green" />
                    <span className="tut-mock__title">BYOK Providers &amp; Auto-Fallback Routing</span>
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
                <div className="tut-prov-grid">
                    {visible.map((p) => (
                        <div key={p.name} className="tut-prov-card">
                            <div className="tut-prov-head">
                                <strong>{p.name}</strong>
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
                    <span className="tut-pill tut-pill--info">Feature Call</span>
                    <span>→</span>
                    <span className="tut-pill tut-pill--green">Primary (e.g. Groq)</span>
                    <span>— if 429 / quota —→</span>
                    <span className="tut-pill tut-pill--amber">Auto-Fallback (e.g. Gemini)</span>
                </div>
            </div>
        </div>
    );
};

/* ============================================================================
 * 13. Email Security & Forwarding Pipeline Mockup
 * ============================================================================ */
const EmailSecurityFlowMockup = () => (
    <div className="tut-mock">
        <div className="tut-mock__bar">
            <div className="tut-mock__bar-left">
                <span className="tut-mock__dot tut-mock__dot--red" />
                <span className="tut-mock__dot tut-mock__dot--amber" />
                <span className="tut-mock__dot tut-mock__dot--green" />
                <span className="tut-mock__title">Zero-Exposure Email Forwarding Architecture</span>
            </div>
        </div>
        <div className="tut-mock__body tut-flow-row">
            <div className="tut-flow-node">
                <span className="tut-pill tut-pill--neutral">Private</span>
                <strong>Personal Inbox</strong>
                <small>Never connected to JobPilot</small>
            </div>
            <div className="tut-flow-arrow" aria-hidden="true">→</div>
            <div className="tut-flow-node">
                <span className="tut-pill tut-pill--amber">Gmail XML</span>
                <strong>Job-Only Filter</strong>
                <small>Forwards ATS &amp; recruiter mail only</small>
            </div>
            <div className="tut-flow-arrow" aria-hidden="true">→</div>
            <div className="tut-flow-node">
                <span className="tut-pill tut-pill--info">Isolated</span>
                <strong>Dedicated Proxy Inbox</strong>
                <small>App Password (encrypted IMAP)</small>
            </div>
            <div className="tut-flow-arrow" aria-hidden="true">→</div>
            <div className="tut-flow-node">
                <span className="tut-pill tut-pill--green">Synced</span>
                <strong>Tracker + Undo</strong>
                <small>Auto-adds, updates &amp; logs</small>
            </div>
        </div>
    </div>
);

/* ============================================================================
 * 14. SnapJob Keyboard Shortcuts Mockup
 * ============================================================================ */
const SnapJobShortcutsMockup = () => (
    <div className="tut-mock">
        <div className="tut-mock__bar">
            <div className="tut-mock__bar-left">
                <span className="tut-mock__dot tut-mock__dot--red" />
                <span className="tut-mock__dot tut-mock__dot--amber" />
                <span className="tut-mock__dot tut-mock__dot--green" />
                <span className="tut-mock__title">SnapJob 2-Shortcut Capture</span>
            </div>
        </div>
        <div className="tut-mock__body tut-flow-row">
            <div className="tut-flow-node">
                <span className="tut-pill tut-pill--neutral">Step 1</span>
                <strong>Open Any Job Page</strong>
                <small>LinkedIn, Workday, Greenhouse…</small>
            </div>
            <div className="tut-flow-arrow" aria-hidden="true">→</div>
            <div className="tut-flow-node">
                <span className="tut-pill tut-pill--info">Step 2</span>
                <div className="tut-kbd-row">
                    <kbd>Alt</kbd> + <kbd>Shift</kbd> + <kbd>C</kbd>
                </div>
                <small>Captures Company, Role, URL &amp; JD</small>
            </div>
            <div className="tut-flow-arrow" aria-hidden="true">→</div>
            <div className="tut-flow-node">
                <span className="tut-pill tut-pill--green">Step 3</span>
                <div className="tut-kbd-row">
                    <kbd>Ctrl</kbd> + <kbd>V</kbd>
                </div>
                <small>Auto-fills New Application or Tailor</small>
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
