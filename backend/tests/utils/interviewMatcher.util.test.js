'use strict';

const { matchExistingInterview, isDuplicateInterviewSuggestion } = require('../../utils/interviewMatcher.util');

describe('interviewMatcher.util', () => {
    const baseCandidate = {
        action: 'upsert',
        title: 'Your in-person interview with Vertex Security',
        company: 'Vertex Security',
        date: '2026-12-15T10:30:00.000Z',
        details: 'Meeting link: https://meet.google.com/abc-defg-hij\nLocation: Main St 10',
        interviewers: ['Ronen Paz'],
        meetingUrl: 'https://meet.google.com/abc-defg-hij',
        externalUid: 'vertex-uid-111111@interview.comeet.co',
    };

    it('detects manual duplicate within 30 minutes even when company suffix differs', () => {
        const manualEvents = [{
            id: 28,
            type: 'interview',
            status: 'scheduled',
            source: 'manual',
            company: 'Vertex ',
            title: 'In-person technical interview',
            date: '2026-12-15T10:45:00.000Z', // 15 min diff
            interviewers: ['Ronen Paz'],
            application_id: 359,
        }];

        const res = matchExistingInterview(baseCandidate, manualEvents, {
            applicationIds: [359],
            company: 'Vertex Security',
            timezone: 'Asia/Jerusalem',
        });
        expect(res.outcome).toBe('duplicate');
        expect(res.reason).toBe('time_proximity');
    });

    it('keeps back-to-back 45-min onsite panels with different interviewers distinct (NOT duplicate)', () => {
        const existingPanel1 = [{
            id: 28,
            type: 'interview',
            status: 'scheduled',
            source: 'email_auto',
            external_uid: 'vertex-panel-1@interview.comeet.co',
            company: 'Vertex Security',
            title: 'Your in-person interview with Vertex Security',
            date: '2026-12-15T10:30:00.000Z',
            details: 'Location: 13 Begin Rd',
            interviewers: ['Ronen Paz'],
            application_id: 359,
        }];

        const panel2Candidate = {
            ...baseCandidate,
            date: '2026-12-15T11:15:00.000Z', // 45 min later (back-to-back)
            details: 'Location: 13 Begin Rd',
            meetingUrl: '',
            interviewers: ['Liat Bar'], // different interviewer
            externalUid: 'vertex-panel-2@interview.comeet.co',
        };

        const res = matchExistingInterview(panel2Candidate, existingPanel1, {
            applicationIds: [359],
            company: 'Vertex Security',
            timezone: 'Asia/Jerusalem',
        });
        expect(res.outcome).toBe('create');
    });

    it('catches same-day manual AM/PM typo via matching meeting link or overlapping interviewer', () => {
        const manualAmPmTypo = [{
            id: 38,
            type: 'interview',
            status: 'scheduled',
            source: 'manual',
            company: 'Vertex Security',
            title: 'Intro Video Call',
            date: '2026-12-15T20:30:00.000Z', // 10h shift on same Israel day
            details: 'Join at https://meet.google.com/abc-defg-hij',
            interviewers: [],
            application_id: 359,
        }];

        const res = matchExistingInterview(baseCandidate, manualAmPmTypo, {
            applicationIds: [359],
            company: 'Vertex Security',
            timezone: 'Asia/Jerusalem',
        });
        expect(res.outcome).toBe('duplicate');
        expect(res.reason).toBe('meeting_link');
    });

    it('routes external_uid updates and cancellations on email_auto events and returns noop when unchanged', () => {
        const autoEvent = {
            id: 90,
            type: 'interview',
            status: 'scheduled',
            source: 'email_auto',
            external_uid: 'gcal-onsite-987654321@google.com',
            company: 'Nimbus Cloud',
            title: 'On-site Interview',
            date: '2026-12-15T12:00:00.000Z',
            details: 'Location: Room 2A',
            interviewers: ['Omer Levi'],
            application_id: 549,
        };

        // Unchanged resend -> noop
        const unchanged = matchExistingInterview({
            action: 'upsert',
            title: 'On-site Interview',
            company: 'Nimbus Cloud',
            date: '2026-12-15T12:00:00.000Z',
            details: 'Location: Room 2A',
            interviewers: ['Omer Levi'],
            externalUid: 'gcal-onsite-987654321@google.com',
        }, [autoEvent], { applicationIds: [549], company: 'Nimbus Cloud' });
        expect(unchanged.outcome).toBe('noop');

        // Changed interviewer & room (even with SEQUENCE:0) -> update
        const updated = matchExistingInterview({
            action: 'upsert',
            title: 'On-site Interview',
            company: 'Nimbus Cloud',
            date: '2026-12-15T12:00:00.000Z',
            details: 'Location: Room 4B',
            interviewers: ['Fadi Mansour'],
            externalUid: 'gcal-onsite-987654321@google.com',
        }, [autoEvent], { applicationIds: [549], company: 'Nimbus Cloud' });
        expect(updated.outcome).toBe('update');
        expect(updated.changedFields).toEqual(expect.arrayContaining(['interviewers', 'location']));

        // Cancel invite -> cancel
        const canceled = matchExistingInterview({
            action: 'cancel',
            title: 'On-site Interview',
            company: 'Nimbus Cloud',
            date: '2026-12-15T12:00:00.000Z',
            externalUid: 'gcal-onsite-987654321@google.com',
        }, [autoEvent], { applicationIds: [549], company: 'Nimbus Cloud' });
        expect(canceled.outcome).toBe('cancel');
    });

    it('anti-spoofing: refuses to mutate source="manual" events or another company event via shared external_uid', () => {
        const otherCompanyAuto = {
            id: 91,
            type: 'interview',
            status: 'scheduled',
            source: 'email_auto',
            external_uid: 'shared-uid-12345678',
            company: 'OtherCorp',
            title: 'Interview',
            date: '2026-12-15T12:00:00.000Z',
            application_id: 999,
        };

        const spoofAttempt = matchExistingInterview({
            action: 'cancel',
            company: 'Vertex Security',
            date: '2026-12-15T12:00:00.000Z',
            externalUid: 'shared-uid-12345678',
        }, [otherCompanyAuto], { applicationIds: [359], company: 'Vertex Security' });
        expect(spoofAttempt.outcome).toBe('duplicate');
        expect(spoofAttempt.reason).toBe('external_uid_protected');

        const manualEvent = { ...otherCompanyAuto, source: 'manual', company: 'Vertex Security', application_id: 359 };
        const manualTamper = matchExistingInterview({
            action: 'cancel',
            company: 'Vertex Security',
            date: '2026-12-15T12:00:00.000Z',
            externalUid: 'shared-uid-12345678',
        }, [manualEvent], { applicationIds: [359], company: 'Vertex Security' });
        expect(manualTamper.outcome).toBe('duplicate');
        expect(manualTamper.reason).toBe('external_uid_protected');
    });

    it('suppresses previously reverted external_uid and deduplicates pending interview suggestions', () => {
        const res = matchExistingInterview(baseCandidate, [], {
            applicationIds: [359],
            company: 'Vertex Security',
            suppressedExternalUids: new Set([baseCandidate.externalUid]),
        });
        expect(res.outcome).toBe('suppressed');

        const isDupSugg = isDuplicateInterviewSuggestion(baseCandidate, [{
            metadata: {
                interview_candidate: {
                    external_uid: baseCandidate.externalUid,
                    company: 'Vertex Security',
                    date: baseCandidate.date,
                },
            },
        }], 'Asia/Jerusalem');
        expect(isDupSugg).toBe(true);
    });
});
