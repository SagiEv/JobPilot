import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { useConfirm } from '../ConfirmProvider';
import { formatDate } from '../../utils/helpers';
import InlineSpinner from '../InlineSpinner';
import {
    UserIcon,
    MapPinIcon,
    TrashIcon,
    StarIcon,
    CheckIcon,
    ExternalLinkIcon,
    ListIcon,
    GridIcon,
} from '../Icons';

const getItemKey = (job) => job.queueKey ?? job.id;

const QUEUE_PREFS_STORAGE_KEY = 'jobpilot.search.queuePrefs';
const VALID_SORT_BY = new Set(['date', 'company', 'title', 'bookmarked']);
const VALID_SORT_ORDER = new Set(['desc', 'asc']);
const VALID_VIEW_MODES = new Set(['list', 'grid']);
const EXIT_ANIMATION_MS = 240;

const readQueuePrefs = () => {
    const defaults = { sortBy: 'date', sortOrder: 'desc', viewMode: 'list' };
    try {
        if (typeof window === 'undefined' || !window.localStorage) return defaults;
        const raw = window.localStorage.getItem(QUEUE_PREFS_STORAGE_KEY);
        if (!raw) return defaults;
        const parsed = JSON.parse(raw);
        return {
            sortBy: VALID_SORT_BY.has(parsed?.sortBy) ? parsed.sortBy : defaults.sortBy,
            sortOrder: VALID_SORT_ORDER.has(parsed?.sortOrder) ? parsed.sortOrder : defaults.sortOrder,
            viewMode: VALID_VIEW_MODES.has(parsed?.viewMode) ? parsed.viewMode : defaults.viewMode,
        };
    } catch {
        return defaults;
    }
};

const writeQueuePrefs = (prefs) => {
    try {
        if (typeof window === 'undefined' || !window.localStorage) return;
        window.localStorage.setItem(QUEUE_PREFS_STORAGE_KEY, JSON.stringify(prefs));
    } catch {
        // Ignore storage errors (private mode / quota)
    }
};

const prefersReducedMotion = () => {
    try {
        return Boolean(
            typeof window !== 'undefined' &&
            window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
        );
    } catch {
        return false;
    }
};

const compareJobs = (a, b, sortBy, sortOrder) => {
    const dateA = new Date(a.scraped_at || a.published_at || a.created_at || 0).getTime();
    const dateB = new Date(b.scraped_at || b.published_at || b.created_at || 0).getTime();

    if (sortBy === 'bookmarked') {
        const bmDiff = Number(Boolean(b.bookmarked)) - Number(Boolean(a.bookmarked));
        if (bmDiff !== 0) return sortOrder === 'desc' ? bmDiff : -bmDiff;
        if (dateB !== dateA) return dateB - dateA;
    } else if (sortBy === 'company') {
        const cmp = (a.company || '').localeCompare(b.company || '');
        if (cmp !== 0) return sortOrder === 'asc' ? cmp : -cmp;
    } else if (sortBy === 'title') {
        const cmp = (a.title || '').localeCompare(b.title || '');
        if (cmp !== 0) return sortOrder === 'asc' ? cmp : -cmp;
    } else {
        // default: date
        const cmp = dateB - dateA;
        if (cmp !== 0) return sortOrder === 'desc' ? cmp : -cmp;
    }

    // Deterministic tie-breaker chain so batch-scraped items never shuffle after mutations
    const companyTie = (a.company || '').localeCompare(b.company || '');
    if (companyTie !== 0) return companyTie;

    const titleTie = (a.title || '').localeCompare(b.title || '');
    if (titleTie !== 0) return titleTie;

    const idA = Number(a.sourceId ?? a.id);
    const idB = Number(b.sourceId ?? b.id);
    if (Number.isFinite(idA) && Number.isFinite(idB) && idA !== idB) {
        return idB - idA;
    }

    return String(getItemKey(a)).localeCompare(String(getItemKey(b)));
};

const ScrapedJobsQueue = ({
    scrapedJobs = [],
    loading = false,
    contactsByCompany = new Map(),
    timezone,
    onToggleBookmark,
    onMarkAsSeen,
    onRemoveJob,
    onBulkRemove,
    onBulkMarkSeen,
    onBulkBookmark,
    onOpenContacts,
    isBulkRemoving = false,
}) => {
    const confirm = useConfirm();
    const initialPrefs = useMemo(() => readQueuePrefs(), []);

    // Filter, sort, layout & selection state
    const [searchText, setSearchText] = useState('');
    const [selectedCompany, setSelectedCompany] = useState('all');
    const [sourceFilter, setSourceFilter] = useState('all'); // 'all' | 'scraper' | 'rss'
    const [statusFilter, setStatusFilter] = useState('unseen'); // 'unseen' | 'bookmarked' | 'all'
    const [sortBy, setSortBy] = useState(initialPrefs.sortBy);
    const [sortOrder, setSortOrder] = useState(initialPrefs.sortOrder);
    const [viewMode, setViewMode] = useState(initialPrefs.viewMode); // 'list' | 'grid'
    const [selectedIds, setSelectedIds] = useState([]);
    const [exitingMap, setExitingMap] = useState(() => new Map()); // queueKey -> { job, reason }
    const exitTimersRef = useRef(new Map());
    const selectAllRef = useRef(null);

    // Persist sort & layout preferences
    useEffect(() => {
        writeQueuePrefs({ sortBy, sortOrder, viewMode });
    }, [sortBy, sortOrder, viewMode]);

    // Cleanup pending exit timers on unmount
    useEffect(() => {
        const timers = exitTimersRef.current;
        return () => {
            timers.forEach((timerId) => clearTimeout(timerId));
            timers.clear();
        };
    }, []);

    const clearAllExiting = useCallback(() => {
        exitTimersRef.current.forEach((timerId) => clearTimeout(timerId));
        exitTimersRef.current.clear();
        setExitingMap((prev) => (prev.size === 0 ? prev : new Map()));
    }, []);

    const handleStatusFilterChange = (nextStatus) => {
        if (nextStatus === statusFilter) return;
        clearAllExiting();
        setStatusFilter(nextStatus);
    };

    const triggerExit = useCallback((jobsToExit, reason) => {
        if (!Array.isArray(jobsToExit) || jobsToExit.length === 0) return;
        if (prefersReducedMotion()) return;

        setExitingMap((prev) => {
            const next = new Map(prev);
            for (const job of jobsToExit) {
                const key = getItemKey(job);
                next.set(key, { job, reason });
            }
            return next;
        });

        for (const job of jobsToExit) {
            const key = getItemKey(job);
            const existingTimer = exitTimersRef.current.get(key);
            if (existingTimer) clearTimeout(existingTimer);

            const timerId = setTimeout(() => {
                exitTimersRef.current.delete(key);
                setExitingMap((prev) => {
                    if (!prev.has(key)) return prev;
                    const next = new Map(prev);
                    next.delete(key);
                    return next;
                });
            }, EXIT_ANIMATION_MS);
            exitTimersRef.current.set(key, timerId);
        }
    }, []);

    const hasRssItems = useMemo(
        () => (scrapedJobs || []).some((j) => j.source === 'rss'),
        [scrapedJobs]
    );

    // Distinct companies with job counts
    const companyOptions = useMemo(() => {
        const counts = new Map();
        (scrapedJobs || []).forEach((job) => {
            const name = (job.company || 'Unknown').trim();
            counts.set(name, (counts.get(name) || 0) + 1);
        });
        return Array.from(counts.entries())
            .sort((a, b) => a[0].localeCompare(b[0]));
    }, [scrapedJobs]);

    const unseenCount = useMemo(() => (scrapedJobs || []).filter((j) => !j.seen).length, [scrapedJobs]);
    const bookmarkedCount = useMemo(() => (scrapedJobs || []).filter((j) => j.bookmarked).length, [scrapedJobs]);

    // Filtered & deterministically sorted jobs
    const displayedJobs = useMemo(() => {
        const q = searchText.trim().toLowerCase();

        return [...(scrapedJobs || [])]
            .filter((job) => {
                const jobSource = job.source || 'scraper';
                if (sourceFilter !== 'all' && jobSource !== sourceFilter) {
                    return false;
                }
                if (selectedCompany !== 'all' && (job.company || 'Unknown').trim() !== selectedCompany) {
                    return false;
                }
                if (statusFilter === 'unseen' && job.seen) return false;
                if (statusFilter === 'bookmarked' && !job.bookmarked) return false;
                if (q) {
                    const hay = `${job.title || ''} ${job.company || ''} ${job.location || ''} ${job.category || ''}`.toLowerCase();
                    if (!hay.includes(q)) return false;
                }
                return true;
            })
            .sort((a, b) => compareJobs(a, b, sortBy, sortOrder));
    }, [scrapedJobs, sourceFilter, selectedCompany, statusFilter, searchText, sortBy, sortOrder]);

    // Merge still-animating ghost snapshots back in their deterministic slot so exit collapse never jumps
    const renderedJobs = useMemo(() => {
        if (exitingMap.size === 0) return displayedJobs;
        const presentKeys = new Set(displayedJobs.map(getItemKey));
        const ghosts = [];
        exitingMap.forEach(({ job }, key) => {
            if (!presentKeys.has(key)) {
                ghosts.push(job);
            }
        });
        if (ghosts.length === 0) return displayedJobs;
        return [...displayedJobs, ...ghosts].sort((a, b) => compareJobs(a, b, sortBy, sortOrder));
    }, [displayedJobs, exitingMap, sortBy, sortOrder]);

    // Derive visible selected keys without cascading effect setState
    const visibleSelectedIds = useMemo(() => {
        const visibleSet = new Set(displayedJobs.map(getItemKey));
        return selectedIds.filter((id) => visibleSet.has(id));
    }, [displayedJobs, selectedIds]);

    const allVisibleSelected = displayedJobs.length > 0 && visibleSelectedIds.length === displayedJobs.length;
    const someVisibleSelected = visibleSelectedIds.length > 0 && visibleSelectedIds.length < displayedJobs.length;

    useEffect(() => {
        if (selectAllRef.current) {
            selectAllRef.current.indeterminate = someVisibleSelected;
        }
    }, [someVisibleSelected]);

    const toggleSelect = (key) => {
        setSelectedIds((prev) => (prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]));
    };

    const handleToggleSelectAll = (e) => {
        if (e.target.checked) {
            setSelectedIds(displayedJobs.map(getItemKey));
        } else {
            setSelectedIds([]);
        }
    };

    const handleRemoveSingle = (itemKey, job) => {
        if (exitingMap.has(itemKey)) return;
        triggerExit([job], 'delete');
        setSelectedIds((prev) => prev.filter((id) => id !== itemKey));
        onRemoveJob?.(itemKey, job);
    };

    const handleMarkSeenSingle = (itemKey, job) => {
        if (exitingMap.has(itemKey) || job.seen) return;
        if (statusFilter === 'unseen') {
            triggerExit([job], 'seen');
        }
        setSelectedIds((prev) => prev.filter((id) => id !== itemKey));
        onMarkAsSeen?.(itemKey, job);
    };

    const handleToggleBookmarkSingle = (itemKey, job) => {
        if (exitingMap.has(itemKey)) return;
        if (statusFilter === 'bookmarked' && job.bookmarked) {
            triggerExit([job], 'unbookmark');
        }
        onToggleBookmark?.(itemKey, job.bookmarked, job);
    };

    const handleBulkRemove = async () => {
        if (visibleSelectedIds.length === 0) return;
        const ok = await confirm(`Remove ${visibleSelectedIds.length} selected job${visibleSelectedIds.length === 1 ? '' : 's'} from the queue?`);
        if (!ok) return;
        const idsToRemove = [...visibleSelectedIds];
        const jobsToRemove = displayedJobs.filter((j) => idsToRemove.includes(getItemKey(j)));
        triggerExit(jobsToRemove, 'delete');
        setSelectedIds([]);
        await onBulkRemove?.(idsToRemove);
    };

    const handleBulkMarkSeen = async () => {
        if (visibleSelectedIds.length === 0) return;
        const unseenJobs = displayedJobs.filter((j) => visibleSelectedIds.includes(getItemKey(j)) && !j.seen);
        const unseenKeys = unseenJobs.map(getItemKey);
        if (unseenKeys.length > 0) {
            if (statusFilter === 'unseen') {
                triggerExit(unseenJobs, 'seen');
            }
            await onBulkMarkSeen?.(unseenKeys);
        }
        setSelectedIds([]);
    };

    const handleBulkBookmark = async () => {
        if (visibleSelectedIds.length === 0) return;
        await onBulkBookmark?.([...visibleSelectedIds]);
        setSelectedIds([]);
    };

    const sortDirLabel = sortBy === 'date'
        ? (sortOrder === 'desc' ? '↓ Newest' : '↑ Oldest')
        : sortBy === 'bookmarked'
            ? (sortOrder === 'desc' ? '★ First' : '☆ First')
            : (sortOrder === 'asc' ? '↑ A–Z' : '↓ Z–A');

    const handleSortByChange = (nextSort) => {
        setSortBy(nextSort);
        if (nextSort === 'company' || nextSort === 'title') {
            setSortOrder('asc');
        } else {
            setSortOrder('desc');
        }
    };

    const hasSecondaryFilters = Boolean(
        searchText.trim() || selectedCompany !== 'all' || sourceFilter !== 'all'
    );
    const isInboxZeroUnseen =
        !loading &&
        scrapedJobs.length > 0 &&
        renderedJobs.length === 0 &&
        statusFilter === 'unseen' &&
        unseenCount === 0 &&
        !hasSecondaryFilters;
    const isEmptyBookmarked =
        !loading &&
        scrapedJobs.length > 0 &&
        renderedJobs.length === 0 &&
        statusFilter === 'bookmarked' &&
        bookmarkedCount === 0 &&
        !hasSecondaryFilters;

    return (
        <div className="card sp-queue-card">
            {/* Queue Controls Toolbar */}
            <div className="sp-queue-toolbar">
                <div className="sp-queue-filters">
                    <div className="sp-status-pills" role="tablist" aria-label="Filter jobs by status">
                        <button
                            type="button"
                            role="tab"
                            aria-selected={statusFilter === 'unseen'}
                            className={`sp-pill ${statusFilter === 'unseen' ? 'sp-pill--active' : ''}`}
                            onClick={() => handleStatusFilterChange('unseen')}
                        >
                            Unseen ({loading ? (
                                <InlineSpinner size="xs" tone={statusFilter === 'unseen' ? 'light' : 'inherit'} label="Loading unseen jobs count" />
                            ) : unseenCount})
                        </button>
                        <button
                            type="button"
                            role="tab"
                            aria-selected={statusFilter === 'bookmarked'}
                            className={`sp-pill ${statusFilter === 'bookmarked' ? 'sp-pill--active' : ''}`}
                            onClick={() => handleStatusFilterChange('bookmarked')}
                        >
                            ★ Bookmarked ({loading ? (
                                <InlineSpinner size="xs" tone={statusFilter === 'bookmarked' ? 'light' : 'inherit'} label="Loading bookmarked jobs count" />
                            ) : bookmarkedCount})
                        </button>
                        <button
                            type="button"
                            role="tab"
                            aria-selected={statusFilter === 'all'}
                            className={`sp-pill ${statusFilter === 'all' ? 'sp-pill--active' : ''}`}
                            onClick={() => handleStatusFilterChange('all')}
                        >
                            All ({loading ? (
                                <InlineSpinner size="xs" tone={statusFilter === 'all' ? 'light' : 'inherit'} label="Loading all jobs count" />
                            ) : scrapedJobs.length})
                        </button>
                    </div>

                    <input
                        type="text"
                        className="field-input sp-queue-search"
                        placeholder="Search job title, company, location..."
                        aria-label="Search scraped jobs"
                        value={searchText}
                        onChange={(e) => setSearchText(e.target.value)}
                    />
                </div>

                <div className="sp-queue-sort-group">
                    {hasRssItems && (
                        <select
                            className="field-input sp-queue-select"
                            aria-label="Filter by source"
                            value={sourceFilter}
                            onChange={(e) => setSourceFilter(e.target.value)}
                        >
                            <option value="all">All Sources</option>
                            <option value="scraper">Career Sites</option>
                            <option value="rss">RSS Feeds</option>
                        </select>
                    )}

                    <select
                        className="field-input sp-queue-select"
                        aria-label="Filter by company"
                        value={selectedCompany}
                        onChange={(e) => setSelectedCompany(e.target.value)}
                    >
                        <option value="all">{loading ? 'All Companies' : `All Companies (${companyOptions.length})`}</option>
                        {companyOptions.map(([company, count]) => (
                            <option key={company} value={company}>
                                {company} ({count})
                            </option>
                        ))}
                    </select>

                    <select
                        className="field-input sp-queue-select"
                        aria-label="Sort scraped jobs"
                        value={sortBy}
                        onChange={(e) => handleSortByChange(e.target.value)}
                    >
                        <option value="date">Sort by Date</option>
                        <option value="company">Sort by Company</option>
                        <option value="title">Sort by Title</option>
                        <option value="bookmarked">Sort by Bookmarked</option>
                    </select>

                    <button
                        type="button"
                        className="btn sp-sort-dir-btn"
                        onClick={() => setSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
                    >
                        {sortDirLabel}
                    </button>

                    <div className="sp-view-toggle" role="group" aria-label="Job list layout">
                        <button
                            type="button"
                            className={`sp-view-toggle__btn ${viewMode === 'list' ? 'sp-view-toggle__btn--active' : ''}`}
                            aria-label="Compact list view"
                            aria-pressed={viewMode === 'list'}
                            title="Compact list view"
                            onClick={() => setViewMode('list')}
                        >
                            <ListIcon size={14} />
                        </button>
                        <button
                            type="button"
                            className={`sp-view-toggle__btn ${viewMode === 'grid' ? 'sp-view-toggle__btn--active' : ''}`}
                            aria-label="Compact grid view"
                            aria-pressed={viewMode === 'grid'}
                            title="Compact grid view"
                            onClick={() => setViewMode('grid')}
                        >
                            <GridIcon size={14} />
                        </button>
                    </div>
                </div>
            </div>

            {/* Bulk Selection Bar */}
            {!loading && displayedJobs.length > 0 && (
                <div className={`sp-bulk-bar ${visibleSelectedIds.length > 0 ? 'sp-bulk-bar--active' : 'sp-bulk-bar--idle'}`}>
                    <label className="sp-select-all">
                        <input
                            ref={selectAllRef}
                            type="checkbox"
                            checked={allVisibleSelected}
                            onChange={handleToggleSelectAll}
                        />
                        <span>
                            {allVisibleSelected
                                ? `All ${displayedJobs.length} selected`
                                : `Select all (${displayedJobs.length})`}
                        </span>
                    </label>

                    {visibleSelectedIds.length > 0 ? (
                        <div className="sp-bulk-actions">
                            <span className="sp-bulk-count">{visibleSelectedIds.length} selected</span>
                            <button type="button" className="btn btn-sm" onClick={handleBulkBookmark}>
                                ★ Bookmark
                            </button>
                            <button type="button" className="btn btn-sm" onClick={handleBulkMarkSeen}>
                                ✓ Mark Seen
                            </button>
                            <button
                                type="button"
                                className="btn btn-sm sp-btn-danger"
                                onClick={handleBulkRemove}
                                disabled={isBulkRemoving}
                            >
                                ✕ Remove Selected ({visibleSelectedIds.length})
                            </button>
                            <button
                                type="button"
                                className="btn btn-sm"
                                onClick={() => setSelectedIds([])}
                            >
                                Clear
                            </button>
                        </div>
                    ) : (
                        <span className="sp-queue-showing">
                            Showing {displayedJobs.length} of {scrapedJobs.length} job{scrapedJobs.length === 1 ? '' : 's'}
                        </span>
                    )}
                </div>
            )}

            {/* Queue List / Grid / States */}
            <div className="sp-queue-scroll">
                {loading ? (
                    <div className="sp-queue-empty" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
                        <InlineSpinner size="sm" label="Loading scraped jobs" />
                        <span>Loading job matches…</span>
                    </div>
                ) : scrapedJobs.length === 0 ? (
                    <div className="sp-queue-empty">
                        No job matches yet. Configure your keywords, target sites, or RSS feeds, then click <strong>Run Search</strong> or <strong>Poll Now</strong>.
                    </div>
                ) : isInboxZeroUnseen ? (
                    <div className="sp-queue-empty sp-queue-empty--inbox-zero">
                        <div className="sp-inbox-zero-icon" aria-hidden="true">
                            <CheckIcon size={18} />
                        </div>
                        <div className="sp-inbox-zero-title">All caught up!</div>
                        <p className="sp-inbox-zero-sub">
                            You have 0 unseen matches across {scrapedJobs.length} saved job{scrapedJobs.length === 1 ? '' : 's'}.
                        </p>
                        <div className="sp-inbox-zero-actions">
                            <button
                                type="button"
                                className="btn btn-sm btn-primary"
                                onClick={() => handleStatusFilterChange('all')}
                            >
                                View All ({scrapedJobs.length})
                            </button>
                            {bookmarkedCount > 0 && (
                                <button
                                    type="button"
                                    className="btn btn-sm"
                                    onClick={() => handleStatusFilterChange('bookmarked')}
                                >
                                    ★ View Bookmarked ({bookmarkedCount})
                                </button>
                            )}
                        </div>
                    </div>
                ) : isEmptyBookmarked ? (
                    <div className="sp-queue-empty sp-queue-empty--inbox-zero">
                        <div className="sp-inbox-zero-title">No bookmarked matches yet</div>
                        <p className="sp-inbox-zero-sub">
                            Star any job match to save it here for quick follow-up.
                        </p>
                        <div className="sp-inbox-zero-actions">
                            {unseenCount > 0 && (
                                <button
                                    type="button"
                                    className="btn btn-sm btn-primary"
                                    onClick={() => handleStatusFilterChange('unseen')}
                                >
                                    View Unseen ({unseenCount})
                                </button>
                            )}
                            <button
                                type="button"
                                className={`btn btn-sm ${unseenCount === 0 ? 'btn-primary' : ''}`}
                                onClick={() => handleStatusFilterChange('all')}
                            >
                                View All ({scrapedJobs.length})
                            </button>
                        </div>
                    </div>
                ) : renderedJobs.length === 0 ? (
                    <div className="sp-queue-empty">
                        No jobs match the current filters.
                        <div style={{ marginTop: '10px' }}>
                            <button
                                type="button"
                                className="btn btn-sm"
                                onClick={() => {
                                    clearAllExiting();
                                    setSearchText('');
                                    setSelectedCompany('all');
                                    setSourceFilter('all');
                                    setStatusFilter('all');
                                }}
                            >
                                Reset Filters
                            </button>
                        </div>
                    </div>
                ) : (
                    <div className={viewMode === 'list' ? 'sp-jobs-list' : 'sp-jobs-grid'}>
                        {renderedJobs.map((job) => {
                            const itemKey = getItemKey(job);
                            const exitState = exitingMap.get(itemKey);
                            const exitReason = exitState?.reason || null;
                            const isExiting = Boolean(exitReason);
                            const isSelected = !isExiting && visibleSelectedIds.includes(itemKey);
                            const referralContacts = contactsByCompany.get((job.company || '').trim().toLowerCase()) || [];
                            const jobDate = job.scraped_at || job.published_at || job.created_at;
                            const formattedDate = jobDate ? (formatDate(jobDate, timezone) || new Date(jobDate).toLocaleDateString()) : '';
                            const isRss = job.source === 'rss';

                            const renderReferralBadge = () => {
                                if (referralContacts.length === 0) return null;
                                const contactNames = referralContacts
                                    .map((c) => (typeof c === 'string' ? c : c.name))
                                    .filter(Boolean);
                                const label = contactNames.length === 1 ? contactNames[0] : `${referralContacts.length} contacts`;
                                return (
                                    <button
                                        type="button"
                                        className="sp-referral-badge sp-referral-badge--btn"
                                        onClick={() => onOpenContacts?.(job.company, referralContacts)}
                                        title={`View ${contactNames.length > 1 ? 'contacts' : 'contact'}: ${contactNames.join(', ')}`}
                                        aria-label={`View network contacts at ${job.company}`}
                                    >
                                        <UserIcon size={11} />
                                        <span>{label}</span>
                                    </button>
                                );
                            };

                            const renderSourceAndTags = () => (
                                <>
                                    {hasRssItems && (
                                        <span
                                            className={`sp-source-badge ${isRss ? 'sp-source-badge--rss' : 'sp-source-badge--scraper'}`}
                                            title={isRss ? 'Discovered via RSS feed' : 'Discovered via Career Site scraper'}
                                        >
                                            {isRss ? 'RSS' : 'Scraper'}
                                        </span>
                                    )}
                                    {isRss && job.category && job.category !== 'General' && (
                                        <span className="sp-meta-tag">{job.category}</span>
                                    )}
                                    {isRss && job.seniority && (
                                        <span className="sp-meta-tag">{job.seniority}</span>
                                    )}
                                </>
                            );

                            const renderActionControls = () => (
                                <>
                                    <button
                                        type="button"
                                        className={`sp-icon-action sp-icon-action--bookmark ${job.bookmarked ? 'sp-icon-action--bookmarked' : ''}`}
                                        onClick={() => handleToggleBookmarkSingle(itemKey, job)}
                                        disabled={isExiting}
                                        title={job.bookmarked ? 'Remove Bookmark' : 'Bookmark Job'}
                                        aria-label={job.bookmarked ? 'Remove Bookmark' : 'Bookmark Job'}
                                    >
                                        <StarIcon size={14} filled={Boolean(job.bookmarked)} />
                                    </button>
                                    {!job.seen && (
                                        <button
                                            type="button"
                                            className="sp-icon-action sp-icon-action--seen"
                                            onClick={() => handleMarkSeenSingle(itemKey, job)}
                                            disabled={isExiting}
                                            title="Mark as seen"
                                            aria-label="Mark as seen"
                                        >
                                            <CheckIcon size={14} />
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        className="sp-icon-action sp-icon-action--delete"
                                        onClick={() => handleRemoveSingle(itemKey, job)}
                                        disabled={isExiting}
                                        title="Delete"
                                        aria-label="Delete"
                                    >
                                        <TrashIcon size={14} />
                                    </button>
                                    <a
                                        href={job.url}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="btn btn-sm btn-primary sp-apply-btn"
                                        onClick={() => {
                                            if (!job.seen) handleMarkSeenSingle(itemKey, job);
                                        }}
                                    >
                                        <span>Apply</span>
                                        <ExternalLinkIcon size={11} />
                                    </a>
                                </>
                            );

                            const slotClass = [
                                'sp-job-slot',
                                viewMode === 'list' ? 'sp-job-slot--list' : 'sp-job-slot--grid',
                                isExiting ? `sp-job-slot--exiting sp-job-slot--exit-${exitReason}` : '',
                            ].filter(Boolean).join(' ');

                            const cardClass = [
                                'sp-job-card',
                                viewMode === 'list' ? 'sp-job-card--row' : 'sp-job-card--grid',
                                !job.seen ? 'sp-job-card--unseen' : '',
                                isSelected ? 'sp-job-card--selected' : '',
                                isExiting ? `sp-job-card--exiting sp-job-card--exit-${exitReason}` : '',
                            ].filter(Boolean).join(' ');

                            return (
                                <div key={itemKey} className={slotClass} data-exiting={exitReason || undefined}>
                                    <div className="sp-job-slot__inner">
                                        {viewMode === 'list' ? (
                                            <div className={cardClass}>
                                                <label className="sp-job-card__check" title={`Select ${job.title}`}>
                                                    <input
                                                        type="checkbox"
                                                        checked={isSelected}
                                                        disabled={isExiting}
                                                        onChange={() => toggleSelect(itemKey)}
                                                        aria-label={`Select ${job.title}`}
                                                    />
                                                </label>

                                                <div className="sp-job-card__main">
                                                    <h4 className="sp-job-card__title" title={job.title}>
                                                        <span
                                                            className={`sp-unseen-dot ${job.seen ? 'sp-unseen-dot--hidden' : ''}`}
                                                            title={job.seen ? undefined : 'Unseen'}
                                                            aria-hidden="true"
                                                        />
                                                        <span className="sp-job-card__title-text">{job.title}</span>
                                                    </h4>
                                                    <div className="sp-job-card__company-row">
                                                        <span className="sp-job-card__company">{job.company}</span>
                                                        {renderSourceAndTags()}
                                                        {renderReferralBadge()}
                                                        {job.location && (
                                                            <span className="sp-job-card__location-inline">
                                                                <MapPinIcon size={11} />
                                                                <span>{job.location}</span>
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>

                                                <div className="sp-job-card__rail">
                                                    {formattedDate && (
                                                        <span className="sp-job-card__date">{formattedDate}</span>
                                                    )}
                                                    <div className="sp-job-card__actions">
                                                        {renderActionControls()}
                                                    </div>
                                                </div>
                                            </div>
                                        ) : (
                                            <div className={cardClass}>
                                                <div className="sp-job-card__top">
                                                    <label className="sp-job-card__check" title={`Select ${job.title}`}>
                                                        <input
                                                            type="checkbox"
                                                            checked={isSelected}
                                                            disabled={isExiting}
                                                            onChange={() => toggleSelect(itemKey)}
                                                            aria-label={`Select ${job.title}`}
                                                        />
                                                    </label>
                                                    <div className="sp-job-card__heading">
                                                        <h4 className="sp-job-card__title" title={job.title}>
                                                            <span
                                                                className={`sp-unseen-dot ${job.seen ? 'sp-unseen-dot--hidden' : ''}`}
                                                                title={job.seen ? undefined : 'Unseen'}
                                                                aria-hidden="true"
                                                            />
                                                            <span className="sp-job-card__title-text">{job.title}</span>
                                                        </h4>
                                                        <div className="sp-job-card__company-row">
                                                            <span className="sp-job-card__company">{job.company}</span>
                                                            {renderSourceAndTags()}
                                                            {renderReferralBadge()}
                                                        </div>
                                                    </div>
                                                </div>

                                                {job.location && (
                                                    <div className="sp-job-card__location">
                                                        <MapPinIcon size={11} />
                                                        <span>{job.location}</span>
                                                    </div>
                                                )}

                                                <div className="sp-job-card__footer">
                                                    <span className="sp-job-card__date">{formattedDate}</span>
                                                    <div className="sp-job-card__actions">
                                                        {renderActionControls()}
                                                    </div>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );
};

export default ScrapedJobsQueue;
