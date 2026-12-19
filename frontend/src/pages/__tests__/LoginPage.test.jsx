import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import LoginPage from '../LoginPage';
import { authService, handleRedirectSession } from '../../services/authService';
import { prefetchInitialData } from '../../services/prefetchService';
import { generateNoncePair, loadGoogleIdentityScript } from '../../utils/googleIdentity';

const mockAddToast = vi.fn();

vi.mock('../../services/authService', () => ({
    authService: {
        login: vi.fn(),
        signup: vi.fn(),
        loginWithGoogle: vi.fn(),
        loginWithGoogleIdToken: vi.fn(),
    },
    handleRedirectSession: vi.fn(),
}));

vi.mock('../../services/prefetchService', () => ({
    prefetchInitialData: vi.fn(),
}));

vi.mock('../../utils/googleIdentity', () => ({
    generateNoncePair: vi.fn(),
    loadGoogleIdentityScript: vi.fn(),
}));

vi.mock('../../components/ToastProvider', () => ({
    useToast: () => ({ addToast: mockAddToast }),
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
        vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '');
        handleRedirectSession.mockResolvedValue(null);
    });

    afterEach(() => {
        vi.unstubAllEnvs();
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

    it('renders GIS button when VITE_GOOGLE_CLIENT_ID is set and signs in via signInWithIdToken', async () => {
        vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'test-google-client-id.apps.googleusercontent.com');
        let capturedCallback = null;
        const mockGoogleId = {
            initialize: vi.fn(({ callback }) => { capturedCallback = callback; }),
            renderButton: vi.fn(),
        };
        loadGoogleIdentityScript.mockResolvedValue(mockGoogleId);
        generateNoncePair.mockResolvedValue({ rawNonce: 'raw-nonce-1', hashedNonce: 'hashed-nonce-1' });
        authService.loginWithGoogleIdToken.mockResolvedValue({ id: 'google-user-1' });
        prefetchInitialData.mockImplementation(() => new Promise(() => {}));

        const dispatchSpy = vi.spyOn(window, 'dispatchEvent');
        renderLogin();

        await waitFor(() => {
            expect(mockGoogleId.initialize).toHaveBeenCalledWith(
                expect.objectContaining({
                    client_id: 'test-google-client-id.apps.googleusercontent.com',
                    nonce: 'hashed-nonce-1',
                    ux_mode: 'popup',
                })
            );
            expect(mockGoogleId.renderButton).toHaveBeenCalledTimes(1);
        });

        await act(async () => {
            await capturedCallback({ credential: 'mock-google-id-token' });
        });

        await waitFor(() => {
            expect(authService.loginWithGoogleIdToken).toHaveBeenCalledWith('mock-google-id-token', 'raw-nonce-1');
            expect(dispatchSpy).toHaveBeenCalledWith(
                expect.objectContaining({
                    type: 'jobpilot:navigate',
                    detail: 'dashboard',
                })
            );
        });
        dispatchSpy.mockRestore();
    });

    it('rotates nonce and shows error if Google ID token exchange fails', async () => {
        vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'test-google-client-id.apps.googleusercontent.com');
        let capturedCallback = null;
        const mockGoogleId = {
            initialize: vi.fn(({ callback }) => { capturedCallback = callback; }),
            renderButton: vi.fn(),
        };
        loadGoogleIdentityScript.mockResolvedValue(mockGoogleId);
        generateNoncePair
            .mockResolvedValueOnce({ rawNonce: 'raw-1', hashedNonce: 'hash-1' })
            .mockResolvedValueOnce({ rawNonce: 'raw-2', hashedNonce: 'hash-2' });
        authService.loginWithGoogleIdToken.mockRejectedValue(new Error('Invalid Google token'));

        renderLogin();

        await waitFor(() => expect(mockGoogleId.initialize).toHaveBeenCalledTimes(1));

        await act(async () => {
            await capturedCallback({ credential: 'bad-token' });
        });

        await waitFor(() => {
            expect(screen.getByText('Invalid Google token')).toBeInTheDocument();
            expect(mockGoogleId.initialize).toHaveBeenCalledTimes(2);
            expect(mockGoogleId.initialize).toHaveBeenLastCalledWith(
                expect.objectContaining({ nonce: 'hash-2' })
            );
        });
    });

    it('falls back to OAuth redirect button if GIS script fails to load', async () => {
        vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'test-google-client-id.apps.googleusercontent.com');
        loadGoogleIdentityScript.mockRejectedValue(new Error('Blocked by extension'));
        generateNoncePair.mockResolvedValue({ rawNonce: 'raw-1', hashedNonce: 'hash-1' });

        renderLogin();

        const fallbackButton = await screen.findByRole('button', { name: /Continue with Google/i });
        fireEvent.click(fallbackButton);
        expect(authService.loginWithGoogle).toHaveBeenCalledTimes(1);
    });

    it('shows Google Sign-In hint when password login returns Invalid login credentials', async () => {
        authService.login.mockRejectedValue({
            response: { data: { error: 'Invalid login credentials' } },
        });

        renderLogin();

        fireEvent.change(screen.getByPlaceholderText('Email Address'), { target: { value: 'user@gmail.com' } });
        fireEvent.change(screen.getByPlaceholderText('Password'), { target: { value: 'wrongpass' } });
        fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));

        expect(
            await screen.findByText(/If you signed up with Google, use Google Sign-In below\./i)
        ).toBeInTheDocument();
    });

    it('shows non-leaking guidance toast when signup returns empty identities array', async () => {
        authService.signup.mockResolvedValue({ user: { id: 'u-1', identities: [] } });

        renderLogin();

        fireEvent.click(screen.getByText('Sign Up'));
        fireEvent.change(screen.getByPlaceholderText('Email Address'), { target: { value: 'existing@gmail.com' } });
        fireEvent.change(screen.getByPlaceholderText('Password'), { target: { value: 'secret123' } });
        fireEvent.click(screen.getByRole('button', { name: 'Sign Up' }));

        await waitFor(() => {
            expect(mockAddToast).toHaveBeenCalledWith(
                expect.stringContaining('including via Google'),
                'info'
            );
        });
    });
});
