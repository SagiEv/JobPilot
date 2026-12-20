const supabase = require('../supabaseClient');
const { getEmbedding } = require('../services/embedding.service');

const formatProjectBullets = (bullets) => {
    if (Array.isArray(bullets)) {
        return bullets.map((b) => String(b || '').trim()).filter(Boolean).join(' ');
    }
    return String(bullets || '').trim();
};

const buildProjectEmbeddingText = (project = {}) => {
    const title = project.name || project.title || '';
    const desc = project.description || formatProjectBullets(project.bullets);
    const tech = project.tech || project.tech_stack || '';
    return [title, desc, tech]
        .map((part) => String(part || '').trim())
        .filter(Boolean)
        .join(' ');
};

// --- Project Methods ---
const findAllProjects = async (userId, client) => {
    const db = client || supabase;
    return await db.from('projects').select('*').eq('user_id', userId);
};

const createProject = async (userId, projectData, client) => {
    const db = client || supabase;
    const textToEmbed = buildProjectEmbeddingText(projectData);
    const embedding = await getEmbedding(textToEmbed);

    return await db
        .from('projects')
        .insert({ ...projectData, user_id: userId, embedding })
        .select()
        .single();
};

const updateProject = async (userId, id, updateData, client) => {
    const db = client || supabase;
    let embedding = undefined;
    // Only re-embed if relevant text fields changed (supports real DB schema name/tech/bullets & legacy aliases)
    const textFieldChanged =
        updateData.name !== undefined ||
        updateData.tech !== undefined ||
        updateData.bullets !== undefined ||
        updateData.title !== undefined ||
        updateData.description !== undefined ||
        updateData.tech_stack !== undefined;

    if (textFieldChanged) {
        // Fetch current to merge with updates for accurate embedding
        const { data: current } = await db.from('projects').select('*').eq('id', id).single();
        if (current) {
            const merged = { ...current, ...updateData };
            const textToEmbed = buildProjectEmbeddingText(merged);
            embedding = await getEmbedding(textToEmbed);
        }
    }

    const payload = { ...updateData };
    if (embedding) payload.embedding = embedding;

    return await db
        .from('projects')
        .update(payload)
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
    return await db.from('experience_text').select('*').eq('user_id', userId).single();
};

const upsertExperienceText = async (userId, id, text, client) => {
    const db = client || supabase;
    if (id) {
        return await db
            .from('experience_text')
            .update({ text })
            .eq('id', id)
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

module.exports = {
    findAllProjects,
    createProject,
    updateProject,
    removeProject,
    findExperienceText,
    upsertExperienceText,
    buildProjectEmbeddingText,
};
