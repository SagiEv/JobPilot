
const TABLE = 'app_settings';

const findSettings = async (userId, client) => {
    return await client.from(TABLE).select('*').eq('user_id', userId).limit(1).maybeSingle();
};

const upsertSettings = async (userId, data, client) => {
    const { data: existing } = await findSettings(userId, client);

    if (existing) {
        return await client
            .from(TABLE)
            .update(data)
            .eq('id', existing.id)
            .select()
            .limit(1)
            .maybeSingle();
    } else {
        const { data: inserted, error } = await client
            .from(TABLE)
            .insert({ user_id: userId, ...data })
            .select()
            .limit(1)
            .maybeSingle();
            
        // If insert fails because the row suddenly exists (race condition) or RLS
        if (error) return { data: null, error };
        return { data: inserted, error: null };
    }
};

const SMTP_POLL_COLUMNS_WITH_DISCOVERY =
    'user_id, timezone, smtp_email, smtp_host, smtp_port, smtp_password_encrypted, smtp_last_uid, smtp_poll_interval_min, smtp_last_polled_at, smtp_auto_create_linkedin, smtp_suggest_missing_apps, smtp_auto_create_interviews, smtp_suggest_calendar_events';
const SMTP_POLL_COLUMNS_BASE =
    'user_id, smtp_email, smtp_host, smtp_port, smtp_password_encrypted, smtp_last_uid, smtp_poll_interval_min, smtp_last_polled_at';

const findSmtpEnabledUsers = async (client) => {
    let { data, error } = await client
        .from(TABLE)
        .select(SMTP_POLL_COLUMNS_WITH_DISCOVERY)
        .eq('smtp_enabled', true)
        .not('smtp_email', 'is', null)
        .not('smtp_password_encrypted', 'is', null);

    // Graceful fallback if optional discovery columns have not been migrated yet
    if (
        error &&
        (error.code === '42703' ||
            String(error.message || '').includes('smtp_auto_create_linkedin') ||
            String(error.message || '').includes('smtp_suggest_missing_apps') ||
            String(error.message || '').includes('smtp_auto_create_interviews') ||
            String(error.message || '').includes('smtp_suggest_calendar_events') ||
            String(error.message || '').includes('timezone'))
    ) {
        ({ data, error } = await client
            .from(TABLE)
            .select(SMTP_POLL_COLUMNS_BASE)
            .eq('smtp_enabled', true)
            .not('smtp_email', 'is', null)
            .not('smtp_password_encrypted', 'is', null));
    }

    return { data, error };
};

const findSmtpPollMeta = async (userId, client) => {
    return await client
        .from(TABLE)
        .select('smtp_last_polled_at, smtp_poll_interval_min')
        .eq('user_id', userId)
        .single();
};

const updateSmtpPollState = async (userId, { lastPolledAt, lastUid }, client) => {
    const updateData = { smtp_last_polled_at: lastPolledAt || new Date().toISOString() };
    if (lastUid) updateData.smtp_last_uid = lastUid;

    return await client
        .from(TABLE)
        .update(updateData)
        .eq('user_id', userId);
};

module.exports = {
    findSettings,
    upsertSettings,
    findSmtpEnabledUsers,
    findSmtpPollMeta,
    updateSmtpPollState,
};
