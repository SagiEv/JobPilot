const applicationHistoryRepo = require('../repositories/applicationHistory.repository');
const analyticsCache = require('../utils/analyticsCache');
const AppError = require('../utils/AppError');
const { normalizeMultilineText } = require('../utils/textNormalizer');

const normalizeHistoryPayload = (historyData = {}) => {
    if (!historyData || typeof historyData !== 'object') return historyData;
    const payload = { ...historyData };
    if (typeof payload.notes === 'string') {
        payload.notes = normalizeMultilineText(payload.notes);
    }
    return payload;
};

const getHistoryByApplicationId = async (applicationId, supabaseClient) => {
    const { data, error } = await applicationHistoryRepo.findAllByApplicationId(applicationId, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);
    return data;
};

const addHistory = async (historyData, supabaseClient, userId = null) => {
    const { data, error } = await applicationHistoryRepo.create(normalizeHistoryPayload(historyData), supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);
    if (userId) analyticsCache.invalidate(userId);
    return data;
};

const updateHistory = async (id, historyData, supabaseClient, userId = null) => {
    const { data, error } = await applicationHistoryRepo.update(id, normalizeHistoryPayload(historyData), supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);
    if (userId) analyticsCache.invalidate(userId);
    return data;
};


const logChange = async (applicationId, eventType, oldStatus, newStatus, oldStage, newStage, notes = '', withWho = '', interviewId = null, eventDate = null, supabaseClient = null) => {
    // Only log if something changed or if it's a specific manual event
    if (oldStatus === newStatus && oldStage === newStage && eventType !== 'Note' && eventType !== 'Interview') {
        return null;
    }

    const historyData = {
        application_id: applicationId,
        event_type: eventType,
        old_status: oldStatus,
        new_status: newStatus,
        old_stage: oldStage,
        new_stage: newStage,
        notes: notes,
        with_who: withWho,
        interview_id: interviewId
    };
    
    if (eventDate) {
        historyData.event_date = eventDate;
    }

    return await addHistory(historyData, supabaseClient);
};

const removeByInterviewId = async (interviewId, supabaseClient) => {
    return await applicationHistoryRepo.removeByInterviewId(interviewId, supabaseClient);
};

const removeInterviewEventByNote = async (applicationId, notes, supabaseClient) => {
    return await applicationHistoryRepo.removeInterviewEventByNote(applicationId, notes, supabaseClient);
};

const findInterviewEventByNote = async (applicationId, notes, supabaseClient) => {
    const { data, error } = await applicationHistoryRepo.findInterviewEventByNote(applicationId, notes, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);
    return data || [];
};

const updateInterviewEventDateByNote = async (applicationId, notes, eventDate, supabaseClient) => {
    return await applicationHistoryRepo.updateInterviewEventDateByNote(applicationId, notes, eventDate, supabaseClient);
};

module.exports = {
    getHistoryByApplicationId,
    addHistory,
    updateHistory,
    logChange,
    removeByInterviewId,
    removeInterviewEventByNote,
    findInterviewEventByNote,
    updateInterviewEventDateByNote,
};
