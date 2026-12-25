const findAllByApplicationId = async (applicationId, client) => {
    return await client
        .from('application_history')
        .select(`
            *,
            interviews (
                id,
                company,
                role,
                stage,
                date
            )
        `)
        .eq('application_id', applicationId)
        .order('event_date', { ascending: false });
};

const create = async (historyData, client) => {
    return await client
        .from('application_history')
        .insert(historyData)
        .select()
        .single();
};

const remove = async (id, client) => {
    return await client
        .from('application_history')
        .delete()
        .eq('id', id);
};

const removeByInterviewId = async (interviewId, client) => {
    return await client
        .from('application_history')
        .delete()
        .eq('interview_id', interviewId);
};

const removeInterviewEventByNote = async (applicationId, notes, client) => {
    return await client
        .from('application_history')
        .delete()
        .eq('application_id', applicationId)
        .eq('event_type', 'Interview')
        .eq('notes', notes);
};

const findInterviewEventByNote = async (applicationId, notes, client) => {
    return await client
        .from('application_history')
        .select('id')
        .eq('application_id', applicationId)
        .eq('event_type', 'Interview')
        .eq('notes', notes)
        .limit(1);
};

const updateInterviewEventDateByNote = async (applicationId, notes, eventDate, client) => {
    return await client
        .from('application_history')
        .update({ event_date: eventDate })
        .eq('application_id', applicationId)
        .eq('event_type', 'Interview')
        .eq('notes', notes);
};

const update = async (id, historyData, client) => {
    return await client
        .from('application_history')
        .update(historyData)
        .eq('id', id)
        .select()
        .single();
};

const PAGE_SIZE = 1000;

const fetchAllPages = async (buildQuery) => {
    const allRows = [];
    for (let from = 0; ; from += PAGE_SIZE) {
        const query = buildQuery();
        const result = typeof query.range === 'function'
            ? await query.range(from, from + PAGE_SIZE - 1)
            : await query;

        if (result.error) {
            return { data: null, error: result.error };
        }

        const chunk = result.data || [];
        allRows.push(...chunk);

        if (typeof query.range !== 'function' || chunk.length < PAGE_SIZE) {
            break;
        }
    }
    return { data: allRows, error: null };
};

/**
 * Fetch lightweight history for multiple applications (for applied_date and last_activity_date calculation).
 */
const findLatestDatesByAppIds = async (appIds, client) => {
    if (!appIds || appIds.length === 0) {
        return { data: [], error: null };
    }
    return await fetchAllPages(() =>
        client
            .from('application_history')
            .select('application_id, event_date, event_type')
            .in('application_id', appIds)
            .order('id', { ascending: true })
    );
};

/**
 * Fetch history columns needed for analytics metrics across multiple applications.
 */
const METRICS_HISTORY_COLUMNS = 'application_id, event_date, event_type, new_status, new_stage, interview_id';

const findByAppIds = async (appIds, client, columns = METRICS_HISTORY_COLUMNS) => {
    if (!appIds || appIds.length === 0) {
        return { data: [], error: null };
    }
    return await fetchAllPages(() =>
        client
            .from('application_history')
            .select(columns)
            .in('application_id', appIds)
            .order('event_date', { ascending: true })
            .order('id', { ascending: true })
    );
};

/**
 * Fetch history for multiple applications within a date range (for daily stats).
 */
const findByAppIdsInDateRange = async (appIds, startIso, endIso, client) => {
    return await client
        .from('application_history')
        .select('event_type, new_status, event_date')
        .in('application_id', appIds)
        .gte('event_date', startIso)
        .lte('event_date', endIso);
};

module.exports = {
    findAllByApplicationId,
    create,
    update,
    remove,
    removeByInterviewId,
    removeInterviewEventByNote,
    findInterviewEventByNote,
    updateInterviewEventDateByNote,
    findLatestDatesByAppIds,
    findByAppIds,
    findByAppIdsInDateRange
};
