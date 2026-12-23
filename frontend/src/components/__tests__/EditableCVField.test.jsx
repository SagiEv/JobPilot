import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import EditableCVField from '../EditableCVField';

vi.mock('../ConfirmProvider', () => ({
    useConfirm: () => vi.fn().mockResolvedValue(true),
}));

vi.mock('react-quill', () => ({
    default: ({ value, onChange }) => (
        <textarea
            aria-label="Quill editor"
            value={value}
            onChange={(e) => onChange(e.target.value)}
        />
    ),
}));

describe('EditableCVField validation', () => {
    beforeEach(() => vi.clearAllMocks());

    it('blocks saving single-character or symbol-only gibberish and keeps edit mode open', () => {
        const onChange = vi.fn();
        render(<EditableCVField title="Summary" value="" onChange={onChange} />);

        fireEvent.click(screen.getByRole('button', { name: 'Edit Summary' }));
        fireEvent.change(screen.getByLabelText('Quill editor'), { target: { value: '<p>a</p>' } });
        fireEvent.click(screen.getByRole('button', { name: 'Save' }));

        expect(screen.getByRole('alert')).toHaveTextContent(/at least 3 meaningful characters/i);
        expect(onChange).not.toHaveBeenCalled();

        fireEvent.change(screen.getByLabelText('Quill editor'), { target: { value: '<p>!!!!!</p>' } });
        fireEvent.click(screen.getByRole('button', { name: 'Save' }));
        expect(screen.getByRole('alert')).toHaveTextContent(/meaningful text/i);
        expect(onChange).not.toHaveBeenCalled();
    });

    it('normalizes whitespace-only Quill HTML to empty string and allows valid concise text', () => {
        const onChange = vi.fn();
        render(<EditableCVField title="Technical Skills" value="" onChange={onChange} />);

        fireEvent.click(screen.getByRole('button', { name: 'Edit Technical Skills' }));
        fireEvent.change(screen.getByLabelText('Quill editor'), { target: { value: '<p>   <br></p>' } });
        fireEvent.click(screen.getByRole('button', { name: 'Save' }));

        expect(onChange).toHaveBeenCalledWith('');

        fireEvent.click(screen.getByRole('button', { name: 'Edit Technical Skills' }));
        fireEvent.change(screen.getByLabelText('Quill editor'), { target: { value: '<p>SQL, Node.js</p>' } });
        fireEvent.click(screen.getByRole('button', { name: 'Save' }));

        expect(onChange).toHaveBeenCalledWith('<p>SQL, Node.js</p>');
    });
});
