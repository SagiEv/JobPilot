import { describe, it, expect } from 'vitest';
import { buildApplicationProgress } from '../applicationProgress';

describe('buildApplicationProgress', () => {
    it('places Withdrawn right after Screening & Assessment and keeps remaining stages unreached', () => {
        const result = buildApplicationProgress({
            currentStatus: 'Withdrawn',
            history: [
                { id: 1, event_type: 'Application Added', new_status: 'Applied', event_date: '2026-12-01' },
                { id: 2, event_type: 'Status Change', old_status: 'Applied', new_status: 'Screening', event_date: '2026-12-03' },
                { id: 3, event_type: 'Status Change', old_status: 'Screening', new_status: 'Assessment', event_date: '2026-12-05' },
                { id: 4, event_type: 'Status Change', old_status: 'Assessment', new_status: 'Withdrawn', event_date: '2026-12-08' },
            ],
        });

        expect(result.steps.map((s) => `${s.key}:${s.state}`)).toEqual([
            'applied:done',
            'screening:done',
            'assessment:done',
            'withdrawn:withdrawn',
            'interviewing:unreached',
            'offer:unreached',
            'hired:unreached',
        ]);
        expect(result.steps.map((s) => s.connectorToNext)).toEqual([
            'done',
            'done',
            'withdrawn',
            'unreached',
            'unreached',
            'unreached',
            null,
        ]);
    });

    it('places Rejected right after Applied for direct/automatic rejections', () => {
        const result = buildApplicationProgress({
            currentStatus: 'Rejected',
            history: [
                { id: 1, event_type: 'Application Added', new_status: 'Applied', event_date: '2026-12-01' },
                { id: 2, event_type: 'Status Change', old_status: 'Applied', new_status: 'Rejected', event_date: '2026-12-04' },
            ],
        });

        expect(result.steps.map((s) => `${s.key}:${s.state}`)).toEqual([
            'applied:done',
            'rejected:rejected',
            'screening:unreached',
            'assessment:unreached',
            'interviewing:unreached',
            'offer:unreached',
            'hired:unreached',
        ]);
        expect(result.steps[0].connectorToNext).toBe('rejected');
        expect(result.steps[1].connectorToNext).toBe('unreached');
    });

    it('marks skipped earlier stages as bypassed instead of falsely done when jumping Applied -> Interviewing', () => {
        const result = buildApplicationProgress({
            currentStatus: 'Interviewing',
            history: [
                { id: 1, event_type: 'Application Added', new_status: 'Applied', event_date: '2026-12-01' },
                { id: 2, event_type: 'Status Change', old_status: 'Applied', new_status: 'Interviewing', event_date: '2026-12-06' },
            ],
        });

        expect(result.steps.map((s) => `${s.key}:${s.state}`)).toEqual([
            'applied:done',
            'screening:bypassed',
            'assessment:bypassed',
            'interviewing:active',
            'offer:future',
            'hired:future',
        ]);
        expect(result.steps.map((s) => s.connectorToNext)).toEqual([
            'bypassed',
            'bypassed',
            'bypassed',
            'future',
            'future',
            null,
        ]);
    });

    it('marks Screening & Assessment done when active status is Interviewing and both occurred', () => {
        const result = buildApplicationProgress({
            currentStatus: 'Interviewing',
            history: [
                { id: 1, event_type: 'Application Added', new_status: 'Applied', event_date: '2026-12-01' },
                { id: 2, event_type: 'Status Change', old_status: 'Applied', new_status: 'Screening', event_date: '2026-12-02' },
                { id: 3, event_type: 'Status Change', old_status: 'Screening', new_status: 'Assessment', event_date: '2026-12-04' },
                { id: 4, event_type: 'Status Change', old_status: 'Assessment', new_status: 'Interviewing', event_date: '2026-12-07' },
            ],
        });

        expect(result.steps.map((s) => `${s.key}:${s.state}`)).toEqual([
            'applied:done',
            'screening:done',
            'assessment:done',
            'interviewing:active',
            'offer:future',
            'hired:future',
        ]);
    });

    it('places Rejected after Interviewing with bypassed Assessment when path was Applied -> Screening -> Interviewing -> Rejected', () => {
        const result = buildApplicationProgress({
            currentStatus: 'Rejected',
            history: [
                { id: 1, event_type: 'Application Added', new_status: 'Applied', event_date: '2026-12-01' },
                { id: 2, event_type: 'Status Change', old_status: 'Applied', new_status: 'Screening', event_date: '2026-12-02' },
                { id: 3, event_type: 'Interview', interview_id: 55, event_date: '2026-12-06' },
                { id: 4, event_type: 'Status Change', old_status: 'Interviewing', new_status: 'Rejected', event_date: '2026-12-09' },
            ],
        });

        expect(result.steps.map((s) => `${s.key}:${s.state}`)).toEqual([
            'applied:done',
            'screening:done',
            'assessment:bypassed',
            'interviewing:done',
            'rejected:rejected',
            'offer:unreached',
            'hired:unreached',
        ]);
    });

    it('detects Interviewing from linked interview insights and ignores future scheduled calendar events', () => {
        const withInsight = buildApplicationProgress({
            currentStatus: 'Rejected',
            appId: 7,
            history: [
                { id: 1, event_type: 'Application Added', new_status: 'Applied', event_date: '2026-12-01' },
            ],
            interviews: [{ id: 10, application_id: 7, date: '2026-12-05' }],
        });
        expect(withInsight.steps.find((s) => s.key === 'interviewing')?.state).toBe('done');
        expect(withInsight.steps[4].key).toBe('rejected');

        const withFutureEventOnly = buildApplicationProgress({
            currentStatus: 'Screening',
            appId: 7,
            history: [
                { id: 1, event_type: 'Status Change', old_status: 'Applied', new_status: 'Screening', event_date: '2026-12-02' },
            ],
            events: [{ id: 20, application_id: 7, type: 'interview', date: '2027-01-10' }],
            now: new Date('2026-12-25T00:00:00Z'),
        });
        expect(withFutureEventOnly.steps.find((s) => s.key === 'interviewing')?.state).toBe('future');
    });

    it('handles Ignored after Offer and re-opened active status after a prior rejection cleanly', () => {
        const ignoredAfterOffer = buildApplicationProgress({
            currentStatus: 'Ignored',
            history: [
                { id: 1, event_type: 'Status Change', old_status: 'Applied', new_status: 'Offer', event_date: '2026-12-05' },
                { id: 2, event_type: 'Status Change', old_status: 'Offer', new_status: 'Ignored', event_date: '2026-12-20' },
            ],
        });
        expect(ignoredAfterOffer.steps.map((s) => `${s.key}:${s.state}`)).toEqual([
            'applied:done',
            'screening:bypassed',
            'assessment:bypassed',
            'interviewing:bypassed',
            'offer:done',
            'ignored:ignored',
            'hired:unreached',
        ]);

        const reopened = buildApplicationProgress({
            currentStatus: 'Interviewing',
            history: [
                { id: 1, event_type: 'Status Change', old_status: 'Applied', new_status: 'Screening', event_date: '2026-12-02' },
                { id: 2, event_type: 'Status Change', old_status: 'Screening', new_status: 'Rejected', event_date: '2026-12-05' },
                { id: 3, event_type: 'Status Change', old_status: 'Rejected', new_status: 'Interviewing', event_date: '2026-12-10' },
            ],
        });
        expect(reopened.isTerminal).toBe(false);
        expect(reopened.steps.map((s) => `${s.key}:${s.state}`)).toEqual([
            'applied:done',
            'screening:done',
            'assessment:bypassed',
            'interviewing:active',
            'offer:future',
            'hired:future',
        ]);
    });

    it('renders chronological order when Interviewing occurs before Assessment (active and rejected)', () => {
        const activeOutOfOrder = buildApplicationProgress({
            currentStatus: 'Assessment',
            history: [
                { id: 1, event_type: 'Application Added', new_status: 'Applied', event_date: '2026-12-01' },
                { id: 2, event_type: 'Status Change', old_status: 'Applied', new_status: 'Interviewing', new_stage: 'HR Interview', event_date: '2026-12-03' },
                { id: 3, event_type: 'Status Change', old_status: 'Interviewing', new_status: 'Assessment', event_date: '2026-12-06' },
            ],
        });

        expect(activeOutOfOrder.isOutOfOrder).toBe(true);
        expect(activeOutOfOrder.steps.map((s) => `${s.key}:${s.state}`)).toEqual([
            'applied:done',
            'interviewing:done',
            'assessment:active',
            'offer:future',
            'hired:future',
        ]);

        const rejectedOutOfOrder = buildApplicationProgress({
            currentStatus: 'Rejected',
            history: [
                { id: 1, event_type: 'Application Added', new_status: 'Applied', event_date: '2026-12-01' },
                { id: 2, event_type: 'Status Change', old_status: 'Applied', new_status: 'Interviewing', event_date: '2026-12-03' },
                { id: 3, event_type: 'Status Change', old_status: 'Interviewing', new_status: 'Assessment', event_date: '2026-12-06' },
                { id: 4, event_type: 'Status Change', old_status: 'Assessment', new_status: 'Rejected', event_date: '2026-12-09' },
            ],
        });

        expect(rejectedOutOfOrder.steps.map((s) => `${s.key}:${s.state}`)).toEqual([
            'applied:done',
            'interviewing:done',
            'assessment:done',
            'rejected:rejected',
            'offer:unreached',
            'hired:unreached',
        ]);
    });

    it('renders chronological order when Assessment occurs before Screening and extracts Interviewing sub-stages', () => {
        const assessmentBeforeScreening = buildApplicationProgress({
            currentStatus: 'Screening',
            history: [
                { id: 1, event_type: 'Application Added', new_status: 'Applied', event_date: '2026-12-01' },
                { id: 2, event_type: 'Status Change', old_status: 'Applied', new_status: 'Assessment', event_date: '2026-12-02' },
                { id: 3, event_type: 'Status Change', old_status: 'Assessment', new_status: 'Screening', event_date: '2026-12-05' },
            ],
        });

        expect(assessmentBeforeScreening.steps.map((s) => `${s.key}:${s.state}`)).toEqual([
            'applied:done',
            'assessment:done',
            'screening:active',
            'interviewing:future',
            'offer:future',
            'hired:future',
        ]);

        const withStages = buildApplicationProgress({
            currentStatus: 'Interviewing',
            currentStage: 'System Design Interview',
            history: [
                { id: 1, event_type: 'Status & Stage Change', old_status: 'Applied', new_status: 'Interviewing', new_stage: 'HR Interview', event_date: '2026-12-02' },
                { id: 2, event_type: 'Stage Change', old_stage: 'HR Interview', new_stage: 'Home Assignment', event_date: '2026-12-04' },
                { id: 3, event_type: 'Stage Change', old_stage: 'Home Assignment', new_stage: 'System Design Interview', event_date: '2026-12-08' },
            ],
        });

        const interviewingStep = withStages.steps.find((s) => s.key === 'interviewing');
        expect(interviewingStep?.stages).toEqual([
            'HR Interview',
            'Home Assignment',
            'System Design Interview',
        ]);
    });

    it('ignores future old_status on backdated Applied rows (e.g. IBI regression)', () => {
        const result = buildApplicationProgress({
            currentStatus: 'Rejected',
            currentStage: 'Technical Interview',
            history: [
                { id: 566, event_type: 'Status & Stage Change', old_status: 'Interviewing', new_status: 'Applied', old_stage: 'Recruiter / HR Screen', new_stage: '', event_date: '2026-08-20' },
                { id: 554, event_type: 'Status & Stage Change', old_status: 'Applied', new_status: 'Screening', old_stage: '', new_stage: 'Recruiter / HR Screen', event_date: '2026-08-31' },
                { id: 562, event_type: 'Status & Stage Change', old_status: 'Applied', new_status: 'Interviewing', old_stage: '', new_stage: 'Recruiter / HR Screen', event_date: '2026-08-31' },
                { id: 683, event_type: 'Stage Change', old_status: 'Interviewing', new_status: 'Interviewing', old_stage: 'Recruiter / HR Screen', new_stage: 'Technical Interview', event_date: '2026-10-08' },
                { id: 684, event_type: 'Stage Change', old_status: 'Interviewing', new_status: 'Interviewing', old_stage: 'Technical Interview', new_stage: 'Online Test', event_date: '2026-10-18' },
                { id: 887, event_type: 'Status Change', old_status: 'Interviewing', new_status: 'Rejected', old_stage: 'Technical Interview', new_stage: 'Technical Interview', event_date: '2026-11-18' },
            ],
        });

        expect(result.isOutOfOrder).toBe(false);
        expect(result.steps.map((s) => `${s.key}:${s.state}`)).toEqual([
            'applied:done',
            'screening:done',
            'assessment:bypassed',
            'interviewing:done',
            'rejected:rejected',
            'offer:unreached',
            'hired:unreached',
        ]);
    });

    it('counts linked Dashboard interview events chronologically, deduplicates same-day insights, and tracks upcoming rounds', () => {
        const jones = buildApplicationProgress({
            currentStatus: 'Rejected',
            currentStage: 'Technical Interview',
            appId: 351,
            history: [
                { id: 1, event_type: 'Application Added', new_status: 'Applied', event_date: '2026-07-10' },
                { id: 2, event_type: 'Status Change', old_status: 'Applied', new_status: 'Screening', event_date: '2026-07-30' },
                { id: 3, event_type: 'Status Change', old_status: 'Screening', new_status: 'Assessment', event_date: '2026-07-30' },
                { id: 4, event_type: 'Status & Stage Change', old_status: 'Assessment', new_status: 'Interviewing', new_stage: 'Technical Interview', event_date: '2026-08-12' },
                { id: 5, event_type: 'Status Change', old_status: 'Interviewing', new_status: 'Rejected', event_date: '2026-09-09' },
            ],
            events: [
                { id: 10, application_id: 351, type: 'interview', title: 'Technical Interview', date: '2026-08-23T10:00:00Z' },
                { id: 11, application_id: 351, type: 'interview', title: 'Frontal Tech Interview', date: '2026-08-25T10:00:00Z' },
                { id: 12, application_id: 351, type: 'interview', title: 'Zoom tech interview', date: '2026-09-02T11:00:00Z' },
            ],
            interviews: [
                // Same day as event #11 — must deduplicate to 3 total, not 4
                { id: 99, application_id: 351, stage: 'Technical Interview', date: '2026-08-25' },
            ],
            now: new Date('2026-12-25T00:00:00Z'),
        });

        const interviewingStep = jones.steps.find((s) => s.key === 'interviewing');
        expect(interviewingStep?.completedInterviewCount).toBe(3);
        expect(interviewingStep?.upcomingInterviewCount).toBe(0);
        expect(interviewingStep?.interviewRounds.map((r) => r.label)).toEqual([
            'Technical Interview',
            'Frontal Tech Interview',
            'Zoom tech interview',
        ]);

        const withUpcoming = buildApplicationProgress({
            currentStatus: 'Screening',
            appId: 50,
            history: [
                { id: 1, event_type: 'Status Change', old_status: 'Applied', new_status: 'Screening', event_date: '2026-12-20' },
            ],
            events: [
                { id: 20, application_id: 50, type: 'interview', title: 'Intro Call', date: '2027-01-05T09:00:00Z' },
            ],
            now: new Date('2026-12-25T00:00:00Z'),
        });

        const upcomingStep = withUpcoming.steps.find((s) => s.key === 'interviewing');
        expect(upcomingStep?.state).toBe('future');
        expect(upcomingStep?.completedInterviewCount).toBe(0);
        expect(upcomingStep?.upcomingInterviewCount).toBe(1);
    });

    it('excludes canceled interview events from interview counts and visited status', () => {
        const result = buildApplicationProgress({
            currentStatus: 'Ignored',
            appId: 88,
            history: [
                { id: 1, event_type: 'Application Added', new_status: 'Applied', event_date: '2026-11-15' },
                { id: 2, event_type: 'Status Change', old_status: 'Applied', new_status: 'Ignored', event_date: '2026-12-20' },
            ],
            events: [
                { id: 30, application_id: 88, type: 'interview', title: 'Intro', date: '2026-11-22T10:00:00Z', status: 'canceled', cancelReason: 'Company canceled' },
            ],
            now: new Date('2026-12-25T00:00:00Z'),
        });

        expect(result.steps.map((s) => `${s.key}:${s.state}`)).toEqual([
            'applied:done',
            'ignored:ignored',
            'screening:unreached',
            'assessment:unreached',
            'interviewing:unreached',
            'offer:unreached',
            'hired:unreached',
        ]);
        expect(result.completedInterviewCount).toBe(0);
        expect(result.upcomingInterviewCount).toBe(0);
    });
});
