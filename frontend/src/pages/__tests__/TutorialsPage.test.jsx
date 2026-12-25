import React from 'react';
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TutorialsPage from '../TutorialsPage';
import { TUTORIAL_SECTIONS, TUTORIAL_FAQS } from '../../data/tutorialsContent';

describe('TutorialsPage', () => {
    beforeEach(() => {
        window.history.replaceState(null, '', '/tutorials');
    });

    it('renders the Welcome guide, sidebar chapters, and hero quick search chips', () => {
        render(<TutorialsPage />);

        expect(screen.getByTestId('tutorials-page')).toBeInTheDocument();
        expect(screen.getByRole('heading', { level: 1, name: /Welcome & Quick Start/i })).toBeInTheDocument();
        expect(screen.getByTestId('tutorials-search-input')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Gmail forwarding' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /Open App/i })).toHaveAttribute('href', '/');
    });

    it('navigates between sidebar guides and renders interactive Notifications <-> Applications Table sync mockup', async () => {
        const user = userEvent.setup();
        render(<TutorialsPage />);

        await user.click(screen.getByRole('button', { name: 'Dashboard' }));
        expect(screen.getByRole('heading', { level: 1, name: /Dashboard & Live Notifications/i })).toBeInTheDocument();

        const syncMockup = screen.getByTestId('mockup-notifications-sync');
        // Initially 3 rows (Stripe, Figma, Wiz); Monday.com is pending suggestion
        expect(within(syncMockup).getByText('Applications Table (3 rows)')).toBeInTheDocument();

        // Confirm Suggested application -> Monday.com appears in Applications Table
        await user.click(within(syncMockup).getByRole('button', { name: '+ Add Application' }));
        expect(within(syncMockup).getByText('Applications Table (4 rows)')).toBeInTheDocument();

        // Undo Rejected status on Figma -> flips to Applied
        await user.click(within(syncMockup).getByRole('button', { name: 'Undo Status' }));
        expect(within(syncMockup).getByText('Reverted to Applied')).toBeInTheDocument();
    });

    it('renders interactive New Application Fetch Auto-Fill mockup and blocked-site SnapJob fallback', async () => {
        const user = userEvent.setup();
        render(<TutorialsPage />);

        await user.click(screen.getByRole('button', { name: 'Applications Tracker' }));
        const mockup = screen.getByTestId('mockup-new-app-autofill');

        await user.click(within(mockup).getByRole('button', { name: 'Fetch Auto-Fill' }));
        expect(within(mockup).getByText(/Auto-filled 4 empty fields/i)).toBeInTheDocument();
        expect(within(mockup).getByText('Wiz')).toBeInTheDocument();

        // Switch to Blocked Site -> SnapJob fallback
        await user.click(within(mockup).getByRole('tab', { name: /Blocked Site/i }));
        await user.click(within(mockup).getByRole('button', { name: 'Fetch Auto-Fill' }));
        expect(within(mockup).getByText(/blocks server-side scraping/i)).toBeInTheDocument();

        await user.click(within(mockup).getByRole('button', { name: /Simulate SnapJob Paste/i }));
        expect(within(mockup).getByText('Datadog')).toBeInTheDocument();
    });

    it('renders interactive Interview Insight form -> Company Dossier mockup', async () => {
        const user = userEvent.setup();
        render(<TutorialsPage />);

        await user.click(screen.getByRole('button', { name: 'Interview Insights' }));
        const mockup = screen.getByTestId('mockup-interview-dossier');

        // Switch Decision to Failed and verify tab reflects change
        await user.click(within(mockup).getByRole('button', { name: '✕ Failed' }));
        expect(within(mockup).getByRole('tab', { name: '✕ Technical' })).toBeInTheDocument();

        // Switch to All Rounds tab
        await user.click(within(mockup).getByRole('tab', { name: 'All Rounds' }));
        expect(within(mockup).getByText('Keep Doing (3)')).toBeInTheDocument();
        expect(within(mockup).getByText('To Improve (3)')).toBeInTheDocument();
    });

    it('filters guides & FAQs via global full-text search and jumps directly to an expanded FAQ answer', async () => {
        const user = userEvent.setup();
        render(<TutorialsPage />);

        const searchInput = screen.getByTestId('tutorials-search-input');
        await user.type(searchInput, 'forwarding xml');

        const results = screen.getByTestId('tutorials-search-results');
        expect(within(results).getByText(/Q&A & Troubleshooting/i)).toBeInTheDocument();

        // Click matching FAQ result -> navigates to FAQ section with that answer expanded
        await user.click(within(results).getByRole('button', { name: /Why didn't Gmail automatically enable forwarding/i }));
        expect(screen.getByTestId('tutorials-faq-section')).toBeInTheDocument();
        expect(screen.getByText(/Settings → Forwarding and POP\/IMAP BEFORE importing/i)).toBeInTheDocument();
    });

    it('supports URL hash deep linking directly to a section', () => {
        window.history.replaceState(null, '', '/tutorials#settings-email');
        render(<TutorialsPage />);

        expect(screen.getByRole('heading', { level: 1, name: /Email Auto-Sync & Forwarding Filters/i })).toBeInTheDocument();
    });

    it('contains all 15 planned tutorial sections and comprehensive FAQs', () => {
        expect(TUTORIAL_SECTIONS.length).toBe(15);
        expect(TUTORIAL_FAQS.length).toBeGreaterThanOrEqual(16);
    });
});
