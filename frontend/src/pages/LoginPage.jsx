import { useToast } from '../components/ToastProvider';

import React, { useState, useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { authService, handleRedirectSession } from '../services/authService';
import { prefetchInitialData } from '../services/prefetchService';
import { generateNoncePair, loadGoogleIdentityScript } from '../utils/googleIdentity';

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
            <h2>{isRegistering ? 'Create Account' : 'Welcome Back'}</h2>

            {error && <p style={styles.error}>{error}</p>}

            <form onSubmit={handleSubmit} style={styles.form}>
                <input
                    type="email"
                    placeholder="Email Address"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    style={styles.input}
                />
                <input
                    type="password"
                    placeholder="Password"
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
                    <img src="https://upload.wikimedia.org/wikipedia/commons/thumb/c/c1/Google_%22G%22_logo.svg/40px-Google_%22G%22_logo.svg.png" alt="G" style={{ width: 18, marginRight: 10 }} />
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
        </div>
    );
};

const styles = {
    card: {
        background: 'white',
        padding: '2.5rem',
        borderRadius: '12px',
        boxShadow: '0 10px 25px rgba(0,0,0,0.2)',
        width: '100%',
        maxWidth: '400px',
        textAlign: 'center'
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
    link: { color: '#007bff', cursor: 'pointer', textDecoration: 'underline' }
};

export default LoginPage;