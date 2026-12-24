import { useToast } from '../components/ToastProvider';
import { useConfirm } from '../components/ConfirmProvider';
import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { useInterviews } from '../hooks/useInterviews';
import { useApplications } from '../hooks/useApplications';
import { useSettings } from '../hooks/useSettings';
import { useIntegrationStatus } from '../hooks/useIntegrationStatus';
import { useAiHealth, navigateToSettings, prettyProviderName } from '../components/AiHealthProvider';
import { formatDate, formatDateTimeInTimezone, getTodayInTimezone, toDateStringInTimezone, getTextDirection, statusBadgeClass } from '../utils/helpers';
import { validateEntityName, validateInsightLines, extractApiValidationError } from '../utils/inputValidation';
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
                                <span>{label}</span>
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

    const [viewMode, setViewMode] = useState('all'); // all, keep, improve
    const [decisionFilter, setDecisionFilter] = useState('all'); // all, passed, failed, pending
    const [sortOrder, setSortOrder] = useState('desc'); // desc, asc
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
        setConsumedInitialId(initialInsightId);
        setViewMode('all');
        setDecisionFilter('all');
        if (targetInsight?.application_id != null) {
            const gKey = `app-${Number(targetInsight.application_id)}`;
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
            const scrollContainer = el.closest('.content');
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
            const msg = err?.response?.data?.message || err?.response?.data?.error || err?.message || 'Failed to generate AI analysis.';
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

    const filteredInterviews = useMemo(() => {
        return (interviews || []).filter(int => {
            if (decisionFilter === 'all') return true;
            if (decisionFilter === 'passed') return int.decision === 'passed';
            if (decisionFilter === 'failed') return int.decision === 'failed';
            if (decisionFilter === 'pending') return !int.decision;
            return true;
        });
    }, [interviews, decisionFilter]);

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
            if (editingId) {
                await updateInterview(editingId, payload);
            } else {
                await addInterview(payload);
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

    const renderInsightBody = (int) => (
        <div className="insight-body">
            {(viewMode === 'all' || viewMode === 'keep') && (
                <div className="insight-section keep">
                    {viewMode === 'all' && <h4 style={{ color: 'var(--success-color, #28a745)' }}>Good Points</h4>}
                    <div className="insight-points-list">
                        {(Array.isArray(int.keep) ? int.keep : []).map((pt, i) => {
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
            )}
            {(viewMode === 'all' || viewMode === 'improve') && (
                <div className="insight-section improve">
                    {viewMode === 'all' && <h4 style={{ color: 'var(--danger-color, #dc3545)' }}>To Improve</h4>}
                    <div className="insight-points-list">
                        {(Array.isArray(int.improve) ? int.improve : []).map((pt, i) => {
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
            )}
        </div>
    );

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
        <div className="section" id="sec-interview-insights">
            <div className="page-header insights-header">
                <div className="page-header__left desktop-only">
                    <h2 className="section-title">Interview Insights</h2>
                </div>
                <div className="page-header__actions insights-actions">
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
                    <button type="button" className="btn btn-secondary insights-action-btn" onClick={startFlashcards}>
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

            <div className="insights-toolbar">
                <div className="insights-segmented insights-segmented--view" role="group" aria-label="Filter detail view">
                    <button
                        type="button"
                        className={`insights-seg-btn${viewMode === 'all' ? ' is-active' : ''}`}
                        onClick={() => setViewMode('all')}
                    >
                        All<span className="insights-label-ext"> Details</span>
                    </button>
                    <button
                        type="button"
                        className={`insights-seg-btn${viewMode === 'keep' ? ' is-active' : ''}`}
                        onClick={() => setViewMode('keep')}
                    >
                        Keep<span className="insights-label-ext"> Only</span>
                    </button>
                    <button
                        type="button"
                        className={`insights-seg-btn${viewMode === 'improve' ? ' is-active' : ''}`}
                        onClick={() => setViewMode('improve')}
                    >
                        Improve<span className="insights-label-ext"> Only</span>
                    </button>
                </div>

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

            {/* Insight Entries List (Grouped by Application when linked) */}
            <div className="insights-list">
                {!loading && interviews.length === 0 && (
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
                )}
                {loading ? (
                    <div className="card section-inline-loader">
                        <InlineSpinner size="md" label="Loading interview insights" />
                        <span>Loading interview insights…</span>
                    </div>
                ) : groupedInsights.map((group) => {
                    const linkedApp = group.applicationId != null ? appById.get(group.applicationId) : null;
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

                    return (
                        <div
                            key={group.key}
                            id={cardDomId}
                            className={`card insight-card${isGroupHighlighted ? ' insight-card--highlighted' : ''}`}
                        >
                            <div className={`insight-card__header${isMultiRound ? ' insight-card__header--grouped' : ''}`}>
                                {viewMode === 'all' ? (
                                    <div className="insight-card__identity">
                                        <div className="insight-card__title-row">
                                            <h3 className="insight-card__company" dir={getTextDirection(group.company)}>
                                                {group.company || linkedApp?.COMPANY}
                                            </h3>
                                            {!isMultiRound ? (
                                                <>
                                                    {activeRound.stage && (
                                                        <span className="insight-stage-pill">{activeRound.stage}</span>
                                                    )}
                                                    {renderDatePill(activeRound.date)}
                                                    {renderDecisionControl(activeRound)}
                                                </>
                                            ) : (
                                                <>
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
                                                </>
                                            )}
                                        </div>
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
                                                <span className="insight-linked-app-chip__label">
                                                    {linkedApp.COMPANY}{linkedApp.ROLE_ID ? ` — ${linkedApp.ROLE_ID}` : ''}
                                                </span>
                                                {linkedApp.STATUS && (
                                                    <span className={`badge ${statusBadgeClass(linkedApp.STATUS)}`}>
                                                        {linkedApp.STATUS}
                                                    </span>
                                                )}
                                            </button>
                                        )}
                                    </div>
                                ) : <div style={{ flex: 1 }}></div>}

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

                            {isMultiRound ? (
                                <>
                                    <RoundsTabBar
                                        company={group.company}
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
                                            <div className="insight-round-subheader">
                                                <div className="insight-round-subheader__meta">
                                                    <span className="insight-stage-pill">
                                                        {activeRound.stage || `Round ${group.rounds.findIndex(r => r.id === activeRound.id) + 1}`}
                                                    </span>
                                                    {renderDatePill(activeRound.date)}
                                                    {renderDecisionControl(activeRound)}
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
                    );
                })}
                {!loading && groupedInsights.length === 0 && (
                    <div style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '40px' }}>
                        {interviews.length === 0
                            ? 'No interview insights found. Add one to get started!'
                            : 'No interview insights match the selected outcome filter.'}
                    </div>
                )}
            </div>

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
                                                onChange={val => setFormData({ ...formData, date: val })}
                                                timezone={settings?.timezone}
                                                ariaLabel="Interview Insight Date"
                                                required
                                            />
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
                                    <ProviderBadge feature="interviewInsights" />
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
                                                            await saveAiRouting({
                                                                ...settings?.ai_routing,
                                                                interviewInsights: { provider: switchTarget, model: '' },
                                                            });
                                                            setAiReportError(null);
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
