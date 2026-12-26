import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import NewCvVersionModal from '../NewCvVersionModal';

const mockAddToast = vi.fn();

vi.mock('../ToastProvider', () => ({
    useToast: () => ({ addToast: mockAddToast }),
}));

describe('NewCvVersionModal — duplicate CV name warning & auto-increment', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('warns when entered name already exists, previews auto-incremented name, and still allows continuing', async () => {
        const onCreateVersion = vi.fn().mockResolvedValue({ id: 'v3', name: 'Main_CV (2).pdf' });
        const onCreated = vi.fn();
        const onClose = vi.fn();

        render(
            <NewCvVersionModal
                isOpen={true}
                onClose={onClose}
                versions={[
                    { id: 'v1', name: 'Main_CV.pdf', isDefault: true },
                    { id: 'v2', name: 'Main_CV (1).pdf', isDefault: false },
                ]}
                onCreateVersion={onCreateVersion}
                onCreated={onCreated}
            />
        );

        const input = screen.getByPlaceholderText(/John_Doe_Backend_CV\.pdf/i);
        fireEvent.change(input, { target: { value: 'Main_CV.pdf' } });

        const warning = screen.getByTestId('duplicate-cv-name-warning');
        expect(warning).toHaveTextContent(/This name is already used/i);
        expect(warning).toHaveTextContent('Main_CV (2).pdf');

        fireEvent.click(screen.getByRole('button', { name: 'Create Version' }));

        await waitFor(() => {
            expect(onCreateVersion).toHaveBeenCalledWith(
                expect.objectContaining({ name: 'Main_CV.pdf' })
            );
            expect(mockAddToast).toHaveBeenCalledWith(
                'Created CV version "Main_CV (2).pdf"',
                'success'
            );
            expect(onCreated).toHaveBeenCalledWith({ id: 'v3', name: 'Main_CV (2).pdf' });
            expect(onClose).toHaveBeenCalled();
        });
    });

    it('hides duplicate warning when user renames to an unused name', () => {
        render(
            <NewCvVersionModal
                isOpen={true}
                onClose={vi.fn()}
                versions={[{ id: 'v1', name: 'Main_CV.pdf', isDefault: true }]}
                onCreateVersion={vi.fn()}
            />
        );

        const input = screen.getByPlaceholderText(/John_Doe_Backend_CV\.pdf/i);
        fireEvent.change(input, { target: { value: 'Main_CV.pdf' } });
        expect(screen.getByTestId('duplicate-cv-name-warning')).toBeInTheDocument();

        fireEvent.change(input, { target: { value: 'Backend_CV.pdf' } });
        expect(screen.queryByTestId('duplicate-cv-name-warning')).not.toBeInTheDocument();
    });

    it('prefills clean unique CV.pdf default when user selects an uploaded file with a 1-char name like x.pdf', () => {
        render(
            <NewCvVersionModal
                isOpen={true}
                onClose={vi.fn()}
                versions={[{ id: 'v1', name: 'CV.pdf', isDefault: true }]}
                onCreateVersion={vi.fn()}
                onImportPdf={vi.fn()}
            />
        );

        fireEvent.click(screen.getByRole('button', { name: /Import PDF \/ DOCX/i }));
        const fileInput = document.querySelector('input[type="file"]');
        const badNameFile = new window.File(['%PDF-1.4 content'], 'x.pdf', { type: 'application/pdf' });
        fireEvent.change(fileInput, { target: { files: [badNameFile] } });

        const nameInput = screen.getByPlaceholderText(/John_Doe_Backend_CV\.pdf/i);
        expect(nameInput.value).toBe('CV (1).pdf');
    });
});
