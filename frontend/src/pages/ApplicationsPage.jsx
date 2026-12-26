import { useToast } from '../components/ToastProvider';
import React, { useState, useMemo, useEffect, useDeferredValue, useCallback, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useApplications } from '../hooks/useApplications';
import { QUERY_KEYS, applicationDetailQuery, upsertApplicationInCache } from '../queries/queryDefinitions';
import { useSettings } from '../hooks/useSettings';
import { useCvVersions } from '../hooks/useCvVersions';
import { useContacts } from '../hooks/useContacts';
import { useNotifications } from '../hooks/useNotifications';
import ApplicationDetailPage from './ApplicationDetailPage';
import { statusBadgeClass, formatDate, getTodayInTimezone, isActiveStatus, isArchivedStatus, getApplicationSortTimestamp } from '../utils/helpers';
import { normalizeMultilineText } from '../utils/textNormalizer';
import { fetchJobFromUrl } from '../services/dataService';
import InlineSpinner from '../components/InlineSpinner';
import RejectModal from '../components/RejectModal';
import ModalPortal from '../components/ModalPortal';
import ConflictModal from '../components/ConflictModal';
import ContactAutocompleteInput from '../components/ContactAutocompleteInput';
import LocalizedDateInput from '../components/LocalizedDateInput';
import CsvColumnMappingModal from '../components/CsvColumnMappingModal';
import CsvImportConflictModal from '../components/CsvImportConflictModal';
import EmptyStateGuide from '../components/onboarding/EmptyStateGuide';
import SnapJobFallbackCallout from '../components/SnapJobFallbackCallout';
import { ClipboardIcon, AlertTriangleIcon } from '../components/Icons';
import { GHOSTING_THRESHOLD_DAYS, APPLICATION_STATUSES, INTERVIEW_STAGES } from '../utils/constants';
import { parseApplicationJson, UNSUPPORTED_PASTE_MESSAGE } from '../utils/applicationJsonParser';
import { getErrorHelpUrl } from '../utils/errorHelpLinks';
import {
    validateEntityName,
    validateCvFileName,
    validateProseText,
    validateOptionalUrl,
    normalizeApplicationStatus,
    normalizeInterviewStage,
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

const isEditableElement = (el) => {
    if (!el || typeof el !== 'object') return false;
    const tag = (el.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (el.isContentEditable) return true;
    return Boolean(typeof el.closest === 'function' && el.closest('[contenteditable="true"]'));
};

const createInitialAppForm = (defaultCv = '', timezone = undefined) => ({
    COMPANY: '',
    ROLE_ID: '',
    STATUS: 'Applied',
    STAGE: '',
    LINK: '',
    INFO: '',
    DATE: getTodayInTimezone(timezone),
    CV_FILE: defaultCv,
    REFERAL: '',
    LOCATION: '',
});

const ApplicationsPage = ({
    initialAppId = null,
    onInitialAppConsumed,
    initialOpenNewModal = false,
    onInitialOpenNewModalConsumed,
    initialNewAppDraft = null,
    onInitialNewAppDraftConsumed,
}) => {
    const { addToast } = useToast();
    const queryClient = useQueryClient();
    const { acceptSuggestion } = useNotifications({ includeList: false });
    const hoverPrefetchTimerRef = useRef(null);

    const handleHydrateApplicationInfo = useCallback((appId, info) => {
        queryClient.setQueryData(QUERY_KEYS.APPLICATIONS, (old) =>
            old?.map((item) =>
                item.id === appId
                    ? { ...item, INFO: info || '', INFO_OMITTED: false }
                    : item
            )
        );
    }, [queryClient]);

    const cancelArchivedHoverPrefetch = useCallback(() => {
        if (hoverPrefetchTimerRef.current) {
            clearTimeout(hoverPrefetchTimerRef.current);
            hoverPrefetchTimerRef.current = null;
        }
    }, []);

    const scheduleArchivedHoverPrefetch = useCallback((app) => {
        if (!app?.id || !app?.INFO_OMITTED || app?.INFO) return;
        cancelArchivedHoverPrefetch();
        hoverPrefetchTimerRef.current = setTimeout(() => {
            hoverPrefetchTimerRef.current = null;
            queryClient
                .fetchQuery(applicationDetailQuery(app.id))
                .then((fullApp) => {
                    if (fullApp) {
                        handleHydrateApplicationInfo(app.id, fullApp.INFO || '');
                    }
                })
                .catch(() => {});
        }, 250);
    }, [cancelArchivedHoverPrefetch, handleHydrateApplicationInfo, queryClient]);

    useEffect(() => () => cancelArchivedHoverPrefetch(), [cancelArchivedHoverPrefetch]);
    const {
        applications,
        stats,
        handleUpload,
        updateApplication,
        updateApplicationDetails,
        addApplication,
        deleteApplication,
        reanalyzeFit,
        isReanalyzingFit,
        isAdding,
        isUploadingCsv,
        isImportingCsv,
        pendingCsvImport,
        pendingCsvConflict,
        confirmCsvImport,
        resolveCsvConflict,
        cancelCsvImport,
        loading,
        conflict,
        handleConflictResolution,
        dismissedGhostings,
        dismissGhosting,
    } = useApplications();
    const { settings } = useSettings();
    const { versions: cvVersions = [], defaultVersion } = useCvVersions();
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
    const [isAddModalOpen, setIsAddModalOpen] = useState(Boolean(initialOpenNewModal || initialNewAppDraft));
    const [prevInitialOpenNew, setPrevInitialOpenNew] = useState(Boolean(initialOpenNewModal));
    const [prevInitialNewAppDraft, setPrevInitialNewAppDraft] = useState(null);
    const [rejectModalApp, setRejectModalApp] = useState(null);

    if (initialAppId != null && initialAppId !== prevInitialAppId) {
        setPrevInitialAppId(initialAppId);
        setViewingAppId(initialAppId);
    }

    if (Boolean(initialOpenNewModal) !== prevInitialOpenNew) {
        setPrevInitialOpenNew(Boolean(initialOpenNewModal));
        if (initialOpenNewModal) {
            setViewingAppId(null);
            setIsAddModalOpen(true);
        }
    }

    useEffect(() => {
        if (initialAppId != null) {
            onInitialAppConsumed?.();
        }
    }, [initialAppId, onInitialAppConsumed]);

    useEffect(() => {
        if (initialOpenNewModal) {
            onInitialOpenNewModalConsumed?.();
        }
    }, [initialOpenNewModal, onInitialOpenNewModalConsumed]);


    const [newAppForm, setNewAppForm] = useState(() => createInitialAppForm('', settings?.timezone));
    const [appFormErrors, setAppFormErrors] = useState({});
    const [cvFileOverride, setCvFileOverride] = useState(null);
    const [isFetchingLink, setIsFetchingLink] = useState(false);
    const [failedFetchVersion, setFailedFetchVersion] = useState(0);
    const [draftSourceNotificationId, setDraftSourceNotificationId] = useState(null);
    const [draftExactDate, setDraftExactDate] = useState({ day: '', iso: '' });
    const newAppFormRef = useRef(newAppForm);

    if (initialNewAppDraft && initialNewAppDraft !== prevInitialNewAppDraft) {
        const draftDay = initialNewAppDraft.date
            ? String(initialNewAppDraft.date).slice(0, 10)
            : getTodayInTimezone(settings?.timezone);
        setPrevInitialNewAppDraft(initialNewAppDraft);
        setDraftExactDate({
            day: draftDay,
            iso: initialNewAppDraft.date || '',
        });
        setDraftSourceNotificationId(initialNewAppDraft.sourceNotificationId || null);
        setViewingAppId(null);
        setCvFileOverride(null);
        setAppFormErrors({});
        setNewAppForm({
            ...createInitialAppForm('', settings?.timezone),
            COMPANY: initialNewAppDraft.company || '',
            ROLE_ID: initialNewAppDraft.role_id || '',
            STATUS: normalizeApplicationStatus(initialNewAppDraft.status) || 'Applied',
            LOCATION: initialNewAppDraft.location || '',
            LINK: initialNewAppDraft.link || '',
            DATE: draftDay,
        });
        setIsAddModalOpen(true);
    }

    useEffect(() => {
        if (initialNewAppDraft) {
            onInitialNewAppDraftConsumed?.();
        }
    }, [initialNewAppDraft, onInitialNewAppDraftConsumed]);
    const isFetchingLinkRef = useRef(false);
    const lastFetchedUrlRef = useRef('');
    const activeFetchIdRef = useRef(0);

    useEffect(() => {
        newAppFormRef.current = newAppForm;
    }, [newAppForm]);

    const normalizedCurrentLink = useMemo(
        () => normalizeFetchUrl(newAppForm.LINK),
        [newAppForm.LINK]
    );
    const currentLinkFailure = useMemo(
        () => (normalizedCurrentLink ? getFailedUrlReason(normalizedCurrentLink) : null),
        // failedFetchVersion intentionally invalidates this memo when sessionStorage is updated
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [normalizedCurrentLink, failedFetchVersion]
    );
    const isFetchBlocked = Boolean(currentLinkFailure);
    /* In-modal JSON paste UI is commented out (Ctrl+V remains active)
    const [showJsonBox, setShowJsonBox] = useState(false);
    const [jsonInput, setJsonInput] = useState('');
    const [jsonError, setJsonError] = useState('');
    */
    const defaultValidCvName = useMemo(() => {
        const candidate = defaultVersion?.name || '';
        if (!candidate) return '';
        return validateCvFileName(candidate, { required: false }).valid ? candidate : '';
    }, [defaultVersion?.name]);
    const effectiveCvFile = cvFileOverride !== null ? cvFileOverride : defaultValidCvName;

    /*
    const resetJsonBox = useCallback(() => {
        setShowJsonBox(false);
        setJsonInput('');
        setJsonError('');
    }, []);
    */

    const closeAddModal = useCallback(() => {
        activeFetchIdRef.current += 1;
        isFetchingLinkRef.current = false;
        lastFetchedUrlRef.current = '';
        setAppFormErrors({});
        setDraftSourceNotificationId(null);
        setDraftExactDate({ day: '', iso: '' });
        setIsAddModalOpen(false);
        setIsFetchingLink(false);
        // resetJsonBox();
    }, []);

    const openAddModal = () => {
        activeFetchIdRef.current += 1;
        isFetchingLinkRef.current = false;
        lastFetchedUrlRef.current = '';
        setCvFileOverride(null);
        setDraftSourceNotificationId(null);
        setDraftExactDate({ day: '', iso: '' });
        setNewAppForm(createInitialAppForm('', settings?.timezone));
        // resetJsonBox();
        setIsAddModalOpen(true);
    };

    const handleFetchJobLink = useCallback(async (overrideUrl = null, { isAuto = false } = {}) => {
        const currentForm = newAppFormRef.current;
        const rawUrl = String(overrideUrl ?? currentForm.LINK ?? '').trim();
        const normalizedUrl = normalizeFetchUrl(rawUrl);

        if (!normalizedUrl) {
            if (!isAuto) {
                const msg = rawUrl
                    ? 'Enter a valid job URL (e.g. https://...).'
                    : 'Paste a job link first.';
                setAppFormErrors(prev => ({ ...prev, LINK: msg }));
                addToast(msg, 'warn');
            }
            return;
        }

        if (getFailedUrlReason(normalizedUrl)) {
            return;
        }

        if (isFetchingLinkRef.current) {
            return;
        }

        if (isAuto) {
            const hasEmptyAutoFillField =
                !currentForm.COMPANY.trim() ||
                !currentForm.ROLE_ID.trim() ||
                !currentForm.LOCATION.trim() ||
                !currentForm.INFO.trim();
            if (!hasEmptyAutoFillField || lastFetchedUrlRef.current === normalizedUrl) {
                return;
            }
        }

        const fetchId = ++activeFetchIdRef.current;
        isFetchingLinkRef.current = true;
        setIsFetchingLink(true);

        try {
            const res = await fetchJobFromUrl(normalizedUrl);
            if (activeFetchIdRef.current !== fetchId) return;

            const fetchedJob = res?.job || {};
            const snap = newAppFormRef.current;
            const filledLabels = [];

            if (!snap.COMPANY.trim() && fetchedJob.company?.trim()) filledLabels.push('Company');
            if (!snap.ROLE_ID.trim() && fetchedJob.roleTitle?.trim()) filledLabels.push('Role');
            if (!snap.LOCATION.trim() && fetchedJob.location?.trim()) filledLabels.push('Location');
            if (!snap.INFO.trim() && fetchedJob.description?.trim()) filledLabels.push('Description');

            setNewAppForm((prev) => {
                const next = { ...prev, LINK: fetchedJob.jobLink || normalizedUrl };
                if (!prev.COMPANY.trim() && fetchedJob.company?.trim()) {
                    next.COMPANY = fetchedJob.company.trim();
                }
                if (!prev.ROLE_ID.trim() && fetchedJob.roleTitle?.trim()) {
                    next.ROLE_ID = fetchedJob.roleTitle.trim();
                }
                if (!prev.LOCATION.trim() && fetchedJob.location?.trim()) {
                    next.LOCATION = fetchedJob.location.trim();
                }
                if (!prev.INFO.trim() && fetchedJob.description?.trim()) {
                    next.INFO = normalizeMultilineText(fetchedJob.description);
                }
                return next;
            });

            lastFetchedUrlRef.current = normalizedUrl;

            if (filledLabels.length > 0) {
                addToast(`Auto-filled ${filledLabels.join(', ')} from job link`, 'success');
            } else if (!isAuto) {
                addToast('All extractable fields are already filled.', 'info');
            }
        } catch (err) {
            if (activeFetchIdRef.current !== fetchId) return;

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
            setFailedFetchVersion((v) => v + 1);

            addToast(msg, 'error');
        } finally {
            if (activeFetchIdRef.current === fetchId) {
                isFetchingLinkRef.current = false;
                setIsFetchingLink(false);
            }
        }
    }, [addToast]);

    const applyParsedApplication = useCallback((parsed, { openIfClosed = false } = {}) => {
        const fieldLabel = parsed.matchedCount === 1 ? '1 field' : `${parsed.matchedCount} fields`;
        if (parsed.fields?.LINK) {
            const normalizedParsedLink = normalizeFetchUrl(parsed.fields.LINK);
            if (normalizedParsedLink) {
                lastFetchedUrlRef.current = normalizedParsedLink;
            }
        }
        if (openIfClosed) {
            setNewAppForm({ ...createInitialAppForm('', settings?.timezone), ...parsed.fields });
            setCvFileOverride(parsed.cvFile ?? null);
            // resetJsonBox();
            setIsAddModalOpen(true);
            addToast(`Opened New Application with ${fieldLabel} from JSON`, 'success');
        } else {
            setNewAppForm((prev) => ({ ...prev, ...parsed.fields }));
            if (parsed.cvFile) {
                setCvFileOverride(parsed.cvFile);
            }
            // resetJsonBox();
            addToast(`Filled ${fieldLabel} from JSON`, 'success');
        }
    }, [addToast, settings?.timezone]);

    /*
    const handlePasteJsonClick = async () => {
        if (!navigator.clipboard?.readText) {
            setShowJsonBox(true);
            setJsonError('');
            return;
        }
        try {
            const text = await navigator.clipboard.readText();
            const parsed = parseApplicationJson(text);
            if (!parsed) {
                addToast(UNSUPPORTED_PASTE_MESSAGE, 'error');
                return;
            }
            applyParsedApplication(parsed, { openIfClosed: false });
        } catch {
            setShowJsonBox(true);
            setJsonError('');
        }
    };

    const handleApplyManualJson = (raw = jsonInput) => {
        const parsed = parseApplicationJson(raw);
        if (!parsed) {
            setJsonError(UNSUPPORTED_PASTE_MESSAGE);
            addToast(UNSUPPORTED_PASTE_MESSAGE, 'error');
            return;
        }
        applyParsedApplication(parsed, { openIfClosed: false });
    };
    */

    useEffect(() => {
        if (loading || viewingAppId || rejectModalApp || conflict || isAdding) return undefined;

        const handleWindowPaste = (e) => {
            const target = e.target;
            const activeEl = document.activeElement;
            /*
            const inManualJsonBox =
                (target && target.id === 'new-app-json-input') ||
                (activeEl && activeEl.id === 'new-app-json-input');
            if (inManualJsonBox) return;
            */

            const clipboardText = e.clipboardData?.getData('text/plain') || '';
            const parsed = parseApplicationJson(clipboardText);
            const inEditable = isEditableElement(target) || isEditableElement(activeEl);

            if (!isAddModalOpen) {
                if (inEditable) return;
                e.preventDefault();
                if (parsed) {
                    applyParsedApplication(parsed, { openIfClosed: true });
                } else {
                    addToast(UNSUPPORTED_PASTE_MESSAGE, 'warn');
                }
                return;
            }

            if (parsed) {
                e.preventDefault();
                applyParsedApplication(parsed, { openIfClosed: false });
            } else if (!inEditable) {
                e.preventDefault();
                addToast(UNSUPPORTED_PASTE_MESSAGE, 'warn');
            }
        };

        window.addEventListener('paste', handleWindowPaste);
        return () => window.removeEventListener('paste', handleWindowPaste);
    }, [loading, viewingAppId, rejectModalApp, conflict, isAdding, isAddModalOpen, applyParsedApplication, addToast]);

    // Sorting State
    const [sortBy, setSortBy] = useState('date');
    const [sortOrder, setSortOrder] = useState('desc'); // 'desc' (Newest) or 'asc' (Oldest)

    const listApp = applications.find(a => a.id === viewingAppId);
    const shouldFetchMissingDetail = Boolean(viewingAppId) && !listApp;
    const {
        data: fallbackDetailApp,
        isLoading: isFallbackDetailLoading,
        isError: isFallbackDetailError,
    } = useQuery({
        ...applicationDetailQuery(viewingAppId),
        enabled: shouldFetchMissingDetail,
        retry: false,
    });
    const toastedMissingAppIdRef = useRef(null);

    useEffect(() => {
        if (fallbackDetailApp && !listApp) {
            upsertApplicationInCache(queryClient, fallbackDetailApp);
        }
    }, [fallbackDetailApp, listApp, queryClient]);

    useEffect(() => {
        if (shouldFetchMissingDetail && isFallbackDetailError && toastedMissingAppIdRef.current !== viewingAppId) {
            toastedMissingAppIdRef.current = viewingAppId;
            addToast('Application could not be found.', 'error');
        }
    }, [shouldFetchMissingDetail, isFallbackDetailError, viewingAppId, addToast]);

    const effectiveViewingAppId = shouldFetchMissingDetail && isFallbackDetailError ? null : viewingAppId;
    const currentApp = listApp || fallbackDetailApp;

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

    if (effectiveViewingAppId && !currentApp && isFallbackDetailLoading) {
        return (
            <div className="section apps-section" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '260px' }}>
                <InlineSpinner size="md" label="Loading application..." />
            </div>
        );
    }

    if (effectiveViewingAppId && currentApp) {
        return (
            <>
                <ApplicationDetailPage
                    app={currentApp}
                    onBack={() => setViewingAppId(null)}
                    onUpdate={updateApplication}
                    onUpdateDetails={updateApplicationDetails}
                    onDelete={deleteApplication}
                    onReanalyzeFit={reanalyzeFit}
                    isReanalyzingFit={isReanalyzingFit}
                    contacts={contacts}
                    cvVersions={cvVersions}
                    dismissedGhostings={dismissedGhostings}
                    dismissGhosting={dismissGhosting}
                    onHydrateInfo={handleHydrateApplicationInfo}
                />
                {conflict && <ConflictModal conflict={conflict} onResolve={handleConflictResolution} />}
            </>
        );
    }

    const renderTableColGroup = () => (
        <colgroup>
            <col className="apps-col-company" />
            <col className="apps-col-role" />
            <col className="apps-col-date" />
            <col className="apps-col-status" />
            {filterType !== 'archived' && <col className="apps-col-stage" />}
            <col className="apps-col-fit" />
        </colgroup>
    );

    return (
        <div className="section apps-section">
            {/* Interactive Stats Bar with Selection Indicators */}
            <div className="stats-bar apps-stats-bar" data-tour="apps-filters">
                <div
                    className={`stat-card ${filterType === 'active' ? 'selected-stat' : ''}`}
                    onClick={() => setFilterType('active')}
                >
                    <div className="stat-num" style={{ color: 'var(--accent)' }}>
                        {loading ? <InlineSpinner size="sm" tone="inherit" label="Loading active applications count" /> : stats.active}
                    </div>
                    <div className="stat-lbl">Active</div>
                </div>

                <div
                    className={`stat-card ${filterType === 'interview' ? 'selected-stat' : ''}`}
                    onClick={() => setFilterType('interview')}
                >
                    <div className="stat-num" style={{ color: 'var(--success-c)' }}>
                        {loading ? <InlineSpinner size="sm" tone="inherit" label="Loading interviewing applications count" /> : stats.interview}
                    </div>
                    <div className="stat-lbl">Interviews</div>
                </div>

                <div
                    className={`stat-card ${filterType === 'archived' ? 'selected-stat-danger' : ''}`}
                    onClick={() => setFilterType('archived')}
                >
                    <div className="stat-num" style={{ color: 'var(--danger-c)' }}>
                        {loading ? <InlineSpinner size="sm" tone="inherit" label="Loading archived applications count" /> : stats.archived}
                    </div>
                    <div className="stat-lbl">Archived</div>
                </div>

                <div
                    className={`stat-card ${filterType === 'all' ? 'selected-stat' : ''}`}
                    onClick={() => setFilterType('all')}
                >
                    <div className="stat-num">
                        {loading ? <InlineSpinner size="sm" tone="default" label="Loading total applications count" /> : stats.total}
                    </div>
                    <div className="stat-lbl">Total<span className="desktop-only-inline"> Tracking</span></div>
                </div>
            </div>

            {/* Toolbar: Search + Sort Logic */}
            <div className="toolbar apps-toolbar">
                <input
                    type="text"
                    placeholder="Search company or role..."
                    className="search-input"
                    data-tour="apps-search"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                />

                <div className="sort-group" data-tour="apps-sort">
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

                <div className="apps-toolbar-actions">
                    <button className="btn btn-primary apps-btn-new" data-tour="apps-add-btn" onClick={openAddModal}>
                        <span className="desktop-only-inline">+ New Application</span>
                        <span className="mobile-only-inline">+ New</span>
                    </button>
                    <label
                        className="btn apps-btn-csv"
                        data-tour="apps-import-btn"
                        htmlFor="app-csv"
                        title="Import CSV or Excel (.csv, .xlsx, .xls)"
                        aria-label="Import CSV or Excel"
                        aria-busy={isUploadingCsv || undefined}
                        style={isUploadingCsv ? { opacity: 0.7, pointerEvents: 'none' } : undefined}
                    >
                        {isUploadingCsv ? (
                            <>
                                <InlineSpinner size="xs" tone="inherit" label="Importing spreadsheet" />
                                <span>Importing…</span>
                            </>
                        ) : (
                            <>
                                <svg
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    width="14"
                                    height="14"
                                    aria-hidden="true"
                                >
                                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                                    <polyline points="17 8 12 3 7 8" />
                                    <line x1="12" y1="3" x2="12" y2="15" />
                                </svg>
                                <span className="apps-btn-csv-label">Import</span>
                            </>
                        )}
                        <input id="app-csv" type="file" accept=".csv,.xlsx,.xls" disabled={isUploadingCsv} onChange={handleUpload} style={{ display: 'none' }} />
                    </label>
                </div>
            </div>

            {!loading && applications.length === 0 && (
                <EmptyStateGuide
                    guideId="applications"
                    icon={<ClipboardIcon size={22} />}
                    title="Start tracking your job applications"
                    description="Add your first role manually (paste a job URL to auto-fill details), or import an existing CSV / Excel spreadsheet in seconds."
                    primaryAction={{ label: 'Add First Application', onClick: openAddModal }}
                    secondaryAction={{
                        label: 'Upload Spreadsheet',
                        onClick: () => document.getElementById('app-csv')?.click(),
                    }}
                    tourId="applications"
                />
            )}

            {/* Table with Inline Update and Details Link */}
            <div className="tbl-wrap apps-tbl-wrap" data-tour="apps-table">
                <div className="apps-tbl-inner">
                    <div className="apps-tbl-head">
                        <table>
                            {renderTableColGroup()}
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
                        </table>
                    </div>
                    <div className="apps-tbl-body">
                        <table>
                            {renderTableColGroup()}
                            <tbody>
                                {loading ? (
                                    <tr>
                                        <td colSpan={filterType !== 'archived' ? 6 : 5} style={{ padding: 0, border: 'none' }}>
                                            <div className="section-inline-loader">
                                                <InlineSpinner size="md" label="Loading applications" />
                                                <span>Loading applications…</span>
                                            </div>
                                        </td>
                                    </tr>
                                ) : filteredApplications.map((app) => {
                                    const isAppActive = isActiveStatus(app.STATUS);
                                    const daysSinceActivity = app.LAST_ACTIVITY_DATE ? Math.floor((new Date() - new Date(app.LAST_ACTIVITY_DATE)) / (1000 * 60 * 60 * 24)) : 0;
                                    const isGhosting = isAppActive && daysSinceActivity >= GHOSTING_THRESHOLD_DAYS && !dismissedGhostings[app.id];
                                    const fitScore = getFitScore(app);

                                    return (
                                        <tr
                                            key={app.id}
                                            onClick={() => setViewingAppId(app.id)}
                                            onMouseEnter={() => scheduleArchivedHoverPrefetch(app)}
                                            onMouseLeave={cancelArchivedHoverPrefetch}
                                            style={{ cursor: 'pointer' }}
                                            className="clickable-row"
                                        >
                                            <td style={{ fontWeight: '600' }}>{app.COMPANY}</td>
                                            <td style={{ fontFamily: 'monospace', fontSize: '11px' }}>{app.ROLE_ID}</td>
                                            <td
                                                style={{ fontSize: '11px', whiteSpace: 'nowrap' }}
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
                                            <td>
                                                <div className="apps-status-cell">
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
                                                                <path d="M9 10h.01M15 10h.01M12 2a8 8 0 0 0-8 8v12l3-3 2.5 2.5L12 19l2.5 2.5L17 19l3 3V10a8 8 0 0 0-8-8z" />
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
                                                </div>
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
                                                            {app.STAGE && !INTERVIEW_STAGES.includes(app.STAGE) && (
                                                                <option value={app.STAGE}>{app.STAGE}</option>
                                                            )}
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
                </div>
            </div>

            {/* Add Application Modal */}
            {isAddModalOpen && (
                <ModalPortal>
                <div className="modal-overlay" onClick={() => !isAdding && closeAddModal()}>
                    <div className="modal modal--wide" onClick={(e) => e.stopPropagation()}>
                        <div className="modal-header">
                            <h2>New Application</h2>
                            <button className="modal-close" onClick={closeAddModal} disabled={isAdding}>✕</button>
                        </div>
                        <form onSubmit={async (e) => {
                            e.preventDefault();
                            if (isAdding) return;

                            const errors = {};
                            const companyCheck = validateEntityName(newAppForm.COMPANY, {
                                label: 'Company',
                                required: true,
                                minLen: 2,
                                maxLen: 120,
                            });
                            if (!companyCheck.valid) errors.COMPANY = companyCheck.error;

                            const roleCheck = validateEntityName(newAppForm.ROLE_ID, {
                                label: 'Role ID / Title',
                                required: true,
                                minLen: 2,
                                maxLen: 200,
                            });
                            if (!roleCheck.valid) errors.ROLE_ID = roleCheck.error;

                            const canonicalStatus = normalizeApplicationStatus(newAppForm.STATUS);
                            if (!canonicalStatus) errors.STATUS = 'Please select a valid status.';

                            const canonicalStage = normalizeInterviewStage(newAppForm.STAGE);
                            if (canonicalStage === null) errors.STAGE = 'Please select a valid stage or No Stage.';

                            const linkCheck = validateOptionalUrl(newAppForm.LINK, { label: 'Job Link' });
                            if (!linkCheck.valid) errors.LINK = linkCheck.error;

                            const normalizedInfo = normalizeMultilineText(newAppForm.INFO);
                            const infoCheck = validateProseText(normalizedInfo, {
                                label: 'Description',
                                required: false,
                                minLen: 10,
                                maxLen: 20000,
                            });
                            if (!infoCheck.valid) errors.INFO = infoCheck.error;

                            const referralCheck = validateEntityName(newAppForm.REFERAL, {
                                label: 'Referral Name',
                                required: false,
                                minLen: 2,
                                maxLen: 120,
                                requireLetter: true,
                            });
                            if (!referralCheck.valid) errors.REFERAL = referralCheck.error;

                            const locationCheck = validateEntityName(newAppForm.LOCATION, {
                                label: 'Location',
                                required: false,
                                minLen: 2,
                                maxLen: 120,
                                requireLetter: true,
                            });
                            if (!locationCheck.valid) errors.LOCATION = locationCheck.error;

                            const cvCheck = validateCvFileName(effectiveCvFile, {
                                label: 'CV File Applied',
                                required: false,
                            });
                            if (!cvCheck.valid) errors.CV_FILE = cvCheck.error;

                            if (Object.keys(errors).length > 0) {
                                setAppFormErrors(errors);
                                addToast(Object.values(errors)[0], 'warn');
                                return;
                            }

                            try {
                                const resolvedSubmitDate =
                                    draftExactDate.iso &&
                                    newAppForm.DATE === draftExactDate.day
                                        ? draftExactDate.iso
                                        : newAppForm.DATE;
                                const createdApp = await addApplication({
                                    ...newAppForm,
                                    DATE: resolvedSubmitDate,
                                    COMPANY: companyCheck.value,
                                    ROLE_ID: roleCheck.value,
                                    STATUS: canonicalStatus,
                                    STAGE: canonicalStage,
                                    LINK: linkCheck.value,
                                    INFO: infoCheck.value,
                                    REFERAL: referralCheck.value,
                                    LOCATION: locationCheck.value,
                                    CV_FILE: cvCheck.value,
                                });
                                if (draftSourceNotificationId) {
                                    acceptSuggestion({
                                        id: draftSourceNotificationId,
                                        applicationId: createdApp?.id,
                                    }).catch(() => {});
                                }
                                closeAddModal();
                                setCvFileOverride(null);
                                setNewAppForm(createInitialAppForm('', settings?.timezone));
                            } catch (error) {
                                addToast(`Failed to create application: ${extractApiValidationError(error, 'Please try again.')}`, 'error');
                            }
                        }} noValidate>
                            <div className="modal-body">
                                {/*
                                <div className="json-paste-bar">
                                    <div className="json-paste-bar-actions">
                                        <button
                                            type="button"
                                            className="btn btn-sm"
                                            onClick={handlePasteJsonClick}
                                            disabled={isAdding}
                                        >
                                            Paste JSON
                                        </button>
                                        <button
                                            type="button"
                                            className="btn-link json-paste-toggle"
                                            onClick={() => {
                                                setShowJsonBox((prev) => !prev);
                                                setJsonError('');
                                            }}
                                            disabled={isAdding}
                                        >
                                            {showJsonBox ? 'Hide JSON box' : 'Enter JSON'}
                                        </button>
                                    </div>
                                    <span className="json-paste-hint">
                                        Tip: Press Ctrl+V anywhere on Applications or inside this modal to auto-fill from JSON.
                                    </span>
                                    {showJsonBox && (
                                        <div className="json-paste-box">
                                            <textarea
                                                id="new-app-json-input"
                                                className="textarea"
                                                style={{ minHeight: '90px', fontFamily: 'monospace', fontSize: '12px' }}
                                                value={jsonInput}
                                                onChange={(e) => {
                                                    setJsonInput(e.target.value);
                                                    if (jsonError) setJsonError('');
                                                }}
                                                onPaste={(e) => {
                                                    const text = e.clipboardData?.getData('text/plain') || '';
                                                    const parsed = parseApplicationJson(text);
                                                    if (parsed) {
                                                        e.preventDefault();
                                                        applyParsedApplication(parsed, { openIfClosed: false });
                                                    } else {
                                                        setJsonError(UNSUPPORTED_PASTE_MESSAGE);
                                                        addToast(UNSUPPORTED_PASTE_MESSAGE, 'error');
                                                    }
                                                }}
                                                placeholder='{"company": "...", "roleTitle": "...", "jobLink": "...", "description": "...", "location": "..."}'
                                            />
                                            {jsonError && <div className="json-paste-error" role="alert">{jsonError}</div>}
                                            <div className="json-paste-box-footer">
                                                <button
                                                    type="button"
                                                    className="btn btn-primary btn-sm"
                                                    onClick={() => handleApplyManualJson()}
                                                    disabled={!jsonInput.trim()}
                                                >
                                                    Fill Fields
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                </div>
                                */}
                                <div className="modal-section">
                                    <label htmlFor="new-app-link">Job Link <span style={{ opacity: 0.55, fontWeight: 400 }}>(optional — paste URL to auto-fill)</span></label>
                                    <div className="app-link-fetch-row">
                                        <input
                                            id="new-app-link"
                                            className={`field-input${appFormErrors.LINK ? ' field-input--error' : ''}`}
                                            aria-invalid={Boolean(appFormErrors.LINK)}
                                            value={newAppForm.LINK}
                                            onChange={e => {
                                                const nextVal = e.target.value;
                                                setNewAppForm((prev) => ({ ...prev, LINK: nextVal }));
                                                if (appFormErrors.LINK) setAppFormErrors(prev => ({ ...prev, LINK: null }));
                                            }}
                                            onPaste={(e) => {
                                                const pastedText = e.clipboardData?.getData('text/plain') || '';
                                                const trimmedPaste = pastedText.trim();
                                                if (!trimmedPaste || trimmedPaste.startsWith('{') || trimmedPaste.startsWith('[') || parseApplicationJson(pastedText)) return;
                                                const pastedUrl = looksLikeJobUrl(pastedText);
                                                if (!pastedUrl) return;
                                                e.preventDefault();
                                                newAppFormRef.current = { ...newAppFormRef.current, LINK: pastedUrl };
                                                setNewAppForm((prev) => ({ ...prev, LINK: pastedUrl }));
                                                handleFetchJobLink(pastedUrl, { isAuto: true });
                                            }}
                                            placeholder="https://..."
                                            dir="auto"
                                            disabled={isFetchingLink}
                                        />
                                        <button
                                            type="button"
                                            className="btn app-link-fetch-btn"
                                            onClick={() => handleFetchJobLink()}
                                            disabled={isFetchingLink || isAdding || isFetchBlocked}
                                            title={
                                                isFetchBlocked
                                                    ? 'This URL could not be fetched automatically. Enter a different link to retry.'
                                                    : 'Fetch empty company, role, location & description fields from this job link'
                                            }
                                        >
                                            {isFetchingLink ? (
                                                <>
                                                    <InlineSpinner size="xs" tone="inherit" label="Fetching job details" />
                                                    <span>Fetching…</span>
                                                </>
                                            ) : isFetchBlocked ? (
                                                'Unavailable'
                                            ) : (
                                                'Fetch'
                                            )}
                                        </button>
                                    </div>
                                    {appFormErrors.LINK && <div role="alert" className="field-error-msg">{appFormErrors.LINK}</div>}
                                    {currentLinkFailure && (
                                        <>
                                            <div className="app-link-fetch-error" role="alert" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                                <AlertTriangleIcon size={13} />
                                                <span>{currentLinkFailure}</span>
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
                                                jobUrl={newAppForm.LINK}
                                                pasteTarget="here to auto-fill all fields"
                                            />
                                        </>
                                    )}
                                </div>

                                <div className="modal-grid-2">
                                    {/* Left column: Core Role & Status */}
                                    <div className="modal-col">
                                        <div className="modal-section">
                                            <label>Company *</label>
                                            <input
                                                className={`field-input${appFormErrors.COMPANY ? ' field-input--error' : ''}`}
                                                aria-invalid={Boolean(appFormErrors.COMPANY)}
                                                list={networkCompanies.length > 0 ? 'network-company-suggestions' : undefined}
                                                value={newAppForm.COMPANY}
                                                onChange={e => {
                                                    setNewAppForm({ ...newAppForm, COMPANY: e.target.value });
                                                    if (appFormErrors.COMPANY) setAppFormErrors(prev => ({ ...prev, COMPANY: null }));
                                                }}
                                                placeholder="e.g. Google"
                                                dir="auto"
                                                required
                                            />
                                            {appFormErrors.COMPANY && <div role="alert" className="field-error-msg">{appFormErrors.COMPANY}</div>}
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
                                                className={`field-input${appFormErrors.ROLE_ID ? ' field-input--error' : ''}`}
                                                aria-invalid={Boolean(appFormErrors.ROLE_ID)}
                                                value={newAppForm.ROLE_ID}
                                                onChange={e => {
                                                    setNewAppForm({ ...newAppForm, ROLE_ID: e.target.value });
                                                    if (appFormErrors.ROLE_ID) setAppFormErrors(prev => ({ ...prev, ROLE_ID: null }));
                                                }}
                                                placeholder="e.g. Frontend Engineer"
                                                dir="auto"
                                                required
                                            />
                                            {appFormErrors.ROLE_ID && <div role="alert" className="field-error-msg">{appFormErrors.ROLE_ID}</div>}
                                        </div>
                                        <div className="modal-grid-2 modal-grid-2--tight">
                                            <div className="modal-section">
                                                <label htmlFor="new-app-date">Date *</label>
                                                <LocalizedDateInput
                                                    id="new-app-date"
                                                    value={newAppForm.DATE}
                                                    onChange={val => setNewAppForm({ ...newAppForm, DATE: val })}
                                                    timezone={settings?.timezone}
                                                    ariaLabel="Application Date"
                                                    required
                                                />
                                            </div>
                                            <div className="modal-section">
                                                <label>Status *</label>
                                                <select
                                                    className={`field-input${appFormErrors.STATUS ? ' field-input--error' : ''}`}
                                                    aria-invalid={Boolean(appFormErrors.STATUS)}
                                                    value={newAppForm.STATUS}
                                                    onChange={e => {
                                                        setNewAppForm({ ...newAppForm, STATUS: e.target.value });
                                                        if (appFormErrors.STATUS) setAppFormErrors(prev => ({ ...prev, STATUS: null }));
                                                    }}
                                                >
                                                    {APPLICATION_STATUSES.map(statusOpt => (
                                                        <option key={statusOpt} value={statusOpt}>{statusOpt}</option>
                                                    ))}
                                                </select>
                                                {appFormErrors.STATUS && <div role="alert" className="field-error-msg">{appFormErrors.STATUS}</div>}
                                            </div>
                                        </div>
                                        <div className="modal-grid-2 modal-grid-2--tight">
                                            <div className="modal-section">
                                                <label>Stage <span style={{ opacity: 0.55, fontWeight: 400 }}>(optional)</span></label>
                                                <select
                                                    className={`field-input${appFormErrors.STAGE ? ' field-input--error' : ''}`}
                                                    aria-invalid={Boolean(appFormErrors.STAGE)}
                                                    value={newAppForm.STAGE}
                                                    onChange={e => {
                                                        setNewAppForm({ ...newAppForm, STAGE: e.target.value });
                                                        if (appFormErrors.STAGE) setAppFormErrors(prev => ({ ...prev, STAGE: null }));
                                                    }}
                                                >
                                                    <option value="">- No Stage -</option>
                                                    {INTERVIEW_STAGES.map(stageOpt => (
                                                        <option key={stageOpt} value={stageOpt}>{stageOpt}</option>
                                                    ))}
                                                </select>
                                                {appFormErrors.STAGE && <div role="alert" className="field-error-msg">{appFormErrors.STAGE}</div>}
                                            </div>
                                            <div className="modal-section">
                                                <label>Location <span style={{ opacity: 0.55, fontWeight: 400 }}>(optional)</span></label>
                                                <input
                                                    className={`field-input${appFormErrors.LOCATION ? ' field-input--error' : ''}`}
                                                    aria-invalid={Boolean(appFormErrors.LOCATION)}
                                                    value={newAppForm.LOCATION}
                                                    onChange={e => {
                                                        setNewAppForm({ ...newAppForm, LOCATION: e.target.value });
                                                        if (appFormErrors.LOCATION) setAppFormErrors(prev => ({ ...prev, LOCATION: null }));
                                                    }}
                                                    placeholder="e.g. Tel Aviv / Remote"
                                                    dir="auto"
                                                />
                                                {appFormErrors.LOCATION && <div role="alert" className="field-error-msg">{appFormErrors.LOCATION}</div>}
                                            </div>
                                        </div>
                                    </div>

                                    {/* Right column: Referral (full column width), CV & Description */}
                                    <div className="modal-col">
                                        <div className="modal-section">
                                            <label htmlFor="new-app-referral">Referral Name <span style={{ opacity: 0.55, fontWeight: 400 }}>(optional — type or pick from network)</span></label>
                                            <ContactAutocompleteInput
                                                id="new-app-referral"
                                                contacts={contacts}
                                                value={newAppForm.REFERAL}
                                                companyContext={newAppForm.COMPANY}
                                                onChange={(val) => {
                                                    setNewAppForm(prev => ({ ...prev, REFERAL: val }));
                                                    if (appFormErrors.REFERAL) setAppFormErrors(prev => ({ ...prev, REFERAL: null }));
                                                }}
                                                onSelectContact={(contact) => {
                                                    setNewAppForm(prev => ({
                                                        ...prev,
                                                        REFERAL: contact.name || prev.REFERAL,
                                                        COMPANY: prev.COMPANY.trim() ? prev.COMPANY : (contact.company || prev.COMPANY),
                                                    }));
                                                    if (appFormErrors.REFERAL) setAppFormErrors(prev => ({ ...prev, REFERAL: null }));
                                                }}
                                                placeholder="e.g. Jane Smith"
                                                ariaLabel="Referral Name"
                                            />
                                            {appFormErrors.REFERAL && <div role="alert" className="field-error-msg">{appFormErrors.REFERAL}</div>}
                                        </div>
                                        <div className="modal-section">
                                            <label>CV File Applied <span style={{ opacity: 0.55, fontWeight: 400 }}>(optional)</span></label>
                                            <input
                                                className={`field-input${appFormErrors.CV_FILE ? ' field-input--error' : ''}`}
                                                aria-invalid={Boolean(appFormErrors.CV_FILE)}
                                                list={cvVersions.length > 0 ? 'cv-version-suggestions' : undefined}
                                                value={effectiveCvFile}
                                                onChange={e => {
                                                    setCvFileOverride(e.target.value);
                                                    if (appFormErrors.CV_FILE) setAppFormErrors(prev => ({ ...prev, CV_FILE: null }));
                                                }}
                                                placeholder="e.g. John_Doe_Resume_Backend.pdf"
                                                dir="auto"
                                            />
                                            {cvVersions.length > 0 && (
                                                <datalist id="cv-version-suggestions">
                                                    {cvVersions.map((v) => (
                                                        <option key={v.id} value={v.name} />
                                                    ))}
                                                </datalist>
                                            )}
                                            {appFormErrors.CV_FILE && <div role="alert" className="field-error-msg">{appFormErrors.CV_FILE}</div>}
                                        </div>
                                        <div className="modal-section">
                                            <label>Description <span style={{ opacity: 0.55, fontWeight: 400 }}>(optional)</span></label>
                                            <textarea
                                                className={`textarea${appFormErrors.INFO ? ' textarea--error' : ''}`}
                                                aria-invalid={Boolean(appFormErrors.INFO)}
                                                style={{ minHeight: '94px' }}
                                                value={newAppForm.INFO}
                                                onChange={e => {
                                                    setNewAppForm({ ...newAppForm, INFO: e.target.value });
                                                    if (appFormErrors.INFO) setAppFormErrors(prev => ({ ...prev, INFO: null }));
                                                }}
                                                placeholder="Job description, notes, etc."
                                                dir="auto"
                                            />
                                            {appFormErrors.INFO && <div role="alert" className="field-error-msg">{appFormErrors.INFO}</div>}
                                        </div>
                                    </div>
                                </div>
                            </div>
                            <div className="modal-footer">
                                <button type="button" className="btn" onClick={closeAddModal} disabled={isAdding}>Cancel</button>
                                <button type="submit" className="btn btn-primary" disabled={isAdding}>
                                    {isAdding ? 'Adding...' : 'Save Application'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
                </ModalPortal>
            )}

            {/* CSV / Excel Column Mapping Modal */}
            <CsvColumnMappingModal
                pendingImport={pendingCsvImport}
                timezone={settings?.timezone}
                isImporting={isImportingCsv}
                onCancel={cancelCsvImport}
                onConfirm={confirmCsvImport}
            />

            {/* CSV / Excel Duplicate & Conflict Resolution Modal */}
            <CsvImportConflictModal
                pendingConflict={pendingCsvConflict}
                isImporting={isImportingCsv}
                onResolve={resolveCsvConflict}
            />

            {/* Reject Application Modal */}
            <RejectModal
                isOpen={!!rejectModalApp}
                companyName={rejectModalApp?.COMPANY}
                timezone={settings?.timezone}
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