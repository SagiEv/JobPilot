'use strict';

const {
    extractIcsFromParsedEmail,
    parseIcs,
    MAX_ICS_BYTES,
    MAX_ICS_LINES,
} = require('../../utils/icsParser.util');

describe('icsParser.util', () => {
    it('parses a Comeet UTC .ics invite with folded lines and escaped sequences', () => {
        const ics = [
            'BEGIN:VCALENDAR',
            'VERSION:2.0',
            'PRODID:-//COMEET.CO//mxm.dk//',
            'METHOD:REQUEST',
            'BEGIN:VEVENT',
            'SUMMARY:Your in-person interview with Solara Energy [Junior Backend Engin',
            ' eer]',
            'DTSTART:20260621T110000Z',
            'DTEND:20260621T123000Z',
            'UID:OC0x999LoER0x11111LoAC0x22222@interview.comeet.co',
            'SEQUENCE:1001',
            'ATTENDEE;CN="Alex Rivera";CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT:MAILTO:alex.rivera@gmail.com',
            'ATTENDEE;CN="Dana Cohen";CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT:MAILTO:dana@solaraenergy.com',
            'DESCRIPTION:Interview with Dana Cohen (CTO)\\, Sunday\\, June 21\\n12 Main St',
            'ORGANIZER;CN="Solara Recruiting":MAILTO:scheduler@comeet-notifications.com',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\r\n');

        const parsed = parseIcs(ics);
        expect(parsed).not.toBeNull();
        expect(parsed.method).toBe('REQUEST');
        expect(parsed.summary).toBe('Your in-person interview with Solara Energy [Junior Backend Engineer]');
        expect(parsed.dtStart).toBe('2026-06-21T11:00:00.000Z');
        expect(parsed.dtEnd).toBe('2026-06-21T12:30:00.000Z');
        expect(parsed.allDay).toBe(false);
        expect(parsed.externalUid).toBe('OC0x999LoER0x11111LoAC0x22222@interview.comeet.co');
        expect(parsed.description).toContain('Interview with Dana Cohen (CTO), Sunday, June 21\n12 Main St');
        expect(parsed.attendees).toHaveLength(2);
    });

    it('resolves Google Calendar TZID=Asia/Jerusalem accurately across winter (+02:00) and summer (+03:00)', () => {
        const winterIcs = [
            'BEGIN:VCALENDAR',
            'METHOD:REQUEST',
            'BEGIN:VEVENT',
            'UID:winter123456@google.com',
            'DTSTART;TZID=Asia/Jerusalem:20261215T140000',
            'DTEND;TZID=Asia/Jerusalem:20261215T153000',
            'SUMMARY:On-site Interview',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\r\n');

        const summerIcs = [
            'BEGIN:VCALENDAR',
            'METHOD:REQUEST',
            'BEGIN:VEVENT',
            'UID:summer123456@google.com',
            'DTSTART;TZID=Asia/Jerusalem:20260825T140000',
            'DTEND;TZID=Asia/Jerusalem:20260825T150000',
            'SUMMARY:Technical Interview',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\r\n');

        expect(parseIcs(winterIcs).dtStart).toBe('2026-12-15T12:00:00.000Z');
        expect(parseIcs(winterIcs).dtEnd).toBe('2026-12-15T13:30:00.000Z');
        expect(parseIcs(summerIcs).dtStart).toBe('2026-08-25T11:00:00.000Z');
        expect(parseIcs(summerIcs).dtEnd).toBe('2026-08-25T12:00:00.000Z');
    });

    it('maps Outlook Windows TZID (Israel Standard Time) and ignores nested VALARM blocks', () => {
        const ics = [
            'BEGIN:VCALENDAR',
            'METHOD:REQUEST',
            'BEGIN:VEVENT',
            'UID:outlook-event-987654321@contoso.com',
            'DTSTART;TZID="Israel Standard Time":20261210T100000',
            'DTEND;TZID="Israel Standard Time":20261210T104500',
            'SUMMARY:Teams Technical Interview',
            'BEGIN:VALARM',
            'ACTION:DISPLAY',
            'DESCRIPTION:Reminder',
            'TRIGGER:-PT15M',
            'END:VALARM',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\r\n');

        const parsed = parseIcs(ics);
        expect(parsed.dtStart).toBe('2026-12-10T08:00:00.000Z');
        expect(parsed.description).toBe(''); // VALARM DESCRIPTION did not clobber VEVENT DESCRIPTION
    });

    it('parses METHOD:CANCEL and STATUS:CANCELLED cleanly', () => {
        const ics = [
            'BEGIN:VCALENDAR',
            'METHOD:CANCEL',
            'BEGIN:VEVENT',
            'UID:cancel-event-999999@google.com',
            'DTSTART:20261215T120000Z',
            'STATUS:CANCELLED',
            'SUMMARY:Canceled Interview',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\r\n');

        const parsed = parseIcs(ics);
        expect(parsed.method).toBe('CANCEL');
        expect(parsed.status).toBe('CANCELLED');
    });

    it('extracts .ics from attachments or inline MIME fallback', () => {
        const ics = 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:abc12345678\r\nDTSTART:20261215T120000Z\r\nEND:VEVENT\r\nEND:VCALENDAR';
        const fromAttachment = extractIcsFromParsedEmail({
            attachments: [{ filename: 'invite.ics', contentType: 'text/calendar', content: Buffer.from(ics) }],
        });
        expect(fromAttachment).toBe(ics);

        const fromInline = extractIcsFromParsedEmail({ attachments: [] }, Buffer.from(`Headers\r\n\r\n${ics}\r\n--boundary--`));
        expect(fromInline).toBe(ics);
    });

    describe('security & anti-abuse guards', () => {
        it('rejects oversized .ics payloads exceeding MAX_ICS_BYTES', () => {
            const huge = 'BEGIN:VCALENDAR\nBEGIN:VEVENT\nDESCRIPTION:' + 'A'.repeat(MAX_ICS_BYTES + 100) + '\nEND:VEVENT\nEND:VCALENDAR';
            expect(parseIcs(huge)).toEqual({ rejectedReason: 'oversized_ics' });

            const extracted = extractIcsFromParsedEmail({
                attachments: [{ filename: 'bomb.ics', contentType: 'text/calendar', content: Buffer.from(huge) }],
            });
            expect(extracted).toBeNull();
        });

        it('rejects .ics files exceeding MAX_ICS_LINES', () => {
            const manyLines = ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', ...Array(MAX_ICS_LINES + 5).fill('X-PAD:1'), 'END:VEVENT', 'END:VCALENDAR'].join('\n');
            expect(parseIcs(manyLines)).toEqual({ rejectedReason: 'too_many_lines' });
        });

        it('rejects daily/weekly recurring RRULE series', () => {
            const recurring = [
                'BEGIN:VCALENDAR',
                'BEGIN:VEVENT',
                'UID:recurring-standup-12345@co.com',
                'DTSTART:20261215T090000Z',
                'RRULE:FREQ=WEEKLY;BYDAY=MO',
                'SUMMARY:Weekly Team Sync',
                'END:VEVENT',
                'END:VCALENDAR',
            ].join('\n');
            expect(parseIcs(recurring)).toEqual({ rejectedReason: 'recurring_series' });
        });

        it('only parses the first VEVENT (ignores multi-event calendar dumps)', () => {
            const multi = [
                'BEGIN:VCALENDAR',
                'BEGIN:VEVENT',
                'UID:first-event-123456@co.com',
                'DTSTART:20261215T090000Z',
                'SUMMARY:First Interview',
                'END:VEVENT',
                'BEGIN:VEVENT',
                'UID:second-event-999999@co.com',
                'DTSTART:20261216T090000Z',
                'SUMMARY:Second Spam Event',
                'END:VEVENT',
                'END:VCALENDAR',
            ].join('\n');
            const parsed = parseIcs(multi);
            expect(parsed.summary).toBe('First Interview');
            expect(parsed.externalUid).toBe('first-event-123456@co.com');
        });

        it('strips HTML script tags, null bytes, and Unicode bidi overrides, and nulls short generic UIDs', () => {
            const malicious = [
                'BEGIN:VCALENDAR',
                'BEGIN:VEVENT',
                'UID:123',
                'DTSTART:20261215T090000Z',
                'SUMMARY:Interview\u0000\u202E<script>alert(1)</script> with Acme',
                'DESCRIPTION:<p>Hello</p><script>evil()</script><br>Meet us here',
                'END:VEVENT',
                'END:VCALENDAR',
            ].join('\n');

            const parsed = parseIcs(malicious);
            expect(parsed.externalUid).toBeNull(); // < 8 chars generic UID rejected
            expect(parsed.summary).not.toContain('<script>');
            expect(parsed.summary).not.toContain('\u0000');
            expect(parsed.summary).not.toContain('\u202E');
            expect(parsed.description).not.toContain('evil()');
            expect(parsed.description).toContain('Hello');
            expect(parsed.description).toContain('Meet us here');
        });
    });
});
