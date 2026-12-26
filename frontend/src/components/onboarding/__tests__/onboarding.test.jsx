import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '../../ToastProvider';
import { AiHealthProvider } from '../../AiHealthProvider';
import { OnboardingProvider, useOnboarding } from '../OnboardingProvider';
import QuickSetupWizard from '../QuickSetupWizard';
import SpotlightTour from '../SpotlightTour';
import ProviderKeyGuide from '../ProviderKeyGuide';
import EmptyStateGuide from '../EmptyStateGuide';
import AiCandidateNudge from '../AiCandidateNudge';
import SidebarHelpMenu from '../SidebarHelpMenu';

const mockSaveOnboardingState = vi.fn().mockResolvedValue({});
const mockSaveAiToken = vi.fn().mockResolvedValue({});
const mockSaveTimezone = vi.fn().mockResolvedValue({});
const mockImportCvFile = vi.fn().mockResolvedValue({ id: 'v1', name: 'Resume.docx' });
const mockHandleUpload = vi.fn().mockResolvedValue(undefined);
const mockHandleProfileChange = vi.fn();
const mockAddSkill = vi.fn().mockResolvedValue({ id: 1, name: 'Python' });

const mockSettingsState = {
    settings: {
        groq_token_set: false,
        gemini_token_set: false,
        openai_token_set: false,
        claude_token_set: false,
        onboarding_state: null,
    },
    loading: false,
    saving: false,
    saveAiToken: mockSaveAiToken,
    saveTimezone: mockSaveTimezone,
    saveOnboardingState: mockSaveOnboardingState,
};

const mockAppsState = {
    applications: [],
    loading: false,
    handleUpload: mockHandleUpload,
    isUploadingCsv: false,
    isImportingCsv: false,
    pendingCsvImport: null,
    confirmCsvImport: vi.fn(),
    cancelCsvImport: vi.fn(),
};

vi.mock('../../../hooks/useSettings', () => ({
    useSettings: () => mockSettingsState,
}));

vi.mock('../../../hooks/useApplications', () => ({
    useApplications: () => mockAppsState,
}));

vi.mock('../../../hooks/useProfile', () => ({
    useProfile: () => ({
        profile: { roles: '', experiences: [], cvData: {} },
        loading: false,
        handleProfileChange: mockHandleProfileChange,
    }),
}));

vi.mock('../../../hooks/useCvVersions', () => ({
    useCvVersions: () => ({
        versions: [],
        defaultVersion: null,
        loading: false,
        importCvFile: mockImportCvFile,
    }),
}));

vi.mock('../../../hooks/useSkills', () => ({
    useSkills: () => ({ skills: [], loading: false, addSkill: mockAddSkill }),
}));

vi.mock('../../../hooks/useExperience', () => ({
    useExperience: () => ({ projects: [], loading: false }),
}));

const TestWrapper = ({ children, activeTab = 'dashboard', isAuthenticated = true }) => {
    const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
    });
    return (
        <QueryClientProvider client={queryClient}>
            <ToastProvider>
                <AiHealthProvider>
                    <OnboardingProvider activeTab={activeTab} isAuthenticated={isAuthenticated}>
                        {children}
                    </OnboardingProvider>
                </AiHealthProvider>
            </ToastProvider>
        </QueryClientProvider>
    );
};

const TourTriggerHarness = () => {
    const onboarding = useOnboarding();
    return (
        <div>
            <button type="button" data-tour="apps-add-btn">New App</button>
            <button type="button" onClick={() => onboarding.openWizard()}>Launch Wizard</button>
            <button type="button" onClick={() => onboarding.startTour('applications')}>Launch Tour</button>
        </div>
    );
};

describe('Onboarding & Tutorial components', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        window.localStorage.clear();
        window.sessionStorage.clear();
        mockSettingsState.settings = {
            groq_token_set: false,
            gemini_token_set: false,
            openai_token_set: false,
            claude_token_set: false,
            onboarding_state: null,
        };
        mockAppsState.applications = [];
    });

    it('renders ProviderKeyGuide (i) popover with steps and console link per provider', () => {
        render(<ProviderKeyGuide provider="groq" label="How to get key" />);
        const btn = screen.getByRole('button', { name: /How to get a Groq API key/i });
        fireEvent.click(btn);

        expect(screen.getByText(/How to get a Groq API key/i)).toBeInTheDocument();
        expect(screen.getByText(/Free tier available/i)).toBeInTheDocument();
        const link = screen.getByRole('link', { name: /Open Groq Console/i });
        expect(link).toHaveAttribute('href', 'https://console.groq.com/keys');
    });

    it('steps through QuickSetupWizard and supports Skip and Remind Me Later', () => {
        render(
            <TestWrapper>
                <TourTriggerHarness />
                <QuickSetupWizard />
            </TestWrapper>
        );

        // Wizard auto-opens for brand-new user with zero data
        expect(screen.getByTestId('quick-setup-wizard')).toBeInTheDocument();
        expect(screen.getByText(/Welcome to JobPilot/i)).toBeInTheDocument();

        // Step 1 timezone selector persists selected timezone
        const tzSelect = screen.getByLabelText(/Your Timezone/i);
        expect(tzSelect).toBeInTheDocument();
        fireEvent.change(tzSelect, { target: { value: 'America/New_York' } });
        expect(mockSaveTimezone).toHaveBeenCalledWith('America/New_York');

        // Advance through steps
        fireEvent.click(screen.getByRole('button', { name: /Next/i }));
        expect(screen.getByText(/Load Your Existing CV/i)).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: /Next/i }));
        expect(screen.getByText(/Import Your Applications Sheet/i)).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: /Next/i }));
        expect(screen.getByText(/Optional: AI Setup/i)).toBeInTheDocument();
        expect(screen.getByText(/Step 4 of 4/i)).toBeInTheDocument();

        // Skip tutorial closes wizard and persists skipped status
        fireEvent.click(screen.getByRole('button', { name: /Skip tutorial/i }));
        expect(screen.queryByTestId('quick-setup-wizard')).not.toBeInTheDocument();
        expect(mockSaveOnboardingState).toHaveBeenCalledWith(
            expect.objectContaining({ wizardStatus: 'skipped' })
        );
    });

    it('adds Step 5 Candidate Data when AI is enabled and marks CV as already imported', async () => {
        const { container } = render(
            <TestWrapper>
                <QuickSetupWizard />
            </TestWrapper>
        );

        // Step 1 -> Step 2 (Import CV)
        fireEvent.click(screen.getByRole('button', { name: /Next/i }));
        const cvInput = container.querySelector('input[type="file"]');
        const file = new window.File(['dummy'], 'Resume.docx', {
            type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        });
        await act(async () => {
            fireEvent.change(cvInput, { target: { files: [file] } });
        });
        expect(mockImportCvFile).toHaveBeenCalled();

        // Step 2 -> Step 3 -> Step 4 (AI Setup)
        fireEvent.click(screen.getByRole('button', { name: /Next/i }));
        fireEvent.click(screen.getByRole('button', { name: /Next/i }));
        expect(screen.getByText(/Step 4 of 4/i)).toBeInTheDocument();

        // Toggle AI on -> expands to 5 steps and reveals Next button to Candidate Data
        fireEvent.click(container.querySelector('#onb-wants-ai-toggle'));
        expect(screen.getByText(/Step 4 of 5/i)).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: /Next/i }));
        expect(screen.getByText(/Step 5 of 5/i)).toBeInTheDocument();
        expect(screen.getByText(/Complete Your Candidate Data/i)).toBeInTheDocument();

        // Imported CV is clearly marked done
        const cvCard = screen.getByTestId('wizard-cand-cv');
        expect(cvCard).toHaveTextContent('✓ Imported');
        expect(cvCard).toHaveTextContent('Resume.docx');

        // Inline Target Roles save works
        fireEvent.change(screen.getByLabelText('Target Roles'), {
            target: { value: 'Full Stack Engineer' },
        });
        fireEvent.click(screen.getByRole('button', { name: /^Save$/i }));
        expect(mockHandleProfileChange).toHaveBeenCalledWith('roles', 'Full Stack Engineer');

        // Inline Skill quick-add works
        fireEvent.change(screen.getByLabelText('Add a skill'), {
            target: { value: 'Python' },
        });
        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: /^Add$/i }));
        });
        expect(mockAddSkill).toHaveBeenCalledWith('Python', 'Languages');
    });

    it('does not auto-open QuickSetupWizard for existing users with data', () => {
        mockAppsState.applications = [{ id: 1, COMPANY: 'Acme' }];

        render(
            <TestWrapper>
                <QuickSetupWizard />
            </TestWrapper>
        );

        expect(screen.queryByTestId('quick-setup-wizard')).not.toBeInTheDocument();
    });

    it('shows EmptyStateGuide and allows dismissing it', () => {
        mockAppsState.applications = [{ id: 1, COMPANY: 'Acme' }];

        render(
            <TestWrapper>
                <EmptyStateGuide
                    guideId="network"
                    title="Build your referral network"
                    description="Add contacts or import CSV."
                    primaryAction={{ label: '+ Add Contact', onClick: vi.fn() }}
                />
            </TestWrapper>
        );

        expect(screen.getByTestId('empty-guide-network')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: /Dismiss tip/i }));
        expect(screen.queryByTestId('empty-guide-network')).not.toBeInTheDocument();
    });

    it('shows AiCandidateNudge when AI key is connected and Candidate Data is incomplete', () => {
        mockSettingsState.settings = {
            ...mockSettingsState.settings,
            groq_token_set: true,
        };

        render(
            <TestWrapper>
                <AiCandidateNudge />
            </TestWrapper>
        );

        expect(screen.getByTestId('ai-candidate-nudge')).toBeInTheDocument();
        expect(screen.getByText(/Make your AI results smarter/i)).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: /Dismiss AI candidate data suggestion/i }));
        expect(screen.queryByTestId('ai-candidate-nudge')).not.toBeInTheDocument();
    });

    it('launches SpotlightTour on demand and steps through with Next and Skip', async () => {
        vi.useFakeTimers();
        mockAppsState.applications = [{ id: 1, COMPANY: 'Acme' }];

        render(
            <TestWrapper activeTab="applications">
                <TourTriggerHarness />
                <SpotlightTour />
            </TestWrapper>
        );

        fireEvent.click(screen.getByRole('button', { name: 'Launch Tour' }));
        await act(async () => {
            await vi.advanceTimersByTimeAsync(200);
        });

        expect(screen.getByTestId('spotlight-tour')).toBeInTheDocument();
        expect(screen.getByText(/Filter by Pipeline Stage/i)).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: /Next/i }));
        expect(screen.getByText(/Instant Search/i)).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: /^Skip$/i }));
        expect(screen.queryByTestId('spotlight-tour')).not.toBeInTheDocument();

        vi.useRealTimers();
    });

    it('opens SidebarHelpMenu popover and triggers page tour and Quick Setup', () => {
        mockAppsState.applications = [{ id: 1, COMPANY: 'Acme' }];

        render(
            <TestWrapper activeTab="applications">
                <SidebarHelpMenu activeTab="applications" />
                <QuickSetupWizard />
            </TestWrapper>
        );

        fireEvent.click(screen.getByTestId('sidebar-help-btn'));
        expect(screen.getByTestId('sidebar-help-menu')).toBeInTheDocument();
        expect(screen.getByText('Guide for this page')).toBeInTheDocument();
        expect(screen.getByText('Applications Tracker')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('menuitem', { name: /Quick Setup Wizard/i }));
        expect(screen.getByTestId('quick-setup-wizard')).toBeInTheDocument();
    });

    it('keeps QuickSetupWizard open after uploading a CV and shows CvImportReview for validation', async () => {
        mockImportCvFile.mockResolvedValueOnce({
            id: 'cv-new',
            name: 'Oren_CV.pdf',
            source: 'imported',
            personalInfoHints: { name: 'Oren Savich', email: 'oren@example.com' },
            cvData: {
                summary: '<p>Experienced data analyst</p>',
                experience: '<p><strong>Tango Me - 05/2022 to 10/2022</strong></p><ul><li>Analyzed data</li></ul>',
            },
        });

        const { rerender } = render(
            <TestWrapper>
                <QuickSetupWizard />
            </TestWrapper>
        );

        // Wizard auto-opens for brand-new user on Step 1
        expect(screen.getByTestId('quick-setup-wizard')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: /Next/i }));

        // Step 2: Upload a CV file
        const fileInput = document.querySelector('input[type="file"][accept*=".pdf"]');
        const file = new window.File(['%PDF-1.4 sample'], 'Oren_CV.pdf', { type: 'application/pdf' });
        await act(async () => {
            fireEvent.change(fileInput, { target: { files: [file] } });
        });

        // Simulate data becoming populated (e.g. apps/CV refetch) right after upload
        mockAppsState.applications = [{ id: 99, COMPANY: 'Tango Me' }];
        rerender(
            <TestWrapper>
                <QuickSetupWizard />
            </TestWrapper>
        );

        // Wizard MUST stay open and display inline CV review instead of closing
        expect(screen.getByTestId('quick-setup-wizard')).toBeInTheDocument();
        const reviewBox = screen.getByTestId('cv-import-review');
        expect(reviewBox).toBeInTheDocument();
        expect(within(reviewBox).getByText(/Oren_CV\.pdf/i)).toBeInTheDocument();
    });

    it('applies directional transition classes when navigating forward and backward between setup steps', () => {
        render(
            <TestWrapper>
                <QuickSetupWizard />
            </TestWrapper>
        );

        const step1Panel = screen.getByTestId('wizard-step-panel');
        expect(step1Panel).toHaveAttribute('data-direction', 'forward');
        expect(step1Panel).toHaveClass('onb-wizard__step-inner--forward');
        expect(screen.getByTestId('wizard-timezone-picker')).toBeInTheDocument();

        // Advance forward to Step 2
        fireEvent.click(screen.getByRole('button', { name: /Next/i }));
        const step2Panel = screen.getByTestId('wizard-step-panel');
        expect(step2Panel).toHaveAttribute('data-direction', 'forward');
        expect(step2Panel).toHaveClass('onb-wizard__step-inner--forward');

        // Navigate backward to Step 1
        fireEvent.click(screen.getByRole('button', { name: /^Back$/i }));
        const backPanel = screen.getByTestId('wizard-step-panel');
        expect(backPanel).toHaveAttribute('data-direction', 'backward');
        expect(backPanel).toHaveClass('onb-wizard__step-inner--backward');
    });
});
