
const supabase = require('../supabaseClient');
const { getEmbedding } = require('../services/embedding.service');

const findAll = async (userId, client) => {
    const db = client || supabase;
    return await db.from('skills').select('*').eq('user_id', userId);
};

const create = async (userId, skillData, client) => {
    const db = client || supabase;
    const textToEmbed = `${skillData.name || ''} ${skillData.category || ''} ${skillData.level || ''}`.trim();
    const embedding = await getEmbedding(textToEmbed);

    return await db
        .from('skills')
        .insert([{ user_id: userId, ...skillData, embedding }])
        .select()
        .single();
};

const update = async (userId, id, updateData, client) => {
    const db = client || supabase;
    let embedding = undefined;
    if (updateData.name !== undefined || updateData.category !== undefined || updateData.level !== undefined) {
        const { data: current } = await db.from('skills').select('*').eq('id', id).single();
        if (current) {
            const merged = { ...current, ...updateData };
            const textToEmbed = `${merged.name || ''} ${merged.category || ''} ${merged.level || ''}`.trim();
            embedding = await getEmbedding(textToEmbed);
        }
    }

    const payload = { ...updateData };
    if (embedding) payload.embedding = embedding;

    return await db
        .from('skills')
        .update(payload)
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
    create,
    update,
    remove
};