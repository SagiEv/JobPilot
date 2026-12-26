import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { vi, describe, beforeEach, it, expect } from 'vitest';
import CandidateDataPage from '../CandidateDataPage';
import { useProfile } from '../../hooks/useProfile';
import { useRolesBank } from '../../hooks/useRolesBank';
import { useSkills } from '../../hooks/useSkills';
import { useExperience } from '../../hooks/useExperience';
import { useCvVersions } from '../../hooks/useCvVersions';

vi.mock('../../hooks/useProfile');
vi.mock('../../hooks/useRolesBank');
vi.mock('../../hooks/useSkills');
vi.mock('../../hooks/useExperience');
vi.mock('../../hooks/useCvVersions');
vi.mock('../../components/ToastProvider', () => ({
    useToast: () => ({ addToast: vi.fn() }),
}));
vi.mock('../../components/ConfirmProvider', () => ({
    useConfirm: () => vi.fn().mockResolvedValue(true),
}));

describe('CandidateDataPage', () => {
    const mockHandleProfileChange = vi.fn();
    const mockAddSkill = vi.fn();
    const mockUpdateSkill = vi.fn().mockResolvedValue({});
    const mockDeleteSkill = vi.fn();
    const mockAddProject = vi.fn();
    const mockUpdateProject = vi.fn();
    const mockDeleteProject = vi.fn();
    const mockSetDefaultVersion = vi.fn().mockResolvedValue({});

    beforeEach(() => {
        vi.clearAllMocks();
        useCvVersions.mockReturnValue({
            versions: [
                {
                    id: 'v1',
                    name: 'Main_CV.pdf',
                    isDefault: true,
                    cvData: { summary: '<p>Full-stack engineer summary</p>', technicalSkills: '<p>React, Node.js</p>' },
                },
                { id: 'v2', name: 'Backend_CV.pdf', isDefault: false, cvData: { summary: '<p>Backend focus</p>' } },
            ],
            defaultVersion: {
                id: 'v1',
                name: 'Main_CV.pdf',
                isDefault: true,
                cvData: { summary: '<p>Full-stack engineer summary</p>', technicalSkills: '<p>React, Node.js</p>' },
            },
            loading: false,
            isFallbackMode: false,
            isMutating: false,
            setDefaultVersion: mockSetDefaultVersion,
        });
        useRolesBank.mockReturnValue({
            data: [{ id: 1, name: 'Software Engineer' }, { id: 2, name: 'UI' }],
            isLoading: false,
        });
        useProfile.mockReturnValue({
            profile: {
                name: 'Alex Morgan',
                email: 'alex@example.com',
                roles: 'Senior Software Engineer',
                experiences: [],
            },
            loading: false,
            error: null,
            handleProfileChange: mockHandleProfileChange,
            handlePreviewCV: vi.fn().mockResolvedValue('<html><body>Styled CV</body></html>'),
            handleDownloadJSONResumeCV: vi.fn(),
            isGeneratingCV: false,
        });
        useSkills.mockReturnValue({
            skills: [
                { id: 10, name: 'TypeScript', category: 'Languages' },
                { id: 11, name: 'React', category: 'Frameworks' },
            ],
            loading: false,
            addSkill: mockAddSkill,
            updateSkill: mockUpdateSkill,
            deleteSkill: mockDeleteSkill,
        });
        useExperience.mockReturnValue({
            projects: [
                {
                    id: 100,
                    name: 'JobPilot',
                    tech: 'React, Node.js',
                    bullets: ['Built AI career hub'],
                    link: 'https://github.com/example/jobpilot',
                },
            ],
            loading: false,
            addProject: mockAddProject,
            updateProject: mockUpdateProject,
            deleteProject: mockDeleteProject,
        });
    });

    it('renders current experience and calculates months dynamically (Sunny Day)', () => {
        useProfile.mockReturnValue({
            profile: {
                experiences: [
                    { status: 'current', role_id: 1, years: null, start_date: '2023-01-01' },
                ],
            },
            loading: false,
            error: null,
            handleProfileChange: mockHandleProfileChange,
        });

        render(<CandidateDataPage initialSubTab="career" />);

        expect(screen.getByText('Current Position')).toBeInTheDocument();
        expect(screen.getByDisplayValue('Software Engineer')).toBeInTheDocument();
        expect(screen.getByText(/Dynamic duration:/)).toBeInTheDocument();
    });

    it('allows adding 0 years of experience (Sunny Day Junior Case)', () => {
        useProfile.mockReturnValue({
            profile: {
                experiences: [
                    { status: 'current', role_id: 2, years: 0, start_date: null },
                ],
            },
            loading: false,
            error: null,
            handleProfileChange: mockHandleProfileChange,
        });

        render(<CandidateDataPage initialSubTab="career" />);
        const inputs = screen.getAllByPlaceholderText('e.g. 0');
        expect(inputs[0].value).toBe('0');
    });

    it('displays warning if end date is before start date (Rainy Day)', () => {
        useProfile.mockReturnValue({
            profile: {
                experiences: [
                    { status: 'previous', role_id: 1, start_date: '2023-01-01', end_date: '2022-01-01' },
                ],
            },
            loading: false,
            error: null,
            handleProfileChange: mockHandleProfileChange,
        });

        render(<CandidateDataPage initialSubTab="career" />);
        expect(screen.getByText('End date cannot be before start date.')).toBeInTheDocument();
    });

    it('switches to Skills sub-tab and supports adding and deleting skills', () => {
        render(<CandidateDataPage />);

        const skillsTab = screen.getByRole('tab', { name: /Skills/i });
        expect(skillsTab).toHaveTextContent('2');
        fireEvent.click(skillsTab);

        expect(screen.getByText('TypeScript')).toBeInTheDocument();
        expect(screen.getByText('React')).toBeInTheDocument();

        const skillInput = screen.getByPlaceholderText('Type skill and press Enter...');
        fireEvent.change(skillInput, { target: { value: 'PostgreSQL' } });
        fireEvent.click(screen.getByRole('button', { name: 'Add' }));
        expect(mockAddSkill).toHaveBeenCalledWith('PostgreSQL', 'Languages');

        fireEvent.click(screen.getByLabelText('Delete TypeScript'));
        expect(mockDeleteSkill).toHaveBeenCalledWith(10);
    });

    it('switches to Portfolio sub-tab and supports adding projects', () => {
        render(<CandidateDataPage />);

        const portfolioTab = screen.getByRole('tab', { name: /Portfolio/i });
        expect(portfolioTab).toHaveTextContent('1');
        fireEvent.click(portfolioTab);

        expect(screen.getByText('JobPilot')).toBeInTheDocument();
        expect(screen.getByText('Built AI career hub')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: '+ Add Project' }));
        expect(screen.getByRole('heading', { name: 'Add Project' })).toBeInTheDocument();

        const inputs = document.querySelectorAll('.modal .field-input');
        fireEvent.change(inputs[0], { target: { value: 'Resume AI' } });
        fireEvent.change(inputs[1], { target: { value: 'Python, FastAPI' } });
        fireEvent.change(inputs[2], { target: { value: 'https://example.com' } });
        fireEvent.change(document.querySelector('.modal textarea'), { target: { value: 'Tailors resumes automatically' } });

        fireEvent.click(screen.getByRole('button', { name: 'Save Project' }));
        expect(mockAddProject).toHaveBeenCalledWith({
            name: 'Resume AI',
            tech: 'Python, FastAPI',
            link: 'https://example.com',
            summary: 'Tailors resumes automatically',
        });
    });

    it('renders CV tab first by default, previews CV version data, and updates active default CV version', () => {
        render(<CandidateDataPage />);

        const tabs = screen.getAllByRole('tab');
        expect(tabs[0]).toHaveTextContent(/CV/);
        expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
        expect(tabs[0]).toHaveTextContent('2');

        expect(screen.getByTestId('candidate-cv-section')).toBeInTheDocument();
        expect(screen.getByText('Main_CV.pdf')).toBeInTheDocument();
        expect(screen.getByText('Backend_CV.pdf')).toBeInTheDocument();

        // Click Preview on first CV version -> opens preview modal with CV data
        const previewButtons = screen.getAllByRole('button', { name: 'Preview' });
        fireEvent.click(previewButtons[0]);

        expect(screen.getByRole('dialog', { name: /CV Preview — Main_CV\.pdf/i })).toBeInTheDocument();
        expect(screen.getByText('Full-stack engineer summary')).toBeInTheDocument();
        expect(screen.getByText('React, Node.js')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Close preview' }));
        expect(screen.queryByRole('dialog', { name: /CV Preview/i })).not.toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Set as Default' }));
        expect(mockSetDefaultVersion).toHaveBeenCalledWith('v2');
    });

    it('shows inline loading spinners in tab numeric badges while sections are loading', () => {
        useCvVersions.mockReturnValue({
            versions: [],
            defaultVersion: null,
            loading: true,
            isFallbackMode: false,
            isMutating: false,
            setDefaultVersion: mockSetDefaultVersion,
        });
        useSkills.mockReturnValue({
            skills: [],
            loading: true,
            addSkill: mockAddSkill,
            deleteSkill: mockDeleteSkill,
        });
        useExperience.mockReturnValue({
            projects: [],
            loading: true,
            addProject: mockAddProject,
            updateProject: mockUpdateProject,
            deleteProject: mockDeleteProject,
        });

        render(<CandidateDataPage />);

        expect(screen.getByRole('status', { name: 'Loading CV count' })).toBeInTheDocument();
        expect(screen.getByRole('status', { name: 'Loading Skills count' })).toBeInTheDocument();
        expect(screen.getByRole('status', { name: 'Loading Portfolio count' })).toBeInTheDocument();
        // Saved CVs card header remains visible while versions load
        expect(screen.getByText('Saved CVs')).toBeInTheDocument();
        expect(screen.getByRole('status', { name: 'Loading CV versions' })).toBeInTheDocument();

        // Skills categories remain visible with per-category spinners while loading
        fireEvent.click(screen.getByRole('tab', { name: /Skills/i }));
        expect(screen.getByText('Quick Add Skill')).toBeInTheDocument();
        expect(screen.getByRole('status', { name: 'Loading Languages count' })).toBeInTheDocument();
        expect(screen.getByRole('status', { name: 'Loading Languages' })).toBeInTheDocument();

        // Portfolio toolbar remains visible with inline spinner while loading
        fireEvent.click(screen.getByRole('tab', { name: /Portfolio/i }));
        expect(screen.getByText('Projects')).toBeInTheDocument();
        expect(screen.getByRole('status', { name: 'Loading portfolio' })).toBeInTheDocument();
    });

    it('supports Target Roles tag mechanism (Enter, comma split, paste split, removal, and spaces-only error)', () => {
        render(<CandidateDataPage initialSubTab="career" />);

        // Existing role rendered as a pill tag
        expect(screen.getByText('Senior Software Engineer')).toBeInTheDocument();
        const roleInput = screen.getByLabelText('Target Roles');

        // 1) Pressing Enter adds a new tag
        fireEvent.change(roleInput, { target: { value: 'Backend Engineer' } });
        fireEvent.keyDown(roleInput, { key: 'Enter' });
        expect(mockHandleProfileChange).toHaveBeenCalledWith('roles', 'Senior Software Engineer, Backend Engineer');

        // 2) Typing a comma automatically commits the tag before the comma
        mockHandleProfileChange.mockClear();
        fireEvent.change(roleInput, { target: { value: 'Platform Engineer,' } });
        expect(mockHandleProfileChange).toHaveBeenCalledWith('roles', 'Senior Software Engineer, Platform Engineer');

        // 3) Pasting comma-separated roles splits them into individual tags
        mockHandleProfileChange.mockClear();
        fireEvent.paste(roleInput, {
            clipboardData: { getData: () => 'DevOps Engineer, Cloud Architect' },
        });
        expect(mockHandleProfileChange).toHaveBeenCalledWith(
            'roles',
            'Senior Software Engineer, DevOps Engineer, Cloud Architect'
        );

        // 4) Spaces-only submission highlights input in red with inline error
        mockHandleProfileChange.mockClear();
        fireEvent.change(roleInput, { target: { value: '     ' } });
        fireEvent.click(screen.getByRole('button', { name: 'Add' }));
        expect(roleInput).toHaveAttribute('aria-invalid', 'true');
        expect(screen.getByRole('alert')).toHaveTextContent(/cannot be blank or spaces only/i);
        expect(mockHandleProfileChange).not.toHaveBeenCalled();

        // 5) Clicking remove button removes the tag
        fireEvent.click(screen.getByLabelText('Remove Senior Software Engineer'));
        expect(mockHandleProfileChange).toHaveBeenCalledWith('roles', '');
    });

    it('renders per-category skill color themes and shows visible error for spaces-only skill input', () => {
        const { container } = render(<CandidateDataPage initialSubTab="skills" />);

        expect(container.querySelector('.matrix-card--languages')).toBeInTheDocument();
        expect(container.querySelector('.skill-tag-pill--languages')).toHaveTextContent('TypeScript');
        expect(container.querySelector('.matrix-card--frameworks')).toBeInTheDocument();
        expect(container.querySelector('.skill-tag-pill--frameworks')).toHaveTextContent('React');

        const skillInput = screen.getByPlaceholderText('Type skill and press Enter...');
        fireEvent.change(skillInput, { target: { value: '     ' } });
        fireEvent.click(screen.getByRole('button', { name: 'Add' }));

        expect(skillInput).toHaveAttribute('aria-invalid', 'true');
        expect(screen.getByRole('alert')).toHaveTextContent(/cannot be blank or spaces only/i);
        expect(mockAddSkill).not.toHaveBeenCalled();
    });

    it('renders sticky Candidate Data tabs and distinct per-project color themes on Portfolio', () => {
        useExperience.mockReturnValue({
            projects: [
                { id: 100, name: 'JobPilot', tech: 'React, Node.js', bullets: ['Built AI career hub'], link: 'https://example.com/1' },
                { id: 101, name: 'SnapJob', tech: 'TypeScript, Chrome', bullets: ['Extracts job descriptions'], link: 'https://example.com/2' },
            ],
            loading: false,
            addProject: mockAddProject,
            updateProject: mockUpdateProject,
            deleteProject: mockDeleteProject,
        });

        const { container } = render(<CandidateDataPage initialSubTab="portfolio" />);

        expect(container.querySelector('.candidate-topbar-shell.page-topbar-shell--tabbed')).toBeInTheDocument();
        expect(container.querySelector('.candidate-topbar')).toBeInTheDocument();
        expect(container.querySelector('.candidate-tabs-wrap')).toBeInTheDocument();
        expect(screen.getByText('Used for built-in Role-Fit scoring and AI-powered tools across JobPilot.')).toBeInTheDocument();
        expect(container.querySelector('.project-tile--c0')).toHaveTextContent('JobPilot');
        expect(container.querySelector('.project-tile--c1')).toHaveTextContent('SnapJob');
    });

    it('supports editing an existing skill name and category via Edit Skill modal', async () => {
        render(<CandidateDataPage initialSubTab="skills" />);

        fireEvent.click(screen.getByLabelText('Edit TypeScript'));
        expect(screen.getByRole('dialog', { name: 'Edit Skill' })).toBeInTheDocument();

        const nameInput = screen.getByLabelText('Skill Name *');
        const categorySelect = screen.getByLabelText('Category');

        // Spaces-only validation prevents save
        fireEvent.change(nameInput, { target: { value: '   ' } });
        fireEvent.click(screen.getByRole('button', { name: 'Save Skill' }));
        expect(screen.getByRole('alert')).toHaveTextContent(/cannot be blank or spaces only/i);
        expect(mockUpdateSkill).not.toHaveBeenCalled();

        // Update name and category
        fireEvent.change(nameInput, { target: { value: 'TypeScript 5' } });
        fireEvent.change(categorySelect, { target: { value: 'Tools' } });
        fireEvent.click(screen.getByRole('button', { name: 'Save Skill' }));

        expect(mockUpdateSkill).toHaveBeenCalledWith(10, {
            name: 'TypeScript 5',
            category: 'Tools',
        });
    });

    it('surfaces legacy/unknown skill categories (e.g. "Technical") under Other instead of hiding them', () => {
        useSkills.mockReturnValue({
            skills: [
                { id: 38, name: 'c++', category: 'Technical' },
                { id: 39, name: 'java', category: 'Technical' },
                { id: 40, name: 'postgresql', category: 'Technical' },
            ],
            loading: false,
            addSkill: mockAddSkill,
            updateSkill: mockUpdateSkill,
            deleteSkill: mockDeleteSkill,
        });

        const { container } = render(<CandidateDataPage initialSubTab="skills" />);

        expect(screen.getByRole('tab', { name: /Skills/i })).toHaveTextContent('3');
        const otherCard = container.querySelector('.matrix-card--other');
        expect(otherCard).toBeInTheDocument();
        expect(otherCard).toHaveTextContent('3');
        expect(screen.getByText('c++')).toBeInTheDocument();
        expect(screen.getByText('java')).toBeInTheDocument();
        expect(screen.getByText('postgresql')).toBeInTheDocument();
    });
});
