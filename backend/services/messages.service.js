const axios = require('axios');
const pdfParseRaw = require('pdf-parse');
const profileRepository = require('../repositories/profile.repository');
const skillsRepository = require('../repositories/skills.repository');
const experienceRepository = require('../repositories/experience.repository');
const settingsService = require('./settings.service');
const cvVersionsService = require('./cvVersions.service');
const { buildBaseCvFromProfile } = require('./tailor.service');
const { buildCareerProfile, buildCandidateContact } = require('../utils/careerProfile.util');
const AppError = require('../utils/AppError');
const {
    AI_ERROR_CODES,
    resolveConfiguredProvider,
    normalizeAiError,
} = require('../utils/aiErrorNormalizer');

/**
 * Extract text content from a PDF buffer (supports pdf-parse v1 function and v2 PDFParse class).
 */
const extractCvText = async (cvFile) => {
    if (!cvFile || cvFile.mimetype !== 'application/pdf') return '';
    if (typeof pdfParseRaw === 'function') {
        const pdfData = await pdfParseRaw(cvFile.buffer);
        return pdfData?.text || '';
    }
    if (typeof pdfParseRaw.default === 'function') {
        const pdfData = await pdfParseRaw.default(cvFile.buffer);
        return pdfData?.text || '';
    }
    if (pdfParseRaw.PDFParse) {
        const parser = new pdfParseRaw.PDFParse({ data: cvFile.buffer });
        try {
            const pdfData = await parser.getText();
            return pdfData?.text || '';
        } finally {
            if (typeof parser.destroy === 'function') {
                await parser.destroy();
            }
        }
    }
    return '';
};

/**
 * Gather user context (profile, active CV, Career & Goals experiences, skills, projects, experience notes)
 * for message generation.
 */
const gatherUserContext = async (userId, supabaseClient) => {
    const [profileResult, skillsResult, projectsResult, experienceResult, userExperiencesResult, activeCvVersion] = await Promise.all([
        profileRepository.findFirstProfile(userId, supabaseClient),
        skillsRepository.findAll(userId, supabaseClient),
        experienceRepository.findAllProjects(userId, supabaseClient),
        experienceRepository.findExperienceText(userId, supabaseClient),
        Promise.resolve()
            .then(() => profileRepository.findUserExperiences(userId, supabaseClient))
            .catch(() => ({ data: [] })),
        Promise.resolve()
            .then(() => cvVersionsService.getDefaultVersion(userId, supabaseClient))
            .catch(() => null),
    ]);

    const cleanSkills = (skillsResult?.data || []).map(({ name, level, category }) => ({
        name,
        level,
        category
    }));

    const cleanProjects = (projectsResult?.data || []).map((p) => {
        const title = p.title || p.name || '';
        const techStack = p.tech_stack || p.tech || '';
        const bullets = Array.isArray(p.bullets)
            ? p.bullets.map((b) => String(b || '').trim()).filter(Boolean)
            : [];
        const description = p.description || bullets.join(' ');
        return {
            title,
            description,
            tech_stack: techStack,
            name: p.name || title,
            tech: p.tech || techStack,
            bullets,
        };
    });

    const profile = profileResult?.data || null;
    const effectiveProfile = profile
        ? {
            ...profile,
            cv: activeCvVersion?.name || profile.cv,
            cv_data: activeCvVersion?.cvData || profile.cv_data,
        }
        : null;
    const profileCvText = effectiveProfile ? buildBaseCvFromProfile(effectiveProfile) : '';
    const careerProfile = buildCareerProfile(profile, userExperiencesResult?.data || []);
    const candidateContact = buildCandidateContact(profile);

    return {
        profile,
        profileCvText,
        careerProfile,
        candidateContact,
        skills: cleanSkills,
        projects: cleanProjects,
        experienceText: experienceResult?.data?.text || ''
    };
};

/**
 * Resolve AI provider and API key from user settings, falling back to any configured key,
 * or throwing a structured error if no AI key is configured.
 */
const resolveAiProvider = (aiConfigs) => {
    const routedProvider = aiConfigs?.ai_routing?.mailCreator?.provider || 'groq';
    const routedModel = aiConfigs?.ai_routing?.mailCreator?.model || null;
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
    return { provider, model };
};

/**
 * Call the AI microservice to generate a message.
 */
const callAiService = async (payload) => {
    const aiServiceUrl = process.env.AI_SERVICE_URL || 'http://127.0.0.1:8001';
    const response = await axios.post(`${aiServiceUrl}/generate-message`, payload);
    return {
        message: response.data.message,
        meta: response.data.meta || null,
    };
};

/**
 * Map AI service errors to user-friendly messages.
 */
const mapAiError = (err, opts = {}) => {
    return normalizeAiError(err, { ...opts, fallbackMessage: 'Failed to generate message' });
};

/**
 * Orchestrate message generation: gather context, resolve AI, call service.
 */
const generateMessage = async (userId, body, cvFile, supabaseClient) => {
    const { purpose, jobLink, description, addresseeName, githubPortfolio, recipientEmail, language } = body;

    // 1. Resolve AI provider
    const aiConfigs = await settingsService.getAllAiConfigs(userId, supabaseClient);
    const { provider, model } = resolveAiProvider(aiConfigs);

    // 2. Extract CV text
    const cvText = await extractCvText(cvFile);

    // 3. Gather user context
    const context = await gatherUserContext(userId, supabaseClient);

    // 4. Call AI service
    const resolvedGithub = (githubPortfolio || context.candidateContact?.github || '').trim();
    const candidateContact = {
        ...(context.candidateContact || {}),
        github: resolvedGithub,
    };

    try {
        const { message, meta } = await callAiService({
            purpose: purpose || 'referral',
            job_link: jobLink || '',
            description: description || '',
            addressee_name: addresseeName || '',
            cv_text: cvText || context.profileCvText || '',
            github_portfolio: resolvedGithub,
            recipient_email: recipientEmail || '',
            language: language || 'En',
            skills_pool: context.skills,
            projects_pool: context.projects,
            experience_text: context.experienceText,
            career_profile: context.careerProfile,
            candidate_contact: candidateContact,
            api_keys: {
                groq_token: aiConfigs.groq_token,
                openai_token: aiConfigs.openai_token,
                claude_token: aiConfigs.claude_token,
                gemini_token: aiConfigs.gemini_token
            },
            provider,
            model
        });

        return { success: true, message, ai_meta: meta || { provider_used: provider, requested_provider: provider, fallback_used: false, warnings: [] } };
    } catch (err) {
        console.error('Error generating message:', err.response?.data || err.message);
        throw mapAiError(err, { provider, aiConfigs });
    }
};

module.exports = { generateMessage, gatherUserContext };
