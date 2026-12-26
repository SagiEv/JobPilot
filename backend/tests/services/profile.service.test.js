'use strict';

jest.mock('../../repositories/profile.repository');
const profileRepository = require('../../repositories/profile.repository');
const profileService = require('../../services/profile.service');

describe('profile.service', () => {
    beforeEach(() => jest.clearAllMocks());

    describe('getProfile', () => {
        it('should transform cv_data → cvData', async () => {
            // Arrange
            profileRepository.findFirstProfile.mockResolvedValue({
                data: { id: 1, cv_data: { summary: 'My CV' }, website: null },
                error: null,
            });
            profileRepository.findUserExperiences.mockResolvedValue({
                data: [],
                error: null,
            });

            // Act
            const result = await profileService.getProfile('user-123');

            // Assert
            expect(result.cvData).toEqual({ summary: 'My CV' });
            expect(result.cv_data).toBeUndefined();
        });

        it('should map website → github', async () => {
            // Arrange
            profileRepository.findFirstProfile.mockResolvedValue({
                data: { id: 1, website: 'github.com/user' },
                error: null,
            });
            profileRepository.findUserExperiences.mockResolvedValue({
                data: [],
                error: null,
            });

            // Act
            const result = await profileService.getProfile('user-123');

            // Assert
            expect(result.github).toBe('github.com/user');
        });

        it('should return {} when no profile found (PGRST116)', async () => {
            // Arrange
            profileRepository.findFirstProfile.mockResolvedValue({
                data: null,
                error: { code: 'PGRST116', message: 'Not found' },
            });
            profileRepository.findUserExperiences.mockResolvedValue({
                data: [],
                error: null,
            });

            // Act
            const result = await profileService.getProfile('user-123');

            // Assert
            expect(result).toEqual({ experiences: [] });
        });

        it('should throw on non-PGRST116 error', async () => {
            // Arrange
            profileRepository.findFirstProfile.mockResolvedValue({
                data: null,
                error: { code: 'OTHER', message: 'real error' },
            });

            // Act & Assert
            await expect(profileService.getProfile('user-123')).rejects.toThrow('real error');
        });

        it('should fetch and attach user experiences', async () => {
            // Arrange
            profileRepository.findFirstProfile.mockResolvedValue({
                data: { id: 1 },
                error: null,
            });
            profileRepository.findUserExperiences.mockResolvedValue({
                data: [{ id: 1, status: 'current', years: 2 }],
                error: null,
            });

            // Act
            const result = await profileService.getProfile('user-123');

            // Assert
            expect(result.experiences).toEqual([{ id: 1, status: 'current', years: 2 }]);
        });
    });

    describe('upsertProfile', () => {
        it('should map cvData → cv_data and github → website for update', async () => {
            // Arrange
            profileRepository.updateProfile.mockResolvedValue({
                data: { id: 1 }, error: null,
            });
            profileRepository.syncUserExperiences.mockResolvedValue();

            // Act
            await profileService.upsertProfile('user-123', {
                id: 1, cvData: { summary: 'test' }, github: 'gh.com/me',
            });

            // Assert
            expect(profileRepository.updateProfile).toHaveBeenCalledWith(
                'user-123',
                expect.objectContaining({ cv_data: { summary: 'test' }, website: 'gh.com/me' }),
                undefined
            );
            expect(profileRepository.syncUserExperiences).not.toHaveBeenCalled();
        });

        it('should call syncUserExperiences when experiences array is provided', async () => {
            // Arrange
            profileRepository.updateProfile.mockResolvedValue({
                data: { id: 1 }, error: null,
            });
            profileRepository.syncUserExperiences.mockResolvedValue();

            // Act
            await profileService.upsertProfile('user-123', {
                id: 1, experiences: [{ role_id: 1, status: 'current' }],
            });

            // Assert
            expect(profileRepository.syncUserExperiences).toHaveBeenCalledWith(
                'user-123',
                [{ role_id: 1, status: 'current' }],
                undefined
            );
        });

        it('should throw error if multiple current experiences are provided', async () => {
            // Arrange
            profileRepository.updateProfile.mockResolvedValue({
                data: { id: 1 }, error: null,
            });

            // Act & Assert
            await expect(profileService.upsertProfile('user-123', {
                id: 1, 
                experiences: [
                    { role_id: 1, status: 'current' },
                    { role_id: 2, status: 'current' }
                ]
            })).rejects.toThrow('Only one current experience is allowed.');

            expect(profileRepository.syncUserExperiences).not.toHaveBeenCalled();
        });

        it('should call createProfile when no id', async () => {
            // Arrange
            profileRepository.createProfile.mockResolvedValue({
                data: { id: 2 }, error: null,
            });

            // Act
            await profileService.upsertProfile('user-123', { name: 'John' });

            // Assert
            expect(profileRepository.createProfile).toHaveBeenCalled();
            expect(profileRepository.updateProfile).not.toHaveBeenCalled();
        });

        it('should call updateProfile when id is present', async () => {
            // Arrange
            profileRepository.updateProfile.mockResolvedValue({
                data: { id: 1 }, error: null,
            });

            // Act
            await profileService.upsertProfile('user-123', { id: 1, name: 'Jane' });

            // Assert
            expect(profileRepository.updateProfile).toHaveBeenCalled();
            expect(profileRepository.createProfile).not.toHaveBeenCalled();
        });

        it('should throw on error', async () => {
            // Arrange
            profileRepository.createProfile.mockResolvedValue({
                data: null, error: { message: 'upsert fail' },
            });

            // Act & Assert
            await expect(profileService.upsertProfile('u', {})).rejects.toThrow('upsert fail');
        });

        it('should accept valid free-text custom_role and skip profile update when only experiences changed', async () => {
            profileRepository.syncUserExperiences.mockResolvedValue();

            await profileService.upsertProfile('user-123', {
                id: 1,
                experiences: [
                    { custom_role: 'QA Automation Lead', status: 'previous', start_date: '2022-01-01', end_date: '2024-01-01' },
                ],
            });

            expect(profileRepository.updateProfile).not.toHaveBeenCalled();
            expect(profileRepository.syncUserExperiences).toHaveBeenCalledWith(
                'user-123',
                [
                    expect.objectContaining({
                        role_id: null,
                        custom_role: 'QA Automation Lead',
                        status: 'previous',
                    }),
                ],
                undefined
            );
        });

        it('should reject more than 5 past positions and gibberish role titles', async () => {
            const sixPast = Array.from({ length: 6 }, (_, i) => ({
                custom_role: `Engineer Role ${i + 1}`,
                status: 'previous',
            }));

            await expect(
                profileService.upsertProfile('user-123', { id: 1, experiences: sixPast })
            ).rejects.toThrow(/up to 5 past positions/i);

            await expect(
                profileService.upsertProfile('user-123', {
                    id: 1,
                    experiences: [{ custom_role: 'aaaaa', status: 'previous' }],
                })
            ).rejects.toThrow(/valid text/i);
        });
    });
});
