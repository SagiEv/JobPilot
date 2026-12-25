

// Settings
const findSettings = async (userId, client) => {
    return await client.from('search_settings')
        .select('*')
        .eq('user_id', userId)
        .order('id', { ascending: false })
        .limit(1)
        .maybeSingle();
};

const upsertSettings = async (userId, id, updateData, client) => {
    let targetId = id;
    if (!targetId) {
        const existing = await findSettings(userId, client);
        targetId = existing?.data?.id || null;
    }

    if (targetId) {
        if (!updateData || Object.keys(updateData).length === 0) {
            return await findSettings(userId, client);
        }
        return await client
            .from('search_settings')
            .update(updateData)
            .eq('id', targetId)
            .eq('user_id', userId)
            .select()
            .single();
    } else {
        return await client
            .from('search_settings')
            .insert([{ ...updateData, user_id: userId }])
            .select()
            .single();
    }
};

// Sites
const findAllSites = async (userId, client) => {
    return await client
        .from('search_sites')
        .select('*')
        .eq('user_id', userId)
        .order('id', { ascending: true });
};

const createSite = async (userId, siteData, client) => {
    return await client.from('search_sites').insert([{ ...siteData, user_id: userId }]).select().single();
};

const updateSite = async (userId, id, updateData, client) => {
    return await client.from('search_sites').update(updateData).eq('id', id).eq('user_id', userId).select().single();
};

const removeSite = async (userId, id, client) => {
    return await client.from('search_sites').delete().eq('id', id).eq('user_id', userId);
};

module.exports = {
    findSettings,
    upsertSettings,
    findAllSites,
    createSite,
    updateSite,
    removeSite
};