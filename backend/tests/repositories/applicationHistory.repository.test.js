const applicationHistoryRepo = require('../../repositories/applicationHistory.repository');

describe('applicationHistory.repository', () => {
    describe('findLatestDatesByAppIds', () => {
        it('should not select nonexistent created_at column and should paginate past 1000 rows', async () => {
            const page1 = Array.from({ length: 1000 }, (_, i) => ({
                application_id: i + 1,
                event_date: '2026-09-01T00:00:00Z',
                event_type: 'Application Added',
            }));
            const page2 = [
                { application_id: 1001, event_date: '2026-10-01T00:00:00Z', event_type: 'Application Added' },
            ];

            const rangeCalls = [];
            const selectCalls = [];

            const mockClient = {
                from: jest.fn(() => {
                    const builder = {
                        select: jest.fn((cols) => {
                            selectCalls.push(cols);
                            return builder;
                        }),
                        in: jest.fn(() => builder),
                        order: jest.fn(() => builder),
                        range: jest.fn(async (from, to) => {
                            rangeCalls.push([from, to]);
                            return from === 0
                                ? { data: page1, error: null }
                                : { data: page2, error: null };
                        }),
                    };
                    return builder;
                }),
            };

            const res = await applicationHistoryRepo.findLatestDatesByAppIds([1, 2, 1001], mockClient);

            expect(res.error).toBeNull();
            expect(res.data).toHaveLength(1001);
            expect(selectCalls[0]).toBe('application_id, event_date, event_type');
            expect(selectCalls[0]).not.toContain('created_at');
            expect(rangeCalls).toEqual([
                [0, 999],
                [1000, 1999],
            ]);
        });

        it('should return empty array immediately when appIds is empty', async () => {
            const mockClient = { from: jest.fn() };
            const res = await applicationHistoryRepo.findLatestDatesByAppIds([], mockClient);
            expect(res).toEqual({ data: [], error: null });
            expect(mockClient.from).not.toHaveBeenCalled();
        });

        it('should return error if any page fails', async () => {
            const dbError = { code: '500', message: 'db failure' };
            const mockClient = {
                from: jest.fn(() => {
                    const builder = {
                        select: jest.fn(() => builder),
                        in: jest.fn(() => builder),
                        order: jest.fn(() => builder),
                        range: jest.fn(async () => ({ data: null, error: dbError })),
                    };
                    return builder;
                }),
            };

            const res = await applicationHistoryRepo.findLatestDatesByAppIds([1], mockClient);
            expect(res).toEqual({ data: null, error: dbError });
        });
    });
});
