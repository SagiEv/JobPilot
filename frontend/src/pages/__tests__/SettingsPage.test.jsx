import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import SettingsPage from '../SettingsPage';
import { useSettings } from '../../hooks/useSettings';
import { useToast } from '../../components/ToastProvider';
import { useConfirm } from '../../components/ConfirmProvider';
import { authService } from '../../services/authService';
import { downloadExportFile } from '../../services/dataService';


vi.mock('../../hooks/useSettings', () => ({ useSettings: vi.fn() }));
vi.mock('../../components/ToastProvider', () => ({ useToast: vi.fn() }));
vi.mock('../../components/ConfirmProvider', () => ({ useConfirm: vi.fn() }));
vi.mock('../../services/authService', () => ({
    authService: { changePassword: vi.fn(), logout: vi.fn(), deleteAccount: vi.fn(), getAuthProviders: vi.fn() }
}));
vi.mock('../../services/dataService', () => ({
    downloadExportFile: vi.fn(),
}));

describe('SettingsPage', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        authService.getAuthProviders.mockResolvedValue(['email']);
        useToast.mockReturnValue({ addToast: vi.fn() });
        useConfirm.mockReturnValue(vi.fn());
        useSettings.mockReturnValue({
            settings: {
                timezone: 'UTC',
                groq_token_set: true,
                ai_routing: { cvTailoring: { provider: 'groq' } }
            },
            loading: false,
            saving: false,
            saveAiToken: vi.fn(),
            saveAiRouting: vi.fn(),
            saveTimezone: vi.fn(),
            saveSmtpSettings: vi.fn()
        });
    });

    it('renders general settings by default', () => {
        render(<SettingsPage />);
        expect(screen.getByText('Account & Security')).toBeInTheDocument();
        expect(screen.getByText('Localization')).toBeInTheDocument();
    });

    it('can switch to AI integration tab', () => {
        render(<SettingsPage />);
        fireEvent.click(screen.getByText('AI Integration'));
        expect(screen.getByText('AI Providers')).toBeInTheDocument();
        expect(screen.getByText('AI Feature Routing')).toBeInTheDocument();
        expect(screen.getByText('RSS Classification')).toBeInTheDocument();
    });

    it('shows password change form when expanded', () => {
        render(<SettingsPage />);
        
        fireEvent.click(screen.getByText('Change'));
        
        expect(screen.getByPlaceholderText('Enter new password')).toBeInTheDocument();
        expect(screen.getByPlaceholderText('Confirm new password')).toBeInTheDocument();
    });

    it('can switch to Mail SMTP tab', () => {
        render(<SettingsPage />);
        fireEvent.click(screen.getByText('Mail SMTP Integration'));
        
        expect(screen.getByText('Email Auto-Sync')).toBeInTheDocument();
        expect(screen.getByText('Configure')).toBeInTheDocument();
    });

    it('renders settings tabs and cards progressively with inline spinners while loading', () => {
        useSettings.mockReturnValue({
            settings: {},
            loading: true,
            saving: false,
            saveAiToken: vi.fn(),
            saveAiRouting: vi.fn(),
            saveTimezone: vi.fn(),
            saveSmtpSettings: vi.fn(),
            testSmtpConnection: vi.fn(),
            testing: false,
            testResult: null,
            setTestResult: vi.fn(),
            getEmailLogs: vi.fn(),
            testAiToken: vi.fn()
        });

        render(<SettingsPage />);

        expect(screen.getByText('Settings')).toBeInTheDocument();
        expect(screen.getByText('Account & Security')).toBeInTheDocument();
        expect(screen.getByRole('status', { name: 'Loading timezone' })).toBeInTheDocument();

        fireEvent.click(screen.getByText('AI Integration'));
        expect(screen.getByRole('status', { name: 'Loading Groq key status' })).toBeInTheDocument();
        expect(screen.getByRole('status', { name: 'Loading AI feature routing' })).toBeInTheDocument();

        fireEvent.click(screen.getByText('Mail SMTP Integration'));
        expect(screen.getByRole('status', { name: 'Loading mail sync status' })).toBeInTheDocument();
    });

    it('shows connected Google badge and Set Password label for Google-only accounts', async () => {
        authService.getAuthProviders.mockResolvedValue(['google']);

        render(<SettingsPage />);

        expect(await screen.findByText('Sign-In Methods')).toBeInTheDocument();
        expect(screen.getByText('Google')).toBeInTheDocument();
        expect(screen.queryByText('Email & Password')).not.toBeInTheDocument();
        expect(screen.getAllByText('Set Password').length).toBeGreaterThanOrEqual(2);
    });

    it('shows both Google and Email & Password badges for linked accounts', async () => {
        authService.getAuthProviders.mockResolvedValue(['email', 'google']);

        render(<SettingsPage />);

        expect(await screen.findByText('Google')).toBeInTheDocument();
        expect(screen.getByText('Email & Password')).toBeInTheDocument();
        expect(screen.getByText('Change Password')).toBeInTheDocument();
    });

    it('renders Data Export section in General tab and triggers Word/Excel/vCard downloads', async () => {
        downloadExportFile.mockResolvedValue('JobPilot_Interview_Insights.docx');
        render(<SettingsPage />);

        expect(screen.getByText('Data Export')).toBeInTheDocument();
        expect(screen.getByText('Job Applications')).toBeInTheDocument();
        expect(screen.getByText('Interview Insights')).toBeInTheDocument();
        expect(screen.getByText('Network Edge Contacts')).toBeInTheDocument();
        expect(screen.getByText('Full Workspace Backup')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Word (.docx)' }));
        await waitFor(() => {
            expect(downloadExportFile).toHaveBeenCalledWith(
                '/api/export/interviews?format=docx',
                'JobPilot_Interview_Insights.docx'
            );
        });

        fireEvent.click(screen.getByRole('button', { name: 'Export All (.xlsx)' }));
        await waitFor(() => {
            expect(downloadExportFile).toHaveBeenCalledWith(
                '/api/export/all',
                'JobPilot_Workspace.xlsx'
            );
        });
    });

    it('renders Extensions tab with SnapJob link/shortcuts and About tab with GitHub, Bug Report, Privacy, and Terms', () => {
        render(<SettingsPage />);

        // AI Integration should not show the removed deterministic fit subtitle
        fireEvent.click(screen.getByRole('button', { name: 'AI Integration' }));
        expect(screen.queryByText(/Deterministic fit score always runs/i)).not.toBeInTheDocument();

        // Extensions tab
        fireEvent.click(screen.getByRole('button', { name: 'Extensions' }));
        expect(screen.getByText('SnapJob for Chrome')).toBeInTheDocument();
        expect(screen.getByAltText('SnapJob extension icon')).toHaveAttribute('src', '/snapjob-icon.png');
        const extLink = screen.getByRole('link', { name: /Get SnapJob for Chrome/i });
        expect(extLink).toHaveAttribute(
            'href',
            'https://chromewebstore.google.com/detail/snapjob-%E2%80%94-job-description/denapoknnomfomnehagmhninkdhblaeh'
        );
        expect(extLink.querySelector('svg')).toBeInTheDocument();

        // About tab
        fireEvent.click(screen.getByRole('button', { name: 'About' }));
        expect(screen.getByRole('link', { name: /GitHub Repo/i })).toHaveAttribute('href', 'https://github.com/SagiEv/JobPilot');
        expect(screen.getByRole('link', { name: /Report a Bug/i })).toHaveAttribute('href', 'https://github.com/SagiEv/JobPilot/issues/new');
        expect(screen.getByRole('link', { name: /Read Policy/i })).toHaveAttribute('href', '/privacy.html');
        expect(screen.getByRole('link', { name: /Read Terms/i })).toHaveAttribute('href', '/terms.html');
    });

    it('requires typing exact DELETE in Delete Account modal before calling authService.deleteAccount', async () => {
        authService.deleteAccount.mockResolvedValue({ ok: true });

        render(<SettingsPage />);

        fireEvent.click(screen.getByRole('button', { name: 'Delete Account' }));
        expect(screen.getByRole('dialog', { name: /Delete Account Permanently/i })).toBeInTheDocument();

        const submitBtn = screen.getByRole('button', { name: 'Permanently Delete Account' });
        const input = screen.getByLabelText(/Type DELETE to confirm/i);

        expect(submitBtn).toBeDisabled();

        // Lowercase does not unlock
        fireEvent.change(input, { target: { value: 'delete' } });
        expect(submitBtn).toBeDisabled();

        // Exact DELETE unlocks and submits
        fireEvent.change(input, { target: { value: 'DELETE' } });
        expect(submitBtn).toBeEnabled();

        fireEvent.click(submitBtn);
        await waitFor(() => {
            expect(authService.deleteAccount).toHaveBeenCalledWith('DELETE');
        });
    });

    it('defaults RSS Classification to Disabled with badge & info tooltip and saves provider toggle', async () => {
        const mockSaveAiRouting = vi.fn().mockResolvedValue({});
        useSettings.mockReturnValue({
            settings: {
                timezone: 'UTC',
                groq_token_set: true,
                ai_routing: { cvTailoring: { provider: 'groq' } },
            },
            loading: false,
            saving: false,
            saveAiToken: vi.fn(),
            saveAiRouting: mockSaveAiRouting,
            saveTimezone: vi.fn(),
            saveSmtpSettings: vi.fn(),
        });

        render(<SettingsPage />);
        fireEvent.click(screen.getByText('AI Integration'));

        // Shows Disabled option, muted No AI badge, and accessible (i) info button
        expect(screen.getByText('Disabled')).toBeInTheDocument();
        expect(screen.queryByText('Disabled (No AI)')).not.toBeInTheDocument();
        expect(screen.getByText('No AI')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'How RSS classification works' })).toBeInTheDocument();

        // Selecting Groq enables optional AI for RSS classification
        fireEvent.click(screen.getByText('Disabled'));
        const dropdownOptions = document.querySelectorAll('.custom-select-option');
        const groqOpt = Array.from(dropdownOptions).find((el) => el.textContent.includes('Groq'));
        expect(groqOpt).toBeTruthy();
        fireEvent.click(groqOpt);

        await waitFor(() => {
            expect(mockSaveAiRouting).toHaveBeenCalledWith(
                expect.objectContaining({
                    rssClassification: expect.objectContaining({
                        provider: 'groq',
                        enabled: true,
                    }),
                })
            );
        });
    });

    it('renders the Tutorials & User Guide link in Settings -> About pointing to /tutorials', () => {
        render(<SettingsPage initialMainTab="about" />);

        const link = screen.getByTestId('settings-open-tutorials-link');
        expect(link).toHaveAttribute('href', '/tutorials');
        expect(link).toHaveAttribute('target', '_blank');
        expect(screen.getByText('Tutorials & User Guide')).toBeInTheDocument();
    });

    it('renders Ready-Made Forwarding Filters in Mail tab with prefilled email, copy query, and XML download', async () => {
        const writeText = vi.fn().mockResolvedValue(undefined);
        Object.assign(navigator, { clipboard: { writeText } });
        const createObjectURL = vi.fn().mockReturnValue('blob:mock-xml');
        const revokeObjectURL = vi.fn();
        window.URL.createObjectURL = createObjectURL;
        window.URL.revokeObjectURL = revokeObjectURL;

        useSettings.mockReturnValue({
            settings: {
                timezone: 'UTC',
                smtp_email: 'my.jobs@gmail.com',
            },
            loading: false,
            saving: false,
            saveAiToken: vi.fn(),
            saveAiRouting: vi.fn(),
            saveTimezone: vi.fn(),
            saveSmtpSettings: vi.fn(),
        });

        render(<SettingsPage initialMainTab="mail" />);

        const helper = screen.getByTestId('email-forwarding-filters');
        expect(helper).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: /Ready-Made Forwarding Filters/i }));

        const forwardInput = screen.getByLabelText(/Forward-to Email/i);
        expect(forwardInput).toHaveValue('my.jobs@gmail.com');

        // Copy first filter query
        const copyBtns = screen.getAllByRole('button', { name: 'Copy' });
        expect(copyBtns).toHaveLength(2);
        fireEvent.click(copyBtns[0]);
        await waitFor(() => {
            expect(writeText).toHaveBeenCalledWith(expect.stringContaining('bamboohr.com'));
        });

        // Download personalized XML
        fireEvent.click(screen.getByRole('button', { name: /Download Gmail XML/i }));
        expect(createObjectURL).toHaveBeenCalledTimes(1);
    });
});
