import { useToast } from '../components/ToastProvider';
import React, { useState, useMemo, useEffect, useDeferredValue } from 'react';
import { useApplications } from '../hooks/useApplications';
import { useSettings } from '../hooks/useSettings';
import { useProfile } from '../hooks/useProfile';
import { useContacts } from '../hooks/useContacts';
import ApplicationDetailPage from './ApplicationDetailPage';
import { statusBadgeClass, formatDate, isActiveStatus, isArchivedStatus, getApplicationSortTimestamp } from '../utils/helpers';
import PageLoader from '../components/PageLoader';
import RejectModal from '../components/RejectModal';
import ConflictModal from '../components/ConflictModal';
import ContactAutocompleteInput from '../components/ContactAutocompleteInput';
import { GHOSTING_THRESHOLD_DAYS, APPLICATION_STATUSES, INTERVIEW_STAGES } from '../utils/constants';

const createInitialAppForm = (defaultCv = '') => ({
    COMPANY: '',
    ROLE_ID: '',
    STATUS: 'Applied',
    STAGE: '',
    LINK: '',
    INFO: '',
    DATE: new Date().toISOString().split('T')[0],
    CV_FILE: defaultCv,
    REFERAL: '',
    LOCATION: '',
});

const ApplicationsPage = ({ initialAppId = null, onInitialAppConsumed }) => {
    const { addToast } = useToast();
    const { applications, stats, status, handleUpload, updateApplication, addApplication, isAdding, loading, conflict, handleConflictResolution, dismissedGhostings, dismissGhosting } = useApplications();
    const { settings } = useSettings();
    const { profile } = useProfile();
    const { contacts = [] } = useContacts();

    const networkCompanies = useMemo(() => {
        const seen = new Set();
        const result = [];
        for (const c of contacts) {
            const name = (c?.company || '').trim();
            if (!name) continue;
            const key = name.toLowerCase();
            if (!seen.has(key)) {
                seen.add(key);
                result.push(name);
            }
        }
        return result.sort((a, b) => a.localeCompare(b));
    }, [contacts]);

    // UI State
    const [viewingAppId, setViewingAppId] = useState(initialAppId);
    const [prevInitialAppId, setPrevInitialAppId] = useState(initialAppId);
    const [searchTerm, setSearchTerm] = useState('');
    const [filterType, setFilterType] = useState('active'); // 'all' | 'active' | 'interview' | 'archived'
    const [isAddModalOpen, setIsAddModalOpen] = useState(false);
    const [rejectModalApp, setRejectModalApp] = useState(null);

    if (initialAppId != null && initialAppId !== prevInitialAppId) {
        setPrevInitialAppId(initialAppId);
        setViewingAppId(initialAppId);
    }

    useEffect(() => {
        if (initialAppId != null) {
            onInitialAppConsumed?.();
        }
    }, [initialAppId, onInitialAppConsumed]);


    const [newAppForm, setNewAppForm] = useState(() => createInitialAppForm(''));
    const [cvFileOverride, setCvFileOverride] = useState(null);
    const effectiveCvFile = cvFileOverride !== null ? cvFileOverride : (profile?.cv || '');

    const openAddModal = () => {
        setCvFileOverride(null);
        setNewAppForm(createInitialAppForm(''));
        setIsAddModalOpen(true);
    };

    // Sorting State
    const [sortBy, setSortBy] = useState('date');
    const [sortOrder, setSortOrder] = useState('desc'); // 'desc' (Newest) or 'asc' (Oldest)

    const currentApp = applications.find(a => a.id === viewingAppId);

    const getFitScore = (app) => app.fit_analysis_ai?.ai_score ?? app.fit_score_deterministic ?? null;
    const deferredSearchTerm = useDeferredValue(searchTerm);

    // Pre-sort once per applications/sort change (O(N) timestamp extraction; 0 sorting on search keystrokes)
    const sortedApplications = useMemo(() => {
        const decorated = applications.map((app) => ({
            app,
            sortTs: getApplicationSortTimestamp(app),
            fitScore: getFitScore(app),
            idNum: Number(app.id) || 0,
        }));

        decorated.sort((a, b) => {
            if (sortBy === 'fit') {
                if (a.fitScore == null && b.fitScore == null) {
                    return b.sortTs !== a.sortTs ? b.sortTs - a.sortTs : b.idNum - a.idNum;
                }
                if (a.fitScore == null) return 1;
                if (b.fitScore == null) return -1;
                const diff = sortOrder === 'desc' ? b.fitScore - a.fitScore : a.fitScore - b.fitScore;
                if (diff !== 0) return diff;
                return b.sortTs !== a.sortTs ? b.sortTs - a.sortTs : b.idNum - a.idNum;
            }
            let comparison = 0;
            if (sortBy === 'date') {
                comparison = b.sortTs !== a.sortTs ? b.sortTs - a.sortTs : b.idNum - a.idNum;
            } else {
                comparison = (a.app.STATUS || '').localeCompare(b.app.STATUS || '');
            }
            return sortOrder === 'desc' ? comparison : -comparison;
        });

        return decorated.map((item) => item.app);
    }, [applications, sortBy, sortOrder]);

    // Filtering Logic (runs cheaply over already-sorted array)
    const filteredApplications = useMemo(() => {
        const query = deferredSearchTerm.trim().toLowerCase();
        if (query) {
            return sortedApplications.filter(
                (app) =>
                    (app.COMPANY || '').toLowerCase().includes(query) ||
                    (app.ROLE_ID || '').toLowerCase().includes(query)
            );
        }

        return sortedApplications.filter((app) => {
            const status = (app.STATUS || '').toLowerCase();
            switch (filterType) {
                case 'active':
                    return isActiveStatus(app.STATUS);
                case 'interview':
                    return status.includes('interview') || status.includes('phone') || status.includes('tech');
                case 'archived':
                    return isArchivedStatus(app.STATUS);
                case 'all':
                default:
                    return true;
            }
        });
    }, [sortedApplications, deferredSearchTerm, filterType]);

    if (loading) return <PageLoader label="Loading applications…" />;

    if (viewingAppId && currentApp) {
        return (
            <>
                <ApplicationDetailPage
                    app={currentApp}
                    onBack={() => setViewingAppId(null)}
                    onUpdate={updateApplication}
                    dismissedGhostings={dismissedGhostings}
                    dismissGhosting={dismissGhosting}
                />
                {conflict && <ConflictModal conflict={conflict} onResolve={handleConflictResolution} />}
            </>
        );
    }

    return (
        <div className="section">
            {/* Interactive Stats Bar with Selection Indicators */}
            <div className="stats-bar apps-stats-bar">
                <div
                    className={`stat-card ${filterType === 'active' ? 'selected-stat' : ''}`}
                    onClick={() => setFilterType('active')}
                >
                    <div className="stat-num" style={{ color: 'var(--accent)' }}>{stats.active}</div>
                    <div className="stat-lbl">Active</div>
                </div>

                <div
                    className={`stat-card ${filterType === 'interview' ? 'selected-stat' : ''}`}
                    onClick={() => setFilterType('interview')}
                >
                    <div className="stat-num" style={{ color: 'var(--success-c)' }}>{stats.interview}</div>
                    <div className="stat-lbl">Interviews</div>
                </div>

                <div
                    className={`stat-card ${filterType === 'archived' ? 'selected-stat-danger' : ''}`}
                    onClick={() => setFilterType('archived')}
                >
                    <div className="stat-num" style={{ color: 'var(--danger-c)' }}>
                        {stats.archived}
                    </div>
                    <div className="stat-lbl">Archived</div>
                </div>

                <div
                    className={`stat-card ${filterType === 'all' ? 'selected-stat' : ''}`}
                    onClick={() => setFilterType('all')}
                >
                    <div className="stat-num">{stats.total}</div>
                    <div className="stat-lbl">Total<span className="desktop-only-inline"> Tracking</span></div>
                </div>
            </div>

            {/* Toolbar: Search + Sort Logic */}
            <div className="toolbar apps-toolbar">
                <input
                    type="text"
                    placeholder="Search company or role..."
                    className="search-input"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                />

                <div className="sort-group">
                    <select className="sort-select" value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
                        <option value="date">Sort by Date</option>
                        <option value="status">Sort by Status</option>
                        <option value="fit">Sort by Fit Score</option>
                    </select>
                    <button
                        className="btn-sort-dir"
                        onClick={() => setSortOrder(prev => prev === 'desc' ? 'asc' : 'desc')}
                    >
                        {sortBy === 'fit'
                            ? (sortOrder === 'desc' ? '↓ Highest' : '↑ Lowest')
                            : sortBy === 'status'
                                ? (sortOrder === 'desc' ? '↓ A–Z' : '↑ Z–A')
                                : (sortOrder === 'desc' ? '↓ Newest' : '↑ Oldest')}
                    </button>
                </div>

                <div style={{ display: 'flex', gap: '8px' }}>
                    <button className="btn btn-primary btn-sm" onClick={openAddModal}>
                        + New Application
                    </button>
                    <label className="btn btn-primary btn-sm" htmlFor="app-csv" style={{ cursor: 'pointer', margin: 0, display: 'inline-block', lineHeight: 'normal' }}>
                        Import CSV
                        <input id="app-csv" type="file" accept=".csv" onChange={handleUpload} style={{ display: 'none' }} />
                    </label>
                </div>
            </div>

            {status && <div className="status-msg" style={{ marginBottom: '20px' }}>{status}</div>}

            {/* Table with Inline Update and Details Link */}
            <div className="tbl-wrap apps-tbl-wrap">
                <table>
                    <thead>
                        <tr>
                            <th>Company</th>
                            <th>Role ID</th>
                            <th>Last Updated</th>
                            <th>Status</th>
                            {filterType !== 'archived' && <th>Stage</th>}
                            <th style={{ textAlign: 'center' }}>Fit</th>
                        </tr>
                    </thead>
                    <tbody>
                        {filteredApplications.map((app) => {
                            const isAppActive = isActiveStatus(app.STATUS);
                            const daysSinceActivity = app.LAST_ACTIVITY_DATE ? Math.floor((new Date() - new Date(app.LAST_ACTIVITY_DATE)) / (1000 * 60 * 60 * 24)) : 0;
                            const isGhosting = isAppActive && daysSinceActivity >= GHOSTING_THRESHOLD_DAYS && !dismissedGhostings[app.id];
                            const fitScore = getFitScore(app);

                            return (
                            <tr 
                                key={app.id} 
                                onClick={() => setViewingAppId(app.id)}
                                style={{ cursor: 'pointer' }}
                                className="clickable-row"
                            >
                                <td style={{ fontWeight: '600' }}>{app.COMPANY}</td>
                                <td style={{ fontFamily: 'monospace', fontSize: '11px' }}>{app.ROLE_ID}</td>
                                <td
                                    style={{ fontSize: '11px' }}
                                    title={(() => {
                                        const lastFmt = formatDate(app.LAST_STATUS_DATE || app.DATE, settings?.timezone);
                                        const appliedFmt = formatDate(app.APPLIED_DATE || app.DATE, settings?.timezone);
                                        return appliedFmt && lastFmt && appliedFmt !== lastFmt
                                            ? `Applied: ${appliedFmt}`
                                            : undefined;
                                    })()}
                                >
                                    {formatDate(app.LAST_STATUS_DATE || app.DATE, settings?.timezone) || '—'}
                                </td>
                                <td style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                                    <select
                                        className={`status-select-table ${statusBadgeClass(app.STATUS)}`}
                                        value={
                                            APPLICATION_STATUSES
                                                .find(opt => opt.toLowerCase() === app.STATUS?.toLowerCase()) || app.STATUS || 'Applied'
                                        }
                                        onChange={(e) => {
                                            const newStatus = e.target.value;
                                            if (newStatus === 'Rejected') {
                                                setRejectModalApp(app);


                                            } else {
                                                updateApplication(app.id, newStatus, app.STAGE);
                                            }
                                        }}
                                        onClick={(e) => e.stopPropagation()}
                                        style={{ margin: 0, width: '130px' }}
                                    >
                                        {APPLICATION_STATUSES.map(statusOpt => (
                                            <option key={statusOpt} value={statusOpt}>{statusOpt}</option>
                                        ))}
                                    </select>
                                    {isGhosting && (
                                        <button 
                                            title={`No updates in ${daysSinceActivity} days. Consider marking as Ignored.`}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                updateApplication(app.id, 'Ignored', app.STAGE);
                                            }}
                                            style={{ 
                                                background: 'var(--neutral-c)', 
                                                border: 'none', 
                                                color: '#fff', 
                                                cursor: 'pointer', 
                                                width: '24px',
                                                height: '24px',
                                                borderRadius: '4px',
                                                display: 'flex',
                                                alignItems: 'center',
                                                justifyContent: 'center',
                                                padding: 0
                                            }}
                                        >
                                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="14" height="14">
                                                <path d="M9 10h.01M15 10h.01M12 2a8 8 0 0 0-8 8v12l3-3 2.5 2.5L12 19l2.5 2.5L17 19l3 3V10a8 8 0 0 0-8-8z"/>
                                            </svg>
                                        </button>
                                    )}
                                    {!isArchivedStatus(app.STATUS) && (
                                        <button 
                                            title="Quick Reject"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                setRejectModalApp(app);


                                            }}
                                            style={{ 
                                                background: 'var(--danger-c)', 
                                                border: 'none', 
                                                color: '#fff', 
                                                cursor: 'pointer', 
                                                fontSize: '12px', 
                                                width: '24px',
                                                height: '24px',
                                                borderRadius: '4px',
                                                display: 'flex',
                                                alignItems: 'center',
                                                justifyContent: 'center',
                                                lineHeight: 1,
                                                padding: 0
                                            }}
                                        >
                                            ✕
                                        </button>
                                    )}
                                </td>
                                {filterType !== 'archived' && (
                                    <td>
                                        {app.STATUS?.toLowerCase() === 'interviewing' ? (
                                            <select
                                                className="status-select-table badge-pending"
                                                style={{ margin: 0, width: '150px' }}
                                                value={app.STAGE || ''}
                                                onChange={(e) => updateApplication(app.id, app.STATUS, e.target.value)}
                                                onClick={(e) => e.stopPropagation()}
                                            >
                                                <option value="">- No Stage -</option>
                                                {INTERVIEW_STAGES.map(stageOpt => (
                                                    <option key={stageOpt} value={stageOpt}>{stageOpt}</option>
                                                ))}
                                            </select>
                                        ) : (
                                            <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>-</span>
                                        )}
                                    </td>
                                )}
                                <td style={{ textAlign: 'center', fontWeight: 'bold' }}>
                                    {fitScore != null ? (
                                        <span 
                                            title={`Fit Score: ${fitScore}`}
                                            style={{
                                                color: fitScore >= 80 ? 'var(--success-c)' : (fitScore >= 50 ? 'var(--warning-c)' : 'var(--danger-c)')
                                            }}
                                        >
                                            {fitScore}%
                                        </span>
                                    ) : (
                                        <span style={{ color: 'var(--text-muted)' }}>-</span>
                                    )}
                                </td>
                            </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>

            {/* Add Application Modal */}
            {isAddModalOpen && (
                <div className="modal-overlay" onClick={() => !isAdding && setIsAddModalOpen(false)}>
                    <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxHeight: '90vh', overflowY: 'auto' }}>
                        <div className="modal-header">
                            <h2>New Application</h2>
                            <button className="modal-close" onClick={() => setIsAddModalOpen(false)} disabled={isAdding}>✕</button>
                        </div>
                        <form onSubmit={async (e) => {
                            e.preventDefault();
                            if (isAdding) return;
                            try {
                                await addApplication({ ...newAppForm, CV_FILE: effectiveCvFile });
                                setIsAddModalOpen(false);
                                setCvFileOverride(null);
                                setNewAppForm(createInitialAppForm(''));
                            } catch (error) {
                                addToast(`Failed to create application: ${error.response?.data?.error || error.message || 'Unknown error'}`, 'error');
                            }
                        }}>
                            <div className="modal-body">
                                <div className="modal-section">
                                    <label>Company *</label>
                                    <input
                                        className="field-input"
                                        list={networkCompanies.length > 0 ? 'network-company-suggestions' : undefined}
                                        value={newAppForm.COMPANY}
                                        onChange={e => setNewAppForm({...newAppForm, COMPANY: e.target.value})}
                                        placeholder="e.g. Google"
                                        dir="auto"
                                        required
                                    />
                                    {networkCompanies.length > 0 && (
                                        <datalist id="network-company-suggestions">
                                            {networkCompanies.map(company => (
                                                <option key={company} value={company} />
                                            ))}
                                        </datalist>
                                    )}
                                </div>
                                <div className="modal-section">
                                    <label>Role ID / Title *</label>
                                    <input
                                        className="field-input"
                                        value={newAppForm.ROLE_ID}
                                        onChange={e => setNewAppForm({...newAppForm, ROLE_ID: e.target.value})}
                                        placeholder="e.g. Frontend Engineer"
                                        dir="auto"
                                        required
                                    />
                                </div>
                                <div className="modal-section">
                                    <label>Date</label>
                                    <input
                                        type="date"
                                        className="field-input"
                                        value={newAppForm.DATE}
                                        onChange={e => setNewAppForm({...newAppForm, DATE: e.target.value})}
                                        required
                                    />
                                </div>
                                <div className="modal-section">
                                    <label>Status</label>
                                    <select
                                        className="field-input"
                                        value={newAppForm.STATUS}
                                        onChange={e => setNewAppForm({...newAppForm, STATUS: e.target.value})}
                                    >
                                        {APPLICATION_STATUSES.map(statusOpt => (
                                            <option key={statusOpt} value={statusOpt}>{statusOpt}</option>
                                        ))}
                                    </select>
                                </div>
                                <div className="modal-section">
                                    <label>Stage <span style={{ opacity: 0.5, fontWeight: 400 }}>(optional)</span></label>
                                    <select
                                        className="field-input"
                                        value={newAppForm.STAGE}
                                        onChange={e => setNewAppForm({...newAppForm, STAGE: e.target.value})}
                                    >
                                        <option value="">- No Stage -</option>
                                        {INTERVIEW_STAGES.map(stageOpt => (
                                            <option key={stageOpt} value={stageOpt}>{stageOpt}</option>
                                        ))}
                                    </select>
                                </div>
                                <div className="modal-section">
                                    <label>Job Link</label>
                                    <input
                                        className="field-input"
                                        value={newAppForm.LINK}
                                        onChange={e => setNewAppForm({...newAppForm, LINK: e.target.value})}
                                        placeholder="https://..."
                                        dir="auto"
                                    />
                                </div>
                                <div className="modal-section">
                                    <label>Description</label>
                                    <textarea
                                        className="textarea"
                                        style={{ minHeight: '80px' }}
                                        value={newAppForm.INFO}
                                        onChange={e => setNewAppForm({...newAppForm, INFO: e.target.value})}
                                        placeholder="Job description, notes, etc."
                                        dir="auto"
                                    />
                                </div>
                                <div className="modal-section">
                                    <label htmlFor="new-app-referral">Referral Name <span style={{ opacity: 0.5, fontWeight: 400 }}>(optional — type or pick from network)</span></label>
                                    <ContactAutocompleteInput
                                        id="new-app-referral"
                                        contacts={contacts}
                                        value={newAppForm.REFERAL}
                                        companyContext={newAppForm.COMPANY}
                                        onChange={(val) => setNewAppForm(prev => ({ ...prev, REFERAL: val }))}
                                        onSelectContact={(contact) => {
                                            setNewAppForm(prev => ({
                                                ...prev,
                                                REFERAL: contact.name || prev.REFERAL,
                                                COMPANY: prev.COMPANY.trim() ? prev.COMPANY : (contact.company || prev.COMPANY),
                                            }));
                                        }}
                                        placeholder="e.g. Jane Smith"
                                        ariaLabel="Referral Name"
                                    />
                                </div>
                                <div className="modal-section">
                                    <label>Location <span style={{ opacity: 0.5, fontWeight: 400 }}>(optional)</span></label>
                                    <input
                                        className="field-input"
                                        value={newAppForm.LOCATION}
                                        onChange={e => setNewAppForm({...newAppForm, LOCATION: e.target.value})}
                                        placeholder="e.g. Tel Aviv / Remote"
                                        dir="auto"
                                    />
                                </div>
                                <div className="modal-section">
                                    <label>CV File Applied</label>
                                    <input
                                        className="field-input"
                                        value={effectiveCvFile}
                                        onChange={e => setCvFileOverride(e.target.value)}
                                        placeholder="e.g. John_Doe_Resume_Backend.pdf"
                                        dir="auto"
                                    />
                                </div>
                            </div>
                            <div className="modal-footer">
                                <button type="button" className="btn" onClick={() => setIsAddModalOpen(false)} disabled={isAdding}>Cancel</button>
                                <button type="submit" className="btn btn-primary" disabled={isAdding || !newAppForm.COMPANY || !newAppForm.ROLE_ID}>
                                    {isAdding ? 'Adding...' : 'Save Application'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Reject Application Modal */}
            <RejectModal
                isOpen={!!rejectModalApp}
                companyName={rejectModalApp?.COMPANY}
                onClose={() => setRejectModalApp(null)}
                onConfirm={({ reason, autoReject, date }) => {
                    updateApplication(
                        rejectModalApp.id,
                        'Rejected',
                        rejectModalApp.STAGE,
                        date,
                        reason,
                        autoReject
                    );
                    setRejectModalApp(null);
                }}
            />
            {conflict && <ConflictModal conflict={conflict} onResolve={handleConflictResolution} />}
        </div>
    );
};

export default ApplicationsPage;