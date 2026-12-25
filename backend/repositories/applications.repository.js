const supabase = require('../supabaseClient');

const ARCHIVED_STATUSES = ['Rejected', 'Ignored', 'Withdrawn'];
const SLIM_APPLICATION_COLUMNS =
    'id, company, role_id, date, status, stage, location, referal, link, cv_file, last_status_date, rejection_reason, automatic_rejection, fit_score_deterministic, fit_analysis_ai, user_id';

const findAll = async (userId, client, columns = '*') => {
    return await client
        .from('applications')
        .select(columns)
        .eq('user_id', userId);
};

/**
 * Fetch active/non-archived applications with all columns (including full `info` JD text),
 * while fetching archived applications (Rejected / Ignored / Withdrawn) without the multi-KB
 * `info` column to cut Supabase egress and Node JSON/gzip overhead by ~58-80%.
 */
const findAllSlimArchived = async (userId, client) => {
    const archivedFilter = `(${ARCHIVED_STATUSES.map((s) => `"${s}"`).join(',')})`;
    const [activeRes, archivedRes] = await Promise.all([
        client
            .from('applications')
            .select('*')
            .eq('user_id', userId)
            .or(`status.is.null,status.not.in.${archivedFilter}`),
        client
            .from('applications')
            .select(SLIM_APPLICATION_COLUMNS)
            .eq('user_id', userId)
            .in('status', ARCHIVED_STATUSES),
    ]);

    if (activeRes.error) return { data: null, error: activeRes.error };
    if (archivedRes.error) return { data: null, error: archivedRes.error };

    const activeRows = (activeRes.data || []).map((row) => ({
        ...row,
        info_omitted: false,
    }));
    const archivedRows = (archivedRes.data || []).map((row) => ({
        ...row,
        info: null,
        info_omitted: true,
    }));

    return {
        data: [...activeRows, ...archivedRows],
        error: null,
    };
};

const findById = async (userId, id, client) => {
    return await client
        .from('applications')
        .select('*')
        .eq('id', id)
        .eq('user_id', userId)
        .single();
};

const findDuplicate = async (userId, { company, role_id, date }, client) => {
    const cleanCompany = (company || '').trim();
    const cleanRoleId = (role_id || '').trim();
    if (!cleanCompany || !cleanRoleId) {
        return { data: null, error: null };
    }

    let query = client
        .from('applications')
        .select('*')
        .eq('user_id', userId)
        .ilike('company', cleanCompany)
        .ilike('role_id', cleanRoleId);

    if (date) {
        const dayStr = String(date).trim().slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(dayStr)) {
            const dayStart = `${dayStr}T00:00:00.000Z`;
            const nextDay = new Date(dayStart);
            nextDay.setUTCDate(nextDay.getUTCDate() + 1);
            query = query.gte('date', dayStart).lt('date', nextDay.toISOString());
        } else {
            query = query.eq('date', dayStr);
        }
    }

    return await query.limit(1).maybeSingle();
};

const create = async (userId, applicationData, client) => {
    return await client
        .from('applications')
        .insert({ ...applicationData, user_id: userId })
        .select()
        .single();
};

const update = async (userId, id, updateData, client) => {
    return await client
        .from('applications')
        .update(updateData)
        .eq('id', id)
        .eq('user_id', userId)
        .select()
        .single();
};

const updateFitAnalysis = async (userId, id, fitAnalysisAi, client) => {
    return await client
        .from('applications')
        .update({ fit_analysis_ai: fitAnalysisAi })
        .eq('id', id)
        .eq('user_id', userId);
};

const remove = async (userId, id, client) => {
    return await client
        .from('applications')
        .delete()
        .eq('id', id)
        .eq('user_id', userId);
};

const bulkInsert = async (userId, applications, client) => {
    return await client
        .from('applications')
        .insert(applications.map(app => ({ ...app, user_id: userId })))
        .select();
};

const getUserAnalyticsMetricsRpc = async (userId, client) => {
    if (typeof client?.rpc !== 'function') return null;
    return await client.rpc('get_user_analytics_metrics', {
        p_user_id: userId,
    });
};

module.exports = {
    findAll,
    findAllSlimArchived,
    findById,
    findDuplicate,
    create,
    update,
    updateFitAnalysis,
    remove,
    bulkInsert,
    getUserAnalyticsMetricsRpc,
    ARCHIVED_STATUSES,
    SLIM_APPLICATION_COLUMNS,
};