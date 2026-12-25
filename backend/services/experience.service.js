const experienceRepository = require('../repositories/experience.repository');
const { getEmbedding } = require('./embedding.service');
const AppError = require('../utils/AppError');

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

// --- Project Business Logic ---
const getAllProjects = async (userId, supabaseClient) => {
    const { data, error } = await experienceRepository.findAllProjects(userId, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);
    return data;
};

const createProject = async (userId, data, supabaseClient) => {
    const embedding = await getEmbedding(buildProjectEmbeddingText(data));
    const payload = { ...data, embedding };

    const { data: newProject, error } = await experienceRepository.createProject(userId, payload, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code, error.details);
    return newProject;
};

const updateProject = async (userId, id, data, supabaseClient) => {
    const payload = { ...data };
    const textFieldChanged =
        data &&
        (
            data.name !== undefined ||
            data.tech !== undefined ||
            data.bullets !== undefined ||
            data.title !== undefined ||
            data.description !== undefined ||
            data.tech_stack !== undefined
        );

    if (textFieldChanged) {
        const currentRes =
            typeof experienceRepository.findProjectById === 'function'
                ? await experienceRepository.findProjectById(userId, id, supabaseClient)
                : null;
        const current = currentRes?.data;
        if (current) {
            const merged = { ...current, ...data };
            const embedding = await getEmbedding(buildProjectEmbeddingText(merged));
            if (embedding) payload.embedding = embedding;
        }
    }

    const { data: updatedProject, error } = await experienceRepository.updateProject(userId, id, payload, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);
    return updatedProject;
};

const deleteProject = async (userId, id, supabaseClient) => {
    const { error } = await experienceRepository.removeProject(userId, id, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);
    return { success: true };
};

// --- Experience Text Business Logic ---
const getExperienceText = async (userId, supabaseClient) => {
    const { data, error } = await experienceRepository.findExperienceText(userId, supabaseClient);
    if (error && error.code !== 'PGRST116') throw new AppError(error.message, error.status || 400, error.code);
    return data || { text: '' };
};

const saveExperienceText = async (userId, id, text, supabaseClient) => {
    const { data, error } = await experienceRepository.upsertExperienceText(userId, id, text, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);
    return data;
};

module.exports = {
    getAllProjects,
    createProject,
    updateProject,
    deleteProject,
    getExperienceText,
    saveExperienceText,
    buildProjectEmbeddingText,
};
