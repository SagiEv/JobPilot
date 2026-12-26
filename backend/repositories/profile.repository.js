const AppError = require('../utils/AppError');

const PROFILE_META_COLUMNS = 'id, user_id, name, email, phone, linkedin, website, roles, locations, cv';

const findFirstProfile = async (userId, client, { includeCvData = true } = {}) => {
    const columns = includeCvData ? '*' : PROFILE_META_COLUMNS;
    return await client.from('profile').select(columns).eq('user_id', userId).single();
};

const findByUserId = findFirstProfile;

const updateProfile = async (userId, updateData, client) => {
    if (!updateData || Object.keys(updateData).length === 0) {
        return await findFirstProfile(userId, client, { includeCvData: false });
    }
    return await client
        .from('profile')
        .update(updateData)
        .eq('user_id', userId)
        .select(PROFILE_META_COLUMNS)
        .single();
};

const createProfile = async (userId, updateData, client) => {
    const existing = await findFirstProfile(userId, client, { includeCvData: false });
    if (existing?.data?.id) {
        return await updateProfile(userId, updateData, client);
    }
    return await client
        .from('profile')
        .insert({ user_id: userId, ...updateData })
        .select(PROFILE_META_COLUMNS)
        .single();
};

const findUserExperiences = async (userId, client) => {
    return await client
        .from('user_experiences')
        .select('*, roles_dictionary(*)')
        .eq('user_id', userId);
};

const syncUserExperiences = async (userId, experiences, client) => {
    const hasCustomRole = Array.isArray(experiences) && experiences.some((exp) => Boolean(exp?.custom_role));
    // Simplified sync: delete all and re-insert
    const delRes = await client.from('user_experiences').delete().eq('user_id', userId);
    if (delRes?.error) {
        throw new AppError(delRes.error.message || 'Failed to update experiences.', delRes.error.status || 500, delRes.error.code);
    }
    if (experiences && experiences.length > 0) {
        const rows = experiences.map(exp => {
            const row = {
                user_id: userId,
                role_id: exp.role_id || null,
                status: exp.status,
                years: exp.years || null,
                start_date: exp.start_date || null,
                end_date: exp.end_date || null
            };
            if (hasCustomRole) {
                row.custom_role = exp.custom_role || null;
            }
            return row;
        });
        const insRes = await client.from('user_experiences').insert(rows);
        if (insRes?.error) {
            throw new AppError(insRes.error.message || 'Failed to save experiences.', insRes.error.status || 500, insRes.error.code);
        }
    }
};

module.exports = {
    PROFILE_META_COLUMNS,
    findByUserId,
    findFirstProfile,
    updateProfile,
    createProfile,
    findUserExperiences,
    syncUserExperiences
};