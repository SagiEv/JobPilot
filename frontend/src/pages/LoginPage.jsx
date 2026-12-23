import { useToast } from '../components/ToastProvider';

import React, { useState, useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { authService, handleRedirectSession } from '../services/authService';
import { prefetchInitialData } from '../services/prefetchService';
import { generateNoncePair, loadGoogleIdentityScript } from '../utils/googleIdentity';

const GoogleIcon = () => (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true" style={{ marginRight: 10, flexShrink: 0 }}>
        <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
        <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
        <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
        <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
);

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const getInitialAuthUrlError = () => {
    if (typeof window === 'undefined') return null;
    const searchParams = new globalThis.URLSearchParams(window.location.search);
    const hashParams = new globalThis.URLSearchParams(window.location.hash.replace(/^#/, ''));
    const errorCode = hashParams.get('error_code') || searchParams.get('error_code');
    const errorDesc = hashParams.get('error_description') || searchParams.get('error_description');
    const errorParam = hashParams.get('error') || searchParams.get('error');

    if (!errorCode && !errorParam) return null;
    if (errorCode === 'otp_expired' || /expired/i.test(errorDesc || '')) {
        return 'This password reset link has expired or was already used. Please request a new one.';
    }
    return errorDesc ? decodeURIComponent(errorDesc.replace(/\+/g, ' ')) : 'Authentication link is invalid or expired.';
};

const LoginPage = ({ isPasswordRecovery = false, onRecoveryComplete }) => {
    const queryClient = useQueryClient();
    const { addToast } = useToast();
    const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim() || '';
    const googleButtonRef = useRef(null);
    const [mode, setMode] = useState('login'); // 'login' | 'register' | 'forgot'
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [newPassword, setNewPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [loading, setLoading] = useState(false);
    const [googleLoading, setGoogleLoading] = useState(false);
    const [gisReady, setGisReady] = useState(false);
    const [gisFailed, setGisFailed] = useState(false);
    const [gisAttempt, setGisAttempt] = useState(0);
    const [error, setError] = useState(() => getInitialAuthUrlError());
    const [infoMessage, setInfoMessage] = useState(null);

    const isRegistering = mode === 'register';
    const isForgotPassword = mode === 'forgot';
    const showGisFallback = !googleClientId || gisFailed;

    // Clean any Supabase error hash/query params from the address bar after capturing them
    useEffect(() => {
        if (typeof window === 'undefined' || !window.history?.replaceState) return;
        const hasAuthError = getInitialAuthUrlError() !== null;
        if (hasAuthError) {
            window.history.replaceState({}, document.title, window.location.pathname);
        }
    }, []);

    // Handle the "Return" from fallback OAuth redirect (skip while resetting password)
    useEffect(() => {
        if (isPasswordRecovery) return undefined;
        let isMounted = true;
        const checkSession = async () => {
            const user = await handleRedirectSession();
            if (user && isMounted) {
                void prefetchInitialData(queryClient);
                // Signal App.jsx to unlock and go to dashboard immediately
                window.dispatchEvent(new CustomEvent('jobpilot:navigate', { detail: 'dashboard' }));
            }
        };
        checkSession();
        return () => { isMounted = false; };
    }, [queryClient, isPasswordRecovery]);

    // Initialize Google Identity Services (signInWithIdToken flow with SHA-256 nonce)
    useEffect(() => {
        if (!googleClientId || isPasswordRecovery) {
            return undefined;
        }

        let isActive = true;

        const initGoogleIdentity = async () => {
            try {
                const [googleId, { rawNonce, hashedNonce }] = await Promise.all([
                    loadGoogleIdentityScript(),
                    generateNoncePair()
                ]);
                if (!isActive || !googleButtonRef.current) return;

                googleId.initialize({
                    client_id: googleClientId,
                    nonce: hashedNonce,
                    ux_mode: 'popup',
                    use_fedcm_for_button: true,
                    callback: async (response) => {
                        if (!isActive) return;
                        if (!response?.credential) {
                            setError('Google Sign-In did not return a credential. Please try again.');
                            setGisAttempt((n) => n + 1);
                            return;
                        }
                        setGoogleLoading(true);
                        setError(null);
                        setInfoMessage(null);
                        try {
                            await authService.loginWithGoogleIdToken(response.credential, rawNonce);
                            if (!isActive) return;
                            void prefetchInitialData(queryClient);
                            window.dispatchEvent(new CustomEvent('jobpilot:navigate', { detail: 'dashboard' }));
                        } catch (err) {
                            if (!isActive) return;
                            setError(err?.message || 'Google Sign-In failed. Please try again.');
                            setGisAttempt((n) => n + 1);
                        } finally {
                            if (isActive) {
                                setGoogleLoading(false);
                            }
                        }
                    }
                });

                const measuredWidth = googleButtonRef.current.offsetWidth || 320;
                const buttonWidth = Math.max(200, Math.min(360, measuredWidth - 4));
                googleButtonRef.current.innerHTML = '';
                googleId.renderButton(googleButtonRef.current, {
                    type: 'standard',
                    theme: 'outline',
                    size: 'large',
                    text: isRegistering ? 'signup_with' : 'continue_with',
                    shape: 'rectangular',
                    width: buttonWidth
                });
                if (isActive) {
                    setGisReady(true);
                }
            } catch {
                if (isActive) {
                    setGisFailed(true);
                }
            }
        };

        void initGoogleIdentity();
        return () => {
            isActive = false;
        };
    }, [googleClientId, gisAttempt, isRegistering, isPasswordRecovery, queryClient]);

    const switchMode = (nextMode) => {
        setMode(nextMode);
        setError(null);
        setInfoMessage(null);
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError(null);
        setInfoMessage(null);

        const trimmedEmail = email.trim();
        if (!EMAIL_REGEX.test(trimmedEmail)) {
            setError('Please enter a valid email address.');
            return;
        }
        if (!isForgotPassword && !password) {
            setError('Please enter your password.');
            return;
        }
        if (isRegistering && password.length < 8) {
            setError('Password must be at least 8 characters.');
            return;
        }

        setLoading(true);
        try {
            if (isForgotPassword) {
                const res = await authService.requestPasswordReset(trimmedEmail);
                setInfoMessage(
                    res?.message ||
                    'If a password-based account exists for this email, a reset link has been sent. Please check your inbox and spam folder.'
                );
            } else if (isRegistering) {
                const signupResult = await authService.signup(trimmedEmail, password);
                const identities = signupResult?.user?.identities;
                if (Array.isArray(identities) && identities.length === 0) {
                    addToast(
                        'If this email is new, check your inbox to verify. If you already have an account (including via Google), sign in instead.',
                        'info'
                    );
                } else {
                    addToast('Check your email for verification!', 'info');
                }
            } else {
                await authService.login(trimmedEmail, password);
                void prefetchInitialData(queryClient);
                // Signal App.jsx to unlock and go to dashboard immediately
                window.dispatchEvent(new CustomEvent('jobpilot:navigate', { detail: 'dashboard' }));
            }
        } catch (err) {
            const rawMsg = err.response?.data?.error || err.message || 'Authentication failed';
            if (!isRegistering && !isForgotPassword && /invalid login credentials/i.test(rawMsg)) {
                setError('Invalid email or password. If you signed up with Google, use Google Sign-In below.');
            } else {
                setError(rawMsg);
            }
        } finally {
            setLoading(false);
        }
    };

    const handleRecoverySubmit = async (e) => {
        e.preventDefault();
        setError(null);

        if (newPassword.length < 8) {
            setError('Password must be at least 8 characters.');
            return;
        }
        if (newPassword !== confirmPassword) {
            setError('Passwords do not match.');
            return;
        }

        setLoading(true);
        try {
            await authService.changePassword(newPassword);
            addToast('Password updated successfully!', 'success');
            setNewPassword('');
            setConfirmPassword('');
            if (onRecoveryComplete) {
                onRecoveryComplete();
            } else {
                void prefetchInitialData(queryClient);
                window.dispatchEvent(new CustomEvent('jobpilot:navigate', { detail: 'dashboard' }));
            }
        } catch (err) {
            setError(err?.message || 'Failed to update password. Please request a new reset link.');
        } finally {
            setLoading(false);
        }
    };

    const handleGoogleFallback = async () => {
        setError(null);
        setInfoMessage(null);
        try {
            await authService.loginWithGoogle(window.location.origin);
        } catch {
            setError('Google Login failed');
        }
    };

    const headingText = isPasswordRecovery
        ? 'Set new password'
        : isForgotPassword
            ? 'Reset password'
            : isRegistering
                ? 'Create account'
                : 'Sign in';

    return (
        <div style={styles.card}>
            <div style={styles.brandHeader} onContextMenu={(e) => e.preventDefault()}>
                <img
                    src="/icon.ico"
                    alt="JobPilot"
                    draggable={false}
                    onContextMenu={(e) => e.preventDefault()}
                    onDragStart={(e) => e.preventDefault()}
                    style={styles.brandIcon}
                />
                <div style={styles.brandTitle}>JobPilot</div>
                <p style={styles.brandSubtitle}>Job application &amp; CV tracker</p>
            </div>

            <h2 style={styles.heading}>{headingText}</h2>

            {error && <p role="alert" style={styles.error}>{error}</p>}
            {infoMessage && <p role="status" style={styles.info}>{infoMessage}</p>}

            {isPasswordRecovery ? (
                <form onSubmit={handleRecoverySubmit} style={styles.form}>
                    <input
                        type="password"
                        placeholder="New Password"
                        autoComplete="new-password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        minLength={8}
                        required
                        style={styles.input}
                    />
                    <input
                        type="password"
                        placeholder="Confirm New Password"
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        minLength={8}
                        required
                        style={styles.input}
                    />
                    <button type="submit" disabled={loading} style={styles.button}>
                        {loading ? 'Updating...' : 'Update Password'}
                    </button>
                </form>
            ) : (
                <>
                        <form onSubmit={handleSubmit} noValidate style={styles.form}>
                            <input
                                type="email"
                                placeholder="Email Address"
                                autoComplete="email"
                                value={email}
                                onChange={(e) => {
                                    setEmail(e.target.value);
                                    if (error) setError(null);
                                    if (infoMessage) setInfoMessage(null);
                                }}
                                required
                                style={styles.input}
                            />
                            {!isForgotPassword && (
                                <input
                                    type="password"
                                    placeholder="Password"
                                    autoComplete={isRegistering ? 'new-password' : 'current-password'}
                                    value={password}
                                    onChange={(e) => {
                                        setPassword(e.target.value);
                                        if (error) setError(null);
                                    }}
                                    required
                                    style={styles.input}
                                />
                            )}
                            {mode === 'login' && (
                                <div style={styles.forgotRow}>
                                    <button
                                        type="button"
                                        onClick={() => switchMode('forgot')}
                                        style={styles.forgotLink}
                                    >
                                        Forgot password?
                                    </button>
                                </div>
                            )}
                            {isForgotPassword && (
                                <p style={styles.forgotHint}>
                                    For email &amp; password accounts only. Signed up with Google? Use Google Sign-In below.
                                </p>
                            )}
                            <button type="submit" disabled={loading} style={styles.button}>
                                {loading
                                    ? 'Processing...'
                                    : isForgotPassword
                                        ? 'Send Reset Link'
                                        : isRegistering
                                            ? 'Sign Up'
                                            : 'Sign In'}
                            </button>
                        </form>

                        <div style={styles.divider}>OR</div>

                        {showGisFallback ? (
                            <button type="button" onClick={handleGoogleFallback} disabled={loading || googleLoading} style={styles.googleButton}>
                                <GoogleIcon />
                                Continue with Google
                            </button>
                        ) : (
                            <div style={styles.googleContainer}>
                                <div style={styles.googleSlot}>
                                    {!gisReady && <div aria-hidden="true" style={styles.googlePlaceholder} />}
                                    <div
                                        ref={googleButtonRef}
                                        data-testid="google-signin-button-container"
                                        style={{
                                            width: '100%',
                                            height: '44px',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            overflow: 'visible',
                                            opacity: googleLoading ? 0.6 : 1,
                                            pointerEvents: googleLoading ? 'none' : 'auto'
                                        }}
                                    />
                                </div>
                                {googleLoading && <p style={styles.googleStatus}>Signing in with Google...</p>}
                                {gisReady && (
                                    <button
                                        type="button"
                                        onClick={handleGoogleFallback}
                                        disabled={loading || googleLoading}
                                        style={styles.googleRedirectLink}
                                    >
                                        Popup blocked? Use Google redirect instead
                                    </button>
                                )}
                            </div>
                        )}

                        <p style={styles.toggleText}>
                            {isForgotPassword ? (
                                <>
                                    Remember your password?{' '}
                                    <span onClick={() => switchMode('login')} style={styles.link}>
                                        Back to Sign In
                                    </span>
                                </>
                            ) : (
                                <>
                                    {isRegistering ? 'Already have an account?' : "Don't have an account?"}{' '}
                                    <span
                                        onClick={() => switchMode(isRegistering ? 'login' : 'register')}
                                        style={styles.link}
                                    >
                                        {isRegistering ? 'Sign In' : 'Sign Up'}
                                    </span>
                                </>
                            )}
                        </p>
                    </>
            )}

                    <div style={styles.footer}>
                        <a href="/privacy.html" target="_blank" rel="noopener noreferrer" style={styles.footerLink}>
                            Privacy Policy
                        </a>
                        <span style={styles.footerSep} aria-hidden="true">·</span>
                        <a href="/terms.html" target="_blank" rel="noopener noreferrer" style={styles.footerLink}>
                            Terms of Service
                        </a>
                    </div>
                </div>
            );
};

            const styles = {
                card: {
                background: 'white',
            padding: '2.25rem 2.5rem',
            borderRadius: '12px',
            boxShadow: '0 10px 25px rgba(0,0,0,0.2)',
            width: '100%',
            maxWidth: '400px',
            textAlign: 'center'
    },
            brandHeader: {
                display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            marginBottom: '1rem',
            userSelect: 'none'
    },
            brandIcon: {
                width: '36px',
            height: '36px',
            marginBottom: '0.4rem',
            pointerEvents: 'none',
            userSelect: 'none',
            WebkitUserDrag: 'none'
    },
            brandTitle: {
                fontSize: '1.35rem',
            fontWeight: 700,
            color: '#111827',
            letterSpacing: '-0.02em'
    },
            brandSubtitle: {
                fontSize: '0.82rem',
            color: '#6b7280',
            margin: '0.2rem 0 0'
    },
            heading: {
                fontSize: '1.05rem',
            fontWeight: 600,
            color: '#1f2937',
            margin: '0.4rem 0 0.75rem'
    },
            form: {display: 'flex', flexDirection: 'column', gap: '0.85rem', marginTop: '0.75rem' },
            input: {padding: '0.8rem', borderRadius: '6px', border: '1px solid #ddd', fontSize: '1rem' },
            forgotRow: {display: 'flex', justifyContent: 'flex-end', marginTop: '-0.35rem' },
            forgotLink: {
                background: 'none',
            border: 'none',
            padding: 0,
            color: '#007bff',
            fontSize: '0.82rem',
            cursor: 'pointer',
            textDecoration: 'underline'
    },
            forgotHint: {
                fontSize: '0.8rem',
            color: '#6b7280',
            margin: '0',
            textAlign: 'left',
            lineHeight: 1.4
    },
            button: {padding: '0.8rem', backgroundColor: '#007bff', color: 'white', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' },
            googleButton: {display: 'flex', alignItems: 'center', width: '100%', height: '44px', boxSizing: 'border-box', justifyContent: 'center', padding: '0 0.8rem', backgroundColor: 'white', border: '1px solid #ddd', borderRadius: '6px', cursor: 'pointer', marginTop: '10px' },
            googleContainer: {display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%', marginTop: '10px' },
            googleSlot: {position: 'relative', width: '100%', height: '44px', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'visible' },
            googlePlaceholder: {position: 'absolute', width: '100%', maxWidth: '320px', height: '40px', borderRadius: '4px', border: '1px solid #e5e7eb', backgroundColor: '#f9fafb', pointerEvents: 'none' },
            googleStatus: {fontSize: '0.85rem', color: '#555', marginTop: '8px', marginBottom: 0 },
            googleRedirectLink: {
                background: 'none',
                border: 'none',
                padding: 0,
                marginTop: '8px',
                color: '#6b7280',
                fontSize: '0.78rem',
                cursor: 'pointer',
                textDecoration: 'underline',
            },
            error: {
                color: '#b91c1c',
            backgroundColor: '#fef2f2',
            border: '1px solid #fecaca',
            borderRadius: '6px',
            padding: '0.65rem 0.75rem',
            fontSize: '0.84rem',
            margin: '0 0 10px',
            lineHeight: 1.45,
            textAlign: 'left'
    },
            info: {
            color: '#1e3a5f',
            backgroundColor: '#eff6ff',
            border: '1px solid #bfdbfe',
            borderRadius: '6px',
            padding: '0.65rem 0.75rem',
            fontSize: '0.84rem',
            margin: '0 0 10px',
            lineHeight: 1.45,
            textAlign: 'left'
    },
            divider: {margin: '1.35rem 0', color: '#888', fontSize: '0.8rem' },
            toggleText: {marginTop: '1.35rem', fontSize: '0.9rem' },
            link: {color: '#007bff', cursor: 'pointer', textDecoration: 'underline' },
            footer: {marginTop: '1.15rem', paddingTop: '0.85rem', borderTop: '1px solid #f0f0f0', fontSize: '0.8rem', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '0.5rem' },
            footerSep: {color: '#9ca3af' },
            footerLink: {color: '#6b7280', textDecoration: 'underline' }
};

            export default LoginPage;
