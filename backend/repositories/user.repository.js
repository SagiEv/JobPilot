const supabase = require('../supabaseClient');
const { adminSupabase } = require('../supabaseClient');

const signUp = async (email, password, { emailRedirectTo, captchaToken } = {}) => {
    const options = {};
    if (emailRedirectTo) options.emailRedirectTo = emailRedirectTo;
    if (captchaToken) options.captchaToken = captchaToken;
    const payload = Object.keys(options).length > 0 ? { email, password, options } : { email, password };
    return await supabase.auth.signUp(payload);
};

const signIn = async (email, password, { captchaToken } = {}) => {
    const payload = captchaToken
        ? { email, password, options: { captchaToken } }
        : { email, password };
    return await supabase.auth.signInWithPassword(payload);
};

const refresh = async (refresh_token) => {
    return await supabase.auth.refreshSession({ refresh_token });
};

const getProfile = async (userId, client) => {
    // Standard Supabase call (Assumes RLS is handled or using service key)
    return await client.from('profiles').select('*').eq('id', userId).single();
};

const extractUserProviders = (user) => {
    if (!user) return [];
    const identityProviders = (user.identities || [])
        .map((identity) => identity.provider)
        .filter(Boolean);
    if (identityProviders.length > 0) {
        return [...new Set(identityProviders)];
    }
    const appProviders = user.app_metadata?.providers;
    if (Array.isArray(appProviders) && appProviders.length > 0) {
        return [...new Set(appProviders)];
    }
    return user.app_metadata?.provider ? [user.app_metadata.provider] : [];
};

const getAuthProvidersByEmail = async (email) => {
    const normalizedEmail = String(email || '').trim().toLowerCase();
    if (!normalizedEmail) return null;

    const { data, error } = await adminSupabase.rpc('get_auth_user_providers', {
        p_email: normalizedEmail
    });

    if (!error) {
        const row = Array.isArray(data) ? data[0] : data;
        if (!row) return null;
        return {
            emailConfirmed: Boolean(row.email_confirmed),
            providers: Array.isArray(row.providers) ? row.providers : []
        };
    }

    // Fallback when RPC migration has not been applied yet
    if (error.code === 'PGRST202' && adminSupabase?.auth?.admin?.listUsers) {
        const maxPages = 5;
        const perPage = 1000;
        for (let page = 1; page <= maxPages; page++) {
            const { data: listData, error: listError } = await adminSupabase.auth.admin.listUsers({
                page,
                perPage
            });
            if (listError) throw listError;
            const users = listData?.users || [];
            const match = users.find((u) => (u.email || '').trim().toLowerCase() === normalizedEmail);
            if (match) {
                return {
                    emailConfirmed: Boolean(match.email_confirmed_at),
                    providers: extractUserProviders(match)
                };
            }
            if (users.length < perPage) break;
        }
        return null;
    }

    throw error;
};

const resetPasswordForEmail = async (email, redirectTo, captchaToken) => {
    const options = { redirectTo };
    if (captchaToken) options.captchaToken = captchaToken;
    return await supabase.auth.resetPasswordForEmail(email, options);
};

const NON_CASCADE_FALLBACK_TABLES = [
    'app_settings',
    'ai_analysis_reports',
    'notifications',
    'scraped_jobs',
    'email_logs',
    'cv_versions',
];

const deleteAuthUser = async (userId) => {
    if (!adminSupabase?.auth?.admin?.deleteUser) {
        throw new Error('Supabase admin client is unavailable');
    }
    return await adminSupabase.auth.admin.deleteUser(userId);
};

/**
 * Idempotent post-deletion safety sweep for tables that lacked ON DELETE CASCADE
 * prior to migration 20261224000000_account_deletion_cascades.sql.
 */
const purgeUserDataSweep = async (userId) => {
    const { error: rpcError } = await adminSupabase.rpc('purge_user_data', {
        p_user_id: userId,
    });

    if (!rpcError) return { error: null };

    // Fallback when RPC migration has not been applied yet in this environment
    if (rpcError.code === 'PGRST202') {
        for (const table of NON_CASCADE_FALLBACK_TABLES) {
            const { error } = await adminSupabase
                .from(table)
                .delete()
                .eq('user_id', userId);
            if (error && error.code !== '42P01' && error.code !== 'PGRST205') {
                return { error };
            }
        }
        return { error: null };
    }

    return { error: rpcError };
};

module.exports = {
    signUp,
    signIn,
    refresh,
    getProfile,
    getAuthProvidersByEmail,
    resetPasswordForEmail,
    deleteAuthUser,
    purgeUserDataSweep,
};