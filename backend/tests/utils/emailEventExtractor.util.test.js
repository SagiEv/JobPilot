'use strict';

const { parseIcs } = require('../../utils/icsParser.util');
const {
    extractNonInterviewEventCandidate,
    isDuplicateCalendarEvent,
    isDuplicateEventSuggestion,
} = require('../../utils/emailEventExtractor.util');

const FIXED_NOW = Date.parse('2027-01-01T10:00:00.000Z');

describe('emailEventExtractor.util', () => {
    it('extracts upcoming non-interview .ics invites (workshops, career prep, personal tickets)', () => {
        const ics = parseIcs([
            'BEGIN:VCALENDAR',
            'METHOD:REQUEST',
            'BEGIN:VEVENT',
            'UID:workshop-prep-123456@google.com',
            'DTSTART;TZID=Asia/Jerusalem:20270115T083000',
            'DTEND;TZID=Asia/Jerusalem:20270115T123000',
            'LOCATION:14 Maskit St, Herzliya',
            'SUMMARY:Tech Community: Interview Prep Workshop',
            'DESCRIPTION:Morning of technical interview preparation and networking.',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\r\n'));

        const cand = extractNonInterviewEventCandidate(
            {
                from: 'events@techcommunity.org',
                subject: 'הזמנה: Tech Community: Interview Prep Workshop, יום ו׳ 15 בינו׳ 2027',
                bodyText: '',
                icsEvent: ics,
                classifiedStatus: 'unknown',
            },
            { timezone: 'Asia/Jerusalem', nowMs: FIXED_NOW }
        );

        expect(cand).not.toBeNull();
        expect(cand.type).toBe('generic');
        expect(cand.extractionSource).toBe('ics');
        expect(cand.date).toBe('2027-01-15T06:30:00.000Z');
        expect(cand.title).toBe('Tech Community: Interview Prep Workshop');
        expect(cand.details).toContain('Location: 14 Maskit St, Herzliya');
        expect(cand.details).toContain('Duration: 240 min');
        expect(cand.externalUid).toBe('workshop-prep-123456@google.com');
    });

    it('extracts Tier-2 fixed-window assessment and Luma ticket RSVP emails without .ics', () => {
        const assessment = extractNonInterviewEventCandidate(
            {
                from: 'CloudWorks Hiring <support@hackerrankforwork.com>',
                subject: 'CloudWorks | Intern Hiring Assessment',
                bodyText: 'Assessment date: Monday 4th January 2027.\nAssessment login window: 12PM Israel time\nDuration: 90 minutes.',
                icsEvent: null,
                classifiedStatus: 'Assessment',
                matchedCompany: 'CloudWorks',
            },
            { timezone: 'Asia/Jerusalem', nowMs: FIXED_NOW }
        );
        expect(assessment).not.toBeNull();
        expect(assessment.extractionSource).toBe('assessment_text');
        expect(assessment.date).toBe('2027-01-04T10:00:00.000Z');

        const ticket = extractNonInterviewEventCandidate(
            {
                from: 'Luma Events <noreply@lu.ma>',
                subject: 'Ticket: Builders Meetup Tel Aviv',
                bodyText: 'Your spot is confirmed!\nWednesday, 13 January 2027\n17:00 - 20:00 GMT+2\nhttps://luma.com/e/ticket/evt-xyz123',
                icsEvent: null,
                classifiedStatus: 'unknown',
            },
            { timezone: 'Asia/Jerusalem', nowMs: FIXED_NOW }
        );
        expect(ticket).not.toBeNull();
        expect(ticket.extractionSource).toBe('rsvp_text');
        expect(ticket.date).toBe('2027-01-13T15:00:00.000Z');
    });

    it('rejects past events, METHOD:CANCEL, and generic non-RSVP prose', () => {
        const pastIcs = parseIcs([
            'BEGIN:VCALENDAR',
            'METHOD:REQUEST',
            'BEGIN:VEVENT',
            'UID:past-event-123456@google.com',
            'DTSTART:20261201T100000Z',
            'SUMMARY:Old Meetup',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n'));
        expect(extractNonInterviewEventCandidate({ icsEvent: pastIcs }, { nowMs: FIXED_NOW })).toBeNull();

        const cancelIcs = parseIcs([
            'BEGIN:VCALENDAR',
            'METHOD:CANCEL',
            'BEGIN:VEVENT',
            'UID:cancel-ev-123456@google.com',
            'DTSTART:20270120T100000Z',
            'STATUS:CANCELLED',
            'SUMMARY:Canceled Meetup',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n'));
        expect(extractNonInterviewEventCandidate({ icsEvent: cancelIcs }, { nowMs: FIXED_NOW })).toBeNull();

        const regularEmail = extractNonInterviewEventCandidate({
            from: 'newsletter@blog.com',
            subject: 'Weekly Digest',
            bodyText: 'On January 20, 2027 at 10:00 AM we publish our next issue.',
            icsEvent: null,
            classifiedStatus: 'unknown',
        }, { nowMs: FIXED_NOW });
        expect(regularEmail).toBeNull();
    });

    it('deduplicates against existing manual generic events and pending suggestions', () => {
        const cand = {
            title: 'Builders Meetup Tel Aviv',
            date: '2027-01-13T15:00:00.000Z',
            details: 'https://luma.com/e/ticket/evt-xyz123',
            externalUid: 'luma-uid-12345678',
        };

        expect(isDuplicateCalendarEvent(cand, [{
            id: 42,
            type: 'generic',
            status: 'scheduled',
            title: 'Builders Meetup Tel Aviv',
            date: '2027-01-13T15:10:00.000Z',
        }], 'Asia/Jerusalem')).toBe(true);

        expect(isDuplicateCalendarEvent(cand, [{
            id: 43,
            type: 'generic',
            status: 'scheduled',
            title: 'Different Title',
            date: '2027-01-13T18:00:00.000Z',
            details: 'Ticket: https://luma.com/e/ticket/evt-xyz123',
        }], 'Asia/Jerusalem')).toBe(true);

        expect(isDuplicateEventSuggestion(cand, [{
            metadata: { event_candidate: { external_uid: 'luma-uid-12345678', title: 'Builders Meetup', date: '2027-01-13T15:00:00.000Z' } },
        }], 'Asia/Jerusalem')).toBe(true);
    });
});
