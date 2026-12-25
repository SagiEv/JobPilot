const experienceRepo = require('../../repositories/experience.repository');

const createMockSupabase = ({ existingRow = null } = {}) => {
    const insertMock = jest.fn();
    const updateMock = jest.fn();
    const orderMock = jest.fn();
    const limitMock = jest.fn();
    const eqCalls = [];

    const makeChain = () => ({
        select: jest.fn(() => ({
            eq: jest.fn(() => ({
                order: jest.fn((...args) => {
                    orderMock(...args);
                    return {
                        limit: jest.fn((n) => {
                            limitMock(n);
                            return {
                                maybeSingle: jest.fn().mockResolvedValue({ data: existingRow, error: null }),
                            };
                        }),
                    };
                }),
            })),
        })),
        insert: jest.fn((payload) => {
            insertMock(payload);
            return {
                select: jest.fn(() => ({
                    single: jest.fn().mockResolvedValue({ data: { id: 5, ...payload }, error: null }),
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
    return { client, insertMock, updateMock, orderMock, limitMock, eqCalls };
};

describe('experience.repository (experience_text)', () => {
    const userId = 'user-uuid-456';

    it('findExperienceText uses ordered limit(1).maybeSingle() so reads stay resilient', async () => {
        const { client, orderMock, limitMock } = createMockSupabase({
            existingRow: { id: 9, user_id: userId, text: 'Latest summary' },
        });

        const res = await experienceRepo.findExperienceText(userId, client);

        expect(orderMock).toHaveBeenCalledWith('id', { ascending: false });
        expect(limitMock).toHaveBeenCalledWith(1);
        expect(res.data).toEqual({ id: 9, user_id: userId, text: 'Latest summary' });
    });

    it('upsertExperienceText updates existing row when client omits id instead of inserting duplicate', async () => {
        const { client, insertMock, updateMock, eqCalls } = createMockSupabase({
            existingRow: { id: 9, user_id: userId, text: 'Draft 1' },
        });

        const res = await experienceRepo.upsertExperienceText(userId, null, 'Draft 2', client);

        expect(insertMock).not.toHaveBeenCalled();
        expect(updateMock).toHaveBeenCalledWith({ text: 'Draft 2' });
        expect(eqCalls).toEqual([['id', 9], ['user_id', userId]]);
        expect(res.data.id).toBe(9);
    });

    it('upsertExperienceText inserts when user has no experience_text row yet', async () => {
        const { client, insertMock, updateMock } = createMockSupabase({ existingRow: null });

        const res = await experienceRepo.upsertExperienceText(userId, null, 'First draft', client);

        expect(updateMock).not.toHaveBeenCalled();
        expect(insertMock).toHaveBeenCalledWith({ text: 'First draft', user_id: userId });
        expect(res.data.id).toBe(5);
    });
});
