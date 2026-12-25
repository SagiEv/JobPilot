const applicationRepository = require('../repositories/applications.repository');
const AppError = require('../utils/AppError');
const applicationHistoryRepo = require('../repositories/applicationHistory.repository');
const applicationHistoryService = require('./applicationHistory.service');
const settingsService = require('./settings.service');
const fitAnalysisService = require('./fitAnalysis.service');
const analyticsCache = require('../utils/analyticsCache');
const logger = require('../utils/logger');
const { normalizeMultilineText } = require('../utils/textNormalizer');
const {
    formatDayInTimezone,
    getTodayInTimezone,
    parseDateToDay,
    resolveTimestampInTimezone,
} = require('../utils/timezone.util');

const METRICS_APPLICATION_COLUMNS = 'id, company, role_id, date, status, stage, last_status_date';
let loggedMissingAnalyticsRpc = false;

const isMissingRpcError = (error) => {
    if (!error) return false;
    const code = String(error.code || '');
    const message = String(error.message || '').toLowerCase();
    return code === 'PGRST202'
        || code === '42883'
        || message.includes('could not find the function')
        || (message.includes('get_user_analytics_metrics') && message.includes('does not exist'));
};

const EXPLICIT_STATUS_STAGE_EVENT_TYPES = new Set([
    'Status Change',
    'Stage Change',
    'Status & Stage Change',
]);

const INITIAL_STATUS_EVENT_TYPES = new Set([
    'Application Added',
    'Application Created',
    'Initial Import',
]);

const isIgnoredStatusEvent = (h) => String(h?.new_status || '').trim().toLowerCase() === 'ignored';

const computeLatestStatusDate = (historyRows = [], fallbackDate = null) => {
    let latestExplicitDate = null;
    let latestExplicitTs = -Infinity;
    let latestInitialDate = null;
    let latestInitialTs = -Infinity;

    for (const h of historyRows || []) {
        if (!h || isIgnoredStatusEvent(h)) continue;
        const dateToUse = h.event_date || h.created_at;
        if (!dateToUse) continue;
        const ts = new Date(dateToUse).getTime();
        if (Number.isNaN(ts)) continue;

        const isExplicit = (h.event_type && EXPLICIT_STATUS_STAGE_EVENT_TYPES.has(h.event_type))
            || (!h.event_type && (h.new_status != null || h.new_stage != null));
        const isInitial = Boolean(h.event_type && INITIAL_STATUS_EVENT_TYPES.has(h.event_type));

        if (isExplicit && ts > latestExplicitTs) {
            latestExplicitTs = ts;
            latestExplicitDate = dateToUse;
        } else if (isInitial && ts > latestInitialTs) {
            latestInitialTs = ts;
            latestInitialDate = dateToUse;
        }
    }

    return latestExplicitDate || latestInitialDate || fallbackDate || null;
};

const computeLatestActivityDate = (historyRows = [], fallbackDate = null, nowMs = Date.now()) => {
    let latestDate = null;
    let latestTs = -Infinity;

    for (const h of historyRows || []) {
        const dateToUse = h.event_date || h.created_at;
        if (!dateToUse) continue;
        const ts = new Date(dateToUse).getTime();
        if (Number.isNaN(ts)) continue;
        if (h.event_type === 'Interview' && ts > nowMs) continue;
        if (ts > latestTs) {
            latestTs = ts;
            latestDate = dateToUse;
        }
    }

    return latestDate || fallbackDate || null;
};

const getAllApplications = async (userId, supabaseClient, { slimArchived = false } = {}) => {
    const { data, error } =
        slimArchived && typeof applicationRepository.findAllSlimArchived === 'function'
            ? await applicationRepository.findAllSlimArchived(userId, supabaseClient)
            : await applicationRepository.findAll(userId, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);

    const appIds = data.map(a => a.id);
    if (appIds.length > 0) {
        const [historyRes, userTimezone] = await Promise.all([
            applicationHistoryRepo.findLatestDatesByAppIds(appIds, supabaseClient),
            resolveUserTimezone(userId, supabaseClient),
        ]);
        const { data: history, error: histError } = historyRes;
            
        if (!histError && history) {
            const nowMs = Date.now();
            const latestDates = {};
            const addedDates = {};
            const earliestDates = {};
            history.forEach(h => {
                const dateToUse = h.event_date || h.created_at;
                if (!dateToUse) return;
                const ts = new Date(dateToUse).getTime();
                if (isNaN(ts)) return;

                if (!(h.event_type === 'Interview' && ts > nowMs)) {
                    if (!latestDates[h.application_id] || ts > new Date(latestDates[h.application_id]).getTime()) {
                        latestDates[h.application_id] = dateToUse;
                    }
                }
                if (!earliestDates[h.application_id] || ts < new Date(earliestDates[h.application_id]).getTime()) {
                    earliestDates[h.application_id] = dateToUse;
                }
                if (h.event_type === 'Application Added') {
                    if (!addedDates[h.application_id] || ts < new Date(addedDates[h.application_id]).getTime()) {
                        addedDates[h.application_id] = dateToUse;
                    }
                }
            });
            data.forEach(app => {
                app.last_activity_date = latestDates[app.id] || app.last_status_date || app.date || app.created_at;
                app.last_status_date = app.last_status_date || app.date || app.created_at;

                let rawApplied = addedDates[app.id];
                if (!rawApplied) {
                    const candidates = [earliestDates[app.id], app.date, app.created_at]
                        .filter(Boolean)
                        .map(d => ({ raw: d, ts: new Date(d).getTime() }))
                        .filter(c => !isNaN(c.ts))
                        .sort((a, b) => a.ts - b.ts);
                    rawApplied = candidates[0]?.raw || app.date || app.created_at;
                }
                app.applied_date = normalizeDateToDay(rawApplied, userTimezone) || app.date || null;
            });
        } else {
            if (histError) {
                console.error('Failed to fetch application_history for enrichment:', histError);
            }
            data.forEach(app => {
                app.last_activity_date = app.last_status_date || app.date || app.created_at;
                app.last_status_date = app.last_status_date || app.date || app.created_at;
                app.applied_date = normalizeDateToDay(app.date || app.created_at, userTimezone) || app.date || null;
            });
        }
    }

    return data;
};

const getApplicationById = async (userId, id, supabaseClient) => {
    const { data, error } = await applicationRepository.findById(userId, id, supabaseClient);
    if (error || !data) {
        throw new AppError(error?.message || 'Application not found', error?.code === 'PGRST116' ? 404 : (error?.status || 404), error?.code);
    }
    return { ...data, info_omitted: false };
};

const inFlightCreations = new Map();

const normalizeDateToDay = (dateVal, userTimezone = 'UTC') => {
    if (!dateVal) return '';
    return formatDayInTimezone(dateVal, userTimezone) || String(dateVal).trim().slice(0, 10);
};

/**
 * Resolve the user's configured timezone from settings, falling back safely to UTC
 * if settings cannot be fetched (e.g. partial test mocks).
 */
const resolveUserTimezone = async (userId, supabaseClient) => {
    if (!userId || !supabaseClient) return 'UTC';
    try {
        const settings = await settingsService.getSettings(userId, supabaseClient);
        return settings?.timezone || 'Asia/Jerusalem';
    } catch {
        return 'UTC';
    }
};

/**
 * Resolve an incoming date/datetime value into a canonical UTC ISO timestamp
 * using the user's configured timezone for "today" and start-of-day calculation.
 */
const resolveTimestamp = (dateVal, now = new Date(), userTimezone = 'UTC') => {
    return resolveTimestampInTimezone(dateVal, now, userTimezone);
};

const buildCreationKey = (userId, data = {}, userTimezone = 'UTC') => {
    const company = (data.company || '').trim().toLowerCase();
    const roleId = (data.role_id || '').trim().toLowerCase();
    if (!company || !roleId) return null;
    const day = normalizeDateToDay(data.date, userTimezone) || getTodayInTimezone(userTimezone);
    return `${userId}:${company}:${roleId}:${day}`;
};

const normalizeApplicationTextFields = (payload = {}) => {
    if (typeof payload.info === 'string') {
        payload.info = normalizeMultilineText(payload.info);
    }
    if (typeof payload.rejection_reason === 'string') {
        payload.rejection_reason = normalizeMultilineText(payload.rejection_reason);
    }
    return payload;
};

const markDeduplicated = (app) => {
    if (!app || typeof app !== 'object') return app;
    const copy = { ...app };
    Object.defineProperty(copy, '_wasDeduplicated', {
        value: true,
        enumerable: false,
        configurable: true
    });
    return copy;
};

const createApplication = async (userId, data = {}, supabaseClient, options = {}) => {
    const preKey = buildCreationKey(userId, data, 'UTC');
    if (preKey && inFlightCreations.has(preKey)) {
        const coalescedApp = await inFlightCreations.get(preKey);
        return markDeduplicated(coalescedApp);
    }

    let tzKey = null;
    const performCreate = async () => {
        const userTimezone = await resolveUserTimezone(userId, supabaseClient);
        const payload = normalizeApplicationTextFields({ ...data });
        if (payload.date) {
            payload.date = resolveTimestamp(payload.date, new Date(), userTimezone);
            if (payload.last_status_date === undefined) {
                payload.last_status_date = payload.date;
            }
        }

        const resolvedKey = buildCreationKey(userId, payload, userTimezone);
        if (resolvedKey && resolvedKey !== preKey) {
            if (inFlightCreations.has(resolvedKey)) {
                const coalescedApp = await inFlightCreations.get(resolvedKey);
                return markDeduplicated(coalescedApp);
            }
            tzKey = resolvedKey;
            inFlightCreations.set(resolvedKey, creationPromise);
        }

        if (typeof applicationRepository.findDuplicate === 'function') {
            const duplicateResult = await applicationRepository.findDuplicate(userId, payload, supabaseClient);
            if (duplicateResult?.data) {
                return markDeduplicated(duplicateResult.data);
            }
        }

        const jdText = typeof payload.info === 'string' ? payload.info.trim() : '';
        const shouldRunFit = Boolean(jdText) && options?.skipFitAnalysis !== true;
        let resolvedFitContext = options?.fitContext || null;

        if (shouldRunFit && payload.fit_score_deterministic == null) {
            try {
                if (!resolvedFitContext) {
                    resolvedFitContext = await fitAnalysisService.getFitContext(userId, supabaseClient);
                }
                const scoreData = fitAnalysisService.calculateDeterministicFit(
                    resolvedFitContext.candidateData,
                    jdText
                );
                payload.fit_score_deterministic = scoreData.score;
            } catch (err) {
                console.error('Error calculating deterministic fit:', err);
            }
        }

        const { data: newApp, error } = await applicationRepository.create(userId, payload, supabaseClient);
        if (error) throw new AppError(error.message, error.status || 400, error.code);

        // Log creation
        await applicationHistoryService.logChange(
            newApp.id,
            'Application Added',
            null,
            newApp.status,
            null,
            newApp.stage,
            'Application created',
            '', null, newApp.date || null, supabaseClient
        );

        analyticsCache.invalidate(userId);

        // Best-effort: auto-resolve any pending email_app_suggestion matching this new application
        try {
            const notificationsService = require('./notifications.service');
            if (typeof notificationsService.resolveMatchingSuggestionsForApplications === 'function') {
                await notificationsService.resolveMatchingSuggestionsForApplications(userId, newApp, supabaseClient);
            }
        } catch (err) {
            logger.warn?.(`Non-fatal: failed to auto-resolve matching suggestions for app ${newApp.id}: ${err.message}`);
        }

        if (
            shouldRunFit &&
            payload.fit_analysis_ai == null &&
            payload.fit_score_deterministic != null
        ) {
            fitAnalysisService.triggerAsyncAiAnalysis(
                userId,
                newApp.id,
                jdText,
                supabaseClient,
                resolvedFitContext
            );
        }

        return newApp;
    };

    const creationPromise = performCreate();
    if (preKey) {
        inFlightCreations.set(preKey, creationPromise);
    }

    try {
        return await creationPromise;
    } finally {
        if (preKey) {
            inFlightCreations.delete(preKey);
        }
        if (tzKey) {
            inFlightCreations.delete(tzKey);
        }
    }
};

const updateApplication = async (userId, id, data, supabaseClient) => {
    // Fetch existing application
    const { data: oldApp } = await applicationRepository.findById(userId, id, supabaseClient);
    if (!oldApp) throw new AppError("Application not found", 400);
    
    // Extract event_date and conflict_resolution so they're not saved directly in applications table
    const { event_date, conflict_resolution, notes: rawNotes, with_who, ...rawUpdateData } = data;
    const updateData = normalizeApplicationTextFields({ ...rawUpdateData });
    const notes = typeof rawNotes === 'string' ? normalizeMultilineText(rawNotes) : rawNotes;
    const userTimezone = await resolveUserTimezone(userId, supabaseClient);

    // We check if the update intends to change the status or stage
    const inputStatus = updateData.status !== undefined ? updateData.status : oldApp.status;
    const inputStage = updateData.stage !== undefined ? updateData.stage : oldApp.stage;
    
    const isStatusChange = oldApp.status !== inputStatus;
    const isStageChange = oldApp.stage !== inputStage;

    let latestActivityDate = null;

    // 1. Fetch history & log the change FIRST if status or stage changed
    if (isStatusChange || isStageChange) {
        const history = await applicationHistoryService.getHistoryByApplicationId(id, supabaseClient);

        let eventType = 'Status Change';
        if (isStatusChange && isStageChange) eventType = 'Status & Stage Change';
        else if (isStageChange) eventType = 'Stage Change';

        const resolvedEventDate = event_date ? resolveTimestamp(event_date, new Date(), userTimezone) : null;
        const targetDate = resolvedEventDate
            ? formatDayInTimezone(resolvedEventDate, userTimezone)
            : getTodayInTimezone(userTimezone);
        const existingEvent = history.find(h => {
            if (!h.event_date) return false;
            const hDate = formatDayInTimezone(h.event_date, userTimezone);
            return hDate === targetDate && (h.event_type === 'Status Change' || h.event_type === 'Stage Change' || h.event_type === 'Status & Stage Change');
        });

        if (existingEvent) {
            if (existingEvent.new_status === inputStatus && existingEvent.new_stage === inputStage) {
                // Exact duplicate: ignore new event
            } else {
                if (conflict_resolution === 'keep_both') {
                    await applicationHistoryService.logChange(
                        id,
                        eventType,
                        oldApp.status,
                        inputStatus,
                        oldApp.stage,
                        inputStage,
                        notes || '', with_who || '', null, resolvedEventDate, supabaseClient
                    );
                } else if (conflict_resolution === 'overwrite') {
                    await applicationHistoryService.updateHistory(existingEvent.id, {
                        event_type: eventType,
                        new_status: inputStatus,
                        new_stage: inputStage,
                        notes: notes !== undefined ? notes : existingEvent.notes,
                        with_who: with_who !== undefined ? with_who : existingEvent.with_who
                    }, supabaseClient);
                } else {
                    const error = new AppError('Conflicting event on this date', 400);
                    error.code = 'CONFLICTING_EVENT';
                    error.conflictData = { existingEvent, inputStatus, inputStage, targetDate };
                    throw error;
                }
            }
        } else {
            await applicationHistoryService.logChange(
                id,
                eventType,
                oldApp.status,
                inputStatus,
                oldApp.stage,
                inputStage,
                notes || '', with_who || '', null, resolvedEventDate, supabaseClient
            );
        }

        // 2. Recalculate latest status and stage from history
        const updatedHistory = await applicationHistoryService.getHistoryByApplicationId(id, supabaseClient);
        latestActivityDate = computeLatestActivityDate(updatedHistory, oldApp.date || oldApp.created_at);
        updateData.last_status_date = computeLatestStatusDate(
            updatedHistory,
            oldApp.last_status_date || oldApp.date || oldApp.created_at
        );
        const statusEvents = updatedHistory
            .filter(h => h.new_status != null)
            .sort((a, b) => {
                const tsA = new Date(a.event_date || a.created_at || 0).getTime();
                const tsB = new Date(b.event_date || b.created_at || 0).getTime();
                if (tsB !== tsA) {
                    return tsB - tsA;
                }
                return b.id - a.id;
            });

        if (statusEvents.length > 0) {
            const latestEvent = statusEvents[0];
            updateData.status = latestEvent.new_status;
            if (latestEvent.new_stage !== undefined) {
                updateData.stage = latestEvent.new_stage;
            }
        } else {
            // Fallback to input if no history exists (e.g. legacy apps)
            updateData.status = inputStatus;
            updateData.stage = inputStage;
        }
    } else {
        // Non-status/stage metadata update (e.g. retro-filling rejection reason): preserve current status/stage
        updateData.status = oldApp.status;
        updateData.stage = oldApp.stage;
    }

    // 3. Update the applications table with the true latest state
    if (updateData.status && updateData.status.toLowerCase() !== 'rejected') {
        updateData.rejection_reason = null;
        updateData.automatic_rejection = false;
    }

    // Run fit check if JD info is provided on an application that has not been scored yet
    // (e.g. LinkedIn auto-created app whose scrape failed and user later pastes the JD).
    const jdText = typeof updateData.info === 'string' ? updateData.info.trim() : '';
    const needsFitAnalysis = Boolean(
        jdText &&
        oldApp.fit_score_deterministic == null &&
        updateData.fit_score_deterministic == null
    );
    let resolvedFitContext = null;

    if (needsFitAnalysis) {
        try {
            resolvedFitContext = await fitAnalysisService.getFitContext(userId, supabaseClient);
            const scoreData = fitAnalysisService.calculateDeterministicFit(
                resolvedFitContext.candidateData,
                jdText
            );
            updateData.fit_score_deterministic = scoreData.score;
        } catch (err) {
            console.error('Error calculating deterministic fit on update:', err);
        }
    }

    const { data: updatedApp, error } = await applicationRepository.update(userId, id, updateData, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);

    analyticsCache.invalidate(userId);

    if (
        needsFitAnalysis &&
        oldApp.fit_analysis_ai == null &&
        updateData.fit_analysis_ai == null &&
        updateData.fit_score_deterministic != null
    ) {
        fitAnalysisService.triggerAsyncAiAnalysis(
            userId,
            updatedApp?.id ?? id,
            jdText,
            supabaseClient,
            resolvedFitContext
        );
    }

    if (updatedApp && latestActivityDate) {
        return { ...updatedApp, last_activity_date: latestActivityDate };
    }

    return updatedApp;
};

const deleteApplication = async (userId, id, supabaseClient) => {
    const { error } = await applicationRepository.remove(userId, id, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);
    analyticsCache.invalidate(userId);
    return { success: true };
};

const bulkCreateApplications = async (userId, applications, supabaseClient, updates = []) => {
    const userTimezone = await resolveUserTimezone(userId, supabaseClient);
    const now = new Date();
    const preparedApps = (applications || []).map((app) => {
        const normalized = normalizeApplicationTextFields({ ...app });
        if (normalized.date) {
            const parsedDay = parseDateToDay(normalized.date, userTimezone);
            normalized.date = parsedDay
                ? resolveTimestamp(parsedDay, now, userTimezone)
                : resolveTimestamp(normalized.date, now, userTimezone);
        }
        return {
            ...normalized,
            last_status_date: normalized.last_status_date || normalized.date || null,
        };
    });

    const validUpdates = Array.isArray(updates) ? updates.filter((u) => u && u.id != null) : [];
    let insertedData = [];
    if (preparedApps.length > 0 || validUpdates.length === 0) {
        const { data, error } = await applicationRepository.bulkInsert(userId, preparedApps, supabaseClient);
        if (error) {
            // Log internal details for debugging, but throw standard message
            console.error("Bulk Insert Error:", error);
            throw error;
        }
        insertedData = data || [];
    }

    if (insertedData.length > 0) {
        for (const app of insertedData) {
            await applicationHistoryService.logChange(
                app.id,
                'Application Added',
                null,
                app.status,
                null,
                app.stage,
                'Application imported',
                '', null, app.date || null, supabaseClient
            );
        }

        try {
            const notificationsService = require('./notifications.service');
            if (typeof notificationsService.resolveMatchingSuggestionsForApplications === 'function') {
                await notificationsService.resolveMatchingSuggestionsForApplications(userId, insertedData, supabaseClient);
            }
        } catch (err) {
            logger.warn?.(`Non-fatal: failed to auto-resolve matching suggestions on bulk import: ${err.message}`);
        }
    }

    let updatedCount = 0;
    for (const item of validUpdates) {
        const { id, ...rawPatch } = item;
        const patch = { ...rawPatch, conflict_resolution: 'overwrite' };
        if (patch.date) {
            const parsedDay = parseDateToDay(patch.date, userTimezone);
            patch.date = parsedDay
                ? resolveTimestamp(parsedDay, now, userTimezone)
                : resolveTimestamp(patch.date, now, userTimezone);
        }
        await updateApplication(userId, id, patch, supabaseClient);
        updatedCount += 1;
    }

    analyticsCache.invalidate(userId);
    if (validUpdates.length > 0) {
        return {
            success: true,
            count: insertedData.length + updatedCount,
            insertedCount: insertedData.length,
            updatedCount,
        };
    }
    return { success: true, count: insertedData.length };
};
const computeAnalyticsMetricsFromRows = async (userId, supabaseClient) => {
    const { data: apps, error: appError } = await applicationRepository.findAll(
        userId,
        supabaseClient,
        METRICS_APPLICATION_COLUMNS
    );
    if (appError) throw new AppError(appError.message, appError.status || 400, appError.code);

    if (!apps || apps.length === 0) {
        return {
            timeToReject: { averageDays: 0, count: 0 },
            timeToInterview: { averageDays: 0, count: 0 },
            timeToOffer: { averageDays: 0, count: 0 },
            interviewCycle: { averageDays: 0, count: 0 },
            longestInterviewCycle: { days: 0, company: '', role: '', outcome: '' },
            hrToTechnical: { averageDays: 0, count: 0 },
            technicalToFinal: { averageDays: 0, count: 0 },
            historicalInterviewAppIds: []
        };
    }

    const appIds = apps.map(a => a.id);

    // Fetch minimal history columns for user's applications
    const { data: history, error: histError } = await applicationHistoryRepo.findByAppIds(appIds, supabaseClient);
    if (histError) throw new AppError(histError.message, histError.status || 400, histError.code);

    // Index history by application_id in O(H) instead of O(A * H) filtering
    const historyByAppId = new Map();
    const historicalInterviewAppIdSet = new Set();

    for (const h of history || []) {
        let list = historyByAppId.get(h.application_id);
        if (!list) {
            list = [];
            historyByAppId.set(h.application_id, list);
        }
        list.push(h);

        if (
            h.application_id != null &&
            (
                h.new_status?.toLowerCase() === 'interviewing' ||
                h.event_type === 'Interview' ||
                h.interview_id != null
            )
        ) {
            historicalInterviewAppIdSet.add(h.application_id);
        }
    }

    // Helper to calculate days diff
    const calcDays = (start, end) => Math.ceil(Math.abs(new Date(end) - new Date(start)) / (1000 * 60 * 60 * 24));

    const metrics = {
        timeToReject: { totalDays: 0, count: 0 },
        timeToInterview: { totalDays: 0, count: 0 },
        timeToOffer: { totalDays: 0, count: 0 },
        interviewCycle: { totalDays: 0, count: 0 },
        hrToTechnical: { totalDays: 0, count: 0 },
        technicalToFinal: { totalDays: 0, count: 0 }
    };
    let longestInterviewCycle = { days: 0, company: '', role: '', outcome: '' };

    for (const app of apps) {
        const appHistory = historyByAppId.get(app.id) || [];
        const firstDate = (appHistory.length > 0 && appHistory[0].event_date) || app?.date;
        if (!firstDate) continue;

        let firstReject = null;
        let firstInterview = null;
        let firstOffer = null;
        let hrScreen = null;
        let techScreen = null;
        let finalScreen = null;

        for (const h of appHistory) {
            const newStatusLower = h.new_status?.toLowerCase();
            if (!firstReject && newStatusLower === 'rejected') {
                firstReject = h;
            }
            if (
                !firstInterview &&
                (newStatusLower === 'interviewing' || h.event_type === 'Interview' || h.interview_id != null)
            ) {
                firstInterview = h;
            }
            if (
                !firstOffer &&
                (newStatusLower === 'offer' || newStatusLower === 'hired' || newStatusLower === 'accepted')
            ) {
                firstOffer = h;
            }

            const newStageLower = h.new_stage?.toLowerCase();
            if (newStageLower) {
                if (!hrScreen && (newStageLower.includes('hr') || newStageLower.includes('recruiter'))) {
                    hrScreen = h;
                }
                if (!techScreen && newStageLower.includes('technical')) {
                    techScreen = h;
                }
                if (!finalScreen && newStageLower.includes('final')) {
                    finalScreen = h;
                }
            }
        }

        const appStatus = (app?.status || '').toLowerCase();
        const appStage = (app?.stage || '').toLowerCase();
        const hadInterview = Boolean(
            firstInterview ||
            appStatus.includes('interview') ||
            appStatus === 'offer' ||
            (appStage && appStage !== 'applied' && appStage !== 'none')
        );

        if (firstReject) {
            metrics.timeToReject.totalDays += calcDays(firstDate, firstReject.event_date);
            metrics.timeToReject.count++;
        }
        if (firstInterview) {
            metrics.timeToInterview.totalDays += calcDays(firstDate, firstInterview.event_date);
            metrics.timeToInterview.count++;
        }
        if (firstOffer) {
            metrics.timeToOffer.totalDays += calcDays(firstDate, firstOffer.event_date);
            metrics.timeToOffer.count++;
        }

        // Interview Cycle Duration: Only for applications that had an interview and reached a conclusion
        if (hadInterview) {
            let resolutionDate = null;
            let outcome = null;

            if (firstOffer) {
                resolutionDate = firstOffer.event_date;
                outcome = 'Offer';
            } else if (firstReject) {
                resolutionDate = firstReject.event_date;
                outcome = 'Rejected';
            } else if (['offer', 'hired', 'accepted'].includes(appStatus)) {
                resolutionDate = app.last_activity_date || app.last_status_date || app.date;
                outcome = 'Offer';
            } else if (appStatus.includes('reject')) {
                resolutionDate = app.last_activity_date || app.last_status_date || app.date;
                outcome = 'Rejected';
            }

            if (resolutionDate) {
                const cycleDays = calcDays(firstDate, resolutionDate);
                metrics.interviewCycle.totalDays += cycleDays;
                metrics.interviewCycle.count++;

                if (cycleDays >= longestInterviewCycle.days) {
                    longestInterviewCycle = {
                        days: cycleDays,
                        company: app?.company || '',
                        role: app?.role_id || '',
                        outcome
                    };
                }
            }
        }

        // Transitions within stages (legacy)
        if (hrScreen && techScreen && new Date(techScreen.event_date) >= new Date(hrScreen.event_date)) {
            metrics.hrToTechnical.totalDays += calcDays(hrScreen.event_date, techScreen.event_date);
            metrics.hrToTechnical.count++;
        }

        if (techScreen && finalScreen && new Date(finalScreen.event_date) >= new Date(techScreen.event_date)) {
            metrics.technicalToFinal.totalDays += calcDays(techScreen.event_date, finalScreen.event_date);
            metrics.technicalToFinal.count++;
        }
    }

    const formatMetric = (metric) => ({
        averageDays: metric.count > 0 ? Math.round(metric.totalDays / metric.count) : 0,
        count: metric.count
    });

    return {
        timeToReject: formatMetric(metrics.timeToReject),
        timeToInterview: formatMetric(metrics.timeToInterview),
        timeToOffer: formatMetric(metrics.timeToOffer),
        interviewCycle: formatMetric(metrics.interviewCycle),
        longestInterviewCycle,
        hrToTechnical: formatMetric(metrics.hrToTechnical),
        technicalToFinal: formatMetric(metrics.technicalToFinal),
        historicalInterviewAppIds: Array.from(historicalInterviewAppIdSet)
    };
};

const getAnalyticsMetrics = async (userId, supabaseClient) => {
    return analyticsCache.getOrCompute(userId, async () => {
        const rpcRes = typeof applicationRepository.getUserAnalyticsMetricsRpc === 'function'
            ? await applicationRepository.getUserAnalyticsMetricsRpc(userId, supabaseClient)
            : null;
        if (rpcRes) {
            const { data, error } = rpcRes;
            if (!error && data && typeof data === 'object' && data.timeToReject) {
                return data;
            }
            if (error && !isMissingRpcError(error)) {
                throw new AppError(error.message, error.status || 400, error.code);
            }
            if (error && !loggedMissingAnalyticsRpc) {
                loggedMissingAnalyticsRpc = true;
                logger.warn(
                    { code: error.code, message: error.message },
                    '[ANALYTICS] RPC get_user_analytics_metrics unavailable; falling back to JS aggregation'
                );
            }
        }

        return computeAnalyticsMetricsFromRows(userId, supabaseClient);
    });
};

const getDailyStats = async (userId, startIso, endIso, supabaseClient) => {
    const { data: apps, error: appsError } = await applicationRepository.findAll(userId, supabaseClient);
    if (appsError) throw new AppError(appsError.message, appsError.status || 400, appsError.code);
    
    if (!apps || apps.length === 0) {
        return { appliedToday: 0, rejectedToday: 0 };
    }
    
    const appIds = apps.map(a => a.id);
    
    const { data: history, error: histError } = await applicationHistoryRepo.findByAppIdsInDateRange(appIds, startIso, endIso, supabaseClient);

    if (histError) throw new AppError(histError.message, histError.status || 400, histError.code);

    let appliedToday = 0;
    let rejectedToday = 0;

    if (history) {
        history.forEach(event => {
            if (event.event_type === 'Application Added') appliedToday++;
            if (event.new_status === 'Rejected') rejectedToday++;
        });
    }

    return { appliedToday, rejectedToday };
};

module.exports = {
    getAllApplications,
    getApplicationById,
    createApplication,
    updateApplication,
    deleteApplication,
    bulkCreateApplications,
    getAnalyticsMetrics,
    getDailyStats,
    resolveTimestamp,
    computeLatestStatusDate
};