import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { vi, describe, beforeEach, it, expect } from 'vitest';
import CVEditorPage from '../CVEditorPage';
import { useProfile, resolveCvFilename } from '../../hooks/useProfile';

vi.mock('../../hooks/useProfile', async (importOriginal) => {
    const actual = await importOriginal();
    return {
        ...actual,
        useProfile: vi.fn(),
    };
});

vi.mock('../../components/ToastProvider', () => ({
    useToast: () => ({ addToast: vi.fn() }),
}));

vi.mock('../../components/ConfirmProvider', () => ({
    useConfirm: () => vi.fn(),
}));

vi.mock('react-quill', () => {
    const Component = () => <div data-testid="mock-quill" />;
    return { default: Component };
});

describe('CVEditorPage', () => {
    const mockHandleProfileChange = vi.fn();
    const mockHandleMakeCV = vi.fn();

    beforeEach(() => {
        vi.clearAllMocks();
        useProfile.mockReturnValue({
            profile: {
                name: 'Alex Morgan',
                email: 'alex@example.com',
                phone: '555-0100',
                linkedin: 'https://linkedin.com/in/alex',
                github: 'https://github.com/alex',
                cv: 'Alex_Morgan_Backend.pdf',
                cvData: {
                    summary: '<p>Backend engineer</p>',
                    technicalSkills: '<p>Node.js, Python</p>',
                },
            },
            loading: false,
            error: null,
            handleProfileChange: mockHandleProfileChange,
            handleMakeCV: mockHandleMakeCV,
            handlePreviewCV: vi.fn(),
            handleDownloadJSONResumeCV: vi.fn(),
            isGeneratingCV: false,
        });
    });

    it('renders CV Editor with Personal Info, editable CV File Name, and CV sections without Career & Goals', () => {
        render(<CVEditorPage />);

        expect(screen.getByRole('heading', { name: 'CV Editor' })).toBeInTheDocument();
        expect(screen.getByText('Personal Info')).toBeInTheDocument();
        expect(screen.getByDisplayValue('Alex Morgan')).toBeInTheDocument();
        expect(screen.getByText('Summary')).toBeInTheDocument();
        expect(screen.getByText('Technical Skills')).toBeInTheDocument();
        expect(screen.getByText('Education')).toBeInTheDocument();
        expect(screen.getByText('Projects')).toBeInTheDocument();
        expect(screen.getByText('Experience')).toBeInTheDocument();
        expect(screen.getByText('Additional Information')).toBeInTheDocument();

        // Career & Goals moved to Candidate Data page
        expect(screen.queryByText('Career & Goals')).not.toBeInTheDocument();
        expect(screen.queryByText('Current Position')).not.toBeInTheDocument();
    });

    it('updates profile.cv when editing CV File Name', () => {
        render(<CVEditorPage />);

        const cvFileInput = screen.getByLabelText('CV File Name');
        expect(cvFileInput).toHaveValue('Alex_Morgan_Backend.pdf');

        fireEvent.change(cvFileInput, { target: { value: 'Alex_Staff_CV.pdf' } });
        expect(mockHandleProfileChange).toHaveBeenCalledWith('cv', 'Alex_Staff_CV.pdf');
    });

    it('triggers Download CV action', () => {
        render(<CVEditorPage />);

        fireEvent.click(screen.getByRole('button', { name: 'Download CV' }));
        expect(mockHandleMakeCV).toHaveBeenCalledTimes(1);
    });
});

describe('resolveCvFilename', () => {
    it('appends .pdf when missing', () => {
        expect(resolveCvFilename('Alex_Resume', 'Fallback_CV.pdf')).toBe('Alex_Resume.pdf');
    });

    it('preserves existing .pdf extension (case-insensitive)', () => {
        expect(resolveCvFilename('Alex_Resume.pdf', 'Fallback_CV.pdf')).toBe('Alex_Resume.pdf');
        expect(resolveCvFilename('Alex_Resume.PDF', 'Fallback_CV.pdf')).toBe('Alex_Resume.PDF');
    });

    it('sanitizes invalid path characters and trims whitespace', () => {
        expect(resolveCvFilename('  Alex/Resume:2026  ', 'Fallback_CV.pdf')).toBe('Alex_Resume_2026.pdf');
    });

    it('falls back to default filename when cvName is empty', () => {
        expect(resolveCvFilename('', 'Alex_CV.pdf')).toBe('Alex_CV.pdf');
        expect(resolveCvFilename('   ', 'Alex_CV')).toBe('Alex_CV.pdf');
        expect(resolveCvFilename(null, 'CV_CV.pdf')).toBe('CV_CV.pdf');
    });
});
