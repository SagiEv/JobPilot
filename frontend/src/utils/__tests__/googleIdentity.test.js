import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { generateNoncePair, loadGoogleIdentityScript } from '../googleIdentity';

describe('googleIdentity utility', () => {
    beforeEach(() => {
        delete window.google;
        document.querySelectorAll('script[src="https://accounts.google.com/gsi/client"]').forEach((el) => el.remove());
    });

    afterEach(() => {
        delete window.google;
    });

    it('generates a 64-char hex rawNonce and matching SHA-256 hashedNonce', async () => {
        const { rawNonce, hashedNonce } = await generateNoncePair();

        expect(rawNonce).toMatch(/^[0-9a-f]{64}$/);
        expect(hashedNonce).toMatch(/^[0-9a-f]{64}$/);
        expect(hashedNonce).not.toBe(rawNonce);

        // Verify SHA-256 relationship independently
        const digestBuffer = await globalThis.crypto.subtle.digest(
            'SHA-256',
            new globalThis.TextEncoder().encode(rawNonce)
        );
        const expectedHash = Array.from(new Uint8Array(digestBuffer), (b) =>
            b.toString(16).padStart(2, '0')
        ).join('');
        expect(hashedNonce).toBe(expectedHash);
    });

    it('resolves immediately when window.google.accounts.id is already loaded', async () => {
        const mockAccountsId = { initialize: () => {}, renderButton: () => {} };
        window.google = { accounts: { id: mockAccountsId } };

        const result = await loadGoogleIdentityScript();
        expect(result).toBe(mockAccountsId);
    });

    it('injects the GIS script once and resolves on script load', async () => {
        const mockAccountsId = { initialize: () => {}, renderButton: () => {} };
        const loadPromise = loadGoogleIdentityScript(2000);

        const scripts = document.querySelectorAll('script[src="https://accounts.google.com/gsi/client"]');
        expect(scripts).toHaveLength(1);

        window.google = { accounts: { id: mockAccountsId } };
        scripts[0].dispatchEvent(new globalThis.Event('load'));

        const resolved = await loadPromise;
        expect(resolved).toBe(mockAccountsId);
    });

    it('rejects cleanly when the GIS script fails to load', async () => {
        const loadPromise = loadGoogleIdentityScript(2000);
        const script = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
        script.dispatchEvent(new globalThis.Event('error'));

        await expect(loadPromise).rejects.toThrow('Failed to load Google Sign-In script.');
    });
});
