import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import QuickPasteButton from '../QuickPasteButton';

const mockAddToast = vi.fn();
vi.mock('../ToastProvider', () => ({
    useToast: () => ({ addToast: mockAddToast }),
}));

describe('QuickPasteButton', () => {
    it('reads clipboard text and invokes onPasteText (with optional trim)', async () => {
        const onPasteText = vi.fn();
        const readText = vi.fn().mockResolvedValue('  https://jobs.example.com/123  ');
        Object.assign(navigator, { clipboard: { readText } });

        render(
            <QuickPasteButton
                onPasteText={onPasteText}
                ariaLabel="Paste Job Link"
                trim
            />
        );

        fireEvent.click(screen.getByRole('button', { name: 'Paste Job Link' }));

        await waitFor(() => {
            expect(onPasteText).toHaveBeenCalledWith('https://jobs.example.com/123');
        });
    });

    it('shows a warning toast when clipboard read fails', async () => {
        mockAddToast.mockClear();
        const onPasteText = vi.fn();
        const readText = vi.fn().mockRejectedValue(new Error('Permission denied'));
        Object.assign(navigator, { clipboard: { readText } });

        render(
            <QuickPasteButton
                onPasteText={onPasteText}
                ariaLabel="Paste Job Description"
            />
        );

        fireEvent.click(screen.getByRole('button', { name: 'Paste Job Description' }));

        await waitFor(() => {
            expect(mockAddToast).toHaveBeenCalledWith(
                expect.stringContaining('Clipboard paste unavailable'),
                'warn'
            );
        });
        expect(onPasteText).not.toHaveBeenCalled();
    });
});
