
const supabase = require('../supabaseClient');

const findAll = async (userId, client) => {
    const db = client || supabase;
    return await db.from('skills').select('*').eq('user_id', userId);
};

const findById = async (userId, id, client) => {
    const db = client || supabase;
    return await db.from('skills').select('*').eq('id', id).eq('user_id', userId).single();
};

const create = async (userId, skillData, client) => {
    const db = client || supabase;
    return await db
        .from('skills')
        .insert([{ user_id: userId, ...skillData }])
        .select()
        .single();
};

const update = async (userId, id, updateData, client) => {
    const db = client || supabase;
    return await db
        .from('skills')
        .update(updateData)
        .eq('id', id)
        .eq('user_id', userId)
        .select()
        .single();
};

const remove = async (userId, id, client) => {
    const db = client || supabase;
    return await db
        .from('skills')
        .delete()
        .eq('id', id)
        .eq('user_id', userId);
};

const matchSkillsRpc = async ({ queryEmbedding, matchThreshold = 0.1, matchCount = 20, userId }, client) => {
    const db = client || supabase;
    if (typeof db?.rpc !== 'function') return { data: [], error: null };
    return await db.rpc('match_skills', {
        query_embedding: queryEmbedding,
        match_threshold: matchThreshold,
        match_count: matchCount,
        p_user_id: userId,
    });
};

module.exports = {
    findAll,
    findById,
    create,
    update,
    remove,
    matchSkillsRpc,
};