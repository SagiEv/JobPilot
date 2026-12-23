import { describe, it, expect, beforeEach } from 'vitest';
import {
    MESSAGE_HISTORY_STORAGE_KEY,
    MAX_CACHED_MESSAGES,
    readMessageHistory,
    createCachedMessageEntry,
    prependCachedMessage,
    updateCachedMessageText,
    buildMailtoHref,
} from '../messageHistoryCache';

describe('messageHistoryCache', () => {
    beforeEach(() => {
        window.localStorage.clear();
    });

    it('keeps a ring buffer capped at 5 messages in localStorage', () => {
        let list = [];
        for (let i = 1; i <= 7; i += 1) {
            const entry = createCachedMessageEntry({
                message: `Message ${i}`,
                recipientName: `Person ${i}`,
                purpose: i % 2 === 0 ? 'application' : 'referral',
            });
            list = prependCachedMessage(list, entry);
        }

        expect(list).toHaveLength(MAX_CACHED_MESSAGES);
        expect(list[0].message).toBe('Message 7');
        expect(list[4].message).toBe('Message 3');

        const reloaded = readMessageHistory();
        expect(reloaded).toHaveLength(5);
        expect(reloaded[0].label).toBe('Person 7');
        expect(window.localStorage.getItem(MESSAGE_HISTORY_STORAGE_KEY)).toBeTruthy();
    });

    it('updates cached message text in place and builds clean mailto links', () => {
        const entry = createCachedMessageEntry({
            message: 'Subject: Referral at Wix\n\nHi Maya, happy to connect!',
            recipientEmail: 'maya@wix.com',
        });
        const list = prependCachedMessage([], entry);
        const updated = updateCachedMessageText(list, entry.id, 'Subject: Updated\n\nHello!');
        expect(updated[0].message).toBe('Subject: Updated\n\nHello!');
        expect(readMessageHistory()[0].message).toBe('Subject: Updated\n\nHello!');

        const href = buildMailtoHref({
            recipientEmail: 'maya@wix.com',
            message: 'Subject: Referral at Wix\n\nHi Maya!',
        });
        expect(href).toContain('mailto:maya%40wix.com?');
        expect(href).toContain('subject=Referral%20at%20Wix');
        expect(href).toContain('body=Hi%20Maya');
    });
});
