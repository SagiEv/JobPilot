import React from 'react';
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TutorialsPage from '../TutorialsPage';
import { TUTORIAL_SECTIONS, TUTORIAL_FAQS, TUTORIAL_ERRORS } from '../../data/tutorialsContent';

describe('TutorialsPage', () => {
    beforeEach(() => {
        window.history.replaceState(null, '', '/tutorials');
    });

    it('renders the Welcome guide, sidebar chapters, and hero quick search chips', () => {
        render(<TutorialsPage />);

        expect(screen.getByTestId('tutorials-page')).toBeInTheDocument();
        expect(screen.getByRole('img', { name: 'JobPilot' })).toHaveAttribute('src', '/icon.ico');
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
        expect(window.location.pathname).toBe('/tutorials/dashboard');
        expect(window.location.hash).toBe('');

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

    it('supports clean path deep links and upgrades legacy hash URLs', () => {
        window.history.replaceState(null, '', '/tutorials/email-sync');
        const { unmount } = render(<TutorialsPage />);
        expect(screen.getByRole('heading', { level: 1, name: /Email Auto-Sync & Forwarding Filters/i })).toBeInTheDocument();
        unmount();

        window.history.replaceState(null, '', '/tutorials#settings-email');
        render(<TutorialsPage />);
        expect(screen.getByRole('heading', { level: 1, name: /Email Auto-Sync & Forwarding Filters/i })).toBeInTheDocument();
        expect(window.location.pathname).toBe('/tutorials/email-sync');
        expect(window.location.hash).toBe('');
    });

    it('surfaces matching error messages via global search and jumps directly to the expanded error card', async () => {
        const user = userEvent.setup();
        render(<TutorialsPage />);

        const searchInput = screen.getByTestId('tutorials-search-input');
        await user.type(searchInput, 'bot/security check');

        const results = screen.getByTestId('tutorials-search-results');
        expect(within(results).getByText(/Error Messages & Fixes/i)).toBeInTheDocument();

        await user.click(within(results).getByRole('button', { name: /Job Link Fetch Auto-Fill Blocked or Unavailable/i }));
        expect(screen.getByTestId('tutorials-errors-section')).toBeInTheDocument();
        expect(window.location.pathname).toBe('/tutorials/errors/url-fetch-blocked');
        const targetCard = document.getElementById('url-fetch-blocked');
        expect(targetCard).not.toBeNull();
        expect(within(targetCard).getByText(/What Causes It/i)).toBeInTheDocument();
        expect(within(targetCard).getByText(/How to Fix It/i)).toBeInTheDocument();
    });

    it('supports direct /tutorials/errors/<slug> deep links and inline error filtering', async () => {
        const user = userEvent.setup();
        window.history.replaceState(null, '', '/tutorials/errors/imap-auth-failed');
        render(<TutorialsPage />);

        expect(screen.getByTestId('tutorials-errors-section')).toBeInTheDocument();
        expect(screen.getByText(/IMAP Test Connection \/ Authentication Failed/i)).toBeInTheDocument();
        expect(screen.getByText(/myaccount\.google\.com\/apppasswords/i)).toBeInTheDocument();

        const filterInput = screen.getByTestId('tutorials-errors-filter-input');
        await user.type(filterInput, '10 CV versions');
        const matchedCard = document.getElementById('cv-version-limit');
        expect(matchedCard).not.toBeNull();
        expect(matchedCard).toHaveTextContent(/10 CV Version Limit Reached/i);
        expect(document.getElementById('imap-auth-failed')).toBeNull();
    });

    it('contains all 16 tutorial sections, comprehensive FAQs, and error reference catalog', () => {
        expect(TUTORIAL_SECTIONS.length).toBe(16);
        expect(TUTORIAL_FAQS.length).toBeGreaterThanOrEqual(16);
        expect(TUTORIAL_ERRORS.length).toBeGreaterThanOrEqual(20);
    });
});
