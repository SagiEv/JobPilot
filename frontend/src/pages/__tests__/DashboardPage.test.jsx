import { render, screen, fireEvent, within, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import DashboardPage from '../DashboardPage';
import { AiHealthProvider } from '../../components/AiHealthProvider';
import { useApplications } from '../../hooks/useApplications';
import { useDailyStats } from '../../hooks/useDailyStats';
import { useEvents } from '../../hooks/useEvents';
import { useNotifications } from '../../hooks/useNotifications';
import { useRss } from '../../hooks/useRss';
import { useScrapedJobs } from '../../hooks/useScrapedJobs';
import { useSearch } from '../../hooks/useSearch';
import { useSettings } from '../../hooks/useSettings';
import { useApplicationHistory } from '../../hooks/useApplicationHistory';
import { useInterviews } from '../../hooks/useInterviews';
import { useToast } from '../../components/ToastProvider';
import { useConfirm } from '../../components/ConfirmProvider';

vi.mock('../../hooks/useApplications', () => ({ useApplications: vi.fn() }));
vi.mock('../../hooks/useDailyStats', () => ({ useDailyStats: vi.fn() }));
vi.mock('../../hooks/useEvents', () => ({ useEvents: vi.fn() }));
vi.mock('../../hooks/useNotifications', () => ({ useNotifications: vi.fn() }));
vi.mock('../../hooks/useRss', () => ({ useRss: vi.fn() }));
vi.mock('../../hooks/useScrapedJobs', () => ({ useScrapedJobs: vi.fn() }));
vi.mock('../../hooks/useSearch', () => ({ useSearch: vi.fn() }));
vi.mock('../../hooks/useSettings', () => ({ useSettings: vi.fn() }));
vi.mock('../../hooks/useApplicationHistory', () => ({ useApplicationHistory: vi.fn() }));
vi.mock('../../hooks/useInterviews', () => ({ useInterviews: vi.fn() }));
vi.mock('../../components/ToastProvider', () => ({ useToast: vi.fn() }));
vi.mock('../../components/ConfirmProvider', () => ({ useConfirm: vi.fn() }));
vi.mock('../../components/ProviderBadge', () => ({ default: () => <div /> }));
vi.mock('../../components/RoleFitAnalysis', () => ({ default: () => <div /> }));

const mockApps = [
    { id: 1, COMPANY: 'Stripe', ROLE_ID: 'Backend Engineer', STATUS: 'Interviewing', STAGE: 'Technical Interview', DATE: '2026-06-10', INFO: 'Payments team' },
    { id: 2, COMPANY: 'Linear', ROLE_ID: 'Product Engineer', STATUS: 'Applied', STAGE: '', DATE: '2026-06-08', INFO: 'Issue tracking' }
];

describe('DashboardPage quick application search', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        useApplications.mockReturnValue({
            applications: mockApps,
            loading: false,
            updateApplication: vi.fn(),
            conflict: null,
            handleConflictResolution: vi.fn(),
            dismissedGhostings: {},
            dismissGhosting: vi.fn()
        });
        useDailyStats.mockReturnValue({ data: { appliedToday: 3, rejectedToday: 1 } });
        useEvents.mockReturnValue({ events: [], loading: false, addEvent: vi.fn() });
        useNotifications.mockReturnValue({
            notifications: [],
            isLoading: false,
            markAllRead: vi.fn(),
            markRead: vi.fn(),
            revertNotification: vi.fn(),
            unrevertNotification: vi.fn()
        });
        useRss.mockReturnValue({ feeds: [], jobs: [], feedsLoading: false, jobsLoading: false });
        useScrapedJobs.mockReturnValue({
            scrapedJobs: [],
            loading: false,
            toggleBookmark: vi.fn(),
            markAsSeen: vi.fn(),
            removeJob: vi.fn()
        });
        useSearch.mockReturnValue({
            searchSettings: { targetSites: [], keywords: [] },
            loading: false,
        });
        useSettings.mockReturnValue({ settings: { timezone: 'UTC' } });
        useApplicationHistory.mockReturnValue({ history: [], isLoading: false, addNote: vi.fn() });
        useInterviews.mockReturnValue({ interviews: [] });
        useToast.mockReturnValue({ addToast: vi.fn(), removeToast: vi.fn() });
        useConfirm.mockReturnValue(vi.fn().mockResolvedValue(true));
    });

    it('renders quick search bar flanked by New Contact (left) and New Application (right) between welcome text and daily stats', () => {
        const { container } = render(<DashboardPage />);
        const header = container.querySelector('.dashboard-header');
        expect(header).toBeInTheDocument();
        expect(header.children).toHaveLength(3);
        expect(header.children[0]).toHaveTextContent('Welcome back, Job Hunter!');

        const commandBar = header.children[1];
        expect(commandBar).toHaveClass('dashboard-command-bar');
        expect(commandBar.children).toHaveLength(3);
        expect(commandBar.children[0]).toHaveAttribute('aria-label', 'New Contact');
        expect(commandBar.children[1]).toHaveClass('dashboard-quick-search');
        expect(commandBar.children[2]).toHaveAttribute('aria-label', 'New Application');

        expect(header.children[2]).toHaveTextContent('Applied Today');
        expect(header.children[2]).toHaveTextContent('Rejected Today');

        // Generate Message clearly references Candidate Data and links to it
        const navEvents = [];
        const onNav = (e) => navEvents.push(e.detail);
        window.addEventListener('jobpilot:navigate', onNav);
        try {
            const candidateDataBtn = screen.getByRole('button', { name: 'Candidate Data' });
            expect(candidateDataBtn).toBeInTheDocument();
            fireEvent.click(candidateDataBtn);
            expect(navEvents).toContainEqual({ tab: 'candidate-data' });
        } finally {
            window.removeEventListener('jobpilot:navigate', onNav);
        }
    });

    it('dispatches jobpilot:navigate with openNewModal from desktop buttons and mobile speed-dial FAB', () => {
        const events = [];
        const listener = (e) => events.push(e.detail);
        window.addEventListener('jobpilot:navigate', listener);

        try {
            render(<DashboardPage />);

            fireEvent.click(screen.getByRole('button', { name: 'New Contact' }));
            expect(events[0]).toEqual({ tab: 'network', openNewModal: true });

            fireEvent.click(screen.getByRole('button', { name: 'New Application' }));
            expect(events[1]).toEqual({ tab: 'applications', openNewModal: true });

            // Mobile Speed-Dial FAB expands menu and triggers navigation
            const fabBtn = screen.getByRole('button', { name: 'Quick actions' });
            expect(fabBtn).toHaveAttribute('aria-expanded', 'false');
            fireEvent.click(fabBtn);
            expect(fabBtn).toHaveAttribute('aria-expanded', 'true');

            const menu = screen.getByRole('menu', { name: 'Quick create menu' });
            fireEvent.click(within(menu).getByRole('menuitem', { name: /New Application/i }));
            expect(events[2]).toEqual({ tab: 'applications', openNewModal: true });
            expect(screen.queryByRole('menu', { name: 'Quick create menu' })).not.toBeInTheDocument();

            // Mobile Speed-Dial FAB also opens Quick Message Sender as a modal
            fireEvent.click(fabBtn);
            const menu2 = screen.getByRole('menu', { name: 'Quick create menu' });
            fireEvent.click(within(menu2).getByRole('menuitem', { name: /Quick Message/i }));
            expect(screen.getByRole('dialog', { name: 'Quick Message Sender' })).toBeInTheDocument();
            fireEvent.click(screen.getByRole('button', { name: 'Close quick message sender' }));
            expect(screen.queryByRole('dialog', { name: 'Quick Message Sender' })).not.toBeInTheDocument();
        } finally {
            window.removeEventListener('jobpilot:navigate', listener);
        }
    });

    it('filters applications and opens detail view with Back to Dashboard button', () => {
        render(<DashboardPage />);

        const searchInput = screen.getByLabelText('Quick search applications');
        fireEvent.focus(searchInput);
        fireEvent.change(searchInput, { target: { value: 'Stripe' } });

        expect(screen.getByRole('option', { name: /Stripe/i })).toBeInTheDocument();
        expect(screen.queryByRole('option', { name: /Linear/i })).not.toBeInTheDocument();

        fireEvent.click(screen.getByRole('option', { name: /Stripe/i }));

        // Opened ApplicationDetailPage in-place
        expect(screen.getByText('Back to Dashboard')).toBeInTheDocument();
        expect(screen.getByText('Payments team')).toBeInTheDocument();

        // Return to Dashboard
        fireEvent.click(screen.getByText('Back to Dashboard'));
        expect(screen.getByText('Welcome back, Job Hunter!')).toBeInTheDocument();
    });

    it('renders dashboard layout progressively without full-page PageLoader while loading', () => {
        useApplications.mockReturnValue({
            applications: [],
            loading: true,
            updateApplication: vi.fn(),
            conflict: null,
            handleConflictResolution: vi.fn(),
            dismissedGhostings: {},
            dismissGhosting: vi.fn()
        });
        useEvents.mockReturnValue({ events: [], loading: true, addEvent: vi.fn() });

        render(<DashboardPage />);

        expect(screen.getByText('Welcome back, Job Hunter!')).toBeInTheDocument();
        expect(screen.getByText('Loading interviews…')).toBeInTheDocument();
    });

    it('replaces Get Ready with Fill Insights after scheduled interview time passes on the same day and dispatches auto-linked draft', () => {
        vi.useFakeTimers();
        // Fixed local time: 2026-06-15 14:30
        const fixedNow = new Date(2026, 5, 15, 14, 30, 0);
        vi.setSystemTime(fixedNow);

        const passedToday = new Date(2026, 5, 15, 11, 0, 0).toISOString();
        const upcomingToday = new Date(2026, 5, 15, 17, 0, 0).toISOString();

        useEvents.mockReturnValue({
            events: [
                {
                    id: 50,
                    type: 'interview',
                    title: 'Technical 2',
                    company: 'Stripe',
                    date: passedToday,
                    application_id: 1
                },
                {
                    id: 51,
                    type: 'interview',
                    title: 'HR Screen',
                    company: 'Linear',
                    date: upcomingToday,
                    application_id: 2
                }
            ],
            loading: false,
            addEvent: vi.fn()
        });

        const dispatchSpy = vi.spyOn(window, 'dispatchEvent');
        render(<DashboardPage />);

        const fillBtn = screen.getByRole('button', { name: 'Fill Insights' });
        const readyBtn = screen.getByRole('button', { name: 'Get Ready' });
        expect(fillBtn).toBeInTheDocument();
        expect(readyBtn).toBeInTheDocument();

        fireEvent.click(fillBtn);

        expect(dispatchSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                type: 'jobpilot:navigate',
                detail: {
                    tab: 'interview',
                    newInsightDraft: {
                        application_id: 1,
                        company: 'Stripe',
                        stage: 'Technical 2',
                        date: '2026-06-15'
                    }
                }
            })
        );

        dispatchSpy.mockRestore();
        vi.useRealTimers();
    });

    it('renders loading spinners for daily stats while dailyStats is fetching', () => {
        useDailyStats.mockReturnValue({ data: undefined, isLoading: true });
        useApplications.mockReturnValue({
            applications: [],
            loading: true,
            updateApplication: vi.fn(),
            conflict: null,
            handleConflictResolution: vi.fn(),
            dismissedGhostings: {},
            dismissGhosting: vi.fn()
        });

        const { container } = render(<DashboardPage />);
        const statsCard = container.querySelector('.dashboard-header').children[2];
        expect(within(statsCard).getByRole('status', { name: 'Loading applied today' })).toBeInTheDocument();
        expect(within(statsCard).getByRole('status', { name: 'Loading rejected today' })).toBeInTheDocument();
        expect(statsCard).not.toHaveTextContent('—');
    });

    it('uses align-start top grid class so notifications do not stretch sibling cards', () => {
        const { container } = render(<DashboardPage />);
        expect(container.querySelector('.dashboard-top-grid')).toBeInTheDocument();
    });

    it('shows full untruncated event details and immediate interview actions on hover and click in a portaled popover', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(2026, 5, 10, 9, 0, 0));

        const longTitle = 'Deep Dive System Architecture & Distributed Consensus Round with Principal Engineers';
        const longDetails = 'Bring whiteboard examples of multi-region replication and caching invalidation strategies.';
        const interviewDate = new Date(2026, 5, 18, 15, 0, 0).toISOString();

        useEvents.mockReturnValue({
            events: [
                {
                    id: 77,
                    type: 'interview',
                    title: longTitle,
                    company: 'Stripe',
                    date: interviewDate,
                    details: longDetails,
                    interviewers: ['Dana', 'Eli'],
                    application_id: 1
                }
            ],
            loading: false,
            addEvent: vi.fn()
        });

        const dispatchSpy = vi.spyOn(window, 'dispatchEvent');
        render(<DashboardPage />);

        // Hover day 18 on the calendar — actions appear immediately without a second click
        const dayCell = screen.getByText('18');
        fireEvent.mouseEnter(dayCell.parentElement);

        const popover = screen.getByRole('dialog');

        // Full title and details visible without ellipsis truncation
        const titleEl = within(popover).getByText(longTitle);
        const detailsEl = within(popover).getByText(new RegExp(longDetails));
        expect(titleEl).toBeInTheDocument();
        expect(detailsEl).toBeInTheDocument();
        expect(titleEl).not.toHaveStyle({ textOverflow: 'ellipsis' });
        expect(detailsEl).not.toHaveStyle({ textOverflow: 'ellipsis' });

        // Action buttons are immediately present on hover (no 2 clicks)
        const seeAppBtn = within(popover).getByRole('button', { name: 'See Application Details' });
        const prepareBtn = within(popover).getByRole('button', { name: 'Prepare' });
        expect(seeAppBtn).toBeInTheDocument();
        expect(prepareBtn).toBeInTheDocument();

        // Click See Application Details -> navigates to application detail page
        fireEvent.click(seeAppBtn);
        expect(dispatchSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                type: 'jobpilot:navigate',
                detail: { tab: 'applications', appId: 1 }
            })
        );

        // Re-open by clicking calendar day and click Prepare in one step
        fireEvent.click(dayCell);
        const pinnedPopover = screen.getByRole('dialog');
        fireEvent.click(within(pinnedPopover).getByRole('button', { name: 'Prepare' }));
        expect(dispatchSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                type: 'jobpilot:navigate',
                detail: 'interview'
            })
        );

        dispatchSpy.mockRestore();
        vi.useRealTimers();
    });

    it('renders disabled Generate Message button with setup banner when no AI keys exist, and blocks invalid keys', () => {
        // 1. No AI keys configured
        useSettings.mockReturnValue({
            settings: { timezone: 'UTC', groq_token_set: false },
            loading: false,
            saveAiRouting: vi.fn(),
        });

        const { unmount } = render(
            <AiHealthProvider>
                <DashboardPage />
            </AiHealthProvider>
        );

        const generateBtn = screen.getByRole('button', { name: 'Generate Message' });
        expect(generateBtn).toBeDisabled();
        expect(generateBtn).toHaveClass('btn-ai-blocked');
        expect(screen.queryByRole('button', { name: 'Configure AI Key to Generate' })).not.toBeInTheDocument();
        expect(screen.getByTestId('quick-message-setup-banner')).toBeInTheDocument();
        unmount();

        // 2. Active AI key is known-invalid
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

            render(
                <AiHealthProvider>
                    <DashboardPage />
                </AiHealthProvider>
            );

            const blockedBtn = screen.getByRole('button', { name: 'Generate Message' });
            expect(blockedBtn).toBeDisabled();
            expect(blockedBtn).toHaveClass('btn-ai-blocked', 'btn-ai-blocked--invalid');
            expect(screen.getByRole('button', { name: 'Update Key in Settings' })).toBeInTheDocument();
        } finally {
            window.sessionStorage.clear();
        }
    });

    it('shows Reverted badge after Undo on email_sync, fades out after delay, and removes item permanently', async () => {
        vi.useFakeTimers();
        const revertMock = vi.fn().mockResolvedValue({ previousStatus: 'Applied' });
        useNotifications.mockReturnValue({
            notifications: [
                {
                    id: 42,
                    application_id: 1,
                    type: 'email_sync',
                    title: 'Interview Scheduled: SafeBreach',
                    body: 'Status updated to "Interviewing"',
                    read: false,
                    reverted: false,
                    created_at: new Date().toISOString(),
                },
            ],
            isLoading: false,
            markAllRead: vi.fn(),
            markRead: vi.fn(),
            revertNotification: revertMock,
            unrevertNotification: vi.fn(),
        });

        try {
            const confirmMock = vi.fn().mockResolvedValue(true);
            useConfirm.mockReturnValue(confirmMock);

            const { container } = render(<DashboardPage />);
            expect(screen.getByText('Interview Scheduled: SafeBreach')).toBeInTheDocument();
            expect(screen.getByRole('button', { name: 'View' })).toBeInTheDocument();
            expect(screen.queryByRole('button', { name: /False Alarm/i })).not.toBeInTheDocument();

            await act(async () => {
                fireEvent.click(screen.getByRole('button', { name: /Undo/i }));
                await Promise.resolve();
                await Promise.resolve();
            });

            expect(confirmMock).toHaveBeenCalledTimes(1);
            expect(confirmMock.mock.calls[0][1]).toMatchObject({
                title: 'Undo Status Update?',
                buttons: expect.arrayContaining([
                    expect.objectContaining({ text: 'Revert Status', value: true, style: 'danger' }),
                ]),
            });
            expect(revertMock).toHaveBeenCalledWith(42);
            expect(screen.getByText('✓ Reverted')).toBeInTheDocument();

            // After 3.5s -> enters fading animation class
            act(() => {
                vi.advanceTimersByTime(3500);
            });
            expect(container.querySelector('.dashboard-notif-item--fading')).toBeInTheDocument();

            // After fade completes (+450ms) -> removed from visible list
            act(() => {
                vi.advanceTimersByTime(500);
            });
            expect(screen.queryByText('✓ Reverted')).not.toBeInTheDocument();
        } finally {
            vi.useRealTimers();
        }
    });

    it('cancelling Undo confirmation sends zero revert requests and previews auto-added app deletion cleanly', async () => {
        const revertMock = vi.fn().mockResolvedValue({ action: 'deleted' });
        const confirmMock = vi.fn().mockResolvedValue(false);
        useConfirm.mockReturnValue(confirmMock);
        useNotifications.mockReturnValue({
            notifications: [
                {
                    id: 99,
                    application_id: 635,
                    type: 'email_app_created',
                    title: 'Application Added: New Finance — Junior Software Engineer',
                    body: 'Added with status "Applied" based on email from LinkedIn.',
                    read: false,
                    reverted: false,
                    created_at: new Date().toISOString(),
                    metadata: {
                        company: 'New Finance',
                        role_id: 'Junior Software Engineer',
                    },
                },
            ],
            isLoading: false,
            markAllRead: vi.fn(),
            markRead: vi.fn(),
            revertNotification: revertMock,
            unrevertNotification: vi.fn(),
        });

        render(<DashboardPage />);

        await act(async () => {
            fireEvent.click(screen.getByRole('button', { name: /Undo/i }));
            await Promise.resolve();
        });

        expect(confirmMock).toHaveBeenCalledTimes(1);
        const [previewNode, confirmOpts] = confirmMock.mock.calls[0];
        expect(confirmOpts).toMatchObject({
            title: 'Undo Auto-Added Application?',
            buttons: [
                { text: 'Cancel', value: false, style: 'secondary' },
                { text: 'Remove Application', value: true, style: 'danger' },
            ],
        });

        const { container: previewContainer } = render(previewNode);
        expect(previewContainer).toHaveTextContent('New Finance — Junior Software Engineer');
        expect(previewContainer).toHaveTextContent('Delete this auto-added application from your Applications tracker.');
        expect(revertMock).not.toHaveBeenCalled();
    });

    it('shows search sources setup callout in Role Suggestions when neither sites nor RSS feeds exist and deep-links to Auto Search config', () => {
        const navEvents = [];
        const onNav = (e) => navEvents.push(e.detail);
        window.addEventListener('jobpilot:navigate', onNav);

        try {
            const { rerender } = render(<DashboardPage />);

            const callout = screen.getByTestId('search-sources-setup-callout');
            expect(callout).toHaveTextContent('Job search sources not configured');
            expect(screen.getByRole('button', { name: /Job search sources not configured/i })).toBeInTheDocument();

            fireEvent.click(within(callout).getByRole('button', { name: /Configure Auto Search/i }));
            expect(navEvents).toContainEqual({ tab: 'search', subTab: 'config' });

            // Once a career site is added, the setup callout disappears and neutral empty state shows
            useSearch.mockReturnValue({
                searchSettings: { targetSites: [{ id: 1, name: 'Stripe', url: 'https://stripe.com/jobs', enabled: true }], keywords: [] },
                loading: false,
            });
            rerender(<DashboardPage />);
            expect(screen.queryByTestId('search-sources-setup-callout')).not.toBeInTheDocument();
            expect(screen.getByText('No new jobs found right now.')).toBeInTheDocument();

            // Same when only an RSS feed is configured (0 sites)
            useSearch.mockReturnValue({ searchSettings: { targetSites: [], keywords: [] }, loading: false });
            useRss.mockReturnValue({ feeds: [{ id: 1, url: 'https://alerts.google.com/rss', enabled: true }], jobs: [], feedsLoading: false, jobsLoading: false });
            rerender(<DashboardPage />);
            expect(screen.queryByTestId('search-sources-setup-callout')).not.toBeInTheDocument();
        } finally {
            window.removeEventListener('jobpilot:navigate', onNav);
        }
    });

    it('deduplicates identical RSS and scraped URLs and supports dismissing RSS role suggestions', () => {
        const dismissRssMock = vi.fn();
        const markRssSeenMock = vi.fn();
        useSearch.mockReturnValue({
            searchSettings: { targetSites: [{ id: 1, name: 'Acme', url: 'https://acme.com/jobs', enabled: true }], keywords: [] },
            loading: false,
        });
        useScrapedJobs.mockReturnValue({
            scrapedJobs: [
                { id: 10, title: 'Backend Engineer', company: 'Acme', url: 'https://acme.com/jobs/42', seen: false, dismissed: false, created_at: '2026-06-10T10:00:00Z' },
            ],
            loading: false,
            toggleBookmark: vi.fn(),
            markAsSeen: vi.fn(),
            removeJob: vi.fn(),
        });
        useRss.mockReturnValue({
            feeds: [{ id: 1, url: 'https://alerts.google.com/rss', enabled: true }],
            jobs: [
                // Duplicate URL of scraped job -> should be deduped out
                { id: 100, title: 'Backend Engineer (RSS dup)', company: 'Acme', url: 'https://acme.com/jobs/42/', seen: false, dismissed: false, published_at: '2026-06-10T09:00:00Z' },
                // Already seen RSS job -> should not show
                { id: 101, title: 'Old Seen RSS Role', company: 'Beta', url: 'https://beta.com/jobs/1', seen: true, dismissed: false, published_at: '2026-06-10T08:00:00Z' },
                // Active unique RSS job -> should show with Dismiss & Mark as Seen controls
                { id: 102, title: 'Frontend Architect', company: 'Gamma', url: 'https://gamma.com/jobs/99', seen: false, dismissed: false, published_at: '2026-06-10T11:00:00Z' },
            ],
            feedsLoading: false,
            jobsLoading: false,
            markRssJobSeen: markRssSeenMock,
            dismissRssJob: dismissRssMock,
        });

        render(<DashboardPage />);

        expect(screen.getByText('Backend Engineer')).toBeInTheDocument();
        expect(screen.queryByText('Backend Engineer (RSS dup)')).not.toBeInTheDocument();
        expect(screen.queryByText('Old Seen RSS Role')).not.toBeInTheDocument();
        expect(screen.getByText('Frontend Architect')).toBeInTheDocument();

        const dismissButtons = screen.getAllByRole('button', { name: 'Dismiss suggestion' });
        // Frontend Architect is newest (11:00) so it's first
        fireEvent.click(dismissButtons[0]);
        expect(dismissRssMock).toHaveBeenCalledWith(102);
    });

    it('renders unified Application Added (normalizing legacy Auto-Added) and Suggested notification actions cleanly', async () => {
        const revertMock = vi.fn().mockResolvedValue({ success: true, action: 'deleted', deletedCompany: '4Cast' });
        const dismissSuggestionMock = vi.fn().mockResolvedValue({ success: true });
        useSettings.mockReturnValue({ settings: { timezone: 'UTC', smtp_email: 'user@gmail.com', smtp_enabled: true } });
        useNotifications.mockReturnValue({
            notifications: [
                {
                    id: 701,
                    type: 'email_app_created',
                    title: 'Auto-Added: 4Cast — Full Stack Engineer',
                    body: 'Added with status "Applied" based on email from LinkedIn <jobs-noreply@linkedin.com>.',
                    read: false,
                    application_id: 631,
                    created_at: '2026-12-24T10:00:00Z',
                    metadata: { company: '4Cast', role_id: 'Full Stack Engineer' },
                },
                {
                    id: 702,
                    type: 'email_app_suggestion',
                    title: 'Missing Application? Helfy — Junior AI Full Stack Developer',
                    body: 'Detected an application confirmation from Helfy.',
                    read: false,
                    application_id: null,
                    created_at: '2026-12-24T09:00:00Z',
                    metadata: {
                        suggestion_status: 'pending',
                        company: 'Helfy',
                        role_id: 'Junior AI Full Stack Developer',
                        date: '2026-12-24T09:00:00.000Z',
                        status: 'Applied',
                    },
                },
                {
                    id: 703,
                    type: 'email_app_suggestion',
                    title: 'Missing Application? DismissedCo',
                    read: true,
                    created_at: '2026-12-24T08:00:00Z',
                    metadata: { suggestion_status: 'dismissed', company: 'DismissedCo' },
                },
            ],
            isLoading: false,
            markAllRead: vi.fn(),
            markRead: vi.fn(),
            revertNotification: revertMock,
            unrevertNotification: vi.fn(),
            dismissSuggestion: dismissSuggestionMock,
        });

        const navEvents = [];
        const onNav = (e) => navEvents.push(e.detail);
        window.addEventListener('jobpilot:navigate', onNav);
        try {
            render(<DashboardPage />);

            expect(screen.queryByText('Auto-Added')).not.toBeInTheDocument();
            expect(screen.getByText('Application Added: 4Cast — Full Stack Engineer')).toBeInTheDocument();
            expect(screen.getByText('Suggested')).toBeInTheDocument();
            expect(screen.queryByText(/DismissedCo/)).not.toBeInTheDocument();

            fireEvent.click(screen.getByRole('button', { name: 'View' }));
            expect(navEvents).toContainEqual({ tab: 'applications', appId: 631 });

            fireEvent.click(screen.getByRole('button', { name: 'Add Application' }));
            expect(navEvents).toContainEqual(expect.objectContaining({
                tab: 'applications',
                openNewModal: true,
                newAppDraft: expect.objectContaining({
                    company: 'Helfy',
                    role_id: 'Junior AI Full Stack Developer',
                    sourceNotificationId: 702,
                }),
            }));

            await act(async () => {
                fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
            });
            expect(dismissSuggestionMock).toHaveBeenCalledWith(702);

            await act(async () => {
                fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
                await Promise.resolve();
            });
            expect(revertMock).toHaveBeenCalledWith(701);
        } finally {
            window.removeEventListener('jobpilot:navigate', onNav);
        }
    });

    it('shows Link to Application for unlinked calendar interviews and links via modal', async () => {
        const mockUpdateEvent = vi.fn().mockResolvedValue({ id: 404, application_id: 1 });
        const today = new Date();
        const dayNum = today.getDate();
        const todayIso = new Date(Date.UTC(today.getFullYear(), today.getMonth(), dayNum, 10, 0, 0)).toISOString();

        useEvents.mockReturnValue({
            events: [
                {
                    id: 404,
                    type: 'interview',
                    title: 'Intro with Hiring Manager',
                    company: 'Stripe',
                    date: todayIso,
                    application_id: null,
                    status: 'scheduled',
                },
            ],
            loading: false,
            addEvent: vi.fn(),
            updateEvent: mockUpdateEvent,
            deleteEvent: vi.fn(),
        });

        render(
            <AiHealthProvider>
                <DashboardPage />
            </AiHealthProvider>
        );

        const calendarCard = screen.getByText('Upcoming Events').closest('.dashboard-calendar-card');
        const dayCell = within(calendarCard).getByText(String(dayNum));
        fireEvent.mouseEnter(dayCell.parentElement);

        const popover = screen.getByRole('dialog');
        const linkBtn = within(popover).getByRole('button', { name: 'Link to Application' });
        expect(within(popover).queryByRole('button', { name: 'See Application Details' })).not.toBeInTheDocument();

        fireEvent.click(linkBtn);

        const linkModal = screen.getByRole('dialog', { name: 'Link Interview to Application' });
        // Suggested match chip appears for Stripe
        fireEvent.click(within(linkModal).getByRole('button', { name: /Stripe — Backend Engineer/i }));

        await act(async () => {
            fireEvent.click(within(linkModal).getByRole('button', { name: 'Link to Application' }));
        });

        expect(mockUpdateEvent).toHaveBeenCalledWith(404, { application_id: 1 });
    });
});
