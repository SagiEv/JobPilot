const searchSettingsRepo = require('../../repositories/searchSettings.repository');

const createMockSupabase = ({ existingRow = null } = {}) => {
    const insertMock = jest.fn();
    const updateMock = jest.fn();
    const eqCalls = [];

    const makeChain = () => ({
        select: jest.fn(() => ({
            eq: jest.fn(() => ({
                order: jest.fn(() => ({
                    limit: jest.fn(() => ({
                        maybeSingle: jest.fn().mockResolvedValue({ data: existingRow, error: null }),
                    })),
                })),
            })),
        })),
        insert: jest.fn((rows) => {
            insertMock(rows);
            return {
                select: jest.fn(() => ({
                    single: jest.fn().mockResolvedValue({ data: { id: 10, ...rows[0] }, error: null }),
                })),
            };
        }),
        update: jest.fn((payload) => {
            updateMock(payload);
            return {
                eq: jest.fn((col1, val1) => {
                    eqCalls.push([col1, val1]);
                    return {
                        eq: jest.fn((col2, val2) => {
                            eqCalls.push([col2, val2]);
                            return {
                                select: jest.fn(() => ({
                                    single: jest.fn().mockResolvedValue({
                                        data: { id: existingRow?.id || val1, ...payload },
                                        error: null,
                                    }),
                                })),
                            };
                        }),
                    };
                }),
            };
        }),
    });

    const client = { from: jest.fn(() => makeChain()) };
    return { client, insertMock, updateMock, eqCalls };
};

describe('searchSettings.repository', () => {
    const userId = 'user-uuid-123';

    it('updates existing row when client omits id instead of inserting a duplicate row', async () => {
        const { client, insertMock, updateMock, eqCalls } = createMockSupabase({
            existingRow: { id: 10, user_id: userId, keywords: ['React'] },
        });

        const res = await searchSettingsRepo.upsertSettings(
            userId,
            null,
            { keywords: ['React', 'Node.js'] },
            client
        );

        expect(insertMock).not.toHaveBeenCalled();
        expect(updateMock).toHaveBeenCalledWith({ keywords: ['React', 'Node.js'] });
        expect(eqCalls).toEqual([['id', 10], ['user_id', userId]]);
        expect(res.data.id).toBe(10);
    });

    it('inserts a new row when no existing search_settings row exists', async () => {
        const { client, insertMock, updateMock } = createMockSupabase({ existingRow: null });

        const res = await searchSettingsRepo.upsertSettings(
            userId,
            null,
            { keywords: ['React'] },
            client
        );

        expect(updateMock).not.toHaveBeenCalled();
        expect(insertMock).toHaveBeenCalledWith([{ keywords: ['React'], user_id: userId }]);
        expect(res.data.id).toBe(10);
    });

    it('updates directly when client passes id without an extra lookup', async () => {
        const { client, insertMock, updateMock, eqCalls } = createMockSupabase({ existingRow: null });

        await searchSettingsRepo.upsertSettings(userId, 25, { keywords: ['Go'] }, client);

        expect(insertMock).not.toHaveBeenCalled();
        expect(updateMock).toHaveBeenCalledWith({ keywords: ['Go'] });
        expect(eqCalls).toEqual([['id', 25], ['user_id', userId]]);
    });

    it('returns existing row without empty PATCH when updateData is empty', async () => {
        const { client, updateMock } = createMockSupabase({
            existingRow: { id: 10, user_id: userId },
        });

        const res = await searchSettingsRepo.upsertSettings(userId, 10, {}, client);

        expect(updateMock).not.toHaveBeenCalled();
        expect(res.data).toEqual({ id: 10, user_id: userId });
    });
});
