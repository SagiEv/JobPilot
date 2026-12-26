'use strict';

const request = require('supertest');
const app = require('../../server');
const { sandbox } = require('./setup.integration');
const { buildApplication, buildUser } = require('../helpers/factories');

describe('Integration: Applications API ↔ Database', () => {
    const user = buildUser();
    const AUTH_HEADER = 'Bearer mock-integration-token';

    beforeEach(() => {
        sandbox.reset();
        sandbox.setAuthUser(user);
    });

    // ── GET /api/applications ─────────────────────────────────────────────

    describe('GET /api/applications', () => {
        it('should return applications enriched with last_activity_date', async () => {
            const apps = [
                buildApplication({ id: 1 }),
                buildApplication({ id: 2, company: 'AnotherCorp' }),
            ];

            // First call: applicationRepository.findAll → applications table select
            sandbox.onTable('applications').forSelect({ data: apps, error: null });

            // Second call: application_history select for enrichment
            sandbox.onTable('application_history').forSelect({
                data: [
                    { application_id: 1, event_date: '2025-03-01', created_at: '2025-03-01T00:00:00Z', event_type: 'Status Change' },
                    { application_id: 2, event_date: '2025-04-01', created_at: '2025-04-01T00:00:00Z', event_type: 'Application Added' },
                ],
                error: null,
            });

            const res = await request(app)
                .get('/api/applications')
                .set('Authorization', AUTH_HEADER)
                .expect(200);

            expect(res.body).toHaveLength(2);
            expect(res.body[0].last_activity_date).toBeDefined();
            expect(res.body[1].last_activity_date).toBeDefined();
        });

        it('should return 401 without auth token', async () => {
            sandbox.setAuthError();
            await request(app)
                .get('/api/applications')
                .expect(401);
        });

        it('should return slim archived rows and full active rows when ?slim=archived is passed', async () => {
            const activeApp = buildApplication({ id: 1, status: 'Interviewing', info: 'Full active JD' });
            const archivedApp = buildApplication({ id: 2, status: 'Rejected' });
            delete archivedApp.info;

            // findAllSlimArchived makes two parallel selects (active + archived)
            sandbox.onTable('applications')
                .forSelect({ data: [activeApp], error: null })
                .forSelect({ data: [archivedApp], error: null });

            sandbox.onTable('application_history').forSelect({ data: [], error: null });

            const res = await request(app)
                .get('/api/applications?slim=archived')
                .set('Authorization', AUTH_HEADER)
                .expect(200);

            expect(res.body).toHaveLength(2);
            const active = res.body.find((a) => a.id === 1);
            const archived = res.body.find((a) => a.id === 2);
            expect(active.info).toBe('Full active JD');
            expect(active.info_omitted).toBe(false);
            expect(archived.info).toBeNull();
            expect(archived.info_omitted).toBe(true);
        });

        it('should return full single application including info on GET /api/applications/:id', async () => {
            const archivedFull = buildApplication({ id: 99, status: 'Rejected', info: 'Full archived JD text' });
            sandbox.onTable('applications').forSelect({ data: archivedFull, error: null });

            const res = await request(app)
                .get('/api/applications/99')
                .set('Authorization', AUTH_HEADER)
                .expect(200);

            expect(res.body.id).toBe(99);
            expect(res.body.info).toBe('Full archived JD text');
            expect(res.body.info_omitted).toBe(false);
        });
    });

    // ── POST /api/applications ────────────────────────────────────────────

    describe('POST /api/applications', () => {
        it('should create application and log history entry', async () => {
            const newApp = buildApplication({ id: 10, company: 'NewCorp', status: 'Applied' });

            // applicationRepository.create → insert then select.single
            sandbox.onTable('applications').forInsert({ data: newApp, error: null });

            // applicationHistoryService.logChange → insert into application_history
            sandbox.onTable('application_history').forInsert({ data: { id: 1 }, error: null });

            const res = await request(app)
                .post('/api/applications')
                .set('Authorization', AUTH_HEADER)
                .send({ company: 'NewCorp', position: 'Engineer', status: 'Applied' })
                .expect(200);

            expect(res.body).toHaveProperty('id', 10);
            expect(res.body.company).toBe('NewCorp');

            // Verify history was written
            const historyCalls = sandbox.getCallsTo('application_history', 'insert');
            expect(historyCalls.length).toBeGreaterThanOrEqual(1);
        });

        it('should auto-resolve matching pending email_app_suggestion notification when application is added manually', async () => {
            const newApp = buildApplication({
                id: 42,
                company: 'SolarEdge',
                position: undefined,
                role_id: 'Junior C# Software Developer',
                date: '2026-12-25T12:30:00.000Z',
                created_at: '2026-12-25T12:30:00.000Z',
                status: 'Applied',
            });

            sandbox.onTable('applications').forInsert({ data: newApp, error: null });
            sandbox.onTable('application_history').forInsert({ data: { id: 2 }, error: null });
            sandbox.onTable('notifications').forSelect({
                data: [
                    {
                        id: 'notif-solaredge',
                        user_id: 'user-uuid-123',
                        type: 'email_app_suggestion',
                        read: false,
                        reverted: false,
                        created_at: '2026-12-25T12:00:00.000Z',
                        metadata: {
                            company: 'SolarEdge',
                            role_id: 'Junior C# Software Developer',
                            date: '2026-12-25T11:55:11.000Z',
                            suggestion_status: 'pending',
                        },
                    },
                ],
                error: null,
            });
            sandbox.onTable('notifications').forUpdate({ data: { id: 'notif-solaredge' }, error: null });

            const res = await request(app)
                .post('/api/applications')
                .set('Authorization', AUTH_HEADER)
                .send({
                    company: 'SolarEdge',
                    role_id: 'Junior C# Software Developer',
                    date: '2026-12-25',
                    status: 'Applied',
                })
                .expect(200);

            expect(res.body).toHaveProperty('id', 42);
            const notifUpdates = sandbox.getCallsTo('notifications', 'update');
            expect(notifUpdates).toHaveLength(1);
            expect(notifUpdates[0].args).toMatchObject({
                read: true,
                application_id: 42,
                metadata: expect.objectContaining({
                    suggestion_status: 'accepted',
                    accepted_application_id: 42,
                    auto_resolved_on_manual_add: true,
                }),
            });
        });
    });

    // ── PUT /api/applications/:id ─────────────────────────────────────────

    describe('PUT /api/applications/:id', () => {
        it('should update application and trigger status recalculation', async () => {
            const existingApp = buildApplication({ id: 5, status: 'Applied', stage: null });

            // findById
            sandbox.onTable('applications').forSelect({ data: existingApp, error: null });

            // getHistoryByApplicationId (called twice — before and after logging)
            sandbox.onTable('application_history')
                .forSelect({ data: [], error: null })  // First call: check conflicts
                .forSelect({                            // Second call: recalculate
                    data: [
                        { id: 1, event_date: new Date().toISOString(), new_status: 'Interviewing', new_stage: 'Recruiter / HR Screen' },
                    ],
                    error: null,
                });

            // logChange → insert
            sandbox.onTable('application_history').forInsert({ data: { id: 1 }, error: null });

            // applicationRepository.update
            sandbox.onTable('applications').forUpdate({
                data: { id: 5, status: 'Interviewing', stage: 'Recruiter / HR Screen' },
                error: null,
            });

            const res = await request(app)
                .put('/api/applications/5')
                .set('Authorization', AUTH_HEADER)
                .send({ status: 'Interviewing', stage: 'Recruiter / HR Screen' })
                .expect(200);

            expect(res.body.status).toBe('Interviewing');
        });

        it('should reject tampered status or stage values with 400', async () => {
            const badStatus = await request(app)
                .post('/api/applications')
                .set('Authorization', AUTH_HEADER)
                .send({ company: 'Acme', role_id: 'Engineer', status: 'InventedStatus' })
                .expect(400);
            expect(badStatus.body.details[0].issue).toMatch(/Invalid status/i);

            const badStage = await request(app)
                .put('/api/applications/5')
                .set('Authorization', AUTH_HEADER)
                .send({ status: 'Interviewing', stage: 'Made Up Stage' })
                .expect(400);
            expect(badStage.body.details[0].issue).toMatch(/Invalid stage/i);

            const blankCompany = await request(app)
                .post('/api/applications')
                .set('Authorization', AUTH_HEADER)
                .send({ company: '   ', role_id: 'Engineer', status: 'Applied' })
                .expect(400);
            expect(blankCompany.body.details[0].issue).toMatch(/Company is required/i);
        });

        it('should return 409 on conflicting event_date without resolution', async () => {
            const existingApp = buildApplication({ id: 5, status: 'Applied', stage: null });
            const targetDate = '2025-06-15';

            sandbox.onTable('applications').forSelect({ data: existingApp, error: null });

            // History has an existing event on the same date
            sandbox.onTable('application_history').forSelect({
                data: [
                    {
                        id: 10, event_date: `${targetDate}T00:00:00Z`,
                        event_type: 'Status Change',
                        new_status: 'Assessment', new_stage: 'Online Test',
                    },
                ],
                error: null,
            });

            const res = await request(app)
                .put('/api/applications/5')
                .set('Authorization', AUTH_HEADER)
                .send({
                    status: 'Interviewing',
                    stage: 'Recruiter / HR Screen',
                    event_date: `${targetDate}T12:00:00Z`,
                    // No conflict_resolution → should throw
                })
                .expect(409);

            expect(res.body.error).toContain('Conflicting');
        });

        it('should run deterministic and async AI fit check when JD info is added to an unscored application', async () => {
            const fitAnalysisService = require('../../services/fitAnalysis.service');
            const aiTriggerSpy = jest.spyOn(fitAnalysisService, 'triggerAsyncAiAnalysis').mockResolvedValue(undefined);

            try {
                const existingApp = buildApplication({
                    id: 6,
                    status: 'Applied',
                    stage: '',
                    info: '',
                    fit_score_deterministic: null,
                    fit_analysis_ai: null,
                });

                sandbox.onTable('applications').forSelect({ data: existingApp, error: null });
                sandbox.onTable('profile').forSelect({ data: { summary: 'Backend Dev', cv: 'CV' }, error: null });
                sandbox.onTable('skills').forSelect({
                    data: [
                        { name: 'Node.js', level: 'Advanced', category: 'Backend' },
                        { name: 'React', level: 'Advanced', category: 'Frontend' },
                        { name: 'AWS', level: 'Intermediate', category: 'Cloud' },
                    ],
                    error: null,
                });
                sandbox.onTable('user_experiences').forSelect({
                    data: [{ role_id: 1, roles_dictionary: { name: 'Software Engineer' }, status: 'past', years: 3 }],
                    error: null,
                });
                sandbox.onTable('cv_versions').forSelect({ data: null, error: null });
                sandbox.onTable('app_settings').forSelect({ data: { timezone: 'Asia/Jerusalem' }, error: null });
                sandbox.onTable('applications').forUpdate({
                    data: {
                        ...existingApp,
                        info: '2-5 years experience with Node.js, React, and AWS.',
                        fit_score_deterministic: 85,
                    },
                    error: null,
                });

                const res = await request(app)
                    .put('/api/applications/6')
                    .set('Authorization', AUTH_HEADER)
                    .send({ info: '2-5 years experience with Node.js, React, and AWS.' })
                    .expect(200);

                expect(res.body.fit_score_deterministic).toBe(85);
                const updateCalls = sandbox.getCallsTo('applications', 'update');
                expect(updateCalls).toHaveLength(1);
                expect(updateCalls[0].args.fit_score_deterministic).toBe(85);
                expect(aiTriggerSpy).toHaveBeenCalledWith(
                    'user-uuid-123',
                    6,
                    '2-5 years experience with Node.js, React, and AWS.',
                    expect.anything(),
                    expect.objectContaining({ candidateData: expect.any(Object) })
                );
            } finally {
                aiTriggerSpy.mockRestore();
            }
        });
    });

    // ── DELETE /api/applications/:id ──────────────────────────────────────

    describe('DELETE /api/applications/:id', () => {
        it('should delete application and return success', async () => {
            sandbox.onTable('applications').forDelete({ data: null, error: null });

            const res = await request(app)
                .delete('/api/applications/5')
                .set('Authorization', AUTH_HEADER)
                .expect(200);

            expect(res.body).toHaveProperty('success', true);

            const deleteCalls = sandbox.getCallsTo('applications', 'delete');
            expect(deleteCalls.length).toBe(1);
        });
    });

    // ── POST /api/applications/bulk ───────────────────────────────────────

    describe('POST /api/applications/bulk', () => {
        it('should bulk create multiple applications', async () => {
            const bulkApps = [
                buildApplication({ id: 20, company: 'BulkCorp1' }),
                buildApplication({ id: 21, company: 'BulkCorp2' }),
            ];

            sandbox.onTable('applications').forInsert({ data: bulkApps, error: null });

            const res = await request(app)
                .post('/api/applications/bulk')
                .set('Authorization', AUTH_HEADER)
                .send({
                    applications: [
                        { company: 'BulkCorp1', position: 'Dev', status: 'Applied' },
                        { company: 'BulkCorp2', position: 'QA', status: 'Applied' },
                    ],
                })
                .expect(200);

            expect(res.body).toHaveProperty('success', true);
            expect(res.body).toHaveProperty('count', 2);
        });
    });

    // ── POST /api/applications/:id/analyze-fit ────────────────────────────

    describe('POST /api/applications/:id/analyze-fit', () => {
        it('should return 400 when application has no job description', async () => {
            const appNoJd = buildApplication({ id: 55, info: '' });
            sandbox.onTable('applications').forSelect({ data: appNoJd, error: null });

            const res = await request(app)
                .post('/api/applications/55/analyze-fit')
                .set('Authorization', AUTH_HEADER)
                .expect(400);

            expect(res.body.code).toBe('MISSING_JOB_DESCRIPTION');
        });

        it('should recompute deterministic fit and persist AI analysis when available', async () => {
            const fitAnalysisService = require('../../services/fitAnalysis.service');
            const existingApp = buildApplication({
                id: 56,
                info: 'Looking for a Node.js and React engineer with 2+ years experience.',
            });
            const aiPayload = {
                ai_score: 88,
                short_summary: 'Strong backend and frontend alignment.',
                percentage_matches: { 'Skills Match': '92%', 'Experience Match': '85%' },
            };

            sandbox.onTable('applications')
                .forSelect({ data: existingApp, error: null })
                .forUpdate({
                    data: { ...existingApp, fit_score_deterministic: 82, fit_analysis_ai: aiPayload },
                    error: null,
                });

            const contextSpy = jest.spyOn(fitAnalysisService, 'getFitContext').mockResolvedValue({
                candidateData: {
                    profile: { summary: 'Fullstack' },
                    skills: [{ name: 'Node.js' }, { name: 'React' }],
                    experiences: [{ years: 3 }],
                },
                fitConfig: { enabled: true, provider: 'groq' },
            });
            const aiRunSpy = jest.spyOn(fitAnalysisService, 'runAiFitAnalysis').mockResolvedValue({
                aiResult: aiPayload,
                status: 'completed',
            });

            try {
                const res = await request(app)
                    .post('/api/applications/56/analyze-fit')
                    .set('Authorization', AUTH_HEADER)
                    .expect(200);

                expect(res.body.ai_status).toBe('completed');
                expect(res.body.fit_analysis_ai).toEqual(aiPayload);
                expect(aiRunSpy).toHaveBeenCalledWith(
                    user.id,
                    '56',
                    existingApp.info,
                    expect.anything(),
                    expect.anything(),
                    { persist: false }
                );
            } finally {
                contextSpy.mockRestore();
                aiRunSpy.mockRestore();
            }
        });
    });
});
