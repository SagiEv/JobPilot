import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { vi, describe, beforeEach, it, expect } from 'vitest';
import CVEditorPage from '../CVEditorPage';
import { useProfile, resolveCvFilename } from '../../hooks/useProfile';
import { useCvVersions } from '../../hooks/useCvVersions';

vi.mock('../../hooks/useProfile', async (importOriginal) => {
    const actual = await importOriginal();
    return {
        ...actual,
        useProfile: vi.fn(),
    };
});

vi.mock('../../hooks/useCvVersions', () => ({
    useCvVersions: vi.fn(),
}));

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
    const mockUpdateVersion = vi.fn().mockResolvedValue({});
    const mockSetDefaultVersion = vi.fn().mockResolvedValue({});

    beforeEach(() => {
        vi.clearAllMocks();
        window.localStorage.clear();
        useCvVersions.mockReturnValue({
            versions: [],
            maxVersions: 10,
            defaultVersion: null,
            canCreateMore: true,
            isFallbackMode: false,
            loading: false,
            error: null,
            isMutating: false,
            createVersion: vi.fn(),
            importCvFile: vi.fn(),
            updateVersion: mockUpdateVersion,
            setDefaultVersion: mockSetDefaultVersion,
            deleteVersion: vi.fn(),
        });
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

    it('updates profile.cv when renaming CV File Name from the top toolbar', () => {
        render(<CVEditorPage />);

        fireEvent.click(screen.getByRole('button', { name: 'Rename CV version' }));
        const cvFileInput = screen.getByLabelText('CV File Name');
        expect(cvFileInput).toHaveValue('Alex_Morgan_Backend.pdf');

        fireEvent.change(cvFileInput, { target: { value: 'Alex_Staff_CV.pdf' } });
        fireEvent.click(screen.getByRole('button', { name: 'Save CV name' }));
        expect(mockHandleProfileChange).toHaveBeenCalledWith('cv', 'Alex_Staff_CV.pdf');
    });

    it('keeps the persistent switcher shell mounted during inline rename and cancels cleanly on Escape or outside click', () => {
        const { container } = render(<CVEditorPage />);

        const shell = container.querySelector('.cv-ver-switcher-group');
        expect(shell).toBeInTheDocument();
        expect(shell).not.toHaveClass('is-editing');

        fireEvent.click(screen.getByRole('button', { name: 'Rename CV version' }));
        expect(container.querySelector('.cv-ver-switcher-group')).toBe(shell);
        expect(shell).toHaveClass('is-editing');

        const input = screen.getByLabelText('CV File Name');
        expect(input.selectionStart).toBe('Alex_Morgan_Backend'.length);
        expect(input.selectionEnd).toBe('Alex_Morgan_Backend'.length);

        fireEvent.keyDown(input, { key: 'Escape' });
        expect(shell).not.toHaveClass('is-editing');
        expect(screen.getByRole('button', { name: 'Select CV Version' })).toBeInTheDocument();

        // Clicking outside also exits rename mode without saving
        fireEvent.click(screen.getByRole('button', { name: 'Rename CV version' }));
        expect(shell).toHaveClass('is-editing');
        fireEvent.mouseDown(document.body);
        expect(shell).not.toHaveClass('is-editing');
        expect(mockHandleProfileChange).not.toHaveBeenCalled();
    });

    it('triggers Download CV action', () => {
        render(<CVEditorPage />);

        fireEvent.click(screen.getByRole('button', { name: 'Download CV' }));
        expect(mockHandleMakeCV).toHaveBeenCalledTimes(1);
    });

    it('renders CV version selector bar, switches versions, and updates version name via CV File Name', async () => {
        const versions = [
            { id: 'v1', name: 'Alex_Main.pdf', isDefault: true, cvData: { summary: '<p>Main</p>' }, source: 'manual' },
            { id: 'v2', name: 'Alex_Backend.pdf', isDefault: false, cvData: { summary: '<p>Backend</p>' }, source: 'tailored' },
        ];
        useCvVersions.mockReturnValue({
            versions,
            maxVersions: 10,
            defaultVersion: versions[0],
            canCreateMore: true,
            isFallbackMode: false,
            loading: false,
            error: null,
            isMutating: false,
            createVersion: vi.fn(),
            importCvFile: vi.fn(),
            updateVersion: mockUpdateVersion,
            setDefaultVersion: mockSetDefaultVersion,
            deleteVersion: vi.fn(),
        });

        render(<CVEditorPage />);
        const trigger = screen.getByRole('button', { name: 'Select CV Version' });
        expect(trigger).toHaveTextContent('Alex_Main.pdf');

        // Open unified popover menu
        fireEvent.click(trigger);
        expect(screen.getByText('2 / 10')).toBeInTheDocument();

        // Select second version
        fireEvent.click(screen.getByRole('option', { name: /Alex_Backend\.pdf/i }));
        expect(screen.getByRole('button', { name: 'Select CV Version' })).toHaveTextContent('Alex_Backend.pdf');

        // Rename active version cleanly from top toolbar
        fireEvent.click(screen.getByRole('button', { name: 'Rename CV version' }));
        const renameInput = screen.getByLabelText('CV File Name');
        expect(renameInput).toHaveValue('Alex_Backend.pdf');
        fireEvent.change(renameInput, { target: { value: 'Alex_Backend_2026.pdf' } });
        fireEvent.click(screen.getByRole('button', { name: 'Save CV name' }));
        expect(mockUpdateVersion).toHaveBeenCalledWith({ id: 'v2', name: 'Alex_Backend_2026.pdf' });

        // Reopen popover once async rename finishes and set second version as default
        fireEvent.click(await screen.findByRole('button', { name: 'Select CV Version' }));
        fireEvent.click(screen.getByRole('button', { name: 'Set Alex_Backend.pdf as default' }));
        expect(mockSetDefaultVersion).toHaveBeenCalledWith('v2');
    });

    it('renders CV Editor sections progressively with inline spinners while loading', () => {
        useProfile.mockReturnValue({
            profile: {},
            loading: true,
            error: null,
            handleProfileChange: mockHandleProfileChange,
            handleMakeCV: mockHandleMakeCV,
            handlePreviewCV: vi.fn(),
            handleDownloadJSONResumeCV: vi.fn(),
            isGeneratingCV: false,
        });
        useCvVersions.mockReturnValue({
            versions: [],
            maxVersions: 10,
            defaultVersion: null,
            canCreateMore: false,
            isFallbackMode: false,
            loading: true,
            error: null,
            isMutating: false,
            createVersion: vi.fn(),
            importCvFile: vi.fn(),
            updateVersion: mockUpdateVersion,
            setDefaultVersion: mockSetDefaultVersion,
            deleteVersion: vi.fn(),
        });

        render(<CVEditorPage />);

        expect(screen.getByText('CV Editor')).toBeInTheDocument();
        expect(screen.getByText('Personal Info')).toBeInTheDocument();
        expect(screen.getByText('Summary')).toBeInTheDocument();
        expect(screen.getByText('Technical Skills')).toBeInTheDocument();
        expect(screen.getByRole('status', { name: 'Loading CV versions' })).toBeInTheDocument();
        expect(screen.getByRole('status', { name: 'Loading personal info' })).toBeInTheDocument();
        expect(screen.getByRole('status', { name: 'Loading Summary' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'CV Designs' })).toBeDisabled();
        expect(screen.getByRole('button', { name: 'Download CV' })).toBeDisabled();
    });

    it('switches between Vertical and Horizontal pill-tabs view and navigates sections cleanly', () => {
        render(<CVEditorPage />);

        const horizontalBtn = screen.getByRole('button', { name: /Horizontal/i });
        fireEvent.click(horizontalBtn);
        expect(horizontalBtn).toHaveAttribute('aria-pressed', 'true');

        // Tablist shows Personal Info + 6 CV sections; initially Personal Info panel is visible
        const tablist = screen.getByRole('tablist', { name: 'CV sections' });
        expect(tablist).toBeInTheDocument();
        expect(screen.getByDisplayValue('Alex Morgan')).toBeInTheDocument();
        expect(screen.queryByText('Backend engineer')).not.toBeInTheDocument();

        // Click Summary pill tab -> displays Summary section only
        fireEvent.click(screen.getByRole('tab', { name: /Summary/i }));
        expect(screen.getByText('Backend engineer')).toBeInTheDocument();
        expect(screen.queryByDisplayValue('Alex Morgan')).not.toBeInTheDocument();

        // Switch back to Vertical -> all sections rendered together
        fireEvent.click(screen.getByRole('button', { name: /Vertical/i }));
        expect(screen.getByDisplayValue('Alex Morgan')).toBeInTheDocument();
        expect(screen.getByText('Backend engineer')).toBeInTheDocument();
    });

    it('allows dragging middle CV sections in both Horizontal and Vertical views while keeping Personal Info, Summary, and Additional Info pinned', () => {
        const { container } = render(<CVEditorPage />);

        // Vertical view: Summary & Additional Information are non-draggable; middle 4 are draggable
        expect(container.querySelector('[data-section-key="summary"]')).toHaveAttribute('data-reorderable', 'false');
        expect(container.querySelector('[data-section-key="additionalInformation"]')).toHaveAttribute('data-reorderable', 'false');

        const expCard = container.querySelector('[data-section-key="experience"]');
        const skillsCard = container.querySelector('[data-section-key="technicalSkills"]');
        expect(expCard).toHaveAttribute('data-reorderable', 'true');
        expect(skillsCard).toHaveAttribute('data-reorderable', 'true');

        // Drag Experience onto Technical Skills in Vertical view
        fireEvent.dragStart(expCard);
        fireEvent.dragOver(skillsCard);
        fireEvent.drop(skillsCard);

        expect(mockHandleProfileChange).toHaveBeenCalledWith(
            'cvData',
            expect.objectContaining({
                sectionOrder: ['experience', 'technicalSkills', 'education', 'projects'],
            })
        );

        // Switch to Horizontal view and drag Projects pill before Technical Skills
        mockHandleProfileChange.mockClear();
        fireEvent.click(screen.getByRole('button', { name: /Horizontal/i }));

        const personalTab = screen.getByRole('tab', { name: /Personal Info/i });
        const summaryTab = screen.getByRole('tab', { name: /Summary/i });
        const additionalTab = screen.getByRole('tab', { name: /Additional Information/i });
        expect(personalTab).toHaveAttribute('data-reorderable', 'false');
        expect(summaryTab).toHaveAttribute('data-reorderable', 'false');
        expect(additionalTab).toHaveAttribute('data-reorderable', 'false');

        const projectsTab = screen.getByRole('tab', { name: /Projects/i });
        const skillsTab = screen.getByRole('tab', { name: /Technical Skills/i });
        fireEvent.dragStart(projectsTab);
        fireEvent.dragOver(skillsTab);
        fireEvent.drop(skillsTab);

        expect(mockHandleProfileChange).toHaveBeenCalledWith(
            'cvData',
            expect.objectContaining({
                sectionOrder: ['experience', 'projects', 'technicalSkills', 'education'],
            })
        );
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
