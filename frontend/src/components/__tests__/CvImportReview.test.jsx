import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import CvImportReview from '../CvImportReview';

describe('CvImportReview', () => {
    const sampleImported = {
        id: 'ver-1',
        name: 'Oren_Savich_CV.pdf',
        source: 'imported',
        personalInfoHints: {
            name: 'OREN SAVICH',
            email: 'orensavich@gmail.com',
        },
        cvData: {
            summary: '<p>Passionate CS student.</p>',
            technicalSkills: '',
            education: '<p>Reichman University - 10/2022 to 07/2025</p><ul><li>B.Sc. Computer Science</li></ul>',
            projects: '',
            experience: '<p>Tango Me - 05/2022 to 10/2022</p><ul><li>Built automated fraud workflows</li></ul>',
            additionalInformation: '<p>Hebrew – Mother tongue</p>',
        },
    };

    it('shows detected sections, allows auto-formatting plain headings, and saves personal info', async () => {
        const onUpdateCvData = vi.fn().mockResolvedValue({});
        const onSavePersonalInfo = vi.fn();

        render(
            <CvImportReview
                inline
                importedVersion={sampleImported}
                profile={{}}
                onSavePersonalInfo={onSavePersonalInfo}
                onUpdateCvData={onUpdateCvData}
            />
        );

        expect(screen.getByTestId('cv-import-review')).toBeInTheDocument();
        expect(screen.getByText(/4\/6 sections detected/i)).toBeInTheDocument();

        const autoFormatBtn = screen.getByRole('button', { name: /Auto-Format Headings/i });
        fireEvent.click(autoFormatBtn);

        await waitFor(() => {
            expect(onUpdateCvData).toHaveBeenCalledTimes(1);
        });
        const [, updatedCvData] = onUpdateCvData.mock.calls[0];
        expect(updatedCvData.experience).toContain('<strong>Tango Me - 05/2022 to 10/2022</strong>');
        expect(updatedCvData.education).toContain('<strong>Reichman University - 10/2022 to 07/2025</strong>');

        // Expand personal info & save
        fireEvent.click(screen.getByRole('button', { name: /Verify \/ Edit/i }));
        const phoneInput = screen.getByPlaceholderText('+1 555-123-4567');
        fireEvent.change(phoneInput, { target: { value: '+972 50-9112342' } });
        fireEvent.click(screen.getByRole('button', { name: /Save Personal Info/i }));

        expect(onSavePersonalInfo).toHaveBeenCalledWith('phone', '+972 50-9112342');
    });
});
