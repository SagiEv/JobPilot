'use strict';

const findAllByUser = async (userId, client) => {
    return await client
        .from('cv_versions')
        .select('*')
        .eq('user_id', userId)
        .order('is_default', { ascending: false })
        .order('updated_at', { ascending: false });
};

const findById = async (userId, versionId, client) => {
    return await client
        .from('cv_versions')
        .select('*')
        .eq('user_id', userId)
        .eq('id', versionId)
        .single();
};

const findDefaultByUser = async (userId, client) => {
    return await client
        .from('cv_versions')
        .select('*')
        .eq('user_id', userId)
        .eq('is_default', true)
        .maybeSingle();
};

const create = async (userId, record, client) => {
    return await client
        .from('cv_versions')
        .insert([{ user_id: userId, ...record }])
        .select('*')
        .single();
};

const updateById = async (userId, versionId, patch, client) => {
    return await client
        .from('cv_versions')
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq('user_id', userId)
        .eq('id', versionId)
        .select('*')
        .single();
};

const clearDefaultForUser = async (userId, client) => {
    return await client
        .from('cv_versions')
        .update({ is_default: false, updated_at: new Date().toISOString() })
        .eq('user_id', userId)
        .eq('is_default', true);
};

const deleteById = async (userId, versionId, client) => {
    return await client
        .from('cv_versions')
        .delete()
        .eq('user_id', userId)
        .eq('id', versionId);
};

module.exports = {
    findAllByUser,
    findById,
    findDefaultByUser,
    create,
    updateById,
    clearDefaultForUser,
    deleteById,
};
