'use strict';

const TABLE = 'ai_jobs';

const getAdminClient = () => require('../supabaseClient').adminSupabase;

const create = async (userId, type, client) => {
    return await client
        .from(TABLE)
        .insert([{ user_id: userId, type, status: 'pending' }])
        .select('id')
        .single();
};

const updateById = async (jobId, patch, client) => {
    const db = client || getAdminClient();
    return await db
        .from(TABLE)
        .update(patch)
        .eq('id', jobId);
};

const findById = async (jobId, client) => {
    return await client
        .from(TABLE)
        .select('*')
        .eq('id', jobId)
        .single();
};

const deleteOlderThan = async (cutoffIso, client) => {
    const db = client || getAdminClient();
    return await db
        .from(TABLE)
        .delete()
        .lt('created_at', cutoffIso);
};

module.exports = {
    create,
    updateById,
    findById,
    deleteOlderThan,
};
