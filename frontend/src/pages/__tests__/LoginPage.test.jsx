import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import LoginPage from '../LoginPage';
import { authService, handleRedirectSession } from '../../services/authService';
import { prefetchInitialData } from '../../services/prefetchService';

vi.mock('../../services/authService', () => ({
    authService: {
        login: vi.fn(),
        signup: vi.fn(),
        loginWithGoogle: vi.fn(),
    },
    handleRedirectSession: vi.fn(),
}));

vi.mock('../../services/prefetchService', () => ({
    prefetchInitialData: vi.fn(),
}));

vi.mock('../../components/ToastProvider', () => ({
    useToast: () => ({ addToast: vi.fn() }),
}));

const renderLogin = () => {
    const queryClient = new QueryClient();
    return render(
        <QueryClientProvider client={queryClient}>
            <LoginPage />
        </QueryClientProvider>
    );
};

describe('LoginPage non-blocking navigation', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        handleRedirectSession.mockResolvedValue(null);
    });

    it('navigates to dashboard immediately after login without waiting for prefetchInitialData', async () => {
        authService.login.mockResolvedValue({ id: 'user-1' });
        // Never resolves — proves navigation does not block on background prefetch
        prefetchInitialData.mockImplementation(() => new Promise(() => {}));

        const dispatchSpy = vi.spyOn(window, 'dispatchEvent');
        renderLogin();

        fireEvent.change(screen.getByPlaceholderText('Email Address'), { target: { value: 'test@example.com' } });
        fireEvent.change(screen.getByPlaceholderText('Password'), { target: { value: 'secret123' } });
        fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));

        await waitFor(() => {
            expect(dispatchSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    type: 'jobpilot:navigate',
                    detail: 'dashboard',
                })
            );
        });
        expect(prefetchInitialData).toHaveBeenCalledTimes(1);
        dispatchSpy.mockRestore();
    });

    it('navigates to dashboard immediately on OAuth redirect without waiting for prefetchInitialData', async () => {
        handleRedirectSession.mockResolvedValue({ id: 'oauth-user' });
        prefetchInitialData.mockImplementation(() => new Promise(() => {}));

        const dispatchSpy = vi.spyOn(window, 'dispatchEvent');
        renderLogin();

        await waitFor(() => {
            expect(dispatchSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    type: 'jobpilot:navigate',
                    detail: 'dashboard',
                })
            );
        });
        expect(prefetchInitialData).toHaveBeenCalledTimes(1);
        dispatchSpy.mockRestore();
    });

    it('renders JobPilot branding, privacy policy link, and inline Google SVG without external image hotlinking', () => {
        const { container } = renderLogin();

        expect(screen.getByText('JobPilot')).toBeInTheDocument();
        expect(screen.getByText(/Job application & CV tracker/i)).toBeInTheDocument();
        const privacyLink = screen.getByRole('link', { name: 'Privacy Policy' });
        expect(privacyLink).toHaveAttribute('href', '/privacy.html');
        expect(container.querySelector('img[src*="wikimedia"]')).toBeNull();
        expect(container.querySelector('button svg')).toBeInTheDocument();
    });
});
