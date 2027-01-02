const settingsRepository = require('../repositories/settings.repository');
const emailLogsRepo = require('../repositories/emailLogs.repository');
const AppError = require('../utils/AppError');
const { encrypt, decrypt } = require('../utils/encryption');
const { validateAiToken } = require('../utils/ai_validator');

const MASKED = '••••••••••••••••••••••••••••••••••••••••';

const isMissingOptionalSettingsColError = (error) => {
    if (!error) return false;
    const code = String(error.code || '');
    const msg = String(error.message || '').toLowerCase();
    return (
        code === '42703' ||
        code === 'PGRST204' ||
        msg.includes('onboarding_state') ||
        msg.includes('smtp_auto_create_linkedin') ||
        msg.includes('smtp_suggest_missing_apps') ||
        msg.includes('smtp_auto_create_interviews') ||
        msg.includes('smtp_suggest_calendar_events')
    );
};

const sanitizeOnboardingState = (raw) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const allowedStatuses = new Set(['not_started', 'completed', 'skipped', 'remind_later']);
    const next = {};
    if (allowedStatuses.has(raw.wizardStatus)) next.wizardStatus = raw.wizardStatus;
    if (Array.isArray(raw.completedTours)) {
        next.completedTours = raw.completedTours.filter((x) => typeof x === 'string').slice(0, 30);
    }
    if (Array.isArray(raw.dismissedEmptyGuides)) {
        next.dismissedEmptyGuides = raw.dismissedEmptyGuides.filter((x) => typeof x === 'string').slice(0, 30);
    }
    if (typeof raw.dismissedAiCandidateNudge === 'boolean') {
        next.dismissedAiCandidateNudge = raw.dismissedAiCandidateNudge;
    }
    if (typeof raw.showEmptyGuides === 'boolean') {
        next.showEmptyGuides = raw.showEmptyGuides;
    }
    if (typeof raw.showPagePrompts === 'boolean') {
        next.showPagePrompts = raw.showPagePrompts;
    }
    if (typeof raw.updatedAt === 'string') {
        next.updatedAt = raw.updatedAt.slice(0, 64);
    }
    return next;
};

const getSettings = async (userId, supabaseClient) => {
    const { data, error } = await settingsRepository.findSettings(userId, supabaseClient);
    if (error && error.code !== 'PGRST116') throw new AppError(error.message, error.status || 400, error.code);

    const settings = data || {};

    let groqDecrypted = settings.groq_token_encrypted ? decrypt(settings.groq_token_encrypted) : null;
    let openaiDecrypted = settings.openai_token_encrypted ? decrypt(settings.openai_token_encrypted) : null;
    let claudeDecrypted = settings.claude_token_encrypted ? decrypt(settings.claude_token_encrypted) : null;
    let geminiDecrypted = settings.gemini_token_encrypted ? decrypt(settings.gemini_token_encrypted) : null;

    // Mask the tokens — never send the raw keys to the frontend
    return {
        groq_token_set: !!groqDecrypted,
        groq_token_preview: groqDecrypted ? `${groqDecrypted.slice(0, 6)}${MASKED.slice(6)}` : null,
        openai_token_set: !!openaiDecrypted,
        openai_token_preview: openaiDecrypted ? `${openaiDecrypted.slice(0, 6)}${MASKED.slice(6)}` : null,
        claude_token_set: !!claudeDecrypted,
        claude_token_preview: claudeDecrypted ? `${claudeDecrypted.slice(0, 6)}${MASKED.slice(6)}` : null,
        gemini_token_set: !!geminiDecrypted,
        gemini_token_preview: geminiDecrypted ? `${geminiDecrypted.slice(0, 6)}${MASKED.slice(6)}` : null,
        ai_routing: settings.ai_routing || {},
        timezone: settings.timezone || 'Asia/Jerusalem',
        // SMTP / IMAP fields (password never sent)
        smtp_email: settings.smtp_email || null,
        smtp_host: settings.smtp_host || null,
        smtp_port: settings.smtp_port || 993,
        smtp_enabled: settings.smtp_enabled || false,
        smtp_poll_interval_min: settings.smtp_poll_interval_min || 15,
        smtp_auto_create_linkedin: settings.smtp_auto_create_linkedin !== false,
        smtp_suggest_missing_apps: settings.smtp_suggest_missing_apps !== false,
        smtp_auto_create_interviews: settings.smtp_auto_create_interviews !== false,
        smtp_suggest_calendar_events: settings.smtp_suggest_calendar_events !== false,
        smtp_password_set: !!settings.smtp_password_encrypted,
        smtp_last_polled_at: settings.smtp_last_polled_at || null,
        onboarding_state: settings.onboarding_state && typeof settings.onboarding_state === 'object'
            ? settings.onboarding_state
            : null,
    };
};

const saveSettings = async (userId, payload, supabaseClient) => {
    const updateData = {};

    const validateAndSetToken = async (provider, payloadKey, encryptedKey, supabaseClient) => {
        if (payloadKey in payload) {
            const rawToken = payload[payloadKey];
            if (rawToken) {
                const { valid, error } = await validateAiToken(provider, rawToken);
                if (!valid) throw new AppError(error || `Invalid ${provider} token`, 400);
                updateData[encryptedKey] = encrypt(rawToken);
            } else {
                updateData[encryptedKey] = null;
            }
        }
    };

    await validateAndSetToken('groq', 'groq_token', 'groq_token_encrypted');
    await validateAndSetToken('openai', 'openai_token', 'openai_token_encrypted');
    await validateAndSetToken('claude', 'claude_token', 'claude_token_encrypted');
    await validateAndSetToken('gemini', 'gemini_token', 'gemini_token_encrypted');

    if ('ai_routing' in payload) {
        updateData.ai_routing = payload.ai_routing;
    }
    
    if ('timezone' in payload) {
        updateData.timezone = payload.timezone;
    }

    // SMTP / IMAP fields
    if ('smtp_email' in payload) updateData.smtp_email = payload.smtp_email || null;
    if ('smtp_host' in payload) updateData.smtp_host = payload.smtp_host || null;
    if ('smtp_port' in payload) updateData.smtp_port = payload.smtp_port || 993;
    if ('smtp_enabled' in payload) updateData.smtp_enabled = payload.smtp_enabled;
    if ('smtp_poll_interval_min' in payload) updateData.smtp_poll_interval_min = payload.smtp_poll_interval_min;
    if ('smtp_auto_create_linkedin' in payload) updateData.smtp_auto_create_linkedin = Boolean(payload.smtp_auto_create_linkedin);
    if ('smtp_suggest_missing_apps' in payload) updateData.smtp_suggest_missing_apps = Boolean(payload.smtp_suggest_missing_apps);
    if ('smtp_auto_create_interviews' in payload) updateData.smtp_auto_create_interviews = Boolean(payload.smtp_auto_create_interviews);
    if ('smtp_suggest_calendar_events' in payload) updateData.smtp_suggest_calendar_events = Boolean(payload.smtp_suggest_calendar_events);
    if ('smtp_password' in payload) {
        updateData.smtp_password_encrypted = payload.smtp_password
            ? encrypt(payload.smtp_password)
            : null;
    }

    if ('onboarding_state' in payload) {
        updateData.onboarding_state = sanitizeOnboardingState(payload.onboarding_state);
    }

    let { data, error } = await settingsRepository.upsertSettings(userId, updateData, supabaseClient);
    // Graceful degradation if optional columns (onboarding_state, smtp_auto_create_linkedin,
    // smtp_suggest_missing_apps) have not been migrated in the DB yet
    const hasOptionalCol =
        'onboarding_state' in updateData ||
        'smtp_auto_create_linkedin' in updateData ||
        'smtp_suggest_missing_apps' in updateData ||
        'smtp_auto_create_interviews' in updateData ||
        'smtp_suggest_calendar_events' in updateData;
    if (error && hasOptionalCol && isMissingOptionalSettingsColError(error)) {
        const {
            onboarding_state: _droppedOnboarding,
            smtp_auto_create_linkedin: _droppedAutoCreate,
            smtp_suggest_missing_apps: _droppedSuggest,
            smtp_auto_create_interviews: _droppedAutoInterviews,
            smtp_suggest_calendar_events: _droppedSuggestEvents,
            ...fallbackUpdate
        } = updateData;
        if (Object.keys(fallbackUpdate).length > 0) {
            ({ data, error } = await settingsRepository.upsertSettings(userId, fallbackUpdate, supabaseClient));
        } else {
            const existing = await settingsRepository.findSettings(userId, supabaseClient);
            data = existing.data || {};
            error = null;
        }
    }
    if (error) throw new AppError(error.message, error.status || 400, error.code);

    return {
        groq_token_set: !!data?.groq_token_encrypted,
        openai_token_set: !!data?.openai_token_encrypted,
        claude_token_set: !!data?.claude_token_encrypted,
        gemini_token_set: !!data?.gemini_token_encrypted,
        ai_routing: data?.ai_routing || {},
        timezone: data?.timezone || 'Asia/Jerusalem',
        smtp_email: data?.smtp_email || null,
        smtp_host: data?.smtp_host || null,
        smtp_port: data?.smtp_port || 993,
        smtp_enabled: data?.smtp_enabled || false,
        smtp_poll_interval_min: data?.smtp_poll_interval_min || 15,
        smtp_auto_create_linkedin:
            data?.smtp_auto_create_linkedin !== undefined
                ? Boolean(data.smtp_auto_create_linkedin)
                : (updateData.smtp_auto_create_linkedin !== undefined ? updateData.smtp_auto_create_linkedin : true),
        smtp_suggest_missing_apps:
            data?.smtp_suggest_missing_apps !== undefined
                ? Boolean(data.smtp_suggest_missing_apps)
                : (updateData.smtp_suggest_missing_apps !== undefined ? updateData.smtp_suggest_missing_apps : true),
        smtp_auto_create_interviews:
            data?.smtp_auto_create_interviews !== undefined
                ? Boolean(data.smtp_auto_create_interviews)
                : (updateData.smtp_auto_create_interviews !== undefined ? updateData.smtp_auto_create_interviews : true),
        smtp_suggest_calendar_events:
            data?.smtp_suggest_calendar_events !== undefined
                ? Boolean(data.smtp_suggest_calendar_events)
                : (updateData.smtp_suggest_calendar_events !== undefined ? updateData.smtp_suggest_calendar_events : true),
        smtp_password_set: !!data?.smtp_password_encrypted,
        smtp_last_polled_at: data?.smtp_last_polled_at || null,
        onboarding_state: data?.onboarding_state && typeof data.onboarding_state === 'object'
            ? data.onboarding_state
            : (updateData.onboarding_state || null),
    };
};

// Internal use only — never exposed via HTTP
const getAllAiConfigs = async (userId, supabaseClient) => {
    const { data, error } = await settingsRepository.findSettings(userId, supabaseClient);
    if (error) return null;
    
    return {
        groq_token: data?.groq_token_encrypted ? decrypt(data.groq_token_encrypted) : null,
        openai_token: data?.openai_token_encrypted ? decrypt(data.openai_token_encrypted) : null,
        claude_token: data?.claude_token_encrypted ? decrypt(data.claude_token_encrypted) : null,
        gemini_token: data?.gemini_token_encrypted ? decrypt(data.gemini_token_encrypted) : null,
        ai_routing: data?.ai_routing || {}
    };
};

const testSmtpConnection = async (userId, { smtp_email, smtp_host, smtp_port, smtp_password } = {}, supabaseClient) => {
    let email = smtp_email;
    let host = smtp_host;
    let port = smtp_port || 993;
    let password = smtp_password;

    // If no password provided in payload, fall back to saved encrypted credentials
    if (!password) {
        const { data: settings } = await settingsRepository.findSettings(userId, supabaseClient);
        if (!settings?.smtp_password_encrypted) {
            throw new AppError('No password provided and none saved.', 400);
        }
        email = email || settings.smtp_email;
        host = host || settings.smtp_host;
        port = port || settings.smtp_port || 993;
        password = decrypt(settings.smtp_password_encrypted);
    }

    if (!email || !host || !password) {
        throw new AppError('Email, host, and password are required.', 400);
    }

    // Lazy require avoids circular load with mailPoller -> applications.service -> settings.service
    const { testImapConnection } = require('./mailPoller.service');
    return await testImapConnection({ host, port, email, password });
};

const getEmailLogs = async (userId, rawLimit, supabaseClient) => {
    const parsedLimit = parseInt(rawLimit, 10);
    const limit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.min(parsedLimit, 200) : 50;
    const { data, error } = await emailLogsRepo.findByUser(userId, limit, supabaseClient);
    if (error) throw new AppError(error.message, 400);
    return data || [];
};

const testAiToken = async (userId, provider, supabaseClient) => {
    if (!provider) {
        throw new AppError('Provider is required.', 400);
    }

    const { data: settings } = await settingsRepository.findSettings(userId, supabaseClient);
    const encryptedKey = settings?.[`${provider}_token_encrypted`];
    const rawToken = encryptedKey ? decrypt(encryptedKey) : null;
    if (!rawToken) {
        throw new AppError('No token configured for this provider.', 400);
    }

    const result = await validateAiToken(provider, rawToken);
    if (result.valid) {
        return { success: true, provider };
    }
    return {
        success: false,
        provider,
        error: result.error,
        error_code: result.error_code || 'INVALID_API_KEY',
    };
};

module.exports = {
    getSettings,
    saveSettings,
    getAllAiConfigs,
    testSmtpConnection,
    getEmailLogs,
    testAiToken,
};
