'use strict';

jest.mock('../../supabaseClient', () => ({
    adminSupabase: {},
}));

const scrapedJobsRepo = require('../../repositories/scrapedJobs.repository');

const createMockClient = (handlers = {}) => {
    const calls = [];
    const client = {
        _calls: calls,
        from: jest.fn((table) => {
            const chain = {
                _table: table,
                _op: null,
                _payload: null,
                _filters: [],
                select: jest.fn(function () { this._op = this._op || 'select'; return this; }),
                update: jest.fn(function (payload) { this._op = 'update'; this._payload = payload; return this; }),
                delete: jest.fn(function () { this._op = 'delete'; return this; }),
                eq: jest.fn(function (k, v) { this._filters.push(['eq', k, v]); return this; }),
                in: jest.fn(function (k, v) { this._filters.push(['in', k, v]); return this; }),
                or: jest.fn(function (expr) { this._filters.push(['or', expr]); return this; }),
                lt: jest.fn(function (k, v) { this._filters.push(['lt', k, v]); return this; }),
                then: function (resolve, reject) {
                    calls.push({ table: this._table, op: this._op, payload: this._payload, filters: this._filters });
                    const fn = handlers[`${this._table}:${this._op}`];
                    const res = typeof fn === 'function' ? fn(this) : { data: null, error: null };
                    return Promise.resolve(res).then(resolve, reject);
                },
            };
            return chain;
        }),
    };
    return client;
};

describe('scrapedJobs.repository (soft-dismiss tombstones & Option B pruning)', () => {
    it('deleteJob soft-dismisses as a tombstone instead of hard-deleting', async () => {
        const client = createMockClient();
        await scrapedJobsRepo.deleteJob('user-1', 42, client);

        expect(client._calls).toHaveLength(1);
        expect(client._calls[0]).toMatchObject({
            table: 'scraped_jobs',
            op: 'update',
            payload: expect.objectContaining({
                dismissed: true,
                seen: true,
                bookmarked: false,
            }),
        });
    });

    it('deleteJobsBatch soft-dismisses multiple rows as tombstones', async () => {
        const client = createMockClient();
        await scrapedJobsRepo.deleteJobsBatch('user-1', [10, 11], client);

        expect(client._calls).toHaveLength(1);
        expect(client._calls[0].op).toBe('update');
        expect(client._calls[0].payload).toMatchObject({
            dismissed: true,
            seen: true,
            bookmarked: false,
        });
        expect(client._calls[0].filters).toContainEqual(['in', 'id', [10, 11]]);
    });

    it('pruneClosedTombstones deletes ONLY tombstones no longer present on the live site', async () => {
        const client = createMockClient({
            'scraped_jobs:select': () => ({
                data: [
                    { id: 1, url: 'https://acme.com/jobs/still-live?utm_source=old' },
                    { id: 2, url: 'https://acme.com/jobs/closed-role' },
                ],
                error: null,
            }),
        });

        const res = await scrapedJobsRepo.pruneClosedTombstones(
            'user-1',
            99,
            ['https://acme.com/jobs/still-live'],
            client
        );

        expect(res).toEqual({ prunedCount: 1, error: null });
        const delCall = client._calls.find((c) => c.op === 'delete');
        expect(delCall).toBeDefined();
        expect(delCall.filters).toContainEqual(['in', 'id', [2]]);
    });

    it('pruneClosedTombstones is a safe no-op when liveCanonicalUrls is empty (failed scrape guard)', async () => {
        const client = createMockClient();
        const res = await scrapedJobsRepo.pruneClosedTombstones('user-1', 99, [], client);
        expect(res).toEqual({ prunedCount: 0, error: null });
        expect(client.from).not.toHaveBeenCalled();
    });
});
