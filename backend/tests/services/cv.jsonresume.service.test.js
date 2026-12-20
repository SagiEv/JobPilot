'use strict';

jest.mock('puppeteer', () => ({
    launch: jest.fn(),
}));

const { findOptimalPdfScale } = require('../../services/cv.jsonresume.service');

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
