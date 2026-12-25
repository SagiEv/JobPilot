export const PIPELINE_STAGES = [
    { key: 'applied', label: 'Applied' },
    { key: 'screening', label: 'Screening' },
    { key: 'assessment', label: 'Assessment' },
    { key: 'interviewing', label: 'Interviewing' },
    { key: 'offer', label: 'Offer' },
    { key: 'hired', label: 'Hired' },
];

export const TERMINAL_OUTCOMES = {
    rejected: { key: 'rejected', label: 'Rejected' },
    withdrawn: { key: 'withdrawn', label: 'Withdrawn' },
    ignored: { key: 'ignored', label: 'Ignored' },
};

const STAGE_META_BY_KEY = new Map(PIPELINE_STAGES.map((s, idx) => [s.key, { ...s, idx }]));
const INITIAL_EVENT_TYPES = new Set(['Application Added', 'Application Created', 'Initial Import']);

export function normalizeStatusKey(status) {
    const raw = String(status || '').trim().toLowerCase();
    if (!raw) return '';
    if (raw === 'accepted') return 'hired';
    if (STAGE_META_BY_KEY.has(raw) || Object.prototype.hasOwnProperty.call(TERMINAL_OUTCOMES, raw)) {
        return raw;
    }
    return '';
}

function toTimestamp(value) {
    if (!value) return Number.NaN;
    const ts = new Date(value).getTime();
    return Number.isNaN(ts) ? Number.NaN : ts;
}

function toDayKey(value) {
    if (!value) return '';
    const str = String(value).trim();
    const match = str.match(/^(\d{4}-\d{2}-\d{2})/);
    if (match) return match[1];
    const d = new Date(str);
    if (Number.isNaN(d.getTime())) return '';
    return d.toISOString().slice(0, 10);
}

function isStrictlyIncreasing(indices) {
    for (let i = 1; i < indices.length; i += 1) {
        if (indices[i] < indices[i - 1]) return false;
    }
    return true;
}

/**
 * Derives an ordered Application Progress stepper model directly from the Activity Log
 * (`history`, linked `interviews`, and past linked `events`) plus the current status/stage.
 *
 * - When visited statuses follow canonical order, keeps canonical positions with skipped
 *   earlier stages marked 'bypassed' (dashed grey).
 * - When visited statuses occur out of order (e.g. Interviewing -> Assessment, or
 *   Assessment -> Screening), renders visited stages in their actual chronological order,
 *   places any terminal outcome immediately after the last chronological step, and appends
 *   remaining unreached higher stages in muted grey.
 * - Attaches chronologically logged `stages` (e.g. HR Interview, Technical Interview) to
 *   the `interviewing` step.
 */
export function buildApplicationProgress({
    currentStatus,
    currentStage = '',
    history = [],
    events = [],
    interviews = [],
    appId = null,
    appliedDate = null,
    now = new Date(),
} = {}) {
    const currentKey = normalizeStatusKey(currentStatus) || 'applied';
    const isTerminal = Object.prototype.hasOwnProperty.call(TERMINAL_OUTCOMES, currentKey);

    const visitedSet = new Set(['applied']);
    const visitedOrder = ['applied'];
    const stageDates = {};
    if (appliedDate) {
        stageDates.applied = appliedDate;
    }

    const recordVisited = (key, evtDate = null, preferLatestDate = false) => {
        if (!STAGE_META_BY_KEY.has(key)) return;
        if (!visitedSet.has(key)) {
            visitedSet.add(key);
            visitedOrder.push(key);
        }
        if (evtDate && (preferLatestDate || !stageDates[key])) {
            stageDates[key] = evtDate;
        }
    };

    const interviewStages = [];
    const seenInterviewStages = new Set();
    const recordInterviewStage = (rawStage) => {
        const cleaned = String(rawStage || '').trim();
        if (!cleaned) return;
        const lower = cleaned.toLowerCase();
        if (lower === 'applied' || lower === 'none' || lower === 'initial') return;
        if (!seenInterviewStages.has(lower)) {
            seenInterviewStages.add(lower);
            interviewStages.push(cleaned);
        }
    };

    const sortedHistory = [...(history || [])].sort((a, b) => {
        const ta = toTimestamp(a?.event_date || a?.created_at);
        const tb = toTimestamp(b?.event_date || b?.created_at);
        if (!Number.isNaN(ta) && !Number.isNaN(tb) && ta !== tb) return ta - tb;
        return (Number(a?.id) || 0) - (Number(b?.id) || 0);
    });

    // Pre-scan explicit new_status / new_stage values so backdated rows carrying a
    // future old_status (e.g. Interviewing -> Applied) never corrupt chronological order.
    const explicitNewStatuses = new Set();
    const explicitNewStages = new Set();
    for (const h of sortedHistory) {
        if (!h) continue;
        const nk = normalizeStatusKey(h.new_status);
        if (nk) explicitNewStatuses.add(nk);
        const ns = String(h.new_stage || '').trim().toLowerCase();
        if (ns) explicitNewStages.add(ns);
        const is = String(h.interviews?.stage || '').trim().toLowerCase();
        if (is) explicitNewStages.add(is);
    }

    for (const h of sortedHistory) {
        if (!h) continue;
        const evtDate = h.event_date || h.created_at || null;
        const oldKey = normalizeStatusKey(h.old_status);
        const newKey = normalizeStatusKey(h.new_status);

        if (INITIAL_EVENT_TYPES.has(h.event_type) && evtDate && !stageDates.applied) {
            stageDates.applied = evtDate;
        }

        // Only fall back to old_status when it never appears as an explicit new_status
        // AND this row is a forward or terminal transition (never a backwards/backdated row).
        if (oldKey && STAGE_META_BY_KEY.has(oldKey) && !explicitNewStatuses.has(oldKey)) {
            const oldIdx = STAGE_META_BY_KEY.get(oldKey).idx;
            const isForwardOrTerminal =
                Object.prototype.hasOwnProperty.call(TERMINAL_OUTCOMES, newKey) ||
                (STAGE_META_BY_KEY.has(newKey) && STAGE_META_BY_KEY.get(newKey).idx > oldIdx);
            if (isForwardOrTerminal) {
                recordVisited(oldKey, evtDate, false);
            }
        }

        if (newKey && STAGE_META_BY_KEY.has(newKey)) {
            recordVisited(newKey, evtDate, true);
        } else if (newKey && Object.prototype.hasOwnProperty.call(TERMINAL_OUTCOMES, newKey)) {
            if (evtDate) {
                stageDates[newKey] = evtDate;
            }
        }

        const oldStageLower = String(h.old_stage || '').trim().toLowerCase();
        if (h.old_stage && !explicitNewStages.has(oldStageLower) && newKey !== 'applied') {
            recordInterviewStage(h.old_stage);
        }
        if (h.new_stage) recordInterviewStage(h.new_stage);
        if (h.interviews?.stage) recordInterviewStage(h.interviews.stage);

        if (h.event_type === 'Interview' || h.interview_id != null) {
            recordVisited('interviewing', evtDate, false);
        }
    }

    const interviewRounds = [];
    const eventDayKeys = new Set();

    // Linked Dashboard interview calendar events & Interview Insights
    if (appId != null) {
        const numericAppId = Number(appId);
        const nowEndOfDayTs = new Date(now).getTime();

        const linkedInterviewEvents = [...(events || [])]
            .filter(
                (evt) =>
                    evt?.type === 'interview' &&
                    evt?.status !== 'canceled' &&
                    evt?.application_id != null &&
                    Number(evt.application_id) === numericAppId
            )
            .sort((a, b) => {
                const ta = toTimestamp(a?.date);
                const tb = toTimestamp(b?.date);
                if (!Number.isNaN(ta) && !Number.isNaN(tb) && ta !== tb) return ta - tb;
                return (Number(a?.id) || 0) - (Number(b?.id) || 0);
            });

        for (const evt of linkedInterviewEvents) {
            const evtTs = toTimestamp(evt.date);
            const upcoming = !Number.isNaN(evtTs) && evtTs > nowEndOfDayTs;
            const dayKey = toDayKey(evt.date);
            if (dayKey) eventDayKeys.add(dayKey);

            interviewRounds.push({
                id: `event-${evt.id ?? interviewRounds.length}`,
                label: String(evt.title || 'Interview').trim() || 'Interview',
                date: evt.date || null,
                dayKey,
                source: 'event',
                upcoming,
            });

            if (!upcoming) {
                recordVisited('interviewing', evt.date || null, false);
            }
        }

        const sortedInsights = [...(interviews || [])]
            .filter((insight) => insight?.application_id != null && Number(insight.application_id) === numericAppId)
            .sort((a, b) => {
                const ta = toTimestamp(a?.date);
                const tb = toTimestamp(b?.date);
                if (!Number.isNaN(ta) && !Number.isNaN(tb) && ta !== tb) return ta - tb;
                return (Number(a?.id) || 0) - (Number(b?.id) || 0);
            });

        for (const insight of sortedInsights) {
            recordVisited('interviewing', insight.date || null, false);
            if (insight.stage) recordInterviewStage(insight.stage);

            const dayKey = toDayKey(insight.date);
            if (dayKey && eventDayKeys.has(dayKey)) {
                // Same-day calendar event already represents this round — enrich if event had generic title
                const matchingEvt = interviewRounds.find((r) => r.source === 'event' && r.dayKey === dayKey);
                if (matchingEvt && insight.stage && matchingEvt.label.toLowerCase() === 'interview') {
                    matchingEvt.label = String(insight.stage).trim();
                }
            } else {
                interviewRounds.push({
                    id: `insight-${insight.id ?? interviewRounds.length}`,
                    label: String(insight.stage || 'Interview').trim() || 'Interview',
                    date: insight.date || null,
                    dayKey,
                    source: 'insight',
                    upcoming: false,
                });
            }
        }
    }

    interviewRounds.sort((a, b) => {
        const ta = toTimestamp(a?.date);
        const tb = toTimestamp(b?.date);
        if (!Number.isNaN(ta) && !Number.isNaN(tb) && ta !== tb) return ta - tb;
        return 0;
    });

    const completedInterviewCount = interviewRounds.filter((r) => !r.upcoming).length;
    const upcomingInterviewCount = interviewRounds.filter((r) => r.upcoming).length;

    if (currentStage) {
        recordInterviewStage(currentStage);
    }

    if (!isTerminal) {
        recordVisited(currentKey, null, false);
        // Keep the current active step at the leading edge of visitedOrder
        if (visitedOrder[visitedOrder.length - 1] !== currentKey) {
            const idx = visitedOrder.indexOf(currentKey);
            if (idx !== -1) {
                visitedOrder.splice(idx, 1);
                visitedOrder.push(currentKey);
            }
        }
    }

    const visitedCanonicalIndices = visitedOrder.map((k) => STAGE_META_BY_KEY.get(k).idx);
    const isOutOfOrder = !isStrictlyIncreasing(visitedCanonicalIndices);
    const maxVisitedIdx = visitedCanonicalIndices.reduce((max, idx) => Math.max(max, idx), 0);

    const makeStageNode = (stage, state) => ({
        key: stage.key,
        label: stage.label,
        state,
        isTerminal: false,
        date: state === 'done' || state === 'active' ? (stageDates[stage.key] || null) : null,
        stages: stage.key === 'interviewing' ? interviewStages : [],
        interviewRounds: stage.key === 'interviewing' ? interviewRounds : [],
        completedInterviewCount: stage.key === 'interviewing' ? completedInterviewCount : 0,
        upcomingInterviewCount: stage.key === 'interviewing' ? upcomingInterviewCount : 0,
    });

    const rawSteps = [];

    if (isOutOfOrder) {
        // True chronological order for visited stages, followed by terminal (if any) and higher unreached stages
        for (const key of visitedOrder) {
            const stage = STAGE_META_BY_KEY.get(key);
            const state = !isTerminal && key === currentKey ? 'active' : 'done';
            rawSteps.push(makeStageNode(stage, state));
        }

        if (isTerminal) {
            const terminalMeta = TERMINAL_OUTCOMES[currentKey];
            rawSteps.push({
                key: terminalMeta.key,
                label: terminalMeta.label,
                state: terminalMeta.key,
                isTerminal: true,
                date: stageDates[terminalMeta.key] || null,
                stages: [],
                interviewRounds: [],
                completedInterviewCount: 0,
                upcomingInterviewCount: 0,
            });
        }

        for (let i = maxVisitedIdx + 1; i < PIPELINE_STAGES.length; i += 1) {
            const stage = PIPELINE_STAGES[i];
            if (!visitedSet.has(stage.key)) {
                rawSteps.push(makeStageNode(stage, isTerminal ? 'unreached' : 'future'));
            }
        }
    } else if (isTerminal) {
        for (let i = 0; i <= maxVisitedIdx; i += 1) {
            const stage = PIPELINE_STAGES[i];
            rawSteps.push(makeStageNode(stage, visitedSet.has(stage.key) ? 'done' : 'bypassed'));
        }

        const terminalMeta = TERMINAL_OUTCOMES[currentKey];
        rawSteps.push({
            key: terminalMeta.key,
            label: terminalMeta.label,
            state: terminalMeta.key,
            isTerminal: true,
            date: stageDates[terminalMeta.key] || null,
            stages: [],
            interviewRounds: [],
            completedInterviewCount: 0,
            upcomingInterviewCount: 0,
        });

        for (let i = maxVisitedIdx + 1; i < PIPELINE_STAGES.length; i += 1) {
            rawSteps.push(makeStageNode(PIPELINE_STAGES[i], 'unreached'));
        }
    } else {
        const currentIdx = STAGE_META_BY_KEY.get(currentKey)?.idx ?? 0;

        for (let i = 0; i < PIPELINE_STAGES.length; i += 1) {
            const stage = PIPELINE_STAGES[i];
            let state;
            if (i < currentIdx) {
                state = visitedSet.has(stage.key) ? 'done' : 'bypassed';
            } else if (i === currentIdx) {
                state = 'active';
            } else {
                state = 'future';
            }
            rawSteps.push(makeStageNode(stage, state));
        }
    }

    const steps = rawSteps.map((step, idx) => {
        const next = rawSteps[idx + 1];
        if (!next) {
            return { ...step, connectorToNext: null };
        }

        let connectorToNext;
        if (next.isTerminal) {
            connectorToNext = next.key;
        } else if (step.isTerminal || next.state === 'unreached') {
            connectorToNext = 'unreached';
        } else if (next.state === 'future') {
            connectorToNext = 'future';
        } else if (step.state === 'bypassed' || next.state === 'bypassed') {
            connectorToNext = 'bypassed';
        } else {
            connectorToNext = 'done';
        }

        return { ...step, connectorToNext };
    });

    return {
        steps,
        isTerminal,
        isOutOfOrder,
        currentKey,
        interviewStages,
        interviewRounds,
        completedInterviewCount,
        upcomingInterviewCount,
    };
}
