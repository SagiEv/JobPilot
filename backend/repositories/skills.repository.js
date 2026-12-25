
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

module.exports = {
    findAll,
    findById,
    create,
    update,
    remove
};