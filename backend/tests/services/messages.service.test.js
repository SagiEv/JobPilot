'use strict';

jest.mock('axios');
jest.mock('../../repositories/profile.repository', () => ({
    findFirstProfile: jest.fn(),
    findUserExperiences: jest.fn(),
}));
jest.mock('../../repositories/skills.repository', () => ({
    findAll: jest.fn(),
}));
jest.mock('../../repositories/experience.repository', () => ({
    findAllProjects: jest.fn(),
    findExperienceText: jest.fn(),
}));
jest.mock('../../services/settings.service', () => ({
    getAllAiConfigs: jest.fn(),
}));
jest.mock('../../services/cvVersions.service', () => ({
    getDefaultVersion: jest.fn(),
}));

const axios = require('axios');
const profileRepository = require('../../repositories/profile.repository');
const skillsRepository = require('../../repositories/skills.repository');
const experienceRepository = require('../../repositories/experience.repository');
const settingsService = require('../../services/settings.service');
const cvVersionsService = require('../../services/cvVersions.service');
const { generateMessage } = require('../../services/messages.service');

describe('messages.service — Career & Goals, active CV content, and real contact forwarding', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        settingsService.getAllAiConfigs.mockResolvedValue({
            groq_token: 'gsk_test',
            ai_routing: { mailCreator: { provider: 'groq', model: null } },
        });
        profileRepository.findFirstProfile.mockResolvedValue({
            data: {
                name: 'Sagi Evroni',
                email: 'sagi@realdomain.dev',
                phone: '',
                linkedin: 'https://linkedin.com/in/sagi-evroni',
                website: 'https://github.com/SagiEv',
                roles: 'Junior Software Engineer',
                cv: 'Sagi_Evroni_CV.pdf',
                cv_data: {
                    summary: '<p>Computer Science graduate passionate about backend and AI.</p>',
                },
            },
        });
        profileRepository.findUserExperiences.mockResolvedValue({ data: [] });
        cvVersionsService.getDefaultVersion.mockResolvedValue({
            id: 'v1',
            name: 'Sagi_Evroni_CV.pdf',
            cvData: {
                summary: '<p>Computer Science graduate passionate about backend and AI.</p>',
                projects: '<p>Built JobPilot web app</p>',
            },
        });
        skillsRepository.findAll.mockResolvedValue({
            data: [{ name: 'Node.js', level: 'Intermediate', category: 'Backend' }],
        });
        experienceRepository.findAllProjects.mockResolvedValue({
            data: [{ name: 'JobPilot', tech: 'React, Node.js', bullets: ['Built tracker'] }],
        });
        experienceRepository.findExperienceText.mockResolvedValue({ data: { text: '' } });
        axios.post.mockResolvedValue({
            data: { message: 'Hi Wix team, excited to apply!', meta: { provider_used: 'groq' } },
        });
    });

    it('sends active CV text (never bare filename), Junior career_profile, and real candidate_contact to FastAPI', async () => {
        const res = await generateMessage(
            'user-1',
            { purpose: 'apply', description: 'Wix Engineer role', language: 'En' },
            null,
            {}
        );

        expect(res.success).toBe(true);
        expect(axios.post).toHaveBeenCalledTimes(1);
        const [, payload] = axios.post.mock.calls[0];

        expect(payload.cv_text).toContain('Computer Science graduate');
        expect(payload.cv_text).not.toBe('Sagi_Evroni_CV.pdf');
        expect(payload.career_profile).toMatchObject({
            target_roles: 'Junior Software Engineer',
            total_verified_years: 0,
            is_junior_no_positions: true,
        });
        expect(payload.candidate_contact).toEqual({
            name: 'Sagi Evroni',
            email: 'sagi@realdomain.dev',
            phone: '',
            linkedin: 'https://linkedin.com/in/sagi-evroni',
            github: 'https://github.com/SagiEv',
        });
        expect(payload.github_portfolio).toBe('https://github.com/SagiEv');
    });
});
