import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import LocalizedDateInput from '../LocalizedDateInput';

describe('LocalizedDateInput', () => {
    it('displays DD/MM/YYYY for Asia/Jerusalem and emits canonical YYYY-MM-DD when typed', () => {
        const onChange = vi.fn();
        render(
            <LocalizedDateInput
                id="test-date"
                value="2026-06-20"
                onChange={onChange}
                timezone="Asia/Jerusalem"
                ariaLabel="Test Date"
            />
        );

        const input = screen.getByLabelText('Test Date');
        expect(input).toHaveValue('20/06/2026');
        expect(input).toHaveAttribute('placeholder', 'DD/MM/YYYY');

        fireEvent.change(input, { target: { value: '05/08/2026' } });
        expect(onChange).toHaveBeenCalledWith('2026-08-05');
    });

    it('displays MM/DD/YYYY for America/New_York and parses month-first input', () => {
        const onChange = vi.fn();
        render(
            <LocalizedDateInput
                id="test-us-date"
                value="2026-06-20"
                onChange={onChange}
                timezone="America/New_York"
                ariaLabel="US Date"
            />
        );

        const input = screen.getByLabelText('US Date');
        expect(input).toHaveValue('06/20/2026');
        expect(input).toHaveAttribute('placeholder', 'MM/DD/YYYY');

        fireEvent.change(input, { target: { value: '05/08/2026' } });
        expect(onChange).toHaveBeenCalledWith('2026-05-08');
    });

    it('allows picking a day from the calendar popover', () => {
        const onChange = vi.fn();
        render(
            <LocalizedDateInput
                id="cal-date"
                value="2026-06-10"
                onChange={onChange}
                timezone="Asia/Jerusalem"
                ariaLabel="Calendar Date"
            />
        );

        fireEvent.click(screen.getByRole('button', { name: 'Open calendar' }));
        expect(screen.getByRole('dialog', { name: 'Choose date' })).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: '15' }));
        expect(onChange).toHaveBeenCalledWith('2026-06-15');
    });
});
