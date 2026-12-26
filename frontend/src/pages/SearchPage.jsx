import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useSearch, normalizeKeywordKey } from '../hooks/useSearch';
import { useRss } from '../hooks/useRss';
import { useToast } from '../components/ToastProvider';
import { useScrapedJobs } from '../hooks/useScrapedJobs';
import { useContacts } from '../hooks/useContacts';
import { useSettings } from '../hooks/useSettings';
import ScrapedJobsQueue from '../components/search/ScrapedJobsQueue';
import NetworkSiteSuggestions from '../components/search/NetworkSiteSuggestions';
import CompanyContactsModal from '../components/search/CompanyContactsModal';
import InlineSpinner from '../components/InlineSpinner';
import EmptyStateGuide from '../components/onboarding/EmptyStateGuide';
import {
    UserIcon,
    SearchIcon,
    EditIcon,
    TrashIcon,
    RefreshIcon,
    ExternalLinkIcon,
} from '../components/Icons';
import { validateEntityName, validateOptionalUrl, getFriendlyApiError } from '../utils/inputValidation';

const AUTO_PAUSED_STATUSES = new Set(['blocked', 'invalid', 'unsupported', 'error']);
const RSS_SLOW_POLL_THRESHOLD = 12;

const PROVIDER_LABELS = {
    groq: 'Groq',
    openai: 'OpenAI',
    claude: 'Claude',
    gemini: 'Gemini',
};

const SCHEDULE_LABELS = {
    daily: 'Daily',
    weekly: 'Weekly',
    '2 weeks': '2 weeks',
    monthly: 'Monthly',
};

const GENERIC_SUBDOMAINS = new Set([
    'www', 'jobs', 'careers', 'career', 'join', 'apply', 'hire', 'hiring',
    'work', 'talent', 'recruiting', 'boards', 'board', 'app', 'portal', 'go',
]);

const ATS_PATH_HOSTS = new Set([
    'greenhouse.io', 'lever.co', 'comeet.com', 'ashbyhq.com', 'smartrecruiters.com',
    'workable.com', 'breezy.hr', 'bamboohr.com', 'recruitee.com', 'jobvite.com',
]);

const inferCompanyFromUrl = (rawUrl = '') => {
    const trimmed = String(rawUrl || '').trim();
    if (!trimmed || !trimmed.includes('.')) return '';
    try {
        const parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
        const hostParts = parsed.hostname.toLowerCase().split('.').filter(Boolean);
        if (hostParts.length < 2) return '';
        const rootDomain = hostParts.slice(-2).join('.');
        let slug = '';
        if (ATS_PATH_HOSTS.has(rootDomain)) {
            const pathSegs = parsed.pathname.split('/').filter(Boolean);
            slug = pathSegs.find(seg => !['jobs', 'careers', 'embed', 'v2', 'positions', 'openings'].includes(seg.toLowerCase())) || '';
        } else {
            const meaningful = hostParts.slice(0, -1).filter(p => !GENERIC_SUBDOMAINS.has(p) && p !== 'co' && p !== 'com' && p !== 'org' && p !== 'net');
            slug = meaningful[meaningful.length - 1] || hostParts[0] || '';
        }
        if (!slug || slug.length < 2) return '';
        return slug
            .split(/[-_]+/)
            .filter(Boolean)
            .map(part => part.charAt(0).toUpperCase() + part.slice(1))
            .join(' ');
    } catch {
        return '';
    }
};

const isAutoPausedSource = (source) =>
    Boolean(source && !source.enabled && AUTO_PAUSED_STATUSES.has(source.last_status));

const isSourceInBackoff = (source) => {
    if (!source || !source.enabled || !source.consecutive_failures || !source.next_retry_at) {
        return false;
    }
    const ts = new Date(source.next_retry_at).getTime();
    return !Number.isNaN(ts) && ts > Date.now();
};

const formatRelativeShort = (isoDate) => {
    if (!isoDate) return '';
    const ts = new Date(isoDate).getTime();
    if (Number.isNaN(ts)) return '';
    const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60000));
    if (diffMin < 1) return 'just now';
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h ago`;
    const diffDays = Math.floor(diffHr / 24);
    return `${diffDays}d ago`;
};

const formatNextRetryShort = (isoDate) => {
    if (!isoDate) return '';
    const ts = new Date(isoDate).getTime();
    if (Number.isNaN(ts)) return '';
    const diffMin = Math.max(0, Math.ceil((ts - Date.now()) / 60000));
    if (diffMin < 1) return 'soon';
    if (diffMin < 60) return `in ${diffMin}m`;
    const diffHr = Math.round(diffMin / 60);
    if (diffHr < 24) return `in ${diffHr}h`;
    const diffDays = Math.round(diffHr / 24);
    return `in ${diffDays}d`;
};

const getFailureCap = (source, sourceType) => {
    const status = source?.last_status;
    const err = String(source?.last_error || '').toLowerCase();
    if (status === 'invalid') return 2;
    if (status === 'blocked' || status === 'unsupported') return 3;
    if (sourceType === 'site' && status === 'empty') return 3;
    if (status === 'error') {
        if (/404|410|dns|not found/.test(err)) return 2;
        if (/ssl|tls|certificate/.test(err)) return 3;
    }
    return sourceType === 'rss' ? 5 : 4;
};

const getPausedStatusLabel = (status, sourceType) => {
    if (status === 'blocked') return 'Auto-paused · Blocked';
    if (status === 'invalid') return sourceType === 'rss' ? 'Auto-paused · Invalid feed' : 'Auto-paused · Invalid URL';
    if (status === 'unsupported') return 'Auto-paused · Unsupported page';
    return 'Auto-paused · Error';
};

const normalizeSuggestionUrl = (raw = '') => {
    try {
        const parsed = new URL(raw);
        const pathname = parsed.pathname.length > 1 ? parsed.pathname.replace(/\/+$/, '') : parsed.pathname;
        return `${parsed.hostname.toLowerCase()}${pathname}`;
    } catch {
        return String(raw || '').trim().toLowerCase();
    }
};

const toSafeHref = (raw = '') => {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return '';
    try {
        const parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : '';
    } catch {
        return '';
    }
};

const formatDisplayUrl = (raw = '') => {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return '';
    try {
        const parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
        const host = parsed.hostname.replace(/^www\./i, '');
        const cleanPath = parsed.pathname.replace(/\/+$/, '');
        if (!cleanPath || cleanPath === '/') return host;
        const compactPath = cleanPath.length > 28 ? `${cleanPath.slice(0, 27)}…` : cleanPath;
        return `${host}${compactPath}`;
    } catch {
        return trimmed.length > 44 ? `${trimmed.slice(0, 43)}…` : trimmed;
    }
};

const SourceListToolbar = ({
    itemLabel,
    statusFilter,
    onStatusFilterChange,
    searchQuery,
    onSearchChange,
    totalCount,
    activeCount,
    pausedCount,
    visibleItems,
    onBulkToggle,
    disabled = false,
}) => {
    if (totalCount === 0) return null;
    const offCount = Math.max(0, totalCount - activeCount);
    const visibleDisabled = visibleItems.filter((item) => !item.enabled);
    const shouldEnable = visibleDisabled.length > 0;
    const bulkTargetIds = shouldEnable
        ? visibleDisabled.map((item) => item.id)
        : visibleItems.map((item) => item.id);

    return (
        <div className="sp-source-toolbar">
            <div className="sp-source-pills" role="tablist" aria-label={`Filter ${itemLabel} by status`}>
                <button
                    type="button"
                    role="tab"
                    aria-selected={statusFilter === 'all'}
                    className={`sp-source-pill ${statusFilter === 'all' ? 'sp-source-pill--active' : ''}`}
                    onClick={() => onStatusFilterChange('all')}
                >
                    All ({totalCount})
                </button>
                <button
                    type="button"
                    role="tab"
                    aria-selected={statusFilter === 'active'}
                    className={`sp-source-pill ${statusFilter === 'active' ? 'sp-source-pill--active' : ''}`}
                    onClick={() => onStatusFilterChange('active')}
                >
                    Active ({activeCount})
                </button>
                <button
                    type="button"
                    role="tab"
                    aria-selected={statusFilter === 'off'}
                    className={`sp-source-pill ${statusFilter === 'off' ? 'sp-source-pill--active' : ''}`}
                    onClick={() => onStatusFilterChange('off')}
                >
                    Off ({offCount})
                </button>
                {pausedCount > 0 && (
                    <button
                        type="button"
                        role="tab"
                        aria-selected={statusFilter === 'paused'}
                        className={`sp-source-pill sp-source-pill--warn ${statusFilter === 'paused' ? 'sp-source-pill--active' : ''}`}
                        onClick={() => onStatusFilterChange('paused')}
                    >
                        Paused ({pausedCount})
                    </button>
                )}
            </div>

            <div className="sp-source-toolbar__right">
                <input
                    type="text"
                    className="field-input sp-source-search"
                    placeholder={`Filter ${itemLabel}…`}
                    aria-label={`Filter ${itemLabel}`}
                    value={searchQuery}
                    onChange={(e) => onSearchChange(e.target.value)}
                />
                {visibleItems.length > 0 && (
                    <button
                        type="button"
                        className="btn btn-sm sp-bulk-toggle-btn"
                        disabled={disabled}
                        onClick={() => onBulkToggle?.(bulkTargetIds, shouldEnable)}
                    >
                        {shouldEnable
                            ? `Enable all (${visibleDisabled.length})`
                            : `Disable all (${visibleItems.length})`}
                    </button>
                )}
            </div>
        </div>
    );
};

const SourceHealthBadge = ({ source, sourceType }) => {
    const autoPaused = isAutoPausedSource(source);
    const inBackoff = isSourceInBackoff(source);
    const timestamp = sourceType === 'rss' ? source.last_polled_at : source.last_scraped_at;
    const relTime = formatRelativeShort(timestamp);

    if (autoPaused) {
        return (
            <span
                className="sp-source-health-pill sp-source-health-pill--paused"
                title={source.last_error || 'Auto-paused due to repeated errors. Edit URL or re-enable to retry.'}
            >
                {getPausedStatusLabel(source.last_status, sourceType)}
            </span>
        );
    }

    if (inBackoff) {
        const failures = Number(source.consecutive_failures) || 0;
        const cap = Math.max(failures + 1, getFailureCap(source, sourceType));
        const nextRetryShort = formatNextRetryShort(source.next_retry_at);
        const retryTiming = nextRetryShort ? ` · Next retry ${nextRetryShort}` : '';
        return (
            <span
                className="sp-source-health-pill sp-source-health-pill--backoff"
                title={`${source.last_error || 'Temporary fetch error'} · Attempt ${failures}/${cap}${retryTiming} (auto-pauses after ${cap} consecutive failures).`}
            >
                {failures > 0 ? `Retrying (${failures}/${cap})` : 'Retrying later'}
            </span>
        );
    }

    if (sourceType === 'rss' && source.last_status === 'empty') {
        const isSlow = (source.consecutive_empty_polls || 0) >= RSS_SLOW_POLL_THRESHOLD;
        return (
            <span
                className="sp-source-health-pill sp-source-health-pill--empty"
                title={
                    isSlow
                        ? 'This feed returned 0 items repeatedly and is now checked every 6 hours. See the RSS setup tips (?) for better queries.'
                        : 'Feed responded with 0 items on the last poll.'
                }
            >
                {isSlow ? '0 items · Slow polling (6h)' : '0 items (empty)'}
            </span>
        );
    }

    if (source.last_status === 'ok') {
        const count = Number(source.last_item_count) || 0;
        const unit = sourceType === 'rss' ? (count === 1 ? 'item' : 'items') : (count === 1 ? 'link' : 'links');
        return (
            <span
                className="sp-source-health-pill sp-source-health-pill--ok"
                title={timestamp ? `Last checked ${new Date(timestamp).toLocaleString()}` : undefined}
            >
                {count} {unit}{relTime ? ` · ${relTime}` : ''}
            </span>
        );
    }

    return null;
};

/* ── inline editable site row ─────────────────────────────────── */
const SiteRow = ({ site, referralContacts = [], onToggle, onDelete, onSave, onOpenContacts, addToast }) => {
    const [editing, setEditing] = useState(false);
    const [name, setName] = useState(site.name);
    const [url, setUrl] = useState(site.url);
    const [editErrors, setEditErrors] = useState({});
    const autoPaused = isAutoPausedSource(site);

    const handleSave = () => {
        const errors = {};
        const nameCheck = validateEntityName(name, { label: 'Company name', required: true, minLen: 2, maxLen: 120 });
        if (!nameCheck.valid) errors.name = nameCheck.error;
        const trimmedUrl = url.trim();
        if (!trimmedUrl) {
            errors.url = url.length > 0 ? 'Careers URL is required (cannot be blank or spaces only).' : 'Careers URL is required.';
        } else {
            const urlCheck = validateOptionalUrl(trimmedUrl, { label: 'Careers URL' });
            if (!urlCheck.valid) errors.url = urlCheck.error;
        }
        if (Object.keys(errors).length > 0) {
            setEditErrors(errors);
            addToast?.(Object.values(errors)[0], 'warn');
            return;
        }
        setEditErrors({});
        onSave(site.id, nameCheck.value, trimmedUrl);
        setEditing(false);
    };

    const handleCancel = () => {
        setName(site.name);
        setUrl(site.url);
        setEditErrors({});
        setEditing(false);
    };

    if (editing) {
        return (
            <div className="sp-site-edit-wrap">
                <div className="site-item site-item-editing">
                    <input
                        className={`field-input site-edit-inp${editErrors.name ? ' field-input--error' : ''}`}
                        aria-invalid={Boolean(editErrors.name)}
                        value={name}
                        onChange={e => {
                            setName(e.target.value);
                            if (editErrors.name) setEditErrors(prev => ({ ...prev, name: null }));
                        }}
                        placeholder="Company name"
                        autoFocus
                    />
                    <input
                        className={`field-input site-edit-inp${editErrors.url ? ' field-input--error' : ''}`}
                        aria-invalid={Boolean(editErrors.url)}
                        value={url}
                        onChange={e => {
                            setUrl(e.target.value);
                            if (editErrors.url) setEditErrors(prev => ({ ...prev, url: null }));
                        }}
                        placeholder="URL"
                        onKeyDown={e => e.key === 'Enter' && handleSave()}
                    />
                    <div className="site-edit-actions">
                        <button type="button" className="btn btn-primary btn-sm" onClick={handleSave}>Save</button>
                        <button type="button" className="btn btn-sm" onClick={handleCancel}>Cancel</button>
                    </div>
                </div>
                {(editErrors.name || editErrors.url) && (
                    <div role="alert" className="field-error-msg" style={{ marginBottom: '6px' }}>
                        {editErrors.name || editErrors.url}
                    </div>
                )}
            </div>
        );
    }

    const rowClass = autoPaused
        ? 'site-item sp-site-item--paused'
        : `site-item ${site.enabled ? 'sp-site-item--active' : 'sp-site-item--disabled'}`;
    const safeHref = toSafeHref(site.url);
    const displayUrl = formatDisplayUrl(site.url);

    return (
        <div className={rowClass}>
            <button
                type="button"
                className={`tog ${site.enabled ? 'on' : 'off'}`}
                onClick={() => onToggle(site.id)}
                aria-checked={site.enabled}
                role="switch"
                aria-label={`Toggle ${site.name}`}
            />
            <div className="site-info" style={{ minWidth: 0, overflow: 'hidden', flex: 1 }}>
                <div className="sp-site-name-row">
                    <strong className="sp-site-name" title={site.name}>{site.name}</strong>
                    <SourceHealthBadge source={site} sourceType="site" />
                    {referralContacts.length > 0 && (() => {
                        const contactNames = referralContacts.map((c) => (typeof c === 'string' ? c : c.name)).filter(Boolean);
                        const label = contactNames.length === 1 ? contactNames[0] : `${referralContacts.length} contacts`;
                        return (
                            <button
                                type="button"
                                className="sp-referral-badge sp-referral-badge--btn"
                                onClick={() => onOpenContacts?.(site.name, referralContacts)}
                                title={`View ${contactNames.length > 1 ? 'contacts' : 'contact'}: ${contactNames.join(', ')}`}
                                aria-label={`View network contacts at ${site.name}`}
                            >
                                <UserIcon size={11} />
                                <span>{label}</span>
                            </button>
                        );
                    })()}
                </div>
                {safeHref ? (
                    <a
                        href={safeHref}
                        target="_blank"
                        rel="noreferrer"
                        className="site-url site-url--link"
                        title={site.url}
                    >
                        <span>{displayUrl}</span>
                        <ExternalLinkIcon size={10} />
                    </a>
                ) : (
                    <span className="site-url" title={site.url}>{displayUrl}</span>
                )}
                {autoPaused && (
                    <div className="sp-source-error-line" title={site.last_error || undefined}>
                        {site.last_error || 'Could not extract jobs from this URL'} — skipped from Auto Search
                    </div>
                )}
            </div>
            <div className="site-row-actions">
                {autoPaused && (
                    <button
                        type="button"
                        className="site-action-btn"
                        onClick={() => onToggle(site.id)}
                        title="Re-enable and retry"
                        aria-label={`Retry ${site.name}`}
                    >
                        <RefreshIcon size={13} />
                    </button>
                )}
                <button
                    type="button"
                    className="site-action-btn"
                    onClick={() => setEditing(true)}
                    title="Edit"
                    aria-label={`Edit ${site.name}`}
                >
                    <EditIcon size={13} />
                </button>
                <button
                    type="button"
                    className="site-action-btn site-action-del"
                    onClick={() => onDelete(site.id)}
                    title="Delete"
                    aria-label={`Delete ${site.name}`}
                >
                    <TrashIcon size={13} />
                </button>
            </div>
        </div>
    );
};

/* ── inline editable rss feed row ─────────────────────────────── */
const RssFeedRow = ({ feed, onToggle, onDelete, onSave, addToast }) => {
    const [editing, setEditing] = useState(false);
    const [category, setCategory] = useState(feed.category || 'General');
    const [url, setUrl] = useState(feed.url);
    const [editError, setEditError] = useState('');
    const autoPaused = isAutoPausedSource(feed);

    const handleSave = () => {
        const trimmedUrl = url.trim();
        if (!trimmedUrl) {
            const msg = url.length > 0 ? 'RSS URL is required (cannot be blank or spaces only).' : 'RSS URL is required.';
            setEditError(msg);
            addToast?.(msg, 'warn');
            return;
        }
        const urlCheck = validateOptionalUrl(trimmedUrl, { label: 'RSS URL' });
        if (!urlCheck.valid) {
            setEditError(urlCheck.error);
            addToast?.(urlCheck.error, 'warn');
            return;
        }
        setEditError('');
        onSave(feed.id, trimmedUrl, category.trim() || 'General');
        setEditing(false);
    };

    const handleCancel = () => {
        setCategory(feed.category || 'General');
        setUrl(feed.url);
        setEditError('');
        setEditing(false);
    };

    if (editing) {
        return (
            <div className="sp-site-edit-wrap">
                <div className="site-item site-item-editing">
                    <input
                        className="field-input site-edit-inp"
                        value={category}
                        onChange={e => setCategory(e.target.value)}
                        placeholder="Category (e.g., General)"
                        autoFocus
                    />
                    <input
                        className={`field-input site-edit-inp${editError ? ' field-input--error' : ''}`}
                        aria-invalid={Boolean(editError)}
                        value={url}
                        onChange={e => {
                            setUrl(e.target.value);
                            if (editError) setEditError('');
                        }}
                        placeholder="RSS Feed URL"
                        onKeyDown={e => e.key === 'Enter' && handleSave()}
                    />
                    <div className="site-edit-actions">
                        <button type="button" className="btn btn-primary btn-sm" onClick={handleSave}>Save</button>
                        <button type="button" className="btn btn-sm" onClick={handleCancel}>Cancel</button>
                    </div>
                </div>
                {editError && <div role="alert" className="field-error-msg" style={{ marginBottom: '6px' }}>{editError}</div>}
            </div>
        );
    }

    const rowClass = autoPaused
        ? 'site-item sp-site-item--paused'
        : `site-item ${feed.enabled ? 'sp-site-item--active' : 'sp-site-item--disabled'}`;
    const safeHref = toSafeHref(feed.url);
    const displayUrl = formatDisplayUrl(feed.url);

    return (
        <div className={rowClass}>
            <button
                type="button"
                className={`tog ${feed.enabled ? 'on' : 'off'}`}
                onClick={() => onToggle(feed.id, feed.enabled)}
                aria-checked={feed.enabled}
                role="switch"
                aria-label={`Toggle ${feed.category || 'Feed'}`}
            />
            <div className="site-info" style={{ minWidth: 0, overflow: 'hidden', flex: 1 }}>
                <div className="sp-site-name-row">
                    <strong className="sp-site-name" title={feed.category || 'General'}>{feed.category || 'General'}</strong>
                    <SourceHealthBadge source={feed} sourceType="rss" />
                </div>
                {safeHref ? (
                    <a
                        href={safeHref}
                        target="_blank"
                        rel="noreferrer"
                        className="site-url site-url--link"
                        title={feed.url}
                    >
                        <span>{displayUrl}</span>
                        <ExternalLinkIcon size={10} />
                    </a>
                ) : (
                    <span className="site-url" title={feed.url}>{displayUrl}</span>
                )}
                {autoPaused && (
                    <div className="sp-source-error-line" title={feed.last_error || undefined}>
                        {feed.last_error || 'Feed failed repeatedly'} — skipped from RSS polling
                    </div>
                )}
            </div>
            <div className="site-row-actions">
                {autoPaused && (
                    <button
                        type="button"
                        className="site-action-btn"
                        onClick={() => onToggle(feed.id, feed.enabled)}
                        title="Re-enable and retry"
                        aria-label={`Retry ${feed.category || 'Feed'}`}
                    >
                        <RefreshIcon size={13} />
                    </button>
                )}
                <button
                    type="button"
                    className="site-action-btn"
                    onClick={() => setEditing(true)}
                    title="Edit"
                    aria-label={`Edit ${feed.category || 'Feed'}`}
                >
                    <EditIcon size={13} />
                </button>
                <button
                    type="button"
                    className="site-action-btn site-action-del"
                    onClick={() => onDelete(feed.id)}
                    title="Delete"
                    aria-label={`Delete ${feed.category || 'Feed'}`}
                >
                    <TrashIcon size={13} />
                </button>
            </div>
        </div>
    );
};

const VALID_SEARCH_VIEWS = ['queue', 'config'];

/* ── main page ────────────────────────────────────────────────── */
const SearchPage = ({ initialView = null, onInitialViewConsumed } = {}) => {
    const { addToast } = useToast();
    const { settings } = useSettings();
    const {
        loading,
        searchSettings, addTag, removeTag,
        addSite, removeSite, updateSite, toggleSite, bulkToggleSites,
        updateSettings,
        clearResults,
        runSearch, searchProgress, isSearching
    } = useSearch();

    const {
        scrapedJobs,
        loading: scrapedJobsLoading,
        toggleBookmark,
        markAsSeen,
        removeJob,
        bulkRemoveJobs,
        bulkMarkSeen,
        bulkBookmark,
        isBulkRemoving,
    } = useScrapedJobs();

    const { contacts = [] } = useContacts();
    const {
        feeds = [],
        jobs: rssJobs = [],
        feedsLoading,
        jobsLoading: rssJobsLoading,
        isPolling = false,
        addFeed,
        toggleFeed,
        bulkToggleFeeds,
        deleteFeed,
        updateFeed,
        pollFeeds,
        markRssJobSeen,
        toggleRssJobBookmark,
        dismissRssJob,
    } = useRss();

    const normalizedInitialView = VALID_SEARCH_VIEWS.includes(initialView) ? initialView : 'queue';
    const [activeView, setActiveView] = useState(normalizedInitialView); // 'queue' | 'config'
    const [prevInitialView, setPrevInitialView] = useState(initialView);

    if (initialView != null && initialView !== prevInitialView) {
        setPrevInitialView(initialView);
        if (VALID_SEARCH_VIEWS.includes(initialView)) {
            setActiveView(initialView);
        }
    }

    useEffect(() => {
        if (initialView != null) {
            onInitialViewConsumed?.();
        }
    }, [initialView, onInitialViewConsumed]);

    const [newSite, setNewSite] = useState({ name: '', url: '' });
    const [newFeed, setNewFeed] = useState({ url: '', category: '' });
    const [showRssHelp, setShowRssHelp] = useState(false);
    const [configSection, setConfigSection] = useState('sites'); // 'sites' | 'rss' | 'keywords'
    const [activeBottomDrawer, setActiveBottomDrawer] = useState(null); // null | 'suggestions' | 'history'
    const [siteStatusFilter, setSiteStatusFilter] = useState('all'); // 'all' | 'active' | 'off' | 'paused'
    const [siteSearch, setSiteSearch] = useState('');
    const [feedStatusFilter, setFeedStatusFilter] = useState('all'); // 'all' | 'active' | 'off' | 'paused'
    const [feedSearch, setFeedSearch] = useState('');
    const [isBulkTogglingSources, setIsBulkTogglingSources] = useState(false);
    const [activeContactsModal, setActiveContactsModal] = useState(null); // { company, contacts }
    const [pulsingTags, setPulsingTags] = useState(null); // { type: 'keyword' | 'exclude', keys: string[] }
    const pulseTimerRef = useRef(null);
    const showRunHistory = activeBottomDrawer === 'history';

    useEffect(() => () => {
        if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current);
    }, []);

    const handleKeywordSubmit = (type, rawValue) => {
        if (!String(rawValue || '').trim()) return;
        const result = addTag(type, rawValue);
        if (!result || typeof result !== 'object') return;

        const { added = [], duplicates = [], duplicateKeys = [], conflicts = [] } = result;
        const listLabel = type === 'keyword' ? 'Search Keywords' : 'Exclude Keywords';

        if (duplicateKeys.length > 0) {
            setPulsingTags({ type, keys: duplicateKeys });
            if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current);
            pulseTimerRef.current = setTimeout(() => {
                setPulsingTags(null);
                pulseTimerRef.current = null;
            }, 850);
        }

        if (duplicates.length > 0 && added.length === 0) {
            addToast(
                `"${duplicates[0]}" is already in ${listLabel} (matching is case-insensitive).`,
                'info'
            );
        } else if (duplicates.length > 0 && added.length > 0) {
            addToast(
                `Added ${added.length}, skipped ${duplicates.length} duplicate${duplicates.length === 1 ? '' : 's'} (case-insensitive).`,
                'info'
            );
        }

        if (conflicts.length > 0) {
            const otherLabel = type === 'keyword' ? 'Exclude Keywords' : 'Search Keywords';
            addToast(
                `"${conflicts[0]}" is also in ${otherLabel} — excluded terms always take priority.`,
                'warn'
            );
        }
    };

    useEffect(() => {
        const onTourAction = (e) => {
            const detail = e?.detail;
            if (detail?.page !== 'search') return;
            if (VALID_SEARCH_VIEWS.includes(detail.view)) {
                setActiveView(detail.view);
            }
            if (detail.configSection && ['sites', 'rss', 'keywords'].includes(detail.configSection)) {
                setConfigSection(detail.configSection);
            }
        };
        window.addEventListener('jobpilot:tour-action', onTourAction);
        return () => window.removeEventListener('jobpilot:tour-action', onTourAction);
    }, []);

    const targetSitesCardRef = useRef(null);
    const rssFeedsCardRef = useRef(null);

    // Map normalized company name -> referring contact objects (deduplicated)
    const contactsByCompany = useMemo(() => {
        const map = new Map();
        (contacts || []).forEach(c => {
            const comp = (c.company || '').trim().toLowerCase();
            if (!comp) return;
            if (!map.has(comp)) map.set(comp, []);
            const list = map.get(comp);
            const dedupeKey = c.id ?? (c.name || '').trim().toLowerCase();
            const exists = list.some((item) => (item.id ?? (item.name || '').trim().toLowerCase()) === dedupeKey);
            if (!exists && c.name) {
                list.push(c);
            }
        });
        return map;
    }, [contacts]);

    const handleOpenContacts = (company, list) => {
        if (!company || !Array.isArray(list) || list.length === 0) return;
        const normalized = list.map((item, idx) => (
            typeof item === 'string' ? { id: `str-${idx}`, name: item, company } : item
        ));
        setActiveContactsModal({ company, contacts: normalized });
    };

    // Unified Job Discovery Queue (Scraped + RSS, deduplicated by canonical URL, composite queueKey)
    const unifiedJobs = useMemo(() => {
        const scraped = (scrapedJobs || []).map((job) => ({
            ...job,
            source: 'scraper',
            sourceId: job.id,
            queueKey: `scraper-${job.id}`,
        }));
        const scrapedUrlSet = new Set(scraped.map((j) => normalizeSuggestionUrl(j.url)).filter(Boolean));
        const rss = (rssJobs || [])
            .filter((job) => !job.dismissed && !scrapedUrlSet.has(normalizeSuggestionUrl(job.url)))
            .map((job) => ({
                ...job,
                source: 'rss',
                sourceId: job.id,
                queueKey: `rss-${job.id}`,
            }));
        return [...scraped, ...rss];
    }, [scrapedJobs, rssJobs]);

    const unifiedJobsByKey = useMemo(() => {
        const map = new Map();
        unifiedJobs.forEach((j) => map.set(j.queueKey, j));
        return map;
    }, [unifiedJobs]);

    const jobsLoading = scrapedJobsLoading || Boolean(rssJobsLoading);

    const activeSitesCount = useMemo(
        () => searchSettings.targetSites.filter(s => s.enabled).length,
        [searchSettings.targetSites]
    );
    const activeFeedsCount = useMemo(
        () => (feeds || []).filter(f => f.enabled).length,
        [feeds]
    );
    const pausedSites = useMemo(
        () => (searchSettings.targetSites || []).filter(isAutoPausedSource),
        [searchSettings.targetSites]
    );
    const pausedFeeds = useMemo(
        () => (feeds || []).filter(isAutoPausedSource),
        [feeds]
    );
    const pausedCount = pausedSites.length + pausedFeeds.length;

    const filteredSites = useMemo(() => {
        const q = siteSearch.trim().toLowerCase();
        return (searchSettings.targetSites || []).filter((site) => {
            if (siteStatusFilter === 'active' && !site.enabled) return false;
            if (siteStatusFilter === 'off' && site.enabled) return false;
            if (siteStatusFilter === 'paused' && !isAutoPausedSource(site)) return false;
            if (q) {
                const hay = `${site.name || ''} ${site.url || ''}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [searchSettings.targetSites, siteStatusFilter, siteSearch]);

    const filteredFeeds = useMemo(() => {
        const q = feedSearch.trim().toLowerCase();
        return (feeds || []).filter((feed) => {
            if (feedStatusFilter === 'active' && !feed.enabled) return false;
            if (feedStatusFilter === 'off' && feed.enabled) return false;
            if (feedStatusFilter === 'paused' && !isAutoPausedSource(feed)) return false;
            if (q) {
                const hay = `${feed.category || 'general'} ${feed.url || ''}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [feeds, feedStatusFilter, feedSearch]);

    const handleBulkToggleSites = async (ids, enabled) => {
        if (!ids?.length) return;
        setIsBulkTogglingSources(true);
        try {
            if (bulkToggleSites) {
                await bulkToggleSites(ids, enabled);
            } else {
                for (const id of ids) {
                    toggleSite?.(id);
                }
            }
        } finally {
            setIsBulkTogglingSources(false);
        }
    };

    const handleBulkToggleFeeds = async (ids, enabled) => {
        if (!ids?.length) return;
        setIsBulkTogglingSources(true);
        try {
            if (bulkToggleFeeds) {
                await bulkToggleFeeds(ids, enabled);
            } else {
                for (const id of ids) {
                    const f = (feeds || []).find((item) => item.id === id);
                    if (f && Boolean(f.enabled) !== enabled) {
                        toggleFeed?.(id, f.enabled);
                    }
                }
            }
        } finally {
            setIsBulkTogglingSources(false);
        }
    };

    const unseenJobsCount = useMemo(
        () => unifiedJobs.filter(j => !j.seen).length,
        [unifiedJobs]
    );

    // Derive RSS optional AI status from user settings
    const rssAiStatus = useMemo(() => {
        const routing = settings?.ai_routing?.rssClassification;
        const provider = routing?.provider;
        const hasKey = Boolean(provider && settings?.[`${provider}_token_set`]);
        if (routing?.enabled === true && provider && provider !== 'disabled' && hasKey) {
            return { enabled: true, label: PROVIDER_LABELS[provider] || provider };
        }
        return { enabled: false, label: null };
    }, [settings]);

    const [siteErrors, setSiteErrors] = useState({});
    const [feedError, setFeedError] = useState('');

    // Unified Queue Action Dispatchers (route cleanly by item source)
    const handleQueueToggleBookmark = (itemKey, currentBookmarked) => {
        const job = unifiedJobsByKey.get(itemKey);
        if (!job) {
            toggleBookmark(itemKey, currentBookmarked);
            return;
        }
        if (job.source === 'rss') {
            toggleRssJobBookmark?.(job.sourceId, currentBookmarked);
        } else {
            toggleBookmark(job.sourceId, currentBookmarked);
        }
    };

    const handleQueueMarkAsSeen = (itemKey) => {
        const job = unifiedJobsByKey.get(itemKey);
        if (!job) {
            markAsSeen(itemKey);
            return;
        }
        if (job.source === 'rss') {
            markRssJobSeen?.(job.sourceId);
        } else {
            markAsSeen(job.sourceId);
        }
    };

    const handleQueueRemoveJob = (itemKey) => {
        const job = unifiedJobsByKey.get(itemKey);
        if (!job) {
            removeJob(itemKey);
            return;
        }
        if (job.source === 'rss') {
            dismissRssJob?.(job.sourceId);
        } else {
            removeJob(job.sourceId);
        }
    };

    const splitKeysBySource = (keys = []) => {
        const scraperIds = [];
        const rssItems = [];
        for (const key of keys) {
            const job = unifiedJobsByKey.get(key);
            if (!job) {
                scraperIds.push(key);
            } else if (job.source === 'rss') {
                rssItems.push(job);
            } else {
                scraperIds.push(job.sourceId);
            }
        }
        return { scraperIds, rssItems };
    };

    const handleQueueBulkRemove = async (keys) => {
        const { scraperIds, rssItems } = splitKeysBySource(keys);
        if (scraperIds.length > 0) await bulkRemoveJobs(scraperIds);
        rssItems.forEach((item) => dismissRssJob?.(item.sourceId));
    };

    const handleQueueBulkMarkSeen = async (keys) => {
        const { scraperIds, rssItems } = splitKeysBySource(keys);
        if (scraperIds.length > 0) await bulkMarkSeen(scraperIds);
        rssItems.forEach((item) => {
            if (!item.seen) markRssJobSeen?.(item.sourceId);
        });
    };

    const handleQueueBulkBookmark = async (keys) => {
        const { scraperIds, rssItems } = splitKeysBySource(keys);
        if (scraperIds.length > 0) await bulkBookmark(scraperIds);
        rssItems.forEach((item) => {
            if (!item.bookmarked) toggleRssJobBookmark?.(item.sourceId, false);
        });
    };

    const handleReviewPausedSources = () => {
        const targetSection = pausedSites.length > 0 ? 'sites' : 'rss';
        setActiveView('config');
        setConfigSection(targetSection);
        setTimeout(() => {
            const target = targetSection === 'sites' ? targetSitesCardRef.current : rssFeedsCardRef.current;
            target?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
        }, 60);
    };

    const handleOpenRssAiSettings = () => {
        window.dispatchEvent(new CustomEvent('jobpilot:navigate', {
            detail: { tab: 'settings', settingsTab: 'ai' },
        }));
    };

    const handleAddSite = async () => {
        const errors = {};
        const nameCheck = validateEntityName(newSite.name, {
            label: 'Company name',
            required: true,
            minLen: 2,
            maxLen: 120,
        });
        if (!nameCheck.valid) errors.name = nameCheck.error;

        const trimmedUrl = newSite.url.trim();
        if (!trimmedUrl) {
            errors.url = newSite.url.length > 0
                ? 'Careers URL is required (cannot be blank or spaces only).'
                : 'Careers URL is required.';
        } else {
            const urlCheck = validateOptionalUrl(trimmedUrl, { label: 'Careers URL' });
            if (!urlCheck.valid) errors.url = urlCheck.error;
        }

        if (Object.keys(errors).length > 0) {
            setSiteErrors(errors);
            addToast(Object.values(errors)[0], 'warn');
            return;
        }

        setSiteErrors({});
        try {
            await addSite(nameCheck.value, trimmedUrl);
            setNewSite({ name: '', url: '' });
            addToast(`Added ${nameCheck.value} to target sites`, 'success');
        } catch (err) {
            addToast(`Failed to add site: ${getFriendlyApiError(err, 'Please try again.')}`, 'error');
        }
    };

    const handleAddSuggestedSite = async (name, url) => {
        try {
            await addSite(name, url);
            addToast(`Added ${name} from your network`, 'success');
        } catch (err) {
            addToast(`Failed to add ${name}: ${getFriendlyApiError(err, 'Please try again.')}`, 'error');
        }
    };

    const handleAddAllSuggestedSites = async (items) => {
        let added = 0;
        let failed = 0;
        for (const item of items) {
            try {
                await addSite(item.name, item.url);
                added++;
            } catch {
                failed++;
            }
        }
        if (added > 0 && failed > 0) {
            addToast(`Added ${added} career site${added === 1 ? '' : 's'} (${failed} failed).`, 'warn');
        } else if (added > 0) {
            addToast(`Added ${added} career site${added === 1 ? '' : 's'} from your network`, 'success');
        } else if (failed > 0) {
            addToast('Failed to add career sites from your network. Please try again.', 'error');
        }
    };

    const handleAddFeed = async () => {
        const trimmedUrl = newFeed.url.trim();
        if (!trimmedUrl) {
            const msg = newFeed.url.length > 0
                ? 'RSS URL is required (cannot be blank or spaces only).'
                : 'RSS URL is required.';
            setFeedError(msg);
            addToast(msg, 'warn');
            return;
        }
        const urlCheck = validateOptionalUrl(trimmedUrl, { label: 'RSS URL' });
        if (!urlCheck.valid) {
            setFeedError(urlCheck.error);
            addToast(urlCheck.error, 'warn');
            return;
        }
        setFeedError('');
        try {
            await addFeed(trimmedUrl, newFeed.category.trim() || 'General');
            setNewFeed({ url: '', category: '' });
        } catch (err) {
            const msg = getFriendlyApiError(err, 'Failed to add RSS feed.');
            setFeedError(msg);
            addToast(msg, 'error');
        }
    };

    const handlePollRssNow = async () => {
        if (!pollFeeds) return;
        try {
            const res = await pollFeeds();
            const newJobs = res?.newJobs || 0;
            const polled = res?.polled || 0;
            const errors = res?.errors || 0;
            const autoPaused = res?.autoPaused || 0;
            if (autoPaused > 0) {
                addToast(
                    `RSS poll finished: ${newJobs} new job${newJobs === 1 ? '' : 's'}. ${autoPaused} feed${autoPaused === 1 ? '' : 's'} auto-paused due to errors.`,
                    'warn'
                );
            } else if (errors > 0) {
                addToast(
                    `RSS poll finished: ${newJobs} new job${newJobs === 1 ? '' : 's'} (${errors} feed error${errors === 1 ? '' : 's'}).`,
                    'warn'
                );
            } else {
                addToast(
                    `RSS poll complete! Found ${newJobs} new job${newJobs === 1 ? '' : 's'} across ${polled} feed${polled === 1 ? '' : 's'}.`,
                    'success'
                );
            }
        } catch (err) {
            addToast(`RSS poll failed: ${getFriendlyApiError(err, 'Please try again.')}`, 'error');
        }
    };

    const handleRunSearch = async () => {
        addToast('Starting manual search...', 'info');
        try {
            const res = await runSearch();
            const autoPaused = res?.autoPausedSites || 0;
            const failed = res?.failedSites || 0;
            if (autoPaused > 0) {
                addToast(
                    `Search complete: ${res.totalFound} new jobs. ${autoPaused} site${autoPaused === 1 ? '' : 's'} auto-paused — review Configure.`,
                    'warn'
                );
            } else if (failed > 0) {
                addToast(
                    `Search complete: ${res.totalFound} new jobs (${failed} site${failed === 1 ? '' : 's'} could not be scraped).`,
                    'warn'
                );
            } else {
                addToast(`Search complete! Found ${res.totalFound} jobs across ${res.sitesScraped} sites.`, 'success');
            }
            setActiveView('queue');
        } catch (err) {
            addToast(`Search failed: ${getFriendlyApiError(err, 'Please try again.')}`, 'error');
        }
    };

    const pausedBreakdown = [
        pausedSites.length > 0 ? `${pausedSites.length} career site${pausedSites.length === 1 ? '' : 's'}` : null,
        pausedFeeds.length > 0 ? `${pausedFeeds.length} RSS feed${pausedFeeds.length === 1 ? '' : 's'}` : null,
    ].filter(Boolean).join(', ');

    const activeScheduleLabel = SCHEDULE_LABELS[searchSettings.scheduleFrequency] || null;
    const totalActiveSources = activeSitesCount + activeFeedsCount;

    return (
        <div className="section page-shell sp-root" id="sec-search">
            {/* ── Unified Slim Topbar ────────────────────────────── */}
            <div className="page-topbar-shell sp-topbar-shell">
                <div className="page-topbar sp-topbar">
                    <div className="sp-topbar__left">
                        <h2 className="section-title sp-topbar__title desktop-only">Auto Search</h2>
                    <div className="sp-tabs" role="tablist" aria-label="Auto Search sections">
                        <button
                            type="button"
                            role="tab"
                            data-tour="search-matches-tab"
                            aria-selected={activeView === 'queue'}
                            className={`sp-tab ${activeView === 'queue' ? 'sp-tab--active' : ''}`}
                            onClick={() => setActiveView('queue')}
                        >
                            <span><span className="sp-label-ext">Job</span> Matches</span>
                            <span className={`sp-tab-badge ${!jobsLoading && unseenJobsCount > 0 && activeView !== 'queue' ? 'sp-tab-badge--accent' : ''}`}>
                                {jobsLoading ? (
                                    <InlineSpinner size="xs" tone={activeView === 'queue' ? 'light' : 'inherit'} label="Loading job matches count" />
                                ) : (
                                    unifiedJobs.length
                                )}
                            </span>
                        </button>
                        <button
                            type="button"
                            role="tab"
                            data-tour="search-config-tab"
                            aria-selected={activeView === 'config'}
                            className={`sp-tab ${activeView === 'config' ? 'sp-tab--active' : ''}`}
                            onClick={() => setActiveView('config')}
                        >
                            <span>Configure</span>
                            <span className="sp-tab-badge">
                                {loading || feedsLoading ? (
                                    <InlineSpinner size="xs" tone={activeView === 'config' ? 'light' : 'inherit'} label="Loading active sources count" />
                                ) : (
                                    totalActiveSources
                                )}
                            </span>
                            {pausedCount > 0 && (
                                <span
                                    className="sp-tab-badge sp-tab-badge--warn"
                                    title={`${pausedCount} source${pausedCount === 1 ? '' : 's'} auto-paused due to errors`}
                                >
                                    ⚠ {pausedCount}
                                </span>
                            )}
                        </button>
                    </div>
                </div>

                <div className="sp-topbar__right">
                    {activeScheduleLabel && (
                        <button
                            type="button"
                            className="sp-schedule-pill desktop-only"
                            onClick={() => {
                                setActiveView('config');
                                setConfigSection('sites');
                            }}
                            title={`Automatic career-site search runs ${activeScheduleLabel.toLowerCase()}. Click to change schedule.`}
                        >
                            <span className="sp-schedule-pill__dot" aria-hidden="true" />
                            <span>Auto · {activeScheduleLabel}</span>
                        </button>
                    )}

                    <button
                        type="button"
                        className="btn btn-primary sp-run-btn"
                        data-tour="search-run-btn"
                        onClick={handleRunSearch}
                        disabled={isSearching}
                        title={searchProgress?.label || 'Scan enabled career sites now'}
                    >
                        {isSearching
                            ? (searchProgress?.step && searchProgress?.totalSteps
                                ? `Searching… (${searchProgress.step}/${searchProgress.totalSteps})`
                                : 'Searching…')
                            : <>▶ Run <span className="sp-label-ext">Search</span></>}
                    </button>
                </div>
                </div>
            </div>

            <div className="sp-body">
            {/* ── Auto-Paused Sources Actionable Banner ──────────── */}
            {pausedCount > 0 && (
                <div className="sp-paused-banner" role="status">
                    <span className="sp-paused-banner__text">
                        <strong>⚠ {pausedCount} source{pausedCount === 1 ? '' : 's'} auto-paused</strong>
                        <span>
                            ({pausedBreakdown}) and won&apos;t be searched or polled until fixed or re-enabled.
                        </span>
                    </span>
                    <button
                        type="button"
                        className="sp-paused-banner__btn"
                        onClick={handleReviewPausedSources}
                    >
                        Review →
                    </button>
                </div>
            )}

            {activeView === 'queue' && !loading && searchSettings.targetSites.length === 0 && feeds.length === 0 && searchSettings.keywords.length === 0 && (
                <EmptyStateGuide
                    guideId="search"
                    icon={<SearchIcon size={24} />}
                    title="Set up your automated job radar"
                    description="Open Configure to add company career pages (or import suggestions from your Network), Google Alerts RSS feeds, and shared keywords — then run an instant search."
                    primaryAction={{
                        label: 'Open Configure',
                        onClick: () => setActiveView('config'),
                    }}
                    tourId="search"
                />
            )}

            {/* ── Tab 1: Unified Job Matches Queue (Scraped + RSS) ─ */}
            {activeView === 'queue' && (
                <ScrapedJobsQueue
                    scrapedJobs={unifiedJobs}
                    loading={jobsLoading}
                    contactsByCompany={contactsByCompany}
                    timezone={settings?.timezone}
                    onToggleBookmark={handleQueueToggleBookmark}
                    onMarkAsSeen={handleQueueMarkAsSeen}
                    onRemoveJob={handleQueueRemoveJob}
                    onBulkRemove={handleQueueBulkRemove}
                    onBulkMarkSeen={handleQueueBulkMarkSeen}
                    onBulkBookmark={handleQueueBulkBookmark}
                    onOpenContacts={handleOpenContacts}
                    isBulkRemoving={isBulkRemoving}
                />
            )}

            {/* ── Tab 2: Pill-Tab Morph Configuration ───────────── */}
            {activeView === 'config' && (
                <div className="sp-config-layout">
                    <div className="sp-config-morph-bar" role="tablist" aria-label="Configuration sections">
                        <button
                            type="button"
                            role="tab"
                            aria-selected={configSection === 'sites'}
                            className={`sp-morph-pill ${configSection === 'sites' ? 'sp-morph-pill--active' : ''}`}
                            onClick={() => setConfigSection('sites')}
                        >
                            <span><span className="sp-label-ext">Career</span> Sites</span>
                            <span className="sp-morph-pill__badge">
                                {loading ? (
                                    <InlineSpinner size="xs" tone="inherit" label="Loading target sites count" />
                                ) : (
                                    `${activeSitesCount}/${searchSettings.targetSites.length}`
                                )}
                            </span>
                            {pausedSites.length > 0 && (
                                <span className="sp-morph-pill__warn" title={`${pausedSites.length} paused`}>
                                    ⚠ {pausedSites.length}
                                </span>
                            )}
                        </button>

                        <button
                            type="button"
                            role="tab"
                            aria-selected={configSection === 'rss'}
                            className={`sp-morph-pill ${configSection === 'rss' ? 'sp-morph-pill--active' : ''}`}
                            onClick={() => setConfigSection('rss')}
                        >
                            <span>RSS <span className="sp-label-ext">Alerts</span></span>
                            <span className="sp-morph-pill__badge">
                                {feedsLoading ? (
                                    <InlineSpinner size="xs" tone="inherit" label="Loading RSS feeds count" />
                                ) : (
                                    `${activeFeedsCount}/${feeds.length}`
                                )}
                            </span>
                            {pausedFeeds.length > 0 && (
                                <span className="sp-morph-pill__warn" title={`${pausedFeeds.length} paused`}>
                                    ⚠ {pausedFeeds.length}
                                </span>
                            )}
                        </button>

                        <button
                            type="button"
                            role="tab"
                            aria-selected={configSection === 'keywords'}
                            className={`sp-morph-pill ${configSection === 'keywords' ? 'sp-morph-pill--active' : ''}`}
                            onClick={() => setConfigSection('keywords')}
                        >
                            <span>Keywords <span className="sp-label-ext">&amp; Filters</span></span>
                            <span className="sp-morph-pill__badge">
                                {loading ? (
                                    <InlineSpinner size="xs" tone="inherit" label="Loading keywords count" />
                                ) : (
                                    searchSettings.keywords.length
                                )}
                            </span>
                        </button>
                    </div>

                    {/* ── Sub-Tab 1: Career Sites ─────────────────────── */}
                    {configSection === 'sites' && (
                        <div className="sp-config-panel sp-config-panel--viewport" role="tabpanel">
                            {!loading && searchSettings.targetSites.length === 0 && (
                                <EmptyStateGuide
                                    guideId="search-config-sites"
                                    compact
                                    icon={<SearchIcon size={20} />}
                                    title="Add company career sites to monitor"
                                    description="Paste the careers page URL of companies you want to track (works best with Greenhouse, Lever, Comeet, Ashby, or direct /careers pages) — or import companies from your Network Edge contacts below. Pick a Schedule (Daily/Weekly) or click Run Search anytime."
                                />
                            )}
                            <div className="card sp-config-card sp-config-card--viewport sp-config-card--sites" data-tour="search-sites" ref={targetSitesCardRef}>
                                <div className="sp-engine-header">
                                    <div className="sp-engine-header__title-group">
                                        <div className="card-title" style={{ marginBottom: 0 }}>Career Sites</div>
                                        <span className="count-badge">
                                            {loading ? (
                                                <InlineSpinner size="xs" tone="inherit" label="Loading target sites summary" />
                                            ) : (
                                                `${activeSitesCount}/${searchSettings.targetSites.length} active`
                                            )}
                                        </span>
                                        {pausedSites.length > 0 && (
                                            <span className="sp-source-health-pill sp-source-health-pill--paused">
                                                ⚠ {pausedSites.length} paused
                                            </span>
                                        )}
                                    </div>

                                    <div className="sp-engine-header__controls">
                                        <label className="sp-schedule-control">
                                            <span>Schedule</span>
                                            <select
                                                className="field-input sp-schedule-select"
                                                aria-label="Search schedule"
                                                value={searchSettings.scheduleFrequency || 'Manual only'}
                                                onChange={async (e) => {
                                                    const newVal = e.target.value;
                                                    try {
                                                        await updateSettings('scheduleFrequency', newVal);
                                                        addToast('Schedule setting updated', 'success');
                                                    } catch {
                                                        addToast('Failed to update schedule', 'error');
                                                    }
                                                }}
                                            >
                                                <option value="Manual only">Manual only</option>
                                                <option value="daily">Daily</option>
                                                <option value="weekly">Weekly</option>
                                                <option value="2 weeks">2 weeks</option>
                                                <option value="monthly">Monthly</option>
                                            </select>
                                        </label>
                                    </div>
                                </div>

                                {/* Unified Quick-Add Career Site Bar */}
                                <div className={`sp-add-bar${(siteErrors.name || siteErrors.url) ? ' sp-add-bar--error' : ''}`}>
                                    <input
                                        className={`sp-add-bar__input sp-add-bar__input--label${siteErrors.name ? ' is-error' : ''}`}
                                        aria-label="Company name"
                                        aria-invalid={Boolean(siteErrors.name)}
                                        placeholder="Company name"
                                        value={newSite.name}
                                        onChange={e => {
                                            setNewSite({ ...newSite, name: e.target.value });
                                            if (siteErrors.name) setSiteErrors(prev => ({ ...prev, name: null }));
                                        }}
                                        onKeyDown={e => e.key === 'Enter' && handleAddSite()}
                                    />
                                    <span className="sp-add-bar__divider" aria-hidden="true" />
                                    <input
                                        className={`sp-add-bar__input sp-add-bar__input--url${siteErrors.url ? ' is-error' : ''}`}
                                        aria-label="Careers page URL"
                                        aria-invalid={Boolean(siteErrors.url)}
                                        placeholder="Careers page URL (https://...)"
                                        value={newSite.url}
                                        onChange={e => {
                                            const nextUrl = e.target.value;
                                            setNewSite(prev => ({
                                                ...prev,
                                                url: nextUrl,
                                                name: prev.name.trim() ? prev.name : inferCompanyFromUrl(nextUrl),
                                            }));
                                            if (siteErrors.url) setSiteErrors(prev => ({ ...prev, url: null }));
                                            if (siteErrors.name) setSiteErrors(prev => ({ ...prev, name: null }));
                                        }}
                                        onKeyDown={e => e.key === 'Enter' && handleAddSite()}
                                    />
                                    <button type="button" className="btn btn-primary btn-sm sp-add-bar__btn" onClick={handleAddSite}>
                                        + Add Site
                                    </button>
                                </div>
                                {(siteErrors.name || siteErrors.url) && (
                                    <div role="alert" className="field-error-msg sp-add-bar__error">
                                        {siteErrors.name || siteErrors.url}
                                    </div>
                                )}

                                {!loading && (
                                    <SourceListToolbar
                                        itemLabel="sites"
                                        statusFilter={siteStatusFilter}
                                        onStatusFilterChange={setSiteStatusFilter}
                                        searchQuery={siteSearch}
                                        onSearchChange={setSiteSearch}
                                        totalCount={searchSettings.targetSites.length}
                                        activeCount={activeSitesCount}
                                        pausedCount={pausedSites.length}
                                        visibleItems={filteredSites}
                                        onBulkToggle={handleBulkToggleSites}
                                        disabled={isBulkTogglingSources}
                                    />
                                )}

                                <div className="sites-list sp-sites-grid">
                                    {loading ? (
                                        <div className="search-skeleton-box search-skeleton-box--col sp-sites-grid__full">
                                            <span className="sk-site-row" />
                                            <span className="sk-site-row sk-site-row--short" />
                                            <span className="sk-site-row" />
                                        </div>
                                    ) : (
                                        <>
                                            {searchSettings.targetSites.length === 0 && (
                                                <p className="empty-hint sp-sites-grid__full" style={{ padding: '8px 0' }}>No sites yet — add one above or import from your Network</p>
                                            )}
                                            {searchSettings.targetSites.length > 0 && filteredSites.length === 0 && (
                                                <div className="sp-source-empty sp-sites-grid__full">
                                                    <span>No career sites match this filter.</span>
                                                    <button
                                                        type="button"
                                                        className="btn btn-sm"
                                                        onClick={() => {
                                                            setSiteStatusFilter('all');
                                                            setSiteSearch('');
                                                        }}
                                                    >
                                                        Show all ({searchSettings.targetSites.length})
                                                    </button>
                                                </div>
                                            )}
                                            {filteredSites.map(site => (
                                                <SiteRow
                                                    key={site.id}
                                                    site={site}
                                                    referralContacts={contactsByCompany.get((site.name || '').trim().toLowerCase()) || []}
                                                    onToggle={toggleSite}
                                                    onDelete={removeSite}
                                                    onSave={updateSite}
                                                    onOpenContacts={handleOpenContacts}
                                                    addToast={addToast}
                                                />
                                            ))}
                                        </>
                                    )}
                                </div>

                                {/* Network Careers Suggestions (mutually exclusive bottom drawer) */}
                                <NetworkSiteSuggestions
                                    contacts={contacts}
                                    targetSites={searchSettings.targetSites}
                                    onAddSite={handleAddSuggestedSite}
                                    onAddMultipleSites={handleAddAllSuggestedSites}
                                    expanded={activeBottomDrawer === 'suggestions'}
                                    onToggleExpand={(open) => setActiveBottomDrawer(open ? 'suggestions' : null)}
                                />

                                {/* Collapsible Run History Drawer (mutually exclusive bottom drawer) */}
                                <div className="sp-run-history-drawer">
                                    <div className="sp-run-history-drawer__header">
                                        <button
                                            type="button"
                                            className="sp-run-history-drawer__toggle"
                                            aria-expanded={showRunHistory}
                                            onClick={() => setActiveBottomDrawer((prev) => (prev === 'history' ? null : 'history'))}
                                        >
                                            <span className={`sp-network-suggestions__chevron ${showRunHistory ? 'is-open' : ''}`} aria-hidden="true">
                                                ▸
                                            </span>
                                            <span>Run History</span>
                                            <span className="count-badge">{searchSettings.lastResults.length}</span>
                                        </button>
                                        {showRunHistory && searchSettings.lastResults.length > 0 && (
                                            <button type="button" className="btn btn-sm" onClick={clearResults}>Clear</button>
                                        )}
                                    </div>

                                    <div className={`sp-drawer-collapse ${showRunHistory ? 'is-open' : ''}`} aria-hidden={!showRunHistory}>
                                        <div className="sp-drawer-collapse__inner">
                                            <div className="sp-run-history" style={{ marginTop: '8px' }}>
                                                {searchSettings.lastResults.length === 0 ? (
                                                    <div className="empty-results">No runs recorded yet</div>
                                                ) : (
                                                    searchSettings.lastResults.map((res, i) => (
                                                        <div key={i} className="sp-run-history__item">
                                                            <span className="sp-run-history__date">{new Date(res.date).toLocaleString()}</span>
                                                            <span className="sp-run-history__summary">
                                                                Found <strong>{res.totalFound}</strong> jobs across <strong>{res.sitesScraped}</strong> sites
                                                                {res.autoPausedSites > 0 && (
                                                                    <span style={{ color: '#b91c1c', marginLeft: '6px' }}>
                                                                        ({res.autoPausedSites} paused)
                                                                    </span>
                                                                )}
                                                            </span>
                                                        </div>
                                                    ))
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* ── Sub-Tab 2: Google Alerts RSS ────────────────── */}
                    {configSection === 'rss' && (
                        <div className="sp-config-panel sp-config-panel--viewport" role="tabpanel">
                            {!feedsLoading && feeds.length === 0 && (
                                <EmptyStateGuide
                                    guideId="search-config-rss"
                                    compact
                                    icon={<SearchIcon size={20} />}
                                    title="Track new job postings automatically with RSS Alerts"
                                    description="Create free Google Alerts delivered as RSS targeting open job boards (e.g. site:boards.greenhouse.io &quot;backend&quot; or site:jobs.lever.co &quot;software engineer&quot; — avoid LinkedIn) or paste any direct job-board RSS feed URL, then click Poll Now to test it."
                                    primaryAction={!showRssHelp ? {
                                        label: 'Show RSS Setup Steps',
                                        onClick: () => setShowRssHelp(true),
                                    } : null}
                                />
                            )}
                            <div className="card sp-config-card sp-config-card--viewport sp-config-card--rss" data-tour="search-rss-card" ref={rssFeedsCardRef}>
                                <div className="sp-engine-header">
                                    <div className="sp-engine-header__title-group">
                                        <div className="card-title" style={{ marginBottom: 0 }}>Google Alerts RSS</div>
                                        <button
                                            type="button"
                                            className="sp-icon-help-btn"
                                            onClick={() => setShowRssHelp(!showRssHelp)}
                                            aria-expanded={showRssHelp}
                                            title="How to set up RSS Feeds"
                                            aria-label="How to set up RSS Feeds"
                                        >
                                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>
                                        </button>
                                        <button
                                            type="button"
                                            className={`sp-rss-ai-pill ${rssAiStatus.enabled ? 'sp-rss-ai-pill--on' : ''}`}
                                            onClick={handleOpenRssAiSettings}
                                            title={
                                                rssAiStatus.enabled
                                                    ? `Optional AI filter enabled (${rssAiStatus.label}). Click to change in Settings.`
                                                    : 'Filtering RSS feeds by keywords only (no AI needed). Click to enable optional AI filtering in Settings.'
                                            }
                                        >
                                            {rssAiStatus.enabled ? `AI: On (${rssAiStatus.label})` : 'AI: Off (Keywords only)'}
                                        </button>
                                    </div>

                                    <div className="sp-engine-header__controls">
                                        {pausedFeeds.length > 0 && (
                                            <span className="sp-source-health-pill sp-source-health-pill--paused">
                                                ⚠ {pausedFeeds.length} paused
                                            </span>
                                        )}
                                        <span className="count-badge">
                                            {feedsLoading ? (
                                                <InlineSpinner size="xs" tone="inherit" label="Loading RSS feeds summary" />
                                            ) : (
                                                `${activeFeedsCount}/${feeds.length} active`
                                            )}
                                        </span>
                                        <button
                                            type="button"
                                            className="btn btn-sm"
                                            onClick={handlePollRssNow}
                                            disabled={isPolling || activeFeedsCount === 0}
                                            title={activeFeedsCount === 0 ? 'Enable at least one RSS feed to poll' : 'Poll all enabled RSS feeds now'}
                                        >
                                            {isPolling ? (
                                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                                                    <InlineSpinner size="xs" label="Polling RSS feeds" /> Polling…
                                                </span>
                                            ) : 'Poll Now'}
                                        </button>
                                    </div>
                                </div>

                                {showRssHelp && (
                                    <div className="sp-rss-help">
                                        <strong>How to set up working Job RSS Feeds:</strong>
                                        <ol>
                                            <li>Go to <a href="https://www.google.com/alerts" target="_blank" rel="noreferrer">Google Alerts</a> and click <strong>Show options</strong>.</li>
                                            <li>Set <strong>Sources</strong> to <strong>Web</strong>, <strong>How many</strong> to <strong>All results</strong>, and <strong>Deliver to</strong> to <strong>RSS feed</strong>.</li>
                                            <li>Target open ATS job boards (e.g. <code>site:boards.greenhouse.io &quot;backend&quot;</code>, <code>site:jobs.lever.co &quot;software engineer&quot;</code>, <code>site:comeet.com &quot;developer&quot;</code>) — avoid <code>site:linkedin.com/jobs</code>, which LinkedIn blocks from Google Alerts.</li>
                                            <li>You can also paste direct job-board RSS feeds (e.g. RemoteOK, WeWorkRemotely) and click <strong>Poll Now</strong> to test immediately.</li>
                                        </ol>
                                    </div>
                                )}

                                {/* Unified Quick-Add RSS Feed Bar */}
                                <div className={`sp-add-bar${feedError ? ' sp-add-bar--error' : ''}`}>
                                    <input
                                        className="sp-add-bar__input sp-add-bar__input--label"
                                        aria-label="RSS Category"
                                        placeholder="Category (e.g. Backend)"
                                        value={newFeed.category}
                                        onChange={e => setNewFeed({ ...newFeed, category: e.target.value })}
                                        onKeyDown={e => e.key === 'Enter' && handleAddFeed()}
                                    />
                                    <span className="sp-add-bar__divider" aria-hidden="true" />
                                    <input
                                        className={`sp-add-bar__input sp-add-bar__input--url${feedError ? ' is-error' : ''}`}
                                        aria-label="RSS Feed URL"
                                        aria-invalid={Boolean(feedError)}
                                        placeholder="RSS feed URL (https://...)"
                                        value={newFeed.url}
                                        onChange={e => {
                                            setNewFeed({ ...newFeed, url: e.target.value });
                                            if (feedError) setFeedError('');
                                        }}
                                        onKeyDown={e => e.key === 'Enter' && handleAddFeed()}
                                    />
                                    <button type="button" className="btn btn-primary btn-sm sp-add-bar__btn" onClick={handleAddFeed}>
                                        + Add Feed
                                    </button>
                                </div>
                                {feedError && <div role="alert" className="field-error-msg sp-add-bar__error">{feedError}</div>}

                                {!feedsLoading && (
                                    <SourceListToolbar
                                        itemLabel="feeds"
                                        statusFilter={feedStatusFilter}
                                        onStatusFilterChange={setFeedStatusFilter}
                                        searchQuery={feedSearch}
                                        onSearchChange={setFeedSearch}
                                        totalCount={feeds.length}
                                        activeCount={activeFeedsCount}
                                        pausedCount={pausedFeeds.length}
                                        visibleItems={filteredFeeds}
                                        onBulkToggle={handleBulkToggleFeeds}
                                        disabled={isBulkTogglingSources}
                                    />
                                )}

                                <div className="sites-list sp-sites-grid">
                                    {feedsLoading ? (
                                        <div className="search-skeleton-box search-skeleton-box--col sp-sites-grid__full">
                                            <span className="sk-site-row" />
                                            <span className="sk-site-row sk-site-row--short" />
                                        </div>
                                    ) : (
                                        <>
                                            {feeds.length === 0 && (
                                                <p className="empty-hint sp-sites-grid__full" style={{ padding: '8px 0' }}>No feeds yet — add an RSS URL above</p>
                                            )}
                                            {feeds.length > 0 && filteredFeeds.length === 0 && (
                                                <div className="sp-source-empty sp-sites-grid__full">
                                                    <span>No RSS feeds match this filter.</span>
                                                    <button
                                                        type="button"
                                                        className="btn btn-sm"
                                                        onClick={() => {
                                                            setFeedStatusFilter('all');
                                                            setFeedSearch('');
                                                        }}
                                                    >
                                                        Show all ({feeds.length})
                                                    </button>
                                                </div>
                                            )}
                                            {filteredFeeds.map(feed => (
                                                <RssFeedRow
                                                    key={feed.id}
                                                    feed={feed}
                                                    onToggle={toggleFeed}
                                                    onDelete={deleteFeed}
                                                    onSave={updateFeed}
                                                    addToast={addToast}
                                                />
                                            ))}
                                        </>
                                    )}
                                </div>
                            </div>
                        </div>
                    )}

                    {/* ── Sub-Tab 3: Shared Keywords & Filters ────────── */}
                    {configSection === 'keywords' && (
                        <div className="sp-config-panel" role="tabpanel">
                            {!loading && searchSettings.keywords.length === 0 && searchSettings.excludeKeywords.length === 0 && (
                                <EmptyStateGuide
                                    guideId="search-config-keywords"
                                    compact
                                    icon={<SearchIcon size={20} />}
                                    title="Filter both Career Sites & RSS Alerts with shared keywords"
                                    description="Add Search Keywords for roles or tech stacks you want (a job matches if it contains any keyword; leave empty to collect all roles), and add Exclude Keywords to automatically skip unwanted seniority or tracks (e.g. Senior, Staff, Manager, Intern)."
                                />
                            )}
                            <div className="sp-shared-note">
                                Shared rules — <strong>case-insensitive</strong> matching applied automatically to both <strong>Career Sites</strong> and <strong>RSS Alerts</strong>.
                            </div>
                            <div className="sp-keywords-grid" data-tour="search-keywords">
                                <div className="card sp-config-card">
                                    <div className="sp-card-header">
                                        <div>
                                            <div className="card-title" style={{ marginBottom: '2px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                Search Keywords
                                                {loading && <span className="card-inline-spinner" />}
                                            </div>
                                            <p className="sp-card-hint">Press Enter to add (comma-separated supported). Jobs must match at least one keyword (leave empty to collect all roles).</p>
                                        </div>
                                    </div>
                                    <div className="tags-box" onClick={() => document.getElementById('kw-inp')?.focus()}>
                                        {searchSettings.keywords.map((kw, i) => {
                                            const isPulsing = pulsingTags?.type === 'keyword' && pulsingTags.keys.includes(normalizeKeywordKey(kw));
                                            return (
                                                <span key={`${kw}-${i}`} className={`skill-tag-pill ${isPulsing ? 'sp-tag-pill--pulse' : ''}`}>
                                                    {kw}
                                                    <button type="button" className="tag-delete-btn" onClick={() => removeTag('keyword', i)} aria-label={`Remove ${kw}`}>✕</button>
                                                </span>
                                            );
                                        })}
                                        <input
                                            id="kw-inp"
                                            className="tag-inp"
                                            placeholder="e.g. Full Stack, Backend, Python…"
                                            onKeyDown={(e) => {
                                                if (e.key === 'Enter' && e.target.value.trim()) {
                                                    e.preventDefault();
                                                    handleKeywordSubmit('keyword', e.target.value);
                                                    e.target.value = '';
                                                }
                                            }}
                                        />
                                    </div>
                                </div>

                                <div className="card sp-config-card">
                                    <div className="sp-card-header">
                                        <div>
                                            <div className="card-title" style={{ color: 'var(--danger-c)', marginBottom: '2px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                Exclude Keywords
                                                {loading && <span className="card-inline-spinner card-inline-spinner--red" />}
                                            </div>
                                            <p className="sp-card-hint">Press Enter to add (comma-separated supported). Any job matching an excluded term is automatically skipped.</p>
                                        </div>
                                    </div>
                                    <div
                                        className="tags-box tags-box-anti"
                                        onClick={() => document.getElementById('anti-inp')?.focus()}
                                    >
                                        {searchSettings.excludeKeywords.map((kw, i) => {
                                            const isPulsing = pulsingTags?.type === 'exclude' && pulsingTags.keys.includes(normalizeKeywordKey(kw));
                                            return (
                                                <span key={`${kw}-${i}`} className={`skill-tag-pill skill-tag-anti ${isPulsing ? 'sp-tag-pill--pulse sp-tag-pill--pulse-anti' : ''}`}>
                                                    {kw}
                                                    <button type="button" className="tag-delete-btn" onClick={() => removeTag('exclude', i)} aria-label={`Remove ${kw}`}>✕</button>
                                                </span>
                                            );
                                        })}
                                        <input
                                            id="anti-inp"
                                            className="tag-inp"
                                            placeholder="e.g. Senior, Staff, Manager, Intern…"
                                            onKeyDown={(e) => {
                                                if (e.key === 'Enter' && e.target.value.trim()) {
                                                    e.preventDefault();
                                                    handleKeywordSubmit('exclude', e.target.value);
                                                    e.target.value = '';
                                                }
                                            }}
                                        />
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            )}
            </div>

            <CompanyContactsModal
                company={activeContactsModal?.company}
                contacts={activeContactsModal?.contacts || []}
                onClose={() => setActiveContactsModal(null)}
            />
        </div>
    );
};

export default SearchPage;
