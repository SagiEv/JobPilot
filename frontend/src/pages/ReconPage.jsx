import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useApplications } from '../hooks/useApplications';
import { useSettings } from '../hooks/useSettings';
import { useToast } from '../components/ToastProvider';
import { navigateToSettings } from '../components/AiHealthProvider';
import ApplicationSearchPicker from '../components/ApplicationSearchPicker';
import InlineSpinner from '../components/InlineSpinner';
import { RadarIcon } from '../components/Icons';
import ReconCard, { ReconSkeletonCard } from '../components/recon/ReconCard';
import {
    IconSearch,
    IconTarget,
    IconCopy,
    IconCheck,
    IconStar,
    IconRefresh,
    IconCompass,
    IconChevronDown,
    IconHistory,
    IconSliders,
} from '../components/recon/ReconIcons';
import apiClient from '../services/apiClient';
import { isArchivedStatus, statusBadgeClass, isIsraelTimezone, TIMEZONE_OPTIONS } from '../utils/helpers';
import { suggestReconCompanies, gatherReconInterviews } from '../services/reconService';
import { scoreReconItemsClient } from '../utils/reconRelevance';
import { formatReconItemsAsMarkdown, copyTextToClipboard } from '../utils/reconClipboard';
import {
    readReconHistory,
    saveReconRunToHistory,
    removeReconRunFromHistory,
    makeReconHistoryId,
    formatCanonicalRunLabel,
} from '../utils/reconHistoryCache';
import { useReconCuration, makeReconItemKey } from '../hooks/useReconCuration';

const QUICK_EXAMPLE_COMPANIES = ['Google', 'Microsoft', 'Nvidia'];

const parsePostedTimestamp = (postedDate) => {
    if (!postedDate) return 0;
    const parts = String(postedDate).trim().split('.');
    if (parts.length !== 3) return 0;
    const [dd, mm, yyyy] = parts.map(Number);
    if (!dd || !mm || !yyyy) return 0;
    return Date.UTC(yyyy, mm - 1, dd);
};

const normalizeCompanyName = (val = '') =>
    String(val || '')
        .toLowerCase()
        .replace(/[^a-z0-9\u0590-\u05FF\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

const formatRelativeTime = (timestamp) => {
    const ts = Number(timestamp) || 0;
    if (!ts) return '';
    const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diffSec < 60) return 'Just now';
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h ago`;
    const diffDays = Math.floor(diffHr / 24);
    if (diffDays === 1) return 'Yesterday';
    return `${diffDays}d ago`;
};

const ReconPage = ({ initialReconDraft = null, onInitialReconDraftConsumed }) => {
    const { applications = [], loading: appsLoading } = useApplications();
    const { settings, loading: settingsLoading } = useSettings();
    const { addToast } = useToast();

    const currentTimezone = settings?.timezone || 'Asia/Jerusalem';
    const isReconAvailable = isIsraelTimezone(currentTimezone);
    const currentTimezoneLabel = useMemo(() => {
        const match = TIMEZONE_OPTIONS.find((opt) => opt.value === currentTimezone);
        return match ? match.label : currentTimezone;
    }, [currentTimezone]);

    // Load per-user cached recent intel runs once on mount
    const [historyRuns, setHistoryRuns] = useState(() => readReconHistory());
    const initialRestoredRun = !initialReconDraft ? historyRuns[0] || null : null;

    // Application & relevance scoring context
    const [selectedAppId, setSelectedAppId] = useState(
        () => initialReconDraft?.appId ?? initialRestoredRun?.applicationId ?? null
    );
    const [roleInput, setRoleInput] = useState(
        () => initialReconDraft?.role ?? initialRestoredRun?.roleInput ?? ''
    );
    const [customKeywords, setCustomKeywords] = useState(
        () => (!initialReconDraft && Array.isArray(initialRestoredRun?.customKeywords) ? initialRestoredRun.customKeywords : [])
    );
    const [excludedKeywords, setExcludedKeywords] = useState(
        () => (!initialReconDraft && Array.isArray(initialRestoredRun?.excludedKeywords) ? initialRestoredRun.excludedKeywords : [])
    );
    const [keywordDraft, setKeywordDraft] = useState('');
    const [scoringDrawerOpen, setScoringDrawerOpen] = useState(false);
    const [hydratedAppInfoMap, setHydratedAppInfoMap] = useState({});

    // Topbar Recent dropdown menu
    const [recentMenuOpen, setRecentMenuOpen] = useState(false);

    // Company autocomplete & inline tag chips
    const [companyQuery, setCompanyQuery] = useState(
        () => initialReconDraft?.company ?? ''
    );
    const [suggestions, setSuggestions] = useState([]);
    const [suggestLoading, setSuggestLoading] = useState(false);
    const [suggestError, setSuggestError] = useState('');
    const [dropdownOpen, setDropdownOpen] = useState(() => Boolean(initialReconDraft?.company));
    const [highlightedIdx, setHighlightedIdx] = useState(0);
    const [selectedTargets, setSelectedTargets] = useState(
        () => (!initialReconDraft && Array.isArray(initialRestoredRun?.targets) ? initialRestoredRun.targets : [])
    );

    // Intel results state
    const [gatherLoading, setGatherLoading] = useState(false);
    const [loadingMore, setLoadingMore] = useState(false);
    const [gatherError, setGatherError] = useState('');
    const [result, setResult] = useState(() => initialRestoredRun?.result ?? null);
    const [activeRunId, setActiveRunId] = useState(() => initialRestoredRun?.id ?? null);

    // View / filter / sort / selection controls
    const [viewMode, setViewMode] = useState('active'); // 'active' | 'bookmarked' | 'all' | 'hidden'
    const [localSearch, setLocalSearch] = useState('');
    const [sortBy, setSortBy] = useState(() =>
        initialRestoredRun &&
        (initialRestoredRun.roleInput ||
            initialRestoredRun.applicationId ||
            (initialRestoredRun.customKeywords || []).length > 0)
            ? 'relevance'
            : 'newest'
    );
    const [selectedKeys, setSelectedKeys] = useState(() => new Set());
    const [bulkCopied, setBulkCopied] = useState(false);

    const suggestBoxRef = useRef(null);
    const companyInputRef = useRef(null);
    const keywordInputRef = useRef(null);
    const recentMenuRef = useRef(null);
    const suggestAbortRef = useRef(null);
    const draftConsumedRef = useRef(false);
    const lastClickedKeyRef = useRef(null);

    const selectedApp = useMemo(
        () => applications.find((a) => String(a.id) === String(selectedAppId)) || null,
        [applications, selectedAppId]
    );

    // Lazily fetch full application INFO if an archived linked app had INFO_OMITTED
    useEffect(() => {
        if (!selectedApp || (!selectedApp.INFO_OMITTED && selectedApp.INFO)) return;
        const appIdKey = String(selectedApp.id);
        if (hydratedAppInfoMap[appIdKey] !== undefined) return;

        let active = true;
        apiClient
            .get(`/api/applications/${selectedApp.id}`)
            .then((res) => {
                if (!active) return;
                const fullInfo = res.data?.info ?? res.data?.INFO ?? '';
                setHydratedAppInfoMap((prev) => ({
                    ...prev,
                    [appIdKey]: fullInfo,
                }));
            })
            .catch(() => {
                // Ignore optional hydration failure
            });
        return () => {
            active = false;
        };
    }, [selectedApp, hydratedAppInfoMap]);

    // Tracked user applications matching the current company query or selected companies
    const matchingCompanyApps = useMemo(() => {
        const candidates = new Set();
        const qNorm = normalizeCompanyName(companyQuery);
        if (qNorm.length >= 2) candidates.add(qNorm);
        for (const t of selectedTargets) {
            const dn = normalizeCompanyName(t.displayName);
            const en = normalizeCompanyName(t.englishAlias);
            if (dn.length >= 2) candidates.add(dn);
            if (en.length >= 2) candidates.add(en);
        }
        if (candidates.size === 0) return [];

        const matched = applications.filter((app) => {
            const appComp = normalizeCompanyName(app.COMPANY || '');
            if (appComp.length < 2) return false;
            for (const c of candidates) {
                if (appComp === c || appComp.includes(c) || c.includes(appComp)) {
                    return true;
                }
            }
            return false;
        });

        return [...matched].sort((a, b) => {
            const aArch = isArchivedStatus(a.STATUS) ? 1 : 0;
            const bArch = isArchivedStatus(b.STATUS) ? 1 : 0;
            if (aArch !== bArch) return aArch - bArch;
            return String(a.ROLE_ID || '').localeCompare(String(b.ROLE_ID || ''));
        });
    }, [applications, companyQuery, selectedTargets]);

    // Only show inline Applications strip when 2+ apps match OR when 1 matching app isn't linked yet
    const showAppsStrip = useMemo(() => {
        if (matchingCompanyApps.length >= 2) return true;
        if (matchingCompanyApps.length === 1) {
            return String(matchingCompanyApps[0].id) !== String(selectedAppId);
        }
        return false;
    }, [matchingCompanyApps, selectedAppId]);

    // Effective scoring inputs (null/empty when browsing ad-hoc without an application, role, or keywords)
    const effectiveRoleTitle = useMemo(
        () => roleInput.trim() || selectedApp?.ROLE_ID?.trim() || '',
        [roleInput, selectedApp]
    );

    const appJobInfo = useMemo(() => {
        if (!selectedApp) return '';
        return hydratedAppInfoMap[String(selectedApp.id)] ?? selectedApp.INFO ?? '';
    }, [selectedApp, hydratedAppInfoMap]);

    const rawItems = useMemo(() => result?.items || [], [result?.items]);

    // Live instant client-side re-scoring (< 3ms) whenever app / role / keyword tags change
    const { scoringContext: liveScoringContext, items: scoredItems } = useMemo(
        () =>
            scoreReconItemsClient(rawItems, {
                roleTitle: effectiveRoleTitle,
                jobInfo: appJobInfo,
                customKeywords,
                excludedKeywords,
            }),
        [rawItems, effectiveRoleTitle, appJobInfo, customKeywords, excludedKeywords]
    );

    const activeKeywords = useMemo(
        () => liveScoringContext?.extractedKeywords || [],
        [liveScoringContext?.extractedKeywords]
    );
    const detectedKeywordSet = useMemo(
        () => new Set((liveScoringContext?.detectedKeywords || []).map((k) => k.toLowerCase())),
        [liveScoringContext?.detectedKeywords]
    );

    const hasScoring = Boolean(liveScoringContext);
    const effectiveSortBy = sortBy === 'relevance' && !hasScoring ? 'newest' : sortBy;

    // Only show company badge on cards when 2+ distinct company listings are mixed in the results
    const showCompanyBadge = useMemo(() => {
        const companies = new Set(scoredItems.map((i) => i.companyDisplay).filter(Boolean));
        return companies.size > 1;
    }, [scoredItems]);

    const {
        isBookmarked,
        isHidden,
        toggleBookmark,
        toggleHide,
        setManyBookmarked,
        setManyHidden,
        unhideItems,
        counts,
    } = useReconCuration(scoredItems);

    useEffect(() => {
        if (!initialReconDraft || draftConsumedRef.current) return;
        draftConsumedRef.current = true;
        onInitialReconDraftConsumed?.();
    }, [initialReconDraft, onInitialReconDraftConsumed]);

    useEffect(() => {
        if (!dropdownOpen) return;
        const onClickOutside = (e) => {
            if (suggestBoxRef.current && !suggestBoxRef.current.contains(e.target)) {
                setDropdownOpen(false);
            }
        };
        document.addEventListener('mousedown', onClickOutside);
        return () => document.removeEventListener('mousedown', onClickOutside);
    }, [dropdownOpen]);

    useEffect(() => {
        if (!recentMenuOpen) return;
        const onClickOutside = (e) => {
            if (recentMenuRef.current && !recentMenuRef.current.contains(e.target)) {
                setRecentMenuOpen(false);
            }
        };
        const onKeyDown = (e) => {
            if (e.key === 'Escape') setRecentMenuOpen(false);
        };
        document.addEventListener('mousedown', onClickOutside);
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.removeEventListener('mousedown', onClickOutside);
            document.removeEventListener('keydown', onKeyDown);
        };
    }, [recentMenuOpen]);

    useEffect(() => {
        if (settingsLoading || !isReconAvailable) {
            return undefined;
        }
        const trimmed = companyQuery.trim();
        if (trimmed.length < 2) {
            return undefined;
        }

        const timer = setTimeout(async () => {
            if (suggestAbortRef.current) {
                suggestAbortRef.current.abort();
            }
            const controller = new globalThis.AbortController();
            suggestAbortRef.current = controller;

            setSuggestLoading(true);
            setSuggestError('');
            try {
                const data = await suggestReconCompanies({
                    query: trimmed,
                    limit: 10,
                    signal: controller.signal,
                });
                setSuggestions(Array.isArray(data?.suggestions) ? data.suggestions : []);
                setHighlightedIdx(0);
            } catch (err) {
                if (err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError' || err?.name === 'AbortError') {
                    return;
                }
                setSuggestError(err?.response?.data?.message || 'Failed to load company suggestions.');
            } finally {
                setSuggestLoading(false);
            }
        }, 220);

        return () => clearTimeout(timer);
    }, [companyQuery, settingsLoading, isReconAvailable]);

    // ── Keyword Tag Handlers ──────────────────────────────────────────────────

    const addKeywordTag = useCallback(
        (rawVal) => {
            const clean = String(rawVal || '').trim().replace(/^,+|,+$/g, '').trim();
            if (!clean || clean.length < 2) return;
            const lower = clean.toLowerCase();

            // Un-exclude if user re-adds a previously dismissed auto-detected keyword
            setExcludedKeywords((prev) => prev.filter((k) => k.toLowerCase() !== lower));

            setCustomKeywords((prev) => {
                if (prev.some((k) => k.toLowerCase() === lower) || detectedKeywordSet.has(lower)) {
                    return prev;
                }
                return [...prev, clean];
            });
            setKeywordDraft('');
            if (!hasScoring) {
                setSortBy('relevance');
            }
        },
        [detectedKeywordSet, hasScoring]
    );

    const removeKeywordTag = useCallback(
        (tag) => {
            const lower = String(tag || '').toLowerCase();
            setCustomKeywords((prev) => prev.filter((k) => k.toLowerCase() !== lower));
            if (detectedKeywordSet.has(lower)) {
                setExcludedKeywords((prev) =>
                    prev.some((k) => k.toLowerCase() === lower) ? prev : [...prev, tag]
                );
            }
        },
        [detectedKeywordSet]
    );

    const handleKeywordKeyDown = (e) => {
        if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault();
            if (keywordDraft.trim()) {
                addKeywordTag(keywordDraft);
            }
        } else if (e.key === 'Backspace' && !keywordDraft && activeKeywords.length > 0) {
            e.preventDefault();
            removeKeywordTag(activeKeywords[activeKeywords.length - 1]);
        }
    };

    // ── History & App Selection Handlers ──────────────────────────────────────

    const persistRunToHistory = useCallback(
        ({ targets, data, appId, role, customKws, excludedKws }) => {
            const runId = makeReconHistoryId(targets);
            if (!runId) return;
            const label = formatCanonicalRunLabel(targets);
            const updated = saveReconRunToHistory({
                id: runId,
                label,
                companyQuery: '',
                targets,
                applicationId: appId ?? null,
                roleInput: role || '',
                customKeywords: customKws || [],
                excludedKeywords: excludedKws || [],
                result: data,
            });
            setHistoryRuns(updated);
            setActiveRunId(runId);
        },
        []
    );

    const handleRestoreHistoryRun = useCallback((run) => {
        if (!run) return;
        setRecentMenuOpen(false);
        setDropdownOpen(false);
        setGatherError('');
        setCompanyQuery('');
        setSelectedTargets(Array.isArray(run.targets) ? run.targets : []);
        setSelectedAppId(run.applicationId ?? null);
        setRoleInput(run.roleInput || '');
        setCustomKeywords(Array.isArray(run.customKeywords) ? run.customKeywords : []);
        setExcludedKeywords(Array.isArray(run.excludedKeywords) ? run.excludedKeywords : []);
        setKeywordDraft('');
        setResult(run.result);
        setActiveRunId(run.id);
        setViewMode('active');
        setLocalSearch('');
        setSelectedKeys(new Set());
        setSortBy(
            run.roleInput || run.applicationId || (run.customKeywords || []).length > 0
                ? 'relevance'
                : 'newest'
        );
    }, []);

    const clearActiveResults = useCallback(() => {
        setResult(null);
        setActiveRunId(null);
        setGatherError('');
        setLocalSearch('');
        setSelectedKeys(new Set());
    }, []);

    const handleDeleteHistoryRun = useCallback(
        (runId, event) => {
            event.stopPropagation();
            const updated = removeReconRunFromHistory(runId);
            setHistoryRuns(updated);
            if (activeRunId === runId) {
                clearActiveResults();
                setSelectedTargets([]);
                setCompanyQuery('');
            }
        },
        [activeRunId, clearActiveResults]
    );

    const handleSelectApp = useCallback(
        (app, { keepGatheredResults = false } = {}) => {
            if (!app) return;
            const prevCompanyNorm = normalizeCompanyName(
                selectedTargets[0]?.displayName || selectedTargets[0]?.englishAlias || companyQuery
            );
            const nextCompanyNorm = normalizeCompanyName(app.COMPANY || '');
            const sameCompany =
                Boolean(prevCompanyNorm) &&
                Boolean(nextCompanyNorm) &&
                (prevCompanyNorm === nextCompanyNorm ||
                    prevCompanyNorm.includes(nextCompanyNorm) ||
                    nextCompanyNorm.includes(prevCompanyNorm));

            setSelectedAppId(app.id);
            setRoleInput(app.ROLE_ID || '');
            setExcludedKeywords([]);
            setSortBy('relevance');
            setSelectedKeys(new Set());

            if (!keepGatheredResults && !sameCompany) {
                setCompanyQuery(app.COMPANY || '');
                setSelectedTargets([]);
                setResult(null);
                setActiveRunId(null);
                setDropdownOpen(true);
            }
        },
        [companyQuery, selectedTargets]
    );

    const handleClearApp = useCallback(() => {
        setSelectedAppId(null);
        setRoleInput('');
        setCustomKeywords([]);
        setExcludedKeywords([]);
        setKeywordDraft('');
        setSelectedKeys(new Set());
        setSortBy('newest');
    }, []);

    const toggleTargetChip = useCallback(
        (suggestion) => {
            if (!suggestion?.sourceId) return;
            let added = false;
            setSelectedTargets((prev) => {
                const exists = prev.some(
                    (t) => t.source === suggestion.source && t.sourceId === suggestion.sourceId
                );
                if (exists) {
                    return prev.filter(
                        (t) => !(t.source === suggestion.source && t.sourceId === suggestion.sourceId)
                    );
                }
                if (prev.length >= 5) {
                    addToast('You can combine up to 5 company listings at once.', 'info');
                    return prev;
                }
                added = true;
                return [
                    ...prev,
                    {
                        source: suggestion.source || 'theworker',
                        sourceId: suggestion.sourceId,
                        displayName: suggestion.displayName,
                        englishAlias: suggestion.englishAlias || null,
                    },
                ];
            });
            if (added) {
                setCompanyQuery('');
                setSuggestions([]);
                setDropdownOpen(false);
                companyInputRef.current?.focus();
            }
        },
        [addToast]
    );

    const removeTargetChip = useCallback(
        (target) => {
            setSelectedTargets((prev) => {
                const next = prev.filter(
                    (t) => !(t.source === target.source && t.sourceId === target.sourceId)
                );
                if (next.length === 0 && !companyQuery.trim()) {
                    clearActiveResults();
                }
                return next;
            });
        },
        [companyQuery, clearActiveResults]
    );

    const runGather = useCallback(
        async ({ targetsOverride = null, forceRefresh = false } = {}) => {
            if (settingsLoading || !isReconAvailable) {
                return;
            }
            let targetsToRun = targetsOverride || selectedTargets;

            if (targetsToRun.length === 0 && suggestions.length > 0) {
                const top = suggestions[0];
                const autoTarget = {
                    source: top.source || 'theworker',
                    sourceId: top.sourceId,
                    displayName: top.displayName,
                    englishAlias: top.englishAlias || null,
                };
                targetsToRun = [autoTarget];
                setSelectedTargets(targetsToRun);
                setCompanyQuery('');
            }

            if (targetsToRun.length === 0) {
                addToast('Pick at least one suggested company first.', 'info');
                return;
            }

            setDropdownOpen(false);
            setGatherLoading(true);
            setGatherError('');
            setSelectedKeys(new Set());

            try {
                const data = await gatherReconInterviews({
                    applicationId: selectedAppId || null,
                    roleTitle: effectiveRoleTitle,
                    jobInfo: customKeywords.join(', '),
                    targets: targetsToRun.map((t) => ({
                        source: t.source || 'theworker',
                        sourceId: t.sourceId,
                        displayName: t.displayName,
                    })),
                    forceRefresh,
                });
                setResult(data);
                setViewMode('active');
                setSortBy(effectiveRoleTitle || appJobInfo || customKeywords.length > 0 ? 'relevance' : 'newest');
                persistRunToHistory({
                    targets: targetsToRun,
                    data,
                    appId: selectedAppId,
                    role: roleInput,
                    customKws: customKeywords,
                    excludedKws: excludedKeywords,
                });
            } catch (err) {
                const msg = err?.response?.data?.message || err?.message || 'Failed to fetch company intel.';
                setGatherError(msg);
                addToast(msg, 'error');
            } finally {
                setGatherLoading(false);
            }
        },
        [
            selectedTargets,
            suggestions,
            selectedAppId,
            effectiveRoleTitle,
            appJobInfo,
            customKeywords,
            excludedKeywords,
            roleInput,
            addToast,
            settingsLoading,
            isReconAvailable,
            persistRunToHistory,
        ]
    );

    const handleLoadMore = useCallback(async () => {
        if (!result?.targetResults) return;
        const expandable = result.targetResults.filter((tr) => tr.hasMorePages && tr.nextPage);
        if (expandable.length === 0) return;

        setLoadingMore(true);
        try {
            const more = await gatherReconInterviews({
                applicationId: selectedAppId || null,
                roleTitle: effectiveRoleTitle,
                jobInfo: customKeywords.join(', '),
                targets: expandable.map((tr) => ({
                    source: tr.source,
                    sourceId: tr.sourceId,
                    displayName: tr.displayName,
                    startPage: tr.nextPage,
                })),
            });

            let mergedSnapshot = more;
            setResult((prev) => {
                if (!prev) return more;
                const seen = new Set(prev.items.map(makeReconItemKey));
                const mergedItems = [...prev.items];
                for (const item of more.items || []) {
                    const key = makeReconItemKey(item);
                    if (!seen.has(key)) {
                        seen.add(key);
                        mergedItems.push(item);
                    }
                }

                const moreTargetMap = new Map(
                    (more.targetResults || []).map((t) => [`${t.source}:${t.sourceId}`, t])
                );
                const mergedTargets = (prev.targetResults || []).map((t) => {
                    const next = moreTargetMap.get(`${t.source}:${t.sourceId}`);
                    if (!next) return t;
                    return {
                        ...t,
                        count: t.count + next.count,
                        pagesFetched: t.pagesFetched + next.pagesFetched,
                        hasMorePages: next.hasMorePages,
                        nextPage: next.nextPage,
                    };
                });

                const prevTw = prev.sources?.theworker;
                const moreTw = more.sources?.theworker;
                const mergedSources = {
                    ...prev.sources,
                    ...(prevTw && moreTw
                        ? {
                            theworker: {
                                ...prevTw,
                                pagesFetched: prevTw.pagesFetched + moreTw.pagesFetched,
                                count: mergedItems.filter((i) => i.source === 'theworker').length,
                                hasMorePages: moreTw.hasMorePages,
                                nextPage: moreTw.nextPage,
                                cached: false,
                            },
                        }
                        : {}),
                };

                mergedSnapshot = {
                    ...prev,
                    sources: mergedSources,
                    targetResults: mergedTargets,
                    totalCount: mergedItems.length,
                    items: mergedItems,
                };
                return mergedSnapshot;
            });

            persistRunToHistory({
                targets: selectedTargets,
                data: mergedSnapshot,
                appId: selectedAppId,
                role: roleInput,
                customKws: customKeywords,
                excludedKws: excludedKeywords,
            });
        } catch (err) {
            addToast(err?.response?.data?.message || 'Failed to load additional pages.', 'error');
        } finally {
            setLoadingMore(false);
        }
    }, [
        result,
        selectedAppId,
        effectiveRoleTitle,
        customKeywords,
        excludedKeywords,
        selectedTargets,
        roleInput,
        addToast,
        persistRunToHistory,
    ]);

    const handleSuggestKeyDown = (e) => {
        if (e.key === 'Backspace' && !companyQuery && selectedTargets.length > 0) {
            e.preventDefault();
            removeTargetChip(selectedTargets[selectedTargets.length - 1]);
            return;
        }
        if (!dropdownOpen && (e.key === 'ArrowDown' || e.key === 'Enter')) {
            if (suggestions.length > 0) {
                setDropdownOpen(true);
                return;
            }
        }
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            setHighlightedIdx((prev) => (suggestions.length > 0 ? (prev + 1) % suggestions.length : 0));
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setHighlightedIdx((prev) => (suggestions.length > 0 ? (prev - 1 + suggestions.length) % suggestions.length : 0));
        } else if (e.key === 'Enter') {
            e.preventDefault();
            if (dropdownOpen && suggestions[highlightedIdx]) {
                toggleTargetChip(suggestions[highlightedIdx]);
            } else {
                runGather();
            }
        } else if (e.key === 'Escape') {
            setDropdownOpen(false);
        }
    };

    const visibleItems = useMemo(() => {
        const needle = localSearch.trim().toLowerCase();
        const filtered = scoredItems.filter((item) => {
            const key = makeReconItemKey(item);
            const hidden = isHidden(key);
            const bookmarked = isBookmarked(key);

            if (viewMode === 'active' && hidden) return false;
            if (viewMode === 'bookmarked' && !bookmarked) return false;
            if (viewMode === 'hidden' && !hidden) return false;

            if (needle) {
                const hay = `${item.role || ''} ${item.questions || ''} ${item.processDetails || ''} ${item.companyDisplay || ''}`.toLowerCase();
                if (!hay.includes(needle)) return false;
            }
            return true;
        });

        const sorted = [...filtered];
        sorted.sort((a, b) => {
            if (effectiveSortBy === 'relevance' && hasScoring) {
                const diff = (b.relevance?.score || 0) - (a.relevance?.score || 0);
                if (diff !== 0) return diff;
            }
            if (effectiveSortBy === 'role') {
                return String(a.role || '').localeCompare(String(b.role || ''));
            }
            return parsePostedTimestamp(b.postedDate) - parsePostedTimestamp(a.postedDate);
        });
        return sorted;
    }, [scoredItems, viewMode, localSearch, effectiveSortBy, hasScoring, isHidden, isBookmarked]);

    const targetResultByKey = useMemo(() => {
        const map = new Map();
        for (const tr of result?.targetResults || []) {
            map.set(`${tr.source}:${tr.sourceId}`, tr);
        }
        return map;
    }, [result?.targetResults]);

    const hasMorePages = Boolean(result?.targetResults?.some((t) => t.hasMorePages));

    // Selection helpers (with Shift+Click range selection)
    const visibleKeySet = useMemo(() => new Set(visibleItems.map(makeReconItemKey)), [visibleItems]);
    const activeSelectedKeys = useMemo(
        () => Array.from(selectedKeys).filter((k) => visibleKeySet.has(k)),
        [selectedKeys, visibleKeySet]
    );
    const activeSelectedItems = useMemo(() => {
        if (activeSelectedKeys.length === 0) return [];
        const set = new Set(activeSelectedKeys);
        return visibleItems.filter((item) => set.has(makeReconItemKey(item)));
    }, [activeSelectedKeys, visibleItems]);

    const handleCardSelectClick = useCallback(
        (itemKey, event) => {
            event.stopPropagation();
            const isShift = Boolean(event.shiftKey);
            setSelectedKeys((prev) => {
                const next = new Set(prev);
                if (isShift && lastClickedKeyRef.current) {
                    const keys = visibleItems.map(makeReconItemKey);
                    const startIdx = keys.indexOf(lastClickedKeyRef.current);
                    const endIdx = keys.indexOf(itemKey);
                    if (startIdx !== -1 && endIdx !== -1) {
                        const [lo, hi] = startIdx < endIdx ? [startIdx, endIdx] : [endIdx, startIdx];
                        for (let i = lo; i <= hi; i += 1) {
                            next.add(keys[i]);
                        }
                        return next;
                    }
                }
                if (next.has(itemKey)) {
                    next.delete(itemKey);
                } else {
                    next.add(itemKey);
                }
                return next;
            });
            lastClickedKeyRef.current = itemKey;
        },
        [visibleItems]
    );

    const handleSelectAllVisible = useCallback(() => {
        setSelectedKeys(new Set(visibleItems.map(makeReconItemKey)));
    }, [visibleItems]);

    const handleClearSelection = useCallback(() => {
        setSelectedKeys(new Set());
        lastClickedKeyRef.current = null;
    }, []);

    // Copy helpers (LLM-ready Markdown)
    const companyHeaderLabel = useMemo(() => {
        if (selectedApp?.COMPANY) return selectedApp.COMPANY;
        if (selectedTargets.length > 0) return selectedTargets.map((t) => t.displayName).join(' / ');
        return companyQuery.trim();
    }, [selectedApp, selectedTargets, companyQuery]);

    const copyItems = useCallback(
        async (itemsToCopy, label) => {
            if (!itemsToCopy || itemsToCopy.length === 0) return false;
            const md = formatReconItemsAsMarkdown(itemsToCopy, {
                companyLabel: companyHeaderLabel,
                roleTitle: effectiveRoleTitle,
                viewLabel: label,
            });
            const ok = await copyTextToClipboard(md);
            if (ok) {
                addToast(
                    `Copied ${itemsToCopy.length} ${itemsToCopy.length === 1 ? 'interview report' : 'interview reports'} to clipboard.`,
                    'success'
                );
            } else {
                addToast('Could not access clipboard.', 'error');
            }
            return ok;
        },
        [companyHeaderLabel, effectiveRoleTitle, addToast]
    );

    const handleBulkCopy = useCallback(async () => {
        const isSelection = activeSelectedItems.length > 0;
        const targetList = isSelection ? activeSelectedItems : visibleItems;
        const label = isSelection
            ? 'selected'
            : viewMode === 'bookmarked'
                ? 'starred'
                : viewMode;
        const ok = await copyItems(targetList, label);
        if (ok) {
            setBulkCopied(true);
            setTimeout(() => setBulkCopied(false), 1600);
        }
    }, [activeSelectedItems, visibleItems, viewMode, copyItems]);

    const handleBulkBookmark = useCallback(
        (bookmark) => {
            if (activeSelectedKeys.length === 0) return;
            setManyBookmarked(activeSelectedKeys, bookmark);
            addToast(
                `${bookmark ? 'Starred' : 'Unstarred'} ${activeSelectedKeys.length} ${activeSelectedKeys.length === 1 ? 'report' : 'reports'}.`,
                'info'
            );
            if (!bookmark && viewMode === 'bookmarked') {
                handleClearSelection();
            }
        },
        [activeSelectedKeys, setManyBookmarked, addToast, viewMode, handleClearSelection]
    );

    const handleBulkHide = useCallback(
        (hide) => {
            if (activeSelectedKeys.length === 0) return;
            setManyHidden(activeSelectedKeys, hide);
            addToast(
                `${hide ? 'Hidden' : 'Restored'} ${activeSelectedKeys.length} ${activeSelectedKeys.length === 1 ? 'report' : 'reports'}.`,
                'info'
            );
            handleClearSelection();
        },
        [activeSelectedKeys, setManyHidden, addToast, handleClearSelection]
    );

    const handleCardHideToggle = useCallback(
        (item) => {
            const key = makeReconItemKey(item);
            const willHide = !isHidden(key);
            toggleHide(key);
            if (willHide) {
                addToast(`Hidden "${item.role}" — switch to All or Hidden to restore.`, 'info');
            }
        },
        [isHidden, toggleHide, addToast]
    );

    const anySelectedBookmarked = activeSelectedKeys.some((k) => isBookmarked(k));
    const anySelectedHidden = activeSelectedKeys.some((k) => isHidden(k));
    const anySelectedUnbookmarked = activeSelectedKeys.some((k) => !isBookmarked(k));
    const anySelectedVisible = activeSelectedKeys.some((k) => !isHidden(k));

    const scoringButtonLabel = activeKeywords.length > 0
        ? `Scoring (${activeKeywords.length})`
        : hasScoring
            ? 'Scoring'
            : '+ Scoring';

    return (
        <div className="section page-shell" id="sec-recon">
            {/* ── Unified JobPilot Topbar ── */}
            <div className="page-topbar-shell recon-topbar-shell" data-tour="recon-header">
                <div className="page-topbar recon-topbar">
                    <div className="page-topbar__left">
                        <div className="page-topbar__heading desktop-only">
                            <h2 className="section-title">Company Intel</h2>
                        </div>

                        {!settingsLoading && isReconAvailable && historyRuns.length > 0 && (
                            <div className="recon-recent-wrap" ref={recentMenuRef}>
                                <button
                                    type="button"
                                    className={`btn btn-sm recon-recent-trigger${recentMenuOpen ? ' is-open' : ''}`}
                                    onClick={() => setRecentMenuOpen((v) => !v)}
                                    aria-haspopup="menu"
                                    aria-expanded={recentMenuOpen}
                                    title="Open a recently searched company"
                                >
                                    <IconHistory size={13} />
                                    <span>Recent ({historyRuns.length})</span>
                                    <IconChevronDown
                                        size={12}
                                        className={`recon-chevron${recentMenuOpen ? ' is-rotated' : ''}`}
                                    />
                                </button>

                                {recentMenuOpen && (
                                    <div className="recon-recent-menu" role="menu" aria-label="Recent company searches">
                                        <div className="recon-recent-menu__header">Recent Searches</div>
                                        {historyRuns.map((run) => {
                                            const isCurrent = run.id === activeRunId;
                                            const count = run.result?.items?.length ?? 0;
                                            return (
                                                <div
                                                    key={run.id}
                                                    className={`recon-recent-item${isCurrent ? ' is-active' : ''}`}
                                                >
                                                    <button
                                                        type="button"
                                                        role="menuitem"
                                                        className="recon-recent-item__main"
                                                        onClick={() => handleRestoreHistoryRun(run)}
                                                    >
                                                        <span className="recon-recent-item__label">{run.label}</span>
                                                        <span className="recon-recent-item__meta">
                                                            <span className="recon-recent-item__count">{count}</span>
                                                            {run.savedAt && (
                                                                <span className="recon-recent-item__time">
                                                                    {formatRelativeTime(run.savedAt)}
                                                                </span>
                                                            )}
                                                            {isCurrent && (
                                                                <span className="recon-recent-item__check" aria-hidden="true">
                                                                    <IconCheck size={12} />
                                                                </span>
                                                            )}
                                                        </span>
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="recon-recent-item__remove"
                                                        onClick={(e) => handleDeleteHistoryRun(run.id, e)}
                                                        aria-label={`Remove ${run.label} from recent`}
                                                        title="Remove from recent"
                                                    >
                                                        ×
                                                    </button>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {settingsLoading ? (
                <div className="page-scroll-body recon-scroll-body">
                    <div className="recon-empty-card recon-unavailable-card">
                        <InlineSpinner size={18} />
                        <p>Checking regional availability…</p>
                    </div>
                </div>
            ) : !isReconAvailable ? (
                <div className="page-scroll-body recon-scroll-body">
                    <div
                        className="recon-empty-card recon-unavailable-card"
                        data-testid="recon-region-unavailable"
                    >
                        <div className="recon-unavailable-card__badge" aria-hidden="true">
                            <RadarIcon size={26} />
                        </div>
                        <h3>Company Intel isn&apos;t available in your region yet</h3>
                        <p>
                            Interview reports are currently powered by <strong>TheWorker</strong> (Israel
                            market) and enabled for users configured in the Israel timezone (
                            <code>Asia/Jerusalem</code>). Global interview sources are coming soon.
                        </p>
                        <div className="recon-unavailable-card__tz">
                            <span>Current timezone:</span>
                            <strong>{currentTimezoneLabel}</strong>
                        </div>
                        <div className="recon-unavailable-card__actions">
                            <button
                                type="button"
                                className="btn btn-primary"
                                onClick={() => navigateToSettings('general')}
                            >
                                Change Timezone in Settings
                            </button>
                        </div>
                    </div>
                </div>
            ) : (
            <>
            {/* ── Sleek Single-Row Query Bar + Smooth Animated Scoring Drawer ── */}
            <div className="recon-query-bar">
                <div className="recon-query-row">
                    <div className="recon-suggest-wrap" ref={suggestBoxRef} data-tour="recon-company-box">
                        <div
                            className={`recon-tagbox recon-tagbox--company${dropdownOpen ? ' is-focused' : ''}`}
                            onClick={() => companyInputRef.current?.focus()}
                        >
                            <span className="recon-tagbox__icon" aria-hidden="true">
                                <IconSearch size={14} />
                            </span>

                            {selectedTargets.map((t) => {
                                const tr = targetResultByKey.get(`${t.source}:${t.sourceId}`);
                                const isZero = tr && tr.status === 'ok' && tr.count === 0;
                                return (
                                    <span
                                        key={`${t.source}:${t.sourceId}`}
                                        className={`recon-inline-chip${isZero ? ' recon-inline-chip--zero' : ''}`}
                                        title={isZero ? '0 interview reports found on this listing' : t.englishAlias || t.displayName}
                                    >
                                        <span>{t.displayName}</span>
                                        {tr && tr.status === 'ok' && (
                                            <span className="recon-inline-chip__count">{tr.count}</span>
                                        )}
                                        <button
                                            type="button"
                                            className="recon-inline-chip__remove"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                removeTargetChip(t);
                                            }}
                                            aria-label={`Remove ${t.displayName}`}
                                        >
                                            ×
                                        </button>
                                    </span>
                                );
                            })}

                            <input
                                ref={companyInputRef}
                                id="recon-company-input"
                                type="text"
                                className="recon-tagbox__input"
                                placeholder={
                                    selectedTargets.length > 0
                                        ? 'Add another company...'
                                        : 'Company (e.g. Google, Microsoft, Nvidia)...'
                                }
                                aria-label="Search company name"
                                value={companyQuery}
                                onFocus={() => setDropdownOpen(true)}
                                onChange={(e) => {
                                    const val = e.target.value;
                                    setCompanyQuery(val);
                                    if (val.trim().length < 2) {
                                        setSuggestions([]);
                                        setSuggestLoading(false);
                                        setSuggestError('');
                                    }
                                    setDropdownOpen(true);
                                }}
                                onKeyDown={handleSuggestKeyDown}
                                autoComplete="off"
                            />

                            {suggestLoading ? (
                                <span className="recon-tagbox__trailing" aria-hidden="true">
                                    <InlineSpinner size={13} />
                                </span>
                            ) : companyQuery || selectedTargets.length > 0 ? (
                                <button
                                    type="button"
                                    className="recon-tagbox__clear"
                                    aria-label="Clear company search"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        setCompanyQuery('');
                                        setSelectedTargets([]);
                                        setSuggestions([]);
                                        setSuggestError('');
                                        setDropdownOpen(false);
                                        clearActiveResults();
                                        companyInputRef.current?.focus();
                                    }}
                                >
                                    ✕
                                </button>
                            ) : null}
                        </div>

                        {dropdownOpen && companyQuery.trim().length >= 2 && (
                            <div className="recon-suggest-dropdown" role="listbox" aria-label="Company suggestions">
                                {suggestError ? (
                                    <div className="recon-suggest-empty recon-suggest-empty--error">{suggestError}</div>
                                ) : suggestions.length === 0 && !suggestLoading ? (
                                    <div className="recon-suggest-empty">
                                        No matching companies found in TheWorker catalog.
                                    </div>
                                ) : (
                                    suggestions.map((s, idx) => {
                                        const isSelected = selectedTargets.some(
                                            (t) => t.source === s.source && t.sourceId === s.sourceId
                                        );
                                        return (
                                            <button
                                                key={`${s.source}:${s.sourceId}`}
                                                type="button"
                                                role="option"
                                                aria-selected={isSelected}
                                                className={`recon-suggest-option${idx === highlightedIdx ? ' is-highlighted' : ''}${isSelected ? ' is-selected' : ''}`}
                                                onMouseEnter={() => setHighlightedIdx(idx)}
                                                onClick={() => toggleTargetChip(s)}
                                            >
                                                <div className="recon-suggest-option__names">
                                                    <span className="recon-suggest-option__primary">{s.displayName}</span>
                                                    {s.englishAlias && s.englishAlias.toLowerCase() !== s.displayName.toLowerCase() && (
                                                        <span className="recon-suggest-option__alias">{s.englishAlias}</span>
                                                    )}
                                                </div>
                                                <div className="recon-suggest-option__meta">
                                                    <span className="recon-badge recon-badge--source">TheWorker</span>
                                                    {isSelected && <span className="recon-suggest-check">✓</span>}
                                                </div>
                                            </button>
                                        );
                                    })
                                )}
                            </div>
                        )}
                    </div>

                    <div className="recon-query-picker" data-tour="recon-app-picker">
                        <ApplicationSearchPicker
                            applications={applications}
                            selectedApp={selectedApp}
                            onSelect={(app) => handleSelectApp(app)}
                            onClearSelection={handleClearApp}
                            loading={appsLoading}
                            variant="modal"
                            id="recon-app-picker"
                            placeholder="Link application (optional)..."
                            ariaLabel="Link application for relevance scoring"
                            showRecentOnFocus
                        />
                    </div>

                    <button
                        type="button"
                        data-tour="recon-scoring-btn"
                        className={`btn recon-scoring-btn${scoringDrawerOpen || hasScoring ? ' is-active' : ''}`}
                        onClick={() => setScoringDrawerOpen((v) => !v)}
                        aria-expanded={scoringDrawerOpen}
                        title="Configure role title and keyword tags used to score interview relevance"
                    >
                        <IconSliders size={13} />
                        <span>{scoringButtonLabel}</span>
                        <IconChevronDown
                            size={12}
                            className={`recon-chevron${scoringDrawerOpen ? ' is-rotated' : ''}`}
                        />
                    </button>

                    <button
                        type="button"
                        data-tour="recon-run-btn"
                        className="btn btn-primary recon-gather-btn"
                        disabled={gatherLoading || (selectedTargets.length === 0 && suggestions.length === 0)}
                        onClick={() => runGather()}
                    >
                        {gatherLoading ? (
                            <>
                                <InlineSpinner size={13} /> Scanning…
                            </>
                        ) : (
                            <>
                                <RadarIcon size={14} /> Get Intel
                            </>
                        )}
                    </button>
                </div>

                {/* ── Smoothly Animated Relevance Scoring Drawer ── */}
                <div className={`recon-drawer${scoringDrawerOpen ? ' is-open' : ''}`} aria-hidden={!scoringDrawerOpen}>
                    <div className="recon-drawer__inner">
                        <div className="recon-drawer__card">
                            <div className="recon-drawer__field recon-drawer__field--role">
                                <label htmlFor="recon-role-input" className="recon-drawer__label">
                                    <span>Role Title</span>
                                    <span className="recon-drawer__hint">strongest match weight</span>
                                </label>
                                <div className="recon-input-icon-wrap">
                                    <span className="recon-input-icon" aria-hidden="true">
                                        <IconTarget size={14} />
                                    </span>
                                    <input
                                        id="recon-role-input"
                                        type="text"
                                        className="recon-input recon-input--with-icon recon-input--with-clear"
                                        placeholder="e.g. Software Developer, Data Analyst, Product Manager"
                                        aria-label="Target role for relevance scoring"
                                        value={roleInput}
                                        tabIndex={scoringDrawerOpen ? 0 : -1}
                                        onChange={(e) => {
                                            const val = e.target.value;
                                            setRoleInput(val);
                                            if (val.trim() && sortBy === 'newest' && !hasScoring) {
                                                setSortBy('relevance');
                                            }
                                        }}
                                    />
                                    {roleInput && (
                                        <button
                                            type="button"
                                            className="recon-input-clear"
                                            aria-label="Clear target role"
                                            tabIndex={scoringDrawerOpen ? 0 : -1}
                                            onClick={() => setRoleInput('')}
                                        >
                                            ✕
                                        </button>
                                    )}
                                </div>
                            </div>

                            <div className="recon-drawer__field recon-drawer__field--keywords">
                                <div className="recon-drawer__label-row">
                                    <label htmlFor="recon-keyword-input" className="recon-drawer__label">
                                        <span>Keywords</span>
                                        <span className="recon-drawer__hint">press Enter to add</span>
                                    </label>
                                    {excludedKeywords.length > 0 && (
                                        <button
                                            type="button"
                                            className="recon-drawer__reset-link"
                                            tabIndex={scoringDrawerOpen ? 0 : -1}
                                            onClick={() => setExcludedKeywords([])}
                                        >
                                            Restore dismissed ({excludedKeywords.length})
                                        </button>
                                    )}
                                </div>

                                <div
                                    className="recon-tagbox recon-tagbox--keywords"
                                    onClick={() => keywordInputRef.current?.focus()}
                                >
                                    {activeKeywords.map((kw) => (
                                        <span key={kw} className="recon-kw-tag">
                                            <span>{kw}</span>
                                            <button
                                                type="button"
                                                className="recon-kw-tag__remove"
                                                tabIndex={scoringDrawerOpen ? 0 : -1}
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    removeKeywordTag(kw);
                                                }}
                                                aria-label={`Remove keyword ${kw}`}
                                            >
                                                ×
                                            </button>
                                        </span>
                                    ))}
                                    <input
                                        ref={keywordInputRef}
                                        id="recon-keyword-input"
                                        type="text"
                                        className="recon-tagbox__input"
                                        placeholder={
                                            activeKeywords.length > 0
                                                ? 'Add keyword + Enter...'
                                                : 'Add skill (e.g. C#, SQL, React) and press Enter...'
                                        }
                                        aria-label="Add relevance keyword"
                                        value={keywordDraft}
                                        tabIndex={scoringDrawerOpen ? 0 : -1}
                                        onChange={(e) => setKeywordDraft(e.target.value)}
                                        onKeyDown={handleKeywordKeyDown}
                                        onBlur={() => {
                                            if (keywordDraft.trim()) addKeywordTag(keywordDraft);
                                        }}
                                    />
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                {showAppsStrip && (
                    <div className="recon-apps-strip" aria-label="Matching tracked applications">
                        <span className="recon-chip-group__label">
                            {matchingCompanyApps.length === 1 ? 'Application:' : 'Applications:'}
                        </span>
                        {matchingCompanyApps.slice(0, 5).map((app) => {
                            const isActiveApp = String(app.id) === String(selectedAppId);
                            return (
                                <button
                                    key={app.id}
                                    type="button"
                                    className={`recon-app-chip${isActiveApp ? ' is-selected' : ''}`}
                                    onClick={() =>
                                        isActiveApp
                                            ? handleClearApp()
                                            : handleSelectApp(app, { keepGatheredResults: true })
                                    }
                                    title={isActiveApp ? 'Click to unlink application' : `Score reports for ${app.COMPANY} — ${app.ROLE_ID || 'Application'}`}
                                >
                                    <span>{app.ROLE_ID || app.COMPANY}</span>
                                    {app.STATUS && (
                                        <span className={`badge ${statusBadgeClass(app.STATUS)} recon-app-chip__status`}>
                                            {app.STATUS}
                                        </span>
                                    )}
                                </button>
                            );
                        })}
                    </div>
                )}
            </div>

            {/* ── Scrollable Body (Maximized List Viewport) ── */}
            <div className="page-scroll-body recon-scroll-body" data-tour="recon-feed-area">
                {result && (
                    <div className="recon-feed-bar">
                        {activeSelectedKeys.length > 0 ? (
                            <div className="recon-bulk-bar" role="region" aria-label="Bulk actions">
                                <div className="recon-bulk-bar__left">
                                    <span className="recon-bulk-bar__count">
                                        {activeSelectedKeys.length} selected
                                    </span>
                                    {activeSelectedKeys.length < visibleItems.length && (
                                        <button
                                            type="button"
                                            className="btn btn-sm"
                                            onClick={handleSelectAllVisible}
                                        >
                                            Select All ({visibleItems.length})
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        className="btn btn-sm"
                                        onClick={handleClearSelection}
                                    >
                                        Clear selection
                                    </button>
                                </div>

                                <div className="recon-bulk-bar__actions">
                                    {anySelectedUnbookmarked && (
                                        <button
                                            type="button"
                                            className="btn btn-sm recon-btn-with-icon"
                                            onClick={() => handleBulkBookmark(true)}
                                        >
                                            <IconStar size={12} filled />
                                            <span>Star ({activeSelectedKeys.length})</span>
                                        </button>
                                    )}
                                    {anySelectedBookmarked && (
                                        <button
                                            type="button"
                                            className="btn btn-sm"
                                            onClick={() => handleBulkBookmark(false)}
                                        >
                                            Unstar
                                        </button>
                                    )}
                                    {anySelectedVisible && (
                                        <button
                                            type="button"
                                            className="btn btn-sm"
                                            onClick={() => handleBulkHide(true)}
                                        >
                                            Hide ({activeSelectedKeys.length})
                                        </button>
                                    )}
                                    {anySelectedHidden && (
                                        <button
                                            type="button"
                                            className="btn btn-sm"
                                            onClick={() => handleBulkHide(false)}
                                        >
                                            Unhide ({activeSelectedKeys.length})
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        className="btn btn-primary btn-sm recon-btn-with-icon"
                                        onClick={handleBulkCopy}
                                    >
                                        {bulkCopied ? <IconCheck size={12} /> : <IconCopy size={12} />}
                                        <span>{bulkCopied ? 'Copied' : `Copy Selected (${activeSelectedKeys.length})`}</span>
                                    </button>
                                </div>
                            </div>
                        ) : (
                            <div className="recon-toolbar">
                                <div className="insights-segmented recon-view-tabs" role="tablist" aria-label="Filter company intel view">
                                    <button
                                        type="button"
                                        role="tab"
                                        aria-selected={viewMode === 'active'}
                                        className={`insights-seg-btn${viewMode === 'active' ? ' is-active' : ''}`}
                                        onClick={() => {
                                            setViewMode('active');
                                            handleClearSelection();
                                        }}
                                    >
                                        Active ({counts.active})
                                    </button>
                                    <button
                                        type="button"
                                        role="tab"
                                        aria-selected={viewMode === 'bookmarked'}
                                        className={`insights-seg-btn${viewMode === 'bookmarked' ? ' is-active' : ''}`}
                                        onClick={() => {
                                            setViewMode('bookmarked');
                                            handleClearSelection();
                                        }}
                                    >
                                        ★ Starred ({counts.bookmarked})
                                    </button>
                                    <button
                                        type="button"
                                        role="tab"
                                        aria-selected={viewMode === 'all'}
                                        className={`insights-seg-btn${viewMode === 'all' ? ' is-active' : ''}`}
                                        onClick={() => {
                                            setViewMode('all');
                                            handleClearSelection();
                                        }}
                                    >
                                        All ({counts.total})
                                    </button>
                                    {counts.hidden > 0 && (
                                        <button
                                            type="button"
                                            role="tab"
                                            aria-selected={viewMode === 'hidden'}
                                            className={`insights-seg-btn${viewMode === 'hidden' ? ' is-active' : ''}`}
                                            onClick={() => {
                                                setViewMode('hidden');
                                                handleClearSelection();
                                            }}
                                        >
                                            Hidden ({counts.hidden})
                                        </button>
                                    )}
                                </div>

                                <div className="recon-toolbar__right">
                                    <div className="recon-local-search-wrap recon-input-icon-wrap">
                                        <span className="recon-input-icon" aria-hidden="true">
                                            <IconSearch size={13} />
                                        </span>
                                        <input
                                            type="text"
                                            className="recon-input recon-local-search recon-input--with-icon recon-input--with-clear"
                                            placeholder="Find in results..."
                                            aria-label="Find within gathered interview reports"
                                            value={localSearch}
                                            onChange={(e) => setLocalSearch(e.target.value)}
                                        />
                                        {localSearch && (
                                            <button
                                                type="button"
                                                className="recon-input-clear"
                                                aria-label="Clear filter search"
                                                onClick={() => setLocalSearch('')}
                                            >
                                                ✕
                                            </button>
                                        )}
                                    </div>
                                    <select
                                        className="recon-sort-select"
                                        aria-label="Sort interview reports"
                                        value={effectiveSortBy}
                                        onChange={(e) => setSortBy(e.target.value)}
                                    >
                                        {hasScoring && <option value="relevance">Most Relevant</option>}
                                        <option value="newest">Newest First</option>
                                        <option value="role">Role (A–Z)</option>
                                    </select>
                                    {visibleItems.length > 0 && (
                                        <button
                                            type="button"
                                            className={`btn btn-sm recon-copy-btn recon-btn-with-icon${bulkCopied ? ' is-copied' : ''}`}
                                            onClick={handleBulkCopy}
                                            title="Copy listed interview reports as LLM-ready Markdown"
                                        >
                                            {bulkCopied ? <IconCheck size={13} /> : <IconCopy size={13} />}
                                            <span>
                                                {bulkCopied
                                                    ? 'Copied'
                                                    : viewMode === 'bookmarked'
                                                        ? `Copy Starred (${visibleItems.length})`
                                                        : `Copy Visible (${visibleItems.length})`}
                                            </span>
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        className="btn btn-sm recon-refresh-btn recon-btn-with-icon"
                                        disabled={gatherLoading || selectedTargets.length === 0}
                                        onClick={() => runGather({ forceRefresh: true })}
                                        title="Refresh interview reports"
                                        aria-label="Refresh interview reports"
                                    >
                                        <IconRefresh size={13} />
                                        <span>Refresh</span>
                                    </button>
                                    {viewMode === 'hidden' && counts.hidden > 0 && (
                                        <button
                                            type="button"
                                            className="btn btn-sm"
                                            onClick={() => unhideItems(scoredItems.map(makeReconItemKey))}
                                        >
                                            Unhide All
                                        </button>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>
                )}

                <div className="recon-feed">
                    {gatherError && !gatherLoading && (
                        <div className="recon-empty-card recon-empty-card--error">{gatherError}</div>
                    )}

                    {gatherLoading && (
                        <div className="recon-cards-list" aria-busy="true" aria-label="Loading interview reports">
                            <ReconSkeletonCard />
                            <ReconSkeletonCard />
                            <ReconSkeletonCard />
                        </div>
                    )}

                    {!gatherLoading && !result && !gatherError && (
                        <div className="recon-empty-card">
                            <div className="recon-empty-card__icon">
                                <IconCompass size={28} />
                            </div>
                            <h3>Start Company Intel</h3>
                            <p>
                                Search a company, pick one or more matching listings, and click{' '}
                                <strong>Get Intel</strong>. Link an application or configure{' '}
                                <strong>Scoring</strong> anytime to rank questions by role relevance.
                            </p>
                            <div className="recon-quick-examples">
                                <span className="recon-chip-group__label">Try:</span>
                                {QUICK_EXAMPLE_COMPANIES.map((name) => (
                                    <button
                                        key={name}
                                        type="button"
                                        className="recon-example-chip"
                                        onClick={() => {
                                            setCompanyQuery(name);
                                            setSelectedTargets([]);
                                            setDropdownOpen(true);
                                            companyInputRef.current?.focus();
                                        }}
                                    >
                                        {name}
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}

                    {!gatherLoading && result && visibleItems.length === 0 && (
                        <div className="recon-empty-card">
                            <p>
                                {scoredItems.length === 0
                                    ? 'No reported interviews were found for the selected listing(s). Try another company from the dropdown.'
                                    : viewMode === 'bookmarked'
                                        ? 'No starred interviews yet. Click the star icon on any report to save it here.'
                                        : 'No reports match the current view or search text.'}
                            </p>
                        </div>
                    )}

                    {!gatherLoading && visibleItems.length > 0 && (
                        <div className={`recon-cards-list${activeSelectedKeys.length > 0 ? ' recon-cards-list--selecting' : ''}`}>
                            {visibleItems.map((item) => {
                                const key = makeReconItemKey(item);
                                return (
                                    <ReconCard
                                        key={key}
                                        item={item}
                                        bookmarked={isBookmarked(key)}
                                        hidden={isHidden(key)}
                                        selected={selectedKeys.has(key)}
                                        showCompanyBadge={showCompanyBadge}
                                        onSelectClick={(e) => handleCardSelectClick(key, e)}
                                        onToggleBookmark={() => toggleBookmark(key)}
                                        onToggleHide={() => handleCardHideToggle(item)}
                                        onCopySingle={(single) => copyItems([single], 'report')}
                                    />
                                );
                            })}

                            {hasMorePages && (
                                <div className="recon-load-more">
                                    <button
                                        type="button"
                                        className="btn"
                                        disabled={loadingMore}
                                        onClick={handleLoadMore}
                                    >
                                        {loadingMore ? (
                                            <>
                                                <InlineSpinner size={13} /> Loading more pages…
                                            </>
                                        ) : (
                                            'Load more pages from TheWorker'
                                        )}
                                    </button>
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </div>
            </>
            )}
        </div>
    );
};

export default ReconPage;
