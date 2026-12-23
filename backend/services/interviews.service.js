const interviewRepository = require('../repositories/interviews.repository');
const AppError = require('../utils/AppError');
const applicationHistoryService = require('./applicationHistory.service');
const analyticsCache = require('../utils/analyticsCache');
const axios = require('axios');
const { normalizeLineArray } = require('../utils/textNormalizer');
const {
    AI_ERROR_CODES,
    resolveConfiguredProvider,
    normalizeAiError,
} = require('../utils/aiErrorNormalizer');

const AI_SERVICE_URL = process.env.AI_SERVICE_URL || 'http://127.0.0.1:8001';

const normalizeInterviewPayload = (data = {}) => {
    if (!data || typeof data !== 'object') return data;
    const payload = { ...data };
    if (Object.prototype.hasOwnProperty.call(payload, 'keep') && payload.keep !== undefined) {
        payload.keep = normalizeLineArray(payload.keep);
    }
    if (Object.prototype.hasOwnProperty.call(payload, 'improve') && payload.improve !== undefined) {
        payload.improve = normalizeLineArray(payload.improve);
    }
    return payload;
};

const getAllInterviews = async (userId, supabaseClient) => {
    const { data, error } = await interviewRepository.findAll(userId, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);
    return data;
};

const logLinkedInterviewHistory = async (interview, supabaseClient) => {
    if (!interview?.application_id) return;
    const decisionLabel = interview.decision === 'passed'
        ? 'Passed'
        : interview.decision === 'failed'
            ? 'Failed'
            : null;
    const historyNote = decisionLabel ? `Decision: ${decisionLabel}` : null;
    await applicationHistoryService.logChange(
        interview.application_id,
        'Interview Insight Added',
        null,
        null,
        null,
        null,
        historyNote,
        null,
        interview.id,
        null,
        supabaseClient
    );
};

const createInterview = async (userId, data, supabaseClient) => {
    const { data: newInterview, error } = await interviewRepository.create(userId, normalizeInterviewPayload(data), supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);

    await logLinkedInterviewHistory(newInterview, supabaseClient);
    analyticsCache.invalidate(userId);

    return newInterview;
};

const updateInterview = async (userId, id, data, supabaseClient) => {
    const { data: updatedInterview, error } = await interviewRepository.update(userId, id, normalizeInterviewPayload(data), supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);

    // Sync application_history when application_id is updated (linked, changed, or unlinked)
    if (supabaseClient && data && Object.prototype.hasOwnProperty.call(data, 'application_id')) {
        await supabaseClient.from('application_history').delete().eq('interview_id', id);
        await logLinkedInterviewHistory(updatedInterview, supabaseClient);
    }

    analyticsCache.invalidate(userId);
    return updatedInterview;
};

const deleteInterview = async (userId, id, supabaseClient) => {
    if (supabaseClient) {
        const { error: historyErr } = await supabaseClient
            .from('application_history')
            .delete()
            .eq('interview_id', id);
        if (historyErr) {
            console.warn('[interviews.service] Failed to delete linked application_history rows:', historyErr.message);
        }
    }
    const { data, error } = await interviewRepository.remove(userId, id, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);
    if (!Array.isArray(data) || data.length === 0) {
        throw new AppError('Interview insight not found or could not be deleted.', 404);
    }
    analyticsCache.invalidate(userId);
    return { success: true };
};

const getAiReports = async (userId, supabaseClient) => {
    const { data, error } = await interviewRepository.getAnalysisReports(userId, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);
    return data;
};

const generateAiReport = async (userId, supabaseClient) => {
    // 1. Fetch all interviews
    const { data: interviews, error } = await interviewRepository.findAll(userId, supabaseClient);
    if (error) throw new AppError(error.message, error.status || 400, error.code);

    if (!interviews || interviews.length === 0) {
        throw new AppError('No interview data available to analyze.', 400);
    }

    // Extract relevant data
    const interviewsData = interviews.map(i => ({
        company: i.company,
        stage: i.stage || null,
        date: i.date,
        decision: i.decision || null,
        keep: i.keep,
        improve: i.improve
    }));

    // 2. Fetch AI Configs
    const settingsService = require('./settings.service');
    const aiConfigs = await settingsService.getAllAiConfigs(userId, supabaseClient);
    const routedProvider = aiConfigs?.ai_routing?.interviewInsights?.provider || 'groq';
    const routedModel = aiConfigs?.ai_routing?.interviewInsights?.model || null;
    const provider = resolveConfiguredProvider(aiConfigs, routedProvider);

    if (!provider) {
        throw new AppError(
            'No AI API key is configured. Please add an AI provider key in Settings.',
            400,
            AI_ERROR_CODES.AI_NOT_CONFIGURED,
            { provider: routedProvider }
        );
    }
    const model = provider === routedProvider ? routedModel : null;

    // 3. Call AI Service
    let aiResponse;
    try {
        aiResponse = await axios.post(`${AI_SERVICE_URL}/analyze-interviews`, {
            api_keys: {
                groq_token: aiConfigs.groq_token,
                openai_token: aiConfigs.openai_token,
                claude_token: aiConfigs.claude_token,
                gemini_token: aiConfigs.gemini_token
            },
            provider,
            model,
            interviews_data: interviewsData
        });
    } catch (err) {
        throw normalizeAiError(err, { provider, aiConfigs, fallbackMessage: 'Failed to analyze interviews with AI.' });
    }

    const report = aiResponse.data.report;
    const aiMeta = aiResponse.data.meta || {
        provider_used: provider,
        requested_provider: provider,
        fallback_used: false,
        warnings: [],
    };

    // 4. Save to DB
    const { data: savedReport, error: saveError } = await interviewRepository.saveAnalysisReport(userId, {
        keep_report: report.keep_report,
        improve_report: report.improve_report,
        overall_trends: report.overall_trends
    }, supabaseClient);

    if (saveError) throw new AppError(`Failed to save report: ${saveError.message}`, 400);

    return { ...savedReport, ai_meta: aiMeta };
};

module.exports = {
    getAllInterviews,
    createInterview,
    updateInterview,
    deleteInterview,
    getAiReports,
    generateAiReport
};
