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
    matchProjectsRpc,
};
