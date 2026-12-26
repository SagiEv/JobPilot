import { describe, it, expect, beforeEach } from 'vitest';
import {
    MESSAGE_HISTORY_STORAGE_KEY,
    MAX_CACHED_MESSAGES,
    readMessageHistory,
    deriveMessageLabel,
    getDisplayMessageLabel,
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
        expect(reloaded[0].label).toBe('Referral — Person 7');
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

    describe('Option A naming', () => {
        it('uses recipient and company extracted from ATS job URL', () => {
            const label = deriveMessageLabel({
                recipientName: 'Dana',
                jobLink: 'https://boards.greenhouse.io/stripe/jobs/123456',
                description: 'We are looking for a passionate engineer to join our team...',
                purpose: 'referral',
                createdAt: '2026-12-26T12:30:00Z',
                timezone: 'UTC',
            });
            expect(label).toBe('Referral — Dana (Stripe)');
        });

        it('extracts company & role from generated email Subject line instead of slicing raw JD prose', () => {
            const label = deriveMessageLabel({
                recipientName: '',
                jobLink: 'https://www.linkedin.com/jobs/view/999999',
                description: 'About the Role: We are looking for an energetic self-starter who thrives...',
                message: 'Subject: Application for Backend Engineer at Wix\n\nHi there,\n...',
                purpose: 'application',
                createdAt: '2026-12-26T12:30:00Z',
                timezone: 'UTC',
            });
            expect(label).toBe('Application — Backend Engineer at Wix');
        });

        it('falls back to Purpose + Date/Time when only unstructured JD text is given', () => {
            const label = deriveMessageLabel({
                recipientName: '',
                jobLink: '',
                description: 'About the Role: We are looking for an engineer who loves building distributed systems.',
                message: 'Hi! I saw this opening and would love to be referred.',
                purpose: 'referral',
                createdAt: '2026-12-26T12:30:00Z',
                timezone: 'UTC',
            });
            expect(label).toMatch(/^Referral · Dec 26, 12:30$/);
            expect(label).not.toContain('About the Role');
        });

        it('extracts company & role from pasted JSON JD', () => {
            const label = deriveMessageLabel({
                description: JSON.stringify({ company: 'Datadog', roleTitle: 'Backend Eng' }),
                purpose: 'application',
                createdAt: '2026-12-26T12:30:00Z',
                timezone: 'UTC',
            });
            expect(label).toBe('Application — Datadog · Backend Eng');
        });

        it('strips trailing Application – Candidate Name noise from Subject and avoids premature ellipsis', () => {
            const label = deriveMessageLabel({
                recipientName: '',
                jobLink: 'https://www.linkedin.com/jobs/view/123',
                description: 'Join JFrog Competitive Intelligence team...',
                message: 'Subject: AI Fullstack Engineer Application – Jane Doe\n\nHi JFrog Team,',
                purpose: 'application',
                createdAt: '2026-12-26T12:30:00Z',
                timezone: 'UTC',
            });
            expect(label).toBe('Application — AI Fullstack Engineer');
        });

        it('extracts company/role from truncated JSON without falling back to raw brace', () => {
            const label = deriveMessageLabel({
                description: '{\n  "company": "Matrix",\n  "roleTitle": "Systems Analyst"',
                purpose: 'referral',
                createdAt: '2026-12-26T12:30:00Z',
                timezone: 'UTC',
            });
            expect(label).toBe('Referral — Matrix · Systems Analyst');
        });

        it('sanitizes legacy broken "{" cached labels via getDisplayMessageLabel', () => {
            const clean = getDisplayMessageLabel({
                label: '{',
                purpose: 'referral',
                message: 'Subject: Referral Request for Senior Systems Analyst\n\nHi there,',
                createdAt: '2026-12-26T12:30:00Z',
            }, 'UTC');
            expect(clean).toBe('Referral — Senior Systems Analyst');
        });
    });
});
