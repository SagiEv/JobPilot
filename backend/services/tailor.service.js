const profileRepository = require('../repositories/profile.repository');
const AppError = require('../utils/AppError');
const skillsRepository = require('../repositories/skills.repository');
const experienceRepository = require('../repositories/experience.repository');
const settingsService = require('./settings.service');
const pdfParseRaw = require('pdf-parse');
const parsePdfBuffer = async (buffer) => {
    const fn = typeof pdfParseRaw === 'function' ? pdfParseRaw : (typeof pdfParseRaw.default === 'function' ? pdfParseRaw.default : null);
    if (fn) return await fn(buffer);
    if (pdfParseRaw.PDFParse) {
        const parser = new pdfParseRaw.PDFParse({ data: buffer });
        try {
            return await parser.getText();
        } finally {
            if (typeof parser.destroy === 'function') await parser.destroy();
        }
    }
    throw new Error('Unsupported pdf-parse export');
};

const axios = require('axios');
const { scrapeJobPage } = require('../utils/scraper.util');
const { normalizeJobInput } = require('../utils/jobInputNormalizer');
const jobService = require('./job.service');
const cvVersionsService = require('./cvVersions.service');
const {
    validatePdfBuffer,
    validateExtractedCvText,
    validateJobDescriptionInput,
} = require('../utils/cvInputGuard.util');
const {
    AI_ERROR_CODES,
    resolveConfiguredProvider,
    normalizeAiError,
} = require('../utils/aiErrorNormalizer');
const { buildCareerProfile } = require('../utils/careerProfile.util');

const AI_SERVICE_URL = process.env.AI_SERVICE_URL || 'http://127.0.0.1:8001';

const htmlToCvPlainText = (html = '') => {
    if (!html || typeof html !== 'string') return '';
    return html
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<li[^>]*>/gi, '\n- ')
        .replace(/<\/(p|div|h[1-6]|ul|ol|li)>/gi, '\n')
        .replace(/<[^>]+>/g, '')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;|&apos;/gi, "'")
        .replace(/[ \t]+/g, ' ')
        .replace(/\n[ \t]+/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
};

const buildBaseCvFromProfile = (profile = {}) => {
    const parts = [];
    if (profile.name) {
        parts.push(`# ${profile.name.trim()}`);
    }
    const contact = [
        profile.email,
        profile.phone,
        profile.linkedin,
        profile.github || profile.website,
    ].filter((v) => typeof v === 'string' && v.trim());
    if (contact.length > 0) {
        parts.push(contact.join(' | '));
    }

    const cvData = profile.cv_data || {};
    const sectionOrder = [
        ['summary', 'Summary'],
        ['technicalSkills', 'Technical Skills'],
        ['experience', 'Experience'],
        ['projects', 'Projects'],
        ['education', 'Education'],
        ['additionalInformation', 'Additional Information'],
    ];

    let hasCvSection = false;
    for (const [key, title] of sectionOrder) {
        const text = htmlToCvPlainText(cvData[key]);
        if (text) {
            hasCvSection = true;
            parts.push(`## ${title}\n${text}`);
        }
    }

    if (hasCvSection) {
        return parts.join('\n\n').trim();
    }

    // Only fall back to legacy profile.cv if it looks like real resume text (not a filename)
    const legacyCv = typeof profile.cv === 'string' ? profile.cv.trim() : '';
    const looksLikeFilename =
        legacyCv.length < 200 &&
        !legacyCv.includes('\n') &&
        (/\.(pdf|docx?|txt|md)$/i.test(legacyCv) || legacyCv.split(/\s+/).length <= 8);

    if (legacyCv && !looksLikeFilename) {
        parts.push(legacyCv);
        return parts.join('\n\n').trim();
    }

    return parts.join('\n\n').trim();
};

const STOP_WORDS = new Set([
    'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'will', 'your',
    'are', 'our', 'you', 'work', 'working', 'experience', 'strong', 'team', 'role',
    'using', 'into', 'across', 'including', 'ability', 'skills', 'years', 'plus',
]);

const tokenizeForRank = (text = '') =>
    String(text || '')
        .toLowerCase()
        .replace(/[^a-z0-9+#./-]+/g, ' ')
        .split(/\s+/)
        .filter((tok) => tok.length >= 2 && !STOP_WORDS.has(tok));

const normalizeProjectForAi = (p = {}) => {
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
};

/**
 * Deterministic keyword-overlap fallback ranker when vector embeddings are unavailable.
 * Keeps the most job-relevant items (plus any items already referenced in baseCv) capped at `limit`.
 */
const rankByKeywordOverlap = (items = [], jobText = '', textExtractor, limit = 10, baseCvText = '') => {
    if (!Array.isArray(items) || items.length <= limit) {
        return Array.isArray(items) ? items : [];
    }

    const jobTokens = new Set(tokenizeForRank(jobText));
    const lowerJob = String(jobText || '').toLowerCase();
    const lowerBaseCv = String(baseCvText || '').toLowerCase();

    const scored = items.map((item, index) => {
        const rawText = String(textExtractor(item) || '');
        const lowerItem = rawText.toLowerCase();
        const itemTokens = new Set(tokenizeForRank(rawText));

        let score = 0;
        for (const tok of itemTokens) {
            if (jobTokens.has(tok)) score += 2;
        }
        // Bonus for direct phrase hit (e.g. "node.js", "react", "kubernetes")
        const primaryName = lowerItem.split(/\s+/)[0];
        if (primaryName && primaryName.length >= 2 && lowerJob.includes(primaryName)) {
            score += 3;
        }
        // Slight preference for items already present in the user's base CV
        if (primaryName && primaryName.length >= 3 && lowerBaseCv.includes(primaryName)) {
            score += 1;
        }
        return { item, score, index };
    });

    scored.sort((a, b) => (b.score - a.score) || (a.index - b.index));
    return scored.slice(0, limit).map((s) => s.item);
};

const runTailoring = async (userId, jobDescription, mode = 'full', useProfile = true, cvFile = null, supabaseClient = null, pipeline_mode = 'standard', jobId = null, cvVersionId = null) => {

    // 1. Get AI configs
    const aiConfigs = await settingsService.getAllAiConfigs(userId, supabaseClient);
    const routed = aiConfigs?.ai_routing?.cvTailoring || { provider: 'groq', model: null };
    const resolvedProvider = resolveConfiguredProvider(aiConfigs, routed.provider);

    if (!resolvedProvider) {
        throw new AppError(
            `API key for ${routed.provider} is not configured. Please add an AI provider key in Settings.`,
            400,
            AI_ERROR_CODES.AI_NOT_CONFIGURED,
            { provider: routed.provider }
        );
    }

    const routing = {
        provider: resolvedProvider,
        model: resolvedProvider === routed.provider ? routed.model : null,
    };

    const isFastMode = String(pipeline_mode || 'standard').toLowerCase() === 'fast';
    const totalSteps = isFastMode ? 1 : 3;
    if (jobId) {
        jobService.setJobProgress(jobId, {
            step: 0,
            totalSteps,
            label: 'Preparing your profile & matching relevant experience…',
            requestedProvider: routing.provider,
            activeProvider: routing.provider,
            fallbackUsed: false,
            fallbackNotice: null,
        });
    }

    // 2. Fetch context based on user choice (+ always fetch Career & Goals ground truth)
    let profile = null;
    let baseCvText = "";
    let cvData = {};
    let userExperiences = [];

    if (useProfile) {
        const [profileResult, expResult] = await Promise.all([
            profileRepository.findFirstProfile(userId, supabaseClient),
            Promise.resolve()
                .then(() => profileRepository.findUserExperiences(userId, supabaseClient))
                .catch(() => ({ data: [] })),
        ]);
        profile = profileResult?.data || {};
        userExperiences = expResult?.data || [];
        let selectedVersion = null;
        try {
            selectedVersion = await cvVersionsService.getVersionOrDefault(userId, cvVersionId, supabaseClient);
        } catch (err) {
            console.warn('[tailor.service] Falling back to profile.cv_data:', err.message);
        }
        cvData = selectedVersion?.cvData || profile?.cv_data || {};
        const mergedProfile = {
            ...profile,
            cv: selectedVersion?.name || profile?.cv,
            cv_data: cvData,
        };
        baseCvText = buildBaseCvFromProfile(mergedProfile);
    } else if (cvFile) {
        validatePdfBuffer(cvFile);
        try {
            const pdfData = await parsePdfBuffer(cvFile.buffer);
            baseCvText = validateExtractedCvText(pdfData?.text || '');
        } catch (err) {
            if (err instanceof AppError) throw err;
            console.error("Failed to parse PDF:", err);
            throw new AppError("Failed to parse uploaded PDF file. Please ensure it is a valid PDF.", 400);
        }
        try {
            const [profileResult, expResult] = await Promise.all([
                profileRepository.findFirstProfile(userId, supabaseClient),
                profileRepository.findUserExperiences(userId, supabaseClient),
            ]);
            profile = profileResult?.data || {};
            userExperiences = expResult?.data || [];
        } catch (err) {
            console.warn('[tailor.service] Failed to load Career & Goals for PDF tailoring:', err.message);
        }
    } else {
        throw new AppError("No CV provided. Please use profile CV or upload a PDF.", 400);
    }

    const careerProfile = buildCareerProfile(profile, userExperiences);

    const { getEmbedding } = require('./embedding.service');
    
    const cleanText = (txt) => txt ? txt.replace(/[ \t]+/g, ' ').replace(/\n\s*\n/g, '\n').trim() : "";
    const normalizedJob = normalizeJobInput(jobDescription);
    const safeJobDesc = validateJobDescriptionInput(cleanText(normalizedJob.normalizedText)).substring(0, 15000);
    const safeBaseCv = cleanText(baseCvText).substring(0, 20000);
    const { data: experienceText } = await experienceRepository.findExperienceText(userId, supabaseClient);
    const safeExpText = cleanText(experienceText?.text).substring(0, 10000);

    // ── Vector Search (RAG) ──
    const jobEmbedding = await getEmbedding(safeJobDesc);
    let projects = [];
    let skills = [];

    if (jobEmbedding) {
        // Run vector search via Supabase RPC
        const [projRpc, skillRpc] = await Promise.all([
            supabaseClient.rpc('match_projects', {
                query_embedding: jobEmbedding,
                match_threshold: 0.1,
                match_count: 5,
                p_user_id: userId,
            }),
            supabaseClient.rpc('match_skills', {
                query_embedding: jobEmbedding,
                match_threshold: 0.1,
                match_count: 20,
                p_user_id: userId,
            }),
        ]);
        if (projRpc?.error) {
            console.warn('[tailor.service] match_projects RPC failed, using keyword fallback:', projRpc.error.message);
        } else {
            projects = projRpc?.data || [];
        }
        if (skillRpc?.error) {
            console.warn('[tailor.service] match_skills RPC failed, using keyword fallback:', skillRpc.error.message);
        } else {
            skills = skillRpc?.data || [];
        }
    }

    // Fallback when embeddings are unavailable OR RPC returned empty (e.g. unembedded rows)
    if (projects.length === 0) {
        const { data: allProjects } = await experienceRepository.findAllProjects(userId, supabaseClient);
        projects = rankByKeywordOverlap(
            (allProjects || []).map(normalizeProjectForAi),
            safeJobDesc,
            (p) => `${p.title || ''} ${p.tech_stack || ''} ${p.description || ''}`,
            8,
            safeBaseCv
        );
    }
    if (skills.length === 0) {
        const { data: allSkills } = await skillsRepository.findAll(userId, supabaseClient);
        skills = rankByKeywordOverlap(
            allSkills || [],
            safeJobDesc,
            (s) => `${s.name || ''} ${s.category || ''}`,
            35,
            safeBaseCv
        );
    }

    // 3. Assemble payload
    const cleanSkills = skills.map(s => ({
        name: s.name,
        level: s.level,
        category: s.category
    }));

    const cleanProjects = projects.map(normalizeProjectForAi);

    const payload = {
        job_description: safeJobDesc,
        api_keys: {
            groq_token: aiConfigs.groq_token,
            openai_token: aiConfigs.openai_token,
            claude_token: aiConfigs.claude_token,
            gemini_token: aiConfigs.gemini_token
        },
        provider: routing.provider,
        pipeline_mode: pipeline_mode,
        model: routing.model,
        base_cv: safeBaseCv,
        cv_data: cvData,
        skills_pool: cleanSkills,
        projects_pool: cleanProjects,
        experience_text: safeExpText,
        career_profile: careerProfile,
        mode: mode
    };

    // 4. Send to Python Microservice (streaming NDJSON for zero-overhead live status)
    const callAiStreaming = async () => {
        const response = await axios.post(`${AI_SERVICE_URL}/tailor/stream`, payload, {
            headers: { 'Content-Type': 'application/json' },
            responseType: 'stream',
            timeout: 300000,
        });

        // Graceful fallback if an upstream proxy or mock returned a plain JSON object instead of a stream
        if (!response.data || typeof response.data.on !== 'function') {
            return response.data;
        }

        return await new Promise((resolve, reject) => {
            let buffer = '';
            let finalResult = null;
            let streamError = null;
            let fallbackMeta = { fallbackUsed: false, fallbackNotice: null, activeProvider: routing.provider };
            const providerWarnings = [];

            const handleLine = (line) => {
                const trimmed = line.trim();
                if (!trimmed) return;
                let event;
                try {
                    event = JSON.parse(trimmed);
                } catch {
                    return;
                }

                if (event.type === 'status') {
                    if (jobId) {
                        jobService.setJobProgress(jobId, {
                            step: event.step ?? 1,
                            totalSteps: event.total_steps ?? totalSteps,
                            label: event.label || 'Tailoring your CV…',
                        });
                    }
                } else if (event.type === 'provider_warning') {
                    const warnEntry = {
                        provider: event.provider,
                        error_code: event.error_code,
                        fallback_provider: event.fallback_provider || null,
                        message: event.label || null,
                    };
                    providerWarnings.push(warnEntry);
                    if (jobId) {
                        jobService.setJobProgress(jobId, {
                            providerWarnings: [...providerWarnings],
                        });
                    }
                } else if (event.type === 'fallback') {
                    if (event.scope === 'provider') {
                        fallbackMeta = {
                            fallbackUsed: true,
                            fallbackNotice: event.label || `Switched to backup AI engine (${event.to_provider})`,
                            activeProvider: event.to_provider || fallbackMeta.activeProvider,
                        };
                        if (jobId) {
                            jobService.setJobProgress(jobId, fallbackMeta);
                        }
                    } else if (event.label && jobId) {
                        jobService.setJobProgress(jobId, {
                            fallbackNotice: event.label,
                        });
                    }
                } else if (event.type === 'retry' && event.label && jobId) {
                    jobService.setJobProgress(jobId, {
                        label: event.label,
                    });
                } else if (event.type === 'complete') {
                    finalResult = event.data;
                } else if (event.type === 'error') {
                    streamError = event;
                }
            };

            response.data.on('data', (chunk) => {
                buffer += chunk.toString('utf8');
                const lines = buffer.split('\n');
                buffer = lines.pop() || '';
                for (const line of lines) handleLine(line);
            });

            response.data.on('end', () => {
                if (buffer.trim()) handleLine(buffer);
                if (streamError) {
                    const normalizedErr = normalizeAiError(
                        { detail: streamError.detail, status_code: streamError.status_code },
                        { provider: routing.provider, aiConfigs }
                    );
                    if (providerWarnings.length > 0 && normalizedErr.detail) {
                        normalizedErr.detail.warnings = [
                            ...providerWarnings,
                            ...(normalizedErr.detail.warnings || []),
                        ];
                    }
                    return reject(normalizedErr);
                }
                if (!finalResult) {
                    return reject(new AppError('AI service closed stream without returning a result.', 502));
                }
                if (finalResult.tailoring_report) {
                    if (fallbackMeta.fallbackUsed) {
                        finalResult.tailoring_report.fallback_used = true;
                        finalResult.tailoring_report.requested_provider = routing.provider;
                        if (!finalResult.tailoring_report.fallback_notice && fallbackMeta.fallbackNotice) {
                            finalResult.tailoring_report.fallback_notice = fallbackMeta.fallbackNotice;
                        }
                    }
                    if (!finalResult.tailoring_report.provider_used) {
                        finalResult.tailoring_report.provider_used = fallbackMeta.activeProvider || routing.provider;
                    }
                    if (providerWarnings.length > 0) {
                        finalResult.tailoring_report.provider_warnings = providerWarnings;
                    }
                }
                resolve(finalResult);
            });

            response.data.on('error', (err) => {
                reject(new AppError(err.message || 'AI stream interrupted', 502));
            });
        });
    };

    try {
        return await callAiStreaming();
    } catch (error) {
        if (error instanceof AppError) {
            throw error;
        }
        // Fallback to non-streaming /tailor if /tailor/stream returned 404
        if (error.response?.status === 404) {
            const fallbackRes = await axios.post(`${AI_SERVICE_URL}/tailor`, payload, {
                headers: { 'Content-Type': 'application/json' },
                timeout: 300000,
            });
            return fallbackRes.data;
        }
        console.error('AI Service Error:', error.response?.data || error.message);
        throw normalizeAiError(error, {
            provider: routing.provider,
            aiConfigs,
            fallbackMessage: 'Failed to connect to AI tailoring service. Is it running?',
        });
    }
};

const runTailoringAsync = async (userId, jobId, jobDescription, mode = 'full', useProfile = true, cvFile = null, supabaseClient = null, pipeline_mode = 'standard', cvVersionId = null) => {
    try {
        const result = await runTailoring(userId, jobDescription, mode, useProfile, cvFile, supabaseClient, pipeline_mode, jobId, cvVersionId);
        await jobService.completeJob(jobId, result, supabaseClient);
    } catch (error) {
        const errorData = error.detail || error.message;
        await jobService.failJob(jobId, errorData, supabaseClient);
    }
};

const fetchJobFromUrl = async (url) => {
    return await scrapeJobPage(url);
};

module.exports = { runTailoring, runTailoringAsync, fetchJobFromUrl, buildBaseCvFromProfile, rankByKeywordOverlap, normalizeProjectForAi };
