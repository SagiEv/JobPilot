import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, waitFor } from '@testing-library/react';
import { renderWithProviders } from '../../test-utils';
import ReconPage from '../ReconPage';

vi.mock('../../hooks/useApplications', () => ({
    useApplications: () => ({
        applications: [
            {
                id: 10,
                COMPANY: 'ACME',
                ROLE_ID: 'C# Backend Developer',
                INFO: 'C#, .NET, SQL, LeetCode algorithms',
                STATUS: 'Interviewing',
            },
            {
                id: 11,
                COMPANY: 'ACME',
                ROLE_ID: 'Operations Specialist',
                INFO: 'Back office operations and Excel',
                STATUS: 'Applied',
            },
        ],
        loading: false,
    }),
}));

const mockSuggest = vi.fn();
const mockGather = vi.fn();
const mockUseSettings = vi.fn();

vi.mock('../../hooks/useSettings', () => ({
    useSettings: () => mockUseSettings(),
}));

vi.mock('../../services/reconService', () => ({
    suggestReconCompanies: (...args) => mockSuggest(...args),
    gatherReconInterviews: (...args) => mockGather(...args),
}));

describe('ReconPage', () => {
    const writeTextMock = vi.fn();

    beforeEach(() => {
        window.localStorage.clear();
        vi.clearAllMocks();
        mockUseSettings.mockReturnValue({
            settings: { timezone: 'Asia/Jerusalem' },
            loading: false,
        });
        writeTextMock.mockResolvedValue(undefined);
        Object.defineProperty(navigator, 'clipboard', {
            value: { writeText: writeTextMock },
            configurable: true,
        });

        mockSuggest.mockResolvedValue({
            query: 'ACME',
            sources: { theworker: { status: 'ok', count: 2 } },
            suggestions: [
                {
                    source: 'theworker',
                    sourceId: '/company/interviews/ACME מערכות/ACME Systems',
                    displayName: 'ACME מערכות',
                    englishAlias: 'ACME Systems',
                    matchScore: 0.95,
                },
                {
                    source: 'theworker',
                    sourceId: '/company/interviews/א.ק.מ.י מערכות/Acme',
                    displayName: 'א.ק.מ.י מערכות',
                    englishAlias: 'Acme',
                    matchScore: 1,
                },
            ],
        });

        mockGather.mockResolvedValue({
            linkedApplication: null,
            scoringContext: null,
            sources: {
                theworker: { status: 'ok', pagesFetched: 5, hasMorePages: false, nextPage: null, cached: false, count: 2 },
            },
            targetResults: [
                {
                    source: 'theworker',
                    sourceId: '/company/interviews/ACME מערכות/ACME Systems',
                    displayName: 'ACME מערכות',
                    status: 'ok',
                    count: 2,
                    pagesFetched: 5,
                    hasMorePages: false,
                    nextPage: null,
                    cached: false,
                },
            ],
            totalCount: 2,
            items: [
                {
                    source: 'theworker',
                    externalId: '1001',
                    companyDisplay: 'ACME מערכות',
                    role: 'מפתח C#',
                    interviewDate: 'מרץ 2025',
                    postedDate: '10.04.2026',
                    processDetails: 'ראיון טכני',
                    questions: 'שאלות C# וליטקוד',
                    answers: ['תשובה לדוגמה'],
                    sourceUrl: 'https://www.theworker.co.il/company/interviews/ACME',
                    relevance: null,
                },
                {
                    source: 'theworker',
                    externalId: '1002',
                    companyDisplay: 'ACME מערכות',
                    role: 'מתאם תפעול',
                    interviewDate: 'נובמבר 2025',
                    postedDate: '18.12.2025',
                    processDetails: 'שיחת היכרות כללית',
                    questions: 'שאלות רקע כלליות',
                    answers: [],
                    sourceUrl: 'https://www.theworker.co.il/company/interviews/ACME',
                    relevance: null,
                },
            ],
        });
    });

    it('keeps relevance null when unlinked, supports multi-app live re-scoring, copy to clipboard, and multi-select bulk actions', async () => {
        const { getByLabelText, getByRole, getByTestId, queryByTestId, queryByRole } = renderWithProviders(<ReconPage />);

        const input = getByLabelText('Search company name');
        fireEvent.change(input, { target: { value: 'ACME' } });

        await waitFor(() => {
            expect(mockSuggest).toHaveBeenCalledWith(expect.objectContaining({ query: 'ACME' }));
        });

        // Both tracked ACME applications appear as 1-click switcher chips
        expect(getByRole('button', { name: /C# Backend Developer/i })).toBeTruthy();
        expect(getByRole('button', { name: /Operations Specialist/i })).toBeTruthy();

        const option = await waitFor(() => getByRole('option', { name: /ACME מערכות/i }));
        fireEvent.click(option);
        fireEvent.click(getByRole('button', { name: /Get Intel/i }));

        await waitFor(() => {
            expect(mockGather).toHaveBeenCalledTimes(1);
            expect(getByTestId('recon-card-1001')).toBeTruthy();
            expect(getByTestId('recon-card-1002')).toBeTruthy();
        });

        // No application linked yet -> relevance badges hidden & Most Relevant not in sort options
        expect(queryByTestId('recon-score-1001')).toBeNull();
        const sortSelect = getByLabelText('Sort interview reports');
        expect(Array.from(sortSelect.options).map((o) => o.value)).not.toContain('relevance');

        // Click first ACME application chip -> live client-side re-scoring with 0 extra gather calls
        fireEvent.click(getByRole('button', { name: /C# Backend Developer/i }));
        expect(mockGather).toHaveBeenCalledTimes(1);
        expect(getByTestId('recon-score-1001').textContent).toMatch(/Strong Match/i);
        expect(Array.from(sortSelect.options).map((o) => o.value)).toContain('relevance');

        // Star the C# card, switch to Starred tab, and Copy Starred to clipboard
        const devCard = getByTestId('recon-card-1001');
        fireEvent.click(devCard.querySelector('button[aria-label="Star interview"]'));
        fireEvent.click(getByRole('tab', { name: /Starred \(1\)/ }));
        fireEvent.click(getByRole('button', { name: /Copy Starred \(1\)/ }));

        await waitFor(() => {
            expect(writeTextMock).toHaveBeenCalledTimes(1);
        });
        expect(writeTextMock.mock.calls[0][0]).toContain('מפתח C#');
        expect(writeTextMock.mock.calls[0][0]).toContain('C# Backend Developer');

        // Switch to second ACME application -> global per-user stars stay preserved across applications
        fireEvent.click(getByRole('button', { name: /Operations Specialist/i }));
        expect(getByRole('tab', { name: /Starred \(1\)/ })).toBeTruthy();

        // Switch to Active, multi-select both cards, verify Clear selection label, and bulk Hide (2)
        fireEvent.click(getByRole('tab', { name: /Active \(2\)/ }));
        fireEvent.click(getByLabelText('Select מפתח C#'));
        fireEvent.click(getByLabelText('Select מתאם תפעול'));

        expect(getByRole('region', { name: 'Bulk actions' })).toBeTruthy();
        expect(getByRole('button', { name: 'Clear selection' })).toBeTruthy();
        fireEvent.click(getByRole('button', { name: 'Hide (2)' }));

        expect(queryByRole('region', { name: 'Bulk actions' })).toBeNull();
        expect(getByRole('tab', { name: /Active \(0\)/ })).toBeTruthy();
        expect(getByRole('tab', { name: /Hidden \(2\)/ })).toBeTruthy();

        // Recent dropdown button in topbar + Refresh button in toolbar + canonical label in localStorage
        expect(window.localStorage.getItem('jobpilot_recon_history_v1')).toContain('ACME מערכות');
        expect(getByRole('button', { name: /Recent \(1\)/i })).toBeTruthy();
        expect(getByRole('button', { name: /Refresh interview reports/i })).toBeTruthy();

        // Open Scoring drawer and add/remove a custom keyword tag via Enter
        fireEvent.click(getByRole('button', { name: /Scoring/i }));
        const kwInput = getByLabelText('Add relevance keyword');
        fireEvent.change(kwInput, { target: { value: 'Kafka' } });
        fireEvent.keyDown(kwInput, { key: 'Enter' });
        expect(getByRole('button', { name: 'Remove keyword Kafka' })).toBeTruthy();
        fireEvent.click(getByRole('button', { name: 'Remove keyword Kafka' }));
        expect(queryByRole('button', { name: 'Remove keyword Kafka' })).toBeNull();

        // Clearing all search parameters clears the displayed results back to empty state
        fireEvent.click(getByRole('button', { name: 'Clear company search' }));
        expect(queryByTestId('recon-card-1001')).toBeNull();
        expect(queryByTestId('recon-card-1002')).toBeNull();
    }, 15000);

    it('restores the most recent cached recon run from user-scoped localStorage on mount without re-fetching', () => {
        window.localStorage.setItem(
            'jobpilot_recon_history_v1',
            JSON.stringify([
                {
                    id: 'theworker:/company/interviews/ACME/ACME',
                    savedAt: Date.now(),
                    label: 'ACME',
                    companyQuery: 'ACME',
                    targets: [{ source: 'theworker', sourceId: '/company/interviews/ACME/ACME', displayName: 'ACME מערכות' }],
                    applicationId: null,
                    roleInput: '',
                    keywordsInput: '',
                    result: {
                        sources: { theworker: { status: 'ok', count: 1 } },
                        targetResults: [],
                        totalCount: 1,
                        items: [
                            {
                                source: 'theworker',
                                externalId: '999',
                                companyDisplay: 'ACME מערכות',
                                role: 'מפתח C#',
                                questions: 'Cached question',
                                processDetails: 'Cached process',
                                answers: [],
                            },
                        ],
                    },
                },
            ])
        );

        const { getByTestId } = renderWithProviders(<ReconPage />);
        expect(mockGather).not.toHaveBeenCalled();
        expect(getByTestId('recon-card-999')).toBeTruthy();
    });

    it('blocks search and shows regional availability card for non-Israel timezone users', async () => {
        mockUseSettings.mockReturnValue({
            settings: { timezone: 'America/New_York' },
            loading: false,
        });

        const navSpy = vi.fn();
        window.addEventListener('jobpilot:navigate', navSpy);
        try {
            const { getByTestId, getByRole, queryByLabelText } = renderWithProviders(
                <ReconPage initialReconDraft={{ appId: 10, company: 'ACME', role: 'SWE' }} />
            );

            const card = getByTestId('recon-region-unavailable');
            expect(card.textContent).toMatch(/isn't available in your region yet/i);
            expect(card.textContent).toMatch(/Eastern Time \(US\)/i);
            expect(queryByLabelText('Search company name')).toBeNull();

            // Wait past the 220ms suggest debounce and ensure zero network calls fired
            await new Promise((r) => setTimeout(r, 260));
            expect(mockSuggest).not.toHaveBeenCalled();
            expect(mockGather).not.toHaveBeenCalled();

            fireEvent.click(getByRole('button', { name: /Change Timezone in Settings/i }));
            expect(navSpy).toHaveBeenCalledTimes(1);
            expect(navSpy.mock.calls[0][0].detail).toEqual({
                tab: 'settings',
                settingsTab: 'general',
            });
        } finally {
            window.removeEventListener('jobpilot:navigate', navSpy);
        }
    });
});
