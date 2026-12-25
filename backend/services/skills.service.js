const skillRepository = require('../repositories/skills.repository');
const { getEmbedding } = require('./embedding.service');
const AppError = require('../utils/AppError');

const buildSkillEmbeddingText = (skill = {}) =>
    `${skill.name || ''} ${skill.category || ''} ${skill.level || ''}`.trim();

const getAllSkills = async (userId, supabaseClient) => {
    const { data, error } = await skillRepository.findAll(userId, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);
    return data;
};

const createSkill = async (userId, skillData, supabaseClient) => {
    const embedding = await getEmbedding(buildSkillEmbeddingText(skillData));
    const payload = { ...skillData, embedding };

    const { data, error } = await skillRepository.create(userId, payload, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);
    return data;
};

const updateSkill = async (userId, id, updateData, supabaseClient) => {
    const payload = { ...updateData };
    if (
        updateData &&
        (updateData.name !== undefined || updateData.category !== undefined || updateData.level !== undefined)
    ) {
        const currentRes =
            typeof skillRepository.findById === 'function'
                ? await skillRepository.findById(userId, id, supabaseClient)
                : null;
        const current = currentRes?.data;
        if (current) {
            const merged = { ...current, ...updateData };
            const embedding = await getEmbedding(buildSkillEmbeddingText(merged));
            if (embedding) payload.embedding = embedding;
        }
    }

    const { data, error } = await skillRepository.update(userId, id, payload, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);
    return data;
};

const deleteSkill = async (userId, id, supabaseClient) => {
    const { error } = await skillRepository.remove(userId, id, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);
    return { success: true };
};

module.exports = {
    getAllSkills,
    createSkill,
    updateSkill,
    deleteSkill,
    buildSkillEmbeddingText,
};
