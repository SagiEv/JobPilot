const eventsRepository = require('../repositories/events.repository');
const AppError = require('../utils/AppError');
const applicationHistoryService = require('./applicationHistory.service');
const analyticsCache = require('../utils/analyticsCache');
const { normalizeMultilineText } = require('../utils/textNormalizer');

const VALID_EVENT_STATUSES = new Set(['scheduled', 'canceled']);

const normalizeEventPayload = (data = {}) => {
    if (!data || typeof data !== 'object') return data;
    const payload = { ...data };
    if (typeof payload.details === 'string') {
        payload.details = normalizeMultilineText(payload.details);
    }
    if (payload.status !== undefined) {
        const normalizedStatus = String(payload.status || '').trim().toLowerCase();
        if (!VALID_EVENT_STATUSES.has(normalizedStatus)) {
            throw new AppError(`Invalid event status "${payload.status}". Expected "scheduled" or "canceled".`, 400);
        }
        payload.status = normalizedStatus;
    }
    if (payload.cancelReason !== undefined) {
        payload.cancelReason = typeof payload.cancelReason === 'string'
            ? normalizeMultilineText(payload.cancelReason).slice(0, 300)
            : '';
    }
    if (payload.status === 'scheduled' && payload.cancelReason === undefined) {
        payload.cancelReason = '';
    }
    return payload;
};

const getAllEvents = async (userId, supabaseClient) => {
    const { data, error } = await eventsRepository.findAll(userId, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);
    return data;
};

const createEvent = async (userId, data, supabaseClient) => {
    const { data: newEvent, error } = await eventsRepository.create(userId, normalizeEventPayload(data), supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);

    if (newEvent?.application_id && newEvent?.type === 'interview') {
        try {
            await applicationHistoryService.logChange(
                newEvent.application_id,
                'Interview',
                null,
                null,
                null,
                null,
                `Scheduled interview: ${newEvent.title || 'Interview'}`,
                newEvent.company,
                null,
                newEvent.date || null,
                supabaseClient
            );
        } catch (logErr) {
            console.error('Failed to log event in application history:', logErr);
        }
    }

    analyticsCache.invalidate(userId);
    return newEvent;
};

const syncLinkedInterviewHistoryOnUpdate = async (updatedEvent, patchData, supabaseClient) => {
    if (!supabaseClient || !updatedEvent?.application_id || updatedEvent?.type !== 'interview') {
        return;
    }
    const autoNote = `Scheduled interview: ${updatedEvent.title || 'Interview'}`;
    try {
        if (updatedEvent.status === 'canceled') {
            await supabaseClient
                .from('application_history')
                .delete()
                .eq('application_id', updatedEvent.application_id)
                .eq('event_type', 'Interview')
                .eq('notes', autoNote);
        } else if (patchData?.application_id && updatedEvent.status !== 'canceled') {
            // Retro-linking an existing interview to an application — insert history if not already logged
            const { data: existingRows } = await supabaseClient
                .from('application_history')
                .select('id')
                .eq('application_id', updatedEvent.application_id)
                .eq('event_type', 'Interview')
                .eq('notes', autoNote)
                .limit(1);
            if (!Array.isArray(existingRows) || existingRows.length === 0) {
                await applicationHistoryService.logChange(
                    updatedEvent.application_id,
                    'Interview',
                    null,
                    null,
                    null,
                    null,
                    autoNote,
                    updatedEvent.company,
                    null,
                    updatedEvent.date || null,
                    supabaseClient
                );
            }
        } else if (patchData?.date && updatedEvent.status === 'scheduled') {
            await supabaseClient
                .from('application_history')
                .update({ event_date: updatedEvent.date })
                .eq('application_id', updatedEvent.application_id)
                .eq('event_type', 'Interview')
                .eq('notes', autoNote);
        }
    } catch (syncErr) {
        console.warn('[events.service] Failed to sync application_history on event update:', syncErr.message);
    }
};

const updateEvent = async (userId, id, data, supabaseClient) => {
    const normalized = normalizeEventPayload(data);
    const { data: updatedEvent, error } = await eventsRepository.update(userId, id, normalized, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);

    await syncLinkedInterviewHistoryOnUpdate(updatedEvent, normalized, supabaseClient);
    analyticsCache.invalidate(userId);
    return updatedEvent;
};

const deleteEvent = async (userId, id, supabaseClient) => {
    const { error } = await eventsRepository.remove(userId, id, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);
    analyticsCache.invalidate(userId);
    return { success: true };
};

module.exports = {
    getAllEvents,
    createEvent,
    updateEvent,
    deleteEvent
};
