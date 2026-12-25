import { useToast } from '../components/ToastProvider';
import { useConfirm } from '../components/ConfirmProvider';
import React, { useState, useMemo, useEffect, useRef, useCallback, useDeferredValue } from 'react';
import { useInterviews } from '../hooks/useInterviews';
import { useApplications } from '../hooks/useApplications';
import { useSettings } from '../hooks/useSettings';
import { useIntegrationStatus } from '../hooks/useIntegrationStatus';
import { useAiHealth, navigateToSettings, prettyProviderName } from '../components/AiHealthProvider';
import { formatDate, formatDateTimeInTimezone, getTodayInTimezone, toDateStringInTimezone, getTextDirection, statusBadgeClass } from '../utils/helpers';
import { validateEntityName, validateInsightLines, extractApiValidationError } from '../utils/inputValidation';
import { getAiErrorHelpUrl } from '../utils/errorHelpLinks';
import { INTERVIEW_STAGES } from '../utils/constants';
import ApplicationSearchPicker from '../components/ApplicationSearchPicker';
import ModalPortal from '../components/ModalPortal';
import LocalizedDateInput from '../components/LocalizedDateInput';
import InlineSpinner from '../components/InlineSpinner';
import ProviderBadge from '../components/ProviderBadge';
import SetupGateIndicator from '../components/SetupGateIndicator';
import EmptyStateGuide from '../components/onboarding/EmptyStateGuide';
import { TargetIcon } from '../components/Icons';

const STAGE_SUGGESTIONS = Array.from(new Set([
    'HR Screen',
    'Technical',
    'Technical 2',
    'Technical 3',
    'System Design',
    'Behavioral',
    'Hiring Manager',
    'Final / On-site',
    ...INTERVIEW_STAGES
]));

const EMPTY_FORM = {
    company: '',
    stage: '',
    date: '',
    decision: null,
    keep: '',
    improve: '',
    application_id: null
};

const formatDecisionLabel = (decision) => {
    if (decision === 'passed') return 'Passed';
    if (decision === 'failed') return 'Failed';
    return 'Pending';
};

const CORPORATE_SUFFIX_RE = /,?\s*\b(inc\.?|ltd\.?|llc\.?|corp\.?|corporation|co\.?|gmbh|plc|s\.a\.|b\.v\.|limited)\b\.?$/i;
const ROLE_SEPARATOR_RE = /\s+(?:–|—|-|\|)\s+/;

const getCompanyInitials = (name = '') => {
    const baseName = String(name || '').split(ROLE_SEPARATOR_RE)[0].trim();
    const cleaned = baseName.replace(CORPORATE_SUFFIX_RE, '').trim() || baseName || String(name || '').trim();
    if (!cleaned) return '?';
    const words = cleaned
        .split(/\s+/)
        .map(w => w.replace(/^[^a-zA-Z0-9\u0590-\u05FF]+|[^a-zA-Z0-9\u0590-\u05FF]+$/g, ''))
        .filter(Boolean);
    if (words.length >= 2) {
        return `${words[0][0]}${words[1][0]}`.toUpperCase();
    }
    const single = words[0] || cleaned;
    return single.slice(0, 2).toUpperCase();
};

const getCompanyHue = (name = '') => {
    let hash = 0;
    const str = String(name || 'company');
    for (let i = 0; i < str.length; i += 1) {
        hash = str.charCodeAt(i) + ((hash << 5) - hash);
    }
    return Math.abs(hash) % 360;
};

const DecisionBadge = ({ decision }) => {
    const state = decision === 'passed' || decision === 'failed' ? decision : 'pending';
    const icon = state === 'passed' ? '✓' : state === 'failed' ? '✕' : '○';
    return (
        <span className={`insight-decision-badge insight-decision-badge--${state}`}>
            <span aria-hidden="true">{icon}</span>
            {formatDecisionLabel(decision)}
        </span>
    );
};

const RoundsTabBar = ({ company, rounds, activeRoundId, isAllRoundsView, timezone, onSelectRound, onSelectAll }) => {
    const scrollRef = useRef(null);
    const activeTabRef = useRef(null);
    const [scrollState, setScrollState] = useState({ canLeft: false, canRight: false });

    const updateScrollState = useCallback(() => {
        const el = scrollRef.current;
        if (!el) return;
        const canLeft = el.scrollLeft > 4;
        const canRight = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
        setScrollState(prev => (prev.canLeft === canLeft && prev.canRight === canRight ? prev : { canLeft, canRight }));
    }, []);

    useEffect(() => {
        const el = scrollRef.current;
        if (!el) return;
        const rafId = typeof window !== 'undefined' && window.requestAnimationFrame
            ? window.requestAnimationFrame(updateScrollState)
            : null;
        let ro = null;
        if (typeof window !== 'undefined' && typeof window.ResizeObserver !== 'undefined') {
            ro = new window.ResizeObserver(updateScrollState);
            ro.observe(el);
        }
        window.addEventListener('resize', updateScrollState);
        return () => {
            if (rafId != null) window.cancelAnimationFrame(rafId);
            if (ro) ro.disconnect();
            window.removeEventListener('resize', updateScrollState);
        };
    }, [rounds.length, updateScrollState]);

    useEffect(() => {
        const container = scrollRef.current;
        const activeBtn = activeTabRef.current;
        if (!container || !activeBtn || isAllRoundsView) return;
        const targetLeft = Math.max(0, activeBtn.offsetLeft - (container.clientWidth - activeBtn.offsetWidth) / 2);
        if (typeof container.scrollTo === 'function') {
            container.scrollTo({ left: targetLeft, behavior: 'smooth' });
        } else {
            container.scrollLeft = targetLeft;
        }
        const rafId = typeof window !== 'undefined' && window.requestAnimationFrame
            ? window.requestAnimationFrame(updateScrollState)
            : null;
        return () => {
            if (rafId != null) window.cancelAnimationFrame(rafId);
        };
    }, [activeRoundId, isAllRoundsView, rounds.length, updateScrollState]);

    const scrollByDelta = (delta) => {
        const el = scrollRef.current;
        if (!el) return;
        if (typeof el.scrollBy === 'function') {
            el.scrollBy({ left: delta, behavior: 'smooth' });
        } else {
            el.scrollLeft += delta;
        }
    };

    return (
        <div className="insight-rounds-bar" role="tablist" aria-label={`${company} interview rounds`}>
            {scrollState.canLeft && (
                <button
                    type="button"
                    className="insight-rounds-nav insight-rounds-nav--left"
                    onClick={() => scrollByDelta(-240)}
                    aria-label="Scroll rounds left"
                    title="Scroll left"
                >
                    ‹
                </button>
            )}

            <div
                className={`insight-rounds-scroll-wrap${scrollState.canLeft ? ' is-fade-left' : ''}${scrollState.canRight ? ' is-fade-right' : ''}`}
            >
                <div
                    ref={scrollRef}
                    className="insight-rounds-scroll"
                    onScroll={updateScrollState}
                >
                    {rounds.map((round, idx) => {
                        const isSelected = !isAllRoundsView && Number(activeRoundId) === Number(round.id);
                        const decState = round.decision === 'passed' || round.decision === 'failed' ? round.decision : 'pending';
                        const dotIcon = decState === 'passed' ? '✓' : decState === 'failed' ? '✕' : '•';
                        const label = round.stage || `Round ${idx + 1}`;
                        return (
                            <button
                                key={round.id}
                                ref={isSelected ? activeTabRef : null}
                                type="button"
                                role="tab"
                                aria-selected={isSelected}
                                className={`insight-round-tab${isSelected ? ' insight-round-tab--active' : ''}`}
                                onClick={() => onSelectRound(round.id)}
                            >
                                <span className={`insight-round-tab__dot insight-round-tab__dot--${decState}`} aria-hidden="true">
                                    {dotIcon}
                                </span>
                                <span className="insight-round-tab__label">{label}</span>
                                {round.date && (
                                    <span className="insight-round-tab__date">
                                        {formatDate(round.date, timezone) || new Date(round.date).toLocaleDateString()}
                                    </span>
                                )}
                            </button>
                        );
                    })}
                </div>
            </div>

            {scrollState.canRight && (
                <button
                    type="button"
                    className="insight-rounds-nav insight-rounds-nav--right"
                    onClick={() => scrollByDelta(240)}
                    aria-label="Scroll rounds right"
                    title="Scroll right"
                >
                    ›
                </button>
            )}

            <div className="insight-rounds-all-wrap">
                <button
                    type="button"
                    role="tab"
                    aria-selected={isAllRoundsView}
                    className={`insight-round-tab insight-round-tab--all${isAllRoundsView ? ' insight-round-tab--active' : ''}`}
                    onClick={onSelectAll}
                >
                    All Rounds
                </button>
            </div>
        </div>
    );
};

const InterviewInsightsPage = ({
    initialInsightId = null,
    onInitialInsightConsumed,
    initialNewInsightDraft = null,
    onInitialNewInsightDraftConsumed
}) => {
    const { addToast } = useToast();
    const confirm = useConfirm();
    const {
        interviews, loading, addInterview, updateInterview, deleteInterview,
        aiReports, loadingReports, generateAiReport, isGeneratingReport
    } = useInterviews({ includeReports: true });
    const { applications = [] } = useApplications();
    const { settings, saveAiRouting } = useSettings();
    const {
        loading: settingsLoading,
        getFeatureAiState,
    } = useIntegrationStatus();
    const { getProviderHealth } = useAiHealth();

    const interviewAi = getFeatureAiState('interviewInsights');
    const activeInterviewProvider = interviewAi.provider;
    const activeProviderHealth = activeInterviewProvider ? getProviderHealth(activeInterviewProvider) : null;
    const needsAiSetup = interviewAi.isUnconfigured;
    const isInvalidOnly = interviewAi.isInvalid && !interviewAi.alternativeProvider;
    const isNewAnalysisBlocked = !interviewAi.canExecute;
    const lockOuterAiButton = (needsAiSetup || isInvalidOnly) && !loadingReports && aiReports.length === 0;

    const [searchTerm, setSearchTerm] = useState('');
    const deferredSearchTerm = useDeferredValue(searchTerm);
    const [viewMode, setViewMode] = useState('all'); // all, keep, improve
    const [decisionFilter, setDecisionFilter] = useState('all'); // all, passed, failed, pending
    const [sortOrder, setSortOrder] = useState('desc'); // desc, asc
    const [selectedGroupKey, setSelectedGroupKey] = useState(null);
    const [isMobileSheetOpen, setIsMobileSheetOpen] = useState(false);
    const mobileSearchInputRef = useRef(null);
    const [activeRoundByGroup, setActiveRoundByGroup] = useState({});
    const [showModal, setShowModal] = useState(false);
    const [editingId, setEditingId] = useState(null);
    const [formData, setFormData] = useState(EMPTY_FORM);
    const [formErrors, setFormErrors] = useState({});
    const [highlightedInsightId, setHighlightedInsightId] = useState(null);
    const [consumedInitialId, setConsumedInitialId] = useState(null);
    const [consumedInitialDraft, setConsumedInitialDraft] = useState(null);

    const appById = useMemo(
        () => new Map((applications || []).map(a => [Number(a.id), a])),
        [applications]
    );

    const hasPendingInsight =
        initialInsightId != null &&
        !loading &&
        initialInsightId !== consumedInitialId &&
        interviews.some(i => Number(i.id) === Number(initialInsightId));

    if (hasPendingInsight) {
        const targetId = Number(initialInsightId);
        const targetInsight = interviews.find(i => Number(i.id) === targetId);
        const gKey = targetInsight?.application_id != null
            ? `app-${Number(targetInsight.application_id)}`
            : `single-${targetId}`;
        setConsumedInitialId(initialInsightId);
        setSearchTerm('');
        setViewMode('all');
        setDecisionFilter('all');
        setSelectedGroupKey(gKey);
        setIsMobileSheetOpen(false);
        if (targetInsight?.application_id != null) {
            setActiveRoundByGroup(prev => ({ ...prev, [gKey]: targetId }));
        }
        setHighlightedInsightId(targetId);
    }

    const hasPendingDraft =
        initialNewInsightDraft != null &&
        initialNewInsightDraft !== consumedInitialDraft;

    if (hasPendingDraft) {
        const draftAppId = initialNewInsightDraft.application_id != null
            ? Number(initialNewInsightDraft.application_id)
            : null;
        const draftLinkedApp = draftAppId != null ? appById.get(draftAppId) : null;
        setConsumedInitialDraft(initialNewInsightDraft);
        setEditingId(null);
        setFormData({
            company: initialNewInsightDraft.company || draftLinkedApp?.COMPANY || '',
            stage: initialNewInsightDraft.stage || '',
            date: initialNewInsightDraft.date || getTodayInTimezone(settings?.timezone),
            decision: null,
            keep: '',
            improve: '',
            application_id: draftAppId
        });
        setShowModal(true);
    }

    useEffect(() => {
        if (initialInsightId != null && consumedInitialId === initialInsightId) {
            onInitialInsightConsumed?.();
        }
    }, [initialInsightId, consumedInitialId, onInitialInsightConsumed]);

    useEffect(() => {
        if (initialNewInsightDraft != null && consumedInitialDraft === initialNewInsightDraft) {
            onInitialNewInsightDraftConsumed?.();
        }
    }, [initialNewInsightDraft, consumedInitialDraft, onInitialNewInsightDraftConsumed]);

    useEffect(() => {
        if (highlightedInsightId == null) return;

        const rafId = window.requestAnimationFrame(() => {
            const el = document.getElementById(`insight-card-${highlightedInsightId}`);
            if (!el) return;
            const scrollContainer =
                el.closest('.insights-detail-pane') ||
                el.closest('.insights-list') ||
                el.closest('.content');
            if (scrollContainer && typeof scrollContainer.scrollTo === 'function') {
                const containerRect = scrollContainer.getBoundingClientRect();
                const elRect = el.getBoundingClientRect();
                const targetTop = scrollContainer.scrollTop + (elRect.top - containerRect.top) - 16;
                scrollContainer.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
            } else {
                el.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
            }
        });

        const clearTimer = setTimeout(() => {
            setHighlightedInsightId(prev => (prev === highlightedInsightId ? null : prev));
        }, 2500);

        return () => {
            window.cancelAnimationFrame(rafId);
            clearTimeout(clearTimer);
        };
    }, [highlightedInsightId]);

    const linkedModalApp = formData.application_id ? appById.get(Number(formData.application_id)) : null;

    // AI Reports state
    const [showAiModal, setShowAiModal] = useState(false);
    const [selectedAiReportIndex, setSelectedAiReportIndex] = useState(0);
    const [aiReportError, setAiReportError] = useState(null);

    const handleOpenAiModal = () => {
        if (lockOuterAiButton) {
            if (isInvalidOnly) {
                addToast(
                    interviewAi.blockReason || 'Your AI API key is invalid. Please update it in Settings.',
                    'error',
                    null,
                    'interview-ai-invalid-key',
                    {
                        duration: 9000,
                        actionLabel: 'Update Key',
                        onAction: () => navigateToSettings('ai', activeInterviewProvider),
                    }
                );
            } else {
                addToast(
                    'Configure an AI API key in Settings to unlock AI Interview Insights.',
                    'warn',
                    null,
                    'interview-ai-setup-required',
                    {
                        duration: 8500,
                        actionLabel: 'Open Settings',
                        onAction: () => navigateToSettings('ai'),
                    }
                );
            }
            return;
        }
        setAiReportError(null);
        setShowAiModal(true);
    };

    const handleTriggerAiReport = async () => {
        if (!interviewAi.canExecute) {
            return;
        }
        setAiReportError(null);
        try {
            await generateAiReport();
            setSelectedAiReportIndex(0);
        } catch (err) {
            const msg = extractApiValidationError(err, 'Failed to generate AI analysis.');
            const details = err?.response?.data?.details && !Array.isArray(err.response.data.details)
                ? err.response.data.details
                : {};
            setAiReportError({
                code: err?.response?.data?.code || null,
                message: msg,
                provider: details.provider || activeInterviewProvider,
                suggestedProvider: details.suggestedProvider || null,
            });
        }
    };

    // Flashcard state
    const [showFlashcards, setShowFlashcards] = useState(false);
    const [flashcardIndex, setFlashcardIndex] = useState(0);

    const totalCompanyGroupsCount = useMemo(() => {
        const keys = new Set();
        (interviews || []).forEach(int => {
            keys.add(int.application_id != null ? `app-${Number(int.application_id)}` : `single-${int.id}`);
        });
        return keys.size;
    }, [interviews]);

    const filteredInterviews = useMemo(() => {
        const q = deferredSearchTerm.trim().toLowerCase();
        return (interviews || []).filter(int => {
            if (decisionFilter === 'passed' && int.decision !== 'passed') return false;
            if (decisionFilter === 'failed' && int.decision !== 'failed') return false;
            if (decisionFilter === 'pending' && Boolean(int.decision)) return false;

            if (!q) return true;
            const linkedApp = int.application_id != null ? appById.get(Number(int.application_id)) : null;
            const keepText = Array.isArray(int.keep) ? int.keep.join(' ') : '';
            const improveText = Array.isArray(int.improve) ? int.improve.join(' ') : '';
            const haystack = [
                int.company,
                linkedApp?.COMPANY,
                linkedApp?.ROLE_ID,
                int.stage,
                keepText,
                improveText,
            ]
                .filter(Boolean)
                .join(' ')
                .toLowerCase();
            return haystack.includes(q);
        });
    }, [interviews, decisionFilter, deferredSearchTerm, appById]);

    const hasActiveFilters = Boolean(searchTerm.trim()) || decisionFilter !== 'all';
    const activeMobileFilterCount =
        (searchTerm.trim() ? 1 : 0) +
        (decisionFilter !== 'all' ? 1 : 0);

    const resetFilters = () => {
        setSearchTerm('');
        setDecisionFilter('all');
    };

    const resetAllMobileFilters = () => {
        setSearchTerm('');
        setDecisionFilter('all');
    };

    const sortedInterviews = useMemo(() => {
        return [...filteredInterviews].sort((a, b) => {
            const dateA = new Date(a.date || 0).getTime();
            const dateB = new Date(b.date || 0).getTime();
            return sortOrder === 'desc' ? dateB - dateA : dateA - dateB;
        });
    }, [filteredInterviews, sortOrder]);

    const groupedInsights = useMemo(() => {
        const groupsMap = new Map();
        filteredInterviews.forEach(int => {
            const hasApp = int.application_id != null;
            const key = hasApp ? `app-${Number(int.application_id)}` : `single-${int.id}`;
            if (!groupsMap.has(key)) {
                groupsMap.set(key, {
                    key,
                    applicationId: hasApp ? Number(int.application_id) : null,
                    company: int.company || '',
                    rounds: []
                });
            }
            const group = groupsMap.get(key);
            group.rounds.push(int);
            if (!group.company && int.company) {
                group.company = int.company;
            }
        });

        const groups = Array.from(groupsMap.values()).map(group => {
            const orderedRounds = [...group.rounds].sort((a, b) => {
                const diff = new Date(a.date || 0).getTime() - new Date(b.date || 0).getTime();
                if (diff !== 0) return diff;
                return Number(a.id || 0) - Number(b.id || 0);
            });
            const timestamps = orderedRounds.map(r => new Date(r.date || 0).getTime());
            return {
                ...group,
                rounds: orderedRounds,
                latestTimestamp: Math.max(...timestamps),
                earliestTimestamp: Math.min(...timestamps)
            };
        });

        return groups.sort((a, b) => {
            return sortOrder === 'desc'
                ? b.latestTimestamp - a.latestTimestamp
                : a.earliestTimestamp - b.earliestTimestamp;
        });
    }, [filteredInterviews, sortOrder]);

    const effectiveSelectedGroupKey = useMemo(() => {
        if (groupedInsights.length === 0) return null;
        if (selectedGroupKey && groupedInsights.some(g => g.key === selectedGroupKey)) {
            return selectedGroupKey;
        }
        return groupedInsights[0].key;
    }, [groupedInsights, selectedGroupKey]);

    const selectedGroupIndex = useMemo(
        () => groupedInsights.findIndex(g => g.key === effectiveSelectedGroupKey),
        [groupedInsights, effectiveSelectedGroupKey]
    );

    const selectedGroup = selectedGroupIndex >= 0 ? groupedInsights[selectedGroupIndex] : null;
    const canStepPrev = selectedGroupIndex > 0;
    const canStepNext = selectedGroupIndex >= 0 && selectedGroupIndex < groupedInsights.length - 1;

    const handleSelectGroup = (key) => {
        setSelectedGroupKey(key);
        setIsMobileSheetOpen(false);
    };

    const stepCompany = (delta) => {
        if (groupedInsights.length === 0) return;
        const nextIdx = selectedGroupIndex + delta;
        if (nextIdx >= 0 && nextIdx < groupedInsights.length) {
            setSelectedGroupKey(groupedInsights[nextIdx].key);
        }
    };

    const openMobileSheet = (focusSearch = false) => {
        setIsMobileSheetOpen(true);
        if (focusSearch) {
            window.requestAnimationFrame(() => {
                mobileSearchInputRef.current?.focus();
            });
        }
    };

    useEffect(() => {
        if (!isMobileSheetOpen) return undefined;
        const handleEsc = (e) => {
            if (e.key === 'Escape') setIsMobileSheetOpen(false);
        };
        window.addEventListener('keydown', handleEsc);
        return () => window.removeEventListener('keydown', handleEsc);
    }, [isMobileSheetOpen]);

    const handleRailKeyDown = (e, index) => {
        if (e.key === 'ArrowDown' && index < groupedInsights.length - 1) {
            e.preventDefault();
            const nextKey = groupedInsights[index + 1].key;
            setSelectedGroupKey(nextKey);
            document.getElementById(`insights-rail-item-${nextKey}`)?.focus();
        } else if (e.key === 'ArrowUp' && index > 0) {
            e.preventDefault();
            const prevKey = groupedInsights[index - 1].key;
            setSelectedGroupKey(prevKey);
            document.getElementById(`insights-rail-item-${prevKey}`)?.focus();
        }
    };

    const concatenatedFeed = useMemo(() => {
        if (viewMode !== 'keep' && viewMode !== 'improve') {
            return { sections: [], totalPoints: 0 };
        }
        const sections = [];
        let totalPoints = 0;

        sortedInterviews.forEach((int) => {
            const rawPoints = viewMode === 'keep' ? int.keep : int.improve;
            const points = Array.isArray(rawPoints) ? rawPoints.filter(Boolean) : [];
            if (points.length === 0) return;

            const linkedApp = int.application_id != null ? appById.get(Number(int.application_id)) : null;
            const companyLabel = int.company || linkedApp?.COMPANY || 'Untitled Company';
            const groupKey = int.application_id != null ? `app-${Number(int.application_id)}` : `single-${int.id}`;
            totalPoints += points.length;
            sections.push({
                id: int.id,
                groupKey,
                company: companyLabel,
                role: linkedApp?.ROLE_ID || '',
                stage: int.stage || '',
                date: int.date || '',
                decision: int.decision || null,
                points,
            });
        });

        return { sections, totalPoints };
    }, [sortedInterviews, viewMode, appById]);

    const handleJumpToInterview = (section) => {
        setViewMode('all');
        setSelectedGroupKey(section.groupKey);
        if (section.groupKey.startsWith('app-')) {
            setActiveRoundByGroup(prev => ({ ...prev, [section.groupKey]: section.id }));
        }
        setHighlightedInsightId(section.id);
    };

    const allFlashcards = useMemo(() => {
        const cards = [];
        sortedInterviews.forEach(int => {
            if (viewMode === 'all' || viewMode === 'keep') {
                (Array.isArray(int.keep) ? int.keep : []).forEach(pt => {
                    cards.push({
                        type: 'keep',
                        text: pt,
                        company: int.company,
                        stage: int.stage,
                        decision: int.decision,
                        date: int.date
                    });
                });
            }
            if (viewMode === 'all' || viewMode === 'improve') {
                (Array.isArray(int.improve) ? int.improve : []).forEach(pt => {
                    cards.push({
                        type: 'improve',
                        text: pt,
                        company: int.company,
                        stage: int.stage,
                        decision: int.decision,
                        date: int.date
                    });
                });
            }
        });
        return cards;
    }, [sortedInterviews, viewMode]);

    const handleSubmit = async (e) => {
        e.preventDefault();
        const errors = {};
        const companyCheck = validateEntityName(formData.company, {
            label: 'Company Name',
            required: true,
            minLen: 2,
            maxLen: 120,
        });
        if (!companyCheck.valid) errors.company = companyCheck.error;

        if (!String(formData.date || '').trim()) {
            errors.date = 'Interview date is required.';
        }

        const stageCheck = validateEntityName(formData.stage, {
            label: 'Interview Round / Stage',
            required: false,
            minLen: 2,
            maxLen: 100,
        });
        if (!stageCheck.valid) errors.stage = stageCheck.error;

        const keepCheck = validateInsightLines(formData.keep, { label: 'Keep' });
        if (!keepCheck.valid) errors.keep = keepCheck.error;

        const improveCheck = validateInsightLines(formData.improve, { label: 'Improve' });
        if (!improveCheck.valid) errors.improve = improveCheck.error;

        if (!errors.keep && !errors.improve && keepCheck.lines.length === 0 && improveCheck.lines.length === 0) {
            errors.points = 'Please add at least one valid point in Keep or Improve.';
        }

        if (Object.keys(errors).length > 0) {
            setFormErrors(errors);
            addToast?.(Object.values(errors)[0], 'warn');
            return;
        }

        const payload = {
            ...formData,
            company: companyCheck.value,
            stage: stageCheck.value || null,
            decision: formData.decision === 'passed' || formData.decision === 'failed' ? formData.decision : null,
            keep: keepCheck.lines.join('\n'),
            improve: improveCheck.lines.join('\n'),
            application_id: formData.application_id ? Number(formData.application_id) : null
        };
        try {
            let savedRecord = null;
            if (editingId) {
                savedRecord = await updateInterview(editingId, payload);
            } else {
                savedRecord = await addInterview(payload);
            }
            const nextKey = payload.application_id
                ? `app-${payload.application_id}`
                : (savedRecord?.id ? `single-${savedRecord.id}` : null);
            if (nextKey) {
                setSelectedGroupKey(nextKey);
                if (payload.application_id && savedRecord?.id) {
                    setActiveRoundByGroup(prev => ({ ...prev, [nextKey]: savedRecord.id }));
                }
            }
            setFormErrors({});
            setFormData(EMPTY_FORM);
            setShowModal(false);
            setEditingId(null);
        } catch (err) {
            addToast(extractApiValidationError(err, 'Failed to save interview insight.'), 'error');
        }
    };

    const handleEdit = (int) => {
        setFormErrors({});
        setFormData({
            company: int.company || '',
            stage: int.stage || '',
            date: int.date ? toDateStringInTimezone(int.date, settings?.timezone) : '',
            decision: int.decision === 'passed' || int.decision === 'failed' ? int.decision : null,
            keep: Array.isArray(int.keep) ? int.keep.join('\n') : '',
            improve: Array.isArray(int.improve) ? int.improve.join('\n') : '',
            application_id: int.application_id ? Number(int.application_id) : null
        });
        setEditingId(int.id);
        setShowModal(true);
    };

    const handleQuickDecision = (int, nextDecision) => {
        updateInterview(int.id, { decision: nextDecision });
    };

    const handleAddRoundForGroup = (group, linkedApp) => {
        setFormData({
            ...EMPTY_FORM,
            company: linkedApp?.COMPANY || group.company || '',
            date: getTodayInTimezone(settings?.timezone),
            application_id: group.applicationId
        });
        setEditingId(null);
        setShowModal(true);
    };

    const handleSelectApplication = (app) => {
        setFormData(prev => ({
            ...prev,
            application_id: Number(app.id),
            company: prev.company.trim() ? prev.company : (app.COMPANY || '')
        }));
    };

    const handleUnlinkApplication = () => {
        setFormData(prev => ({ ...prev, application_id: null }));
    };

    const handleDelete = async (id) => {
        if ((await confirm("Are you sure you want to delete this interview insight?"))) {
            try {
                await deleteInterview(id);
            } catch {
                // Error toast is already surfaced by useInterviews delete mutation onError
            }
        }
    };

    const startFlashcards = () => {
        if (allFlashcards.length === 0) {
            addToast("No insights available for flashcards.", 'info');
            return;
        }
        setFlashcardIndex(0);
        setShowFlashcards(true);
    };

    const nextFlashcard = () => {
        setFlashcardIndex(prev => (prev + 1) % allFlashcards.length);
    };

    const prevFlashcard = () => {
        setFlashcardIndex(prev => (prev - 1 + allFlashcards.length) % allFlashcards.length);
    };

    const [touchStartX, setTouchStartX] = useState(null);

    useEffect(() => {
        if (!showFlashcards) return;
        const handleKeyDown = (e) => {
            if (e.key === 'ArrowRight') setFlashcardIndex(prev => (prev + 1) % allFlashcards.length);
            if (e.key === 'ArrowLeft') setFlashcardIndex(prev => (prev - 1 + allFlashcards.length) % allFlashcards.length);
            if (e.key === 'Escape') setShowFlashcards(false);
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [showFlashcards, allFlashcards.length]);

    const handleTouchStart = (e) => {
        setTouchStartX(e.targetTouches[0].clientX);
    };

    const handleTouchEnd = (e) => {
        if (touchStartX === null) return;
        const touchEndX = e.changedTouches[0].clientX;
        const diffX = touchStartX - touchEndX;

        if (diffX > 50) {
            nextFlashcard();
        } else if (diffX < -50) {
            prevFlashcard();
        }
        setTouchStartX(null);
    };

    const renderInsightBody = (int) => {
        const keepPoints = Array.isArray(int.keep) ? int.keep : [];
        const improvePoints = Array.isArray(int.improve) ? int.improve : [];
        const isSingleCol = viewMode !== 'all';

        return (
            <div className={`insight-body${isSingleCol ? ' insight-body--single' : ''}`}>
                {(viewMode === 'all' || viewMode === 'keep') && (
                    <section className="insight-panel insight-panel--keep" aria-label="Keep doing points">
                        <div className="insight-panel__header">
                            <span className="insight-panel__title">
                                <span className="insight-panel__dot insight-panel__dot--keep" aria-hidden="true" />
                                Keep Doing
                            </span>
                            <span className="insight-panel__count">{keepPoints.length}</span>
                        </div>
                        {keepPoints.length === 0 ? (
                            <p className="insight-panel__empty">No strengths logged for this round.</p>
                        ) : (
                            <ul className="insight-panel__list">
                                {keepPoints.map((pt, i) => {
                                    const ptDir = getTextDirection(pt);
                                    return (
                                        <li
                                            key={i}
                                            dir={ptDir}
                                            className="insight-panel__item insight-panel__item--keep"
                                            style={{ textAlign: ptDir === 'rtl' ? 'right' : 'left' }}
                                        >
                                            <span className="insight-panel__bullet" aria-hidden="true" />
                                            <span className="insight-panel__text">{pt}</span>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </section>
                )}
                {(viewMode === 'all' || viewMode === 'improve') && (
                    <section className="insight-panel insight-panel--improve" aria-label="To improve points">
                        <div className="insight-panel__header">
                            <span className="insight-panel__title">
                                <span className="insight-panel__dot insight-panel__dot--improve" aria-hidden="true" />
                                To Improve
                            </span>
                            <span className="insight-panel__count">{improvePoints.length}</span>
                        </div>
                        {improvePoints.length === 0 ? (
                            <p className="insight-panel__empty">No improvement points logged for this round.</p>
                        ) : (
                            <ul className="insight-panel__list">
                                {improvePoints.map((pt, i) => {
                                    const ptDir = getTextDirection(pt);
                                    return (
                                        <li
                                            key={i}
                                            dir={ptDir}
                                            className="insight-panel__item insight-panel__item--improve"
                                            style={{ textAlign: ptDir === 'rtl' ? 'right' : 'left' }}
                                        >
                                            <span className="insight-panel__bullet" aria-hidden="true" />
                                            <span className="insight-panel__text">{pt}</span>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </section>
                )}
            </div>
        );
    };

    const renderDatePill = (date) => {
        if (!date) return null;
        return (
            <span className="insight-card__date-pill">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
                    <line x1="16" y1="2" x2="16" y2="6"></line>
                    <line x1="8" y1="2" x2="8" y2="6"></line>
                    <line x1="3" y1="10" x2="21" y2="10"></line>
                </svg>
                {formatDate(date, settings?.timezone) || new Date(date).toLocaleDateString()}
            </span>
        );
    };

    const renderDecisionControl = (int) => (
        <>
            <DecisionBadge decision={int.decision} />
            {!int.decision && (
                <span className="insight-decision-quick">
                    <button
                        type="button"
                        className="insight-decision-quick__btn insight-decision-quick__btn--pass"
                        onClick={() => handleQuickDecision(int, 'passed')}
                        aria-label="Mark as Passed"
                        title="Mark round as Passed"
                    >
                        ✓ Pass
                    </button>
                    <button
                        type="button"
                        className="insight-decision-quick__btn insight-decision-quick__btn--fail"
                        onClick={() => handleQuickDecision(int, 'failed')}
                        aria-label="Mark as Failed"
                        title="Mark round as Failed"
                    >
                        ✕ Fail
                    </button>
                </span>
            )}
        </>
    );

    return (
        <div className="section page-shell" id="sec-interview-insights">
            <div className="page-topbar-shell insights-header-shell">
                <div className="page-topbar insights-header">
                    <div className="page-topbar__heading desktop-only">
                        <h2 className="section-title">Interview Insights</h2>
                    </div>
                    <div className="page-topbar__actions insights-actions">
                    <button
                        type="button"
                        data-tour="interview-ai-btn"
                        className={`btn btn-secondary insights-action-btn${lockOuterAiButton ? ' insights-action-btn--locked' : ''}`}
                        aria-disabled={lockOuterAiButton || undefined}
                        onClick={handleOpenAiModal}
                        title={lockOuterAiButton ? (interviewAi.blockReason || 'Configure an AI API key in Settings to unlock AI Insights') : 'AI Analysis'}
                    >
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
                        </svg>
                        <span>AI Insights</span>
                        {lockOuterAiButton && (
                            <SetupGateIndicator
                                type={isInvalidOnly ? 'invalid' : 'ai'}
                                size={12}
                                placement="bottom"
                                tooltip={interviewAi.blockReason || 'Add an AI API key in Settings → AI Integration to unlock AI Interview Insights.'}
                                ariaLabel={isInvalidOnly ? 'AI Insights requires a valid AI API key' : 'AI Insights requires an AI API key'}
                            />
                        )}
                    </button>
                    <button type="button" data-tour="interview-flashcards-btn" className="btn btn-secondary insights-action-btn" onClick={startFlashcards}>
                        Flashcards
                    </button>
                    <button
                        type="button"
                        data-tour="interview-add-btn"
                        className="btn btn-primary insights-action-btn insights-action-btn--primary"
                        onClick={() => {
                            setFormData({
                                ...EMPTY_FORM,
                                date: getTodayInTimezone(settings?.timezone),
                            });
                            setEditingId(null);
                            setShowModal(true);
                        }}
                    >
                        + Add Insights
                    </button>
                </div>
                </div>
            </div>

            <div className="insights-toolbar">
                <div className="insights-search-wrap" data-tour="interview-search">
                    <span className="insights-search-icon" aria-hidden="true">
                        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16">
                            <path d="M11.742 10.344a6.5 6.5 0 1 0-1.397 1.398h-.001c.03.04.062.078.098.115l3.85 3.85a1 1 0 0 0 1.415-1.414l-3.85-3.85a1.007 1.007 0 0 0-.115-.1zM12 6.5a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0z" />
                        </svg>
                    </span>
                    <input
                        type="text"
                        className="insights-search-input"
                        placeholder="Search company, role, or stage..."
                        aria-label="Search interview insights"
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                    />
                    {searchTerm && (
                        <button
                            type="button"
                            className="insights-search-clear"
                            aria-label="Clear search"
                            onClick={() => setSearchTerm('')}
                        >
                            ✕
                        </button>
                    )}
                </div>

                <div className="insights-toolbar__filters" data-tour="interview-filters">
                    <div className="insights-segmented insights-segmented--outcome" role="group" aria-label="Filter by decision">
                        <button
                            type="button"
                            className={`insights-seg-btn${decisionFilter === 'all' ? ' is-active' : ''}`}
                            onClick={() => setDecisionFilter('all')}
                        >
                            All<span className="insights-label-ext"> Outcomes</span>
                        </button>
                        <button
                            type="button"
                            className={`insights-seg-btn${decisionFilter === 'passed' ? ' is-active' : ''}`}
                            onClick={() => setDecisionFilter('passed')}
                        >
                            Passed
                        </button>
                        <button
                            type="button"
                            className={`insights-seg-btn${decisionFilter === 'failed' ? ' is-active' : ''}`}
                            onClick={() => setDecisionFilter('failed')}
                        >
                            Failed
                        </button>
                        <button
                            type="button"
                            className={`insights-seg-btn${decisionFilter === 'pending' ? ' is-active' : ''}`}
                            onClick={() => setDecisionFilter('pending')}
                        >
                            Pending
                        </button>
                    </div>

                    <div className="insights-segmented insights-segmented--view" role="group" aria-label="Filter detail view">
                        <button
                            type="button"
                            className={`insights-seg-btn${viewMode === 'all' ? ' is-active' : ''}`}
                            onClick={() => setViewMode('all')}
                        >
                            By Interview
                        </button>
                        <button
                            type="button"
                            className={`insights-seg-btn${viewMode === 'keep' ? ' is-active' : ''}`}
                            onClick={() => setViewMode('keep')}
                        >
                            All Keep
                        </button>
                        <button
                            type="button"
                            className={`insights-seg-btn${viewMode === 'improve' ? ' is-active' : ''}`}
                            onClick={() => setViewMode('improve')}
                        >
                            All Improve
                        </button>
                    </div>

                    <button
                        type="button"
                        className="insights-sort-btn"
                        onClick={() => setSortOrder(prev => prev === 'desc' ? 'asc' : 'desc')}
                        aria-label={sortOrder === 'desc' ? 'Sorted newest first, switch to oldest first' : 'Sorted oldest first, switch to newest first'}
                        title={sortOrder === 'desc' ? 'Showing Newest First' : 'Showing Oldest First'}
                    >
                        {sortOrder === 'desc' ? '↓ Newest' : '↑ Oldest'}
                    </button>
                </div>
            </div>

            {/* Mobile Neutral Browse Bar + 1-Tap [All | Keep | Improve] Strip (<= 820px) */}
            {!loading && interviews.length > 0 && (
                <div className="insights-mobile-bar-wrap">
                    {viewMode === 'all' ? (
                        <>
                            <div className="insights-mobile-bar">
                                <button
                                    type="button"
                                    className="insights-mobile-switcher"
                                    aria-label="Switch company"
                                    aria-expanded={isMobileSheetOpen}
                                    onClick={() => openMobileSheet(false)}
                                >
                                    <svg className="insights-mobile-switcher__menu" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                        <line x1="3" y1="6" x2="21" y2="6" />
                                        <line x1="3" y1="12" x2="21" y2="12" />
                                        <line x1="3" y1="18" x2="21" y2="18" />
                                    </svg>
                                    <span className="insights-mobile-switcher__name" aria-hidden="true">
                                        {hasActiveFilters ? 'Filtered' : 'Interviews'}
                                    </span>
                                    {groupedInsights.length > 0 ? (
                                        <span className="insights-mobile-switcher__pos" aria-hidden="true">
                                            {selectedGroupIndex + 1} / {groupedInsights.length}
                                        </span>
                                    ) : (
                                        <span className="insights-mobile-switcher__pos" aria-hidden="true">0</span>
                                    )}
                                    <span className="insights-mobile-switcher__chev" aria-hidden="true">›</span>
                                </button>

                                <div className="insights-mobile-stepper" role="group" aria-label="Step between companies">
                                    <button
                                        type="button"
                                        className="insights-mobile-step-btn"
                                        aria-label="Previous company"
                                        disabled={!canStepPrev}
                                        onClick={() => stepCompany(-1)}
                                    >
                                        ‹
                                    </button>
                                    <button
                                        type="button"
                                        className="insights-mobile-step-btn"
                                        aria-label="Next company"
                                        disabled={!canStepNext}
                                        onClick={() => stepCompany(1)}
                                    >
                                        ›
                                    </button>
                                </div>

                                <button
                                    type="button"
                                    className={`insights-mobile-filter-btn${activeMobileFilterCount > 0 ? ' is-filtered' : ''}`}
                                    aria-label="Search and filter interviews"
                                    onClick={() => openMobileSheet(true)}
                                >
                                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                        <circle cx="11" cy="11" r="7" />
                                        <line x1="21" y1="21" x2="16.65" y2="16.65" />
                                    </svg>
                                    {activeMobileFilterCount > 0 && (
                                        <span className="insights-mobile-filter-badge">{activeMobileFilterCount}</span>
                                    )}
                                </button>
                            </div>

                            <div className="insights-mobile-view-row">
                                <div className="insights-segmented insights-segmented--mobile-view" role="group" aria-label="Mobile view mode">
                                    <button
                                        type="button"
                                        aria-label="Show interview dossiers"
                                        className={`insights-seg-btn${viewMode === 'all' ? ' is-active' : ''}`}
                                        onClick={() => setViewMode('all')}
                                    >
                                        By Interview
                                    </button>
                                    <button
                                        type="button"
                                        aria-label="Show all keep points"
                                        className={`insights-seg-btn${viewMode === 'keep' ? ' is-active' : ''}`}
                                        onClick={() => setViewMode('keep')}
                                    >
                                        All Keep
                                    </button>
                                    <button
                                        type="button"
                                        aria-label="Show all improve points"
                                        className={`insights-seg-btn${viewMode === 'improve' ? ' is-active' : ''}`}
                                        onClick={() => setViewMode('improve')}
                                    >
                                        All Improve
                                    </button>
                                </div>
                            </div>
                        </>
                    ) : (
                        <div className="insights-mobile-bar">
                            <div className="insights-segmented insights-segmented--mobile-view insights-segmented--mobile-flex" role="group" aria-label="Mobile view mode">
                                <button
                                    type="button"
                                    aria-label="Show interview dossiers"
                                    className={`insights-seg-btn${viewMode === 'all' ? ' is-active' : ''}`}
                                    onClick={() => setViewMode('all')}
                                >
                                    By Interview
                                </button>
                                <button
                                    type="button"
                                    aria-label="Show all keep points"
                                    className={`insights-seg-btn${viewMode === 'keep' ? ' is-active' : ''}`}
                                    onClick={() => setViewMode('keep')}
                                >
                                    All Keep
                                </button>
                                <button
                                    type="button"
                                    aria-label="Show all improve points"
                                    className={`insights-seg-btn${viewMode === 'improve' ? ' is-active' : ''}`}
                                    onClick={() => setViewMode('improve')}
                                >
                                    All Improve
                                </button>
                            </div>

                            <button
                                type="button"
                                className={`insights-mobile-filter-btn${activeMobileFilterCount > 0 ? ' is-filtered' : ''}`}
                                aria-label="Search and filter interviews"
                                onClick={() => openMobileSheet(true)}
                            >
                                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                    <circle cx="11" cy="11" r="7" />
                                    <line x1="21" y1="21" x2="16.65" y2="16.65" />
                                </svg>
                                {activeMobileFilterCount > 0 && (
                                    <span className="insights-mobile-filter-badge">{activeMobileFilterCount}</span>
                                )}
                            </button>
                        </div>
                    )}

                    {activeMobileFilterCount > 0 && (
                        <div className="insights-mobile-active-filters">
                            <span className="insights-mobile-active-filters__text">
                                {[
                                    searchTerm.trim() ? `"${searchTerm.trim()}"` : null,
                                    decisionFilter !== 'all' ? formatDecisionLabel(decisionFilter) : null,
                                ].filter(Boolean).join(' · ')}
                            </span>
                            <button
                                type="button"
                                className="insights-mobile-active-filters__clear"
                                aria-label="Clear active filters"
                                onClick={resetAllMobileFilters}
                            >
                                Clear ✕
                            </button>
                        </div>
                    )}
                </div>
            )}

            {/* Master-Detail Interview Dossier Workspace */}
            <div className="insights-stage" data-tour="interview-workspace">
                {loading ? (
                    <div className="insights-empty-wrap">
                        <div className="card section-inline-loader">
                            <InlineSpinner size="md" label="Loading interview insights" />
                            <span>Loading interview insights…</span>
                        </div>
                    </div>
                ) : interviews.length === 0 ? (
                    <div className="insights-empty-wrap">
                        <EmptyStateGuide
                            guideId="interview"
                            icon={<TargetIcon size={22} />}
                            title="Capture insights after every interview round"
                            description="Log what went well (Keep) and what to improve after each HR, technical, or hiring-manager round. You can review them as flashcards or run AI pattern analysis."
                            primaryAction={{
                                label: '+ Add First Insight',
                                onClick: () => {
                                    setFormData({
                                        ...EMPTY_FORM,
                                        date: getTodayInTimezone(settings?.timezone),
                                    });
                                    setEditingId(null);
                                    setShowModal(true);
                                },
                            }}
                            tourId="interview"
                        />
                    </div>
                ) : groupedInsights.length === 0 ? (
                    <div className="insights-empty-wrap">
                        <div className="insights-empty-card">
                            <p className="insights-empty-card__title">No matching interview insights</p>
                            <p className="insights-empty-card__desc">
                                {searchTerm.trim()
                                    ? `No companies, roles, or stages match "${searchTerm.trim()}".`
                                    : 'No interview insights match the selected outcome filter.'}
                            </p>
                            {hasActiveFilters && (
                                <button type="button" className="btn btn-sm" onClick={resetFilters}>
                                    Reset filters
                                </button>
                            )}
                        </div>
                    </div>
                ) : viewMode !== 'all' ? (
                    <div className="insights-feed-wrap">
                        <section
                            className={`insight-panel insights-feed-panel insight-panel--${viewMode}`}
                            aria-label={viewMode === 'keep' ? 'All keep doing points' : 'All to improve points'}
                        >
                            <div className="insight-panel__header insights-feed-panel__header">
                                <span className="insight-panel__title">
                                    <span className={`insight-panel__dot insight-panel__dot--${viewMode}`} aria-hidden="true" />
                                    {viewMode === 'keep' ? 'All Keep Doing' : 'All To Improve'}
                                </span>
                                <span className="insights-feed-panel__stats">
                                    <span className="insight-panel__count">
                                        {concatenatedFeed.totalPoints} {concatenatedFeed.totalPoints === 1 ? 'point' : 'points'}
                                    </span>
                                    <span className="insights-feed-panel__rounds">
                                        {concatenatedFeed.sections.length} {concatenatedFeed.sections.length === 1 ? 'interview' : 'interviews'}
                                    </span>
                                </span>
                            </div>

                            <div className="insights-feed-panel__body">
                                {concatenatedFeed.sections.length === 0 ? (
                                    <p className="insight-panel__empty">
                                        {viewMode === 'keep'
                                            ? 'No Keep Doing points found for the current filters.'
                                            : 'No To Improve points found for the current filters.'}
                                    </p>
                                ) : (
                                    concatenatedFeed.sections.map((section) => {
                                        const dateLabel = section.date
                                            ? (formatDate(section.date, settings?.timezone) || new Date(section.date).toLocaleDateString())
                                            : '';
                                        return (
                                            <div key={section.id} className="insights-feed-group">
                                                <button
                                                    type="button"
                                                    className="insights-feed-group__divider"
                                                    onClick={() => handleJumpToInterview(section)}
                                                    title={`Open ${section.company}${section.stage ? ` — ${section.stage}` : ''} details`}
                                                >
                                                    <span className="insights-feed-group__company" dir={getTextDirection(section.company)}>
                                                        {section.company}
                                                    </span>
                                                    {section.stage && (
                                                        <span className="insights-feed-group__meta">· {section.stage}</span>
                                                    )}
                                                    {dateLabel && (
                                                        <span className="insights-feed-group__date">{dateLabel}</span>
                                                    )}
                                                    {section.decision && (
                                                        <span className={`insights-dot-stat insights-dot-stat--${section.decision}`}>
                                                            {section.decision === 'passed' ? '✓ Passed' : '✕ Failed'}
                                                        </span>
                                                    )}
                                                    <span className="insights-feed-group__jump" aria-hidden="true">↗</span>
                                                </button>
                                                <ul className="insight-panel__list">
                                                    {section.points.map((pt, i) => {
                                                        const ptDir = getTextDirection(pt);
                                                        return (
                                                            <li
                                                                key={i}
                                                                dir={ptDir}
                                                                className={`insight-panel__item insight-panel__item--${viewMode}`}
                                                                style={{ textAlign: ptDir === 'rtl' ? 'right' : 'left' }}
                                                            >
                                                                <span className="insight-panel__bullet" aria-hidden="true" />
                                                                <span className="insight-panel__text">{pt}</span>
                                                            </li>
                                                        );
                                                    })}
                                                </ul>
                                            </div>
                                        );
                                    })
                                )}
                            </div>
                        </section>
                    </div>
                ) : (
                    <div className="insights-workspace">
                        {/* Left Pane: Scannable Company Directory Rail */}
                        <aside className="insights-rail" aria-label="Interview companies">
                            <div className="insights-rail__header">
                                <span className="insights-rail__count">
                                    {hasActiveFilters
                                        ? `Showing ${groupedInsights.length} of ${totalCompanyGroupsCount}`
                                        : `${groupedInsights.length} ${groupedInsights.length === 1 ? 'company' : 'companies'}`}
                                </span>
                                {hasActiveFilters && (
                                    <button type="button" className="insights-rail__reset" onClick={resetFilters}>
                                        Reset
                                    </button>
                                )}
                            </div>

                            <div className="insights-rail__list">
                                {groupedInsights.map((group, idx) => {
                                    const linkedApp = group.applicationId != null ? appById.get(group.applicationId) : null;
                                    const companyLabel = group.company || linkedApp?.COMPANY || 'Untitled Company';
                                    const isSelected = group.key === effectiveSelectedGroupKey;
                                    const latestRound = group.rounds[group.rounds.length - 1];
                                    const isMultiRound = group.rounds.length > 1;
                                    const passedCount = group.rounds.filter(r => r.decision === 'passed').length;
                                    const failedCount = group.rounds.filter(r => r.decision === 'failed').length;
                                    const keepCount = group.rounds.reduce((sum, r) => sum + (Array.isArray(r.keep) ? r.keep.length : 0), 0);
                                    const improveCount = group.rounds.reduce((sum, r) => sum + (Array.isArray(r.improve) ? r.improve.length : 0), 0);
                                    const subtitle = linkedApp?.ROLE_ID || latestRound?.stage || '';
                                    const dateLabel = latestRound?.date
                                        ? (formatDate(latestRound.date, settings?.timezone) || new Date(latestRound.date).toLocaleDateString())
                                        : '';
                                    const hue = getCompanyHue(companyLabel);

                                    return (
                                        <button
                                            key={group.key}
                                            id={`insights-rail-item-${group.key}`}
                                            type="button"
                                            className={`insights-rail-item${isSelected ? ' is-selected' : ''}`}
                                            aria-current={isSelected ? 'true' : undefined}
                                            onClick={() => handleSelectGroup(group.key)}
                                            onKeyDown={(e) => handleRailKeyDown(e, idx)}
                                        >
                                            <span
                                                className="insights-avatar insights-avatar--sm"
                                                style={{ '--avatar-hue': hue }}
                                                aria-hidden="true"
                                            >
                                                {getCompanyInitials(companyLabel)}
                                            </span>
                                            <span className="insights-rail-item__body">
                                                <span className="insights-rail-item__top">
                                                    <span className="insights-rail-item__company" dir={getTextDirection(companyLabel)}>
                                                        {companyLabel}
                                                    </span>
                                                    {dateLabel && (
                                                        <span className="insights-rail-item__date">{dateLabel}</span>
                                                    )}
                                                </span>
                                                {(subtitle || isMultiRound) && (
                                                    <span className="insights-rail-item__sub">
                                                        {subtitle && <span className="insights-rail-item__role">{subtitle}</span>}
                                                        {isMultiRound && (
                                                            <span className="insights-rail-item__rounds">
                                                                {group.rounds.length} rounds
                                                            </span>
                                                        )}
                                                    </span>
                                                )}
                                                <span className="insights-rail-item__meta">
                                                    {isMultiRound ? (
                                                        <>
                                                            {passedCount > 0 && (
                                                                <span className="insights-mini-pill insights-mini-pill--passed">
                                                                    ✓ {passedCount}
                                                                </span>
                                                            )}
                                                            {failedCount > 0 && (
                                                                <span className="insights-mini-pill insights-mini-pill--failed">
                                                                    ✕ {failedCount}
                                                                </span>
                                                            )}
                                                            {passedCount === 0 && failedCount === 0 && (
                                                                <span className="insights-mini-pill insights-mini-pill--pending">
                                                                    ○ Pending
                                                                </span>
                                                            )}
                                                        </>
                                                    ) : (
                                                        <span className={`insights-mini-pill insights-mini-pill--${latestRound?.decision || 'pending'}`}>
                                                            {latestRound?.decision === 'passed'
                                                                ? '✓ Passed'
                                                                : latestRound?.decision === 'failed'
                                                                    ? '✕ Failed'
                                                                    : '○ Pending'}
                                                        </span>
                                                    )}
                                                    <span className="insights-rail-item__counts">
                                                        {keepCount > 0 && <span className="insights-count-keep">+{keepCount}</span>}
                                                        {improveCount > 0 && <span className="insights-count-improve">!{improveCount}</span>}
                                                    </span>
                                                </span>
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>
                        </aside>

                        {/* Right Pane: Focused Editorial Interview Dossier */}
                        <div className="insights-detail-pane">
                            {selectedGroup && (() => {
                                const group = selectedGroup;
                                const linkedApp = group.applicationId != null ? appById.get(group.applicationId) : null;
                                const companyLabel = group.company || linkedApp?.COMPANY || 'Untitled Company';
                                const isMultiRound = group.rounds.length > 1;
                                const latestRound = group.rounds[group.rounds.length - 1];
                                const selectedKey = activeRoundByGroup[group.key];
                                const isAllRoundsView = isMultiRound && selectedKey === 'all';
                                const activeRound = isMultiRound
                                    ? (group.rounds.find(r => Number(r.id) === Number(selectedKey)) || latestRound)
                                    : group.rounds[0];

                                const isGroupHighlighted = highlightedInsightId != null &&
                                    group.rounds.some(r => Number(r.id) === Number(highlightedInsightId));
                                const cardDomId = isAllRoundsView
                                    ? `insight-group-${group.key}`
                                    : `insight-card-${activeRound.id}`;

                                const passedCount = group.rounds.filter(r => r.decision === 'passed').length;
                                const failedCount = group.rounds.filter(r => r.decision === 'failed').length;
                                const hue = getCompanyHue(companyLabel);

                                return (
                                    <>
                                        <div
                                            key={group.key}
                                            id={cardDomId}
                                            className={`card insight-card insight-dossier${isGroupHighlighted ? ' insight-card--highlighted' : ''}`}
                                        >
                                            <div className={`insight-card__header${isMultiRound ? ' insight-card__header--grouped' : ''}`}>
                                                <div className="insight-card__header-top">
                                                    <div className="insight-card__brand">
                                                        <span
                                                            className="insights-avatar insights-avatar--md"
                                                            style={{ '--avatar-hue': hue }}
                                                            aria-hidden="true"
                                                        >
                                                            {getCompanyInitials(companyLabel)}
                                                        </span>
                                                        <h3 className="insight-card__company" dir={getTextDirection(companyLabel)}>
                                                            {companyLabel}
                                                        </h3>
                                                        {isMultiRound && (
                                                            <div className="insight-card__summary-pills insight-card__summary-pills--desktop">
                                                                <span className="insight-rounds-count-pill">
                                                                    {group.rounds.length} Rounds
                                                                </span>
                                                                {passedCount > 0 && (
                                                                    <span className="insight-decision-badge insight-decision-badge--passed">
                                                                        ✓ {passedCount} Passed
                                                                    </span>
                                                                )}
                                                                {failedCount > 0 && (
                                                                    <span className="insight-decision-badge insight-decision-badge--failed">
                                                                        ✕ {failedCount} Failed
                                                                    </span>
                                                                )}
                                                            </div>
                                                        )}
                                                    </div>

                                                    <div className="insight-card__actions">
                                                        {group.applicationId != null && (
                                                            <button
                                                                type="button"
                                                                className="insight-card__btn-add-round"
                                                                onClick={() => handleAddRoundForGroup(group, linkedApp)}
                                                                title="Add another interview round for this application"
                                                            >
                                                                + Add Round
                                                            </button>
                                                        )}
                                                        {!isMultiRound && (
                                                            <>
                                                                <button className="insight-card__btn-edit" onClick={() => handleEdit(activeRound)} title="Edit">Edit</button>
                                                                <button className="insight-card__btn-delete" onClick={() => handleDelete(activeRound.id)} title="Delete">Delete</button>
                                                            </>
                                                        )}
                                                    </div>
                                                </div>

                                                <div className="insight-card__submeta">
                                                    {linkedApp && (
                                                        <button
                                                            type="button"
                                                            className="insight-linked-app-chip"
                                                            onClick={() => window.dispatchEvent(new CustomEvent('jobpilot:navigate', { detail: { tab: 'applications', appId: linkedApp.id } }))}
                                                            title={`Open linked application: ${linkedApp.COMPANY}${linkedApp.ROLE_ID ? ` - ${linkedApp.ROLE_ID}` : ''}`}
                                                        >
                                                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                                                <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                                                                <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                                                            </svg>
                                                            <span className="insight-linked-app-chip__label insight-linked-app-chip__label--full">
                                                                {linkedApp.COMPANY}{linkedApp.ROLE_ID ? ` — ${linkedApp.ROLE_ID}` : ''}
                                                            </span>
                                                            {linkedApp.ROLE_ID && (linkedApp.COMPANY || '').trim().toLowerCase() === companyLabel.trim().toLowerCase() && (
                                                                <span className="insight-linked-app-chip__label insight-linked-app-chip__label--role" aria-hidden="true">
                                                                    {linkedApp.ROLE_ID}
                                                                </span>
                                                            )}
                                                            {linkedApp.STATUS && (
                                                                <span className={`badge ${statusBadgeClass(linkedApp.STATUS)}`}>
                                                                    {linkedApp.STATUS}
                                                                </span>
                                                            )}
                                                        </button>
                                                    )}
                                                    {!isMultiRound && (
                                                        <div className="insight-card__single-meta">
                                                            {activeRound.stage && (
                                                                <span className="insight-stage-pill">{activeRound.stage}</span>
                                                            )}
                                                            {renderDatePill(activeRound.date)}
                                                            {renderDecisionControl(activeRound)}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>

                                            {isMultiRound ? (
                                                <>
                                                    <RoundsTabBar
                                                        company={companyLabel}
                                                        rounds={group.rounds}
                                                        activeRoundId={activeRound.id}
                                                        isAllRoundsView={isAllRoundsView}
                                                        timezone={settings?.timezone}
                                                        onSelectRound={(roundId) => setActiveRoundByGroup(prev => ({ ...prev, [group.key]: roundId }))}
                                                        onSelectAll={() => setActiveRoundByGroup(prev => ({ ...prev, [group.key]: 'all' }))}
                                                    />

                                                    {isAllRoundsView ? (
                                                        <div className="insight-rounds-stack">
                                                            {group.rounds.map((round, idx) => (
                                                                <div
                                                                    key={round.id}
                                                                    id={`insight-card-${round.id}`}
                                                                    className={`insight-round-panel insight-round-panel--stacked${Number(highlightedInsightId) === Number(round.id) ? ' insight-card--highlighted' : ''}`}
                                                                >
                                                                    <div className="insight-round-subheader">
                                                                        <div className="insight-round-subheader__meta">
                                                                            <span className="insight-stage-pill">{round.stage || `Round ${idx + 1}`}</span>
                                                                            {renderDatePill(round.date)}
                                                                            {renderDecisionControl(round)}
                                                                        </div>
                                                                        <div className="insight-card__actions">
                                                                            <button className="insight-card__btn-edit" onClick={() => handleEdit(round)} title="Edit">Edit</button>
                                                                            <button className="insight-card__btn-delete" onClick={() => handleDelete(round.id)} title="Delete">Delete</button>
                                                                        </div>
                                                                    </div>
                                                                    {renderInsightBody(round)}
                                                                </div>
                                                            ))}
                                                        </div>
                                                    ) : (
                                                        <div className="insight-round-panel">
                                                            <div className="insight-round-subheader insight-round-subheader--active-tab">
                                                                <div className="insight-round-subheader__meta">
                                                                    <span className="insight-stage-pill insight-stage-pill--desktop-only">
                                                                        {activeRound.stage || `Round ${group.rounds.findIndex(r => r.id === activeRound.id) + 1}`}
                                                                    </span>
                                                                    {renderDecisionControl(activeRound)}
                                                                    {renderDatePill(activeRound.date)}
                                                                </div>
                                                                <div className="insight-card__actions">
                                                                    <button className="insight-card__btn-edit" onClick={() => handleEdit(activeRound)} title="Edit">Edit</button>
                                                                    <button className="insight-card__btn-delete" onClick={() => handleDelete(activeRound.id)} title="Delete">Delete</button>
                                                                </div>
                                                            </div>
                                                            {renderInsightBody(activeRound)}
                                                        </div>
                                                    )}
                                                </>
                                            ) : (
                                                renderInsightBody(activeRound)
                                            )}
                                        </div>
                                    </>
                                );
                            })()}
                        </div>
                    </div>
                )}
            </div>

            {/* Mobile Left Slide-Over Companies Drawer */}
            {isMobileSheetOpen && (
                <ModalPortal>
                    <div
                        className="modal-overlay insights-drawer-overlay"
                        onClick={() => setIsMobileSheetOpen(false)}
                    >
                        <div
                            className="insights-drawer"
                            role="dialog"
                            aria-modal="true"
                            aria-label="Interviews and filters"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="insights-drawer__header">
                                <div className="insights-drawer__title-wrap">
                                    <h3 className="insights-drawer__title">
                                        Interviews
                                        <span className="insights-drawer__count">
                                            {groupedInsights.length}{hasActiveFilters ? `/${totalCompanyGroupsCount}` : ''}
                                        </span>
                                    </h3>
                                    {activeMobileFilterCount > 0 && (
                                        <button
                                            type="button"
                                            className="insights-rail__reset"
                                            onClick={resetAllMobileFilters}
                                        >
                                            Reset
                                        </button>
                                    )}
                                </div>
                                <button
                                    type="button"
                                    className="insights-drawer__close"
                                    aria-label="Close companies drawer"
                                    onClick={() => setIsMobileSheetOpen(false)}
                                >
                                    ✕
                                </button>
                            </div>

                            <div className="insights-drawer__controls">
                                <div className="insights-search-wrap insights-search-wrap--drawer">
                                    <span className="insights-search-icon" aria-hidden="true">
                                        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" fill="currentColor" viewBox="0 0 16 16">
                                            <path d="M11.742 10.344a6.5 6.5 0 1 0-1.397 1.398h-.001c.03.04.062.078.098.115l3.85 3.85a1 1 0 0 0 1.415-1.414l-3.85-3.85a1.007 1.007 0 0 0-.115-.1zM12 6.5a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0z" />
                                        </svg>
                                    </span>
                                    <input
                                        ref={mobileSearchInputRef}
                                        type="text"
                                        className="insights-search-input"
                                        placeholder="Search company, role, or stage..."
                                        aria-label="Search companies"
                                        value={searchTerm}
                                        onChange={(e) => setSearchTerm(e.target.value)}
                                    />
                                    {searchTerm && (
                                        <button
                                            type="button"
                                            className="insights-search-clear"
                                            aria-label="Clear drawer search"
                                            onClick={() => setSearchTerm('')}
                                        >
                                            ✕
                                        </button>
                                    )}
                                </div>

                                <div className="insights-drawer__filter-grid insights-drawer__filter-grid--compact">
                                    <select
                                        className="insights-drawer__select"
                                        aria-label="Filter outcome in drawer"
                                        value={decisionFilter}
                                        onChange={(e) => setDecisionFilter(e.target.value)}
                                    >
                                        <option value="all">All Outcomes</option>
                                        <option value="passed">Passed</option>
                                        <option value="failed">Failed</option>
                                        <option value="pending">Pending</option>
                                    </select>

                                    <button
                                        type="button"
                                        className="insights-drawer__sort-btn insights-drawer__sort-btn--labeled"
                                        aria-label={sortOrder === 'desc' ? 'Sorted newest first' : 'Sorted oldest first'}
                                        title={sortOrder === 'desc' ? 'Newest first' : 'Oldest first'}
                                        onClick={() => setSortOrder(prev => prev === 'desc' ? 'asc' : 'desc')}
                                    >
                                        {sortOrder === 'desc' ? '↓ Newest' : '↑ Oldest'}
                                    </button>
                                </div>
                            </div>

                            <div className="insights-drawer__list">
                                {groupedInsights.length === 0 ? (
                                    <div className="insights-drawer__empty">
                                        <p>No companies match the current filters.</p>
                                        {hasActiveFilters && (
                                            <button type="button" className="btn btn-sm" onClick={resetFilters}>
                                                Reset filters
                                            </button>
                                        )}
                                    </div>
                                ) : (
                                    groupedInsights.map((group) => {
                                        const linkedApp = group.applicationId != null ? appById.get(group.applicationId) : null;
                                        const companyLabel = group.company || linkedApp?.COMPANY || 'Untitled Company';
                                        const isSelected = group.key === effectiveSelectedGroupKey;
                                        const latestRound = group.rounds[group.rounds.length - 1];
                                        const isMultiRound = group.rounds.length > 1;
                                        const passedCount = group.rounds.filter(r => r.decision === 'passed').length;
                                        const failedCount = group.rounds.filter(r => r.decision === 'failed').length;
                                        const subtitle = linkedApp?.ROLE_ID || latestRound?.stage || '';
                                        const dateLabel = latestRound?.date
                                            ? (formatDate(latestRound.date, settings?.timezone) || new Date(latestRound.date).toLocaleDateString())
                                            : '';
                                        const hue = getCompanyHue(companyLabel);

                                        return (
                                            <button
                                                key={group.key}
                                                type="button"
                                                className={`insights-drawer-item${isSelected ? ' is-selected' : ''}`}
                                                aria-current={isSelected ? 'true' : undefined}
                                                onClick={() => handleSelectGroup(group.key)}
                                            >
                                                <span
                                                    className="insights-avatar insights-avatar--drawer"
                                                    style={{ '--avatar-hue': hue }}
                                                    aria-hidden="true"
                                                >
                                                    {getCompanyInitials(companyLabel)}
                                                </span>
                                                <span className="insights-drawer-item__body">
                                                    <span className="insights-drawer-item__row1">
                                                        <span className="insights-drawer-item__company" dir={getTextDirection(companyLabel)}>
                                                            {companyLabel}
                                                        </span>
                                                        {dateLabel && (
                                                            <span className="insights-drawer-item__date">{dateLabel}</span>
                                                        )}
                                                    </span>
                                                    <span className="insights-drawer-item__row2">
                                                        <span className="insights-drawer-item__sub">
                                                            {subtitle || (isMultiRound ? `${group.rounds.length} rounds` : 'Interview')}
                                                        </span>
                                                        <span className="insights-drawer-item__status">
                                                            {isMultiRound ? (
                                                                <>
                                                                    {passedCount > 0 && <span className="insights-dot-stat insights-dot-stat--passed">✓{passedCount}</span>}
                                                                    {failedCount > 0 && <span className="insights-dot-stat insights-dot-stat--failed">✕{failedCount}</span>}
                                                                    {passedCount === 0 && failedCount === 0 && <span className="insights-dot-stat insights-dot-stat--pending">Pending</span>}
                                                                </>
                                                            ) : (
                                                                <span className={`insights-dot-stat insights-dot-stat--${latestRound?.decision || 'pending'}`}>
                                                                    {latestRound?.decision === 'passed'
                                                                        ? 'Passed'
                                                                        : latestRound?.decision === 'failed'
                                                                            ? 'Failed'
                                                                            : 'Pending'}
                                                                </span>
                                                            )}
                                                        </span>
                                                    </span>
                                                </span>
                                            </button>
                                        );
                                    })
                                )}
                            </div>
                        </div>
                    </div>
                </ModalPortal>
            )}

            {/* Flashcards Overlay */}
            {showFlashcards && allFlashcards[flashcardIndex] && (
                <ModalPortal>
                    <div
                        className="flashcards-overlay"
                        role="dialog"
                        aria-modal="true"
                        aria-label="Interview Insights Flashcards"
                        onClick={(e) => {
                            if (e.target === e.currentTarget) setShowFlashcards(false);
                        }}
                        onTouchStart={handleTouchStart}
                        onTouchEnd={handleTouchEnd}
                    >
                        <div className="flashcards-header">
                            <div className="flashcards-header__left">
                                <h2 className="flashcards-header__title">Interview Insights</h2>
                                <span className="flashcards-counter">
                                    Flashcards ({flashcardIndex + 1} / {allFlashcards.length})
                                </span>
                            </div>
                            <button
                                type="button"
                                className="flashcards-close-btn"
                                aria-label="Close flashcards"
                                onClick={() => setShowFlashcards(false)}
                            >
                                <span aria-hidden="true">✕</span>
                                <span>Close</span>
                            </button>
                        </div>

                        <div
                            className="flashcards-stage"
                            onClick={(e) => {
                                if (e.target === e.currentTarget) setShowFlashcards(false);
                            }}
                        >
                            <button
                                type="button"
                                className="flashcards-nav-btn"
                                aria-label="Previous flashcard"
                                onClick={prevFlashcard}
                            >
                                ❮
                            </button>

                            {(() => {
                                const currentCard = allFlashcards[flashcardIndex];
                                const isLongText = String(currentCard.text || '').length > 220;
                                return (
                                    <div className={`card flashcards-card flashcards-card--${currentCard.type}`}>
                                        <div className="flashcards-card__badge">
                                            {currentCard.type === 'keep' ? 'Keep Doing' : 'To Improve'}
                                        </div>
                                        <div className="flashcards-card__body custom-scrollbar">
                                            <h3
                                                dir="auto"
                                                className={`flashcards-card__text${isLongText ? ' flashcards-card__text--long' : ''}`}
                                            >
                                                &ldquo;{currentCard.text}&rdquo;
                                            </h3>
                                        </div>
                                        <div className="flashcards-card__footer">
                                            <span>
                                                {currentCard.company}
                                                {currentCard.stage ? ` • ${currentCard.stage}` : ''}
                                                {' • '}
                                                {currentCard.date ? formatDate(currentCard.date, settings?.timezone) : 'No date'}
                                            </span>
                                            {currentCard.decision && (
                                                <DecisionBadge decision={currentCard.decision} />
                                            )}
                                        </div>
                                    </div>
                                );
                            })()}

                            <button
                                type="button"
                                className="flashcards-nav-btn"
                                aria-label="Next flashcard"
                                onClick={nextFlashcard}
                            >
                                ❯
                            </button>
                        </div>

                        <div className="flashcards-mobile-nav">
                            <button type="button" className="flashcards-mobile-nav__btn" onClick={prevFlashcard}>
                                ❮ Previous
                            </button>
                            <button type="button" className="flashcards-mobile-nav__btn" onClick={nextFlashcard}>
                                Next ❯
                            </button>
                        </div>
                    </div>
                </ModalPortal>
            )}

            {/* Modal for Creating/Editing Insight */}
            {showModal && (
                <ModalPortal>
                    <div className="modal-overlay" onClick={() => { setFormErrors({}); setShowModal(false); }}>
                        <div className="modal modal--wide" onClick={(e) => e.stopPropagation()}>
                            <div className="modal-header">
                                <h2>{editingId ? 'Edit Interview Insight' : 'New Interview Insight'}</h2>
                                <button className="modal-close" onClick={() => { setFormErrors({}); setShowModal(false); }}>✕</button>
                            </div>
                            <form onSubmit={handleSubmit} noValidate>
                                <div className="modal-body">
                                    <div className="modal-grid-2">
                                        {/* Left column: Company Name & Date */}
                                        <div className="modal-col">
                                            <div className="modal-section">
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginBottom: '5px' }}>
                                                    <label htmlFor="insight-company" style={{ marginBottom: 0 }}>Company Name</label>
                                                    <span aria-hidden="true" style={{ fontSize: '12px', fontWeight: 600, color: '#dc2626' }}>*</span>
                                                </div>
                                                <input
                                                    id="insight-company"
                                                    className={`field-input${formErrors.company ? ' field-input--error' : ''}`}
                                                    aria-invalid={Boolean(formErrors.company)}
                                                    value={formData.company}
                                                    onChange={e => {
                                                        setFormData({ ...formData, company: e.target.value });
                                                        if (formErrors.company) setFormErrors(prev => ({ ...prev, company: null }));
                                                    }}
                                                    placeholder="e.g. Google"
                                                    dir="auto"
                                                    required
                                                />
                                                {formErrors.company && <div role="alert" className="field-error-msg">{formErrors.company}</div>}
                                            </div>
                                            <div className="modal-section">
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginBottom: '5px' }}>
                                                    <label htmlFor="insight-date" style={{ marginBottom: 0 }}>Date</label>
                                                    <span aria-hidden="true" style={{ fontSize: '12px', fontWeight: 600, color: '#dc2626' }}>*</span>
                                                </div>
                                                <LocalizedDateInput
                                                    id="insight-date"
                                                    value={formData.date}
                                                    onChange={val => {
                                                        setFormData({ ...formData, date: val });
                                                        if (formErrors.date) setFormErrors(prev => ({ ...prev, date: null }));
                                                    }}
                                                    timezone={settings?.timezone}
                                                    ariaLabel="Interview Insight Date"
                                                    required
                                                />
                                                {formErrors.date && <div role="alert" className="field-error-msg">{formErrors.date}</div>}
                                            </div>
                                        </div>

                                        {/* Right column: Link to Application & Interview Round / Stage */}
                                        <div className="modal-col">
                                            <div className="modal-section">
                                                <label htmlFor="insight-link-application">
                                                    Link to Application <span style={{ opacity: 0.55, fontWeight: 400 }}>(Optional)</span>
                                                </label>
                                                <ApplicationSearchPicker
                                                    variant="modal"
                                                    id="insight-link-application"
                                                    applications={applications}
                                                    selectedApp={linkedModalApp}
                                                    onSelect={handleSelectApplication}
                                                    onClearSelection={handleUnlinkApplication}
                                                    maxResults={20}
                                                    emptySearchText="No matching applications"
                                                    emptyListText="No matching applications"
                                                />
                                            </div>
                                            <div className="modal-section">
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginBottom: '5px' }}>
                                                    <label htmlFor="insight-stage" style={{ marginBottom: 0 }}>Interview Round / Stage</label>
                                                    <span style={{ fontSize: '12px', color: '#666', opacity: 0.65, fontWeight: 400 }}>(optional)</span>
                                                </div>
                                                <input
                                                    id="insight-stage"
                                                    className={`field-input${formErrors.stage ? ' field-input--error' : ''}`}
                                                    aria-invalid={Boolean(formErrors.stage)}
                                                    list="interview-stage-suggestions"
                                                    value={formData.stage}
                                                    onChange={e => {
                                                        setFormData({ ...formData, stage: e.target.value });
                                                        if (formErrors.stage) setFormErrors(prev => ({ ...prev, stage: null }));
                                                    }}
                                                    placeholder="e.g. HR Screen, Technical, Technical 2"
                                                    dir="auto"
                                                />
                                                <datalist id="interview-stage-suggestions">
                                                    {STAGE_SUGGESTIONS.map(stage => (
                                                        <option key={stage} value={stage} />
                                                    ))}
                                                </datalist>
                                                {formErrors.stage && <div role="alert" className="field-error-msg">{formErrors.stage}</div>}
                                            </div>
                                        </div>
                                    </div>

                                    <div className="modal-section" style={{ marginTop: '4px' }}>
                                        <label>
                                            Decision <span style={{ opacity: 0.55, fontWeight: 400 }}>(optional)</span>
                                        </label>
                                        <div className="insight-decision-selector" role="group" aria-label="Interview decision">
                                            {[
                                                { value: null, label: 'Pending', icon: '○', key: 'pending' },
                                                { value: 'passed', label: 'Passed', icon: '✓', key: 'passed' },
                                                { value: 'failed', label: 'Failed', icon: '✕', key: 'failed' }
                                            ].map(opt => {
                                                const isSelected = (formData.decision ?? null) === opt.value;
                                                return (
                                                    <button
                                                        key={opt.key}
                                                        type="button"
                                                        aria-pressed={isSelected}
                                                        className={`insight-decision-option insight-decision-option--${opt.key}${isSelected ? ' is-selected' : ''}`}
                                                        onClick={() => setFormData({ ...formData, decision: opt.value })}
                                                    >
                                                        <span aria-hidden="true">{opt.icon}</span>
                                                        {opt.label}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>

                                    <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: '0 0 8px' }}>
                                        Add at least one point in <strong>Keep</strong> or <strong>Improve</strong> (3–650 characters per line, up to 20 points each).
                                    </p>
                                    {formErrors.points && <div role="alert" className="field-error-msg" style={{ marginBottom: '8px' }}>{formErrors.points}</div>}

                                    <div className="modal-grid-2">
                                        <div className="modal-section insight-field-keep">
                                            <label>
                                                Keep (What went well?) <span style={{ opacity: 0.7, fontWeight: 400 }}>(optional)</span>
                                            </label>
                                            <textarea
                                                className={`textarea${(formErrors.keep || formErrors.points) ? ' textarea--error' : ''}`}
                                                aria-invalid={Boolean(formErrors.keep || formErrors.points)}
                                                style={{ minHeight: '115px' }}
                                                value={formData.keep}
                                                onChange={e => {
                                                    setFormData({ ...formData, keep: e.target.value });
                                                    if (formErrors.keep || formErrors.points) {
                                                        setFormErrors(prev => ({ ...prev, keep: null, points: null }));
                                                    }
                                                }}
                                                placeholder="Handled the technical questions well... (One point per line)"
                                                dir="auto"
                                            />
                                            {formErrors.keep && <div role="alert" className="field-error-msg">{formErrors.keep}</div>}
                                        </div>
                                        <div className="modal-section insight-field-improve">
                                            <label>
                                                Improve (Future focus) <span style={{ opacity: 0.7, fontWeight: 400 }}>(optional)</span>
                                            </label>
                                            <textarea
                                                className={`textarea${(formErrors.improve || formErrors.points) ? ' textarea--error' : ''}`}
                                                aria-invalid={Boolean(formErrors.improve || formErrors.points)}
                                                style={{ minHeight: '115px' }}
                                                value={formData.improve}
                                                onChange={e => {
                                                    setFormData({ ...formData, improve: e.target.value });
                                                    if (formErrors.improve || formErrors.points) {
                                                        setFormErrors(prev => ({ ...prev, improve: null, points: null }));
                                                    }
                                                }}
                                                placeholder="Need to be more concise in behavioral answers... (One point per line)"
                                                dir="auto"
                                            />
                                            {formErrors.improve && <div role="alert" className="field-error-msg">{formErrors.improve}</div>}
                                        </div>
                                    </div>
                                </div>
                                <div className="modal-footer">
                                    <button type="button" className="btn" onClick={() => { setFormErrors({}); setShowModal(false); }}>Cancel</button>
                                    <button type="submit" className="btn btn-primary">{editingId ? 'Update Insights' : 'Save Insights'}</button>
                                </div>
                            </form>
                        </div>
                    </div>
                </ModalPortal>
            )}

            {/* AI Reports Modal */}
            {showAiModal && (() => {
                const selectedReport = aiReports[selectedAiReportIndex];
                const trendsText = selectedReport?.overall_trends || 'No trends available.';
                const trendsDir = getTextDirection(trendsText);
                return (
                    <div className="modal-overlay ai-modal-overlay" onClick={() => setShowAiModal(false)}>
                        <div className="modal ai-modal" onClick={(e) => e.stopPropagation()}>
                            <div className="modal-header ai-modal__header">
                                <h2 className="ai-modal__title">
                                    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="ai-modal__title-icon" aria-hidden="true">
                                        <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
                                    </svg>
                                    <span>AI Insights Analysis</span>
                                </h2>
                                <div className="ai-modal__controls">
                                    <ProviderBadge feature="interviewInsights" align="right" />
                                    <button
                                        type="button"
                                        className={`btn btn-primary ai-modal__new-btn${isNewAnalysisBlocked && !settingsLoading ? (interviewAi.isInvalid ? ' btn-ai-blocked btn-ai-blocked--invalid' : ' btn-ai-blocked') : ''}`}
                                        onClick={handleTriggerAiReport}
                                        disabled={isGeneratingReport || isNewAnalysisBlocked || settingsLoading}
                                        title={isNewAnalysisBlocked && !settingsLoading ? (interviewAi.blockReason || undefined) : undefined}
                                    >
                                        {isGeneratingReport ? 'Analyzing...' : '+ New Analysis'}
                                    </button>
                                </div>
                                <button
                                    type="button"
                                    className="modal-close ai-modal__close"
                                    aria-label="Close AI Insights"
                                    onClick={() => setShowAiModal(false)}
                                >
                                    ✕
                                </button>
                            </div>

                            {needsAiSetup && (
                                <div style={{ padding: '10px 20px 0' }}>
                                    <div className="integration-setup-banner">
                                        <span className="integration-setup-banner__text">
                                            Add an AI API key in Settings to generate new interview analyses.
                                        </span>
                                        <button
                                            type="button"
                                            className="integration-setup-banner__cta"
                                            onClick={() => {
                                                setShowAiModal(false);
                                                navigateToSettings('ai');
                                            }}
                                        >
                                            Configure AI Key →
                                        </button>
                                    </div>
                                </div>
                            )}

                            {!needsAiSetup && (aiReportError || activeProviderHealth) && (() => {
                                const switchTarget = aiReportError?.suggestedProvider || (interviewAi.isInvalid ? interviewAi.alternativeProvider : null);
                                const isInvalidBanner = aiReportError?.code === 'INVALID_API_KEY' || activeProviderHealth?.status === 'invalid';
                                return (
                                    <div style={{ padding: '10px 20px 0' }}>
                                        <div
                                            className={`ai-health-banner ${isInvalidBanner ? 'ai-health-banner--error' : 'ai-health-banner--warn'}`}
                                            role="alert"
                                        >
                                            <span>
                                                {aiReportError?.message || activeProviderHealth?.message}
                                            </span>
                                            <div className="ai-health-banner__actions">
                                                {switchTarget && (
                                                    <button
                                                        type="button"
                                                        className="btn btn-sm"
                                                        onClick={async () => {
                                                            try {
                                                                await saveAiRouting({
                                                                    ...settings?.ai_routing,
                                                                    interviewInsights: { provider: switchTarget, model: '' },
                                                                });
                                                                setAiReportError(null);
                                                            } catch {
                                                                addToast?.('Failed to switch AI provider. Please try again.', 'error');
                                                            }
                                                        }}
                                                    >
                                                        Switch to {prettyProviderName(switchTarget)}
                                                    </button>
                                                )}
                                                <button
                                                    type="button"
                                                    className="btn btn-sm"
                                                    onClick={() => {
                                                        setShowAiModal(false);
                                                        navigateToSettings('ai', aiReportError?.provider || activeInterviewProvider);
                                                    }}
                                                >
                                                    {isInvalidBanner ? 'Update Key in Settings' : 'Open Settings'}
                                                </button>
                                                <a
                                                    href={getAiErrorHelpUrl(aiReportError?.code || activeProviderHealth?.status, aiReportError?.message || activeProviderHealth?.message)}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="error-help-link"
                                                >
                                                    Learn why ↗
                                                </a>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })()}

                            <div className="modal-body ai-modal__body">
                                {loadingReports ? (
                                    <div className="ai-modal__state">
                                        Loading reports...
                                    </div>
                                ) : aiReports.length === 0 ? (
                                    <div className="ai-modal__state ai-modal__state--empty">
                                        <p>No AI reports generated yet.</p>
                                        <p>Click &ldquo;+ New Analysis&rdquo; to generate one based on your interview insights.</p>
                                    </div>
                                ) : (
                                    <>
                                        {/* Report List (Left Sidebar on Desktop, Horizontal Pill Strip on Mobile) */}
                                        <div className="ai-modal__sidebar" role="tablist" aria-label="AI insight reports">
                                            {aiReports.map((report, idx) => {
                                                const isActive = selectedAiReportIndex === idx;
                                                return (
                                                    <button
                                                        type="button"
                                                        role="tab"
                                                        aria-selected={isActive}
                                                        key={report.id}
                                                        onClick={() => setSelectedAiReportIndex(idx)}
                                                        className={`ai-modal__report-item${isActive ? ' ai-modal__report-item--active' : ''}`}
                                                    >
                                                        <span className="ai-modal__report-title">Report #{aiReports.length - idx}</span>
                                                        <span className="ai-modal__report-date">
                                                            {formatDateTimeInTimezone(report.created_at, settings?.timezone)}
                                                        </span>
                                                    </button>
                                                );
                                            })}
                                        </div>

                                        {/* Main Content: Selected Report */}
                                        <div className="ai-modal__content">
                                            {selectedReport && (
                                                <div className="ai-modal__report-body">
                                                    <div className="ai-modal__trends-section">
                                                        <h3 className="ai-modal__section-heading">Overall Trends</h3>
                                                        <div
                                                            className="ai-modal__trends-card"
                                                            dir={trendsDir}
                                                            style={{ textAlign: trendsDir === 'rtl' ? 'right' : 'left' }}
                                                        >
                                                            {trendsText}
                                                        </div>
                                                    </div>

                                                    <div className="ai-modal__columns">
                                                        <div className="insight-section keep ai-modal__column">
                                                            <h4 className="ai-modal__col-heading ai-modal__col-heading--keep">Keep Doing</h4>
                                                            <div className="insight-points-list">
                                                                {(selectedReport.keep_report || []).map((pt, i) => {
                                                                    const ptDir = getTextDirection(pt);
                                                                    return (
                                                                        <div
                                                                            key={i}
                                                                            dir={ptDir}
                                                                            className="insight-point insight-point--keep"
                                                                            style={{ textAlign: ptDir === 'rtl' ? 'right' : 'left' }}
                                                                        >
                                                                            {pt}
                                                                        </div>
                                                                    );
                                                                })}
                                                            </div>
                                                        </div>

                                                        <div className="insight-section improve ai-modal__column">
                                                            <h4 className="ai-modal__col-heading ai-modal__col-heading--improve">To Improve</h4>
                                                            <div className="insight-points-list">
                                                                {(selectedReport.improve_report || []).map((pt, i) => {
                                                                    const ptDir = getTextDirection(pt);
                                                                    return (
                                                                        <div
                                                                            key={i}
                                                                            dir={ptDir}
                                                                            className="insight-point insight-point--improve"
                                                                            style={{ textAlign: ptDir === 'rtl' ? 'right' : 'left' }}
                                                                        >
                                                                            {pt}
                                                                        </div>
                                                                    );
                                                                })}
                                                            </div>
                                                        </div>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    </>
                                )}
                            </div>
                        </div>
                    </div>
                );
            })()}
        </div>
    );
};

export default InterviewInsightsPage;
