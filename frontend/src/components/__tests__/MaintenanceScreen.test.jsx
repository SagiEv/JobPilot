import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import MaintenanceScreen from '../MaintenanceScreen';

describe('MaintenanceScreen', () => {
    it('renders maintenance copy, custom message/ETA, countdown, and links', () => {
        const onRetry = vi.fn();
        render(
            <MaintenanceScreen
                isOffline={false}
                isRetrying={false}
                nextRetryInSec={24}
                lastCheckedAt={new Date('2026-12-25T10:15:00Z')}
                maintenanceMessage="Planned upgrade in progress."
                maintenanceEta="5 minutes"
                onRetry={onRetry}
            />
        );

        expect(screen.getByTestId('maintenance-screen')).toBeInTheDocument();
        expect(screen.getByRole('img', { name: 'JobPilot' })).toHaveAttribute('src', '/icon.ico');
        expect(screen.getByRole('heading', { name: /under maintenance/i })).toBeInTheDocument();
        expect(screen.getByText('Planned upgrade in progress.')).toBeInTheDocument();
        expect(screen.getByTestId('maintenance-eta')).toHaveTextContent('5 minutes');
        expect(screen.getByText(/Retrying automatically in 24s/i)).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /Browse Tutorials/i })).toHaveAttribute('href', '/tutorials');
        expect(screen.getByRole('link', { name: /Why am I seeing this/i })).toHaveAttribute('href', '/tutorials/errors/under-maintenance');

        fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
        expect(onRetry).toHaveBeenCalledTimes(1);
    });

    it('renders offline copy when browser has no internet connection', () => {
        render(<MaintenanceScreen isOffline onRetry={vi.fn()} />);

        expect(screen.getByRole('heading', { name: /No internet connection/i })).toBeInTheDocument();
        expect(screen.getByText('Offline')).toBeInTheDocument();
        expect(screen.getByText(/Waiting for your internet connection/i)).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /Why am I seeing this/i })).toHaveAttribute('href', '/tutorials/errors/no-internet-connection');
    });

    it('shows paused message and disables Try Again during cooldown or active check', () => {
        const { rerender } = render(
            <MaintenanceScreen
                autoRetryPaused
                retryCooldownSec={2}
                onRetry={vi.fn()}
            />
        );

        expect(screen.getByText(/Auto-retry paused/i)).toBeInTheDocument();
        const cooldownBtn = screen.getByRole('button', { name: 'Try Again (2s)' });
        expect(cooldownBtn).toBeDisabled();

        rerender(<MaintenanceScreen isRetrying onRetry={vi.fn()} />);
        expect(screen.getByRole('button', { name: /Checking/i })).toBeDisabled();
    });
});
