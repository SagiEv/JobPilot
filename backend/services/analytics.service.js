'use strict';

const applicationRepository = require('../repositories/applications.repository');
const applicationHistoryRepo = require('../repositories/applicationHistory.repository');
const AppError = require('../utils/AppError');
const analyticsCache = require('../utils/analyticsCache');
const logger = require('../utils/logger');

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

    const { data: history, error: histError } = await applicationHistoryRepo.findByAppIds(appIds, supabaseClient);
    if (histError) throw new AppError(histError.message, histError.status || 400, histError.code);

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
    getAnalyticsMetrics,
    getDailyStats,
    computeAnalyticsMetricsFromRows,
};
