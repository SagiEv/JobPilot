import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ErrorBoundary from '../ErrorBoundary';

const Boom = ({ error }) => {
    throw error;
};

describe('ErrorBoundary', () => {
    let consoleErrorSpy;

    beforeEach(() => {
        consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    afterEach(() => {
        consoleErrorSpy.mockRestore();
    });

    it('renders children normally when no error is thrown', () => {
        render(
            <ErrorBoundary>
                <div>Healthy content</div>
            </ErrorBoundary>
        );
        expect(screen.getByText('Healthy content')).toBeInTheDocument();
        expect(screen.queryByTestId('error-boundary-fallback')).not.toBeInTheDocument();
    });

    it('catches uncaught render errors and allows resetting via Try Again', () => {
        let shouldThrow = true;
        const Flaky = () => {
            if (shouldThrow) throw new Error('Render crash');
            return <div>Recovered view</div>;
        };

        render(
            <ErrorBoundary>
                <Flaky />
            </ErrorBoundary>
        );

        expect(screen.getByTestId('error-boundary-fallback')).toBeInTheDocument();
        expect(screen.getByRole('heading', { name: /Something went wrong/i })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Reload Page' })).toBeInTheDocument();

        shouldThrow = false;
        fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
        expect(screen.getByText('Recovered view')).toBeInTheDocument();
    });

    it('shows dedicated update copy when catching a dynamic import chunk error', () => {
        render(
            <ErrorBoundary>
                <Boom error={new Error('Failed to fetch dynamically imported module: /assets/TutorialsPage.js')} />
            </ErrorBoundary>
        );

        expect(screen.getByRole('heading', { name: /new version of JobPilot is available/i })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Reload Page' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Try Again' })).not.toBeInTheDocument();
    });
});
