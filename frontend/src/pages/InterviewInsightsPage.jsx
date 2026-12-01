import { useToast } from '../components/ToastProvider';
import { useConfirm } from '../components/ConfirmProvider';
import React, { useState, useMemo, useEffect } from 'react';
import { useInterviews } from '../hooks/useInterviews';
import { useApplications } from '../hooks/useApplications';
import { useSettings } from '../hooks/useSettings';
import { formatDate, getTextDirection, statusBadgeClass } from '../utils/helpers';
import { INTERVIEW_STAGES } from '../utils/constants';
import ApplicationSearchPicker from '../components/ApplicationSearchPicker';
import PageLoader from '../components/PageLoader';
import ProviderBadge from '../components/ProviderBadge';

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

const getTodayDateStr = () => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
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
    } = useInterviews();
    const { applications = [] } = useApplications();
    const { settings } = useSettings();

    const [viewMode, setViewMode] = useState('all'); // all, keep, improve
    const [decisionFilter, setDecisionFilter] = useState('all'); // all, passed, failed, pending
    const [sortOrder, setSortOrder] = useState('desc'); // desc, asc
    const [activeRoundByGroup, setActiveRoundByGroup] = useState({});
    const [showModal, setShowModal] = useState(false);
    const [editingId, setEditingId] = useState(null);
    const [formData, setFormData] = useState(EMPTY_FORM);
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
            date: initialNewInsightDraft.date || getTodayDateStr(),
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

    const handleSubmit = (e) => {
        e.preventDefault();
        const payload = {
            ...formData,
            stage: formData.stage?.trim() || null,
            decision: formData.decision === 'passed' || formData.decision === 'failed' ? formData.decision : null,
            application_id: formData.application_id ? Number(formData.application_id) : null
        };
        if (editingId) {
            updateInterview(editingId, payload);
        } else {
            addInterview(payload);
        }
        setFormData(EMPTY_FORM);
        setShowModal(false);
        setEditingId(null);
    };

    const handleEdit = (int) => {
        setFormData({
            company: int.company || '',
            stage: int.stage || '',
            date: int.date ? new Date(int.date).toISOString().split('T')[0] : '',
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
            date: getTodayDateStr(),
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
            deleteInterview(id);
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

    if (loading) return <PageLoader label="Loading interview insights…" />;

    return (
        <div className="section" id="sec-interview-insights">
            <div className="page-header">
                <div className="page-header__left desktop-only">
                    <h2 className="section-title">Interview Insights</h2>
                </div>
                <div className="page-header__actions" style={{ marginLeft: 'auto' }}>
                    <button className="btn btn-secondary" onClick={() => setShowAiModal(true)} title="AI Analysis" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
                        </svg>
                        AI Insights
                    </button>
                    <button className="btn btn-secondary" onClick={startFlashcards}>
                        Flashcards
                    </button>
                    <button className="btn btn-primary" onClick={() => {
                        setFormData(EMPTY_FORM);
                        setEditingId(null);
                        setShowModal(true);
                    }}>
                        + Add Insights
                    </button>
                </div>
            </div>

            <div className="toolbar">
                <div className="btn-group">
                    <button className={`btn ${viewMode === 'all' ? 'active-filter' : ''}`} onClick={() => setViewMode('all')}>All Details</button>
                    <button className={`btn ${viewMode === 'keep' ? 'active-filter' : ''}`} onClick={() => setViewMode('keep')}>Keep Only</button>
                    <button className={`btn ${viewMode === 'improve' ? 'active-filter' : ''}`} onClick={() => setViewMode('improve')}>Improve Only</button>
                </div>

                <div className="btn-group" role="group" aria-label="Filter by decision">
                    <button className={`btn ${decisionFilter === 'all' ? 'active-filter' : ''}`} onClick={() => setDecisionFilter('all')}>All Outcomes</button>
                    <button className={`btn ${decisionFilter === 'passed' ? 'active-filter' : ''}`} onClick={() => setDecisionFilter('passed')}>Passed</button>
                    <button className={`btn ${decisionFilter === 'failed' ? 'active-filter' : ''}`} onClick={() => setDecisionFilter('failed')}>Failed</button>
                    <button className={`btn ${decisionFilter === 'pending' ? 'active-filter' : ''}`} onClick={() => setDecisionFilter('pending')}>Pending</button>
                </div>

                <div className="btn-group">
                    <button className={`btn ${sortOrder === 'desc' ? 'active-filter' : ''}`} onClick={() => setSortOrder('desc')}>Newest First</button>
                    <button className={`btn ${sortOrder === 'asc' ? 'active-filter' : ''}`} onClick={() => setSortOrder('asc')}>Oldest First</button>
                </div>
            </div>

            {/* Insight Entries List (Grouped by Application when linked) */}
            <div className="insights-list">
                {groupedInsights.map((group) => {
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
                                    <div className="insight-rounds-bar" role="tablist" aria-label={`${group.company} interview rounds`}>
                                        {group.rounds.map((round, idx) => {
                                            const isSelected = !isAllRoundsView && Number(activeRound.id) === Number(round.id);
                                            const decState = round.decision === 'passed' || round.decision === 'failed' ? round.decision : 'pending';
                                            const dotIcon = decState === 'passed' ? '✓' : decState === 'failed' ? '✕' : '•';
                                            const label = round.stage || `Round ${idx + 1}`;
                                            return (
                                                <button
                                                    key={round.id}
                                                    type="button"
                                                    role="tab"
                                                    aria-selected={isSelected}
                                                    className={`insight-round-tab${isSelected ? ' insight-round-tab--active' : ''}`}
                                                    onClick={() => setActiveRoundByGroup(prev => ({ ...prev, [group.key]: round.id }))}
                                                >
                                                    <span className={`insight-round-tab__dot insight-round-tab__dot--${decState}`} aria-hidden="true">
                                                        {dotIcon}
                                                    </span>
                                                    <span>{label}</span>
                                                    {round.date && (
                                                        <span className="insight-round-tab__date">
                                                            {formatDate(round.date, settings?.timezone) || new Date(round.date).toLocaleDateString()}
                                                        </span>
                                                    )}
                                                </button>
                                            );
                                        })}
                                        <button
                                            type="button"
                                            role="tab"
                                            aria-selected={isAllRoundsView}
                                            className={`insight-round-tab insight-round-tab--all${isAllRoundsView ? ' insight-round-tab--active' : ''}`}
                                            onClick={() => setActiveRoundByGroup(prev => ({ ...prev, [group.key]: 'all' }))}
                                        >
                                            All Rounds
                                        </button>
                                    </div>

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
                {groupedInsights.length === 0 && (
                    <div style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '40px' }}>
                        {interviews.length === 0
                            ? 'No interview insights found. Add one to get started!'
                            : 'No interview insights match the selected outcome filter.'}
                    </div>
                )}
            </div>

            {/* Flashcards Overlay */}
            {showFlashcards && (
                <div className="modal-overlay"
                     style={{ zIndex: 1000, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center' }}
                     onTouchStart={handleTouchStart}
                     onTouchEnd={handleTouchEnd}
                >
                    <div style={{ position: 'absolute', top: '20px', right: '30px' }}>
                        <button className="btn" style={{ fontSize: '24px', background: 'transparent', color: 'white', border: 'none', cursor: 'pointer' }} onClick={() => setShowFlashcards(false)}>✕</button>
                    </div>

                    <h2 style={{ color: 'white', marginBottom: '30px', fontWeight: '500' }}>
                        Flashcards ({flashcardIndex + 1} / {allFlashcards.length})
                    </h2>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%', maxWidth: '800px', padding: '0 10px', gap: '15px' }}>
                        <button className="btn" onClick={prevFlashcard} style={{ fontSize: '24px', padding: '10px 15px', background: 'rgba(255,255,255,0.2)', color: 'white', border: 'none', borderRadius: '50%', cursor: 'pointer', flexShrink: 0 }}>❮</button>

                        <div className="card flashcard" style={{
                            width: '100%',
                            maxWidth: '600px',
                            minHeight: '350px',
                            maxHeight: '80vh',
                            display: 'flex',
                            flexDirection: 'column',
                            justifyContent: 'flex-start',
                            alignItems: 'center',
                            padding: '40px',
                            textAlign: 'center',
                            backgroundColor: allFlashcards[flashcardIndex].type === 'keep' ? '#f0fdf4' : '#fef2f2',
                            border: `2px solid ${allFlashcards[flashcardIndex].type === 'keep' ? '#22c55e' : '#ef4444'}`,
                            borderRadius: '20px',
                            boxShadow: '0 20px 40px rgba(0,0,0,0.4)',
                            transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
                            overflowY: 'auto'
                        }}>
                            <div style={{ margin: 'auto 0', width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                                <div style={{
                                    textTransform: 'uppercase',
                                    fontWeight: 'bold',
                                    letterSpacing: '1px',
                                    color: allFlashcards[flashcardIndex].type === 'keep' ? '#166534' : '#991b1b',
                                    marginBottom: '20px',
                                    fontSize: '14px',
                                    flexShrink: 0
                                }}>
                                    {allFlashcards[flashcardIndex].type === 'keep' ? 'Keep Doing' : 'To Improve'}
                                </div>
                                <h3 dir="auto" style={{ fontSize: '28px', color: '#1f2937', lineHeight: '1.4', margin: '0 0 30px 0', fontWeight: '600', wordBreak: 'break-word', width: '100%', flexShrink: 0 }}>
                                    "{allFlashcards[flashcardIndex].text}"
                                </h3>
                                <div style={{ color: '#4b5563', fontSize: '15px', fontWeight: '500', flexShrink: 0, display: 'flex', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'center', gap: '8px' }}>
                                    <span>
                                        {allFlashcards[flashcardIndex].company}
                                        {allFlashcards[flashcardIndex].stage ? ` • ${allFlashcards[flashcardIndex].stage}` : ''}
                                        {' • '}
                                        {allFlashcards[flashcardIndex].date ? new Date(allFlashcards[flashcardIndex].date).toLocaleDateString() : 'No date'}
                                    </span>
                                    {allFlashcards[flashcardIndex].decision && (
                                        <DecisionBadge decision={allFlashcards[flashcardIndex].decision} />
                                    )}
                                </div>
                            </div>
                        </div>

                        <button className="btn" onClick={nextFlashcard} style={{ fontSize: '24px', padding: '10px 15px', background: 'rgba(255,255,255,0.2)', color: 'white', border: 'none', borderRadius: '50%', cursor: 'pointer', flexShrink: 0 }}>❯</button>
                    </div>
                </div>
            )}

            {/* Modal for Creating/Editing Insight */}
            {showModal && (
                <div className="modal-overlay" onClick={() => setShowModal(false)}>
                    <div className="modal" onClick={(e) => e.stopPropagation()}>
                        <div className="modal-header">
                            <h2>{editingId ? 'Edit Interview Insight' : 'New Interview Insight'}</h2>
                            <button className="modal-close" onClick={() => setShowModal(false)}>✕</button>
                        </div>
                        <form onSubmit={handleSubmit}>
                            <div className="modal-body">
                                <div className="modal-section">
                                    <label htmlFor="insight-link-application">Link to Application (Optional)</label>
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
                                    <label htmlFor="insight-company">Company Name</label>
                                    <input
                                        id="insight-company"
                                        className="field-input"
                                        value={formData.company}
                                        onChange={e => setFormData({ ...formData, company: e.target.value })}
                                        placeholder="e.g. Google"
                                        dir="auto"
                                        required
                                    />
                                </div>
                                <div className="modal-section">
                                    <label htmlFor="insight-stage">Interview Round / Stage</label>
                                    <input
                                        id="insight-stage"
                                        className="field-input"
                                        list="interview-stage-suggestions"
                                        value={formData.stage}
                                        onChange={e => setFormData({ ...formData, stage: e.target.value })}
                                        placeholder="e.g. HR Screen, Technical, Technical 2"
                                        dir="auto"
                                    />
                                    <datalist id="interview-stage-suggestions">
                                        {STAGE_SUGGESTIONS.map(stage => (
                                            <option key={stage} value={stage} />
                                        ))}
                                    </datalist>
                                </div>
                                <div className="modal-section">
                                    <label htmlFor="insight-date">Date</label>
                                    <input
                                        id="insight-date"
                                        className="field-input"
                                        type="date"
                                        value={formData.date}
                                        onChange={e => setFormData({ ...formData, date: e.target.value })}
                                        required
                                    />
                                </div>
                                <div className="modal-section">
                                    <label>Decision</label>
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
                                <div className="modal-section">
                                    <label>Keep (What went well?)</label>
                                    <textarea
                                        className="textarea"
                                        style={{ minHeight: '100px' }}
                                        value={formData.keep}
                                        onChange={e => setFormData({ ...formData, keep: e.target.value })}
                                        placeholder="Handled the technical questions well... (One point per line)"
                                        dir="auto"
                                    />
                                </div>
                                <div className="modal-section">
                                    <label>Improve (Future focus)</label>
                                    <textarea
                                        className="textarea"
                                        style={{ minHeight: '100px' }}
                                        value={formData.improve}
                                        onChange={e => setFormData({ ...formData, improve: e.target.value })}
                                        placeholder="Need to be more concise in behavioral answers... (One point per line)"
                                        dir="auto"
                                    />
                                </div>
                            </div>
                            <div className="modal-footer">
                                <button type="button" className="btn" onClick={() => setShowModal(false)}>Cancel</button>
                                <button type="submit" className="btn btn-primary">{editingId ? 'Update Insights' : 'Save Insights'}</button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* AI Reports Modal */}
            {showAiModal && (
                <div className="modal-overlay" onClick={() => setShowAiModal(false)}>
                    <div className="modal" onClick={(e) => e.stopPropagation()} style={{ width: '900px', maxWidth: '95vw', height: '80vh', display: 'flex', flexDirection: 'column' }}>
                        <div className="modal-header">
                            <h2 style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ color: 'var(--primary-color)' }}>
                                    <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
                                </svg>
                                AI Insights Analysis
                            </h2>
                            <ProviderBadge feature="interviewInsights" />
                            <div style={{ display: 'flex', gap: '10px' }}>
                                <button className="btn btn-primary" onClick={() => generateAiReport()} disabled={isGeneratingReport} style={{ padding: '6px 12px', fontSize: '13px' }}>
                                    {isGeneratingReport ? 'Analyzing...' : '+ New Analysis'}
                                </button>
                                <button className="modal-close" onClick={() => setShowAiModal(false)}>✕</button>
                            </div>
                        </div>

                        <div className="modal-body" style={{ flex: 1, display: 'flex', padding: 0, overflow: 'hidden' }}>
                            {loadingReports ? (
                                <div style={{ flex: 1, display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
                                    Loading reports...
                                </div>
                            ) : aiReports.length === 0 ? (
                                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', color: 'var(--text-muted)' }}>
                                    <p>No AI reports generated yet.</p>
                                    <p>Click "+ New Analysis" to generate one based on your interview insights.</p>
                                </div>
                            ) : (
                                <>
                                    {/* Sidebar: List of Reports */}
                                    <div style={{ width: '250px', borderRight: '1px solid var(--border-color)', overflowY: 'auto', background: 'var(--bg-secondary)' }}>
                                        {aiReports.map((report, idx) => (
                                            <div
                                                key={report.id}
                                                onClick={() => setSelectedAiReportIndex(idx)}
                                                style={{
                                                    padding: '15px',
                                                    borderBottom: '1px solid var(--border-color)',
                                                    cursor: 'pointer',
                                                    background: selectedAiReportIndex === idx ? 'var(--bg-card)' : 'transparent',
                                                    borderLeft: selectedAiReportIndex === idx ? '4px solid var(--primary-color)' : '4px solid transparent',
                                                    transition: 'all 0.2s'
                                                }}
                                            >
                                                <div style={{ fontWeight: '500', color: 'var(--text-color)' }}>Report #{aiReports.length - idx}</div>
                                                <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>
                                                    {new Date(report.created_at).toLocaleString()}
                                                </div>
                                            </div>
                                        ))}
                                    </div>

                                    {/* Main Content: Selected Report */}
                                    <div style={{ flex: 1, overflowY: 'auto', padding: '24px', background: 'var(--bg-card)' }}>
                                        {aiReports[selectedAiReportIndex] && (
                                            <div>
                                                <div style={{ marginBottom: '30px' }}>
                                                    <h3 style={{ color: 'var(--text-color)', marginBottom: '10px', borderBottom: '1px solid var(--border-color)', paddingBottom: '8px' }}>Overall Trends</h3>
                                                    <p dir="auto" style={{ lineHeight: '1.6', color: 'var(--text-color)', fontSize: '15px' }}>
                                                        {aiReports[selectedAiReportIndex].overall_trends || 'No trends available.'}
                                                    </p>
                                                </div>

                                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }}>
                                                    <div className="insight-section keep" style={{ marginTop: 0 }}>
                                                        <h4 style={{ color: 'var(--success-color, #28a745)', marginBottom: '15px', borderBottom: '1px solid rgba(40, 167, 69, 0.2)', paddingBottom: '8px' }}>Keep Doing</h4>
                                                        <ul style={{ paddingLeft: '20px', margin: 0, color: 'var(--text-color)', lineHeight: '1.6' }}>
                                                            {(aiReports[selectedAiReportIndex].keep_report || []).map((pt, i) => (
                                                                <li key={i} dir="auto" style={{ marginBottom: '8px' }}>{pt}</li>
                                                            ))}
                                                        </ul>
                                                    </div>

                                                    <div className="insight-section improve" style={{ marginTop: 0 }}>
                                                        <h4 style={{ color: 'var(--danger-color, #dc3545)', marginBottom: '15px', borderBottom: '1px solid rgba(220, 53, 69, 0.2)', paddingBottom: '8px' }}>To Improve</h4>
                                                        <ul style={{ paddingLeft: '20px', margin: 0, color: 'var(--text-color)', lineHeight: '1.6' }}>
                                                            {(aiReports[selectedAiReportIndex].improve_report || []).map((pt, i) => (
                                                                <li key={i} dir="auto" style={{ marginBottom: '8px' }}>{pt}</li>
                                                            ))}
                                                        </ul>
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
            )}
        </div>
    );
};

export default InterviewInsightsPage;
