'use strict';

jest.mock('../../repositories/notifications.repository');
jest.mock('../../repositories/applications.repository');
jest.mock('../../repositories/applicationHistory.repository');
jest.mock('../../repositories/emailLogs.repository');
jest.mock('../../repositories/events.repository');
jest.mock('../../services/applicationHistory.service');
jest.mock('../../services/applications.service');
jest.mock('../../services/events.service');

const notificationsRepo = require('../../repositories/notifications.repository');
const applicationRepo = require('../../repositories/applications.repository');
const applicationHistoryRepo = require('../../repositories/applicationHistory.repository');
const emailLogsRepo = require('../../repositories/emailLogs.repository');
const eventsRepo = require('../../repositories/events.repository');
const applicationHistoryService = require('../../services/applicationHistory.service');
const applicationsService = require('../../services/applications.service');
const eventsService = require('../../services/events.service');
const notificationsService = require('../../services/notifications.service');

describe('notifications.service', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    describe('getNotifications', () => {
        it('excludes already reverted notifications across column, metadata, and legacy title flags', async () => {
            notificationsRepo.findByUser.mockResolvedValue({
                data: [
                    { id: 1, title: 'Active Update', reverted: false, metadata: {} },
                    { id: 2, title: 'Reverted Flag', reverted: true, metadata: {} },
                    { id: 3, title: 'Reverted Metadata', reverted: false, metadata: { reverted: true } },
                    { id: 4, title: '[Reverted] Legacy Title', reverted: false, metadata: {} },
                ],
                error: null,
            });

            const res = await notificationsService.getNotifications('user-1', {});
            expect(res.map((n) => n.id)).toEqual([1]);
        });

        it('excludes dismissed and accepted email_app_suggestion notifications while keeping pending ones', async () => {
            notificationsRepo.findByUser.mockResolvedValue({
                data: [
                    { id: 10, type: 'email_app_suggestion', metadata: { suggestion_status: 'pending' } },
                    { id: 11, type: 'email_app_suggestion', metadata: { suggestion_status: 'dismissed' } },
                    { id: 12, type: 'email_app_suggestion', metadata: { suggestion_status: 'accepted' } },
                ],
                error: null,
            });

            const res = await notificationsService.getNotifications('user-1', {});
            expect(res.map((n) => n.id)).toEqual([10]);
        });
    });

    describe('revertNotification', () => {
        it('should successfully revert an application status and date using metadata without polluting activity log', async () => {
            const notif = {
                id: 1,
                user_id: 'user-1',
                application_id: 10,
                type: 'email_sync',
                title: 'Application Rejected: Google',
                body: 'Status updated to "Rejected" based on email',
                reverted: false,
                metadata: {
                    previous_status: 'Interviewing',
                    previous_date: '2026-10-15',
                    new_status: 'Rejected'
                }
            };
            const app = { id: 10, user_id: 'user-1', status: 'Rejected', stage: 'Round 2', date: '2026-11-06' };

            notificationsRepo.findById.mockResolvedValue({ data: notif, error: null });
            applicationRepo.findById.mockResolvedValue({ data: app, error: null });
            applicationHistoryService.getHistoryByApplicationId.mockResolvedValue([]);
            applicationRepo.update.mockResolvedValue({ data: { ...app, status: 'Interviewing', date: '2026-10-15' }, error: null });
            notificationsRepo.update.mockResolvedValue({ data: { ...notif, reverted: true }, error: null });

            const result = await notificationsService.revertNotification('user-1', 1, {});

            expect(result.success).toBe(true);
            expect(result.previousStatus).toBe('Interviewing');
            expect(applicationRepo.update).toHaveBeenCalledWith(
                'user-1',
                10,
                expect.objectContaining({ status: 'Interviewing', date: '2026-10-15', rejection_reason: null, automatic_rejection: false }),
                expect.anything()
            );
            // Verify activity log is not polluted with a Note
            expect(applicationHistoryService.logChange).not.toHaveBeenCalled();
            expect(notificationsRepo.update).toHaveBeenCalledWith(
                'user-1',
                1,
                expect.objectContaining({ reverted: true }),
                expect.anything()
            );
        });

        it('should deduce previous status and date from history when metadata is absent (legacy)', async () => {
            const notif = {
                id: 2,
                user_id: 'user-1',
                application_id: 20,
                type: 'email_sync',
                title: 'Application Rejected: Meta',
                body: 'Status updated to "Rejected" based on email from recruiter@meta.com',
                reverted: false
            };
            const app = { id: 20, user_id: 'user-1', status: 'Rejected', stage: 'Applied', date: '2026-11-06' };
            const history = [
                {
                    id: 99,
                    application_id: 20,
                    old_status: 'Applied',
                    new_status: 'Rejected',
                    event_date: '2026-11-06',
                    notes: 'Status auto-updated based on email from recruiter@meta.com.'
                },
                {
                    id: 50,
                    application_id: 20,
                    old_status: null,
                    new_status: 'Applied',
                    event_date: '2026-10-01',
                    notes: 'Application created'
                }
            ];

            notificationsRepo.findById.mockResolvedValue({ data: notif, error: null });
            applicationRepo.findById.mockResolvedValue({ data: app, error: null });
            applicationHistoryService.getHistoryByApplicationId.mockResolvedValue(history);
            applicationHistoryRepo.remove.mockResolvedValue({ error: null });
            applicationRepo.update.mockResolvedValue({ data: { ...app, status: 'Applied', date: '2026-10-01' }, error: null });
            notificationsRepo.update.mockResolvedValue({ data: { ...notif, reverted: true }, error: null });

            const result = await notificationsService.revertNotification('user-1', 2, {});

            expect(result.success).toBe(true);
            expect(result.previousStatus).toBe('Applied');
            expect(applicationHistoryRepo.remove).toHaveBeenCalledWith(99, expect.anything());
            expect(applicationRepo.update).toHaveBeenCalledWith(
                'user-1',
                20,
                expect.objectContaining({ status: 'Applied', date: '2026-10-01' }),
                expect.anything()
            );
            expect(applicationHistoryService.logChange).not.toHaveBeenCalled();
        });

        it('should preserve full ISO timestamps (never UTC-truncate across midnight) when reverting from history', async () => {
            const notif = {
                id: 3,
                user_id: 'user-1',
                application_id: 624,
                type: 'email_sync',
                title: 'Interview Scheduled: SafeBreach',
                body: 'Status updated to "Interviewing" based on email',
                reverted: false,
            };
            const app = { id: 624, user_id: 'user-1', status: 'Interviewing', date: '2026-12-22T23:00:41.998Z' };
            const history = [
                {
                    id: 201,
                    application_id: 624,
                    old_status: 'Applied',
                    new_status: 'Interviewing',
                    event_date: '2026-12-22T23:04:00.000Z',
                    notes: 'Status auto-updated based on email from no-reply@us.greenhouse-mail.io.',
                },
                {
                    id: 200,
                    application_id: 624,
                    old_status: null,
                    new_status: 'Applied',
                    event_date: '2026-12-22T23:00:41.998Z',
                    notes: 'Application created',
                },
            ];

            notificationsRepo.findById.mockResolvedValue({ data: notif, error: null });
            applicationRepo.findById.mockResolvedValue({ data: app, error: null });
            applicationHistoryService.getHistoryByApplicationId.mockResolvedValue(history);
            applicationHistoryRepo.remove.mockResolvedValue({ error: null });
            applicationRepo.update.mockResolvedValue({ data: { ...app, status: 'Applied' }, error: null });
            notificationsRepo.update.mockResolvedValue({ data: { ...notif, reverted: true }, error: null });

            await notificationsService.revertNotification('user-1', 3, {});

            expect(applicationRepo.update).toHaveBeenCalledWith(
                'user-1',
                624,
                expect.objectContaining({
                    status: 'Applied',
                    date: '2026-12-22T23:00:41.998Z',
                }),
                expect.anything()
            );
        });

        it('should throw 404 when notification does not exist', async () => {
            notificationsRepo.findById.mockResolvedValue({ data: null, error: null });
            await expect(notificationsService.revertNotification('user-1', 999, {}))
                .rejects.toThrow('Notification not found');
        });

        it('should throw 400 when notification has already been reverted', async () => {
            const notif = { id: 1, user_id: 'user-1', application_id: 10, reverted: true };
            notificationsRepo.findById.mockResolvedValue({ data: notif, error: null });
            await expect(notificationsService.revertNotification('user-1', 1, {}))
                .rejects.toThrow('Notification has already been reverted');
        });

        it('should throw 400 when notification has no application_id', async () => {
            const notif = { id: 1, user_id: 'user-1', application_id: null, reverted: false };
            notificationsRepo.findById.mockResolvedValue({ data: notif, error: null });
            await expect(notificationsService.revertNotification('user-1', 1, {}))
                .rejects.toThrow('Notification is not associated with an application');
        });
    });

    describe('unrevertNotification', () => {
        it('should successfully undo a revert and restore the status', async () => {
            const notif = {
                id: 1,
                user_id: 'user-1',
                application_id: 10,
                reverted: true,
                metadata: {
                    previous_status: 'Applied',
                    original_status_before_revert: 'Rejected',
                    reverted: true
                }
            };
            const app = { id: 10, user_id: 'user-1', status: 'Applied' };

            notificationsRepo.findById.mockResolvedValue({ data: notif, error: null });
            applicationRepo.findById.mockResolvedValue({ data: app, error: null });
            applicationsService.updateApplication.mockResolvedValue({ ...app, status: 'Rejected' });
            notificationsRepo.update.mockResolvedValue({ data: { ...notif, reverted: false }, error: null });

            const result = await notificationsService.unrevertNotification('user-1', 1, {});

            expect(result.success).toBe(true);
            expect(result.restoredStatus).toBe('Rejected');
            expect(applicationsService.updateApplication).toHaveBeenCalledWith(
                'user-1',
                10,
                expect.objectContaining({ status: 'Rejected' }),
                expect.anything()
            );
            expect(notificationsRepo.update).toHaveBeenCalledWith(
                'user-1',
                1,
                expect.objectContaining({ reverted: false }),
                expect.anything()
            );
        });

        it('should throw 400 when trying to undo an unreverted notification', async () => {
            const notif = { id: 1, user_id: 'user-1', application_id: 10, reverted: false };
            notificationsRepo.findById.mockResolvedValue({ data: notif, error: null });
            await expect(notificationsService.unrevertNotification('user-1', 1, {}))
                .rejects.toThrow('Notification is not in a reverted state');
        });

        it('reverts and restores an email_app_created notification via deleteApplication and createApplication', async () => {
            const notif = {
                id: 50,
                user_id: 'user-1',
                type: 'email_app_created',
                application_id: 631,
                title: 'Auto-Added: 4Cast — Full Stack Engineer',
                reverted: false,
                metadata: { source: 'linkedin_email', company: '4Cast', role_id: 'Full Stack Engineer' },
            };
            const app = {
                id: 631,
                company: '4Cast',
                role_id: 'Full Stack Engineer',
                location: 'Petah Tikva',
                link: 'https://www.linkedin.com/jobs/view/4503181201/',
                info: 'Full JD',
                date: '2026-12-22T22:00:00.000Z',
                status: 'Applied',
                stage: '',
                fit_score_deterministic: 82,
                fit_analysis_ai: { ai_score: 85, short_summary: 'Great match' },
            };

            notificationsRepo.findById.mockResolvedValueOnce({ data: notif, error: null });
            applicationRepo.findById.mockResolvedValueOnce({ data: app, error: null });
            applicationsService.deleteApplication.mockResolvedValueOnce({ success: true });
            notificationsRepo.update.mockResolvedValueOnce({ data: { ...notif, reverted: true }, error: null });

            const revertRes = await notificationsService.revertNotification('user-1', 50, {});
            expect(revertRes).toMatchObject({ success: true, action: 'deleted', deletedCompany: '4Cast' });
            expect(applicationsService.deleteApplication).toHaveBeenCalledWith('user-1', 631, expect.anything());
            expect(notificationsRepo.update).toHaveBeenCalledWith(
                'user-1',
                50,
                expect.objectContaining({
                    metadata: expect.objectContaining({
                        deleted_snapshot: expect.objectContaining({
                            fit_score_deterministic: 82,
                            fit_analysis_ai: { ai_score: 85, short_summary: 'Great match' },
                        }),
                    }),
                }),
                expect.anything()
            );

            // Now unrevert (restore from snapshot)
            const revertedNotif = {
                ...notif,
                reverted: true,
                metadata: { ...notif.metadata, reverted: true, deleted_snapshot: app },
            };
            notificationsRepo.findById.mockResolvedValueOnce({ data: revertedNotif, error: null });
            applicationsService.createApplication.mockResolvedValueOnce({ id: 700, company: '4Cast', status: 'Applied' });
            notificationsRepo.update.mockResolvedValueOnce({ data: { ...notif, application_id: 700, reverted: false }, error: null });

            const restoreRes = await notificationsService.unrevertNotification('user-1', 50, {});
            expect(restoreRes).toMatchObject({ success: true, action: 'restored', applicationId: 700 });
            expect(applicationsService.createApplication).toHaveBeenCalledWith('user-1', app, expect.anything());
        });
    });

    describe('dismissSuggestion & acceptSuggestion', () => {
        it('dismisses a pending email_app_suggestion notification', async () => {
            notificationsRepo.findById.mockResolvedValue({
                data: { id: 60, user_id: 'user-1', type: 'email_app_suggestion', metadata: { company: 'Helfy', suggestion_status: 'pending' } },
                error: null,
            });
            notificationsRepo.update.mockResolvedValue({ data: { id: 60 }, error: null });

            const res = await notificationsService.dismissSuggestion('user-1', 60, {});
            expect(res).toEqual({ success: true, notificationId: 60, status: 'dismissed' });
            expect(notificationsRepo.update).toHaveBeenCalledWith(
                'user-1',
                60,
                expect.objectContaining({
                    read: true,
                    metadata: expect.objectContaining({ suggestion_status: 'dismissed' }),
                }),
                expect.anything()
            );
        });

        it('accepts an email_app_suggestion and retro-links email_logs by message_id', async () => {
            notificationsRepo.findById.mockResolvedValue({
                data: {
                    id: 61,
                    user_id: 'user-1',
                    type: 'email_app_suggestion',
                    metadata: { company: '4Cast', role_id: 'Full Stack Engineer', message_id: '<msg-4cast>', suggestion_status: 'pending' },
                },
                error: null,
            });
            notificationsRepo.update.mockResolvedValue({ data: { id: 61 }, error: null });
            emailLogsRepo.updateApplicationByMessageId.mockResolvedValue({ data: [], error: null });

            const res = await notificationsService.acceptSuggestion('user-1', 61, { applicationId: 631 }, {});
            expect(res).toEqual({ success: true, notificationId: 61, applicationId: 631, status: 'accepted' });
            expect(emailLogsRepo.updateApplicationByMessageId).toHaveBeenCalledWith(
                'user-1',
                '<msg-4cast>',
                631,
                '4Cast',
                'Full Stack Engineer',
                expect.anything()
            );
        });

        it('is idempotent when accepting an already auto-resolved suggestion for the same application', async () => {
            notificationsRepo.findById.mockResolvedValue({
                data: {
                    id: 62,
                    user_id: 'user-1',
                    type: 'email_app_suggestion',
                    application_id: 637,
                    metadata: {
                        company: 'SolarEdge',
                        role_id: 'Junior C# Software Developer',
                        suggestion_status: 'accepted',
                        accepted_application_id: 637,
                        auto_resolved_on_manual_add: true,
                    },
                },
                error: null,
            });

            const res = await notificationsService.acceptSuggestion('user-1', 62, { applicationId: 637 }, {});
            expect(res).toEqual({ success: true, notificationId: 62, applicationId: 637, status: 'accepted' });
            expect(notificationsRepo.update).not.toHaveBeenCalled();
        });
    });

    describe('resolveMatchingSuggestionsForApplications', () => {
        it('auto-resolves matching pending email_app_suggestion notifications on manual application add and leaves unrelated ones untouched', async () => {
            notificationsRepo.findRecentByType.mockResolvedValue({
                data: [
                    {
                        id: 70,
                        user_id: 'user-1',
                        type: 'email_app_suggestion',
                        read: false,
                        reverted: false,
                        created_at: '2026-12-25T12:44:53.000Z',
                        metadata: {
                            company: 'SolarEdge',
                            role_id: 'Junior C# Software Developer',
                            date: '2026-12-25T11:55:11.000Z',
                            message_id: '<msg-solaredge>',
                            suggestion_status: 'pending',
                        },
                    },
                    {
                        id: 71,
                        user_id: 'user-1',
                        type: 'email_app_suggestion',
                        read: false,
                        reverted: false,
                        created_at: '2026-12-25T12:45:00.000Z',
                        metadata: {
                            company: 'Check Point',
                            role_id: 'Backend Engineer',
                            date: '2026-12-25T12:00:00.000Z',
                            suggestion_status: 'pending',
                        },
                    },
                ],
                error: null,
            });
            notificationsRepo.update.mockResolvedValue({ data: { id: 70 }, error: null });
            emailLogsRepo.updateApplicationByMessageId.mockResolvedValue({ data: [], error: null });

            const createdApp = {
                id: 637,
                company: 'SolarEdge',
                role_id: 'Junior C# Software Developer',
                date: '2026-12-25T13:00:00.000Z',
                status: 'Applied',
            };

            const res = await notificationsService.resolveMatchingSuggestionsForApplications('user-1', createdApp, {});
            expect(res).toEqual({ resolvedIds: [70] });
            expect(notificationsRepo.update).toHaveBeenCalledTimes(1);
            expect(notificationsRepo.update).toHaveBeenCalledWith(
                'user-1',
                70,
                expect.objectContaining({
                    read: true,
                    application_id: 637,
                    metadata: expect.objectContaining({
                        suggestion_status: 'accepted',
                        accepted_application_id: 637,
                        auto_resolved_on_manual_add: true,
                    }),
                }),
                expect.anything()
            );
            expect(emailLogsRepo.updateApplicationByMessageId).toHaveBeenCalledWith(
                'user-1',
                '<msg-solaredge>',
                637,
                'SolarEdge',
                'Junior C# Software Developer',
                expect.anything()
            );
        });
    });

    describe('email interview notifications (revert, unrevert, ambiguous suggestion)', () => {
        it('reverts email_interview_added with scope="interview_only" without rolling back app status, and unrevert recreates it', async () => {
            const notif = {
                id: 80,
                user_id: 'user-1',
                type: 'email_interview_added',
                application_id: 10,
                title: 'Interview Added: Nimbus Cloud — Zoom Interview',
                reverted: false,
                metadata: {
                    event_id: 501,
                    company: 'Nimbus Cloud',
                    event_title: 'Zoom Interview',
                    status_changed: { previous_status: 'Applied', new_status: 'Interviewing', previous_date: '2026-12-20T00:00:00.000Z' },
                },
            };
            const existingEv = {
                id: 501,
                title: 'Zoom Interview',
                company: 'Nimbus Cloud',
                date: '2027-01-10T10:00:00.000Z',
                type: 'interview',
                details: 'Link: https://zoom.us/j/123456789',
                interviewers: ['Omer Levi'],
                application_id: 10,
                allDay: false,
                status: 'scheduled',
                source: 'email_auto',
                external_uid: 'gcal-uid-12345678',
            };

            notificationsRepo.findById.mockResolvedValueOnce({ data: notif, error: null });
            eventsRepo.findById.mockResolvedValueOnce({ data: existingEv, error: null });
            eventsService.deleteEvent.mockResolvedValueOnce({ success: true });
            notificationsRepo.update.mockResolvedValueOnce({ data: { ...notif, reverted: true }, error: null });

            const res = await notificationsService.revertNotification('user-1', 80, {}, { scope: 'interview_only' });
            expect(res).toMatchObject({ success: true, action: 'interview_deleted', scope: 'interview_only', statusReverted: false });
            expect(eventsService.deleteEvent).toHaveBeenCalledWith('user-1', 501, expect.anything());
            expect(applicationRepo.update).not.toHaveBeenCalled();

            // Unrevert restores the event from deleted_event_snapshot
            const savedMeta = notificationsRepo.update.mock.calls[0][2].metadata;
            notificationsRepo.findById.mockResolvedValueOnce({ data: { ...notif, reverted: true, metadata: savedMeta }, error: null });
            eventsService.createEvent.mockResolvedValueOnce({ ...existingEv, id: 502 });
            notificationsRepo.update.mockResolvedValueOnce({ data: { ...notif, reverted: false }, error: null });

            const unrev = await notificationsService.unrevertNotification('user-1', 80, {});
            expect(unrev).toMatchObject({ success: true, action: 'interview_recreated', eventId: 502 });
            expect(eventsService.createEvent).toHaveBeenCalledWith(
                'user-1',
                expect.objectContaining({ title: 'Zoom Interview', external_uid: 'gcal-uid-12345678' }),
                expect.anything()
            );
        });

        it('reverts email_interview_added with scope="both" to delete interview AND revert app status', async () => {
            const notif = {
                id: 81,
                user_id: 'user-1',
                type: 'email_interview_added',
                application_id: 10,
                title: 'Interview Added: Nimbus Cloud — Zoom Interview',
                reverted: false,
                metadata: {
                    event_id: 501,
                    company: 'Nimbus Cloud',
                    status_changed: { previous_status: 'Applied', new_status: 'Interviewing', previous_date: '2026-12-20T00:00:00.000Z' },
                },
            };

            notificationsRepo.findById.mockResolvedValueOnce({ data: notif, error: null });
            eventsRepo.findById.mockResolvedValueOnce({
                data: { id: 501, title: 'Zoom Interview', company: 'Nimbus Cloud', date: '2027-01-10T10:00:00.000Z', type: 'interview', application_id: 10 },
                error: null,
            });
            eventsService.deleteEvent.mockResolvedValueOnce({ success: true });
            applicationRepo.findById.mockResolvedValueOnce({ data: { id: 10, status: 'Interviewing', date: '2027-01-01T10:00:00.000Z' }, error: null });
            applicationHistoryService.getHistoryByApplicationId.mockResolvedValueOnce([]);
            applicationRepo.update.mockResolvedValueOnce({ data: { id: 10, status: 'Applied' }, error: null });
            notificationsRepo.update.mockResolvedValueOnce({ data: { ...notif, reverted: true }, error: null });

            const res = await notificationsService.revertNotification('user-1', 81, {}, { scope: 'both' });
            expect(res).toMatchObject({ success: true, action: 'interview_deleted', statusReverted: true, previousStatus: 'Applied' });
            expect(applicationRepo.update).toHaveBeenCalledWith('user-1', 10, expect.objectContaining({ status: 'Applied' }), expect.anything());
        });

        it('reverts email_interview_updated and email_interview_canceled cleanly', async () => {
            const updNotif = {
                id: 82,
                user_id: 'user-1',
                type: 'email_interview_updated',
                application_id: 10,
                reverted: false,
                metadata: {
                    event_id: 501,
                    previous_snapshot: { title: 'Old Title', date: '2027-01-10T10:00:00.000Z', details: 'Room A', interviewers: ['Omer Levi'], status: 'scheduled' },
                    new_snapshot: { title: 'New Title', date: '2027-01-11T12:00:00.000Z', details: 'Room B', interviewers: ['Maya Golan'], status: 'scheduled' },
                },
            };
            notificationsRepo.findById.mockResolvedValueOnce({ data: updNotif, error: null });
            eventsService.updateEvent.mockResolvedValueOnce({ id: 501 });
            notificationsRepo.update.mockResolvedValueOnce({ data: { ...updNotif, reverted: true }, error: null });

            const updRes = await notificationsService.revertNotification('user-1', 82, {});
            expect(updRes).toMatchObject({ success: true, action: 'interview_restored', eventId: 501 });
            expect(eventsService.updateEvent).toHaveBeenCalledWith('user-1', 501, expect.objectContaining({ date: '2027-01-10T10:00:00.000Z', title: 'Old Title' }), expect.anything());

            const cancelNotif = {
                id: 83,
                user_id: 'user-1',
                type: 'email_interview_canceled',
                application_id: 10,
                reverted: false,
                metadata: { event_id: 501, cancel_reason: 'Canceled via calendar invite' },
            };
            notificationsRepo.findById.mockResolvedValueOnce({ data: cancelNotif, error: null });
            eventsService.updateEvent.mockResolvedValueOnce({ id: 501, status: 'scheduled' });
            notificationsRepo.update.mockResolvedValueOnce({ data: { ...cancelNotif, reverted: true }, error: null });

            const cancelRes = await notificationsService.revertNotification('user-1', 83, {});
            expect(cancelRes).toMatchObject({ success: true, action: 'interview_uncanceled', eventId: 501 });
            expect(eventsService.updateEvent).toHaveBeenCalledWith('user-1', 501, { status: 'scheduled', cancelReason: '' }, expect.anything());
        });

        it('accepts email_interview_suggestion with ownership check, creates event, updates status, and rejects foreign applicationId (IDOR)', async () => {
            const suggNotif = {
                id: 90,
                user_id: 'user-1',
                type: 'email_interview_suggestion',
                metadata: {
                    suggestion_status: 'pending',
                    company: 'Nimbus Cloud',
                    timezone: 'Asia/Jerusalem',
                    message_id: '<ambig-msg@nimbuscloud.com>',
                    from_address: 'noa@nimbuscloud.com',
                    interview_candidate: {
                        title: 'Phone Interview',
                        company: 'Nimbus Cloud',
                        date: '2027-01-10T10:00:00.000Z',
                        details: 'Short call',
                        interviewers: ['Noa Levy'],
                        external_uid: 'gcal-ambig-123456@google.com',
                    },
                },
            };

            // IDOR: foreign/non-existent applicationId returns 404
            notificationsRepo.findById.mockResolvedValueOnce({ data: suggNotif, error: null });
            applicationRepo.findById.mockResolvedValueOnce({ data: null, error: null });
            await expect(
                notificationsService.acceptSuggestion('user-1', 90, { applicationId: 9999 }, {})
            ).rejects.toThrow('Selected application not found');
            expect(eventsService.createEvent).not.toHaveBeenCalled();

            // Valid owned applicationId creates event, updates Applied -> Interviewing, retro-links email_logs
            notificationsRepo.findById.mockResolvedValueOnce({ data: suggNotif, error: null });
            applicationRepo.findById.mockResolvedValueOnce({ data: { id: 10, company: 'Nimbus Cloud', role_id: 'Backend Engineer', status: 'Applied' }, error: null });
            eventsRepo.findAll.mockResolvedValueOnce({ data: [], error: null });
            eventsService.createEvent.mockResolvedValueOnce({ id: 700, title: 'Phone Interview', application_id: 10 });
            applicationsService.updateApplication.mockResolvedValueOnce({ id: 10, status: 'Interviewing' });
            notificationsRepo.update.mockResolvedValueOnce({ data: { id: 90 }, error: null });
            emailLogsRepo.updateApplicationByMessageId.mockResolvedValueOnce({ data: [], error: null });

            const res = await notificationsService.acceptSuggestion('user-1', 90, { applicationId: 10, updateStatus: true }, {});
            expect(res).toMatchObject({ success: true, status: 'accepted', applicationId: 10, eventId: 700, statusUpdated: true });
            expect(eventsService.createEvent).toHaveBeenCalledWith(
                'user-1',
                expect.objectContaining({ application_id: 10, source: 'email_auto', external_uid: 'gcal-ambig-123456@google.com' }),
                expect.anything()
            );
            expect(applicationsService.updateApplication).toHaveBeenCalledWith(
                'user-1',
                10,
                expect.objectContaining({ status: 'Interviewing' }),
                expect.anything()
            );
        });

        it('auto-resolves pending email_interview_suggestion when user manually creates matching interview', async () => {
            notificationsRepo.findRecentByType.mockResolvedValueOnce({
                data: [{
                    id: 95,
                    type: 'email_interview_suggestion',
                    read: false,
                    reverted: false,
                    metadata: {
                        suggestion_status: 'pending',
                        timezone: 'Asia/Jerusalem',
                        candidate_applications: [{ id: 10 }, { id: 11 }],
                        interview_candidate: {
                            title: 'Phone Interview',
                            company: 'Nimbus Cloud',
                            date: '2027-01-10T10:00:00.000Z',
                            interviewers: ['Noa Levy'],
                        },
                    },
                }],
                error: null,
            });
            notificationsRepo.update.mockResolvedValueOnce({ data: { id: 95 }, error: null });

            const res = await notificationsService.resolveMatchingInterviewSuggestionsForEvent(
                'user-1',
                { id: 701, type: 'interview', company: 'Nimbus Cloud', date: '2027-01-10T10:15:00.000Z', application_id: 10, status: 'scheduled' },
                {}
            );
            expect(res).toEqual({ resolvedIds: [95] });
            expect(notificationsRepo.update).toHaveBeenCalledWith(
                'user-1',
                95,
                expect.objectContaining({
                    read: true,
                    application_id: 10,
                    metadata: expect.objectContaining({ suggestion_status: 'accepted', auto_resolved_on_manual_add: true }),
                }),
                expect.anything()
            );
        });

        it('accepts, dismisses, and auto-resolves email_event_suggestion notifications', async () => {
            const evSugg = {
                id: 96,
                user_id: 'user-1',
                type: 'email_event_suggestion',
                metadata: {
                    suggestion_status: 'pending',
                    timezone: 'Asia/Jerusalem',
                    message_id: '<msg-ticket@lu.ma>',
                    event_candidate: {
                        title: 'Builders Meetup Tel Aviv',
                        date: '2027-01-13T15:00:00.000Z',
                        allDay: false,
                        type: 'generic',
                        details: 'Location: 14 Maskit St',
                        external_uid: 'luma-event-12345678',
                    },
                },
            };

            // Accept -> creates generic event
            notificationsRepo.findById.mockResolvedValueOnce({ data: evSugg, error: null });
            eventsRepo.findAll.mockResolvedValueOnce({ data: [], error: null });
            eventsService.createEvent.mockResolvedValueOnce({ id: 800, title: 'Builders Meetup Tel Aviv', type: 'generic' });
            notificationsRepo.update.mockResolvedValueOnce({ data: { id: 96 }, error: null });

            const acceptRes = await notificationsService.acceptSuggestion('user-1', 96, {}, {});
            expect(acceptRes).toMatchObject({ success: true, status: 'accepted', eventId: 800, deduplicated: false });
            expect(eventsService.createEvent).toHaveBeenCalledWith(
                'user-1',
                expect.objectContaining({ type: 'generic', title: 'Builders Meetup Tel Aviv', external_uid: 'luma-event-12345678' }),
                expect.anything()
            );

            // Dismiss -> marks dismissed
            notificationsRepo.findById.mockResolvedValueOnce({ data: evSugg, error: null });
            notificationsRepo.update.mockResolvedValueOnce({ data: { id: 96 }, error: null });
            const dismissRes = await notificationsService.dismissSuggestion('user-1', 96, {});
            expect(dismissRes).toMatchObject({ success: true, status: 'dismissed' });

            // Auto-resolve when user manually adds the same generic event
            notificationsRepo.findRecentByType.mockResolvedValueOnce({ data: [evSugg], error: null });
            notificationsRepo.update.mockResolvedValueOnce({ data: { id: 96 }, error: null });
            const autoRes = await notificationsService.resolveMatchingEventSuggestionsForEvent(
                'user-1',
                { id: 801, type: 'generic', title: 'Builders Meetup Tel Aviv', date: '2027-01-13T15:00:00.000Z', status: 'scheduled' },
                {}
            );
            expect(autoRes).toEqual({ resolvedIds: [96] });
        });
    });
});

