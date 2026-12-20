import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import CsvColumnMappingModal from '../CsvColumnMappingModal';

describe('CsvColumnMappingModal', () => {
    const sampleImport = {
        filename: 'custom-apps.xlsx',
        headers: ['Employer', 'Position', 'When', 'Outcome', 'Notes'],
        rows: [
            { Employer: 'Google', Position: 'Frontend Eng', When: '15/12/2026', Outcome: 'Applied', Notes: 'Good fit\n\n\n\nStrong React' },
            { Employer: 'Wix', Position: 'Backend Eng', When: '18/12/2026', Outcome: 'Interviewing', Notes: 'Referral from Dan' },
        ],
        autoMapping: { COMPANY: 'Employer', ROLE_ID: 'Position', STATUS: 'Outcome' },
        timezone: 'Asia/Jerusalem',
    };

    it('disables import until all 4 required fields are mapped and passes valid mapping on confirm', () => {
        const onConfirm = vi.fn();
        render(
            <CsvColumnMappingModal
                pendingImport={sampleImport}
                timezone="Asia/Jerusalem"
                onCancel={vi.fn()}
                onConfirm={onConfirm}
            />
        );

        const importBtn = screen.getByRole('button', { name: /Import 2 Applications/i });
        expect(importBtn).toBeDisabled();

        // Map missing mandatory Date field to "When" and optional Info to "Notes"
        fireEvent.change(screen.getByLabelText(/Date/i), { target: { value: 'When' } });
        fireEvent.change(screen.getByLabelText(/Description \/ Info/i), { target: { value: 'Notes' } });

        expect(importBtn).not.toBeDisabled();
        fireEvent.click(importBtn);

        expect(onConfirm).toHaveBeenCalledTimes(1);
        const [mappedRows] = onConfirm.mock.calls[0];
        expect(mappedRows).toEqual([
            expect.objectContaining({
                COMPANY: 'Google',
                ROLE_ID: 'Frontend Eng',
                DATE: '2026-12-15',
                STATUS: 'Applied',
                INFO: 'Good fit\n\nStrong React',
            }),
            expect.objectContaining({
                COMPANY: 'Wix',
                ROLE_ID: 'Backend Eng',
                DATE: '2026-12-18',
                STATUS: 'Interviewing',
                INFO: 'Referral from Dan',
            }),
        ]);
    });

    it('blocks import if mapped Status column contains non-application values like food categories', () => {
        const onConfirm = vi.fn();
        const badStatusImport = {
            filename: 'weird.csv',
            headers: ['Dish', 'Desc', 'Added', 'Category'],
            rows: [
                { Dish: 'Pizza', Desc: 'Cheese', Added: '15/12/2026', Category: 'Main Course' },
                { Dish: 'Salad', Desc: 'Greens', Added: '16/12/2026', Category: 'Appetizer' },
            ],
            autoMapping: { COMPANY: 'Dish', ROLE_ID: 'Desc', DATE: 'Added', STATUS: 'Category' },
            timezone: 'Asia/Jerusalem',
        };

        render(
            <CsvColumnMappingModal
                pendingImport={badStatusImport}
                timezone="Asia/Jerusalem"
                onCancel={vi.fn()}
                onConfirm={onConfirm}
            />
        );

        expect(screen.getByRole('button', { name: /Import 2 Applications/i })).toBeDisabled();
        expect(screen.getAllByText(/does not look like application statuses/i).length).toBeGreaterThan(0);
    });
});
