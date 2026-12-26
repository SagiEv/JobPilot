import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import SearchPage from '../SearchPage';
import { useSearch, prepareTagsAddition } from '../../hooks/useSearch';
import { useRss } from '../../hooks/useRss';
import { useScrapedJobs } from '../../hooks/useScrapedJobs';
import { useContacts } from '../../hooks/useContacts';
import { useSettings } from '../../hooks/useSettings';
import { useToast } from '../../components/ToastProvider';
import { useConfirm } from '../../components/ConfirmProvider';

vi.mock('../../hooks/useSearch', async (importOriginal) => {
    const actual = await importOriginal();
    return {
        ...actual,
        useSearch: vi.fn(),
    };
});
vi.mock('../../hooks/useRss', () => ({ useRss: vi.fn() }));
vi.mock('../../hooks/useScrapedJobs', () => ({ useScrapedJobs: vi.fn() }));
vi.mock('../../hooks/useContacts', () => ({ useContacts: vi.fn() }));
vi.mock('../../hooks/useSettings', () => ({ useSettings: vi.fn() }));
vi.mock('../../components/ToastProvider', () => ({ useToast: vi.fn() }));
vi.mock('../../components/ConfirmProvider', () => ({ useConfirm: vi.fn() }));

const mockJobs = [
    { id: 1, title: 'Junior Full-Stack Developer', company: 'JFrog', url: 'https://join.jfrog.com/positions/1', seen: false, bookmarked: false, created_at: '2026-06-10T10:00:00Z' },
    { id: 2, title: 'Backend Engineer', company: 'Stripe', url: 'https://stripe.com/jobs/2', seen: true, bookmarked: true, created_at: '2026-06-12T10:00:00Z' },
    { id: 3, title: 'AI Engineer', company: 'JFrog', url: 'https://join.jfrog.com/positions/3', seen: false, bookmarked: false, created_at: '2026-06-08T10:00:00Z' },
];

const mockSites = [
    { id: 1, name: 'JFrog', url: 'https://join.jfrog.com/positions/', enabled: true },
    { id: 2, name: 'Stripe', url: 'https://stripe.com/jobs', enabled: false },
];

const mockContacts = [
    { id: 10, name: 'Maya Levi', company: 'JFrog', relation: 'Colleague', email: 'maya@jfrog.com', phone: '+972-50-1234567', linkedin: 'https://linkedin.com/in/mayalevi', link: 'https://join.jfrog.com/positions/' },
    { id: 11, name: 'Tom Cohen', company: 'Wiz', relation: 'Friend', email: 'tom@wiz.io', link: 'https://www.wiz.io/careers' },
    { id: 12, name: 'Noa Tal', company: 'Wiz', relation: 'Recruiter', connected_by: 'Tom Cohen', link: 'https://www.wiz.io/careers' },
];

describe('SearchPage (Auto Search Overhaul)', () => {
    const mockAddSite = vi.fn().mockResolvedValue({});
    const mockToggleSite = vi.fn();
    const mockBulkRemoveJobs = vi.fn().mockResolvedValue({});
    const mockConfirm = vi.fn().mockResolvedValue(true);

    beforeEach(() => {
        vi.clearAllMocks();
        window.localStorage?.clear?.();
        useSearch.mockReturnValue({
            loading: false,
            searchSettings: {
                id: 1,
                keywords: ['Full Stack', 'Backend'],
                excludeKeywords: ['Senior'],
                targetSites: mockSites,
                scheduleFrequency: 'daily',
                lastResults: [],
            },
            addTag: vi.fn(),
            removeTag: vi.fn(),
            addSite: mockAddSite,
            removeSite: vi.fn(),
            updateSite: vi.fn(),
            toggleSite: mockToggleSite,
            updateSettings: vi.fn(),
            clearResults: vi.fn(),
            runSearch: vi.fn().mockResolvedValue({ totalFound: 2, sitesScraped: 1 }),
            isSearching: false,
        });
        useRss.mockReturnValue({
            feeds: [],
            feedsLoading: false,
            addFeed: vi.fn(),
            toggleFeed: vi.fn(),
            deleteFeed: vi.fn(),
            updateFeed: vi.fn(),
        });
        useScrapedJobs.mockReturnValue({
            scrapedJobs: mockJobs,
            loading: false,
            toggleBookmark: vi.fn(),
            markAsSeen: vi.fn(),
            removeJob: vi.fn(),
            bulkRemoveJobs: mockBulkRemoveJobs,
            bulkMarkSeen: vi.fn(),
            bulkBookmark: vi.fn(),
            isBulkRemoving: false,
        });
        useContacts.mockReturnValue({ contacts: mockContacts });
        useSettings.mockReturnValue({ settings: { timezone: 'UTC' } });
        useToast.mockReturnValue({ addToast: vi.fn() });
        useConfirm.mockReturnValue(mockConfirm);
    });

    it('defaults to Unseen with pills ordered Unseen → Bookmarked → All, filters, sorts, selects all, and bulk removes', async () => {
        render(<SearchPage />);

        const getTitles = () =>
            Array.from(document.querySelectorAll('.sp-job-card__title')).map(el => el.textContent.trim());

        // Pill order left-to-right: Unseen, Bookmarked, All — with Unseen active by default
        const statusTablist = screen.getByRole('tablist', { name: 'Filter jobs by status' });
        const statusTabs = Array.from(statusTablist.querySelectorAll('[role="tab"]'));
        expect(statusTabs.map(t => t.textContent.replace(/\s+/g, ' ').trim())).toEqual([
            'Unseen (2)',
            '★ Bookmarked (1)',
            'All (3)',
        ]);
        expect(statusTabs[0]).toHaveAttribute('aria-selected', 'true');

        // Default Unseen view shows only the 2 unseen jobs (JFrog Jun 10, JFrog Jun 08)
        expect(getTitles()).toEqual([
            'Junior Full-Stack Developer',
            'AI Engineer',
        ]);

        // Switch to All tab -> all 3 jobs sorted by Date desc
        fireEvent.click(statusTabs[2]);
        expect(getTitles()).toEqual([
            'Backend Engineer',
            'Junior Full-Stack Developer',
            'AI Engineer',
        ]);

        // Sort by Title A-Z
        fireEvent.change(screen.getByLabelText('Sort scraped jobs'), { target: { value: 'title' } });
        expect(getTitles()).toEqual([
            'AI Engineer',
            'Backend Engineer',
            'Junior Full-Stack Developer',
        ]);

        // Filter to JFrog only
        fireEvent.change(screen.getByLabelText('Filter by company'), { target: { value: 'JFrog' } });
        expect(getTitles()).toEqual(['AI Engineer', 'Junior Full-Stack Developer']);

        // Select All visible (2 JFrog jobs) and bulk remove
        fireEvent.click(screen.getByLabelText(/Select all \(2\)/i));
        fireEvent.click(screen.getByText(/Remove Selected \(2\)/i));

        await waitFor(() => {
            expect(mockConfirm).toHaveBeenCalled();
            expect(mockBulkRemoveJobs).toHaveBeenCalledWith([3, 1]);
        });
    });

    it('shows Inbox Zero state when Unseen is empty, maintains deterministic tie-breaking, and toggles List/Grid layout', () => {
        const sameTime = '2026-12-26T12:00:00Z';
        const seenTiedJobs = [
            { id: 10, title: 'Software Engineer B', company: 'Vega', url: 'https://vega.io/b', seen: true, bookmarked: false, scraped_at: sameTime },
            { id: 11, title: 'Software Engineer A', company: 'Vega', url: 'https://vega.io/a', seen: true, bookmarked: false, scraped_at: sameTime },
            { id: 12, title: 'Backend Developer', company: 'Alpha', url: 'https://alpha.io/1', seen: true, bookmarked: true, scraped_at: sameTime },
        ];

        useScrapedJobs.mockReturnValue({
            scrapedJobs: seenTiedJobs,
            loading: false,
            toggleBookmark: vi.fn(),
            markAsSeen: vi.fn(),
            removeJob: vi.fn(),
            bulkRemoveJobs: mockBulkRemoveJobs,
            bulkMarkSeen: vi.fn(),
            bulkBookmark: vi.fn(),
            isBulkRemoving: false,
        });

        render(<SearchPage />);

        // Default Unseen tab with 0 unseen jobs shows Inbox Zero state
        expect(screen.getByText('All caught up!')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'View All (3)' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /View Bookmarked \(1\)/i })).toBeInTheDocument();

        // Click View All (3)
        fireEvent.click(screen.getByRole('button', { name: 'View All (3)' }));

        // Deterministic tie-breaker: same timestamp -> company A-Z, then title A-Z
        const getTitles = () =>
            Array.from(document.querySelectorAll('.sp-job-card__title')).map(el => el.textContent.trim());
        expect(getTitles()).toEqual([
            'Backend Developer',
            'Software Engineer A',
            'Software Engineer B',
        ]);

        // Scraper badge hidden when there are no RSS items
        expect(screen.queryByText('Scraper')).not.toBeInTheDocument();

        // Default layout is Compact List; toggling switches to Compact Grid and persists
        expect(document.querySelector('.sp-jobs-list')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Compact grid view' }));
        expect(document.querySelector('.sp-jobs-grid')).toBeInTheDocument();
        expect(JSON.parse(window.localStorage.getItem('jobpilot.search.queuePrefs')).viewMode).toBe('grid');
    });

    it('applies smooth exit animation state when marking seen in Unseen or deleting a match', () => {
        const mockMarkAsSeen = vi.fn();
        const mockRemoveJob = vi.fn();

        useScrapedJobs.mockReturnValue({
            scrapedJobs: mockJobs,
            loading: false,
            toggleBookmark: vi.fn(),
            markAsSeen: mockMarkAsSeen,
            removeJob: mockRemoveJob,
            bulkRemoveJobs: mockBulkRemoveJobs,
            bulkMarkSeen: vi.fn(),
            bulkBookmark: vi.fn(),
            isBulkRemoving: false,
        });

        render(<SearchPage />);

        // Mark first unseen job as seen -> triggers exit animation and calls handler
        const seenBtns = screen.getAllByLabelText('Mark as seen');
        fireEvent.click(seenBtns[0]);
        expect(mockMarkAsSeen).toHaveBeenCalledWith(1);
        expect(document.querySelector('[data-exiting="seen"]')).toBeInTheDocument();

        // Delete second unseen job -> triggers delete exit animation and calls handler
        const deleteBtns = screen.getAllByLabelText('Delete');
        fireEvent.click(deleteBtns[1]);
        expect(mockRemoveJob).toHaveBeenCalledWith(3);
        expect(document.querySelector('[data-exiting="delete"]')).toBeInTheDocument();
    });

    it('shows Network careers suggestions excluding already-added sites and adds on click', async () => {
        render(<SearchPage />);

        // Switch to Configure tab (defaults to Career Sites pill)
        fireEvent.click(screen.getByRole('tab', { name: /Configure/i }));

        // JFrog is already in targetSites so only Wiz (1 available) should be suggested
        const toggleBtn = screen.getByRole('button', { name: /Suggested from Your Network/i });
        expect(toggleBtn).toHaveTextContent('1 available');

        fireEvent.click(toggleBtn);
        expect(screen.getByText('Wiz')).toBeInTheDocument();
        expect(screen.getByText('Tom Cohen, Noa Tal')).toBeInTheDocument();

        // Click + Add for Wiz
        const suggestionItem = screen.getByText('Wiz').closest('.sp-network-suggestions__item');
        fireEvent.click(suggestionItem.querySelector('button'));

        await waitFor(() => {
            expect(mockAddSite).toHaveBeenCalledWith('Wiz', 'https://www.wiz.io/careers');
        });
    });

    it('preserves static Target Sites order when toggling a site', () => {
        render(<SearchPage />);
        fireEvent.click(screen.getByRole('tab', { name: /Configure/i }));

        const siteNames = () =>
            Array.from(document.querySelectorAll('.sites-list .site-item strong')).map(el => el.textContent);

        expect(siteNames()).toEqual(['JFrog', 'Stripe']);
        fireEvent.click(screen.getByLabelText('Toggle JFrog'));
        expect(mockToggleSite).toHaveBeenCalledWith(1);
        expect(siteNames()).toEqual(['JFrog', 'Stripe']);
    });

    it('shows loading spinners in tab badges, filter pills, and Configure morph pills while loading', () => {
        useSearch.mockReturnValue({
            loading: true,
            searchSettings: {
                id: null,
                keywords: [],
                excludeKeywords: [],
                targetSites: [],
                scheduleFrequency: 'Manual only',
                lastResults: [],
            },
            addTag: vi.fn(),
            removeTag: vi.fn(),
            addSite: mockAddSite,
            removeSite: vi.fn(),
            updateSite: vi.fn(),
            toggleSite: mockToggleSite,
            updateSettings: vi.fn(),
            clearResults: vi.fn(),
            runSearch: vi.fn(),
            isSearching: false,
        });
        useScrapedJobs.mockReturnValue({
            scrapedJobs: [],
            loading: true,
            toggleBookmark: vi.fn(),
            markAsSeen: vi.fn(),
            removeJob: vi.fn(),
            bulkRemoveJobs: mockBulkRemoveJobs,
            bulkMarkSeen: vi.fn(),
            bulkBookmark: vi.fn(),
            isBulkRemoving: false,
        });
        useRss.mockReturnValue({
            feeds: [],
            feedsLoading: true,
            addFeed: vi.fn(),
            toggleFeed: vi.fn(),
            deleteFeed: vi.fn(),
            updateFeed: vi.fn(),
        });

        render(<SearchPage />);

        expect(screen.getByRole('status', { name: 'Loading job matches count' })).toBeInTheDocument();
        expect(screen.getByRole('status', { name: 'Loading active sources count' })).toBeInTheDocument();
        expect(screen.getByRole('status', { name: 'Loading all jobs count' })).toBeInTheDocument();
        expect(screen.getByRole('status', { name: 'Loading unseen jobs count' })).toBeInTheDocument();
        expect(screen.getByRole('status', { name: 'Loading bookmarked jobs count' })).toBeInTheDocument();

        fireEvent.click(screen.getByRole('tab', { name: /Configure/i }));
        expect(screen.getByRole('status', { name: 'Loading target sites count' })).toBeInTheDocument();
        expect(screen.getByRole('status', { name: 'Loading RSS feeds count' })).toBeInTheDocument();
        expect(screen.getByRole('status', { name: 'Loading keywords count' })).toBeInTheDocument();
    });

    it('displays live async search progress on the Run Search button while polling', () => {
        useSearch.mockReturnValue({
            loading: false,
            searchSettings: {
                id: 1,
                keywords: ['Full Stack'],
                excludeKeywords: [],
                targetSites: mockSites,
                scheduleFrequency: 'daily',
                lastResults: [],
            },
            addTag: vi.fn(),
            removeTag: vi.fn(),
            addSite: mockAddSite,
            removeSite: vi.fn(),
            updateSite: vi.fn(),
            toggleSite: mockToggleSite,
            updateSettings: vi.fn(),
            clearResults: vi.fn(),
            runSearch: vi.fn(),
            searchProgress: { step: 2, totalSteps: 5, label: 'Scraping JFrog (2/5)…' },
            isSearching: true,
        });

        render(<SearchPage />);
        const btn = screen.getByRole('button', { name: /Searching… \(2\/5\)/i });
        expect(btn).toBeDisabled();
    });

    it('opens Configure tab when initialView="config" is passed', () => {
        const onConsumed = vi.fn();
        render(<SearchPage initialView="config" onInitialViewConsumed={onConsumed} />);
        expect(screen.getByRole('tab', { name: /Configure/i })).toHaveAttribute('aria-selected', 'true');
        expect(onConsumed).toHaveBeenCalledTimes(1);
    });

    it('merges RSS and Scraped jobs in queue with deduplication, source filter, and routes RSS actions cleanly', async () => {
        const mockMarkRssJobSeen = vi.fn();
        const mockToggleRssJobBookmark = vi.fn();
        const mockDismissRssJob = vi.fn();

        useRss.mockReturnValue({
            feeds: [{ id: 1, url: 'https://feeds.example.com/jobs.xml', category: 'Backend', enabled: true }],
            jobs: [
                // Same ID (1) as scraped job 1 — tests composite queueKey isolation
                { id: 1, title: 'RSS Node Engineer', company: 'Datadog', url: 'https://datadog.com/jobs/99', seen: false, bookmarked: false, category: 'Backend', seniority: 'Junior', published_at: '2026-06-15T10:00:00Z' },
                // Duplicate URL of scraped job 2 — should be deduplicated out
                { id: 2, title: 'Backend Engineer Dup', company: 'Stripe', url: 'https://stripe.com/jobs/2/', seen: false, bookmarked: false, published_at: '2026-06-14T10:00:00Z' },
            ],
            feedsLoading: false,
            jobsLoading: false,
            isPolling: false,
            addFeed: vi.fn(),
            toggleFeed: vi.fn(),
            deleteFeed: vi.fn(),
            updateFeed: vi.fn(),
            pollFeeds: vi.fn(),
            markRssJobSeen: mockMarkRssJobSeen,
            toggleRssJobBookmark: mockToggleRssJobBookmark,
            dismissRssJob: mockDismissRssJob,
        });

        render(<SearchPage />);

        const getTitles = () =>
            Array.from(document.querySelectorAll('.sp-job-card__title')).map((el) => el.textContent.trim());

        // Default Unseen tab shows 2 unseen scraped + 1 unique unseen RSS = 3 unseen (duplicate Stripe URL removed)
        expect(getTitles()).toEqual([
            'RSS Node Engineer',
            'Junior Full-Stack Developer',
            'AI Engineer',
        ]);

        // Switch to All tab -> 3 scraped + 1 unique RSS = 4 total
        fireEvent.click(screen.getByRole('tab', { name: /All \(4\)/i }));
        expect(getTitles()).toEqual([
            'RSS Node Engineer',
            'Backend Engineer',
            'Junior Full-Stack Developer',
            'AI Engineer',
        ]);

        // Filter to RSS Feeds only
        fireEvent.change(screen.getByLabelText('Filter by source'), { target: { value: 'rss' } });
        expect(getTitles()).toEqual(['RSS Node Engineer']);

        // Bookmark, Mark Seen, and Delete route to useRss handlers with raw sourceId=1
        fireEvent.click(screen.getByLabelText('Bookmark Job'));
        expect(mockToggleRssJobBookmark).toHaveBeenCalledWith(1, false);

        fireEvent.click(screen.getByTitle('Mark as seen'));
        expect(mockMarkRssJobSeen).toHaveBeenCalledWith(1);

        fireEvent.click(screen.getByLabelText('Delete'));
        expect(mockDismissRssJob).toHaveBeenCalledWith(1);
    });

    it('shows auto-paused link banner, tab warning badge, inline error reason, Retry action, and Poll Now button', async () => {
        const mockPollFeeds = vi.fn().mockResolvedValue({ polled: 1, newJobs: 2, errors: 0, autoPaused: 0 });
        const mockToggleFeed = vi.fn();

        useSearch.mockReturnValue({
            loading: false,
            searchSettings: {
                id: 1,
                keywords: ['Backend'],
                excludeKeywords: [],
                targetSites: [
                    { id: 1, name: 'BlockedCorp', url: 'https://blocked.example.com/careers', enabled: false, last_status: 'blocked', last_error: 'Blocked by site security (HTTP 403)', consecutive_failures: 3 },
                    {
                        id: 2,
                        name: 'FlakyCorp',
                        url: 'https://flaky.example.com/careers',
                        enabled: true,
                        last_status: 'empty',
                        last_error: 'No job links could be extracted',
                        consecutive_failures: 2,
                        next_retry_at: new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString(),
                    },
                ],
                scheduleFrequency: 'daily',
                lastResults: [],
            },
            addTag: vi.fn(),
            removeTag: vi.fn(),
            addSite: mockAddSite,
            removeSite: vi.fn(),
            updateSite: vi.fn(),
            toggleSite: mockToggleSite,
            updateSettings: vi.fn(),
            clearResults: vi.fn(),
            runSearch: vi.fn(),
            isSearching: false,
        });

        useRss.mockReturnValue({
            feeds: [
                { id: 10, url: 'https://good.example.com/feed.xml', category: 'Backend', enabled: true, last_status: 'ok', last_item_count: 5, last_polled_at: new Date().toISOString() },
                { id: 11, url: 'https://notafeed.example.com', category: 'News', enabled: false, last_status: 'invalid', last_error: 'URL returned an HTML webpage instead of an RSS/Atom feed', consecutive_failures: 2 },
            ],
            jobs: [],
            feedsLoading: false,
            jobsLoading: false,
            isPolling: false,
            addFeed: vi.fn(),
            toggleFeed: mockToggleFeed,
            deleteFeed: vi.fn(),
            updateFeed: vi.fn(),
            pollFeeds: mockPollFeeds,
        });

        render(<SearchPage />);

        // Visible right away on Queue tab: warning badge on tab + top banner
        expect(screen.getByText('⚠ 2')).toBeInTheDocument();
        expect(screen.getByText(/2 sources auto-paused/i)).toBeInTheDocument();

        // Clicking Review → switches to Configure → Career Sites pill (because a site is paused)
        fireEvent.click(screen.getByRole('button', { name: /Review →/i }));
        expect(screen.getByRole('tab', { name: /Career Sites/i })).toHaveAttribute('aria-selected', 'true');
        expect(screen.getByText('Auto-paused · Blocked')).toBeInTheDocument();
        expect(screen.getByText(/Blocked by site security \(HTTP 403\)/i)).toBeInTheDocument();
        const retryPill = screen.getByText('Retrying (2/3)');
        expect(retryPill).toBeInTheDocument();
        expect(retryPill).toHaveAttribute('title', expect.stringMatching(/Attempt 2\/3.*Next retry in 6h.*auto-pauses after 3/i));

        // Retry button re-enables paused site
        fireEvent.click(screen.getByLabelText('Retry BlockedCorp'));
        expect(mockToggleSite).toHaveBeenCalledWith(1);

        // Switch morph pill to RSS Alerts to manage feeds cleanly in isolation
        fireEvent.click(screen.getByRole('tab', { name: /RSS Alerts/i }));
        expect(screen.getByText('Auto-paused · Invalid feed')).toBeInTheDocument();
        expect(screen.getByText(/URL returned an HTML webpage/i)).toBeInTheDocument();
        expect(screen.getByText('AI: Off (Keywords only)')).toBeInTheDocument();

        // Clicking RSS AI status pill navigates directly to Settings → AI Integration tab
        const navSpy = vi.fn();
        window.addEventListener('jobpilot:navigate', navSpy);
        fireEvent.click(screen.getByText('AI: Off (Keywords only)'));
        window.removeEventListener('jobpilot:navigate', navSpy);
        expect(navSpy).toHaveBeenCalledTimes(1);
        expect(navSpy.mock.calls[0][0].detail).toEqual({ tab: 'settings', settingsTab: 'ai' });

        // Retry button re-enables paused feed
        fireEvent.click(screen.getByLabelText('Retry News'));
        expect(mockToggleFeed).toHaveBeenCalledWith(11, false);

        // Poll Now triggers manual RSS poll
        fireEvent.click(screen.getByRole('button', { name: 'Poll Now' }));
        await waitFor(() => {
            expect(mockPollFeeds).toHaveBeenCalledTimes(1);
        });
    });

    it('opens clickable referral contacts modal from job cards and separates Configure into morph tabs', () => {
        render(<SearchPage />);

        // Click referral contact badge on JFrog job card
        const contactButtons = screen.getAllByRole('button', { name: /View network contacts at JFrog/i });
        expect(contactButtons.length).toBeGreaterThan(0);
        fireEvent.click(contactButtons[0]);

        // Contact details modal displays full contact info & actions
        const dialog = screen.getByRole('dialog');
        expect(dialog).toHaveTextContent('JFrog');
        expect(dialog).toHaveTextContent('Maya Levi');
        expect(dialog).toHaveTextContent('Colleague');
        expect(screen.getByRole('link', { name: /maya@jfrog.com/i })).toHaveAttribute('href', 'mailto:maya@jfrog.com');
        expect(screen.getByRole('link', { name: /\+972-50-1234567/i })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /LinkedIn/i })).toHaveAttribute('href', 'https://linkedin.com/in/mayalevi');

        // Clicking Open Network Edge navigates to Network and closes modal
        const navSpy = vi.fn();
        window.addEventListener('jobpilot:navigate', navSpy);
        fireEvent.click(screen.getByRole('button', { name: /Open Network Edge/i }));
        window.removeEventListener('jobpilot:navigate', navSpy);
        expect(navSpy).toHaveBeenCalledTimes(1);
        expect(navSpy.mock.calls[0][0].detail).toBe('network');
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

        // Switch to Configure and morph across Career Sites -> Keywords & Filters
        fireEvent.click(screen.getByRole('tab', { name: /Configure/i }));
        expect(screen.getByLabelText('Search schedule')).toBeInTheDocument();
        expect(screen.queryByText('Search Keywords')).not.toBeInTheDocument();

        fireEvent.click(screen.getByRole('tab', { name: /Keywords & Filters/i }));
        expect(screen.getByText('Search Keywords')).toBeInTheDocument();
        expect(screen.getByText('Exclude Keywords')).toBeInTheDocument();
        expect(screen.queryByLabelText('Search schedule')).not.toBeInTheDocument();
    });

    it('filters Career Sites & RSS Feeds by status/search, bulk toggles, shortens URLs, and coordinates bottom drawers', async () => {
        const mockBulkToggleSites = vi.fn().mockResolvedValue(undefined);
        const mockBulkToggleFeeds = vi.fn().mockResolvedValue(undefined);

        useSearch.mockReturnValue({
            loading: false,
            searchSettings: {
                id: 1,
                keywords: ['Full Stack'],
                excludeKeywords: [],
                targetSites: [
                    { id: 1, name: 'JFrog', url: 'https://join.jfrog.com/positions/?location=israel&sort=desc', enabled: true },
                    { id: 2, name: 'Stripe', url: 'https://www.stripe.com/jobs?team=core', enabled: false },
                ],
                scheduleFrequency: 'daily',
                lastResults: [{ date: '2026-12-26T10:00:00Z', totalFound: 4, sitesScraped: 1 }],
            },
            addTag: vi.fn(),
            removeTag: vi.fn(),
            addSite: mockAddSite,
            removeSite: vi.fn(),
            updateSite: vi.fn(),
            toggleSite: mockToggleSite,
            bulkToggleSites: mockBulkToggleSites,
            updateSettings: vi.fn(),
            clearResults: vi.fn(),
            runSearch: vi.fn(),
            isSearching: false,
        });

        useRss.mockReturnValue({
            feeds: [
                { id: 10, url: 'https://feeds.example.com/backend.xml?token=abc', category: 'Backend', enabled: true },
                { id: 11, url: 'https://feeds.example.com/frontend.xml', category: 'Frontend', enabled: false },
            ],
            jobs: [],
            feedsLoading: false,
            jobsLoading: false,
            isPolling: false,
            addFeed: vi.fn(),
            toggleFeed: vi.fn(),
            bulkToggleFeeds: mockBulkToggleFeeds,
            deleteFeed: vi.fn(),
            updateFeed: vi.fn(),
            pollFeeds: vi.fn(),
        });

        render(<SearchPage initialView="config" />);

        // Clean short URL links strip query string and www.
        expect(screen.getByRole('link', { name: /join\.jfrog\.com\/positions/i })).toHaveAttribute(
            'href',
            'https://join.jfrog.com/positions/?location=israel&sort=desc'
        );
        expect(screen.getByRole('link', { name: /stripe\.com\/jobs/i })).toHaveAttribute(
            'href',
            'https://www.stripe.com/jobs?team=core'
        );

        // Status filter pills: All (2), Active (1), Off (1)
        const siteNames = () =>
            Array.from(document.querySelectorAll('.sites-list .site-item strong')).map((el) => el.textContent);

        expect(siteNames()).toEqual(['JFrog', 'Stripe']);
        fireEvent.click(screen.getByRole('tab', { name: 'Active (1)' }));
        expect(siteNames()).toEqual(['JFrog']);
        fireEvent.click(screen.getByRole('tab', { name: 'Off (1)' }));
        expect(siteNames()).toEqual(['Stripe']);

        // Bulk enable off site
        fireEvent.click(screen.getByRole('button', { name: 'Enable all (1)' }));
        await waitFor(() => {
            expect(mockBulkToggleSites).toHaveBeenCalledWith([2], true);
        });

        // Reset to All and filter by search query
        fireEvent.click(screen.getByRole('tab', { name: 'All (2)' }));
        fireEvent.change(screen.getByLabelText('Filter sites'), { target: { value: 'jfrog' } });
        expect(siteNames()).toEqual(['JFrog']);

        // Mutually exclusive bottom drawers: opening Run History closes Suggested from Your Network
        const suggestionsBtn = screen.getByRole('button', { name: /Suggested from Your Network/i });
        const historyBtn = screen.getByRole('button', { name: /Run History/i });
        fireEvent.click(suggestionsBtn);
        expect(suggestionsBtn).toHaveAttribute('aria-expanded', 'true');
        expect(historyBtn).toHaveAttribute('aria-expanded', 'false');

        fireEvent.click(historyBtn);
        expect(historyBtn).toHaveAttribute('aria-expanded', 'true');
        expect(suggestionsBtn).toHaveAttribute('aria-expanded', 'false');

        // RSS Alerts tab has matching All/Active/Off toolbar & bulk toggle
        fireEvent.click(screen.getByRole('tab', { name: /RSS Alerts/i }));
        fireEvent.click(screen.getByRole('tab', { name: 'Off (1)' }));
        expect(siteNames()).toEqual(['Frontend']);
        fireEvent.click(screen.getByRole('button', { name: 'Enable all (1)' }));
        await waitFor(() => {
            expect(mockBulkToggleFeeds).toHaveBeenCalledWith([11], true);
        });
    });

    it('deduplicates keywords case-insensitively, supports comma-separated entry, pulses duplicates, and warns on cross-list conflicts', () => {
        // Pure helper checks: case-insensitive dedup + comma-separated + cross-list conflict
        const res = prepareTagsAddition(['senior'], ['Full Stack'], 'Senior, Staff, staff, full stack');
        expect(res).toEqual({
            added: ['Staff', 'full stack'],
            duplicates: ['Senior', 'staff'],
            duplicateKeys: ['senior', 'staff'],
            conflicts: ['full stack'],
        });

        // UI integration: duplicate pulses existing pill + info toast; conflict triggers warn toast
        const mockAddToast = vi.fn();
        useToast.mockReturnValue({ addToast: mockAddToast });
        const mockAddTag = vi.fn((type, raw) => {
            if (type === 'exclude') {
                return prepareTagsAddition(['Senior'], ['Full Stack', 'Backend'], raw);
            }
            return prepareTagsAddition(['Full Stack', 'Backend'], ['Senior'], raw);
        });

        useSearch.mockReturnValue({
            loading: false,
            searchSettings: {
                id: 1,
                keywords: ['Full Stack', 'Backend'],
                excludeKeywords: ['Senior'],
                targetSites: mockSites,
                scheduleFrequency: 'daily',
                lastResults: [],
            },
            addTag: mockAddTag,
            removeTag: vi.fn(),
            addSite: mockAddSite,
            removeSite: vi.fn(),
            updateSite: vi.fn(),
            toggleSite: mockToggleSite,
            updateSettings: vi.fn(),
            clearResults: vi.fn(),
            runSearch: vi.fn(),
            isSearching: false,
        });

        render(<SearchPage initialView="config" />);
        fireEvent.click(screen.getByRole('tab', { name: /Keywords & Filters/i }));

        // Case-insensitivity note is visible
        expect(screen.getByText(/case-insensitive/i)).toBeInTheDocument();

        // Typing 'senior' when 'Senior' already exists pulses the pill and notifies user
        const excludeInp = screen.getByPlaceholderText(/Senior, Staff, Manager/i);
        fireEvent.change(excludeInp, { target: { value: 'senior' } });
        fireEvent.keyDown(excludeInp, { key: 'Enter' });

        expect(document.querySelector('.sp-tag-pill--pulse-anti')).toBeInTheDocument();
        expect(mockAddToast).toHaveBeenCalledWith(
            '"senior" is already in Exclude Keywords (matching is case-insensitive).',
            'info'
        );

        // Adding 'senior' to Search Keywords when 'Senior' is in Exclude Keywords warns about precedence
        const searchInp = screen.getByPlaceholderText(/Full Stack, Backend, Python/i);
        fireEvent.change(searchInp, { target: { value: 'senior' } });
        fireEvent.keyDown(searchInp, { key: 'Enter' });

        expect(mockAddToast).toHaveBeenCalledWith(
            '"senior" is also in Exclude Keywords — excluded terms always take priority.',
            'warn'
        );
    });
});
