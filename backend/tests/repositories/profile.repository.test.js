const profileRepository = require('../../repositories/profile.repository');

const createMockSupabase = ({ existingProfile = null } = {}) => {
    const insertMock = jest.fn();
    const updateMock = jest.fn();
    const deleteMock = jest.fn();

    const makeProfileChain = () => ({
        select: jest.fn(() => ({
            eq: jest.fn(() => ({
                single: jest.fn().mockResolvedValue(
                    existingProfile
                        ? { data: existingProfile, error: null }
                        : { data: null, error: { code: 'PGRST116', message: 'Not found' } }
                ),
            })),
        })),
        insert: jest.fn((payload) => {
            insertMock(payload);
            return {
                select: jest.fn(() => ({
                    single: jest.fn().mockResolvedValue({ data: { id: 42, ...payload }, error: null }),
                })),
            };
        }),
        update: jest.fn((payload) => {
            updateMock(payload);
            return {
                eq: jest.fn(() => ({
                    select: jest.fn(() => ({
                        single: jest.fn().mockResolvedValue({ data: { id: existingProfile?.id || 1, ...payload }, error: null }),
                    })),
                })),
            };
        }),
    });

    const expInsertMock = jest.fn().mockResolvedValue({ data: [], error: null });
    const makeExperiencesChain = () => ({
        delete: jest.fn(() => {
            deleteMock();
            return { eq: jest.fn().mockResolvedValue({ data: null, error: null }) };
        }),
        insert: expInsertMock,
    });

    const client = {
        from: jest.fn((table) => (table === 'user_experiences' ? makeExperiencesChain() : makeProfileChain())),
    };

    return { client, insertMock, updateMock, deleteMock, expInsertMock };
};

describe('profile.repository', () => {
    it('createProfile inserts with user_id only and never passes UUID as SERIAL id', async () => {
        const userId = '3f8a9c10-1234-4abc-9def-0123456789ab';
        const { client, insertMock, updateMock } = createMockSupabase({ existingProfile: null });

        const res = await profileRepository.createProfile(userId, { name: 'Jane Doe' }, client);

        expect(insertMock).toHaveBeenCalledWith({ user_id: userId, name: 'Jane Doe' });
        expect(insertMock.mock.calls[0][0]).not.toHaveProperty('id');
        expect(updateMock).not.toHaveBeenCalled();
        expect(res.data.id).toBe(42);
    });

    it('createProfile updates existing profile instead of inserting duplicate row', async () => {
        const userId = '3f8a9c10-1234-4abc-9def-0123456789ab';
        const { client, insertMock, updateMock } = createMockSupabase({
            existingProfile: { id: 7, user_id: userId, name: 'Old' },
        });

        await profileRepository.createProfile(userId, { name: 'New Name' }, client);

        expect(insertMock).not.toHaveBeenCalled();
        expect(updateMock).toHaveBeenCalledWith({ name: 'New Name' });
    });

    it('updateProfile returns existing profile without empty PATCH when updateData is empty', async () => {
        const userId = '3f8a9c10-1234-4abc-9def-0123456789ab';
        const { client, updateMock } = createMockSupabase({
            existingProfile: { id: 7, user_id: userId },
        });

        const res = await profileRepository.updateProfile(userId, {}, client);

        expect(updateMock).not.toHaveBeenCalled();
        expect(res.data).toEqual({ id: 7, user_id: userId });
    });

    it('syncUserExperiences normalizes empty role_id and date strings to null and omits custom_role when unused', async () => {
        const userId = '3f8a9c10-1234-4abc-9def-0123456789ab';
        const { client, deleteMock, expInsertMock } = createMockSupabase();

        await profileRepository.syncUserExperiences(
            userId,
            [{ role_id: '', status: 'current', years: 0, start_date: '', end_date: '' }],
            client
        );

        expect(deleteMock).toHaveBeenCalledTimes(1);
        expect(expInsertMock).toHaveBeenCalledWith([
            {
                user_id: userId,
                role_id: null,
                status: 'current',
                years: null,
                start_date: null,
                end_date: null,
            },
        ]);
    });

    it('syncUserExperiences includes custom_role across rows when any entry has custom_role', async () => {
        const userId = '3f8a9c10-1234-4abc-9def-0123456789ab';
        const { client, expInsertMock } = createMockSupabase();

        await profileRepository.syncUserExperiences(
            userId,
            [
                { role_id: 5, status: 'current', years: 2 },
                { role_id: null, custom_role: 'Robotics Lead', status: 'previous', years: 3 },
            ],
            client
        );

        expect(expInsertMock).toHaveBeenCalledWith([
            {
                user_id: userId,
                role_id: 5,
                custom_role: null,
                status: 'current',
                years: 2,
                start_date: null,
                end_date: null,
            },
            {
                user_id: userId,
                role_id: null,
                custom_role: 'Robotics Lead',
                status: 'previous',
                years: 3,
                start_date: null,
                end_date: null,
            },
        ]);
    });
});
