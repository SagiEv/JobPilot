// Map frontend camelCase fields → DB snake_case columns
const toDb = (data) => {
    const { allDay, time, cancelReason, ...rest } = data; // strip 'time' (already merged into date) and map camelCase
    const mapped = { ...rest };
    if (allDay !== undefined) mapped.all_day = allDay;
    if (cancelReason !== undefined) mapped.cancel_reason = cancelReason;
    return mapped;
};

// Map DB snake_case columns → frontend camelCase fields
const fromDb = (row) => {
    if (!row) return row;
    const { all_day, cancel_reason, status, ...rest } = row;
    return {
        ...rest,
        allDay: all_day ?? false,
        status: status || 'scheduled',
        cancelReason: cancel_reason || '',
    };
};

const findAll = async (userId, client) => {
    const result = await client
        .from('events')
        .select('*')
        .eq('user_id', userId)
        .order('date', { ascending: true });
    if (result.data) result.data = result.data.map(fromDb);
    return result;
};

const findById = async (userId, id, client) => {
    const result = await client
        .from('events')
        .select('*')
        .eq('id', id)
        .eq('user_id', userId)
        .maybeSingle();
    if (result.data) result.data = fromDb(result.data);
    return result;
};

const isMissingOptionalEventColError = (error) => {
    if (!error) return false;
    const msg = String(error.message || '').toLowerCase();
    return (
        error.code === '42703' ||
        error.code === 'PGRST204' ||
        msg.includes('external_uid') ||
        msg.includes('source_email_message_id') ||
        msg.includes('column "source"')
    );
};

const create = async (userId, eventData, client) => {
    const payload = toDb(eventData);
    if (userId) payload.user_id = userId;

    let result = await client
        .from('events')
        .insert([payload])
        .select()
        .single();

    // Graceful degradation if email auto-interview columns have not been migrated yet
    if (result.error && isMissingOptionalEventColError(result.error)) {
        const {
            external_uid: _u,
            source: _s,
            source_email_message_id: _m,
            ...fallbackPayload
        } = payload;
        result = await client
            .from('events')
            .insert([fallbackPayload])
            .select()
            .single();
    }

    if (result.data) result.data = fromDb(result.data);
    return result;
};

const update = async (userId, id, updateData, client) => {
    const result = await client
        .from('events')
        .update(toDb(updateData))
        .eq('id', id)
        .eq('user_id', userId)
        .select()
        .single();
    if (result.data) result.data = fromDb(result.data);
    return result;
};

const remove = async (userId, id, client) => {
    return await client
        .from('events')
        .delete()
        .eq('id', id)
        .eq('user_id', userId);
};

module.exports = {
    findAll,
    findById,
    create,
    update,
    remove
};
