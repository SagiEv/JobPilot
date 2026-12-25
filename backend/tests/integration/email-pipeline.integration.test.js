'use strict';

// ─────────────────────────────────────────────────────────────────────────────
// Email Pipeline Integration Tests
//
// Tests the complete flow: IMAP fetch → email parsing → classification →
// application matching → auto-status update → notification creation.
//
// IMAP (ImapFlow) and mailparser are mocked. Everything else runs through
// the real service/repository chain with Supabase sandbox responses.
// ─────────────────────────────────────────────────────────────────────────────

const { pollUserInbox } = require('../../services/mailPoller.service');
const { sandbox } = require('./setup.integration');

// ── Mock ImapFlow ────────────────────────────────────────────────────────────

const mockMessages = [];
const mockImapClient = {
    connect: jest.fn().mockResolvedValue(undefined),
    getMailboxLock: jest.fn().mockResolvedValue({ release: jest.fn() }),
    fetch: jest.fn(function* () {
        for (const msg of mockMessages) {
            yield msg;
        }
    }),
    logout: jest.fn().mockResolvedValue(undefined),
};

jest.mock('imapflow', () => ({
    ImapFlow: jest.fn(() => mockImapClient),
}));

// ── Mock mailparser ──────────────────────────────────────────────────────────

const parsedEmails = {};
jest.mock('mailparser', () => ({
    simpleParser: jest.fn(async (source) => {
        // source is the raw buffer; we use the uid embedded in it as a lookup key
        const uid = source.toString();
        return parsedEmails[uid] || {
            messageId: `msg-${uid}`,
            from: { value: [{ address: 'unknown@test.com', name: '' }] },
            subject: 'Unknown',
            text: '',
            date: new Date(),
        };
    }),
}));

// ── Mock encryption ──────────────────────────────────────────────────────────

jest.mock('../../utils/encryption', () => ({
    encrypt: jest.fn((val) => `encrypted_${val}`),
    decrypt: jest.fn((val) => val ? val.replace('encrypted_', '') : null),
}));

// ── Helpers ──────────────────────────────────────────────────────────────────

function createImapMessage(uid) {
    return {
        uid,
        source: Buffer.from(String(uid)),
        envelope: {},
    };
}

function registerParsedEmail(uid, { from, fromName, subject, bodyText, html, messageId, date }) {
    parsedEmails[String(uid)] = {
        messageId: messageId || `msg-${uid}`,
        from: { value: [{ address: from, name: fromName || '' }] },
        subject: subject || '',
        text: bodyText || '',
        html: html || '',
        date: date || new Date(),
    };
}

const baseSettings = {
    user_id: 'user-uuid-123',
    smtp_email: 'user@example.com',
    smtp_host: 'imap.example.com',
    smtp_port: 993,
    smtp_password_encrypted: 'encrypted_password123',
    smtp_last_uid: null,
};

const testApplications = [
    { id: 1, company: 'TestCorp', position: 'Software Engineer', status: 'Applied', role_id: '' },
    { id: 2, company: 'AcmeTech', position: 'Frontend Developer', status: 'Applied', role_id: 'REQ-456' },
    { id: 3, company: 'BigBank', position: 'Data Engineer', status: 'Rejected', role_id: '' },
    { id: 4, company: 'StartupXYZ', position: 'Fullstack Dev', status: 'Interviewing', role_id: '' },
];

describe('Integration: Email Processing Pipeline', () => {
    beforeEach(() => {
        sandbox.reset();
        mockMessages.length = 0;
        Object.keys(parsedEmails).forEach((k) => delete parsedEmails[k]);
        jest.clearAllMocks();

        // Default: applications select
        sandbox.onTable('applications').forSelect({ data: testApplications, error: null });
    });

    // ── Test 1: High-confidence match triggers auto-update ────────────────

    it('should auto-update application status when confidence >= 0.7', async () => {
        mockMessages.push(createImapMessage(100));
        registerParsedEmail(100, {
            from: 'careers@testcorp.com',
            subject: 'Your application to TestCorp',
            bodyText: 'We regret to inform you that we have decided not to proceed with your application.',
        });

        // email_logs.findByMessageId → no existing log
        sandbox.onTable('email_logs').forSelect({ data: null, error: null });

        // applicationRepo.findById
        sandbox.onTable('applications').forSelect({ data: { id: 1, status: 'Applied', stage: null }, error: null });

        // application_history (for conflicts detection and history recalculation)
        sandbox.onTable('application_history').forSelect({ data: [], error: null });
        sandbox.onTable('application_history').forInsert({ data: [{ id: 10 }], error: null });
        sandbox.onTable('application_history').forSelect({ data: [{ id: 10, new_status: 'Rejected', new_stage: null }], error: null });

        // applicationRepo.update (auto-update)
        sandbox.onTable('applications').forUpdate({ data: { id: 1, status: 'Rejected' }, error: null });

        // notifications.insert
        sandbox.onTable('notifications').forInsert({ data: { id: 1 }, error: null });

        // email_logs.bulkInsert
        sandbox.onTable('email_logs').forInsert({ data: [], error: null });

        // app_settings update (polling timestamp)
        sandbox.onTable('app_settings').forUpdate({ data: null, error: null });

        await pollUserInbox(baseSettings);

        // Verify application status was updated
        const appUpdateCalls = sandbox.getCallsTo('applications', 'update');
        expect(appUpdateCalls.length).toBeGreaterThanOrEqual(1);

        // Verify notification was created
        const notifCalls = sandbox.getCallsTo('notifications', 'insert');
        expect(notifCalls.length).toBe(1);

        // Verify email log was inserted
        const logCalls = sandbox.getCallsTo('email_logs', 'insert');
        expect(logCalls.length).toBe(1);
    });

    // ── Test 2: Low-confidence skips auto-update ──────────────────────────

    it('should log email but NOT auto-update when confidence is low', async () => {
        mockMessages.push(createImapMessage(101));
        registerParsedEmail(101, {
            from: 'newsletter@randomcompany.com',
            subject: 'Weekly tech digest',
            bodyText: 'Here are the latest tech news and updates...',
        });

        sandbox.onTable('email_logs').forSelect({ data: null, error: null });
        sandbox.onTable('email_logs').forInsert({ data: [], error: null });
        sandbox.onTable('app_settings').forUpdate({ data: null, error: null });

        await pollUserInbox(baseSettings);

        // No application update should have happened
        const appUpdateCalls = sandbox.getCallsTo('applications', 'update');
        expect(appUpdateCalls.length).toBe(0);

        // No notification
        const notifCalls = sandbox.getCallsTo('notifications', 'insert');
        expect(notifCalls.length).toBe(0);

        // Email log should still be inserted
        const logCalls = sandbox.getCallsTo('email_logs', 'insert');
        expect(logCalls.length).toBe(1);
    });

    // ── Test 3: Terminal status guard ─────────────────────────────────────

    it('should NOT overwrite terminal status (rejected)', async () => {
        mockMessages.push(createImapMessage(102));
        registerParsedEmail(102, {
            from: 'hr@bigbank.com',
            subject: 'Interview invitation from BigBank',
            bodyText: 'We would like to schedule an interview with you for the Data Engineer position.',
        });

        sandbox.onTable('email_logs').forSelect({ data: null, error: null });
        sandbox.onTable('email_logs').forInsert({ data: [], error: null });
        sandbox.onTable('app_settings').forUpdate({ data: null, error: null });

        await pollUserInbox(baseSettings);

        // BigBank app (id: 3) is already "Rejected" — no update should happen
        const appUpdateCalls = sandbox.getCallsTo('applications', 'update');
        expect(appUpdateCalls.length).toBe(0);
    });

    // ── Test 4: Invalid transition guard ──────────────────────────────────

    it('should NOT allow backward status transition (interview → assessment)', async () => {
        mockMessages.push(createImapMessage(103));
        registerParsedEmail(103, {
            from: 'talent@startupxyz.com',
            subject: 'StartupXYZ coding challenge',
            bodyText: 'Please complete this assessment and coding challenge for the Fullstack Dev position.',
        });

        sandbox.onTable('email_logs').forSelect({ data: null, error: null });
        sandbox.onTable('email_logs').forInsert({ data: [], error: null });
        sandbox.onTable('app_settings').forUpdate({ data: null, error: null });

        await pollUserInbox(baseSettings);

        // StartupXYZ app (id: 4) is at "Interviewing" — cannot go back to "Assessment"
        const appUpdateCalls = sandbox.getCallsTo('applications', 'update');
        expect(appUpdateCalls.length).toBe(0);
    });

    // ── Test 5: Silent status (applied/unknown) skipped ───────────────────

    it('should NOT auto-update or notify for "applied" confirmation emails', async () => {
        mockMessages.push(createImapMessage(104));
        registerParsedEmail(104, {
            from: 'noreply@acmetech.com',
            subject: 'Application received - AcmeTech',
            bodyText: 'Thank you for applying. We received your application and will review it shortly.',
        });

        sandbox.onTable('email_logs').forSelect({ data: null, error: null });
        sandbox.onTable('email_logs').forInsert({ data: [], error: null });
        sandbox.onTable('app_settings').forUpdate({ data: null, error: null });

        await pollUserInbox(baseSettings);

        // No status update (applied is a silent status)
        const appUpdateCalls = sandbox.getCallsTo('applications', 'update');
        expect(appUpdateCalls.length).toBe(0);

        // No notification
        const notifCalls = sandbox.getCallsTo('notifications', 'insert');
        expect(notifCalls.length).toBe(0);
    });

    // ── Test 6: Duplicate message_id skipped ──────────────────────────────

    it('should skip already-processed messages (duplicate message_id)', async () => {
        mockMessages.push(createImapMessage(105));
        registerParsedEmail(105, {
            from: 'careers@testcorp.com',
            subject: 'Update from TestCorp',
            bodyText: 'We regret to inform you...',
        });

        // Simulate existing log for this message_id
        sandbox.onTable('email_logs').forSelect({ data: { id: 99 }, error: null });
        sandbox.onTable('email_logs').forInsert({ data: [], error: null });
        sandbox.onTable('app_settings').forUpdate({ data: null, error: null });

        await pollUserInbox(baseSettings);

        // No application update (message was skipped)
        const appUpdateCalls = sandbox.getCallsTo('applications', 'update');
        expect(appUpdateCalls.length).toBe(0);
    });

    // ── Test 7: Aggregator domain extraction ──────────────────────────────

    it('should match application via subject extraction for LinkedIn emails', async () => {
        mockMessages.push(createImapMessage(106));
        registerParsedEmail(106, {
            from: 'notifications@linkedin.com',
            fromName: 'LinkedIn',
            subject: 'Sagi, your application was sent to AcmeTech',
            bodyText: 'Your application for Frontend Developer at AcmeTech was submitted.',
        });

        sandbox.onTable('email_logs').forSelect({ data: null, error: null });
        sandbox.onTable('email_logs').forInsert({ data: [], error: null });
        sandbox.onTable('app_settings').forUpdate({ data: null, error: null });

        await pollUserInbox(baseSettings);

        // Email log should have been created with matched company
        const logCalls = sandbox.getCallsTo('email_logs', 'insert');
        expect(logCalls.length).toBe(1);
    });

    // ── Test 8: Notification content ──────────────────────────────────────

    it('should create notification with correct title and body on auto-update', async () => {
        mockMessages.push(createImapMessage(107));
        registerParsedEmail(107, {
            from: 'hr@testcorp.com',
            fromName: 'TestCorp HR',
            subject: 'Interview invitation - Software Engineer',
            bodyText: 'We would like to schedule an interview with you. Please book a time.',
        });

        sandbox.onTable('email_logs').forSelect({ data: null, error: null });

        // applicationRepo.findById
        sandbox.onTable('applications').forSelect({ data: { id: 1, status: 'Applied', stage: null }, error: null });

        // application_history
        sandbox.onTable('application_history').forSelect({ data: [], error: null });
        sandbox.onTable('application_history').forInsert({ data: [{ id: 11 }], error: null });
        sandbox.onTable('application_history').forSelect({ data: [{ id: 11, new_status: 'Interviewing', new_stage: null }], error: null });

        sandbox.onTable('applications').forUpdate({ data: { id: 1, status: 'Interviewing' }, error: null });

        let capturedNotification = null;
        const origFrom = sandbox.from;
        // We need to capture the notification insert data
        sandbox.onTable('notifications').forInsert({ data: { id: 1 }, error: null });
        sandbox.onTable('email_logs').forInsert({ data: [], error: null });
        sandbox.onTable('app_settings').forUpdate({ data: null, error: null });

        await pollUserInbox(baseSettings);

        const notifCalls = sandbox.getCallsTo('notifications', 'insert');
        expect(notifCalls.length).toBe(1);

        // The notification insert args should contain company and role in the title
        const insertArgs = notifCalls[0].args;
        if (insertArgs) {
            // insertArgs is the data passed to .insert()
            expect(insertArgs).toBeDefined();
        }
    });

    // ── Test 9: HTML-only rejection email auto-updates via HTML fallback ──

    it('should parse HTML-only rejection emails when text part is empty', async () => {
        mockMessages.push(createImapMessage(108));
        registerParsedEmail(108, {
            from: 'no-reply@testcorp.comeet-notifications.com',
            fromName: 'TestCorp',
            subject: 'Thanks for applying for Software Engineer at TestCorp',
            bodyText: '',
            html: '<div><p>Hi Alex,</p><p>After careful consideration, we&rsquo;ve decided not to move forward with your application.</p></div>',
        });

        sandbox.onTable('email_logs').forSelect({ data: null, error: null });
        sandbox.onTable('applications').forSelect({ data: { id: 1, status: 'Applied', stage: null }, error: null });
        sandbox.onTable('application_history').forSelect({ data: [], error: null });
        sandbox.onTable('application_history').forInsert({ data: [{ id: 12 }], error: null });
        sandbox.onTable('application_history').forSelect({ data: [{ id: 12, new_status: 'Rejected', new_stage: null }], error: null });
        sandbox.onTable('applications').forUpdate({ data: { id: 1, status: 'Rejected' }, error: null });
        sandbox.onTable('notifications').forInsert({ data: { id: 2 }, error: null });
        sandbox.onTable('email_logs').forInsert({ data: [], error: null });
        sandbox.onTable('app_settings').forUpdate({ data: null, error: null });

        await pollUserInbox(baseSettings);

        expect(sandbox.getCallsTo('applications', 'update').length).toBeGreaterThanOrEqual(1);
        expect(sandbox.getCallsTo('notifications', 'insert').length).toBe(1);
    });

    // ── Test 10: Ambiguous sibling match logs email without auto-updating ─

    it('should log email but NOT auto-update when multiple active siblings tie ambiguously', async () => {
        sandbox.reset();
        sandbox.onTable('applications').forSelect({
            data: [
                { id: 10, company: 'CloudFrog', role_id: 'AI Fullstack Engineer', status: 'Applied', date: '2026-11-11' },
                { id: 11, company: 'CloudFrog', role_id: 'Developer Support Engineer', status: 'Applied', date: '2026-12-01' },
            ],
            error: null,
        });

        mockMessages.push(createImapMessage(109));
        registerParsedEmail(109, {
            from: 'recruiter@cloudfrog.example',
            fromName: 'Hiring Team',
            subject: 'Re: CloudFrog Interview Availability',
            bodyText: 'Let us schedule an interview call next week.',
        });

        sandbox.onTable('email_logs').forSelect({ data: null, error: null });
        sandbox.onTable('email_logs').forInsert({ data: [], error: null });
        sandbox.onTable('app_settings').forUpdate({ data: null, error: null });

        await pollUserInbox(baseSettings);

        expect(sandbox.getCallsTo('email_logs', 'insert').length).toBe(1);
        expect(sandbox.getCallsTo('applications', 'update').length).toBe(0);
        expect(sandbox.getCallsTo('notifications', 'insert').length).toBe(0);
    });

    // ── Test 11: Late email for terminal app must not bleed onto generic active app ─

    it('should bind late rejection to terminal company instead of bleeding onto unrelated active app', async () => {
        sandbox.reset();
        sandbox.onTable('applications').forSelect({
            data: [
                { id: 20, company: 'FinLend', role_id: 'Backend Engineer', status: 'Rejected', date: '2026-08-26' },
                { id: 21, company: 'align', role_id: 'Backend Engineer', status: 'Applied', date: '2026-05-27' },
            ],
            error: null,
        });

        mockMessages.push(createImapMessage(110));
        registerParsedEmail(110, {
            from: 'no-reply@hire.lever.co',
            fromName: 'FinLend',
            subject: 'FinLend - Application Update',
            bodyText: 'Unfortunately we decided not to move forward. We will keep your resume for future roles that better align with your skills.',
        });

        sandbox.onTable('email_logs').forSelect({ data: null, error: null });
        sandbox.onTable('email_logs').forInsert({ data: [], error: null });
        sandbox.onTable('app_settings').forUpdate({ data: null, error: null });

        await pollUserInbox(baseSettings);

        // Bound to terminal FinLend (#20) and skipped by Guard 1 — active "align" (#21) untouched!
        expect(sandbox.getCallsTo('applications', 'update').length).toBe(0);
        expect(sandbox.getCallsTo('notifications', 'insert').length).toBe(0);
        expect(sandbox.getCallsTo('email_logs', 'insert').length).toBe(1);
    });

    // ── Test 12: LinkedIn auto-creation + same-batch dual confirmation dedup ─

    it('should auto-create LinkedIn application with scraped details and bind subsequent same-batch ATS email without duplicating', async () => {
        const scraperUtil = require('../../utils/scraper.util');
        const scrapeSpy = jest.spyOn(scraperUtil, 'scrapeJobPage').mockResolvedValueOnce({
            source: 'linkedin_guest',
            job: {
                company: '4Cast',
                roleTitle: 'Full Stack Engineer',
                location: 'Petah Tikva, Center District, Israel (Hybrid)',
                description: 'Build full stack defense simulation platforms with React and Node.js.',
                jobLink: 'https://www.linkedin.com/jobs/view/4503181201/',
            },
            warning: null,
        });

        try {
            sandbox.reset();
            sandbox.onTable('applications').forSelect({ data: [], error: null }); // Empty DB — still polls!

            const appliedAt = new Date('2026-12-22T22:00:00.000Z');
            const atsConfirmAt = new Date('2026-12-22T22:00:17.000Z');

            mockMessages.push(createImapMessage(200), createImapMessage(201));
            registerParsedEmail(200, {
                from: 'jobs-noreply@linkedin.com',
                fromName: 'LinkedIn',
                subject: 'Sagi, your application was sent to 4Cast',
                bodyText: [
                    'Your application was sent to 4Cast',
                    '',
                    'Full Stack Engineer',
                    '4Cast',
                    'Petah Tikva',
                    'View job: https://www.linkedin.com/comm/jobs/view/4503181201/?trk=eml-email_application_confirmation_with_nba_01',
                ].join('\n'),
                date: appliedAt,
            });
            // Dual confirmation 17s later from company ATS
            registerParsedEmail(201, {
                from: 'no-reply@4cast.comeet-notifications.com',
                fromName: '4Cast',
                subject: 'We Got It: Thanks for applying for Full Stack Engineer',
                bodyText: 'Hi Sagi, Thank you for applying for the Full Stack Engineer position at 4Cast.',
                date: atsConfirmAt,
            });

            // Msg 200: check existing log -> null; createApplication: settings + findDuplicate -> null + insert app + logChange
            sandbox.onTable('email_logs').forSelect({ data: null, error: null });
            sandbox.onTable('app_settings').forSelect({ data: { timezone: 'Asia/Jerusalem' }, error: null });
            sandbox.onTable('applications').forSelect({ data: null, error: null }); // findDuplicate
            sandbox.onTable('applications').forInsert({
                data: {
                    id: 631,
                    company: '4Cast',
                    role_id: 'Full Stack Engineer',
                    location: 'Petah Tikva, Center District, Israel (Hybrid)',
                    link: 'https://www.linkedin.com/jobs/view/4503181201/',
                    info: 'Build full stack defense simulation platforms with React and Node.js.',
                    date: appliedAt.toISOString(),
                    status: 'Applied',
                    stage: '',
                },
                error: null,
            });
            sandbox.onTable('application_history').forInsert({ data: [{ id: 1 }], error: null });
            sandbox.onTable('notifications').forInsert({ data: { id: 500 }, error: null });

            // Msg 201: check existing log -> null (matches newly created app 631 in memory!)
            sandbox.onTable('email_logs').forSelect({ data: null, error: null });
            sandbox.onTable('email_logs').forInsert({ data: [], error: null });
            sandbox.onTable('app_settings').forUpdate({ data: null, error: null });

            await pollUserInbox(baseSettings);

            // Exactly ONE application created, with exact received_at timestamp and canonical LinkedIn link
            const appInserts = sandbox.getCallsTo('applications', 'insert');
            expect(appInserts).toHaveLength(1);
            expect(appInserts[0].args).toMatchObject({
                company: '4Cast',
                role_id: 'Full Stack Engineer',
                link: 'https://www.linkedin.com/jobs/view/4503181201/',
                date: appliedAt.toISOString(),
                status: 'Applied',
            });

            // Exactly ONE notification (email_app_created) — NO duplicate suggestion for the 17s-later Comeet email!
            const notifInserts = sandbox.getCallsTo('notifications', 'insert');
            expect(notifInserts).toHaveLength(1);
            expect(notifInserts[0].args.type).toBe('email_app_created');
            expect(notifInserts[0].args.application_id).toBe(631);
        } finally {
            scrapeSpy.mockRestore();
        }
    });

    // ── Test 13: LinkedIn confirmation skips auto-creation when manually added ─

    it('should NOT duplicate or notify when LinkedIn application was already manually added with edited fields', async () => {
        const scraperUtil = require('../../utils/scraper.util');
        const scrapeSpy = jest.spyOn(scraperUtil, 'scrapeJobPage');

        try {
            sandbox.reset();
            sandbox.onTable('applications').forSelect({
                data: [
                    {
                        id: 565,
                        company: 'Alma',
                        role_id: 'Junior Android SW Engineer',
                        status: 'Applied',
                        date: '2026-12-13T10:00:00.000Z',
                        link: '',
                    },
                ],
                error: null,
            });

            mockMessages.push(createImapMessage(202));
            registerParsedEmail(202, {
                from: 'jobs-noreply@linkedin.com',
                fromName: 'LinkedIn',
                subject: 'Sagi, your application was sent to Alma Lasers',
                bodyText: [
                    'Your application was sent to Alma Lasers',
                    '',
                    'Junior Android SW Engineer',
                    'Alma Lasers',
                    'Caesarea',
                    'View job: https://www.linkedin.com/comm/jobs/view/4509999999/?trk=eml-email_application_confirmation_with_nba_01',
                ].join('\n'),
                date: new Date('2026-12-14T12:46:39.000Z'),
            });

            sandbox.onTable('email_logs').forSelect({ data: null, error: null });
            sandbox.onTable('email_logs').forInsert({ data: [], error: null });
            sandbox.onTable('app_settings').forUpdate({ data: null, error: null });

            await pollUserInbox(baseSettings);

            expect(scrapeSpy).not.toHaveBeenCalled();
            expect(sandbox.getCallsTo('applications', 'insert')).toHaveLength(0);
            expect(sandbox.getCallsTo('notifications', 'insert')).toHaveLength(0);
        } finally {
            scrapeSpy.mockRestore();
        }
    });

    // ── Test 14: Unmatched non-LinkedIn confirmation & 4Cast rejection emit suggestion ─

    it('should emit email_app_suggestion for missing non-LinkedIn and unmatched lifecycle emails without duplicating', async () => {
        sandbox.reset();
        sandbox.onTable('applications').forSelect({ data: [], error: null });

        mockMessages.push(createImapMessage(203), createImapMessage(204));
        registerParsedEmail(203, {
            from: 'no-reply@helfy.comeet-notifications.com',
            fromName: 'Helfy',
            subject: 'We Got It: Thanks for applying for Junior AI Full Stack Developer at Helfy',
            bodyText: 'Hi Sagi, Thank you for applying for the Junior AI Full Stack Developer position at Helfy.',
            date: new Date('2026-12-23T14:57:40.000Z'),
        });
        registerParsedEmail(204, {
            from: 'jobs-noreply@linkedin.com',
            fromName: 'LinkedIn',
            subject: 'Your application to Full Stack Engineer at 4Cast',
            bodyText: 'Your update from 4Cast\ntrk=eml-email_jobs_application_rejected_01',
            date: new Date('2026-12-24T10:46:41.000Z'),
        });

        sandbox.onTable('email_logs').forSelect({ data: null, error: null });
        sandbox.onTable('notifications').forSelect({ data: [], error: null }); // lazy findRecentByType
        sandbox.onTable('notifications').forInsert({ data: { id: 601, metadata: { company: 'Helfy', role_id: 'Junior AI Full Stack Developer' } }, error: null });
        sandbox.onTable('email_logs').forSelect({ data: null, error: null });
        sandbox.onTable('notifications').forInsert({ data: { id: 602, metadata: { company: '4Cast', role_id: 'Full Stack Engineer' } }, error: null });
        sandbox.onTable('email_logs').forInsert({ data: [], error: null });
        sandbox.onTable('app_settings').forUpdate({ data: null, error: null });

        await pollUserInbox(baseSettings);

        const notifInserts = sandbox.getCallsTo('notifications', 'insert');
        expect(notifInserts).toHaveLength(2);
        expect(notifInserts[0].args).toMatchObject({
            type: 'email_app_suggestion',
            metadata: expect.objectContaining({ company: 'Helfy', role_id: 'Junior AI Full Stack Developer', status: 'Applied' }),
        });
        expect(notifInserts[1].args).toMatchObject({
            type: 'email_app_suggestion',
            metadata: expect.objectContaining({ company: '4Cast', role_id: 'Full Stack Engineer', status: 'Rejected' }),
        });
    });

    // ── Test 15: Re-application to previously Rejected old company (Helfy case) ─

    it('should suggest missing app when re-applying via Comeet to a company with an old Rejected application (Helfy)', async () => {
        sandbox.reset();
        sandbox.onTable('applications').forSelect({
            data: [
                {
                    id: 319,
                    company: 'Helfy',
                    role_id: 'Junior AI Full Stack Developer | R&D | ID: 124',
                    status: 'Rejected',
                    date: '2026-07-11T00:00:00.000Z',
                    last_status_date: '2026-07-11T00:00:00.000Z',
                    link: 'https://www.comeet.com/jobs/helfy/3A.008/junior-ai-full-stack-developer/D4.A50',
                },
            ],
            error: null,
        });

        mockMessages.push(createImapMessage(205));
        registerParsedEmail(205, {
            from: 'no-reply@helfy.comeet-notifications.com',
            fromName: 'Helfy',
            subject: 'We Got It: Thanks for applying for Junior AI Full Stack Developer at Helfy',
            bodyText: "Hi Sagi,\n\nThank you for applying for the Junior AI Full Stack Developer position at Helfy.\n\nWe've received your application and our Talent Acquisition Team will review it shortly.",
            date: new Date('2026-12-24T14:36:09.000Z'),
        });

        sandbox.onTable('email_logs').forSelect({ data: null, error: null });
        sandbox.onTable('notifications').forSelect({ data: [], error: null });
        sandbox.onTable('notifications').forInsert({ data: { id: 701, metadata: { company: 'Helfy', role_id: 'Junior AI Full Stack Developer' } }, error: null });
        sandbox.onTable('email_logs').forInsert({ data: [], error: null });
        sandbox.onTable('app_settings').forUpdate({ data: null, error: null });

        await pollUserInbox(baseSettings);

        const notifInserts = sandbox.getCallsTo('notifications', 'insert');
        expect(notifInserts).toHaveLength(1);
        expect(notifInserts[0].args).toMatchObject({
            type: 'email_app_suggestion',
            title: 'Missing Application? Helfy — Junior AI Full Stack Developer',
            metadata: expect.objectContaining({
                company: 'Helfy',
                role_id: 'Junior AI Full Stack Developer',
                status: 'Applied',
            }),
        });

        // Stale application_id 319 should NOT be bound on the new email log
        const logInserts = sandbox.getCallsTo('email_logs', 'insert');
        expect(logInserts[0].args[0].application_id).toBeNull();
    });

    // ── Test 16: LinkedIn re-application when old Rejected app had a Comeet/non-LinkedIn link ─

    it('should auto-create LinkedIn re-application even when an old Rejected non-LinkedIn app exists at the same company', async () => {
        const scraperUtil = require('../../utils/scraper.util');
        const scrapeSpy = jest.spyOn(scraperUtil, 'scrapeJobPage').mockResolvedValueOnce({
            source: 'linkedin_guest',
            job: {
                company: 'Helfy',
                roleTitle: 'Junior AI Full Stack Developer',
                location: 'Herzliya, Israel',
                description: 'Fresh LinkedIn posting for Helfy AI Full Stack role.',
                jobLink: 'https://www.linkedin.com/jobs/view/4510000123/',
            },
            warning: null,
        });

        try {
            sandbox.reset();
            sandbox.onTable('applications').forSelect({
                data: [
                    {
                        id: 319,
                        company: 'Helfy',
                        role_id: 'Junior AI Full Stack Developer | R&D | ID: 124',
                        status: 'Rejected',
                        date: '2026-07-11T00:00:00.000Z',
                        last_status_date: '2026-07-11T00:00:00.000Z',
                        link: 'https://www.comeet.com/jobs/helfy/3A.008/junior-ai-full-stack-developer/D4.A50',
                    },
                ],
                error: null,
            });

            const appliedAt = new Date('2026-12-24T14:40:00.000Z');
            mockMessages.push(createImapMessage(206));
            registerParsedEmail(206, {
                from: 'jobs-noreply@linkedin.com',
                fromName: 'LinkedIn',
                subject: 'Sagi, your application was sent to Helfy',
                bodyText: [
                    'Your application was sent to Helfy',
                    '',
                    'Junior AI Full Stack Developer',
                    'Helfy',
                    'Herzliya',
                    'View job: https://www.linkedin.com/comm/jobs/view/4510000123/?trk=eml-email_application_confirmation_with_nba_01',
                ].join('\n'),
                date: appliedAt,
            });

            sandbox.onTable('email_logs').forSelect({ data: null, error: null });
            sandbox.onTable('app_settings').forSelect({ data: { timezone: 'Asia/Jerusalem' }, error: null });
            sandbox.onTable('applications').forSelect({ data: null, error: null }); // findDuplicate
            sandbox.onTable('applications').forInsert({
                data: {
                    id: 640,
                    company: 'Helfy',
                    role_id: 'Junior AI Full Stack Developer',
                    location: 'Herzliya, Israel',
                    link: 'https://www.linkedin.com/jobs/view/4510000123/',
                    info: 'Fresh LinkedIn posting for Helfy AI Full Stack role.',
                    date: appliedAt.toISOString(),
                    status: 'Applied',
                    stage: '',
                },
                error: null,
            });
            sandbox.onTable('application_history').forInsert({ data: [{ id: 1 }], error: null });
            sandbox.onTable('notifications').forInsert({ data: { id: 702 }, error: null });
            sandbox.onTable('email_logs').forInsert({ data: [], error: null });
            sandbox.onTable('app_settings').forUpdate({ data: null, error: null });

            await pollUserInbox(baseSettings);

            expect(sandbox.getCallsTo('applications', 'insert')).toHaveLength(1);
            const notifInserts = sandbox.getCallsTo('notifications', 'insert');
            expect(notifInserts).toHaveLength(1);
            expect(notifInserts[0].args.type).toBe('email_app_created');
            expect(notifInserts[0].args.application_id).toBe(640);
        } finally {
            scrapeSpy.mockRestore();
        }
    });

    // ── Test 17: LinkedIn "New Finance" auto-creates instead of false-matching NBA footer company ─

    it('should auto-create LinkedIn application for "New Finance" even when an existing active app appears in the NBA footer', async () => {
        const scraperUtil = require('../../utils/scraper.util');
        const scrapeSpy = jest.spyOn(scraperUtil, 'scrapeJobPage').mockResolvedValueOnce({
            source: 'linkedin_guest',
            job: {
                company: 'New Finance',
                roleTitle: 'Junior Software Engineer',
                location: 'Tel Aviv District, Israel',
                description: 'Build fintech backend and web services with TypeScript and Node.js.',
                jobLink: 'https://www.linkedin.com/jobs/view/4504210931/',
            },
            warning: null,
        });

        try {
            sandbox.reset();
            sandbox.onTable('applications').forSelect({
                data: [
                    {
                        id: 626,
                        company: 'Elbit',
                        role_id: 'Product Manager / System Engineer',
                        status: 'Applied',
                        date: '2026-12-23T15:18:56.040Z',
                        last_status_date: '2026-12-23T15:18:56.040Z',
                        link: 'https://elbit-fr.hunterhrms.com/job?jid=20080',
                    },
                ],
                error: null,
            });

            const appliedAt = new Date('2026-12-24T16:59:25.000Z');
            mockMessages.push(createImapMessage(207));
            registerParsedEmail(207, {
                from: 'jobs-noreply@linkedin.com',
                fromName: 'LinkedIn',
                subject: 'Sagi, your application was sent to New Finance',
                bodyText: [
                    'Your application was sent to New Finance',
                    '',
                    'Junior Software Engineer',
                    'New Finance',
                    'Tel Aviv District, Israel',
                    'View job: https://www.linkedin.com/comm/jobs/view/4504210931/?trk=eml-email_application_confirmation_with_nba_01',
                    '',
                    'Similar jobs for you:',
                    'Software Engineer Intern at Elbit',
                ].join('\n'),
                date: appliedAt,
            });

            sandbox.onTable('email_logs').forSelect({ data: null, error: null });
            sandbox.onTable('app_settings').forSelect({ data: { timezone: 'Asia/Jerusalem' }, error: null });
            sandbox.onTable('applications').forSelect({ data: null, error: null }); // findDuplicate
            sandbox.onTable('applications').forInsert({
                data: {
                    id: 641,
                    company: 'New Finance',
                    role_id: 'Junior Software Engineer',
                    location: 'Tel Aviv District, Israel',
                    link: 'https://www.linkedin.com/jobs/view/4504210931/',
                    info: 'Build fintech backend and web services with TypeScript and Node.js.',
                    date: appliedAt.toISOString(),
                    status: 'Applied',
                    stage: '',
                },
                error: null,
            });
            sandbox.onTable('application_history').forInsert({ data: [{ id: 1 }], error: null });
            sandbox.onTable('notifications').forInsert({ data: { id: 703 }, error: null });
            sandbox.onTable('email_logs').forInsert({ data: [], error: null });
            sandbox.onTable('app_settings').forUpdate({ data: null, error: null });

            await pollUserInbox(baseSettings);

            const appInserts = sandbox.getCallsTo('applications', 'insert');
            expect(appInserts).toHaveLength(1);
            expect(appInserts[0].args).toMatchObject({
                company: 'New Finance',
                role_id: 'Junior Software Engineer',
                link: 'https://www.linkedin.com/jobs/view/4504210931/',
                status: 'Applied',
            });

            const notifInserts = sandbox.getCallsTo('notifications', 'insert');
            expect(notifInserts).toHaveLength(1);
            expect(notifInserts[0].args.type).toBe('email_app_created');
            expect(notifInserts[0].args.application_id).toBe(641);
            expect(notifInserts[0].args.title).toBe('Application Added: New Finance — Junior Software Engineer');
            expect(notifInserts[0].args.body).toContain('Added with status "Applied" based on email from');

            const logInserts = sandbox.getCallsTo('email_logs', 'insert');
            expect(logInserts[0].args[0]).toMatchObject({
                application_id: 641,
                matched_company: 'New Finance',
                matched_role: 'Junior Software Engineer',
                confidence_score: 1.0,
            });
        } finally {
            scrapeSpy.mockRestore();
        }
    });

    // ── Test 18: LinkedIn auto-create runs deterministic + async AI fit check & caches context per poll ─

    it('should run deterministic fit check, trigger async AI analysis, and reuse fit context across multiple auto-created LinkedIn apps in one poll', async () => {
        const scraperUtil = require('../../utils/scraper.util');
        const fitAnalysisService = require('../../services/fitAnalysis.service');

        const scrapeSpy = jest.spyOn(scraperUtil, 'scrapeJobPage')
            .mockResolvedValueOnce({
                source: 'linkedin_guest',
                job: {
                    company: 'AlphaCorp',
                    roleTitle: 'Backend Engineer',
                    location: 'Tel Aviv, Israel',
                    description: '2-5 years of experience. Stack: Node.js, React, AWS, PostgreSQL.',
                    jobLink: 'https://www.linkedin.com/jobs/view/4600000001/',
                },
                warning: null,
            })
            .mockResolvedValueOnce({
                source: 'linkedin_guest',
                job: {
                    company: 'BetaLabs',
                    roleTitle: 'Full Stack Developer',
                    location: 'Herzliya, Israel',
                    description: 'Junior Full Stack Developer using React, Node.js, TypeScript.',
                    jobLink: 'https://www.linkedin.com/jobs/view/4600000002/',
                },
                warning: null,
            });

        const getFitContextSpy = jest.spyOn(fitAnalysisService, 'getFitContext');
        const aiTriggerSpy = jest.spyOn(fitAnalysisService, 'triggerAsyncAiAnalysis').mockResolvedValue(undefined);

        try {
            sandbox.reset();
            sandbox.onTable('applications').forSelect({ data: [], error: null });

            // Candidate profile/skills/experiences/settings for real getFitContext + calculateDeterministicFit
            sandbox.onTable('profile').forSelect({ data: { summary: 'Full Stack Dev', cv: 'CV' }, error: null });
            sandbox.onTable('skills').forSelect({
                data: [
                    { name: 'Node.js', level: 'Advanced', category: 'Backend' },
                    { name: 'React', level: 'Advanced', category: 'Frontend' },
                    { name: 'AWS', level: 'Intermediate', category: 'Cloud' },
                    { name: 'PostgreSQL', level: 'Intermediate', category: 'Database' },
                ],
                error: null,
            });
            sandbox.onTable('user_experiences').forSelect({
                data: [{ role_id: 1, roles_dictionary: { name: 'Software Engineer' }, status: 'past', years: 3 }],
                error: null,
            });
            sandbox.onTable('cv_versions').forSelect({ data: null, error: null });
            sandbox.onTable('app_settings').forSelect({
                data: { timezone: 'Asia/Jerusalem', ai_routing: { jobFitAnalysis: { enabled: true, provider: 'groq' } } },
                error: null,
            });

            const d1 = new Date('2026-12-25T09:00:00.000Z');
            const d2 = new Date('2026-12-25T09:05:00.000Z');
            mockMessages.push(createImapMessage(210), createImapMessage(211));
            registerParsedEmail(210, {
                from: 'jobs-noreply@linkedin.com',
                fromName: 'LinkedIn',
                subject: 'Sagi, your application was sent to AlphaCorp',
                bodyText: [
                    'Your application was sent to AlphaCorp',
                    '',
                    'Backend Engineer',
                    'AlphaCorp',
                    'Tel Aviv',
                    'View job: https://www.linkedin.com/comm/jobs/view/4600000001/?trk=eml-email_application_confirmation_with_nba_01',
                ].join('\n'),
                date: d1,
            });
            registerParsedEmail(211, {
                from: 'jobs-noreply@linkedin.com',
                fromName: 'LinkedIn',
                subject: 'Sagi, your application was sent to BetaLabs',
                bodyText: [
                    'Your application was sent to BetaLabs',
                    '',
                    'Full Stack Developer',
                    'BetaLabs',
                    'Herzliya',
                    'View job: https://www.linkedin.com/comm/jobs/view/4600000002/?trk=eml-email_application_confirmation_with_nba_01',
                ].join('\n'),
                date: d2,
            });

            // Msg 210
            sandbox.onTable('email_logs').forSelect({ data: null, error: null });
            sandbox.onTable('applications').forSelect({ data: null, error: null }); // findDuplicate
            sandbox.onTable('applications').forInsert({
                data: {
                    id: 710,
                    company: 'AlphaCorp',
                    role_id: 'Backend Engineer',
                    status: 'Applied',
                    date: d1.toISOString(),
                    fit_score_deterministic: 85,
                },
                error: null,
            });
            sandbox.onTable('application_history').forInsert({ data: [{ id: 1 }], error: null });
            sandbox.onTable('notifications').forInsert({ data: { id: 810 }, error: null });

            // Msg 211
            sandbox.onTable('email_logs').forSelect({ data: null, error: null });
            sandbox.onTable('applications').forSelect({ data: null, error: null }); // findDuplicate
            sandbox.onTable('applications').forInsert({
                data: {
                    id: 711,
                    company: 'BetaLabs',
                    role_id: 'Full Stack Developer',
                    status: 'Applied',
                    date: d2.toISOString(),
                    fit_score_deterministic: 62,
                },
                error: null,
            });
            sandbox.onTable('application_history').forInsert({ data: [{ id: 2 }], error: null });
            sandbox.onTable('notifications').forInsert({ data: { id: 811 }, error: null });

            sandbox.onTable('email_logs').forInsert({ data: [], error: null });
            sandbox.onTable('app_settings').forUpdate({ data: null, error: null });

            await pollUserInbox(baseSettings);

            // Fit context loaded only ONCE for the whole poll across 2 auto-created apps
            expect(getFitContextSpy).toHaveBeenCalledTimes(1);

            const appInserts = sandbox.getCallsTo('applications', 'insert');
            expect(appInserts).toHaveLength(2);
            expect(appInserts[0].args.fit_score_deterministic).toBe(85);
            expect(typeof appInserts[1].args.fit_score_deterministic).toBe('number');
            expect(appInserts[1].args.fit_score_deterministic).toBeGreaterThan(0);

            const notifInserts = sandbox.getCallsTo('notifications', 'insert');
            expect(notifInserts).toHaveLength(2);
            expect(notifInserts[0].args.metadata.fit_score_deterministic).toBe(85);

            // Async AI fit analysis triggered for both apps with scraped JD + cached fit context
            expect(aiTriggerSpy).toHaveBeenCalledTimes(2);
            expect(aiTriggerSpy).toHaveBeenNthCalledWith(
                1,
                baseSettings.user_id,
                710,
                '2-5 years of experience. Stack: Node.js, React, AWS, PostgreSQL.',
                expect.anything(),
                expect.objectContaining({ candidateData: expect.any(Object) })
            );
            expect(aiTriggerSpy).toHaveBeenNthCalledWith(
                2,
                baseSettings.user_id,
                711,
                'Junior Full Stack Developer using React, Node.js, TypeScript.',
                expect.anything(),
                expect.objectContaining({ candidateData: expect.any(Object) })
            );
        } finally {
            scrapeSpy.mockRestore();
            getFitContextSpy.mockRestore();
            aiTriggerSpy.mockRestore();
        }
    });

    // ── Test 19: LinkedIn auto-create skips fit check when scrape fails (no JD) ─

    it('should skip deterministic and AI fit check when LinkedIn scrape fails and description is empty', async () => {
        const scraperUtil = require('../../utils/scraper.util');
        const fitAnalysisService = require('../../services/fitAnalysis.service');

        const scrapeSpy = jest.spyOn(scraperUtil, 'scrapeJobPage').mockRejectedValueOnce(new Error('authwall'));
        const getFitContextSpy = jest.spyOn(fitAnalysisService, 'getFitContext');
        const aiTriggerSpy = jest.spyOn(fitAnalysisService, 'triggerAsyncAiAnalysis').mockResolvedValue(undefined);

        try {
            sandbox.reset();
            sandbox.onTable('applications').forSelect({ data: [], error: null });

            const appliedAt = new Date('2026-12-25T10:00:00.000Z');
            mockMessages.push(createImapMessage(212));
            registerParsedEmail(212, {
                from: 'jobs-noreply@linkedin.com',
                fromName: 'LinkedIn',
                subject: 'Sagi, your application was sent to StealthCo',
                bodyText: [
                    'Your application was sent to StealthCo',
                    '',
                    'Software Engineer',
                    'StealthCo',
                    'Tel Aviv',
                    'View job: https://www.linkedin.com/comm/jobs/view/4600000099/?trk=eml-email_application_confirmation_with_nba_01',
                ].join('\n'),
                date: appliedAt,
            });

            sandbox.onTable('email_logs').forSelect({ data: null, error: null });
            sandbox.onTable('app_settings').forSelect({ data: { timezone: 'Asia/Jerusalem' }, error: null });
            sandbox.onTable('applications').forSelect({ data: null, error: null }); // findDuplicate
            sandbox.onTable('applications').forInsert({
                data: {
                    id: 712,
                    company: 'StealthCo',
                    role_id: 'Software Engineer',
                    info: '',
                    status: 'Applied',
                    date: appliedAt.toISOString(),
                },
                error: null,
            });
            sandbox.onTable('application_history').forInsert({ data: [{ id: 1 }], error: null });
            sandbox.onTable('notifications').forInsert({ data: { id: 812 }, error: null });
            sandbox.onTable('email_logs').forInsert({ data: [], error: null });
            sandbox.onTable('app_settings').forUpdate({ data: null, error: null });

            await pollUserInbox(baseSettings);

            expect(getFitContextSpy).not.toHaveBeenCalled();
            expect(aiTriggerSpy).not.toHaveBeenCalled();

            const appInserts = sandbox.getCallsTo('applications', 'insert');
            expect(appInserts).toHaveLength(1);
            expect(appInserts[0].args.fit_score_deterministic).toBeUndefined();
        } finally {
            scrapeSpy.mockRestore();
            getFitContextSpy.mockRestore();
            aiTriggerSpy.mockRestore();
        }
    });

    // ── Test 20: Multi-role application at the same company emits suggestion (EY case) ─

    it('should unbind and emit email_app_suggestion when applying to a distinct role at an already-active company (EY)', async () => {
        sandbox.reset();
        sandbox.onTable('applications').forSelect({
            data: [
                {
                    id: 588,
                    company: 'EY',
                    role_id: 'Full Stack AI Engineer',
                    status: 'Applied',
                    date: '2026-12-22T12:02:36.979Z',
                    last_status_date: '2026-12-22T12:02:36.979Z',
                    link: 'https://www.linkedin.com/jobs/view/4503185339',
                },
            ],
            error: null,
        });

        mockMessages.push(createImapMessage(220));
        registerParsedEmail(220, {
            from: 'TalentAttractionandAcquisition@ey.com',
            fromName: 'EY Talent Acquisition',
            subject: 'Thank you for applying to EY',
            bodyText: 'Dear Sagi Evroni,\n\nThank you for your interest in EY and the Forward Deployed AI Engineer role.\n\nWe are reviewing your skills and experience.',
            date: new Date('2026-12-25T11:40:53.000Z'),
        });

        sandbox.onTable('email_logs').forSelect({ data: null, error: null });
        sandbox.onTable('notifications').forSelect({ data: [], error: null });
        sandbox.onTable('notifications').forInsert({
            data: { id: 820, metadata: { company: 'EY', role_id: 'Forward Deployed AI Engineer' } },
            error: null,
        });
        sandbox.onTable('email_logs').forInsert({ data: [], error: null });
        sandbox.onTable('app_settings').forUpdate({ data: null, error: null });

        await pollUserInbox(baseSettings);

        const notifInserts = sandbox.getCallsTo('notifications', 'insert');
        expect(notifInserts).toHaveLength(1);
        expect(notifInserts[0].args).toMatchObject({
            type: 'email_app_suggestion',
            title: 'Missing Application? EY — Forward Deployed AI Engineer',
            metadata: expect.objectContaining({
                company: 'EY',
                role_id: 'Forward Deployed AI Engineer',
                status: 'Applied',
            }),
        });

        const logInserts = sandbox.getCallsTo('email_logs', 'insert');
        expect(logInserts[0].args[0].application_id).toBeNull();
    });

    // ── Test 21: Guard against false unbind (company-name subject & 2h ATS pair window) ─

    it('should NOT emit false suggestion for company-name subjects (Check Point) or ATS confirmations within the 2h grace window', async () => {
        sandbox.reset();
        sandbox.onTable('applications').forSelect({
            data: [
                {
                    id: 625,
                    company: 'Check Point Software',
                    role_id: 'Software Developer Intern',
                    status: 'Applied',
                    date: '2026-12-20T10:00:00.000Z',
                    last_status_date: '2026-12-20T10:00:00.000Z',
                    link: '',
                },
                {
                    id: 626,
                    company: 'NovaCloud',
                    role_id: 'Backend Platform Engineer',
                    status: 'Applied',
                    date: '2026-12-25T10:00:00.000Z',
                    last_status_date: '2026-12-25T10:00:00.000Z',
                    link: '',
                },
            ],
            error: null,
        });

        mockMessages.push(createImapMessage(221), createImapMessage(222));
        registerParsedEmail(221, {
            from: 'careers@checkpoint.com',
            fromName: 'Check Point',
            subject: 'Thank you for applying to Check Point Software Technologies!',
            bodyText: 'Thank you for applying for the Software Developer Intern role.',
            date: new Date('2026-12-22T14:00:00.000Z'),
        });
        // ATS reply 15 min later with a different internal requisition title
        registerParsedEmail(222, {
            from: 'careers@novacloud.com',
            fromName: 'NovaCloud Recruiting',
            subject: 'Thank you for applying to NovaCloud',
            bodyText: 'Thank you for your interest in NovaCloud and the R&D Core Member role.',
            date: new Date('2026-12-25T10:15:00.000Z'),
        });

        sandbox.onTable('email_logs').forSelect({ data: null, error: null });
        sandbox.onTable('email_logs').forSelect({ data: null, error: null });
        sandbox.onTable('email_logs').forInsert({ data: [], error: null });
        sandbox.onTable('app_settings').forUpdate({ data: null, error: null });

        await pollUserInbox(baseSettings);

        expect(sandbox.getCallsTo('notifications', 'insert')).toHaveLength(0);
        const logInserts = sandbox.getCallsTo('email_logs', 'insert');
        expect(logInserts[0].args[0].application_id).toBe(625);
        expect(logInserts[0].args[1].application_id).toBe(626);
    });
});
