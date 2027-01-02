'use strict';

const { parseIcs } = require('../../utils/icsParser.util');
const {
    extractInterviewCandidate,
    extractSafeMeetingUrl,
    MAX_TITLE_LEN,
    MAX_DETAILS_LEN,
    MAX_INTERVIEWERS,
} = require('../../utils/emailInterviewExtractor.util');

const FIXED_NOW = Date.parse('2026-12-01T10:00:00.000Z');

describe('emailInterviewExtractor.util', () => {
    it('extracts a Google Calendar Hebrew invite, filtering resources, bots, optional coordinators, and Gmail dot-variants', () => {
        const ics = parseIcs([
            'BEGIN:VCALENDAR',
            'PRODID:-//Google Inc//Google Calendar 70.9054//EN',
            'METHOD:REQUEST',
            'BEGIN:VEVENT',
            'DTSTART;TZID=Asia/Jerusalem:20261215T140000',
            'DTEND;TZID=Asia/Jerusalem:20261215T153000',
            'UID:gcal-onsite-987654321@google.com',
            'ATTENDEE;CUTYPE=RESOURCE;ROLE=REQ-PARTICIPANT;CN=IL - Room 4A [VC]:mailto:co_123@resource.calendar.google.com',
            'ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;CN=Omer Levi:mailto:omer@nimbuscloud.com',
            'ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;CN=Maya Golan:mailto:maya@nimbuscloud.com',
            'ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=OPT-PARTICIPANT;CN=Noa Recruiter:mailto:noa@nimbuscloud.com',
            'ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;CN=alex.rivera@gmail.com:mailto:alex.rivera@gmail.com',
            'ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;CN=schedule@rose.greenhouse.io:mailto:schedule@rose.greenhouse.io',
            'LOCATION:IL - Room 4A [VC]',
            'DESCRIPTION:Hi Alex\\,\\n\\nOur office is at 10 HaBarzel St.\\n_________________\\nFor internal use:\\nhttps://nimbus.greenhouse.io/guides/123',
            'SUMMARY:*On-site* Interview: Alex Rivera - Backend Engineer <> Omer Levi & Maya Golan',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\r\n'));

        const cand = extractInterviewCandidate(
            {
                subject: 'הזמנה: *On-site* Interview: Alex Rivera - Backend Engineer, יום ג׳ 15 בדצמ׳ 2026',
                bodyText: '',
                icsEvent: ics,
                classifiedStatus: 'Interviewing',
                matchedCompany: 'Nimbus Cloud',
            },
            {
                userEmail: 'alexrivera@gmail.com', // Gmail dot-variant of alex.rivera@gmail.com
                candidateName: 'Alex Rivera',
                timezone: 'Asia/Jerusalem',
                nowMs: FIXED_NOW,
            }
        );

        expect(cand).not.toBeNull();
        expect(cand.action).toBe('upsert');
        expect(cand.date).toBe('2026-12-15T12:00:00.000Z');
        expect(cand.interviewers).toEqual(['Omer Levi', 'Maya Golan']);
        expect(cand.details).toContain('Location: IL - Room 4A [VC]');
        expect(cand.details).toContain('Duration: 90 min');
        expect(cand.details).not.toContain('greenhouse.io/guides');
        expect(cand.title).not.toContain('*');
        expect(cand.title).not.toContain('Alex Rivera');
        expect(cand.externalUid).toBe('gcal-onsite-987654321@google.com');
    });

    it('extracts Comeet interviewer names from DESCRIPTION when ATTENDEE only lists the candidate', () => {
        const ics = parseIcs([
            'BEGIN:VCALENDAR',
            'PRODID:-//COMEET.CO//mxm.dk//',
            'METHOD:REQUEST',
            'BEGIN:VEVENT',
            'SUMMARY:Your in-person interview with Vertex Security',
            'DTSTART:20261210T093000Z',
            'DTEND:20261210T101500Z',
            'UID:OC0x944LoSC0x2ec9d767L@interview.comeet.co',
            'ATTENDEE;CN="Alex Rivera";CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT:MAILTO:alex.rivera@gmail.com',
            'DESCRIPTION:Reply above to continue the conversation with Liat Bar. Sent by Spark Hire Recruit on behalf of Vertex Security\\n---\\n| Interview for the [Junior Engineer](https://vertex.io/careers) Ronen Paz (VP R&D)\\n| 13 Begin Rd\\, Ramat Gan',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\r\n'));

        const cand = extractInterviewCandidate(
            {
                subject: 'Your in-person interview with Vertex Security',
                bodyText: '',
                icsEvent: ics,
                classifiedStatus: 'Interviewing',
                matchedCompany: 'Vertex Security',
            },
            {
                userEmail: 'alex.rivera@gmail.com',
                candidateName: 'Alex Rivera',
                timezone: 'Asia/Jerusalem',
                nowMs: FIXED_NOW,
            }
        );

        expect(cand).not.toBeNull();
        expect(cand.interviewers).toEqual(['Ronen Paz']);
        expect(cand.details).toContain('Duration: 45 min');
    });

    it('extracts Tier-2 structured Greenhouse reminder without .ics and rejects scheduling-availability requests', () => {
        const reminder = extractInterviewCandidate(
            {
                subject: 'Interview reminder: Backend Engineer at ShieldPay',
                bodyText: 'Hi Alex,\n\nInterview details:\nDate/Time: Dec 12, 2026 9:30am-11:00am (GMT+02:00) Jerusalem\nInterviewers: Tal Cohen, Adi Mizrahi\n',
                icsEvent: null,
                classifiedStatus: 'Interviewing',
                matchedCompany: 'ShieldPay',
            },
            { timezone: 'Asia/Jerusalem', nowMs: FIXED_NOW }
        );
        expect(reminder).not.toBeNull();
        expect(reminder.extractionSource).toBe('structured_text');
        expect(reminder.date).toBe('2026-12-12T07:30:00.000Z');
        expect(reminder.interviewers).toEqual(['Tal Cohen', 'Adi Mizrahi']);

        const schedulingReq = extractInterviewCandidate(
            {
                subject: 'Scheduling your In-person interview with Vertex Security',
                bodyText: 'Please select a time for your interview using the link below.',
                icsEvent: null,
                classifiedStatus: 'Interviewing',
                matchedCompany: 'Vertex Security',
            },
            { timezone: 'Asia/Jerusalem', nowMs: FIXED_NOW }
        );
        expect(schedulingReq).toBeNull();
    });

    it('blocks Interview Prep workshops and meetups even when an .ics is attached', () => {
        const ics = parseIcs([
            'BEGIN:VCALENDAR',
            'METHOD:REQUEST',
            'BEGIN:VEVENT',
            'UID:prep-workshop-123456@google.com',
            'DTSTART:20261220T063000Z',
            'SUMMARY:Community Tech: Interview Prep Workshop',
            'DESCRIPTION:בוקר של הכנה לראיונות טכניים',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\r\n'));

        const cand = extractInterviewCandidate(
            {
                subject: 'הזמנה: Community Tech: Interview Prep Workshop',
                bodyText: 'הכנה לראיונות טכניים',
                icsEvent: ics,
                classifiedStatus: 'Interviewing',
                matchedCompany: 'Meta',
            },
            { timezone: 'Asia/Jerusalem', nowMs: FIXED_NOW }
        );
        expect(cand).toBeNull();
    });

    it('enforces URL allowlist (rejects javascript:/data:/localhost), date sanity bounds, and length/cardinality caps', () => {
        expect(extractSafeMeetingUrl('javascript:alert(1)')).toBe('');
        expect(extractSafeMeetingUrl('data:text/html,<script>alert(1)</script>')).toBe('');
        expect(extractSafeMeetingUrl('https://localhost/j/123456789')).toBe('');
        expect(extractSafeMeetingUrl('https://127.0.0.1/meet/abc')).toBe('');
        expect(extractSafeMeetingUrl('https://us02web.zoom.us/j/98765432101?pwd=abc')).toBe('https://us02web.zoom.us/j/98765432101?pwd=abc');

        // Far-future date (>365d) rejected
        const farFutureIcs = parseIcs([
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'UID:far-future-12345678@co.com',
            'DTSTART:20350101T100000Z',
            'SUMMARY:Interview in 2035',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n'));
        expect(extractInterviewCandidate({
            subject: 'Interview in 2035',
            icsEvent: farFutureIcs,
            classifiedStatus: 'Interviewing',
            matchedCompany: 'Acme',
        }, { nowMs: FIXED_NOW })).toBeNull();

        // Cardinality & length caps
        const attendees = Array.from({ length: 15 }, (_, i) =>
            `ATTENDEE;CN="Interviewer ${i} ${'X'.repeat(90)}";CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT:mailto:p${i}@acme.com`
        );
        const hugeFieldsIcs = parseIcs([
            'BEGIN:VCALENDAR',
            'BEGIN:VEVENT',
            'UID:caps-test-12345678@co.com',
            'DTSTART:20261215T100000Z',
            `SUMMARY:Interview ${'T'.repeat(300)}`,
            `DESCRIPTION:${'D'.repeat(3000)}`,
            ...attendees,
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\n'));

        const capped = extractInterviewCandidate({
            subject: 'Interview',
            icsEvent: hugeFieldsIcs,
            classifiedStatus: 'Interviewing',
            matchedCompany: 'Acme',
        }, { nowMs: FIXED_NOW });
        expect(capped.title.length).toBeLessThanOrEqual(MAX_TITLE_LEN);
        expect(capped.details.length).toBeLessThanOrEqual(MAX_DETAILS_LEN);
        expect(capped.interviewers.length).toBeLessThanOrEqual(MAX_INTERVIEWERS);
    });
});
