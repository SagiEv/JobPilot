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

const LoginPage = () => {
    const queryClient = useQueryClient();
    const { addToast } = useToast();
    const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim() || '';
    const googleButtonRef = useRef(null);
    const [isRegistering, setIsRegistering] = useState(false);
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [loading, setLoading] = useState(false);
    const [googleLoading, setGoogleLoading] = useState(false);
    const [gisFailed, setGisFailed] = useState(false);
    const [gisAttempt, setGisAttempt] = useState(0);
    const [error, setError] = useState(null);
    const showGisFallback = !googleClientId || gisFailed;

    // Handle the "Return" from fallback OAuth redirect
    useEffect(() => {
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
    }, [queryClient]);

    // Initialize Google Identity Services (signInWithIdToken flow with SHA-256 nonce)
    useEffect(() => {
        if (!googleClientId) {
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
                    callback: async (response) => {
                        if (!isActive) return;
                        if (!response?.credential) {
                            setError('Google Sign-In did not return a credential. Please try again.');
                            setGisAttempt((n) => n + 1);
                            return;
                        }
                        setGoogleLoading(true);
                        setError(null);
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
                const buttonWidth = Math.max(200, Math.min(360, measuredWidth));
                googleButtonRef.current.innerHTML = '';
                googleId.renderButton(googleButtonRef.current, {
                    type: 'standard',
                    theme: 'outline',
                    size: 'large',
                    text: isRegistering ? 'signup_with' : 'continue_with',
                    shape: 'rectangular',
                    width: buttonWidth
                });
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
    }, [googleClientId, gisAttempt, isRegistering, queryClient]);

    const handleSubmit = async (e) => {
        e.preventDefault();
        setLoading(true);
        setError(null);

        try {
            if (isRegistering) {
                const signupResult = await authService.signup(email, password);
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
                await authService.login(email, password);
                void prefetchInitialData(queryClient);
                // Signal App.jsx to unlock and go to dashboard immediately
                window.dispatchEvent(new CustomEvent('jobpilot:navigate', { detail: 'dashboard' }));
            }
        } catch (err) {
            const rawMsg = err.response?.data?.error || err.message || 'Authentication failed';
            if (!isRegistering && /invalid login credentials/i.test(rawMsg)) {
                setError('Invalid email or password. If you signed up with Google, use Google Sign-In below.');
            } else {
                setError(rawMsg);
            }
        } finally {
            setLoading(false);
        }
    };

    const handleGoogleFallback = async () => {
        setError(null);
        try {
            await authService.loginWithGoogle(window.location.origin);
        } catch {
            setError('Google Login failed');
        }
    };

    return (
        <div style={styles.card}>
            <div style={styles.brandHeader}>
                <img src="/icon.ico" alt="JobPilot" style={styles.brandIcon} />
                <div style={styles.brandTitle}>JobPilot</div>
                <p style={styles.brandSubtitle}>Career command center — Job application &amp; CV tracker</p>
            </div>

            <h2 style={styles.heading}>
                {isRegistering ? 'Create your JobPilot account' : 'Sign in to JobPilot'}
            </h2>

            {error && <p style={styles.error}>{error}</p>}

            <form onSubmit={handleSubmit} style={styles.form}>
                <input
                    type="email"
                    placeholder="Email Address"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    style={styles.input}
                />
                <input
                    type="password"
                    placeholder="Password"
                    autoComplete={isRegistering ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    style={styles.input}
                />
                <button type="submit" disabled={loading} style={styles.button}>
                    {loading ? 'Processing...' : isRegistering ? 'Sign Up' : 'Sign In'}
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
                    <div
                        ref={googleButtonRef}
                        data-testid="google-signin-button-container"
                        style={{
                            width: '100%',
                            display: 'flex',
                            justifyContent: 'center',
                            minHeight: '40px',
                            opacity: googleLoading ? 0.6 : 1,
                            pointerEvents: googleLoading ? 'none' : 'auto'
                        }}
                    />
                    {googleLoading && <p style={styles.googleStatus}>Signing in with Google...</p>}
                </div>
            )}

            <p style={styles.toggleText}>
                {isRegistering ? 'Already have an account?' : "Don't have an account?"}{' '}
                <span
                    onClick={() => {
                        setIsRegistering((prev) => !prev);
                        setError(null);
                    }}
                    style={styles.link}
                >
                    {isRegistering ? 'Sign In' : 'Sign Up'}
                </span>
            </p>

            <div style={styles.footer}>
                <a href="/privacy.html" target="_blank" rel="noopener noreferrer" style={styles.footerLink}>
                    Privacy Policy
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
        marginBottom: '1rem'
    },
    brandIcon: {
        width: '36px',
        height: '36px',
        marginBottom: '0.4rem'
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
        fontSize: '1.1rem',
        fontWeight: 600,
        color: '#1f2937',
        margin: '0.5rem 0 0.75rem'
    },
    form: { display: 'flex', flexDirection: 'column', gap: '1rem', marginTop: '1rem' },
    input: { padding: '0.8rem', borderRadius: '6px', border: '1px solid #ddd', fontSize: '1rem' },
    button: { padding: '0.8rem', backgroundColor: '#007bff', color: 'white', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' },
    googleButton: { display: 'flex', alignItems: 'center', width: '100%', boxSizing: 'border-box', justifyContent: 'center', padding: '0.8rem', backgroundColor: 'white', border: '1px solid #ddd', borderRadius: '6px', cursor: 'pointer', marginTop: '10px' },
    googleContainer: { display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%', marginTop: '10px' },
    googleStatus: { fontSize: '0.85rem', color: '#555', marginTop: '8px', marginBottom: 0 },
    error: { color: '#dc3545', fontSize: '0.9rem', marginBottom: '10px' },
    divider: { margin: '1.5rem 0', color: '#888', fontSize: '0.8rem' },
    toggleText: { marginTop: '1.5rem', fontSize: '0.9rem' },
    link: { color: '#007bff', cursor: 'pointer', textDecoration: 'underline' },
    footer: { marginTop: '1.25rem', paddingTop: '0.85rem', borderTop: '1px solid #f0f0f0', fontSize: '0.8rem' },
    footerLink: { color: '#6b7280', textDecoration: 'underline' }
};

export default LoginPage;