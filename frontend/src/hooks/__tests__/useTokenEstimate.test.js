import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { useTokenEstimate, clearTokenEstimatePdfCache } from '../useTokenEstimate';
import { extractTextFromPdf } from '../../utils/pdfParser';

vi.mock('../../utils/pdfParser', () => ({
    extractTextFromPdf: vi.fn(),
}));

describe('useTokenEstimate', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        clearTokenEstimatePdfCache();
    });

    it('computes profile CV token estimate synchronously on mount without debounce spinner', () => {
        const profile = { cvData: { summary: '<p>Full stack engineer</p>' } };
        const { result, rerender } = renderHook(
            ({ jd }) => useTokenEstimate(jd, '', null, true, profile, false),
            { initialProps: { jd: '' } }
        );

        // Immediately ready on first render — zero debounce delay
        expect(result.current.isCalculating).toBe(false);
        expect(result.current.tokens).toBeGreaterThan(3300);
        const baseTokens = result.current.tokens;

        // Typing job description updates synchronously without flashing isCalculating
        rerender({ jd: 'Looking for a senior React and Node.js engineer.' });
        expect(result.current.isCalculating).toBe(false);
        expect(result.current.tokens).toBeGreaterThan(baseTokens);
        expect(extractTextFromPdf).not.toHaveBeenCalled();
    });

    it('reports isCalculating=true while profile/CV source is still loading', () => {
        const { result } = renderHook(() => useTokenEstimate('', '', null, true, {}, true));
        expect(result.current.isCalculating).toBe(true);
        expect(result.current.tokens).toBe(0);
    });

    it('parses an uploaded PDF once and reuses cached text across job edits and remounts', async () => {
        extractTextFromPdf.mockResolvedValue('A'.repeat(400)); // +100 tokens
        const pdfFile = new window.File(['pdf-bytes'], 'my_cv.pdf', {
            type: 'application/pdf',
            lastModified: 1700000000000,
        });

        const { result, rerender, unmount } = renderHook(
            ({ jd }) => useTokenEstimate(jd, '', pdfFile, false, {}, false),
            { initialProps: { jd: '' } }
        );

        expect(result.current.isCalculating).toBe(true);

        await waitFor(() => {
            expect(result.current.isCalculating).toBe(false);
        });
        expect(result.current.tokens).toBe(3400); // 2500 + 800 + 100
        expect(extractTextFromPdf).toHaveBeenCalledTimes(1);

        // Editing job description does not re-parse PDF or trigger isCalculating
        rerender({ jd: 'B'.repeat(200) }); // +50 tokens
        expect(result.current.isCalculating).toBe(false);
        expect(result.current.tokens).toBe(3450);
        expect(extractTextFromPdf).toHaveBeenCalledTimes(1);

        // Remounting with the same PDF hits the cache synchronously
        unmount();
        const remounted = renderHook(() => useTokenEstimate('', '', pdfFile, false, {}, false));
        expect(remounted.result.current.isCalculating).toBe(false);
        expect(remounted.result.current.tokens).toBe(3400);
        expect(extractTextFromPdf).toHaveBeenCalledTimes(1);
    });
});
