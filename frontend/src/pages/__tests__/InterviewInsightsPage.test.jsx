import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import InterviewInsightsPage from '../InterviewInsightsPage';
import { AiHealthProvider } from '../../components/AiHealthProvider';
import { useInterviews } from '../../hooks/useInterviews';
import { useApplications } from '../../hooks/useApplications';
import { useSettings } from '../../hooks/useSettings';
import { useToast } from '../../components/ToastProvider';
import { useConfirm } from '../../components/ConfirmProvider';

vi.mock('../../hooks/useInterviews', () => ({ useInterviews: vi.fn() }));
vi.mock('../../hooks/useApplications', () => ({ useApplications: vi.fn() }));
vi.mock('../../hooks/useSettings', () => ({ useSettings: vi.fn() }));
vi.mock('../../components/ToastProvider', () => ({ useToast: vi.fn() }));
vi.mock('../../components/ConfirmProvider', () => ({ useConfirm: vi.fn() }));
vi.mock('../../components/ProviderBadge', () => ({ default: () => <div data-testid="provider-badge" /> }));

const mockApps = [
    { id: 101, COMPANY: 'Stripe', ROLE_ID: 'Backend Engineer', STATUS: 'Interviewing' },
    { id: 102, COMPANY: 'Figma', ROLE_ID: 'Frontend Engineer', STATUS: 'Applied' }
];

const mockInterviews = [
    {
        id: 1,
        company: 'Stripe',
        date: '2026-06-01',
        keep: ['Strong system design'],
        improve: ['Speak slower'],
        application_id: 101
    }
];

describe('InterviewInsightsPage application linking', () => {
    const mockAddInterview = vi.fn();
    const mockUpdateInterview = vi.fn();
    const mockDeleteInterview = vi.fn();

    beforeEach(() => {
        vi.clearAllMocks();
        useApplications.mockReturnValue({ applications: mockApps });
        useSettings.mockReturnValue({ settings: { timezone: 'UTC' } });
        useInterviews.mockReturnValue({
            interviews: mockInterviews,
            loading: false,
            addInterview: mockAddInterview,
            updateInterview: mockUpdateInterview,
            deleteInterview: mockDeleteInterview,
            aiReports: [],
            loadingReports: false,
            generateAiReport: vi.fn(),
            isGeneratingReport: false
        });
        useToast.mockReturnValue({ addToast: vi.fn() });
        useConfirm.mockReturnValue(vi.fn().mockResolvedValue(true));
    });

    it('shows linked application chip on insight card and navigates when clicked', () => {
        const dispatchSpy = vi.spyOn(window, 'dispatchEvent');
        render(<InterviewInsightsPage />);

        const chip = screen.getByText('Stripe — Backend Engineer');
        expect(chip).toBeInTheDocument();

        fireEvent.click(chip);
        expect(dispatchSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                type: 'jobpilot:navigate',
                detail: { tab: 'applications', appId: 101 }
            })
        );
        dispatchSpy.mockRestore();
    });

    it('links an application when creating a new insight and auto-fills company', () => {
        render(<InterviewInsightsPage />);

        fireEvent.click(screen.getByText('+ Add Insights'));

        const appInput = screen.getByLabelText('Link to Application (Optional)');
        fireEvent.focus(appInput);
        fireEvent.change(appInput, { target: { value: 'Figma' } });

        fireEvent.click(screen.getByRole('option', { name: /Figma/i }));

        // Company auto-filled
        expect(screen.getByPlaceholderText('e.g. Google')).toHaveValue('Figma');

        // Fill date in Israel DD/MM/YYYY format and a valid Keep point, then submit
        const dateInput = screen.getByLabelText('Date');
        fireEvent.change(dateInput, { target: { value: '10/06/2026' } });
        fireEvent.change(screen.getByPlaceholderText(/Handled the technical questions/i), {
            target: { value: 'Explained architecture trade-offs clearly' }
        });

        fireEvent.click(screen.getByText('Save Insights'));

        expect(mockAddInterview).toHaveBeenCalledWith(
            expect.objectContaining({
                company: 'Figma',
                date: '2026-06-10',
                application_id: 102,
                keep: 'Explained architecture trade-offs clearly'
            })
        );
    });

    it('pre-populates linked application on edit and allows unlinking', () => {
        render(<InterviewInsightsPage />);

        fireEvent.click(screen.getByText('Edit'));

        expect(screen.getByLabelText('Unlink application')).toBeInTheDocument();
        fireEvent.click(screen.getByLabelText('Unlink application'));

        fireEvent.click(screen.getByText('Update Insights'));

        expect(mockUpdateInterview).toHaveBeenCalledWith(
            1,
            expect.objectContaining({
                company: 'Stripe',
                application_id: null
            })
        );
    });

    it('highlights target insight card and consumes initialInsightId', () => {
        const onConsumed = vi.fn();
        const { container } = render(
            <InterviewInsightsPage initialInsightId={1} onInitialInsightConsumed={onConsumed} />
        );

        expect(onConsumed).toHaveBeenCalledTimes(1);
        const card = container.querySelector('#insight-card-1');
        expect(card).toHaveClass('insight-card--highlighted');
    });

    it('saves stage and pass/fail decision when creating an insight', () => {
        render(<InterviewInsightsPage />);

        fireEvent.click(screen.getByText('+ Add Insights'));
        fireEvent.change(screen.getByLabelText('Company Name'), { target: { value: 'Datadog' } });
        fireEvent.change(screen.getByLabelText('Interview Round / Stage'), { target: { value: 'Technical 2' } });
        fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-06-15' } });
        fireEvent.change(screen.getByPlaceholderText(/Handled the technical questions/i), {
            target: { value: 'Strong distributed systems answers' }
        });
        fireEvent.click(screen.getByRole('button', { name: /Passed/i, pressed: false }));
        fireEvent.click(screen.getByText('Save Insights'));

        expect(mockAddInterview).toHaveBeenCalledWith(
            expect.objectContaining({
                company: 'Datadog',
                stage: 'Technical 2',
                date: '2026-06-15',
                decision: 'passed',
                keep: 'Strong distributed systems answers'
            })
        );
    });

    it('blocks saving an insight with whitespace company, empty keep/improve, or single-char points', () => {
        render(<InterviewInsightsPage />);

        fireEvent.click(screen.getByText('+ Add Insights'));
        fireEvent.change(screen.getByLabelText('Company Name'), { target: { value: '   ' } });
        fireEvent.click(screen.getByText('Save Insights'));
        expect(mockAddInterview).not.toHaveBeenCalled();
        expect(screen.getByText(/Company Name is required/i)).toBeInTheDocument();

        fireEvent.change(screen.getByLabelText('Company Name'), { target: { value: 'Datadog' } });
        fireEvent.click(screen.getByText('Save Insights'));
        expect(mockAddInterview).not.toHaveBeenCalled();
        expect(screen.getByText(/at least one point/i)).toBeInTheDocument();

        fireEvent.change(screen.getByPlaceholderText(/Handled the technical questions/i), { target: { value: 'a' } });
        fireEvent.click(screen.getByText('Save Insights'));
        expect(mockAddInterview).not.toHaveBeenCalled();
        expect(screen.getByRole('alert')).toHaveTextContent(/at least 3 characters/i);
    });

    it('allows quick-setting decision on a pending round without opening the modal', () => {
        render(<InterviewInsightsPage />);

        fireEvent.click(screen.getByLabelText('Mark as Failed'));
        expect(mockUpdateInterview).toHaveBeenCalledWith(1, { decision: 'failed' });
    });

    it('groups multiple rounds for the same application into one card with round tabs and + Add Round', () => {
        useInterviews.mockReturnValue({
            interviews: [
                {
                    id: 10,
                    company: 'Stripe',
                    stage: 'HR Screen',
                    date: '2026-06-01',
                    decision: 'passed',
                    keep: ['Clear intro'],
                    improve: [],
                    application_id: 101
                },
                {
                    id: 11,
                    company: 'Stripe',
                    stage: 'Technical',
                    date: '2026-06-05',
                    decision: 'passed',
                    keep: ['Clean algorithms'],
                    improve: ['Check edge cases'],
                    application_id: 101
                },
                {
                    id: 12,
                    company: 'Stripe',
                    stage: 'Technical 2',
                    date: '2026-06-10',
                    decision: 'failed',
                    keep: ['Good questions'],
                    improve: ['Distributed locking depth'],
                    application_id: 101
                }
            ],
            loading: false,
            addInterview: mockAddInterview,
            updateInterview: mockUpdateInterview,
            deleteInterview: mockDeleteInterview,
            aiReports: [],
            loadingReports: false,
            generateAiReport: vi.fn(),
            isGeneratingReport: false
        });

        const { container } = render(<InterviewInsightsPage />);

        // Grouped into a single card for Stripe (application_id 101)
        expect(container.querySelectorAll('.insight-card')).toHaveLength(1);
        expect(screen.getByText('3 Rounds')).toBeInTheDocument();

        // Defaults to latest round (Technical 2)
        expect(screen.getByText('Distributed locking depth')).toBeInTheDocument();
        expect(screen.queryByText('Clear intro')).not.toBeInTheDocument();

        // Switch to HR Screen tab
        fireEvent.click(screen.getByRole('tab', { name: /HR Screen/i }));
        expect(screen.getByText('Clear intro')).toBeInTheDocument();
        expect(screen.queryByText('Distributed locking depth')).not.toBeInTheDocument();

        // Switch to All Rounds tab to see all rounds stacked
        fireEvent.click(screen.getByRole('tab', { name: 'All Rounds' }));
        expect(screen.getByText('Clear intro')).toBeInTheDocument();
        expect(screen.getByText('Clean algorithms')).toBeInTheDocument();
        expect(screen.getByText('Distributed locking depth')).toBeInTheDocument();

        // Click + Add Round opens modal pre-linked to Stripe application 101
        fireEvent.click(screen.getByText('+ Add Round'));
        expect(screen.getByText('New Interview Insight')).toBeInTheDocument();
        expect(screen.getByLabelText('Company Name')).toHaveValue('Stripe');
        expect(screen.getByLabelText('Unlink application')).toBeInTheDocument();
    });

    it('filters insights by decision outcome', () => {
        useInterviews.mockReturnValue({
            interviews: [
                { id: 1, company: 'Stripe', stage: 'HR', date: '2026-06-01', decision: 'passed', keep: ['Good'], improve: [], application_id: 101 },
                { id: 2, company: 'Figma', stage: 'Tech', date: '2026-06-02', decision: 'failed', keep: [], improve: ['Missed edge case'], application_id: 102 }
            ],
            loading: false,
            addInterview: mockAddInterview,
            updateInterview: mockUpdateInterview,
            deleteInterview: mockDeleteInterview,
            aiReports: [],
            loadingReports: false,
            generateAiReport: vi.fn(),
            isGeneratingReport: false
        });

        render(<InterviewInsightsPage />);

        const filterGroup = screen.getByRole('group', { name: 'Filter by decision' });
        fireEvent.click(filterGroup.querySelectorAll('button')[2]); // Failed

        expect(screen.getByText('Missed edge case')).toBeInTheDocument();
        expect(screen.queryByText('Good')).not.toBeInTheDocument();
    });

    it('auto-opens New Insight modal pre-linked to application when initialNewInsightDraft is provided', () => {
        const onDraftConsumed = vi.fn();
        render(
            <InterviewInsightsPage
                initialNewInsightDraft={{
                    application_id: 101,
                    company: 'Stripe',
                    stage: 'System Design',
                    date: '2026-06-20'
                }}
                onInitialNewInsightDraftConsumed={onDraftConsumed}
            />
        );

        expect(onDraftConsumed).toHaveBeenCalledTimes(1);
        expect(screen.getByText('New Interview Insight')).toBeInTheDocument();
        expect(screen.getByLabelText('Company Name')).toHaveValue('Stripe');
        expect(screen.getByLabelText('Interview Round / Stage')).toHaveValue('System Design');
        expect(screen.getByLabelText('Date')).toHaveValue('20/06/2026');
        expect(screen.getByLabelText('Unlink application')).toBeInTheDocument();
    });

    it('opens AI Insights Analysis modal, switches reports, applies RTL direction, and triggers new analysis', () => {
        const mockGenerateAiReport = vi.fn();
        useSettings.mockReturnValue({ settings: { timezone: 'UTC', groq_token_set: true }, loading: false });
        useInterviews.mockReturnValue({
            interviews: mockInterviews,
            loading: false,
            addInterview: mockAddInterview,
            updateInterview: mockUpdateInterview,
            deleteInterview: mockDeleteInterview,
            aiReports: [
                {
                    id: 2,
                    created_at: '2026-08-29T11:13:07.000Z',
                    overall_trends: 'המועמד מפגין אישיות חיובית',
                    keep_report: ['תקשורת ברורה'],
                    improve_report: ['להאט קצב תחת לחץ']
                },
                {
                    id: 1,
                    created_at: '2026-07-01T09:00:00.000Z',
                    overall_trends: 'Strong technical fundamentals',
                    keep_report: ['Clean architecture answers'],
                    improve_report: ['Deepen testing examples']
                }
            ],
            loadingReports: false,
            generateAiReport: mockGenerateAiReport,
            isGeneratingReport: false
        });

        render(<InterviewInsightsPage />);

        fireEvent.click(screen.getByText('AI Insights'));
        expect(screen.getByText('AI Insights Analysis')).toBeInTheDocument();

        const rtlTrends = screen.getByText('המועמד מפגין אישיות חיובית');
        expect(rtlTrends).toHaveAttribute('dir', 'rtl');
        expect(screen.getByText('תקשורת ברורה')).toBeInTheDocument();
        expect(screen.getByText('להאט קצב תחת לחץ')).toBeInTheDocument();

        // Switch to older report via report tab
        fireEvent.click(screen.getByRole('tab', { name: /Report #1/i }));
        const ltrTrends = screen.getByText('Strong technical fundamentals');
        expect(ltrTrends).toHaveAttribute('dir', 'ltr');
        expect(screen.getByText('Clean architecture answers')).toBeInTheDocument();

        // Trigger new analysis
        fireEvent.click(screen.getByText('+ New Analysis'));
        expect(mockGenerateAiReport).toHaveBeenCalledTimes(1);
    });

    it('locks AI Insights button when no AI key is configured and no reports exist', () => {
        const mockAddToast = vi.fn();
        useToast.mockReturnValue({ addToast: mockAddToast });
        useSettings.mockReturnValue({ settings: { timezone: 'UTC' }, loading: false });

        render(<InterviewInsightsPage />);

        const aiBtn = screen.getByRole('button', { name: /AI Insights/i });
        expect(aiBtn).toHaveAttribute('aria-disabled', 'true');
        fireEvent.click(aiBtn);
        expect(screen.queryByText('AI Insights Analysis')).not.toBeInTheDocument();
        expect(mockAddToast).toHaveBeenCalledWith(
            expect.stringMatching(/Configure an AI API key/i),
            'warn',
            null,
            'interview-ai-setup-required',
            expect.objectContaining({ actionLabel: 'Open Settings' })
        );
    });

    it('disables + New Analysis when active provider key is known-invalid', () => {
        const mockGenerateAiReport = vi.fn();
        window.sessionStorage.setItem(
            'jobpilot_ai_health_v1',
            JSON.stringify({
                groq: {
                    status: 'invalid',
                    code: 'INVALID_API_KEY',
                    message: 'Your Groq API key appears invalid or revoked.',
                    updatedAt: Date.now(),
                    retryUntil: null,
                },
            })
        );
        try {
            useSettings.mockReturnValue({
                settings: { timezone: 'UTC', groq_token_set: true },
                loading: false,
                saveAiRouting: vi.fn(),
            });
            useInterviews.mockReturnValue({
                interviews: mockInterviews,
                loading: false,
                addInterview: mockAddInterview,
                updateInterview: mockUpdateInterview,
                deleteInterview: mockDeleteInterview,
                aiReports: [
                    {
                        id: 1,
                        created_at: '2026-07-01T09:00:00.000Z',
                        overall_trends: 'Strong technical fundamentals',
                        keep_report: ['Clean architecture'],
                        improve_report: ['Testing depth'],
                    },
                ],
                loadingReports: false,
                generateAiReport: mockGenerateAiReport,
                isGeneratingReport: false,
            });

            render(
                <AiHealthProvider>
                    <InterviewInsightsPage />
                </AiHealthProvider>
            );

            fireEvent.click(screen.getByText('AI Insights'));
            const newAnalysisBtn = screen.getByRole('button', { name: '+ New Analysis' });
            expect(newAnalysisBtn).toBeDisabled();
            expect(newAnalysisBtn).toHaveClass('btn-ai-blocked', 'btn-ai-blocked--invalid');
            fireEvent.click(newAnalysisBtn);
            expect(mockGenerateAiReport).not.toHaveBeenCalled();
        } finally {
            window.sessionStorage.clear();
        }
    });

    it('renders page header, filter controls, and inline loader while interviews are loading', () => {
        useInterviews.mockReturnValue({
            interviews: [],
            loading: true,
            addInterview: mockAddInterview,
            updateInterview: mockUpdateInterview,
            deleteInterview: mockDeleteInterview,
            aiReports: [],
            loadingReports: true,
            generateAiReport: vi.fn(),
            isGeneratingReport: false
        });

        render(<InterviewInsightsPage />);

        expect(screen.getByText('Interview Insights')).toBeInTheDocument();
        expect(screen.getByText('AI Insights')).toBeInTheDocument();
        expect(screen.getByRole('status', { name: 'Loading interview insights' })).toBeInTheDocument();
        expect(screen.queryByText(/No interview insights found/i)).not.toBeInTheDocument();
    });

    it('opens Flashcards in a portaled overlay with persistent header counter and visible Close button', () => {
        render(<InterviewInsightsPage />);

        fireEvent.click(screen.getByRole('button', { name: 'Flashcards' }));
        const dialog = screen.getByRole('dialog', { name: 'Interview Insights Flashcards' });
        expect(dialog).toBeInTheDocument();
        expect(screen.getByText(/Flashcards \(1 \/ 2\)/i)).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Next flashcard' }));
        expect(screen.getByText(/Flashcards \(2 \/ 2\)/i)).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Close flashcards' }));
        expect(screen.queryByRole('dialog', { name: 'Interview Insights Flashcards' })).not.toBeInTheDocument();
    });

    it('filters companies via the quick search bar and resets when cleared', () => {
        useInterviews.mockReturnValue({
            interviews: [
                { id: 1, company: 'Stripe', stage: 'System Design', date: '2026-06-05', decision: 'passed', keep: ['Clear diagrams'], improve: [], application_id: 101 },
                { id: 2, company: 'Figma', stage: 'HR Screen', date: '2026-06-01', decision: 'pending', keep: ['Great energy'], improve: ['Ask about roadmap'], application_id: 102 }
            ],
            loading: false,
            addInterview: mockAddInterview,
            updateInterview: mockUpdateInterview,
            deleteInterview: mockDeleteInterview,
            aiReports: [],
            loadingReports: false,
            generateAiReport: vi.fn(),
            isGeneratingReport: false
        });

        render(<InterviewInsightsPage />);

        const searchInput = screen.getByLabelText('Search interview insights');
        fireEvent.change(searchInput, { target: { value: 'Figma' } });

        expect(screen.getByText('Showing 1 of 2')).toBeInTheDocument();
        expect(screen.getByText('Great energy')).toBeInTheDocument();
        expect(screen.queryByText('Clear diagrams')).not.toBeInTheDocument();

        // Non-matching query shows empty state with Reset filters button
        fireEvent.change(searchInput, { target: { value: 'NonExistentCo' } });
        expect(screen.getByText('No matching interview insights')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Reset filters' }));
        expect(searchInput).toHaveValue('');
        expect(screen.getByText('2 companies')).toBeInTheDocument();
    });

    it('switches active interview dossier from the company directory rail and concatenates all Keep/Improve points across interviews', () => {
        useInterviews.mockReturnValue({
            interviews: [
                { id: 1, company: 'Stripe', stage: 'Technical', date: '2026-06-05', decision: 'passed', keep: ['Strong SQL'], improve: ['Check indexes'], application_id: 101 },
                { id: 2, company: 'Figma', stage: 'HR Screen', date: '2026-06-01', decision: 'failed', keep: ['Good intro'], improve: ['Clarify role scope'], application_id: 102 }
            ],
            loading: false,
            addInterview: mockAddInterview,
            updateInterview: mockUpdateInterview,
            deleteInterview: mockDeleteInterview,
            aiReports: [],
            loadingReports: false,
            generateAiReport: vi.fn(),
            isGeneratingReport: false
        });

        render(<InterviewInsightsPage />);

        // Newest (Stripe) is selected by default
        expect(screen.getByText('Strong SQL')).toBeInTheDocument();
        expect(screen.queryByText('Clarify role scope')).not.toBeInTheDocument();

        // Click Figma in the left directory rail
        const figmaRailBtn = screen.getByRole('button', { name: /Figma/i });
        fireEvent.click(figmaRailBtn);
        expect(screen.getByText('Clarify role scope')).toBeInTheDocument();
        expect(screen.queryByText('Strong SQL')).not.toBeInTheDocument();

        // Switch to Keep — shows concatenated Keep points from ALL matching interviews
        const viewGroup = screen.getByRole('group', { name: 'Filter detail view' });
        fireEvent.click(viewGroup.querySelectorAll('button')[1]); // Keep
        expect(screen.getByText('All Keep Doing')).toBeInTheDocument();
        expect(screen.getByText('Strong SQL')).toBeInTheDocument();
        expect(screen.getByText('Good intro')).toBeInTheDocument();
        expect(screen.queryByText('Clarify role scope')).not.toBeInTheDocument();
        expect(screen.queryByText('Check indexes')).not.toBeInTheDocument();

        // Switch to Improve — shows concatenated Improve points from ALL matching interviews
        fireEvent.click(viewGroup.querySelectorAll('button')[2]); // Improve
        expect(screen.getByText('All To Improve')).toBeInTheDocument();
        expect(screen.getByText('Check indexes')).toBeInTheDocument();
        expect(screen.getByText('Clarify role scope')).toBeInTheDocument();
        expect(screen.queryByText('Strong SQL')).not.toBeInTheDocument();

        // Clicking an inline company divider jumps straight to that interview dossier in All mode
        fireEvent.click(screen.getByRole('button', { name: /Figma/i }));
        expect(screen.getByRole('heading', { name: 'Figma' })).toBeInTheDocument();
        expect(screen.getByText('Good intro')).toBeInTheDocument();
        expect(screen.getByText('Clarify role scope')).toBeInTheDocument();
    });

    it('supports mobile 1-tap prev/next company stepping and slide-up Companies & Filters drawer', () => {
        useInterviews.mockReturnValue({
            interviews: [
                { id: 1, company: 'Stripe', stage: 'Technical', date: '2026-06-05', decision: 'passed', keep: ['Strong SQL'], improve: [], application_id: 101 },
                { id: 2, company: 'Figma', stage: 'HR Screen', date: '2026-06-01', decision: 'failed', keep: [], improve: ['Clarify role scope'], application_id: 102 }
            ],
            loading: false,
            addInterview: mockAddInterview,
            updateInterview: mockUpdateInterview,
            deleteInterview: mockDeleteInterview,
            aiReports: [],
            loadingReports: false,
            generateAiReport: vi.fn(),
            isGeneratingReport: false
        });

        render(<InterviewInsightsPage />);

        // Starts on Stripe (newest); Previous is disabled, Next steps to Figma
        const prevBtn = screen.getByRole('button', { name: 'Previous company' });
        const nextBtn = screen.getByRole('button', { name: 'Next company' });
        expect(prevBtn).toBeDisabled();
        expect(nextBtn).toBeEnabled();

        fireEvent.click(nextBtn);
        expect(screen.getByText('Clarify role scope')).toBeInTheDocument();
        expect(prevBtn).toBeEnabled();
        expect(nextBtn).toBeDisabled();

        // Open mobile slide-over drawer, filter by outcome, search for Stripe, and pick it
        fireEvent.click(screen.getByRole('button', { name: 'Switch company' }));
        const drawer = screen.getByRole('dialog', { name: 'Interviews and filters' });
        expect(drawer).toBeInTheDocument();

        const outcomeSelect = screen.getByLabelText('Filter outcome in drawer');
        fireEvent.change(outcomeSelect, { target: { value: 'passed' } });

        const drawerSearch = screen.getByLabelText('Search companies');
        fireEvent.change(drawerSearch, { target: { value: 'Stripe' } });

        const stripeItem = drawer.querySelector('.insights-drawer-item');
        fireEvent.click(stripeItem);

        expect(screen.queryByRole('dialog', { name: 'Interviews and filters' })).not.toBeInTheDocument();
        expect(screen.getByText('Strong SQL')).toBeInTheDocument();
    });
});
