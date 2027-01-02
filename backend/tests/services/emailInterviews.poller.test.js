'use strict';

jest.mock('imapflow', () => ({ ImapFlow: jest.fn() }));
jest.mock('mailparser', () => ({ simpleParser: jest.fn() }));
jest.mock('../../utils/encryption', () => ({ decrypt: jest.fn(() => 'secret-pass') }));

jest.mock('../../supabaseClient', () => {
    const chain = {
        select: jest.fn().mockReturnThis(),
        eq: jest.fn().mockReturnThis(),
        not: jest.fn().mockReturnThis(),
        lt: jest.fn().mockResolvedValue({ data: null, error: null }),
        update: jest.fn().mockReturnThis(),
        delete: jest.fn().mockReturnThis(),
        single: jest.fn().mockResolvedValue({ data: { name: 'Alex Rivera' }, error: null }),
    };
    const mockClient = { from: jest.fn(() => chain), _chain: chain };
    return { supabase: mockClient, adminSupabase: mockClient };
});

jest.mock('../../repositories/applications.repository', () => ({ findAll: jest.fn() }));
jest.mock('../../repositories/emailLogs.repository', () => ({
    findByMessageId: jest.fn().mockResolvedValue({ data: null, error: null }),
    bulkInsert: jest.fn().mockResolvedValue({ error: null }),
}));
jest.mock('../../repositories/events.repository', () => ({ findAll: jest.fn() }));
jest.mock('../../services/applications.service', () => ({
    updateApplication: jest.fn().mockResolvedValue({}),
    createApplication: jest.fn().mockResolvedValue({}),
}));
jest.mock('../../services/events.service', () => ({
    createEvent: jest.fn(),
    updateEvent: jest.fn(),
}));
jest.mock('../../services/notifications.service', () => ({
    createNotification: jest.fn().mockResolvedValue({ data: { id: 1 } }),
    getRecentByType: jest.fn().mockResolvedValue([]),
}));

const { ImapFlow } = require('imapflow');
const { simpleParser } = require('mailparser');
const applicationRepo = require('../../repositories/applications.repository');
const eventsRepo = require('../../repositories/events.repository');
const applicationsService = require('../../services/applications.service');
const eventsService = require('../../services/events.service');
const notificationsService = require('../../services/notifications.service');
const { pollUserInbox, MAX_AUTO_INTERVIEWS_PER_POLL } = require('../../services/mailPoller.service');

function buildIcs({
    uid = 'gcal-interview-123456@google.com',
    method = 'REQUEST',
    status = 'CONFIRMED',
    summary = 'Zoom Interview: Alex Rivera - Backend Engineer',
    dtStart = '20270110T100000Z',
    dtEnd = '20270110T104500Z',
    location = 'https://us02web.zoom.us/j/98765432100',
    description = 'Looking forward to meeting you!',
    attendees = [
        'ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;CN=Omer Levi:mailto:omer@nimbuscloud.com',
        'ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;CN=Alex Rivera:mailto:alex.rivera@gmail.com',
    ],
} = {}) {
    return [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        `METHOD:${method}`,
        'BEGIN:VEVENT',
        `UID:${uid}`,
        `DTSTART:${dtStart}`,
        `DTEND:${dtEnd}`,
        `STATUS:${status}`,
        `SUMMARY:${summary}`,
        `LOCATION:${location}`,
        `DESCRIPTION:${description}`,
        ...attendees,
        'END:VEVENT',
        'END:VCALENDAR',
    ].join('\r\n');
}

function setupImapWithMessages(messages) {
    ImapFlow.mockImplementation(() => ({
        connect: jest.fn().mockResolvedValue(undefined),
        getMailboxLock: jest.fn().mockResolvedValue({ release: jest.fn() }),
        fetch: jest.fn(async function* () {
            for (const m of messages) yield m;
        }),
        logout: jest.fn().mockResolvedValue(undefined),
    }));
}

const baseSettings = {
    user_id: 'user-1',
    timezone: 'Asia/Jerusalem',
    smtp_email: 'alex.rivera@gmail.com',
    smtp_host: 'imap.gmail.com',
    smtp_port: 993,
    smtp_password_encrypted: 'enc',
    smtp_last_uid: '500',
    smtp_auto_create_interviews: true,
};

describe('mailPoller — auto-detect & schedule interviews', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        eventsRepo.findAll.mockResolvedValue({ data: [], error: null });
        notificationsService.getRecentByType.mockResolvedValue([]);
        let nextEvId = 100;
        eventsService.createEvent.mockImplementation(async (_uid, payload) => ({
            id: nextEvId++,
            ...payload,
        }));
        eventsService.updateEvent.mockImplementation(async (_uid, id, patch) => ({
            id,
            ...patch,
        }));
    });

    it('Round 1 (Applied -> Interviewing): updates status AND creates interview with unified email_interview_added notification', async () => {
        applicationRepo.findAll.mockResolvedValue({
            data: [{ id: 10, company: 'Nimbus Cloud', role_id: 'Backend Engineer', status: 'Applied', date: '2026-12-20T10:00:00.000Z' }],
            error: null,
        });

        setupImapWithMessages([{ uid: 501, size: 1200, source: Buffer.from('raw-501') }]);
        simpleParser.mockResolvedValueOnce({
            messageId: '<msg-501@nimbuscloud.com>',
            from: { value: [{ address: 'noa@nimbuscloud.com', name: 'Noa Levy' }] },
            subject: 'Invitation: Zoom Interview - Backend Engineer',
            text: 'See invite attached.',
            date: new Date('2027-01-01T10:00:00.000Z'),
            attachments: [{ filename: 'invite.ics', contentType: 'text/calendar', content: Buffer.from(buildIcs()) }],
        });

        await pollUserInbox(baseSettings);

        expect(applicationsService.updateApplication).toHaveBeenCalledWith(
            'user-1',
            10,
            expect.objectContaining({ status: 'Interviewing' }),
            expect.anything()
        );
        expect(eventsService.createEvent).toHaveBeenCalledWith(
            'user-1',
            expect.objectContaining({
                type: 'interview',
                company: 'Nimbus Cloud',
                application_id: 10,
                source: 'email_auto',
                external_uid: 'gcal-interview-123456@google.com',
                interviewers: ['Omer Levi'],
            }),
            expect.anything()
        );
        // Only ONE unified notification (no duplicate email_sync spam)
        expect(notificationsService.createNotification).toHaveBeenCalledTimes(1);
        const notifArg = notificationsService.createNotification.mock.calls[0][0];
        expect(notifArg.type).toBe('email_interview_added');
        expect(notifArg.metadata.event_id).toBe(100);
        expect(notifArg.metadata.status_changed).toMatchObject({
            previous_status: 'Applied',
            new_status: 'Interviewing',
        });
    });

    it('Round 2+ (already Interviewing): still creates a new interview event even though status transition is skipped', async () => {
        applicationRepo.findAll.mockResolvedValue({
            data: [{ id: 10, company: 'Nimbus Cloud', role_id: 'Backend Engineer', status: 'Interviewing', date: '2026-12-20T10:00:00.000Z' }],
            error: null,
        });

        setupImapWithMessages([{ uid: 502, size: 1200, source: Buffer.from('raw-502') }]);
        simpleParser.mockResolvedValueOnce({
            messageId: '<msg-502@nimbuscloud.com>',
            from: { value: [{ address: 'noa@nimbuscloud.com', name: 'Noa Levy' }] },
            subject: 'Invitation: On-site Technical Interview',
            text: 'Second round invite.',
            date: new Date('2027-01-01T12:00:00.000Z'),
            attachments: [{
                filename: 'invite.ics',
                contentType: 'text/calendar',
                content: Buffer.from(buildIcs({ uid: 'gcal-round2-987654@google.com', summary: 'On-site Technical Interview' })),
            }],
        });

        await pollUserInbox(baseSettings);

        expect(applicationsService.updateApplication).not.toHaveBeenCalled();
        expect(eventsService.createEvent).toHaveBeenCalledTimes(1);
        const notifArg = notificationsService.createNotification.mock.calls[0][0];
        expect(notifArg.type).toBe('email_interview_added');
        expect(notifArg.metadata.status_changed).toBeNull();
    });

    it('creates BOTH back-to-back 45-min Comeet onsite panels in the same poll batch', async () => {
        applicationRepo.findAll.mockResolvedValue({
            data: [{ id: 20, company: 'Vertex Security', role_id: 'Junior Engineer', status: 'Interviewing', date: '2026-12-20T10:00:00.000Z' }],
            error: null,
        });

        setupImapWithMessages([
            { uid: 510, size: 1200, source: Buffer.from('raw-510') },
            { uid: 511, size: 1200, source: Buffer.from('raw-511') },
        ]);

        simpleParser
            .mockResolvedValueOnce({
                messageId: '<msg-510@comeet-notifications.com>',
                from: { value: [{ address: 'scheduler@comeet-notifications.com', name: 'Vertex Security Recruiting' }] },
                subject: 'Your in-person interview with Vertex Security',
                text: '',
                date: new Date('2027-01-01T10:00:00.000Z'),
                attachments: [{
                    filename: 'invite.ics',
                    contentType: 'text/calendar',
                    content: Buffer.from(buildIcs({
                        uid: 'comeet-panel-1-123456@interview.comeet.co',
                        summary: 'Your in-person interview with Vertex Security',
                        dtStart: '20270112T103000Z',
                        dtEnd: '20270112T111500Z',
                        location: '',
                        description: '| Interview for the [Junior Engineer](https://vertex.io) Ronen Paz (VP R&D)',
                        attendees: ['ATTENDEE;CN="Alex Rivera";CUTYPE=INDIVIDUAL:MAILTO:alex.rivera@gmail.com'],
                    })),
                }],
            })
            .mockResolvedValueOnce({
                messageId: '<msg-511@comeet-notifications.com>',
                from: { value: [{ address: 'scheduler@comeet-notifications.com', name: 'Vertex Security Recruiting' }] },
                subject: 'Your in-person interview with Vertex Security',
                text: '',
                date: new Date('2027-01-01T10:01:00.000Z'),
                attachments: [{
                    filename: 'invite.ics',
                    contentType: 'text/calendar',
                    content: Buffer.from(buildIcs({
                        uid: 'comeet-panel-2-123456@interview.comeet.co',
                        summary: 'Your in-person interview with Vertex Security',
                        dtStart: '20270112T111500Z',
                        dtEnd: '20270112T120000Z',
                        location: '',
                        description: '| Interview for the [Junior Engineer](https://vertex.io) Liat Bar (HR Director)',
                        attendees: ['ATTENDEE;CN="Alex Rivera";CUTYPE=INDIVIDUAL:MAILTO:alex.rivera@gmail.com'],
                    })),
                }],
            });

        await pollUserInbox(baseSettings);
        expect(eventsService.createEvent).toHaveBeenCalledTimes(2);
    });

    it('updates existing auto-created interview on calendar update and cancels on METHOD:CANCEL', async () => {
        applicationRepo.findAll.mockResolvedValue({
            data: [{ id: 10, company: 'Nimbus Cloud', role_id: 'Backend Engineer', status: 'Interviewing', date: '2026-12-20T10:00:00.000Z' }],
            error: null,
        });
        eventsRepo.findAll.mockResolvedValue({
            data: [{
                id: 77,
                type: 'interview',
                status: 'scheduled',
                source: 'email_auto',
                external_uid: 'gcal-interview-123456@google.com',
                company: 'Nimbus Cloud',
                title: 'Zoom Interview',
                date: '2027-01-10T10:00:00.000Z',
                details: 'Location: Room 2A',
                interviewers: ['Omer Levi'],
                application_id: 10,
            }],
            error: null,
        });

        setupImapWithMessages([
            { uid: 520, size: 1200, source: Buffer.from('raw-520') },
            { uid: 521, size: 1200, source: Buffer.from('raw-521') },
        ]);

        simpleParser
            .mockResolvedValueOnce({
                messageId: '<msg-520@nimbuscloud.com>',
                from: { value: [{ address: 'noa@nimbuscloud.com', name: 'Noa Levy' }] },
                subject: 'Updated invitation: Zoom Interview - Backend Engineer',
                text: 'Moved to new time.',
                date: new Date('2027-01-01T10:00:00.000Z'),
                attachments: [{
                    filename: 'invite.ics',
                    contentType: 'text/calendar',
                    content: Buffer.from(buildIcs({ dtStart: '20270111T120000Z', dtEnd: '20270111T124500Z' })),
                }],
            })
            .mockResolvedValueOnce({
                messageId: '<msg-521@nimbuscloud.com>',
                from: { value: [{ address: 'noa@nimbuscloud.com', name: 'Noa Levy' }] },
                subject: 'Canceled event: Zoom Interview - Backend Engineer',
                text: 'Canceled.',
                date: new Date('2027-01-01T14:00:00.000Z'),
                attachments: [{
                    filename: 'invite.ics',
                    contentType: 'text/calendar',
                    content: Buffer.from(buildIcs({ method: 'CANCEL', status: 'CANCELLED', dtStart: '20270111T120000Z' })),
                }],
            });

        await pollUserInbox(baseSettings);

        expect(eventsService.createEvent).not.toHaveBeenCalled();
        expect(eventsService.updateEvent).toHaveBeenCalledTimes(2);
        expect(notificationsService.createNotification.mock.calls[0][0].type).toBe('email_interview_updated');
        expect(notificationsService.createNotification.mock.calls[1][0].type).toBe('email_interview_canceled');
    });

    it('skips creating duplicate when user already manually added the interview', async () => {
        applicationRepo.findAll.mockResolvedValue({
            data: [{ id: 10, company: 'Nimbus Cloud', role_id: 'Backend Engineer', status: 'Interviewing', date: '2026-12-20T10:00:00.000Z' }],
            error: null,
        });
        eventsRepo.findAll.mockResolvedValue({
            data: [{
                id: 55,
                type: 'interview',
                status: 'scheduled',
                source: 'manual',
                company: 'Nimbus Cloud',
                title: 'Manual Zoom Call',
                date: '2027-01-10T10:00:00.000Z',
                interviewers: ['Omer Levi'],
                application_id: 10,
            }],
            error: null,
        });

        setupImapWithMessages([{ uid: 530, size: 1200, source: Buffer.from('raw-530') }]);
        simpleParser.mockResolvedValueOnce({
            messageId: '<msg-530@nimbuscloud.com>',
            from: { value: [{ address: 'noa@nimbuscloud.com', name: 'Noa Levy' }] },
            subject: 'Invitation: Zoom Interview',
            text: '',
            date: new Date('2027-01-01T10:00:00.000Z'),
            attachments: [{ filename: 'invite.ics', contentType: 'text/calendar', content: Buffer.from(buildIcs()) }],
        });

        await pollUserInbox(baseSettings);
        expect(eventsService.createEvent).not.toHaveBeenCalled();
        expect(notificationsService.createNotification).not.toHaveBeenCalled();
    });

    it('emits email_interview_suggestion (no auto-add, no status update) when 2 active apps match ambiguously', async () => {
        applicationRepo.findAll.mockResolvedValue({
            data: [
                { id: 10, company: 'Nimbus Cloud', role_id: 'Backend Engineer', status: 'Applied', date: '2026-12-20T10:00:00.000Z' },
                { id: 11, company: 'Nimbus Cloud', role_id: 'Frontend Engineer', status: 'Interviewing', date: '2026-12-22T10:00:00.000Z' },
            ],
            error: null,
        });

        setupImapWithMessages([{ uid: 540, size: 1200, source: Buffer.from('raw-540') }]);
        simpleParser.mockResolvedValueOnce({
            messageId: '<msg-540@nimbuscloud.com>',
            from: { value: [{ address: 'noa@nimbuscloud.com', name: 'Noa Levy' }] },
            subject: 'Invitation: Phone Interview with Nimbus Cloud',
            text: 'Looking forward to chatting!',
            date: new Date('2027-01-01T10:00:00.000Z'),
            attachments: [{
                filename: 'invite.ics',
                contentType: 'text/calendar',
                content: Buffer.from(buildIcs({
                    uid: 'gcal-ambig-123456@google.com',
                    summary: 'Phone Interview with Nimbus Cloud',
                    description: 'Short intro call',
                })),
            }],
        });

        await pollUserInbox(baseSettings);

        expect(eventsService.createEvent).not.toHaveBeenCalled();
        expect(applicationsService.updateApplication).not.toHaveBeenCalled();
        expect(notificationsService.createNotification).toHaveBeenCalledTimes(1);
        const notif = notificationsService.createNotification.mock.calls[0][0];
        expect(notif.type).toBe('email_interview_suggestion');
        expect(notif.metadata.candidate_applications.map((c) => c.id)).toEqual([11, 10]); // Interviewing sorted first
    });

    it('disambiguates 2 active apps automatically when the role title is inside the .ics DESCRIPTION', async () => {
        applicationRepo.findAll.mockResolvedValue({
            data: [
                { id: 10, company: 'Nimbus Cloud', role_id: 'Backend Engineer', status: 'Applied', date: '2026-12-20T10:00:00.000Z' },
                { id: 11, company: 'Nimbus Cloud', role_id: 'Data Analyst', status: 'Applied', date: '2026-12-22T10:00:00.000Z' },
            ],
            error: null,
        });

        setupImapWithMessages([{ uid: 545, size: 1200, source: Buffer.from('raw-545') }]);
        simpleParser.mockResolvedValueOnce({
            messageId: '<msg-545@nimbuscloud.com>',
            from: { value: [{ address: 'noa@nimbuscloud.com', name: 'Noa Levy' }] },
            subject: 'Your video interview with Nimbus Cloud',
            text: '',
            date: new Date('2027-01-01T10:00:00.000Z'),
            attachments: [{
                filename: 'invite.ics',
                contentType: 'text/calendar',
                content: Buffer.from(buildIcs({
                    uid: 'gcal-disambig-123456@google.com',
                    summary: 'Your video interview with Nimbus Cloud',
                    description: 'Interview for the Backend Engineer position with Omer Levi',
                })),
            }],
        });

        await pollUserInbox(baseSettings);

        expect(eventsService.createEvent).toHaveBeenCalledWith(
            'user-1',
            expect.objectContaining({ application_id: 10 }),
            expect.anything()
        );
        expect(notificationsService.createNotification.mock.calls[0][0].type).toBe('email_interview_added');
    });

    it('enforces MAX_AUTO_INTERVIEWS_PER_POLL flood cap and respects smtp_auto_create_interviews=false', async () => {
        applicationRepo.findAll.mockResolvedValue({
            data: [{ id: 10, company: 'Nimbus Cloud', role_id: 'Backend Engineer', status: 'Interviewing', date: '2026-12-20T10:00:00.000Z' }],
            error: null,
        });

        // Respect disabled toggle
        setupImapWithMessages([{ uid: 550, size: 1200, source: Buffer.from('raw-550') }]);
        simpleParser.mockResolvedValueOnce({
            messageId: '<msg-550@nimbuscloud.com>',
            from: { value: [{ address: 'noa@nimbuscloud.com', name: 'Noa Levy' }] },
            subject: 'Invitation: Zoom Interview',
            text: '',
            date: new Date('2027-01-01T10:00:00.000Z'),
            attachments: [{ filename: 'invite.ics', contentType: 'text/calendar', content: Buffer.from(buildIcs()) }],
        });
        await pollUserInbox({ ...baseSettings, smtp_auto_create_interviews: false });
        expect(eventsService.createEvent).not.toHaveBeenCalled();

        // Enforce per-poll flood cap
        const totalFlood = MAX_AUTO_INTERVIEWS_PER_POLL + 4;
        const floodMsgs = Array.from({ length: totalFlood }, (_, i) => ({
            uid: 600 + i,
            size: 1200,
            source: Buffer.from(`raw-${600 + i}`),
        }));
        setupImapWithMessages(floodMsgs);
        for (let i = 0; i < totalFlood; i++) {
            const day = String(10 + i).padStart(2, '0');
            simpleParser.mockResolvedValueOnce({
                messageId: `<flood-${i}@nimbuscloud.com>`,
                from: { value: [{ address: 'noa@nimbuscloud.com', name: 'Noa Levy' }] },
                subject: `Invitation: Round ${i} Interview`,
                text: '',
                date: new Date('2027-01-01T10:00:00.000Z'),
                attachments: [{
                    filename: 'invite.ics',
                    contentType: 'text/calendar',
                    content: Buffer.from(buildIcs({
                        uid: `flood-uid-${i}-12345678@google.com`,
                        summary: `Round ${i} Interview`,
                        dtStart: `202701${day}T100000Z`,
                        dtEnd: `202701${day}T103000Z`,
                    })),
                }],
            });
        }

        await pollUserInbox(baseSettings);
        expect(eventsService.createEvent).toHaveBeenCalledTimes(MAX_AUTO_INTERVIEWS_PER_POLL);
    });

    it('emits email_event_suggestion (never auto-added) for non-interview .ics invites and respects dismiss/toggle', async () => {
        applicationRepo.findAll.mockResolvedValue({ data: [], error: null });

        const workshopIcs = buildIcs({
            uid: 'community-workshop-123456@google.com',
            summary: 'Tech Community: Interview Prep Workshop',
            dtStart: '20270120T080000Z',
            dtEnd: '20270120T100000Z',
            location: '14 Maskit St, Herzliya',
            description: 'Morning workshop for engineers',
        });

        setupImapWithMessages([{ uid: 700, size: 1200, source: Buffer.from('raw-700') }]);
        simpleParser.mockResolvedValueOnce({
            messageId: '<msg-700@community.org>',
            from: { value: [{ address: 'events@community.org', name: 'Tech Community' }] },
            subject: 'Invitation: Tech Community: Interview Prep Workshop',
            text: 'See you there!',
            date: new Date('2027-01-01T10:00:00.000Z'),
            attachments: [{ filename: 'invite.ics', contentType: 'text/calendar', content: Buffer.from(workshopIcs) }],
        });

        await pollUserInbox({ ...baseSettings, smtp_suggest_calendar_events: true });

        expect(eventsService.createEvent).not.toHaveBeenCalled();
        expect(notificationsService.createNotification).toHaveBeenCalledTimes(1);
        const notif = notificationsService.createNotification.mock.calls[0][0];
        expect(notif.type).toBe('email_event_suggestion');
        expect(notif.metadata.event_candidate.title).toBe('Tech Community: Interview Prep Workshop');
        expect(notif.metadata.event_candidate.type).toBe('generic');

        // Disabled toggle suppresses non-interview suggestions
        jest.clearAllMocks();
        applicationRepo.findAll.mockResolvedValue({ data: [], error: null });
        eventsRepo.findAll.mockResolvedValue({ data: [], error: null });
        notificationsService.getRecentByType.mockResolvedValue([]);
        setupImapWithMessages([{ uid: 701, size: 1200, source: Buffer.from('raw-701') }]);
        simpleParser.mockResolvedValueOnce({
            messageId: '<msg-701@community.org>',
            from: { value: [{ address: 'events@community.org', name: 'Tech Community' }] },
            subject: 'Invitation: Tech Community: Interview Prep Workshop',
            text: 'See you there!',
            date: new Date('2027-01-01T10:00:00.000Z'),
            attachments: [{ filename: 'invite.ics', contentType: 'text/calendar', content: Buffer.from(workshopIcs) }],
        });

        await pollUserInbox({ ...baseSettings, smtp_suggest_calendar_events: false });
        expect(notificationsService.createNotification).not.toHaveBeenCalled();
    });
});
