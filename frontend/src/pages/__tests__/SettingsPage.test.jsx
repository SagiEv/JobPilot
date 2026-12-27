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

        // On desktop, opens in a modal dialog rather than expanding inline down the page
        expect(screen.getByRole('dialog', { name: /Ready-Made Forwarding Filters/i })).toBeInTheDocument();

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

    it('defaults Include Hebrew recruiter keywords based on timezone (checked for Israel, unchecked for non-Israel)', () => {
        useSettings.mockReturnValue({
            settings: { timezone: 'Asia/Jerusalem', smtp_email: 'il.jobs@gmail.com' },
            loading: false,
            saving: false,
            saveAiToken: vi.fn(),
            saveAiRouting: vi.fn(),
            saveTimezone: vi.fn(),
            saveSmtpSettings: vi.fn(),
        });

        const { unmount } = render(<SettingsPage initialMainTab="mail" />);
        fireEvent.click(screen.getByRole('button', { name: /Ready-Made Forwarding Filters/i }));
        expect(screen.getByLabelText(/Include Hebrew recruiter keywords/i)).toBeChecked();
        unmount();

        useSettings.mockReturnValue({
            settings: { timezone: 'America/New_York', smtp_email: 'us.jobs@gmail.com' },
            loading: false,
            saving: false,
            saveAiToken: vi.fn(),
            saveAiRouting: vi.fn(),
            saveTimezone: vi.fn(),
            saveSmtpSettings: vi.fn(),
        });

        render(<SettingsPage initialMainTab="mail" />);
        fireEvent.click(screen.getByRole('button', { name: /Ready-Made Forwarding Filters/i }));
        expect(screen.getByLabelText(/Include Hebrew recruiter keywords/i)).not.toBeChecked();
    });

    it('validates invalid SMTP email and port before saving mail settings', () => {
        const mockSaveSmtp = vi.fn();
        useSettings.mockReturnValue({
            settings: { timezone: 'UTC', smtp_email: 'user@gmail.com', smtp_host: 'imap.gmail.com', smtp_port: 993 },
            loading: false,
            saving: false,
            saveAiToken: vi.fn(),
            saveAiRouting: vi.fn(),
            saveTimezone: vi.fn(),
            saveSmtpSettings: mockSaveSmtp,
            setTestResult: vi.fn(),
        });

        render(<SettingsPage initialMainTab="mail" />);
        fireEvent.change(screen.getByLabelText('Email Address'), { target: { value: 'not-an-email' } });
        fireEvent.change(screen.getByLabelText('Port'), { target: { value: '99999' } });
        fireEvent.click(screen.getByRole('button', { name: 'Save Settings' }));

        expect(mockSaveSmtp).not.toHaveBeenCalled();
        expect(screen.getByText(/Email Address must be a valid email address/i)).toBeInTheDocument();
        expect(screen.getByText(/Port must be a number between 1 and 65535/i)).toBeInTheDocument();
    });

    it('renders "Unmatched" instead of "0%" for unmatched email logs and percentage for matched logs', async () => {
        const mockGetEmailLogs = vi.fn().mockResolvedValue([
            {
                id: 'log-1',
                application_id: 101,
                from_address: 'LinkedIn <jobs-noreply@linkedin.com>',
                subject: 'Your application to Software Engineer at Twine Security',
                received_at: '2026-12-25T10:00:00Z',
                matched_company: 'Twine Security',
                matched_role: 'Software Engineer',
                classified_status: 'Rejected',
                confidence_score: 1,
            },
            {
                id: 'log-2',
                application_id: null,
                from_address: 'ServiceNow <noreply@careers.servicenow.com>',
                subject: 'ServiceNow - Thank you for your application',
                received_at: '2026-12-26T10:00:00Z',
                matched_company: null,
                matched_role: null,
                classified_status: 'Applied',
                confidence_score: 0,
            },
        ]);

        useSettings.mockReturnValue({
            settings: {
                timezone: 'UTC',
                smtp_enabled: true,
                smtp_email: 'user@gmail.com',
                smtp_password_set: true,
                smtp_host: 'imap.gmail.com',
                smtp_port: 993,
            },
            loading: false,
            saving: false,
            saveAiToken: vi.fn(),
            saveAiRouting: vi.fn(),
            saveTimezone: vi.fn(),
            saveSmtpSettings: vi.fn(),
            getEmailLogs: mockGetEmailLogs,
        });

        render(<SettingsPage initialMainTab="mail" />);
        fireEvent.click(screen.getByRole('button', { name: /View Email Logs/i }));

        await waitFor(() => {
            expect(mockGetEmailLogs).toHaveBeenCalledTimes(1);
        });

        expect(await screen.findByText('100%')).toBeInTheDocument();
        expect(screen.getByText('Unmatched')).toBeInTheDocument();
        expect(screen.queryByText('0%')).not.toBeInTheDocument();
    });
});
