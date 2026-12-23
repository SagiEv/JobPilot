

const normalizeContactName = (name) => String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();

const findAll = async (userId, client) => {
    return await client.from('contacts').select('*').eq('user_id', userId);
};

const findByName = async (userId, name, client) => {
    const target = normalizeContactName(name);
    if (!target) return { data: [], error: null };
    const { data, error } = await client
        .from('contacts')
        .select('*')
        .eq('user_id', userId);
    if (error) return { data: null, error };
    const matches = (data || []).filter((contact) => normalizeContactName(contact.name) === target);
    return { data: matches, error: null };
};

const create = async (userId, contactData, client) => {
    return await client
        .from('contacts')
        .insert([{ ...contactData, user_id: userId }])
        .select()
        .single();
};

const update = async (userId, id, updateData, client) => {
    return await client
        .from('contacts')
        .update(updateData)
        .eq('id', id)
        .eq('user_id', userId)
        .select()
        .single();
};

const remove = async (userId, id, client) => {
    return await client
        .from('contacts')
        .delete()
        .eq('id', id)
        .eq('user_id', userId);
};

const bulkInsert = async (userId, contacts, client) => {
    return await client
        .from('contacts')
        .insert(contacts.map(contact => ({ ...contact, user_id: userId })))
        .select();
};

module.exports = {
    findAll,
    findByName,
    create,
    update,
    remove,
    bulkInsert
};