const supabase = require('../supabaseClient');

// --- Project Methods ---
const findAllProjects = async (userId, client) => {
    const db = client || supabase;
    return await db.from('projects').select('*').eq('user_id', userId);
};

const findProjectById = async (userId, id, client) => {
    const db = client || supabase;
    return await db.from('projects').select('*').eq('id', id).eq('user_id', userId).single();
};

const createProject = async (userId, projectData, client) => {
    const db = client || supabase;
    return await db
        .from('projects')
        .insert({ ...projectData, user_id: userId })
        .select()
        .single();
};

const updateProject = async (userId, id, updateData, client) => {
    const db = client || supabase;
    return await db
        .from('projects')
        .update(updateData)
        .eq('id', id)
        .eq('user_id', userId)
        .select()
        .single();
};

const removeProject = async (userId, id, client) => {
    const db = client || supabase;
    return await db
        .from('projects')
        .delete()
        .eq('id', id)
        .eq('user_id', userId);
};

// --- Experience Text Methods ---
const findExperienceText = async (userId, client) => {
    const db = client || supabase;
    return await db
        .from('experience_text')
        .select('*')
        .eq('user_id', userId)
        .order('id', { ascending: false })
        .limit(1)
        .maybeSingle();
};

const upsertExperienceText = async (userId, id, text, client) => {
    const db = client || supabase;
    let targetId = id;
    if (!targetId) {
        const existing = await findExperienceText(userId, db);
        targetId = existing?.data?.id || null;
    }

    if (targetId) {
        return await db
            .from('experience_text')
            .update({ text })
            .eq('id', targetId)
            .eq('user_id', userId)
            .select()
            .single();
    } else {
        return await db
            .from('experience_text')
            .insert({ text, user_id: userId })
            .select()
            .single();
    }
};

const matchProjectsRpc = async ({ queryEmbedding, matchThreshold = 0.1, matchCount = 5, userId }, client) => {
    const db = client || supabase;
    if (typeof db?.rpc !== 'function') return { data: [], error: null };
    return await db.rpc('match_projects', {
        query_embedding: queryEmbedding,
        match_threshold: matchThreshold,
        match_count: matchCount,
        p_user_id: userId,
    });
};

module.exports = {
    findAllProjects,
    findProjectById,
    createProject,
    updateProject,
    removeProject,
    findExperienceText,
    upsertExperienceText,
    matchProjectsRpc,
};
