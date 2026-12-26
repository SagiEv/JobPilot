const { adminSupabase } = require('../supabaseClient');

// ── Per-User API Methods (RLS-enforced via req.supabase) ─────────────────────

const findFeedsByUser = async (userId, client) => {
    const db = client || adminSupabase;
    return await db
        .from('rss_feeds')
        .select('*')
        .eq('user_id', userId)
        .order('id', { ascending: true });
};

const createFeed = async (userId, feedData, client) => {
    const db = client || adminSupabase;
    return await db
        .from('rss_feeds')
        .insert([{ ...feedData, user_id: userId }])
        .select()
        .single();
};

const updateFeed = async (userId, id, updateData, client) => {
    const db = client || adminSupabase;
    return await db
        .from('rss_feeds')
        .update(updateData)
        .eq('id', id)
        .eq('user_id', userId)
        .select()
        .single();
};

const removeFeed = async (userId, id, client) => {
    const db = client || adminSupabase;
    return await db
        .from('rss_feeds')
        .delete()
        .eq('id', id)
        .eq('user_id', userId);
};

const findJobsByUser = async (userId, client) => {
    const db = client || adminSupabase;
    return await db
        .from('rss_jobs')
        .select('*')
        .eq('user_id', userId)
        .eq('dismissed', false)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false });
};

const updateJob = async (userId, id, updateData, client) => {
    const db = client || adminSupabase;
    return await db
        .from('rss_jobs')
        .update(updateData)
        .eq('id', id)
        .eq('user_id', userId)
        .select()
        .single();
};

/**
 * Soft-dismisses an RSS job as a lightweight URL tombstone (clears description
 * to save ~85% storage while preventing the same URL from being re-classified or re-shown).
 */
const dismissJob = async (userId, id, client) => {
    const db = client || adminSupabase;
    return await db
        .from('rss_jobs')
        .update({
            dismissed: true,
            seen: true,
            bookmarked: false,
            description: null,
        })
        .eq('id', id)
        .eq('user_id', userId);
};

// ── Background Cron / Poller Methods (adminSupabase) ─────────────────────────

const findAllFeeds = async () => {
    return await adminSupabase.from('rss_feeds').select('*').order('id', { ascending: true });
};

const findAllJobs = async () => {
    return await adminSupabase
        .from('rss_jobs')
        .select('*')
        .order('created_at', { ascending: false })
        .order('id', { ascending: false });
};

const createJob = async (jobData) => {
    if (jobData.user_id) {
        return await adminSupabase
            .from('rss_jobs')
            .upsert([jobData], { onConflict: 'user_id,url', ignoreDuplicates: true })
            .select()
            .maybeSingle();
    }
    return await adminSupabase.from('rss_jobs').insert([jobData]).select().single();
};

const findJobByUrl = async (url, userId = null) => {
    let query = adminSupabase.from('rss_jobs').select('*').eq('url', url);
    if (userId) {
        query = query.eq('user_id', userId);
    }
    return await query.maybeSingle();
};

/**
 * Returns all known RSS job URLs for a user (including seen & dismissed tombstones)
 * so the poller skips them in memory without N+1 queries.
 */
const findKnownJobUrlsByUser = async (userId) => {
    if (!userId) return { data: [], error: null };
    const { data, error } = await adminSupabase
        .from('rss_jobs')
        .select('url')
        .eq('user_id', userId);
    return { data: (data || []).map((r) => r.url).filter(Boolean), error };
};

/**
 * Loads user's Search & Exclude keywords for Stage 1 deterministic RSS filtering.
 */
const findSearchSettingsForUser = async (userId) => {
    if (!userId) return { data: null, error: null };
    return await adminSupabase
        .from('search_settings')
        .select('keywords, exclude_keywords')
        .eq('user_id', userId)
        .order('id', { ascending: false })
        .limit(1)
        .maybeSingle();
};

/**
 * Persists source-health telemetry, backoff, or auto-pause state on an RSS feed row.
 */
const updateFeedHealth = async (feedId, patch) => {
    if (!feedId || !patch) return { data: null, error: null };
    return await adminSupabase
        .from('rss_feeds')
        .update(patch)
        .eq('id', feedId);
};

const findFirstAppSettings = async () => {
    return await adminSupabase
        .from('app_settings')
        .select('groq_token_encrypted, openai_token_encrypted, claude_token_encrypted, gemini_token_encrypted, ai_routing')
        .limit(1)
        .maybeSingle();
};

const deleteJobsOlderThan = async (daysAgo) => {
    const days = Number(daysAgo);
    if (!Number.isFinite(days) || days <= 0) return { data: null, error: null };
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
    return await adminSupabase
        .from('rss_jobs')
        .delete()
        .eq('bookmarked', false)
        .lt('created_at', cutoff);
};

module.exports = {
    findFeedsByUser,
    findAllFeeds,
    createFeed,
    updateFeed,
    removeFeed,
    findJobsByUser,
    findAllJobs,
    createJob,
    updateJob,
    dismissJob,
    findJobByUrl,
    findKnownJobUrlsByUser,
    findSearchSettingsForUser,
    updateFeedHealth,
    findFirstAppSettings,
    deleteJobsOlderThan,
};
