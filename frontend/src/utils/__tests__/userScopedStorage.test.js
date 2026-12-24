import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { setAccessToken } from '../../services/apiClient';
import { getCurrentUserId, getUserScopedKey, clearCurrentUserScopedStorage } from '../userScopedStorage';
import {
    readMessageHistory,
    writeMessageHistory,
    createCachedMessageEntry,
} from '../messageHistoryCache';

const makeJwt = (sub) => {
    const header = globalThis.btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const payload = globalThis.btoa(JSON.stringify({ sub, exp: 9999999999 }))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
    return `${header}.${payload}.signature`;
};

describe('userScopedStorage', () => {
    beforeEach(() => {
        window.localStorage.clear();
        setAccessToken(null);
    });

    afterEach(() => {
        setAccessToken(null);
        window.localStorage.clear();
    });

    it('falls back to base key when no JWT is set', () => {
        expect(getCurrentUserId()).toBeNull();
        expect(getUserScopedKey('dismissedGhostings')).toBe('dismissedGhostings');
    });

    it('isolates cached entries per user across logout and account switches', () => {
        // User A logs in and caches a message
        setAccessToken(makeJwt('user-aaa'));
        expect(getCurrentUserId()).toBe('user-aaa');
        expect(getUserScopedKey('dismissedGhostings')).toBe('dismissedGhostings:user-aaa');

        writeMessageHistory([createCachedMessageEntry({ message: 'Hello from User A', recipientName: 'Alice' })]);
        expect(readMessageHistory()).toHaveLength(1);
        expect(readMessageHistory()[0].message).toBe('Hello from User A');

        // User A logs out -> User B logs in
        setAccessToken(null);
        setAccessToken(makeJwt('user-bbb'));
        expect(readMessageHistory()).toEqual([]);

        writeMessageHistory([createCachedMessageEntry({ message: 'Hello from User B', recipientName: 'Bob' })]);
        expect(readMessageHistory()).toHaveLength(1);
        expect(readMessageHistory()[0].message).toBe('Hello from User B');

        // User B logs out -> User A logs back in -> User A still sees User A's cache
        setAccessToken(null);
        setAccessToken(makeJwt('user-aaa'));
        expect(readMessageHistory()).toHaveLength(1);
        expect(readMessageHistory()[0].message).toBe('Hello from User A');

        // Deleting User A's account clears ONLY User A's keys and preserves User B's keys
        clearCurrentUserScopedStorage();
        expect(readMessageHistory()).toEqual([]);

        setAccessToken(makeJwt('user-bbb'));
        expect(readMessageHistory()).toHaveLength(1);
        expect(readMessageHistory()[0].message).toBe('Hello from User B');
    });
});
