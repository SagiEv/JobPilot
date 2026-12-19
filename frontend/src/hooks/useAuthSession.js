import { useState, useEffect, useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { restoreSession } from '../services/authService';
import { supabase } from '../supabaseClient';
import { setAccessToken } from '../services/apiClient';
import { prefetchInitialData } from '../services/prefetchService';

const isRecoveryUrl = () => {
    if (typeof window === 'undefined') return false;
    const searchParams = new globalThis.URLSearchParams(window.location.search);
    const hashParams = new globalThis.URLSearchParams(window.location.hash.replace(/^#/, ''));
    const hasError = Boolean(
        searchParams.get('error') ||
        searchParams.get('error_code') ||
        hashParams.get('error') ||
        hashParams.get('error_code')
    );
    if (hasError) return false;
    return (
        searchParams.get('recovery') === '1' ||
        searchParams.get('type') === 'recovery' ||
        hashParams.get('type') === 'recovery'
    );
};

/**
 * Manages initial session restoration, Supabase token refresh sync,
 * password recovery interception, sign-out cache clearing, and initial data prefetching.
 */
export function useAuthSession() {
    const queryClient = useQueryClient();
    const [isAuthenticated, setIsAuthenticated] = useState(false);
    const [isPasswordRecovery, setIsPasswordRecovery] = useState(() => isRecoveryUrl());
    const [isInitialising, setIsInitialising] = useState(true);

    const completePasswordRecovery = useCallback(() => {
        setIsPasswordRecovery(false);
        if (typeof window !== 'undefined' && window.history?.replaceState) {
            window.history.replaceState({}, document.title, window.location.pathname);
        }
        void prefetchInitialData(queryClient);
        setIsAuthenticated(true);
    }, [queryClient]);

    useEffect(() => {
        const recoveryOnLoad = isRecoveryUrl();

        const initAuth = async () => {
            const session = await restoreSession();
            if (recoveryOnLoad) {
                setIsPasswordRecovery(true);
                setIsAuthenticated(false);
            } else if (session) {
                void prefetchInitialData(queryClient);
                setIsAuthenticated(true);
            }
            setIsInitialising(false);
        };
        initAuth();

        const { data: { subscription } } = supabase.auth.onAuthStateChange(
            (event, session) => {
                if (event === 'PASSWORD_RECOVERY') {
                    if (session) {
                        setAccessToken(session.access_token);
                        if (session.refresh_token) {
                            localStorage.setItem('refresh_token', session.refresh_token);
                        }
                    }
                    setIsPasswordRecovery(true);
                    setIsAuthenticated(false);
                } else if (event === 'TOKEN_REFRESHED' && session) {
                    setAccessToken(session.access_token);
                    localStorage.setItem('refresh_token', session.refresh_token);
                } else if (event === 'SIGNED_OUT') {
                    setAccessToken(null);
                    localStorage.removeItem('refresh_token');
                    queryClient.clear();
                    setIsPasswordRecovery(false);
                    setIsAuthenticated(false);
                }
            }
        );

        return () => subscription.unsubscribe();
    }, [queryClient]);

    return {
        isAuthenticated,
        setIsAuthenticated,
        isInitialising,
        isPasswordRecovery,
        completePasswordRecovery
    };
}
