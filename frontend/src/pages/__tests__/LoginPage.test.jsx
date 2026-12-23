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
        requestPasswordReset: vi.fn(),
        changePassword: vi.fn(),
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

const renderLogin = (props = {}) => {
    const queryClient = new QueryClient();
    return render(
        <QueryClientProvider client={queryClient}>
            <LoginPage {...props} />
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

    it('renders JobPilot branding with locked icon, privacy policy link, and inline Google SVG without external image hotlinking', () => {
        const { container } = renderLogin();

        expect(screen.getByText('JobPilot')).toBeInTheDocument();
        expect(screen.getByText('Job application & CV tracker')).toBeInTheDocument();
        expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument();

        const icon = screen.getByAltText('JobPilot');
        expect(icon).toHaveAttribute('draggable', 'false');
        expect(icon).toHaveStyle({ pointerEvents: 'none', userSelect: 'none' });

        const privacyLink = screen.getByRole('link', { name: 'Privacy Policy' });
        expect(privacyLink).toHaveAttribute('href', '/privacy.html');
        const termsLink = screen.getByRole('link', { name: 'Terms of Service' });
        expect(termsLink).toHaveAttribute('href', '/terms.html');
        expect(container.querySelector('img[src*="wikimedia"]')).toBeNull();
        expect(container.querySelector('button svg')).toBeInTheDocument();
    });

    it('supports Forgot Password flow and displays neutral response message', async () => {
        authService.requestPasswordReset.mockResolvedValue({
            ok: true,
            message: 'If a password-based account exists for this email, a password reset link has been sent.',
        });

        renderLogin();

        fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }));
        expect(screen.getByRole('heading', { name: 'Reset password' })).toBeInTheDocument();
        expect(screen.queryByPlaceholderText('Password')).not.toBeInTheDocument();

        fireEvent.change(screen.getByPlaceholderText('Email Address'), { target: { value: 'user@example.com' } });
        fireEvent.click(screen.getByRole('button', { name: 'Send Reset Link' }));

        expect(
            await screen.findByText(/If a password-based account exists for this email/i)
        ).toBeInTheDocument();
        expect(screen.getByRole('status')).toHaveStyle({ backgroundColor: '#eff6ff' });
        expect(authService.requestPasswordReset).toHaveBeenCalledWith('user@example.com');
    });

    it('validates invalid dotless email like abc@c on Forgot Password without calling backend and clears error on edit', async () => {
        renderLogin();

        fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }));
        const emailInput = screen.getByPlaceholderText('Email Address');
        fireEvent.change(emailInput, { target: { value: 'abc@c' } });
        fireEvent.click(screen.getByRole('button', { name: 'Send Reset Link' }));

        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent('Please enter a valid email address.');
        expect(alert.textContent).not.toContain('Invalid request data');
        expect(authService.requestPasswordReset).not.toHaveBeenCalled();

        fireEvent.change(emailInput, { target: { value: 'abc@c.com' } });
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('renders Set new password form in recovery mode and invokes onRecoveryComplete on submit', async () => {
        authService.changePassword.mockResolvedValue({ user: { id: 'u-1' } });
        const onRecoveryComplete = vi.fn();

        renderLogin({ isPasswordRecovery: true, onRecoveryComplete });

        expect(screen.getByRole('heading', { name: 'Set new password' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /Continue with Google/i })).not.toBeInTheDocument();

        fireEvent.change(screen.getByPlaceholderText('New Password'), { target: { value: 'newSecurePass123' } });
        fireEvent.change(screen.getByPlaceholderText('Confirm New Password'), { target: { value: 'newSecurePass123' } });
        fireEvent.click(screen.getByRole('button', { name: 'Update Password' }));

        await waitFor(() => {
            expect(authService.changePassword).toHaveBeenCalledWith('newSecurePass123');
            expect(onRecoveryComplete).toHaveBeenCalledTimes(1);
        });
    });

    it('shows clear message when recovery link hash contains otp_expired error', () => {
        window.history.pushState({}, '', '/#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired');

        renderLogin();

        expect(
            screen.getByText(/This password reset link has expired or was already used/i)
        ).toBeInTheDocument();
        window.history.pushState({}, '', '/');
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

        expect(screen.getByTestId('google-signin-button-container')).toHaveStyle({ height: '44px' });

        await waitFor(() => {
            expect(mockGoogleId.initialize).toHaveBeenCalledWith(
                expect.objectContaining({
                    client_id: 'test-google-client-id.apps.googleusercontent.com',
                    nonce: 'hashed-nonce-1',
                    ux_mode: 'popup',
                    use_fedcm_for_button: true,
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

    it('renders GIS container with overflow visible and width headroom so active blue border is never clipped', async () => {
        vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'test-google-client-id.apps.googleusercontent.com');
        const mockGoogleId = {
            initialize: vi.fn(),
            renderButton: vi.fn(),
        };
        loadGoogleIdentityScript.mockResolvedValue(mockGoogleId);
        generateNoncePair.mockResolvedValue({ rawNonce: 'raw-1', hashedNonce: 'hash-1' });

        renderLogin();

        const container = screen.getByTestId('google-signin-button-container');
        expect(container).toHaveStyle({ overflow: 'visible' });

        await waitFor(() => {
            expect(mockGoogleId.renderButton).toHaveBeenCalledWith(
                container,
                expect.objectContaining({ width: 316 })
            );
        });
    });

    it('offers a redirect fallback link below the GIS button when popups are blocked', async () => {
        vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'test-google-client-id.apps.googleusercontent.com');
        const mockGoogleId = {
            initialize: vi.fn(),
            renderButton: vi.fn(),
        };
        loadGoogleIdentityScript.mockResolvedValue(mockGoogleId);
        generateNoncePair.mockResolvedValue({ rawNonce: 'raw-1', hashedNonce: 'hash-1' });

        renderLogin();

        const redirectLink = await screen.findByRole('button', { name: /Popup blocked\? Use Google redirect instead/i });
        fireEvent.click(redirectLink);
        expect(authService.loginWithGoogle).toHaveBeenCalledTimes(1);
    });
});
