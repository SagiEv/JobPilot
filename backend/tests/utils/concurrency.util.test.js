'use strict';

const { runWithConcurrency } = require('../../utils/concurrency.util');

describe('concurrency.util', () => {
    it('no-ops on empty or non-array inputs', async () => {
        const fn = jest.fn();
        await runWithConcurrency([], 3, fn);
        await runWithConcurrency(null, 3, fn);
        expect(fn).not.toHaveBeenCalled();
    });

    it('processes all items while never exceeding the concurrency cap', async () => {
        const items = [1, 2, 3, 4, 5, 6];
        let active = 0;
        let peak = 0;
        const visited = [];

        await runWithConcurrency(items, 2, async (item, idx) => {
            active += 1;
            peak = Math.max(peak, active);
            visited.push({ item, idx });
            await new Promise((r) => setTimeout(r, 15));
            active -= 1;
        });

        expect(peak).toBeLessThanOrEqual(2);
        expect(visited.map((v) => v.item).sort((a, b) => a - b)).toEqual(items);
    });
});
