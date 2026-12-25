'use strict';

jest.mock('puppeteer', () => ({
    launch: jest.fn(),
}));

const {
    findOptimalPdfScale,
    withPdfSlot,
    configurePdfLimiter,
} = require('../../services/cv/jsonresumePdf.service');

describe('cv.jsonresume.service - findOptimalPdfScale', () => {
    it('returns maxScale (1.0) immediately when content already fits at full scale', async () => {
        const measure = jest.fn().mockResolvedValue(980);
        const scale = await findOptimalPdfScale(measure, { targetHeightPx: 1114 });

        expect(scale).toBe(1.0);
        expect(measure).toHaveBeenCalledTimes(1);
        expect(measure).toHaveBeenCalledWith(1.0);
    });

    it('finds a larger optimal scale when text reflows into fewer lines at wider viewport (794 / s)', async () => {
        // Simulates real Chromium reflow: at s=1.0 height is 1546px (naive 1114/1546 = 0.72),
        // but widening viewport to 794/s reduces height smoothly so ~0.81 fits on 1 page!
        const measure = jest.fn(async (s) => {
            if (s >= 0.99) return 1546;
            if (s >= 0.85) return 1380;
            if (s >= 0.80) return 1350;
            return 1280;
        });

        const scale = await findOptimalPdfScale(measure, {
            targetHeightPx: 1114,
            minScale: 0.55,
            maxScale: 1.0,
            iterations: 8,
            safetyMargin: 0.005,
        });

        // Must beat naive 0.72 significantly while still fitting (h * scale <= 1114)
        expect(scale).toBeGreaterThan(0.80);
        expect(scale).toBeLessThanOrEqual(0.83);
        const finalHeight = await measure(scale);
        expect(finalHeight * scale).toBeLessThanOrEqual(1114);
    });

    it('clamps to minScale for extremely long multi-page CVs without throwing', async () => {
        const measure = jest.fn().mockResolvedValue(5000);
        const scale = await findOptimalPdfScale(measure, {
            targetHeightPx: 1114,
            minScale: 0.55,
        });

        expect(scale).toBe(0.55);
    });
});

describe('cv.jsonresume.service - PDF concurrency limiter', () => {
    afterEach(() => {
        configurePdfLimiter({ maxConcurrency: 1, queueTimeoutMs: 45000 });
    });

    it('serializes concurrent PDF jobs when maxConcurrency is 1', async () => {
        configurePdfLimiter({ maxConcurrency: 1, queueTimeoutMs: 2000 });

        let active = 0;
        let maxObserved = 0;
        const order = [];

        const runTask = (id, delayMs) =>
            withPdfSlot(async () => {
                active += 1;
                maxObserved = Math.max(maxObserved, active);
                order.push(`start-${id}`);
                await new Promise((r) => setTimeout(r, delayMs));
                order.push(`end-${id}`);
                active -= 1;
                return id;
            });

        const results = await Promise.all([runTask(1, 40), runTask(2, 20)]);
        expect(results).toEqual([1, 2]);
        expect(maxObserved).toBe(1);
        expect(order).toEqual(['start-1', 'end-1', 'start-2', 'end-2']);
    });

    it('rejects queued job with 503 when queue timeout elapses', async () => {
        configurePdfLimiter({ maxConcurrency: 1, queueTimeoutMs: 30 });

        let releaseFirst;
        const firstDone = withPdfSlot(
            () => new Promise((resolve) => { releaseFirst = resolve; })
        );

        await expect(withPdfSlot(async () => 'never')).rejects.toMatchObject({
            status: 503,
        });

        releaseFirst('ok');
        await expect(firstDone).resolves.toBe('ok');
    });
});
