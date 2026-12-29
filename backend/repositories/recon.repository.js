'use strict';

const { adminSupabase } = require('../supabaseClient');

const TABLE = 'recon_item_states';

const findStatesByUserAndScope = async (userId, scopeKey, client) => {
    return await (client || adminSupabase)
        .from(TABLE)
        .select('source, external_id, starred, hidden, updated_at')
        .eq('user_id', userId)
        .eq('scope_key', scopeKey);
};

const upsertStates = async (rows, client) => {
    if (!Array.isArray(rows) || rows.length === 0) {
        return { data: [], error: null };
    }
    return await (client || adminSupabase)
        .from(TABLE)
        .upsert(rows, { onConflict: 'user_id,scope_key,source,external_id' })
        .select('source, external_id, starred, hidden, updated_at');
};

const deleteClearedStates = async (userId, scopeKey, source, externalIds, client) => {
    if (!Array.isArray(externalIds) || externalIds.length === 0) {
        return { data: [], error: null };
    }
    return await (client || adminSupabase)
        .from(TABLE)
        .delete()
        .eq('user_id', userId)
        .eq('scope_key', scopeKey)
        .eq('source', source)
        .in('external_id', externalIds);
};

module.exports = {
    TABLE,
    findStatesByUserAndScope,
    upsertStates,
    deleteClearedStates,
};
