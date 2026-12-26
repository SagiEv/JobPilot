import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import ExperienceEditor, { MAX_PAST_POSITIONS } from '../ExperienceEditor';

const mockAddToast = vi.fn();

vi.mock('../../hooks/useRolesBank', () => ({
    useRolesBank: () => ({
        data: [
            { id: 1, name: 'Software Engineer', category: 'role' },
            { id: 2, name: 'Backend Developer', category: 'role' },
            { id: 8, name: 'UI', category: 'tag' },
        ],
        isLoading: false,
    }),
}));

vi.mock('../ToastProvider', () => ({
    useToast: () => ({ addToast: mockAddToast }),
}));

vi.mock('../ConfirmProvider', () => ({
    useConfirm: () => vi.fn(),
}));

describe('ExperienceEditor — free-text combobox, validation & max 5 past positions', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('allows entering a custom free-text past position and rejects gibberish', () => {
        const onChange = vi.fn();
        render(<ExperienceEditor experiences={[]} onChange={onChange} status="previous" />);

        fireEvent.click(screen.getByRole('button', { name: '+ Add Position' }));
        const input = screen.getByRole('combobox', { name: 'New Past Position' });

        // Clicking + Add Position again while empty shows toast
        fireEvent.click(screen.getByRole('button', { name: '+ Add Position' }));
        expect(mockAddToast).toHaveBeenCalledWith(
            'Please fill out the existing experience before adding a new one.',
            'error'
        );

        // Gibberish is blocked with inline error
        fireEvent.change(input, { target: { value: 'aaaaa' } });
        fireEvent.keyDown(input, { key: 'Enter' });
        expect(onChange).not.toHaveBeenCalled();
        expect(screen.getByRole('alert')).toHaveTextContent(/valid text/i);

        // Valid custom role commits cleanly
        fireEvent.change(input, { target: { value: 'QA Automation Lead' } });
        fireEvent.keyDown(input, { key: 'Enter' });
        expect(onChange).toHaveBeenCalledWith([
            expect.objectContaining({
                role_id: null,
                custom_role: 'QA Automation Lead',
                status: 'previous',
            }),
        ]);
    });

    it('disables + Add Position once 5 past positions exist and displays counter', () => {
        const fivePast = Array.from({ length: MAX_PAST_POSITIONS }, (_, i) => ({
            id: i + 1,
            custom_role: `Engineer Role ${i + 1}`,
            status: 'previous',
            start_date: '2020-01-01',
            end_date: '2021-01-01',
        }));
        render(<ExperienceEditor experiences={fivePast} onChange={vi.fn()} status="previous" />);

        expect(screen.getByText('5 / 5')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: '+ Add Position' })).toBeDisabled();
    });
});
