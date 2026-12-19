const GSI_SCRIPT_SRC = 'https://accounts.google.com/gsi/client';

let scriptLoadPromise = null;

/**
 * Generates a cryptographic raw nonce and its lowercase hex SHA-256 hash.
 * Pass `hashedNonce` to Google Identity Services and `rawNonce` to
 * `supabase.auth.signInWithIdToken({ provider: 'google', token, nonce: rawNonce })`.
 */
export async function generateNoncePair() {
    if (!globalThis.crypto?.getRandomValues || !globalThis.crypto?.subtle?.digest) {
        throw new Error('Web Crypto API is unavailable in this browser context.');
    }

    const bytes = new Uint8Array(32);
    globalThis.crypto.getRandomValues(bytes);
    const rawNonce = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

    const encoded = new globalThis.TextEncoder().encode(rawNonce);
    const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', encoded);
    const hashedNonce = Array.from(new Uint8Array(hashBuffer), (b) =>
        b.toString(16).padStart(2, '0')
    ).join('');

    return { rawNonce, hashedNonce };
}

/**
 * Idempotently loads the Google Identity Services client script and resolves
 * with `window.google.accounts.id`.
 */
export function loadGoogleIdentityScript(timeoutMs = 10_000) {
    if (typeof window === 'undefined') {
        return Promise.reject(new Error('Google Identity Services requires a browser environment.'));
    }

    if (window.google?.accounts?.id) {
        return Promise.resolve(window.google.accounts.id);
    }

    if (scriptLoadPromise) {
        return scriptLoadPromise;
    }

    scriptLoadPromise = new Promise((resolve, reject) => {
        let settled = false;
        const finish = (fn, value) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            scriptLoadPromise = null;
            fn(value);
        };

        const timer = setTimeout(() => {
            finish(reject, new Error('Timed out loading Google Sign-In script.'));
        }, timeoutMs);

        const handleLoad = () => {
            if (window.google?.accounts?.id) {
                finish(resolve, window.google.accounts.id);
            } else {
                finish(reject, new Error('Google Identity Services initialized without accounts.id.'));
            }
        };

        const handleError = () => {
            finish(reject, new Error('Failed to load Google Sign-In script.'));
        };

        let script = document.querySelector(`script[src="${GSI_SCRIPT_SRC}"]`);
        if (!script) {
            script = document.createElement('script');
            script.src = GSI_SCRIPT_SRC;
            script.async = true;
            script.defer = true;
            document.head.appendChild(script);
        }

        script.addEventListener('load', handleLoad, { once: true });
        script.addEventListener('error', handleError, { once: true });

        // Guard against race where script already finished loading before listener attached
        if (window.google?.accounts?.id) {
            handleLoad();
        }
    });

    return scriptLoadPromise;
}
