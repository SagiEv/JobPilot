const notificationsRepo = require('../repositories/notifications.repository');
const applicationRepo = require('../repositories/applications.repository');
const applicationHistoryRepo = require('../repositories/applicationHistory.repository');
const emailLogsRepo = require('../repositories/emailLogs.repository');
const applicationHistoryService = require('./applicationHistory.service');
const applicationsService = require('./applications.service');
const { findMatchingApplication } = require('../utils/applicationMatcher.util');
const AppError = require('../utils/AppError');

const isNotificationReverted = (notif) =>
    Boolean(notif?.reverted || notif?.metadata?.reverted || notif?.title?.startsWith('[Reverted]'));

const isSuggestionResolved = (notif) =>
    notif?.type === 'email_app_suggestion' &&
    ['dismissed', 'accepted'].includes(notif?.metadata?.suggestion_status);

const getNotifications = async (userId, supabaseClient) => {
    const { data, error } = await notificationsRepo.findByUser(userId, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);
    return (data || []).filter((n) => !isNotificationReverted(n) && !isSuggestionResolved(n));
};

const createNotification = async (notificationData, supabaseClient) => {
    return await notificationsRepo.insert(notificationData, supabaseClient);
};

const getRecentByType = async (userId, type, days, supabaseClient) => {
    if (typeof notificationsRepo.findRecentByType !== 'function') {
        return [];
    }
    const res = await notificationsRepo.findRecentByType(userId, type, days, supabaseClient);
    return Array.isArray(res?.data) ? [...res.data] : [];
};

const getUnreadCount = async (userId, supabaseClient) => {
    const { count, error } = await notificationsRepo.countUnread(userId, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);
    return count;
};

const markAsRead = async (userId, notificationId, supabaseClient) => {
    const { error } = await notificationsRepo.markRead(userId, notificationId, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);
    return { success: true };
};

const markAllAsRead = async (userId, supabaseClient) => {
    const { error } = await notificationsRepo.markAllRead(userId, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);
    return { success: true };
};

const revertNotification = async (userId, notificationId, supabaseClient) => {
    const { data: notif, error: notifErr } = await notificationsRepo.findById(userId, notificationId, supabaseClient);
    if (notifErr || !notif) throw new AppError('Notification not found', 404);

    const isReverted = notif.reverted || notif.metadata?.reverted || notif.title?.startsWith('[Reverted]');
    if (isReverted) {
        throw new AppError('Notification has already been reverted', 400);
    }
    if (!notif.application_id) {
        throw new AppError('Notification is not associated with an application', 400);
    }

    const appId = notif.application_id;
    const { data: app, error: appErr } = await applicationRepo.findById(userId, appId, supabaseClient);
    if (appErr || !app) throw new AppError('Application not found', 404);

    // Undo an auto-created LinkedIn application by deleting the created record
    if (notif.type === 'email_app_created') {
        const deletedSnapshot = {
            company: app.company,
            role_id: app.role_id,
            location: app.location || '',
            link: app.link || '',
            info: app.info || '',
            date: app.date || notif.metadata?.date || new Date().toISOString(),
            status: app.status || 'Applied',
            stage: app.stage || '',
            ...(app.fit_score_deterministic != null ? { fit_score_deterministic: app.fit_score_deterministic } : {}),
            ...(app.fit_analysis_ai != null ? { fit_analysis_ai: app.fit_analysis_ai } : {}),
        };

        await applicationsService.deleteApplication(userId, appId, supabaseClient);

        const newMetadata = {
            ...(notif.metadata || {}),
            reverted: true,
            reverted_at: new Date().toISOString(),
            deleted_snapshot: deletedSnapshot,
        };

        const updatedNotifRes = await notificationsRepo.update(userId, notificationId, {
            reverted: true,
            metadata: newMetadata,
            read: true,
        }, supabaseClient);

        if (updatedNotifRes.error && (updatedNotifRes.error.message?.includes('column') || updatedNotifRes.error.code === '42703')) {
            await notificationsRepo.update(userId, notificationId, {
                read: true,
                title: notif.title.startsWith('[Reverted]') ? notif.title : `[Reverted] ${notif.title}`,
            }, supabaseClient);
        }

        return {
            success: true,
            action: 'deleted',
            deletedCompany: app.company,
            deletedRole: app.role_id,
            applicationId: appId,
            notificationId,
        };
    }

    // Fetch history for this application
    const history = await applicationHistoryService.getHistoryByApplicationId(appId, supabaseClient);

    // Determine target previous status
    let previousStatus = notif.metadata?.previous_status;
    let autoEvent = null;

    if (history && history.length > 0) {
        autoEvent = history.find(h =>
            h.notes?.includes('Status auto-updated based on email') ||
            (h.new_status && notif.body?.includes(`"${h.new_status}"`))
        );
        if (!previousStatus && autoEvent) {
            previousStatus = autoEvent.old_status;
        }
    }

    if (!previousStatus) {
        previousStatus = 'Applied';
    }

    // Determine target previous date (preserving full ISO timestamp precision)
    let previousDate = notif.metadata?.previous_date;
    if (!previousDate && history && history.length > 0) {
        const remaining = history.filter(h => h.id !== autoEvent?.id);
        if (remaining.length > 0) {
            const sortedRemaining = [...remaining].sort((a, b) => {
                const tsA = new Date(a.event_date || a.created_at || 0).getTime();
                const tsB = new Date(b.event_date || b.created_at || 0).getTime();
                if (tsB !== tsA) return tsB - tsA;
                return b.id - a.id;
            });
            if (sortedRemaining[0]?.event_date) {
                previousDate = sortedRemaining[0].event_date;
            }
        }
    }
    if (!previousDate) {
        previousDate = app.date || new Date().toISOString();
    }

    const currentStatus = app.status;

    // Remove the auto-updated history event so it does not appear in the Activity Log
    if (autoEvent) {
        await applicationHistoryRepo.remove(autoEvent.id, supabaseClient);
    }

    // Update application record back to previous status and previous date
    const remainingHistory = (history || []).filter(h => h.id !== autoEvent?.id);
    const revertedLastStatusDate = (
        typeof applicationsService.computeLatestStatusDate === 'function'
            ? applicationsService.computeLatestStatusDate(remainingHistory, previousDate)
            : null
    ) || previousDate;

    const updatePayload = {
        status: previousStatus,
        date: previousDate,
        last_status_date: revertedLastStatusDate
    };
    if (previousStatus.toLowerCase() !== 'rejected') {
        updatePayload.rejection_reason = null;
        updatePayload.automatic_rejection = false;
    }
    await applicationRepo.update(userId, appId, updatePayload, supabaseClient);

    // Mark notification as reverted
    const newMetadata = {
        ...(notif.metadata || {}),
        previous_status: previousStatus,
        previous_date: previousDate,
        original_status_before_revert: currentStatus,
        reverted: true,
        reverted_at: new Date().toISOString()
    };

    let updatedNotifRes = await notificationsRepo.update(userId, notificationId, {
        reverted: true,
        metadata: newMetadata,
        read: true
    }, supabaseClient);

    if (updatedNotifRes.error && (updatedNotifRes.error.message?.includes('column') || updatedNotifRes.error.code === '42703')) {
        await notificationsRepo.update(userId, notificationId, {
            read: true,
            title: notif.title.startsWith('[Reverted]') ? notif.title : `[Reverted] ${notif.title}`
        }, supabaseClient);
    }

    return {
        success: true,
        previousStatus,
        originalStatus: currentStatus,
        applicationId: appId,
        notificationId
    };
};

const unrevertNotification = async (userId, notificationId, supabaseClient) => {
    const { data: notif, error: notifErr } = await notificationsRepo.findById(userId, notificationId, supabaseClient);
    if (notifErr || !notif) throw new AppError('Notification not found', 404);

    const isReverted = notif.reverted || notif.metadata?.reverted || notif.title?.startsWith('[Reverted]');
    if (!isReverted) {
        throw new AppError('Notification is not in a reverted state', 400);
    }
    if (notif.type === 'email_app_created') {
        const snapshot = notif.metadata?.deleted_snapshot;
        if (!snapshot || !snapshot.company || !snapshot.role_id) {
            throw new AppError('Cannot restore auto-added application: missing snapshot', 400);
        }
        const restoredApp = await applicationsService.createApplication(userId, snapshot, supabaseClient);

        const newMetadata = {
            ...(notif.metadata || {}),
            reverted: false,
            unreverted_at: new Date().toISOString(),
        };

        const updateRes = await notificationsRepo.update(userId, notificationId, {
            application_id: restoredApp.id,
            reverted: false,
            metadata: newMetadata,
        }, supabaseClient);

        if (updateRes.error && (updateRes.error.message?.includes('column') || updateRes.error.code === '42703')) {
            const cleanTitle = notif.title.replace(/^\[Reverted\]\s*/, '');
            await notificationsRepo.update(userId, notificationId, {
                application_id: restoredApp.id,
                title: cleanTitle,
            }, supabaseClient);
        }

        return {
            success: true,
            action: 'restored',
            restoredStatus: restoredApp.status || 'Applied',
            applicationId: restoredApp.id,
            notificationId,
        };
    }

    if (!notif.application_id) {
        throw new AppError('Notification is not associated with an application', 400);
    }

    const appId = notif.application_id;
    const { data: app, error: appErr } = await applicationRepo.findById(userId, appId, supabaseClient);
    if (appErr || !app) throw new AppError('Application not found', 404);

    const restoreStatus = notif.metadata?.original_status_before_revert ||
        notif.metadata?.new_status ||
        (notif.body?.match(/Status updated to "([^"]+)"/)?.[1]) ||
        'Rejected';

    const restoreDate = notif.metadata?.event_date || new Date().toISOString();

    await applicationsService.updateApplication(userId, appId, {
        status: restoreStatus,
        event_date: restoreDate,
        notes: `Restored auto-detected status "${restoreStatus}" after undoing revert.`
    }, supabaseClient);

    const newMetadata = {
        ...(notif.metadata || {}),
        reverted: false,
        unreverted_at: new Date().toISOString()
    };

    let updateRes = await notificationsRepo.update(userId, notificationId, {
        reverted: false,
        metadata: newMetadata
    }, supabaseClient);

    if (updateRes.error && (updateRes.error.message?.includes('column') || updateRes.error.code === '42703')) {
        const cleanTitle = notif.title.replace(/^\[Reverted\]\s*/, '');
        await notificationsRepo.update(userId, notificationId, {
            title: cleanTitle
        }, supabaseClient);
    }

    return {
        success: true,
        restoredStatus: restoreStatus,
        applicationId: appId,
        notificationId
    };
};

const dismissSuggestion = async (userId, notificationId, supabaseClient) => {
    const { data: notif, error: notifErr } = await notificationsRepo.findById(userId, notificationId, supabaseClient);
    if (notifErr || !notif) throw new AppError('Notification not found', 404);
    if (notif.type !== 'email_app_suggestion') {
        throw new AppError('Only application suggestions can be dismissed', 400);
    }

    const newMetadata = {
        ...(notif.metadata || {}),
        suggestion_status: 'dismissed',
        dismissed_at: new Date().toISOString(),
    };

    const { error } = await notificationsRepo.update(userId, notificationId, {
        read: true,
        metadata: newMetadata,
    }, supabaseClient);

    if (error) throw new AppError(error.message, error.status || 400, error.code);
    return { success: true, notificationId, status: 'dismissed' };
};

const acceptSuggestion = async (userId, notificationId, { applicationId } = {}, supabaseClient) => {
    const { data: notif, error: notifErr } = await notificationsRepo.findById(userId, notificationId, supabaseClient);
    if (notifErr || !notif) throw new AppError('Notification not found', 404);
    if (notif.type !== 'email_app_suggestion') {
        throw new AppError('Only application suggestions can be accepted', 400);
    }

    const resolvedAppId = applicationId ? Number(applicationId) : (notif.application_id || null);

    // Idempotent: already auto-resolved when the matching application was created
    if (
        notif.metadata?.suggestion_status === 'accepted' &&
        (!resolvedAppId || Number(notif.application_id || notif.metadata?.accepted_application_id) === resolvedAppId)
    ) {
        return {
            success: true,
            notificationId,
            applicationId: resolvedAppId || notif.application_id || null,
            status: 'accepted',
        };
    }

    const newMetadata = {
        ...(notif.metadata || {}),
        suggestion_status: 'accepted',
        accepted_at: new Date().toISOString(),
        accepted_application_id: resolvedAppId,
    };

    const { error } = await notificationsRepo.update(userId, notificationId, {
        read: true,
        application_id: resolvedAppId,
        metadata: newMetadata,
    }, supabaseClient);

    if (error) throw new AppError(error.message, error.status || 400, error.code);

    // Best-effort retro-link the originating email_logs row to the newly created application
    if (resolvedAppId && notif.metadata?.message_id && typeof emailLogsRepo.updateApplicationByMessageId === 'function') {
        try {
            await emailLogsRepo.updateApplicationByMessageId(
                userId,
                notif.metadata.message_id,
                resolvedAppId,
                notif.metadata.company,
                notif.metadata.role_id,
                supabaseClient
            );
        } catch {
            // Non-fatal: email log may have aged out of retention
        }
    }

    return { success: true, notificationId, applicationId: resolvedAppId, status: 'accepted' };
};

/**
 * Automatically resolve any pending `email_app_suggestion` notifications that match
 * newly created application(s) (e.g. user manually added a suggested application on
 * the Applications page or via spreadsheet import rather than clicking the notification).
 */
const resolveMatchingSuggestionsForApplications = async (userId, createdApps, supabaseClient) => {
    const apps = (Array.isArray(createdApps) ? createdApps : [createdApps]).filter((a) => a && a.id);
    if (
        !userId ||
        apps.length === 0 ||
        !supabaseClient ||
        typeof notificationsRepo.findRecentByType !== 'function'
    ) {
        return { resolvedIds: [] };
    }

    const { data: recentSuggestions, error } = await notificationsRepo.findRecentByType(
        userId,
        'email_app_suggestion',
        14,
        supabaseClient
    );
    if (error || !Array.isArray(recentSuggestions) || recentSuggestions.length === 0) {
        return { resolvedIds: [] };
    }

    const pendingSuggestions = recentSuggestions.filter(
        (n) => !isNotificationReverted(n) && !isSuggestionResolved(n)
    );
    if (pendingSuggestions.length === 0) {
        return { resolvedIds: [] };
    }

    const resolvedIds = [];
    for (const notif of pendingSuggestions) {
        const meta = notif.metadata || {};
        const candidate = {
            company: meta.company || '',
            roleTitle: meta.role_id || '',
            jobId: meta.job_id || null,
            link: meta.link || '',
            date: meta.date || notif.created_at || new Date().toISOString(),
        };
        if (!candidate.company && !candidate.jobId && !candidate.link) continue;

        const match = findMatchingApplication(candidate, apps);
        if (!match?.app?.id) continue;

        const matchedAppId = Number(match.app.id);
        const newMetadata = {
            ...meta,
            suggestion_status: 'accepted',
            accepted_at: new Date().toISOString(),
            accepted_application_id: matchedAppId,
            auto_resolved_on_manual_add: true,
        };

        const updateRes = await notificationsRepo.update(userId, notif.id, {
            read: true,
            application_id: matchedAppId,
            metadata: newMetadata,
        }, supabaseClient);

        if (!updateRes?.error) {
            resolvedIds.push(notif.id);
            if (meta.message_id && typeof emailLogsRepo.updateApplicationByMessageId === 'function') {
                try {
                    await emailLogsRepo.updateApplicationByMessageId(
                        userId,
                        meta.message_id,
                        matchedAppId,
                        meta.company,
                        meta.role_id,
                        supabaseClient
                    );
                } catch {
                    // Non-fatal: email log may have aged out of retention
                }
            }
        }
    }

    return { resolvedIds };
};

module.exports = {
    getNotifications,
    createNotification,
    getRecentByType,
    getUnreadCount,
    markAsRead,
    markAllAsRead,
    revertNotification,
    unrevertNotification,
    dismissSuggestion,
    acceptSuggestion,
    resolveMatchingSuggestionsForApplications,
};
