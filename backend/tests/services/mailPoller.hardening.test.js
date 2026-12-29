'use strict';

jest.mock('imapflow', () => ({
    ImapFlow: jest.fn(),
}));

jest.mock('mailparser', () => ({
    simpleParser: jest.fn(),
}));

jest.mock('../../utils/encryption', () => ({
    decrypt: jest.fn(() => 'secret-pass'),
}));

jest.mock('../../supabaseClient', () => {
    const chain = {
        select: jest.fn().mockReturnThis(),
        eq: jest.fn().mockReturnThis(),
        not: jest.fn().mockReturnThis(),
        lt: jest.fn().mockResolvedValue({ data: null, error: null }),
        update: jest.fn().mockReturnThis(),
        delete: jest.fn().mockReturnThis(),
        single: jest.fn().mockResolvedValue({ data: null, error: null }),
    };
    const mockClient = { from: jest.fn(() => chain), _chain: chain };
    return {
        supabase: mockClient,
        adminSupabase: mockClient,
    };
});

jest.mock('../../repositories/applications.repository', () => ({
    findAll: jest.fn(),
}));

jest.mock('../../repositories/emailLogs.repository', () => {
    const actual = jest.requireActual('../../repositories/emailLogs.repository');
    return {
        ...actual,
        findByMessageId: jest.fn(),
        bulkInsert: jest.fn().mockResolvedValue({ error: null }),
    };
});

const { ImapFlow } = require('imapflow');
const { simpleParser } = require('mailparser');
const applicationRepo = require('../../repositories/applications.repository');
const emailLogsRepo = require('../../repositories/emailLogs.repository');
const { adminSupabase } = require('../../supabaseClient');
const {
    pollUserInbox,
    runWithConcurrency,
    stripHtmlToText,
    extractBodyText,
    resolveEmailEventTimestamp,
    MAX_MESSAGE_BYTES,
} = require('../../services/mailPoller.service');
const jobService = require('../../services/job.service');

describe('Phase 2 Hardening — IMAP Poller & Retention Cleanup', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('runWithConcurrency bounds concurrent workers strictly to the configured limit', async () => {
        let active = 0;
        let maxActive = 0;
        const visited = [];

        await runWithConcurrency([1, 2, 3, 4, 5], 2, async (item) => {
            active += 1;
            maxActive = Math.max(maxActive, active);
            await new Promise((r) => setTimeout(r, 20));
            visited.push(item);
            active -= 1;
        });

        expect(maxActive).toBe(2);
        expect(visited.sort()).toEqual([1, 2, 3, 4, 5]);
    });

    it('pollUserInbox skips oversized attachment emails without parsing and advances smtp_last_uid', async () => {
        const fakeClient = {
            connect: jest.fn().mockResolvedValue(undefined),
            getMailboxLock: jest.fn().mockResolvedValue({ release: jest.fn() }),
            fetch: jest.fn(async function* () {
                yield {
                    uid: 500,
                    size: MAX_MESSAGE_BYTES + 1024,
                    source: Buffer.from('tiny-placeholder'),
                    envelope: {},
                };
            }),
            logout: jest.fn().mockResolvedValue(undefined),
        };
        ImapFlow.mockImplementation(() => fakeClient);

        applicationRepo.findAll.mockResolvedValue({
            data: [{ id: 1, company: 'Acme', position: 'SWE', status: 'Applied' }],
        });

        await pollUserInbox({
            user_id: 'user-1',
            smtp_email: 'u@example.com',
            smtp_host: 'imap.example.com',
            smtp_port: 993,
            smtp_password_encrypted: 'enc',
            smtp_last_uid: '400',
        });

        // Oversized message was skipped before simpleParser
        expect(simpleParser).not.toHaveBeenCalled();
        // smtp_last_uid still advanced to 500 so it won't be re-fetched forever
        expect(adminSupabase._chain.update).toHaveBeenCalledWith(
            expect.objectContaining({ smtp_last_uid: '500' })
        );
    });

    it('emailLogsRepo.deleteOlderThan and jobService.deleteOlderThan enforce retention and no-op for <= 0', async () => {
        const mockLt = jest.fn().mockResolvedValue({ data: null, error: null });
        const mockDelete = jest.fn().mockReturnValue({ lt: mockLt });
        const mockClient = { from: jest.fn().mockReturnValue({ delete: mockDelete }) };

        await emailLogsRepo.deleteOlderThan(90, mockClient);
        expect(mockClient.from).toHaveBeenCalledWith('email_logs');
        expect(mockLt).toHaveBeenCalledWith('received_at', expect.any(String));

        await jobService.deleteOlderThan(30, mockClient);
        expect(mockClient.from).toHaveBeenCalledWith('ai_jobs');
        expect(mockLt).toHaveBeenCalledWith('created_at', expect.any(String));

        mockClient.from.mockClear();
        await emailLogsRepo.deleteOlderThan(0, mockClient);
        await jobService.deleteOlderThan(0, mockClient);
        expect(mockClient.from).not.toHaveBeenCalled();
    });

    it('extractBodyText falls back to stripped HTML when parsed.text is empty (HTML-only ATS emails)', () => {
        const html = `
            <html>
                <head><style>.foo { color: red; }</style></head>
                <body>
                    <p>Hi Alex,</p>
                    <p>After careful consideration, we&rsquo;ve decided not to move forward with your application.</p>
                </body>
            </html>
        `;
        const text = extractBodyText({ text: '', html });
        expect(text).toContain("we've decided not to move forward");
        expect(text).not.toContain('color: red');
        expect(stripHtmlToText('<p>Hello&nbsp;World</p>')).toBe('Hello World');
    });

    it('pollUserInbox skips persisting LinkedIn Job Alert noise while advancing smtp_last_uid', async () => {
        const fakeClient = {
            connect: jest.fn().mockResolvedValue(undefined),
            getMailboxLock: jest.fn().mockResolvedValue({ release: jest.fn() }),
            fetch: jest.fn(async function* () {
                yield {
                    uid: 601,
                    size: 1024,
                    source: Buffer.from('raw-alert'),
                    envelope: {},
                };
            }),
            logout: jest.fn().mockResolvedValue(undefined),
        };
        ImapFlow.mockImplementation(() => fakeClient);
        emailLogsRepo.findByMessageId.mockResolvedValue({ data: null });
        simpleParser.mockResolvedValue({
            messageId: 'li-alert-601',
            from: { value: [{ address: 'jobalerts-noreply@linkedin.com', name: 'LinkedIn Job Alerts' }] },
            subject: 'FinCore is hiring: Full-Stack Developer',
            text: 'FinCore is hiring Tel Aviv (On-site)',
            date: new Date('2026-12-12T10:00:00Z'),
        });
        applicationRepo.findAll.mockResolvedValue({
            data: [{ id: 101, company: 'FinCore', role_id: 'Full-Stack Developer', status: 'Applied' }],
        });

        await pollUserInbox({
            user_id: 'user-1',
            smtp_email: 'u@example.com',
            smtp_host: 'imap.example.com',
            smtp_port: 993,
            smtp_password_encrypted: 'enc',
            smtp_last_uid: '600',
        });

        expect(emailLogsRepo.bulkInsert).not.toHaveBeenCalled();
        expect(adminSupabase._chain.update).toHaveBeenCalledWith(
            expect.objectContaining({ smtp_last_uid: '601' })
        );
    });

    it('resolveEmailEventTimestamp preserves full ISO precision across UTC midnight and clamps short pre-save skew', () => {
        // Late-night UTC (23:00Z = 01:00 next day in Asia/Jerusalem) is NOT truncated to YYYY-MM-DD
        const lateNightEmail = new Date('2026-12-22T23:05:00.000Z');
        expect(
            resolveEmailEventTimestamp(lateNightEmail, { date: '2026-12-22T23:00:41.998Z' })
        ).toBe('2026-12-22T23:05:00.000Z');

        // Instant ATS email arrived 28s before the user clicked Save in JobPilot -> clamped +1s after app.date
        const preSaveEmail = new Date('2026-12-22T23:00:13.000Z');
        expect(
            resolveEmailEventTimestamp(preSaveEmail, { date: '2026-12-22T23:00:41.998Z' })
        ).toBe('2026-12-22T23:00:42.998Z');

        // Older historical email (>24h before app.date) keeps its real timestamp
        const olderEmail = new Date('2026-12-10T12:00:00.000Z');
        expect(
            resolveEmailEventTimestamp(olderEmail, { date: '2026-12-22T23:00:41.998Z' })
        ).toBe('2026-12-10T12:00:00.000Z');
    });

    it('pollUserInbox does not overwrite legacy lowercase terminal status (e.g. "rejected")', async () => {
        const applicationsService = require('../../services/applications.service');
        const updateSpy = jest.spyOn(applicationsService, 'updateApplication').mockResolvedValue({});

        const fakeClient = {
            connect: jest.fn().mockResolvedValue(undefined),
            getMailboxLock: jest.fn().mockResolvedValue({ release: jest.fn() }),
            fetch: jest.fn(async function* () {
                yield {
                    uid: 701,
                    size: 1024,
                    source: Buffer.from('raw-invite'),
                    envelope: {},
                };
            }),
            logout: jest.fn().mockResolvedValue(undefined),
        };
        ImapFlow.mockImplementation(() => fakeClient);
        emailLogsRepo.findByMessageId.mockResolvedValue({ data: null });
        simpleParser.mockResolvedValue({
            messageId: 'legacy-terminal-701',
            from: { value: [{ address: 'recruiter@acme.com', name: 'Acme Recruiting' }] },
            subject: 'Interview invitation at Acme',
            text: 'We would like to schedule an interview. Calendar invite attached: https://zoom.us/j/123',
            date: new Date('2026-12-23T10:00:00Z'),
        });
        applicationRepo.findAll.mockResolvedValue({
            data: [{ id: 88, company: 'Acme', role_id: 'Software Engineer', status: 'rejected' }],
        });

        await pollUserInbox({
            user_id: 'user-1',
            smtp_email: 'u@example.com',
            smtp_host: 'imap.example.com',
            smtp_port: 993,
            smtp_password_encrypted: 'enc',
            smtp_last_uid: '700',
        });

        expect(updateSpy).not.toHaveBeenCalled();
        updateSpy.mockRestore();
    });

    it('pollUserInbox passes { uid: true } on incremental UID range fetches so deleted-message mailboxes do not skip emails', async () => {
        const fakeClient = {
            connect: jest.fn().mockResolvedValue(undefined),
            getMailboxLock: jest.fn().mockResolvedValue({ release: jest.fn() }),
            fetch: jest.fn(async function* () {
                yield { uid: 1770, size: 1024, source: Buffer.from('msg-1770'), envelope: {} };
                yield { uid: 1771, size: 1024, source: Buffer.from('msg-1771'), envelope: {} };
            }),
            logout: jest.fn().mockResolvedValue(undefined),
        };
        ImapFlow.mockImplementation(() => fakeClient);
        emailLogsRepo.findByMessageId.mockResolvedValue({ data: null });
        simpleParser
            .mockResolvedValueOnce({
                messageId: 'solaredge-1770',
                from: { value: [{ address: 'no-reply@joinus.solaredge.com', name: 'SolarEdge' }] },
                subject: 'SolarEdgeThanks for Applying',
                text: 'Dear Sagi, Thank you for applying for the Junior C# Software Developer role at SolarEdge.',
                date: new Date('2026-12-25T11:55:11Z'),
            })
            .mockResolvedValueOnce({
                messageId: 'li-alert-1771',
                from: { value: [{ address: 'jobalerts-noreply@linkedin.com', name: 'LinkedIn Job Alerts' }] },
                subject: 'Talent Integration Full Stack Engineer',
                text: 'Talent Integration is hiring',
                date: new Date('2026-12-25T12:14:05Z'),
            });
        applicationRepo.findAll.mockResolvedValue({
            data: [{ id: 1, company: 'EY', role_id: 'Full Stack AI Engineer', status: 'Applied' }],
        });

        await pollUserInbox({
            user_id: 'user-1',
            smtp_email: 'u@example.com',
            smtp_host: 'imap.example.com',
            smtp_port: 993,
            smtp_password_encrypted: 'enc',
            smtp_last_uid: '1769',
            smtp_suggest_missing_apps: false,
            smtp_auto_create_linkedin: false,
        });

        expect(fakeClient.fetch).toHaveBeenCalledWith(
            '1770:*',
            { uid: true, size: true, envelope: true, source: true },
            { uid: true }
        );
        expect(emailLogsRepo.bulkInsert).toHaveBeenCalledTimes(1);
        expect(emailLogsRepo.bulkInsert.mock.calls[0][0]).toEqual([
            expect.objectContaining({ message_id: 'solaredge-1770' }),
        ]);
        expect(adminSupabase._chain.update).toHaveBeenCalledWith(
            expect.objectContaining({ smtp_last_uid: '1771' })
        );
    });

    it('pollUserInbox auto-updates 30-day-old application to Rejected on polite rejection instead of unbinding and suggesting a duplicate', async () => {
        const applicationsService = require('../../services/applications.service');
        const notificationsService = require('../../services/notifications.service');
        const updateSpy = jest.spyOn(applicationsService, 'updateApplication').mockResolvedValue({});
        const notifSpy = jest.spyOn(notificationsService, 'createNotification').mockResolvedValue({ data: {} });

        const fakeClient = {
            connect: jest.fn().mockResolvedValue(undefined),
            getMailboxLock: jest.fn().mockResolvedValue({ release: jest.fn() }),
            fetch: jest.fn(async function* () {
                yield { uid: 1800, size: 1024, source: Buffer.from('riverside-reject'), envelope: {} };
            }),
            logout: jest.fn().mockResolvedValue(undefined),
        };
        ImapFlow.mockImplementation(() => fakeClient);
        emailLogsRepo.findByMessageId.mockResolvedValue({ data: null });
        simpleParser.mockResolvedValue({
            messageId: 'riverside-reject-1800',
            from: { value: [{ address: 'no-reply@careers.riverside.com', name: 'Riverside' }] },
            subject: 'Your Application for Junior Software Engineer at Riverside',
            text: 'Dear Sagi,\n\nThank you for applying for the Junior Software Engineer role at Riverside. We truly appreciate the time and effort you put into your application.\n\nAfter carefully reviewing your application, we’ve decided to move forward with candidates whose experience more closely aligns with the current needs of the role.\n\nWhile this isn’t the outcome you may have hoped for, we encourage you to apply again.',
            date: new Date('2026-12-27T07:02:27Z'),
        });
        applicationRepo.findAll.mockResolvedValue({
            data: [
                { id: 530, company: 'Riverside', role_id: 'Junior Software Engineer', status: 'Applied', date: '2026-11-27T00:00:00+00:00' },
                { id: 474, company: 'Riverside', role_id: 'Full Stack Engineer, AI Agents', status: 'Applied', date: '2026-10-31T00:00:00+00:00' },
            ],
        });

        await pollUserInbox({
            user_id: 'user-1',
            smtp_email: 'u@example.com',
            smtp_host: 'imap.example.com',
            smtp_port: 993,
            smtp_password_encrypted: 'enc',
            smtp_last_uid: '1799',
            smtp_suggest_missing_apps: true,
            smtp_auto_create_linkedin: true,
        });

        expect(updateSpy).toHaveBeenCalledTimes(1);
        expect(updateSpy).toHaveBeenCalledWith(
            'user-1',
            530,
            expect.objectContaining({ status: 'Rejected' }),
            expect.anything()
        );
        expect(notifSpy).toHaveBeenCalledWith(
            expect.objectContaining({ type: 'email_sync', application_id: 530 }),
            expect.anything()
        );
        expect(notifSpy).not.toHaveBeenCalledWith(
            expect.objectContaining({ type: 'email_app_suggestion' }),
            expect.anything()
        );
        expect(emailLogsRepo.bulkInsert.mock.calls[0][0]).toEqual([
            expect.objectContaining({
                application_id: 530,
                matched_company: 'Riverside',
                classified_status: 'Rejected',
            }),
        ]);

        updateSpy.mockRestore();
        notifSpy.mockRestore();
    });

    it('pollUserInbox matches Comeet rejection from recruiter display name to "Solara Renewable Energy Ltd (SLRA)" and auto-updates to Rejected without suggesting a duplicate', async () => {
        const applicationsService = require('../../services/applications.service');
        const notificationsService = require('../../services/notifications.service');
        const updateSpy = jest.spyOn(applicationsService, 'updateApplication').mockResolvedValue({});
        const notifSpy = jest.spyOn(notificationsService, 'createNotification').mockResolvedValue({ data: {} });

        const fakeClient = {
            connect: jest.fn().mockResolvedValue(undefined),
            getMailboxLock: jest.fn().mockResolvedValue({ release: jest.fn() }),
            fetch: jest.fn(async function* () {
                yield { uid: 1818, size: 1024, source: Buffer.from('solara-reject'), envelope: {} };
            }),
            logout: jest.fn().mockResolvedValue(undefined),
        };
        ImapFlow.mockImplementation(() => fakeClient);
        emailLogsRepo.findByMessageId.mockResolvedValue({ data: null });
        simpleParser.mockResolvedValue({
            messageId: '<20261229121927.a1b2c3d4e5f60789@comeet-notifications.com>',
            from: { value: [{ address: 'notifications@solaraenergy.comeet-notifications.com', name: 'Noa Levy' }] },
            subject: 'Thanks for your recent interest in joining us at Solara',
            text: [
                'Reply above to continue the conversation with Noa Levy',
                '. Sent by Spark Hire Recruit on behalf of Solara',
                'Hi,',
                'Thank you for your recent interest in joining us at Solara.',
                'Unfortunately, the Junior AI Implementation Specialist opportunity for which you were under consideration is no longer open.',
                'We wish you the best in your job search and invite you to regularly check our careers page for other openings.',
                'Noa Levy',
            ].join('\n\n'),
            date: new Date('2026-12-29T12:19:27Z'),
        });
        applicationRepo.findAll.mockResolvedValue({
            data: [
                {
                    id: 901,
                    company: 'Solara Renewable Energy Ltd (SLRA)',
                    role_id: 'Junior AI Implementation Specialist',
                    status: 'Applied',
                    date: '2026-11-17T00:00:00+00:00',
                    link: 'https://www.linkedin.com/jobs/view/4400001234/',
                },
            ],
        });

        await pollUserInbox({
            user_id: 'user-1',
            smtp_email: 'u@example.com',
            smtp_host: 'imap.example.com',
            smtp_port: 993,
            smtp_password_encrypted: 'enc',
            smtp_last_uid: '1817',
            smtp_suggest_missing_apps: true,
            smtp_auto_create_linkedin: true,
        });

        expect(updateSpy).toHaveBeenCalledTimes(1);
        expect(updateSpy).toHaveBeenCalledWith(
            'user-1',
            901,
            expect.objectContaining({ status: 'Rejected' }),
            expect.anything()
        );
        expect(notifSpy).toHaveBeenCalledWith(
            expect.objectContaining({ type: 'email_sync', application_id: 901 }),
            expect.anything()
        );
        expect(notifSpy).not.toHaveBeenCalledWith(
            expect.objectContaining({ type: 'email_app_suggestion' }),
            expect.anything()
        );
        expect(emailLogsRepo.bulkInsert.mock.calls[0][0]).toEqual([
            expect.objectContaining({
                application_id: 901,
                matched_company: 'Solara Renewable Energy Ltd (SLRA)',
                matched_role: 'Junior AI Implementation Specialist',
                classified_status: 'Rejected',
            }),
        ]);

        updateSpy.mockRestore();
        notifSpy.mockRestore();
    });
});
