const { adminSupabase } = require('../supabaseClient');
const AppError = require('../utils/AppError');
const { canonicalizeJobUrl } = require('../utils/scraper.util');

// ── Queries ──────────────────────────────────────────────────────

const findByUser = async (userId, client) => {
    return await (client || adminSupabase)
        .from('scraped_jobs')
        .select('*')
        .eq('user_id', userId)
        .eq('dismissed', false)
        .order('bookmarked', { ascending: false })
        .order('scraped_at', { ascending: false });
};

const findByUrl = async (userId, url, client) => {
    return await (client || adminSupabase)
        .from('scraped_jobs')
        .select('id')
        .eq('user_id', userId)
        .eq('url', url)
        .maybeSingle();
};

/**
 * Returns all known job URLs for a user (including seen & dismissed tombstones)
 * so future scrapes skip already-handled roles before inserting.
 */
const findKnownUrlsByUser = async (userId, client) => {
    const { data, error } = await (client || adminSupabase)
        .from('scraped_jobs')
        .select('url')
        .eq('user_id', userId);
    if (error) return { data: [], error };
    return { data: (data || []).map((r) => r.url).filter(Boolean), error: null };
};

/**
 * Returns links of applications the user already tracks so they are not re-suggested.
 */
const findAppliedUrlsByUser = async (userId, client) => {
    const { data, error } = await (client || adminSupabase)
        .from('applications')
        .select('link')
        .eq('user_id', userId)
        .not('link', 'is', null);
    if (error) return { data: [], error };
    return { data: (data || []).map((r) => r.link).filter(Boolean), error: null };
};

// ── Mutations ────────────────────────────────────────────────────

const createJob = async (jobData, client) => {
    return await (client || adminSupabase)
        .from('scraped_jobs')
        .upsert([jobData], { onConflict: 'user_id,url', ignoreDuplicates: true })
        .select()
        .single();
};

const createJobsBatch = async (jobs, client) => {
    if (!jobs.length) return { data: [], error: null };
    return await (client || adminSupabase)
        .from('scraped_jobs')
        .upsert(jobs, { onConflict: 'user_id,url', ignoreDuplicates: true })
        .select();
};

const updateJob = async (userId, id, updateData, client) => {
    return await (client || adminSupabase)
        .from('scraped_jobs')
        .update(updateData)
        .eq('id', id)
        .eq('user_id', userId)
        .select()
        .single();
};

/**
 * Soft-dismisses a job so its URL remains as a tombstone under UNIQUE(user_id, url)
 * and will not resurface on future scrapes while the role is still live.
 */
const deleteJob = async (userId, id, client) => {
    const nowIso = new Date().toISOString();
    return await (client || adminSupabase)
        .from('scraped_jobs')
        .update({
            dismissed: true,
            seen: true,
            seen_at: nowIso,
            bookmarked: false,
        })
        .eq('id', id)
        .eq('user_id', userId);
};

/**
 * Soft-dismisses a batch of jobs as tombstones.
 */
const deleteJobsBatch = async (userId, ids, client) => {
    if (!Array.isArray(ids) || ids.length === 0) return { error: null };
    const nowIso = new Date().toISOString();
    return await (client || adminSupabase)
        .from('scraped_jobs')
        .update({
            dismissed: true,
            seen: true,
            seen_at: nowIso,
            bookmarked: false,
        })
        .in('id', ids)
        .eq('user_id', userId);
};

// ── Cleanup (Option B: Prune-When-Closed + Bounded Hard Caps) ────

/**
 * Immediately prunes unbookmarked seen/dismissed tombstones for a site whose URLs
 * are no longer present on the live career page.
 * Safety guard: no-ops if `liveCanonicalUrls` is empty (protects against failed/empty scrapes).
 */
const pruneClosedTombstones = async (userId, siteId, liveCanonicalUrls, client) => {
    if (!siteId || !Array.isArray(liveCanonicalUrls) || liveCanonicalUrls.length === 0) {
        return { prunedCount: 0, error: null };
    }
    const db = client || adminSupabase;
    const { data, error } = await db
        .from('scraped_jobs')
        .select('id, url')
        .eq('user_id', userId)
        .eq('site_id', siteId)
        .eq('bookmarked', false)
        .or('dismissed.eq.true,seen.eq.true');

    if (error || !Array.isArray(data) || data.length === 0) {
        return { prunedCount: 0, error: error || null };
    }

    const liveSet = new Set(liveCanonicalUrls);
    const closedIds = data
        .filter((row) => !liveSet.has(canonicalizeJobUrl(row.url)))
        .map((row) => row.id);

    if (closedIds.length === 0) {
        return { prunedCount: 0, error: null };
    }

    const { error: delError } = await db
        .from('scraped_jobs')
        .delete()
        .in('id', closedIds)
        .eq('user_id', userId);

    return { prunedCount: delError ? 0 : closedIds.length, error: delError || null };
};

/**
 * Prunes unbookmarked unseen suggestions older than `daysAgo` (default 30d).
 */
const deleteStaleUnseenOlderThan = async (daysAgo, client) => {
    const days = Number(daysAgo);
    if (!Number.isFinite(days) || days <= 0) return { data: null, error: null };
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
    return await (client || adminSupabase)
        .from('scraped_jobs')
        .delete()
        .eq('bookmarked', false)
        .eq('seen', false)
        .eq('dismissed', false)
        .lt('scraped_at', cutoff);
};

/**
 * Hard-caps live unbookmarked seen/dismissed tombstones at `daysAgo` (default 45d)
 * so DB storage remains strictly bounded even for evergreen postings.
 */
const deleteTombstonesOlderThan = async (daysAgo, client) => {
    const days = Number(daysAgo);
    if (!Number.isFinite(days) || days <= 0) return { data: null, error: null };
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
    return await (client || adminSupabase)
        .from('scraped_jobs')
        .delete()
        .eq('bookmarked', false)
        .or('dismissed.eq.true,seen.eq.true')
        .lt('scraped_at', cutoff);
};

const deleteOlderThan = deleteStaleUnseenOlderThan;

const deleteSeenOlderThan = deleteTombstonesOlderThan;

// ── Multi-user cron helpers ──────────────────────────────────────

/** Get all users with enabled search sites that are due for scraping */
const findUsersDueForScrape = async (client) => {
    // Get all search_settings rows with their schedule_frequency
    const { data, error } = await (client || adminSupabase)
        .from('search_settings')
        .select('user_id, schedule_frequency, last_scraped_at, keywords, exclude_keywords');
    if (error) throw new AppError(error.message, 400);
    return data || [];
};

/** Get enabled sites for a user */
const findEnabledSites = async (userId, client) => {
    const { data, error } = await (client || adminSupabase)
        .from('search_sites')
        .select('*')
        .eq('user_id', userId)
        .eq('enabled', true);
    if (error) throw new AppError(error.message, 400);
    return data || [];
};

/** Update last_scraped_at on a site */
const markSiteScraped = async (siteId, client) => {
    return await (client || adminSupabase)
        .from('search_sites')
        .update({ last_scraped_at: new Date().toISOString() })
        .eq('id', siteId);
};

/** Persist full source-health patch (status, error, backoff, auto-pause) on a site */
const updateSiteHealth = async (siteId, patch, client) => {
    if (!siteId || !patch) return { data: null, error: null };
    return await (client || adminSupabase)
        .from('search_sites')
        .update(patch)
        .eq('id', siteId);
};

/** Update last_scraped_at on user settings */
const markUserScraped = async (userId, client) => {
    return await (client || adminSupabase)
        .from('search_settings')
        .update({ last_scraped_at: new Date().toISOString() })
        .eq('user_id', userId);
};

module.exports = {
    findByUser,
    findByUrl,
    findKnownUrlsByUser,
    findAppliedUrlsByUser,
    createJob,
    createJobsBatch,
    updateJob,
    deleteJob,
    deleteJobsBatch,
    pruneClosedTombstones,
    deleteStaleUnseenOlderThan,
    deleteTombstonesOlderThan,
    deleteOlderThan,
    deleteSeenOlderThan,
    findUsersDueForScrape,
    findEnabledSites,
    markSiteScraped,
    updateSiteHealth,
    markUserScraped
};
