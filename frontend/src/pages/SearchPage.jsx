import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useSearch } from '../hooks/useSearch';
import { useRss } from '../hooks/useRss';
import { useToast } from '../components/ToastProvider';
import { useScrapedJobs } from '../hooks/useScrapedJobs';
import { useContacts } from '../hooks/useContacts';
import { useSettings } from '../hooks/useSettings';
import ScrapedJobsQueue from '../components/search/ScrapedJobsQueue';
import NetworkSiteSuggestions from '../components/search/NetworkSiteSuggestions';
import InlineSpinner from '../components/InlineSpinner';
import EmptyStateGuide from '../components/onboarding/EmptyStateGuide';
import { UserIcon, SearchIcon } from '../components/Icons';
import { validateEntityName, validateOptionalUrl } from '../utils/inputValidation';

const AUTO_PAUSED_STATUSES = new Set(['blocked', 'invalid', 'unsupported', 'error']);
const RSS_SLOW_POLL_THRESHOLD = 12;

const PROVIDER_LABELS = {
    groq: 'Groq',
    openai: 'OpenAI',
    claude: 'Claude',
    gemini: 'Gemini',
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
        return (
            <span
                className="sp-source-health-pill sp-source-health-pill--backoff"
                title={`${source.last_error || 'Temporary fetch error'} — will retry automatically later.`}
            >
                Retrying later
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
const SiteRow = ({ site, referralContacts = [], onToggle, onDelete, onSave, addToast }) => {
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
            <div style={{ width: '100%' }}>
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
        : `site-item ${!site.enabled ? 'sp-site-item--disabled' : ''}`;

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
                    <strong style={{ opacity: site.enabled || autoPaused ? 1 : 0.5 }}>{site.name}</strong>
                    <SourceHealthBadge source={site} sourceType="site" />
                    {referralContacts.length > 0 && (
                        <span
                            className="sp-referral-badge"
                            style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                            title={`Network contact${referralContacts.length > 1 ? 's' : ''}: ${referralContacts.join(', ')}`}
                        >
                            <UserIcon size={11} /> {referralContacts.length === 1 ? referralContacts[0] : `${referralContacts.length} contacts`}
                        </span>
                    )}
                </div>
                <span
                    className="site-url"
                    style={{ opacity: site.enabled ? 1 : 0.55, display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                    title={site.url}
                >
                    {site.url}
                </span>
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
                        ↻
                    </button>
                )}
                <button type="button" className="site-action-btn" onClick={() => setEditing(true)} title="Edit">✎</button>
                <button type="button" className="site-action-btn site-action-del" onClick={() => onDelete(site.id)} title="Delete">✕</button>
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
            <div style={{ width: '100%' }}>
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
        : `site-item ${!feed.enabled ? 'sp-site-item--disabled' : ''}`;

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
                    <strong style={{ opacity: feed.enabled || autoPaused ? 1 : 0.5 }}>{feed.category || 'General'}</strong>
                    <SourceHealthBadge source={feed} sourceType="rss" />
                </div>
                <span
                    className="site-url"
                    style={{ opacity: feed.enabled ? 1 : 0.55, display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                    title={feed.url}
                >
                    {feed.url}
                </span>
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
                        ↻
                    </button>
                )}
                <button type="button" className="site-action-btn" onClick={() => setEditing(true)} title="Edit">✎</button>
                <button type="button" className="site-action-btn site-action-del" onClick={() => onDelete(feed.id)} title="Delete">✕</button>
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
        addSite, removeSite, updateSite, toggleSite,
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

    const targetSitesCardRef = useRef(null);
    const rssFeedsCardRef = useRef(null);

    // Map normalized company name -> referring contact names
    const contactsByCompany = useMemo(() => {
        const map = new Map();
        (contacts || []).forEach(c => {
            const comp = (c.company || '').trim().toLowerCase();
            if (!comp) return;
            if (!map.has(comp)) map.set(comp, []);
            if (c.name && !map.get(comp).includes(c.name)) {
                map.get(comp).push(c.name);
            }
        });
        return map;
    }, [contacts]);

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
        setActiveView('config');
        setTimeout(() => {
            const target = pausedSites.length > 0 ? targetSitesCardRef.current : rssFeedsCardRef.current;
            target?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
        }, 60);
    };

    const handleOpenRssAiSettings = () => {
        window.dispatchEvent(new CustomEvent('jobpilot:navigate', {
            detail: { tab: 'settings', subTab: 'ai' },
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
            addToast(`Failed to add site: ${err.response?.data?.message || err.message || 'Unknown error'}`, 'error');
        }
    };

    const handleAddSuggestedSite = async (name, url) => {
        try {
            await addSite(name, url);
            addToast(`Added ${name} from your network`, 'success');
        } catch (err) {
            addToast(`Failed to add ${name}: ${err.response?.data?.message || err.message || 'Unknown error'}`, 'error');
        }
    };

    const handleAddAllSuggestedSites = async (items) => {
        let added = 0;
        for (const item of items) {
            try {
                await addSite(item.name, item.url);
                added++;
            } catch {
                // continue adding remaining items
            }
        }
        if (added > 0) {
            addToast(`Added ${added} career site${added === 1 ? '' : 's'} from your network`, 'success');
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
            const msg = err?.response?.data?.message || err?.message || 'Failed to add RSS feed';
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
            addToast(`RSS poll failed: ${err?.response?.data?.message || err?.message || 'Unknown error'}`, 'error');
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
                    `Search complete: ${res.totalFound} new jobs. ${autoPaused} site${autoPaused === 1 ? '' : 's'} auto-paused — review Sources & Keywords.`,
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
            addToast(`Search failed: ${err.response?.data?.message || err.message}`, 'error');
        }
    };

    const pausedBreakdown = [
        pausedSites.length > 0 ? `${pausedSites.length} career site${pausedSites.length === 1 ? '' : 's'}` : null,
        pausedFeeds.length > 0 ? `${pausedFeeds.length} RSS feed${pausedFeeds.length === 1 ? '' : 's'}` : null,
    ].filter(Boolean).join(', ');

    return (
        <div className="section sp-root" id="sec-search">
            {/* ── Top Command Bar ────────────────────────────────── */}
            <div className="sp-command-bar">
                <div className="sp-command-bar__left">
                    <h2 className="section-title desktop-only" style={{ margin: 0 }}>Auto Job Search</h2>
                    <div className="sp-metrics-strip">
                        <span className="sp-metric-chip">
                            {loading ? (
                                <InlineSpinner size="xs" tone="inherit" label="Loading active sites" />
                            ) : (
                                <strong>{activeSitesCount}/{searchSettings.targetSites.length}</strong>
                            )}
                            <span className="sp-label-ext"> active</span> sites
                        </span>
                        <span className="sp-metric-chip">
                            {loading ? (
                                <InlineSpinner size="xs" tone="inherit" label="Loading keywords count" />
                            ) : (
                                <strong>{searchSettings.keywords.length}</strong>
                            )}{' '}
                            keywords
                        </span>
                        <span className={`sp-metric-chip ${!jobsLoading && unseenJobsCount > 0 ? 'sp-metric-chip--accent' : ''}`}>
                            {jobsLoading ? (
                                <InlineSpinner size="xs" tone="inherit" label="Loading unseen matches" />
                            ) : (
                                <strong>{unseenJobsCount}</strong>
                            )}{' '}
                            unseen<span className="sp-label-ext"> matches</span>
                        </span>
                    </div>
                </div>

                <div className="sp-command-bar__right">
                    <label className="sp-schedule-control">
                        <span className="sp-label-ext">Schedule</span>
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

                    <button
                        type="button"
                        className="btn btn-primary sp-run-btn"
                        data-tour="search-run-btn"
                        onClick={handleRunSearch}
                        disabled={isSearching}
                        title={searchProgress?.label || undefined}
                    >
                        {isSearching
                            ? (searchProgress?.step && searchProgress?.totalSteps
                                ? `Searching… (${searchProgress.step}/${searchProgress.totalSteps})`
                                : 'Searching…')
                            : <>▶ Run Search<span className="sp-label-ext"> Now</span></>}
                    </button>
                </div>
            </div>

            {/* ── Workspace Tabs ─────────────────────────────────── */}
            <div className="sp-tabs" role="tablist" aria-label="Auto Search sections">
                <button
                    type="button"
                    role="tab"
                    aria-selected={activeView === 'queue'}
                    className={`sp-tab ${activeView === 'queue' ? 'sp-tab--active' : ''}`}
                    onClick={() => setActiveView('queue')}
                >
                    <span>Job Matches<span className="sp-label-ext"> Queue</span></span>
                    <span className="sp-tab-badge">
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
                    <span>Sources & Keywords</span>
                    <span className="sp-tab-badge">
                        {loading ? (
                            <InlineSpinner size="xs" tone={activeView === 'config' ? 'light' : 'inherit'} label="Loading active sites count" />
                        ) : (
                            activeSitesCount
                        )}
                    </span>
                    {pausedCount > 0 && (
                        <span
                            className="sp-tab-badge sp-tab-badge--warn"
                            title={`${pausedCount} source${pausedCount === 1 ? '' : 's'} auto-paused due to errors`}
                        >
                            ⚠ {pausedCount} paused
                        </span>
                    )}
                </button>
            </div>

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

            {!loading && searchSettings.targetSites.length === 0 && feeds.length === 0 && searchSettings.keywords.length === 0 && (
                <EmptyStateGuide
                    guideId="search"
                    icon={<SearchIcon size={24} />}
                    title="Set up your automated job radar"
                    description="Switch to Sources & Keywords to add target role keywords, company career pages (or import suggestions from your Network), and RSS feeds — then run an instant search."
                    primaryAction={activeView !== 'config' ? {
                        label: 'Configure Sources & Keywords',
                        onClick: () => setActiveView('config'),
                    } : null}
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
                    isBulkRemoving={isBulkRemoving}
                />
            )}

            {/* ── Tab 2: Sources, Keywords, RSS & Run History ────── */}
            {activeView === 'config' && (
                <div className="sp-config-layout">
                    {/* Keywords & Excludes side-by-side */}
                    <div className="sp-keywords-grid" data-tour="search-keywords">
                        <div className="card sp-config-card">
                            <div className="sp-card-header">
                                <div>
                                    <div className="card-title" style={{ marginBottom: '2px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                        Search Keywords
                                        {loading && <span className="card-inline-spinner" />}
                                    </div>
                                    <p className="sp-card-hint">Press Enter to add. Scraped &amp; RSS jobs must match at least one keyword (leave empty to collect all roles).</p>
                                </div>
                            </div>
                            <div className="tags-box" onClick={() => document.getElementById('kw-inp')?.focus()}>
                                {searchSettings.keywords.map((kw, i) => (
                                    <span key={`${kw}-${i}`} className="skill-tag-pill">
                                        {kw}
                                        <button type="button" className="tag-delete-btn" onClick={() => removeTag('keyword', i)} aria-label={`Remove ${kw}`}>✕</button>
                                    </span>
                                ))}
                                <input
                                    id="kw-inp"
                                    className="tag-inp"
                                    placeholder="e.g. Full Stack, Backend, Python…"
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter' && e.target.value.trim()) {
                                            e.preventDefault();
                                            addTag('keyword', e.target.value.trim());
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
                                    <p className="sp-card-hint">Press Enter to add. Any scraped or RSS job matching an excluded term is automatically skipped.</p>
                                </div>
                            </div>
                            <div
                                className="tags-box tags-box-anti"
                                onClick={() => document.getElementById('anti-inp')?.focus()}
                            >
                                {searchSettings.excludeKeywords.map((kw, i) => (
                                    <span key={`${kw}-${i}`} className="skill-tag-pill skill-tag-anti">
                                        {kw}
                                        <button type="button" className="tag-delete-btn" onClick={() => removeTag('exclude', i)} aria-label={`Remove ${kw}`}>✕</button>
                                    </span>
                                ))}
                                <input
                                    id="anti-inp"
                                    className="tag-inp"
                                    placeholder="e.g. Senior, Staff, Manager, Intern…"
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter' && e.target.value.trim()) {
                                            e.preventDefault();
                                            addTag('exclude', e.target.value.trim());
                                            e.target.value = '';
                                        }
                                    }}
                                />
                            </div>
                        </div>
                    </div>

                    {/* Target Sites + Network Suggestions */}
                    <div className="card sp-config-card" data-tour="search-sites" ref={targetSitesCardRef}>
                        <div className="label-row">
                            <div className="card-title" style={{ marginBottom: 0 }}>Target Sites</div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                {pausedSites.length > 0 && (
                                    <span className="sp-source-health-pill sp-source-health-pill--paused">
                                        ⚠ {pausedSites.length} paused
                                    </span>
                                )}
                                <span className="count-badge">
                                    {loading ? (
                                        <InlineSpinner size="xs" tone="inherit" label="Loading target sites count" />
                                    ) : (
                                        `${activeSitesCount}/${searchSettings.targetSites.length} active`
                                    )}
                                </span>
                            </div>
                        </div>

                        <div className="sites-list">
                            {loading ? (
                                <div className="search-skeleton-box search-skeleton-box--col">
                                    <span className="sk-site-row" />
                                    <span className="sk-site-row sk-site-row--short" />
                                    <span className="sk-site-row" />
                                </div>
                            ) : (
                                <>
                                    {searchSettings.targetSites.length === 0 && (
                                        <p className="empty-hint" style={{ padding: '8px 0' }}>No sites yet — add one below or import from your Network</p>
                                    )}
                                    {searchSettings.targetSites.map(site => (
                                        <SiteRow
                                            key={site.id}
                                            site={site}
                                            referralContacts={contactsByCompany.get((site.name || '').trim().toLowerCase()) || []}
                                            onToggle={toggleSite}
                                            onDelete={removeSite}
                                            onSave={updateSite}
                                            addToast={addToast}
                                        />
                                    ))}
                                </>
                            )}
                        </div>

                        {/* Add site */}
                        <div className="skills-input-wrapper" style={{ marginTop: '12px' }}>
                            <input
                                className={`field-input${siteErrors.name ? ' field-input--error' : ''}`}
                                aria-invalid={Boolean(siteErrors.name)}
                                placeholder="Company name"
                                value={newSite.name}
                                onChange={e => {
                                    setNewSite({ ...newSite, name: e.target.value });
                                    if (siteErrors.name) setSiteErrors(prev => ({ ...prev, name: null }));
                                }}
                                onKeyDown={e => e.key === 'Enter' && handleAddSite()}
                            />
                            <input
                                className={`field-input${siteErrors.url ? ' field-input--error' : ''}`}
                                aria-invalid={Boolean(siteErrors.url)}
                                placeholder="Careers page URL (https://...)"
                                value={newSite.url}
                                onChange={e => {
                                    setNewSite({ ...newSite, url: e.target.value });
                                    if (siteErrors.url) setSiteErrors(prev => ({ ...prev, url: null }));
                                }}
                                onKeyDown={e => e.key === 'Enter' && handleAddSite()}
                            />
                            <button type="button" className="btn btn-primary btn-sm" onClick={handleAddSite}>+ Add Site</button>
                        </div>
                        {(siteErrors.name || siteErrors.url) && (
                            <div role="alert" className="field-error-msg">
                                {siteErrors.name || siteErrors.url}
                            </div>
                        )}

                        {/* Network Careers Suggestions */}
                        <NetworkSiteSuggestions
                            contacts={contacts}
                            targetSites={searchSettings.targetSites}
                            onAddSite={handleAddSuggestedSite}
                            onAddMultipleSites={handleAddAllSuggestedSites}
                        />
                    </div>

                    {/* Bottom 2-column grid: Google Alerts RSS & Run History */}
                    <div className="sp-secondary-grid">
                        <div className="card sp-config-card" ref={rssFeedsCardRef}>
                            <div className="label-row" style={{ flexWrap: 'wrap', gap: '8px' }}>
                                <div className="card-title" style={{ marginBottom: 0, display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                    Google Alerts RSS
                                    <button
                                        type="button"
                                        onClick={() => setShowRssHelp(!showRssHelp)}
                                        style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#0f6e56', padding: 0, display: 'flex', alignItems: 'center' }}
                                        title="How to set up RSS Feeds"
                                    >
                                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>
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
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                    {pausedFeeds.length > 0 && (
                                        <span className="sp-source-health-pill sp-source-health-pill--paused">
                                            ⚠ {pausedFeeds.length} paused
                                        </span>
                                    )}
                                    <span className="count-badge">
                                        {feedsLoading ? (
                                            <InlineSpinner size="xs" tone="inherit" label="Loading RSS feeds count" />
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

                            <div className="sites-list">
                                {feedsLoading ? (
                                    <div className="search-skeleton-box search-skeleton-box--col">
                                        <span className="sk-site-row" />
                                        <span className="sk-site-row sk-site-row--short" />
                                    </div>
                                ) : (
                                    <>
                                        {feeds.length === 0 && (
                                            <p className="empty-hint" style={{ padding: '8px 0' }}>No feeds yet — add an RSS URL below</p>
                                        )}
                                        {feeds.map(feed => (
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

                            <div className="skills-input-wrapper" style={{ marginTop: '12px' }}>
                                <input
                                    className="field-input"
                                    placeholder="Category (e.g. Backend)"
                                    value={newFeed.category}
                                    onChange={e => setNewFeed({ ...newFeed, category: e.target.value })}
                                    onKeyDown={e => e.key === 'Enter' && handleAddFeed()}
                                />
                                <input
                                    className={`field-input${feedError ? ' field-input--error' : ''}`}
                                    aria-invalid={Boolean(feedError)}
                                    placeholder="RSS URL"
                                    value={newFeed.url}
                                    onChange={e => {
                                        setNewFeed({ ...newFeed, url: e.target.value });
                                        if (feedError) setFeedError('');
                                    }}
                                    onKeyDown={e => e.key === 'Enter' && handleAddFeed()}
                                />
                                <button type="button" className="btn btn-sm" onClick={handleAddFeed}>+ Add</button>
                            </div>
                            {feedError && <div role="alert" className="field-error-msg">{feedError}</div>}
                        </div>

                        <div className="card sp-config-card">
                            <div className="label-row">
                                <div className="card-title" style={{ marginBottom: 0 }}>Run History</div>
                                {searchSettings.lastResults.length > 0 && (
                                    <button type="button" className="btn btn-sm" onClick={clearResults}>Clear</button>
                                )}
                            </div>

                            <div className="sp-run-history">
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
            )}
        </div>
    );
};

export default SearchPage;
