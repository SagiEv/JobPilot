
const TABLE = 'email_logs';

const getDb = (client) => client || require('../supabaseClient').supabase;

const findByUser = async (userId, limit = 50, client) => {
    return await getDb(client)
        .from(TABLE)
        .select('*')
        .eq('user_id', userId)
        .order('received_at', { ascending: false })
        .limit(limit);
};

const findByMessageId = async (userId, messageId, client) => {
    return await getDb(client)
        .from(TABLE)
        .select('id')
        .eq('user_id', userId)
        .eq('message_id', messageId)
        .maybeSingle();
};

const insert = async (logData, client) => {
    return await getDb(client)
        .from(TABLE)
        .insert(logData)
        .select()
        .single();
};

const bulkInsert = async (logs, client) => {
    if (!logs.length) return { data: [], error: null };
    return await getDb(client)
        .from(TABLE)
        .insert(logs)
        .select();
};

const deleteOlderThan = async (daysAgo, client) => {
    const days = Number(daysAgo);
    if (!Number.isFinite(days) || days <= 0) return { data: null, error: null };
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
    const db = client || require('../supabaseClient').adminSupabase;
    return await db
        .from(TABLE)
        .delete()
        .lt('received_at', cutoff);
};

const updateApplicationByMessageId = async (userId, messageId, applicationId, matchedCompany, matchedRole, client) => {
    if (!userId || !messageId || !applicationId) return { data: null, error: null };
    return await getDb(client)
        .from(TABLE)
        .update({
            application_id: applicationId,
            ...(matchedCompany ? { matched_company: matchedCompany } : {}),
            ...(matchedRole ? { matched_role: matchedRole } : {}),
        })
        .eq('user_id', userId)
        .eq('message_id', messageId);
};

module.exports = { findByUser, findByMessageId, insert, bulkInsert, deleteOlderThan, updateApplicationByMessageId };
