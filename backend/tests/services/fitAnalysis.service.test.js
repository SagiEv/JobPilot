'use strict';

jest.mock('axios');
jest.mock('../../repositories/profile.repository');
jest.mock('../../repositories/skills.repository');
jest.mock('../../repositories/settings.repository');
jest.mock('../../services/cvVersions.service');
jest.mock('../../services/settings.service');

const axios = require('axios');
const profileRepository = require('../../repositories/profile.repository');
const skillsRepository = require('../../repositories/skills.repository');
const settingsRepository = require('../../repositories/settings.repository');
const cvVersionsService = require('../../services/cvVersions.service');
const settingsService = require('../../services/settings.service');
const fitAnalysisService = require('../../services/fitAnalysis.service');

const flushAsync = () => new Promise((resolve) => setImmediate(resolve));

function createSupabaseMock() {
    const eqUser = jest.fn().mockResolvedValue({ error: null });
    const eqId = jest.fn().mockReturnValue({ eq: eqUser });
    const update = jest.fn().mockReturnValue({ eq: eqId });
    const from = jest.fn().mockReturnValue({ update });
    return { from, update, eqId, eqUser };
}

describe('fitAnalysis.service — triggerAsyncAiAnalysis', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        profileRepository.findFirstProfile.mockResolvedValue({ data: { summary: 'Backend dev', cv_data: {} } });
        skillsRepository.findAll.mockResolvedValue({ data: [{ name: 'Node.js', level: 'Advanced', category: 'Backend' }] });
        profileRepository.findUserExperiences.mockResolvedValue({ data: [] });
        cvVersionsService.getDefaultVersion.mockResolvedValue(null);
    });

    it('normalizes anthropic provider to claude and updates applications table on success', async () => {
        settingsRepository.findSettings.mockResolvedValue({
            data: { ai_routing: { jobFitAnalysis: { enabled: true, provider: 'anthropic', model: 'claude-sonnet-5' } } },
        });
        settingsService.getAllAiConfigs.mockResolvedValue({
            claude_token: 'sk-ant-test',
        });
        const aiPayload = { ai_score: 85, short_summary: 'Great match', percentage_matches: { 'Skills Match': '90%' } };
        axios.post.mockResolvedValue({ data: aiPayload });

        const supabase = createSupabaseMock();
        fitAnalysisService.triggerAsyncAiAnalysis('user-1', 'app-1', 'Senior Node Engineer', supabase);
        await flushAsync();

        expect(axios.post).toHaveBeenCalledWith(
            expect.stringMatching(/\/role-fit\/analyze$/),
            expect.objectContaining({
                provider: 'claude',
                model: 'claude-sonnet-5',
            })
        );
        expect(supabase.from).toHaveBeenCalledWith('applications');
        expect(supabase.update).toHaveBeenCalledWith({ fit_analysis_ai: aiPayload });
        expect(supabase.eqId).toHaveBeenCalledWith('id', 'app-1');
        expect(supabase.eqUser).toHaveBeenCalledWith('user_id', 'user-1');
    });

    it('logs HTTP status and FastAPI detail when /role-fit/analyze returns 500', async () => {
        settingsRepository.findSettings.mockResolvedValue({
            data: { ai_routing: { jobFitAnalysis: { enabled: true, provider: 'groq' } } },
        });
        settingsService.getAllAiConfigs.mockResolvedValue({
            groq_token: 'gsk-test',
        });
        const err = new Error('Request failed with status code 500');
        err.response = {
            status: 500,
            data: { detail: 'Expected a Runnable, callable or dict.' },
        };
        axios.post.mockRejectedValue(err);

        const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
        const supabase = createSupabaseMock();

        fitAnalysisService.triggerAsyncAiAnalysis('user-1', 'app-1', 'Backend Engineer', supabase);
        await flushAsync();

        expect(consoleErrorSpy).toHaveBeenCalledWith(
            'AI Fit Analysis failed (500):',
            'Expected a Runnable, callable or dict.'
        );
        consoleErrorSpy.mockRestore();
    });

    it('runs AI fit automatically when a key exists even if legacy enabled flag was false, and skips cleanly when no key exists', async () => {
        settingsRepository.findSettings.mockResolvedValue({
            data: { ai_routing: { jobFitAnalysis: { enabled: false, provider: 'groq' } } },
        });
        settingsService.getAllAiConfigs.mockResolvedValue({ gemini_token: 'gem-key' });
        axios.post.mockResolvedValue({ data: { ai_score: 78, short_summary: 'Solid match' } });

        const supabase = createSupabaseMock();
        fitAnalysisService.triggerAsyncAiAnalysis('user-1', 'app-2', 'Backend Engineer', supabase);
        await flushAsync();

        expect(axios.post).toHaveBeenCalledWith(
            expect.stringMatching(/\/role-fit\/analyze$/),
            expect.objectContaining({ provider: 'gemini' })
        );

        axios.post.mockClear();
        settingsService.getAllAiConfigs.mockResolvedValue({});
        const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
        fitAnalysisService.triggerAsyncAiAnalysis('user-1', 'app-3', 'Backend Engineer', supabase);
        await flushAsync();

        expect(axios.post).not.toHaveBeenCalled();
        warnSpy.mockRestore();
    });
});
