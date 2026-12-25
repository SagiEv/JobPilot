'use strict';

const settingsService = require('../settings.service');
const { formatDayInTimezone, DEFAULT_TIMEZONE } = require('../../utils/timezone.util');

// Lightweight concurrency limiter so simultaneous exports stay well within the 956 MiB VM RAM budget
const DEFAULT_EXPORT_MAX_CONCURRENCY = Math.max(1, Number(process.env.EXPORT_MAX_CONCURRENCY) || 3);
let activeExports = 0;
const exportQueue = [];

async function withExportSlot(fn) {
    if (activeExports >= DEFAULT_EXPORT_MAX_CONCURRENCY) {
        await new Promise((resolve) => exportQueue.push(resolve));
    }
    activeExports += 1;
    try {
        return await fn();
    } finally {
        activeExports = Math.max(0, activeExports - 1);
        const next = exportQueue.shift();
        if (next) next();
    }
}

const resolveTimezone = async (userId, supabaseClient) => {
    try {
        const s = await settingsService.getSettings(userId, supabaseClient);
        return s?.timezone || DEFAULT_TIMEZONE;
    } catch {
        return DEFAULT_TIMEZONE;
    }
};

const formatDateLabel = (rawDate, tz) => {
    if (!rawDate) return '';
    return formatDayInTimezone(rawDate, tz) || String(rawDate).slice(0, 10);
};

const normalizeBulletsArray = (raw) => {
    if (Array.isArray(raw)) {
        return raw.map((item) => String(item || '').trim()).filter(Boolean);
    }
    if (typeof raw === 'string' && raw.trim()) {
        return raw
            .split(/\r?\n/)
            .map((line) => line.replace(/^[-*•]\s*/, '').trim())
            .filter(Boolean);
    }
    return [];
};

const extractFitScore = (app) => {
    const aiScore = app?.fit_analysis_ai?.ai_score ?? app?.fit_analysis_ai?.overall_score;
    if (typeof aiScore === 'number' && Number.isFinite(aiScore)) return `${Math.round(aiScore)}%`;
    if (typeof app?.fit_score_deterministic === 'number' && Number.isFinite(app.fit_score_deterministic)) {
        return `${Math.round(app.fit_score_deterministic)}%`;
    }
    return '';
};

module.exports = {
    withExportSlot,
    resolveTimezone,
    formatDateLabel,
    normalizeBulletsArray,
    extractFitScore,
};
