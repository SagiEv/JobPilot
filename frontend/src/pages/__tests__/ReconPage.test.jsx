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
                COMPANY: 'IBI',
                ROLE_ID: 'C# Backend Developer',
                INFO: 'C#, .NET, SQL, LeetCode algorithms',
                STATUS: 'Interviewing',
            },
            {
                id: 11,
                COMPANY: 'IBI',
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

vi.mock('../../services/reconService', () => ({
    suggestReconCompanies: (...args) => mockSuggest(...args),
    gatherReconInterviews: (...args) => mockGather(...args),
}));

describe('ReconPage', () => {
    const writeTextMock = vi.fn();

    beforeEach(() => {
        window.localStorage.clear();
        vi.clearAllMocks();
        writeTextMock.mockResolvedValue(undefined);
        Object.defineProperty(navigator, 'clipboard', {
            value: { writeText: writeTextMock },
            configurable: true,
        });

        mockSuggest.mockResolvedValue({
            query: 'IBI',
            sources: { theworker: { status: 'ok', count: 2 } },
            suggestions: [
                {
                    source: 'theworker',
                    sourceId: '/company/interviews/IBI בית השקעות/IBI investment house',
                    displayName: 'IBI בית השקעות',
                    englishAlias: 'IBI investment house',
                    matchScore: 0.95,
                },
                {
                    source: 'theworker',
                    sourceId: '/company/interviews/אי.בי.אי בית השקעות/Ibi',
                    displayName: 'אי.בי.אי בית השקעות',
                    englishAlias: 'Ibi',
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
                    sourceId: '/company/interviews/IBI בית השקעות/IBI investment house',
                    displayName: 'IBI בית השקעות',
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
                    externalId: '66342',
                    companyDisplay: 'IBI בית השקעות',
                    role: 'מפתח C#',
                    interviewDate: 'יולי 2024',
                    postedDate: '01.05.2026',
                    processDetails: 'ראיון טכני בזום',
                    questions: 'שאלות C# וליטקוד',
                    answers: ['תשובה לדוגמה'],
                    sourceUrl: 'https://www.theworker.co.il/company/interviews/IBI',
                    relevance: null,
                },
                {
                    source: 'theworker',
                    externalId: '65127',
                    companyDisplay: 'IBI בית השקעות',
                    role: 'מתפעל',
                    interviewDate: 'אוקטובר 2025',
                    postedDate: '14.11.2025',
                    processDetails: 'מבחני פסיפס',
                    questions: 'ספר על עצמך',
                    answers: [],
                    sourceUrl: 'https://www.theworker.co.il/company/interviews/IBI',
                    relevance: null,
                },
            ],
        });
    });

    it('keeps relevance null when unlinked, supports multi-app live re-scoring, copy to clipboard, and multi-select bulk actions', async () => {
        const { getByLabelText, getByRole, getByTestId, queryByTestId, queryByRole } = renderWithProviders(<ReconPage />);

        const input = getByLabelText('Search company name');
        fireEvent.change(input, { target: { value: 'IBI' } });

        await waitFor(() => {
            expect(mockSuggest).toHaveBeenCalledWith(expect.objectContaining({ query: 'IBI' }));
        });

        // Both tracked IBI applications appear as 1-click switcher chips
        expect(getByRole('button', { name: /C# Backend Developer/i })).toBeTruthy();
        expect(getByRole('button', { name: /Operations Specialist/i })).toBeTruthy();

        const option = await waitFor(() => getByRole('option', { name: /IBI בית השקעות/i }));
        fireEvent.click(option);
        fireEvent.click(getByRole('button', { name: /Get Intel/i }));

        await waitFor(() => {
            expect(mockGather).toHaveBeenCalledTimes(1);
            expect(getByTestId('recon-card-66342')).toBeTruthy();
            expect(getByTestId('recon-card-65127')).toBeTruthy();
        });

        // No application linked yet -> relevance badges hidden & Most Relevant not in sort options
        expect(queryByTestId('recon-score-66342')).toBeNull();
        const sortSelect = getByLabelText('Sort interview reports');
        expect(Array.from(sortSelect.options).map((o) => o.value)).not.toContain('relevance');

        // Click first IBI application chip -> live client-side re-scoring with 0 extra gather calls
        fireEvent.click(getByRole('button', { name: /C# Backend Developer/i }));
        expect(mockGather).toHaveBeenCalledTimes(1);
        expect(getByTestId('recon-score-66342').textContent).toMatch(/Strong Match/i);
        expect(Array.from(sortSelect.options).map((o) => o.value)).toContain('relevance');

        // Star the C# card, switch to Starred tab, and Copy Starred to clipboard
        const devCard = getByTestId('recon-card-66342');
        fireEvent.click(devCard.querySelector('button[aria-label="Star interview"]'));
        fireEvent.click(getByRole('tab', { name: /Starred \(1\)/ }));
        fireEvent.click(getByRole('button', { name: /Copy Starred \(1\)/ }));

        await waitFor(() => {
            expect(writeTextMock).toHaveBeenCalledTimes(1);
        });
        expect(writeTextMock.mock.calls[0][0]).toContain('מפתח C#');
        expect(writeTextMock.mock.calls[0][0]).toContain('C# Backend Developer');

        // Switch to second IBI application -> global per-user stars stay preserved across applications
        fireEvent.click(getByRole('button', { name: /Operations Specialist/i }));
        expect(getByRole('tab', { name: /Starred \(1\)/ })).toBeTruthy();

        // Switch to Active, multi-select both cards, verify Clear selection label, and bulk Hide (2)
        fireEvent.click(getByRole('tab', { name: /Active \(2\)/ }));
        fireEvent.click(getByLabelText('Select מפתח C#'));
        fireEvent.click(getByLabelText('Select מתפעל'));

        expect(getByRole('region', { name: 'Bulk actions' })).toBeTruthy();
        expect(getByRole('button', { name: 'Clear selection' })).toBeTruthy();
        fireEvent.click(getByRole('button', { name: 'Hide (2)' }));

        expect(queryByRole('region', { name: 'Bulk actions' })).toBeNull();
        expect(getByRole('tab', { name: /Active \(0\)/ })).toBeTruthy();
        expect(getByRole('tab', { name: /Hidden \(2\)/ })).toBeTruthy();

        // Recent dropdown button in topbar + Refresh button in toolbar + canonical label in localStorage
        expect(window.localStorage.getItem('jobpilot_recon_history_v1')).toContain('IBI בית השקעות');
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
        expect(queryByTestId('recon-card-66342')).toBeNull();
        expect(queryByTestId('recon-card-65127')).toBeNull();
    });

    it('restores the most recent cached recon run from user-scoped localStorage on mount without re-fetching', () => {
        window.localStorage.setItem(
            'jobpilot_recon_history_v1',
            JSON.stringify([
                {
                    id: 'theworker:/company/interviews/IBI/IBI',
                    savedAt: Date.now(),
                    label: 'IBI',
                    companyQuery: 'IBI',
                    targets: [{ source: 'theworker', sourceId: '/company/interviews/IBI/IBI', displayName: 'IBI בית השקעות' }],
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
                                companyDisplay: 'IBI בית השקעות',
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
});
