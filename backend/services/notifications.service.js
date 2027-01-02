const notificationsRepo = require('../repositories/notifications.repository');
const applicationRepo = require('../repositories/applications.repository');
const applicationHistoryRepo = require('../repositories/applicationHistory.repository');
const emailLogsRepo = require('../repositories/emailLogs.repository');
const eventsRepo = require('../repositories/events.repository');
const applicationHistoryService = require('./applicationHistory.service');
const applicationsService = require('./applications.service');
const eventsService = require('./events.service');
const { findMatchingApplication } = require('../utils/applicationMatcher.util');
const { matchExistingInterview } = require('../utils/interviewMatcher.util');
const { isDuplicateCalendarEvent } = require('../utils/emailEventExtractor.util');
const AppError = require('../utils/AppError');

const isNotificationReverted = (notif) =>
    Boolean(notif?.reverted || notif?.metadata?.reverted || notif?.title?.startsWith('[Reverted]'));

const SUGGESTION_TYPES = new Set([
    'email_app_suggestion',
    'email_interview_suggestion',
    'email_event_suggestion',
]);

const isSuggestionResolved = (notif) =>
    SUGGESTION_TYPES.has(notif?.type) &&
    ['dismissed', 'accepted'].includes(notif?.metadata?.suggestion_status);

const INTERVIEW_STATUS_TRANSITION_FROM = new Set(['applied', 'screening', 'assessment']);

const markNotificationRevertedSafe = async (userId, notificationId, notif, newMetadata, supabaseClient) => {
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
};

const markNotificationUnrevertedSafe = async (userId, notificationId, notif, updateFields, supabaseClient) => {
    const updateRes = await notificationsRepo.update(userId, notificationId, {
        ...updateFields,
        reverted: false,
    }, supabaseClient);

    if (updateRes.error && (updateRes.error.message?.includes('column') || updateRes.error.code === '42703')) {
        const cleanTitle = notif.title.replace(/^\[Reverted\]\s*/, '');
        const fallbackFields = { title: cleanTitle };
        if (Object.prototype.hasOwnProperty.call(updateFields, 'application_id')) {
            fallbackFields.application_id = updateFields.application_id;
        }
        await notificationsRepo.update(userId, notificationId, fallbackFields, supabaseClient);
    }
};

/**
 * Shared helper to revert an automated email status change on an application.
 */
const revertApplicationStatusChange = async (userId, appId, notif, statusMeta, supabaseClient) => {
    const { data: app, error: appErr } = await applicationRepo.findById(userId, appId, supabaseClient);
    if (appErr || !app) throw new AppError('Application not found', 404);

    const history = await applicationHistoryService.getHistoryByApplicationId(appId, supabaseClient);

    let previousStatus = statusMeta?.previous_status;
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

    let previousDate = statusMeta?.previous_date;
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

    if (autoEvent) {
        await applicationHistoryRepo.remove(autoEvent.id, supabaseClient);
    }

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

    return { previousStatus, previousDate, originalStatus: currentStatus };
};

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

const revertNotification = async (userId, notificationId, supabaseClient, options = {}) => {
    const { data: notif, error: notifErr } = await notificationsRepo.findById(userId, notificationId, supabaseClient);
    if (notifErr || !notif) throw new AppError('Notification not found', 404);

    const isReverted = notif.reverted || notif.metadata?.reverted || notif.title?.startsWith('[Reverted]');
    if (isReverted) {
        throw new AppError('Notification has already been reverted', 400);
    }

    // ── Undo auto-added interview (optionally also reverting status change) ──
    if (notif.type === 'email_interview_added') {
        const eventId = notif.metadata?.event_id;
        if (!eventId) {
            throw new AppError('Notification is not associated with a scheduled interview', 400);
        }

        let deletedEventSnapshot = notif.metadata?.event_snapshot || null;
        if (typeof eventsRepo.findById === 'function') {
            const { data: existingEv } = await eventsRepo.findById(userId, eventId, supabaseClient);
            if (existingEv) {
                deletedEventSnapshot = {
                    title: existingEv.title,
                    company: existingEv.company,
                    date: existingEv.date,
                    type: existingEv.type || 'interview',
                    details: existingEv.details || '',
                    interviewers: Array.isArray(existingEv.interviewers) ? existingEv.interviewers : [],
                    application_id: existingEv.application_id ?? notif.application_id ?? null,
                    allDay: Boolean(existingEv.allDay),
                    status: existingEv.status || 'scheduled',
                    ...(existingEv.external_uid ? { external_uid: existingEv.external_uid } : {}),
                    ...(existingEv.source ? { source: existingEv.source } : { source: 'email_auto' }),
                    ...(existingEv.source_email_message_id ? { source_email_message_id: existingEv.source_email_message_id } : {}),
                };
                await eventsService.deleteEvent(userId, eventId, supabaseClient);
            }
        } else {
            await eventsService.deleteEvent(userId, eventId, supabaseClient);
        }

        const statusMeta = notif.metadata?.status_changed || null;
        const requestedScope = options?.scope;
        const scope = requestedScope === 'interview_only' || requestedScope === 'both'
            ? requestedScope
            : (statusMeta ? 'both' : 'interview_only');

        let statusReverted = false;
        let previousStatus = null;
        let originalStatus = null;
        let previousDate = null;

        if (scope === 'both' && statusMeta && notif.application_id) {
            const res = await revertApplicationStatusChange(userId, notif.application_id, notif, statusMeta, supabaseClient);
            statusReverted = true;
            previousStatus = res.previousStatus;
            originalStatus = res.originalStatus;
            previousDate = res.previousDate;
        }

        const newMetadata = {
            ...(notif.metadata || {}),
            reverted: true,
            reverted_at: new Date().toISOString(),
            reverted_scope: scope,
            reverted_status: statusReverted,
            deleted_event_snapshot: deletedEventSnapshot,
            ...(statusReverted ? {
                previous_status: previousStatus,
                previous_date: previousDate,
                original_status_before_revert: originalStatus,
            } : {}),
        };

        await markNotificationRevertedSafe(userId, notificationId, notif, newMetadata, supabaseClient);

        return {
            success: true,
            action: 'interview_deleted',
            scope,
            statusReverted,
            previousStatus,
            originalStatus,
            eventId,
            deletedTitle: deletedEventSnapshot?.title || notif.metadata?.event_title || '',
            deletedCompany: deletedEventSnapshot?.company || notif.metadata?.company || '',
            applicationId: notif.application_id || null,
            notificationId,
        };
    }

    // ── Undo auto-updated interview (restore previous date/details/interviewers) ─
    if (notif.type === 'email_interview_updated') {
        const eventId = notif.metadata?.event_id;
        const prev = notif.metadata?.previous_snapshot;
        if (!eventId || !prev) {
            throw new AppError('Cannot revert interview update: missing snapshot', 400);
        }

        await eventsService.updateEvent(userId, eventId, {
            title: prev.title,
            date: prev.date,
            details: prev.details ?? '',
            interviewers: Array.isArray(prev.interviewers) ? prev.interviewers : [],
            status: prev.status || 'scheduled',
            cancelReason: prev.cancelReason || '',
        }, supabaseClient);

        const newMetadata = {
            ...(notif.metadata || {}),
            reverted: true,
            reverted_at: new Date().toISOString(),
        };

        await markNotificationRevertedSafe(userId, notificationId, notif, newMetadata, supabaseClient);

        return {
            success: true,
            action: 'interview_restored',
            eventId,
            applicationId: notif.application_id || null,
            notificationId,
        };
    }

    // ── Undo auto-canceled interview (restore to scheduled) ──────────────────
    if (notif.type === 'email_interview_canceled') {
        const eventId = notif.metadata?.event_id;
        if (!eventId) {
            throw new AppError('Notification is not associated with a scheduled interview', 400);
        }

        await eventsService.updateEvent(userId, eventId, {
            status: 'scheduled',
            cancelReason: '',
        }, supabaseClient);

        const newMetadata = {
            ...(notif.metadata || {}),
            reverted: true,
            reverted_at: new Date().toISOString(),
        };

        await markNotificationRevertedSafe(userId, notificationId, notif, newMetadata, supabaseClient);

        return {
            success: true,
            action: 'interview_uncanceled',
            eventId,
            applicationId: notif.application_id || null,
            notificationId,
        };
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

        await markNotificationRevertedSafe(userId, notificationId, notif, newMetadata, supabaseClient);

        return {
            success: true,
            action: 'deleted',
            deletedCompany: app.company,
            deletedRole: app.role_id,
            applicationId: appId,
            notificationId,
        };
    }

    const { previousStatus, previousDate, originalStatus: currentStatus } =
        await revertApplicationStatusChange(userId, appId, notif, notif.metadata, supabaseClient);

    // Mark notification as reverted
    const newMetadata = {
        ...(notif.metadata || {}),
        previous_status: previousStatus,
        previous_date: previousDate,
        original_status_before_revert: currentStatus,
        reverted: true,
        reverted_at: new Date().toISOString()
    };

    await markNotificationRevertedSafe(userId, notificationId, notif, newMetadata, supabaseClient);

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

    if (notif.type === 'email_interview_added') {
        const snapshot = notif.metadata?.deleted_event_snapshot;
        if (!snapshot || !snapshot.title || !snapshot.date) {
            throw new AppError('Cannot restore auto-added interview: missing snapshot', 400);
        }

        const restoredEvent = await eventsService.createEvent(userId, {
            ...snapshot,
            type: 'interview',
            source: snapshot.source || 'email_auto',
        }, supabaseClient);

        let restoredStatus = null;
        if (notif.metadata?.reverted_status && notif.application_id) {
            const statusMeta = notif.metadata?.status_changed || {};
            const targetStatus = notif.metadata?.original_status_before_revert || statusMeta.new_status || 'Interviewing';
            const restoreDate = statusMeta.event_date || new Date().toISOString();
            await applicationsService.updateApplication(userId, notif.application_id, {
                status: targetStatus,
                event_date: restoreDate,
                notes: `Restored auto-detected status "${targetStatus}" after undoing revert.`,
            }, supabaseClient);
            restoredStatus = targetStatus;
        }

        const newMetadata = {
            ...(notif.metadata || {}),
            event_id: restoredEvent.id,
            reverted: false,
            unreverted_at: new Date().toISOString(),
        };

        await markNotificationUnrevertedSafe(userId, notificationId, notif, { metadata: newMetadata }, supabaseClient);

        return {
            success: true,
            action: 'interview_recreated',
            eventId: restoredEvent.id,
            restoredStatus,
            applicationId: notif.application_id || null,
            notificationId,
        };
    }

    if (notif.type === 'email_interview_updated') {
        const eventId = notif.metadata?.event_id;
        const nextSnap = notif.metadata?.new_snapshot;
        if (!eventId || !nextSnap) {
            throw new AppError('Cannot reapply interview update: missing snapshot', 400);
        }

        await eventsService.updateEvent(userId, eventId, {
            title: nextSnap.title,
            date: nextSnap.date,
            details: nextSnap.details ?? '',
            interviewers: Array.isArray(nextSnap.interviewers) ? nextSnap.interviewers : [],
            status: nextSnap.status || 'scheduled',
        }, supabaseClient);

        const newMetadata = {
            ...(notif.metadata || {}),
            reverted: false,
            unreverted_at: new Date().toISOString(),
        };

        await markNotificationUnrevertedSafe(userId, notificationId, notif, { metadata: newMetadata }, supabaseClient);

        return {
            success: true,
            action: 'interview_update_reapplied',
            eventId,
            applicationId: notif.application_id || null,
            notificationId,
        };
    }

    if (notif.type === 'email_interview_canceled') {
        const eventId = notif.metadata?.event_id;
        if (!eventId) {
            throw new AppError('Cannot re-cancel interview: missing event reference', 400);
        }

        await eventsService.updateEvent(userId, eventId, {
            status: 'canceled',
            cancelReason: notif.metadata?.cancel_reason || 'Canceled via calendar invite',
        }, supabaseClient);

        const newMetadata = {
            ...(notif.metadata || {}),
            reverted: false,
            unreverted_at: new Date().toISOString(),
        };

        await markNotificationUnrevertedSafe(userId, notificationId, notif, { metadata: newMetadata }, supabaseClient);

        return {
            success: true,
            action: 'interview_recanceled',
            eventId,
            applicationId: notif.application_id || null,
            notificationId,
        };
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

        await markNotificationUnrevertedSafe(userId, notificationId, notif, {
            application_id: restoredApp.id,
            metadata: newMetadata,
        }, supabaseClient);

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

    await markNotificationUnrevertedSafe(userId, notificationId, notif, { metadata: newMetadata }, supabaseClient);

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
    if (!SUGGESTION_TYPES.has(notif.type)) {
        throw new AppError('Only suggestions can be dismissed', 400);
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

const acceptSuggestion = async (userId, notificationId, { applicationId, updateStatus = true } = {}, supabaseClient) => {
    const { data: notif, error: notifErr } = await notificationsRepo.findById(userId, notificationId, supabaseClient);
    if (notifErr || !notif) throw new AppError('Notification not found', 404);
    if (!SUGGESTION_TYPES.has(notif.type)) {
        throw new AppError('Only suggestions can be accepted', 400);
    }

    // ── Accept a non-interview calendar event suggestion (one-click Add to Calendar) ─
    if (notif.type === 'email_event_suggestion') {
        if (notif.metadata?.suggestion_status === 'accepted') {
            return {
                success: true,
                notificationId,
                eventId: notif.metadata?.created_event_id || null,
                status: 'accepted',
            };
        }

        // Security: read event fields exclusively from server-side metadata
        const ec = notif.metadata?.event_candidate;
        if (!ec || !ec.title || !ec.date) {
            throw new AppError('Event suggestion is missing event details', 400);
        }

        const { data: existingEvents } = typeof eventsRepo.findAll === 'function'
            ? await eventsRepo.findAll(userId, supabaseClient)
            : { data: [] };

        const alreadyExists = isDuplicateCalendarEvent(
            {
                title: ec.title,
                date: ec.date,
                details: ec.details || '',
                meetingUrl: ec.meeting_url || '',
                externalUid: ec.external_uid || null,
            },
            existingEvents || [],
            notif.metadata?.timezone || 'UTC'
        );

        let createdEvent = null;
        if (!alreadyExists) {
            createdEvent = await eventsService.createEvent(userId, {
                title: ec.title,
                company: null,
                date: ec.date,
                type: 'generic',
                allDay: Boolean(ec.allDay),
                details: ec.details || '',
                interviewers: null,
                application_id: null,
                status: 'scheduled',
                source: 'email_auto',
                external_uid: ec.external_uid || null,
                source_email_message_id: ec.source_email_message_id || notif.metadata?.message_id || null,
            }, supabaseClient);
        }

        const newMetadata = {
            ...(notif.metadata || {}),
            suggestion_status: 'accepted',
            accepted_at: new Date().toISOString(),
            created_event_id: createdEvent?.id || null,
            deduplicated: alreadyExists,
        };

        const { error } = await notificationsRepo.update(userId, notificationId, {
            read: true,
            metadata: newMetadata,
        }, supabaseClient);
        if (error) throw new AppError(error.message, error.status || 400, error.code);

        return {
            success: true,
            notificationId,
            eventId: createdEvent?.id || null,
            event: createdEvent,
            deduplicated: alreadyExists,
            status: 'accepted',
        };
    }

    // ── Accept an ambiguous interview suggestion (user chose which application) ─
    if (notif.type === 'email_interview_suggestion') {
        const resolvedAppId = applicationId != null ? Number(applicationId) : null;

        if (notif.metadata?.suggestion_status === 'accepted') {
            return {
                success: true,
                notificationId,
                applicationId: notif.application_id || notif.metadata?.accepted_application_id || null,
                eventId: notif.metadata?.created_event_id || null,
                status: 'accepted',
            };
        }

        // Security: read interview details exclusively from server-side metadata (never trust request body)
        const ic = notif.metadata?.interview_candidate;
        if (!ic || !ic.title || !ic.date) {
            throw new AppError('Interview suggestion is missing event details', 400);
        }

        // IDOR guard: verify the selected application belongs to req.user.id
        let targetApp = null;
        if (resolvedAppId !== null) {
            const { data: foundApp, error: appErr } = await applicationRepo.findById(userId, resolvedAppId, supabaseClient);
            if (appErr || !foundApp) {
                throw new AppError('Selected application not found', 404);
            }
            targetApp = foundApp;
        }

        // Dedupe against current user events in case user manually added it in the meantime
        let createdEvent = null;
        let deduplicated = false;
        const { data: existingEvents } = typeof eventsRepo.findAll === 'function'
            ? await eventsRepo.findAll(userId, supabaseClient)
            : { data: [] };

        const match = matchExistingInterview(
            {
                action: 'upsert',
                title: ic.title,
                company: targetApp?.company || ic.company || '',
                date: ic.date,
                details: ic.details || '',
                interviewers: Array.isArray(ic.interviewers) ? ic.interviewers : [],
                meetingUrl: ic.meeting_url || '',
                externalUid: ic.external_uid || null,
            },
            existingEvents || [],
            {
                applicationIds: resolvedAppId ? [resolvedAppId] : [],
                company: targetApp?.company || ic.company || '',
                timezone: notif.metadata?.timezone || 'UTC',
            }
        );

        if (match.outcome === 'duplicate' || match.outcome === 'noop') {
            createdEvent = match.event || null;
            deduplicated = true;
        } else {
            createdEvent = await eventsService.createEvent(userId, {
                title: ic.title,
                company: targetApp?.company || ic.company || '',
                date: ic.date,
                type: 'interview',
                allDay: Boolean(ic.allDay),
                details: ic.details || '',
                interviewers: Array.isArray(ic.interviewers) ? ic.interviewers : [],
                application_id: resolvedAppId,
                status: 'scheduled',
                source: 'email_auto',
                external_uid: ic.external_uid || null,
                source_email_message_id: ic.source_email_message_id || notif.metadata?.message_id || null,
            }, supabaseClient);
        }

        let statusUpdated = false;
        if (targetApp && updateStatus !== false) {
            const currentNorm = String(targetApp.status || 'Applied').toLowerCase();
            if (INTERVIEW_STATUS_TRANSITION_FROM.has(currentNorm)) {
                await applicationsService.updateApplication(userId, resolvedAppId, {
                    status: 'Interviewing',
                    event_date: notif.metadata?.event_date || new Date().toISOString(),
                    notes: `Status updated based on confirmed interview email from ${notif.metadata?.from_address || 'recruiter'}.`,
                }, supabaseClient);
                statusUpdated = true;
            }
        }

        const newMetadata = {
            ...(notif.metadata || {}),
            suggestion_status: 'accepted',
            accepted_at: new Date().toISOString(),
            accepted_application_id: resolvedAppId,
            created_event_id: createdEvent?.id || null,
            status_updated: statusUpdated,
            deduplicated,
        };

        const { error } = await notificationsRepo.update(userId, notificationId, {
            read: true,
            application_id: resolvedAppId,
            metadata: newMetadata,
        }, supabaseClient);
        if (error) throw new AppError(error.message, error.status || 400, error.code);

        if (resolvedAppId && notif.metadata?.message_id && typeof emailLogsRepo.updateApplicationByMessageId === 'function') {
            try {
                await emailLogsRepo.updateApplicationByMessageId(
                    userId,
                    notif.metadata.message_id,
                    resolvedAppId,
                    targetApp?.company || ic.company,
                    targetApp?.role_id || null,
                    supabaseClient
                );
            } catch {
                // Non-fatal
            }
        }

        return {
            success: true,
            notificationId,
            applicationId: resolvedAppId,
            eventId: createdEvent?.id || null,
            event: createdEvent,
            statusUpdated,
            deduplicated,
            status: 'accepted',
        };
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
 * Automatically resolve pending `email_interview_suggestion` notifications when the user
 * manually creates a matching interview event on the Dashboard/Calendar.
 */
const resolveMatchingInterviewSuggestionsForEvent = async (userId, createdEvent, supabaseClient) => {
    if (
        !userId ||
        !createdEvent ||
        createdEvent.type !== 'interview' ||
        !supabaseClient ||
        typeof notificationsRepo.findRecentByType !== 'function'
    ) {
        return { resolvedIds: [] };
    }

    const { data: recentSuggestions, error } = await notificationsRepo.findRecentByType(
        userId,
        'email_interview_suggestion',
        14,
        supabaseClient
    );
    if (error || !Array.isArray(recentSuggestions) || recentSuggestions.length === 0) {
        return { resolvedIds: [] };
    }

    const pending = recentSuggestions.filter(
        (n) => !isNotificationReverted(n) && !isSuggestionResolved(n)
    );
    if (pending.length === 0) return { resolvedIds: [] };

    const resolvedIds = [];
    for (const notif of pending) {
        const meta = notif.metadata || {};
        const ic = meta.interview_candidate;
        if (!ic || !ic.date) continue;

        const candidateAppIds = (meta.candidate_applications || [])
            .map((c) => c?.id)
            .filter((id) => id != null);

        const match = matchExistingInterview(
            {
                action: 'upsert',
                title: ic.title || '',
                company: ic.company || '',
                date: ic.date,
                details: ic.details || '',
                interviewers: Array.isArray(ic.interviewers) ? ic.interviewers : [],
                meetingUrl: ic.meeting_url || '',
                externalUid: null,
            },
            [createdEvent],
            {
                applicationIds: candidateAppIds,
                company: ic.company || '',
                timezone: meta.timezone || 'UTC',
            }
        );

        if (match.outcome !== 'duplicate') continue;

        const newMetadata = {
            ...meta,
            suggestion_status: 'accepted',
            accepted_at: new Date().toISOString(),
            accepted_application_id: createdEvent.application_id || null,
            created_event_id: createdEvent.id,
            auto_resolved_on_manual_add: true,
        };

        const updateRes = await notificationsRepo.update(userId, notif.id, {
            read: true,
            application_id: createdEvent.application_id || null,
            metadata: newMetadata,
        }, supabaseClient);

        if (!updateRes?.error) {
            resolvedIds.push(notif.id);
        }
    }

    return { resolvedIds };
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

/**
 * Automatically resolve pending `email_event_suggestion` notifications when the user
 * manually creates a matching calendar event.
 */
const resolveMatchingEventSuggestionsForEvent = async (userId, createdEvent, supabaseClient) => {
    if (
        !userId ||
        !createdEvent ||
        !supabaseClient ||
        typeof notificationsRepo.findRecentByType !== 'function'
    ) {
        return { resolvedIds: [] };
    }

    const { data: recentSuggestions, error } = await notificationsRepo.findRecentByType(
        userId,
        'email_event_suggestion',
        30,
        supabaseClient
    );
    if (error || !Array.isArray(recentSuggestions) || recentSuggestions.length === 0) {
        return { resolvedIds: [] };
    }

    const pending = recentSuggestions.filter(
        (n) => !isNotificationReverted(n) && !isSuggestionResolved(n)
    );
    if (pending.length === 0) return { resolvedIds: [] };

    const resolvedIds = [];
    for (const notif of pending) {
        const meta = notif.metadata || {};
        const ec = meta.event_candidate;
        if (!ec || !ec.date) continue;

        const matches = isDuplicateCalendarEvent(
            {
                title: ec.title || '',
                date: ec.date,
                details: ec.details || '',
                meetingUrl: ec.meeting_url || '',
                externalUid: null,
            },
            [createdEvent],
            meta.timezone || 'UTC'
        );
        if (!matches) continue;

        const newMetadata = {
            ...meta,
            suggestion_status: 'accepted',
            accepted_at: new Date().toISOString(),
            created_event_id: createdEvent.id,
            auto_resolved_on_manual_add: true,
        };

        const updateRes = await notificationsRepo.update(userId, notif.id, {
            read: true,
            metadata: newMetadata,
        }, supabaseClient);

        if (!updateRes?.error) {
            resolvedIds.push(notif.id);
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
    resolveMatchingInterviewSuggestionsForEvent,
    resolveMatchingEventSuggestionsForEvent,
};
