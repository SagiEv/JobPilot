'use strict';

process.env.SUPABASE_URL = 'http://localhost:8000';
process.env.SUPABASE_ANON_KEY = 'dummy';

jest.mock('../../repositories/applications.repository');
jest.mock('../../services/applicationHistory.service');
jest.mock('../../repositories/applicationHistory.repository');
jest.mock('../../services/fitAnalysis.service');
jest.mock('../../supabaseClient', () => {
    const chain = {
        select: jest.fn().mockReturnThis(),
        in: jest.fn().mockReturnThis(),
        order: jest.fn().mockReturnThis(),
        eq: jest.fn().mockReturnThis(),
    };
    // Make the chain awaitable — resolves to { data: [], error: null }
    chain.then = jest.fn((resolve) => resolve({ data: [], error: null }));
    return {
        from: jest.fn(() => chain),
        __chain: chain,
    };
});

const applicationRepository = require('../../repositories/applications.repository');
const applicationHistoryService = require('../../services/applicationHistory.service');
const applicationHistoryRepo = require('../../repositories/applicationHistory.repository');
const fitAnalysisService = require('../../services/fitAnalysis.service');
const applicationService = require('../../services/applications.service');
const supabaseClient = require('../../supabaseClient');
const { buildApplication, buildHistoryEntry } = require('../helpers/factories');

describe('applications.service', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        applicationHistoryRepo.findLatestDatesByAppIds.mockResolvedValue({ data: [], error: null });
        applicationHistoryRepo.findByAppIds.mockResolvedValue({ data: [], error: null });
    });

    describe('getAllApplications', () => {
        it('should return data with last_activity_date enrichment', async () => {
            // Arrange
            const apps = [buildApplication({ id: 1 }), buildApplication({ id: 2 })];
            applicationRepository.findAll.mockResolvedValue({ data: apps, error: null });

            // Act
            const result = await applicationService.getAllApplications('user-123', supabaseClient);

            // Assert
            expect(result).toHaveLength(2);
            expect(applicationRepository.findAll).toHaveBeenCalledWith('user-123', supabaseClient);
        });

        it('should derive applied_date from Application Added event even if app.date was overwritten by Ignored update', async () => {
            const apps = [
                buildApplication({ id: 1, status: 'Ignored', date: '2026-11-29' }),
                buildApplication({ id: 2, status: 'Ignored', date: '2026-11-29', created_at: '2026-08-10T10:00:00Z' }),
            ];
            applicationRepository.findAll.mockResolvedValue({ data: apps, error: null });
            applicationHistoryRepo.findLatestDatesByAppIds.mockResolvedValue({
                data: [
                    { application_id: 1, event_type: 'Application Added', event_date: '2026-09-15T00:00:00Z' },
                    { application_id: 1, event_type: 'Status Change', event_date: '2026-11-29T00:00:00Z' },
                    // Legacy app 2 has no 'Application Added' event, only the Ignored update
                    { application_id: 2, event_type: 'Status Change', event_date: '2026-11-29T00:00:00Z' },
                ],
                error: null,
            });

            const result = await applicationService.getAllApplications('user-123', supabaseClient);

            expect(result[0].applied_date).toBe('2026-09-15');
            expect(result[0].last_activity_date).toBe('2026-11-29T00:00:00Z');
            expect(result[1].applied_date).toBe('2026-08-10');
            expect(result[1].last_activity_date).toBe('2026-11-29T00:00:00Z');
        });

        it('should use persisted last_status_date directly on getAllApplications and fall back to date when absent', async () => {
            const apps = [
                buildApplication({ id: 1, status: 'Ignored', date: '2026-11-01', last_status_date: '2026-11-18T12:00:00Z' }),
                buildApplication({ id: 2, status: 'Applied', date: '2026-11-05' }),
            ];
            applicationRepository.findAll.mockResolvedValue({ data: apps, error: null });
            applicationHistoryRepo.findLatestDatesByAppIds.mockResolvedValue({
                data: [
                    { application_id: 1, event_type: 'Note', event_date: '2026-11-25T15:00:00Z' },
                    { application_id: 1, event_type: 'Status Change', event_date: '2026-12-03T09:00:00Z' },
                ],
                error: null,
            });

            const result = await applicationService.getAllApplications('user-123', supabaseClient);

            expect(result[0].last_status_date).toBe('2026-11-18T12:00:00Z');
            expect(result[0].last_activity_date).toBe('2026-12-03T09:00:00Z');
            expect(result[1].last_status_date).toBe('2026-11-05');
        });

        it('should compute latest status date strictly from non-Ignored Status/Stage events and prefer explicit changes over stale Initial Import', () => {
            const computed = applicationService.computeLatestStatusDate([
                { event_type: 'Initial Import', new_status: 'Rejected', event_date: '2026-05-01T00:00:00Z' },
                { event_type: 'Status & Stage Change', new_status: 'Applied', event_date: '2025-12-11T00:00:00Z' },
                { event_type: 'Status Change', new_status: 'Rejected', event_date: '2026-01-01T00:00:00Z' },
                { event_type: 'Note', new_status: null, event_date: '2026-06-01T00:00:00Z' },
                { event_type: 'Status Change', new_status: 'Ignored', event_date: '2026-12-03T09:00:00Z' },
            ], '2025-12-11T00:00:00Z');

            expect(computed).toBe('2026-01-01T00:00:00Z');
        });

        it('should ignore future scheduled Interview events when computing last_activity_date', async () => {
            const futureDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
            const apps = [buildApplication({ id: 1, status: 'Interviewing', date: '2026-11-01' })];
            applicationRepository.findAll.mockResolvedValue({ data: apps, error: null });
            applicationHistoryRepo.findLatestDatesByAppIds.mockResolvedValue({
                data: [
                    { application_id: 1, event_type: 'Application Added', event_date: '2026-11-01T00:00:00Z' },
                    { application_id: 1, event_type: 'Status Change', event_date: '2026-11-18T00:00:00Z' },
                    { application_id: 1, event_type: 'Interview', event_date: futureDate },
                ],
                error: null,
            });

            const result = await applicationService.getAllApplications('user-123', supabaseClient);

            expect(result[0].last_activity_date).toBe('2026-11-18T00:00:00Z');
        });

        it('should throw on repo error', async () => {
            // Arrange
            applicationRepository.findAll.mockResolvedValue({
                data: null, error: { message: 'DB failed' },
            });

            // Act & Assert
            await expect(applicationService.getAllApplications('user-123', supabaseClient))
                .rejects.toThrow('DB failed');
        });

        it('should return empty array without crashing when no apps exist', async () => {
            // Arrange
            applicationRepository.findAll.mockResolvedValue({ data: [], error: null });

            // Act
            const result = await applicationService.getAllApplications('user-123', supabaseClient);

            // Assert
            expect(result).toEqual([]);
        });
    });

    describe('createApplication', () => {
        it('should create app and log "Application Added" history', async () => {
            // Arrange
            const newApp = buildApplication({ id: 10, status: 'Applied', stage: null });
            applicationRepository.create.mockResolvedValue({ data: newApp, error: null });
            applicationHistoryService.logChange.mockResolvedValue({});

            // Act
            const result = await applicationService.createApplication('user-123', {
                company: 'TestCorp', position: 'SWE',
            }, supabaseClient);

            // Assert
            expect(result).toEqual(newApp);
            expect(applicationHistoryService.logChange).toHaveBeenCalledWith(
                10, 'Application Added', null, 'Applied', null, null, 'Application created', '', null, newApp.date || null, supabaseClient
            );
        });

        it('should throw on repo error', async () => {
            // Arrange
            applicationRepository.create.mockResolvedValue({
                data: null, error: { message: 'Insert failed' },
            });

            // Act & Assert
            await expect(applicationService.createApplication('user-123', {}, supabaseClient))
                .rejects.toThrow('Insert failed');
        });

        it('should return existing application idempotently when duplicate already exists in DB on the same day', async () => {
            const existingApp = buildApplication({
                id: 99,
                company: 'Google',
                role_id: 'Frontend Engineer',
                date: '2026-11-06',
            });
            applicationRepository.findDuplicate.mockResolvedValue({ data: existingApp, error: null });

            const result = await applicationService.createApplication('user-123', {
                company: '  google ',
                role_id: 'FRONTEND ENGINEER',
                date: '2026-11-06T18:30:00Z',
            }, supabaseClient);

            expect(result).toEqual(existingApp);
            expect(result._wasDeduplicated).toBe(true);
            expect(applicationRepository.create).not.toHaveBeenCalled();
            expect(applicationHistoryService.logChange).not.toHaveBeenCalled();
        });

        it('should coalesce concurrent in-flight creation requests with same details and date (ignoring hour)', async () => {
            const createdApp = buildApplication({
                id: 42,
                company: 'Meta',
                role_id: 'Backend Engineer',
                date: '2026-11-06',
            });
            applicationRepository.findDuplicate.mockResolvedValue({ data: null, error: null });
            applicationRepository.create.mockImplementation(
                () => new Promise((resolve) => setTimeout(() => resolve({ data: createdApp, error: null }), 30))
            );
            applicationHistoryService.logChange.mockResolvedValue({});

            const [res1, res2] = await Promise.all([
                applicationService.createApplication('user-123', {
                    company: 'Meta',
                    role_id: 'Backend Engineer',
                    date: '2026-11-06T09:00:00Z',
                }, supabaseClient),
                applicationService.createApplication('user-123', {
                    company: ' meta ',
                    role_id: 'backend engineer',
                    date: '2026-11-06T21:45:00Z',
                }, supabaseClient),
            ]);

            expect(res1).toEqual(createdApp);
            expect(res2).toEqual(createdApp);
            expect(res1._wasDeduplicated).toBeUndefined();
            expect(res2._wasDeduplicated).toBe(true);
            expect(applicationRepository.create).toHaveBeenCalledTimes(1);
            expect(applicationHistoryService.logChange).toHaveBeenCalledTimes(1);
        });

        it('should stamp current server time when date is today and default midnight UTC when date is retro-filled', async () => {
            const fixedNow = new Date('2026-12-02T16:45:12.000Z');
            expect(applicationService.resolveTimestamp('2026-12-02', fixedNow)).toBe('2026-12-02T16:45:12.000Z');
            expect(applicationService.resolveTimestamp('2026-11-18', fixedNow)).toBe('2026-11-18T00:00:00.000Z');
            expect(applicationService.resolveTimestamp('2026-11-18T14:30:00Z', fixedNow)).toBe('2026-11-18T14:30:00.000Z');
            expect(applicationService.resolveTimestamp(null, fixedNow)).toBe('2026-12-02T16:45:12.000Z');

            const createdRetro = buildApplication({ id: 55, company: 'RetroCo', role_id: 'SWE', date: '2026-11-18T00:00:00.000Z' });
            applicationRepository.findDuplicate.mockResolvedValue({ data: null, error: null });
            applicationRepository.create.mockResolvedValue({ data: createdRetro, error: null });
            applicationHistoryService.logChange.mockResolvedValue({});

            await applicationService.createApplication('user-123', {
                company: 'RetroCo',
                role_id: 'SWE',
                date: '2026-11-18',
            }, supabaseClient);

            expect(applicationRepository.create).toHaveBeenCalledWith(
                'user-123',
                expect.objectContaining({
                    date: '2026-11-18T00:00:00.000Z',
                    last_status_date: '2026-11-18T00:00:00.000Z',
                }),
                supabaseClient
            );
        });

        it('should calculate deterministic fit and trigger async AI analysis when info is provided', async () => {
            const fitContext = {
                candidateData: { experiences: [{ years: 3 }], skills: [{ name: 'Node.js' }] },
                fitConfig: { enabled: true, provider: 'groq' },
            };
            fitAnalysisService.getFitContext.mockResolvedValue(fitContext);
            fitAnalysisService.calculateDeterministicFit.mockReturnValue({ score: 84, classification: 'Green', reasons: [] });
            applicationRepository.findDuplicate.mockResolvedValue({ data: null, error: null });
            const newApp = buildApplication({ id: 101, company: '4Cast', role_id: 'Backend Engineer', fit_score_deterministic: 84 });
            applicationRepository.create.mockResolvedValue({ data: newApp, error: null });
            applicationHistoryService.logChange.mockResolvedValue({});

            await applicationService.createApplication('user-123', {
                company: '4Cast',
                role_id: 'Backend Engineer',
                info: '3+ years Node.js backend engineer',
            }, supabaseClient);

            expect(fitAnalysisService.getFitContext).toHaveBeenCalledWith('user-123', supabaseClient);
            expect(fitAnalysisService.calculateDeterministicFit).toHaveBeenCalledWith(
                fitContext.candidateData,
                '3+ years Node.js backend engineer'
            );
            expect(applicationRepository.create).toHaveBeenCalledWith(
                'user-123',
                expect.objectContaining({ fit_score_deterministic: 84 }),
                supabaseClient
            );
            expect(fitAnalysisService.triggerAsyncAiAnalysis).toHaveBeenCalledWith(
                'user-123',
                101,
                '3+ years Node.js backend engineer',
                supabaseClient,
                fitContext
            );
        });

        it('should reuse preloaded options.fitContext without calling getFitContext', async () => {
            const preloadedContext = {
                candidateData: { experiences: [{ years: 2 }], skills: [{ name: 'React' }] },
                fitConfig: { enabled: true, provider: 'gemini' },
            };
            fitAnalysisService.calculateDeterministicFit.mockReturnValue({ score: 70, classification: 'Yellow', reasons: [] });
            applicationRepository.findDuplicate.mockResolvedValue({ data: null, error: null });
            const newApp = buildApplication({ id: 102, fit_score_deterministic: 70 });
            applicationRepository.create.mockResolvedValue({ data: newApp, error: null });
            applicationHistoryService.logChange.mockResolvedValue({});

            await applicationService.createApplication(
                'user-123',
                { company: 'Acme', role_id: 'Frontend', info: 'React role' },
                supabaseClient,
                { fitContext: preloadedContext }
            );

            expect(fitAnalysisService.getFitContext).not.toHaveBeenCalled();
            expect(fitAnalysisService.triggerAsyncAiAnalysis).toHaveBeenCalledWith(
                'user-123',
                102,
                'React role',
                supabaseClient,
                preloadedContext
            );
        });

        it('should skip fit analysis when info is empty or application is deduplicated', async () => {
            const existingApp = buildApplication({ id: 99, company: 'DupCo', role_id: 'SWE' });
            applicationRepository.findDuplicate.mockResolvedValueOnce({ data: existingApp, error: null });

            await applicationService.createApplication('user-123', {
                company: 'DupCo',
                role_id: 'SWE',
                info: 'Full JD text',
            }, supabaseClient);

            expect(fitAnalysisService.getFitContext).not.toHaveBeenCalled();
            expect(fitAnalysisService.calculateDeterministicFit).not.toHaveBeenCalled();
            expect(fitAnalysisService.triggerAsyncAiAnalysis).not.toHaveBeenCalled();

            applicationRepository.findDuplicate.mockResolvedValueOnce({ data: null, error: null });
            applicationRepository.create.mockResolvedValueOnce({ data: buildApplication({ id: 103 }), error: null });
            applicationHistoryService.logChange.mockResolvedValue({});

            await applicationService.createApplication('user-123', {
                company: 'NoJdCo',
                role_id: 'SWE',
                info: '   ',
            }, supabaseClient);

            expect(fitAnalysisService.getFitContext).not.toHaveBeenCalled();
            expect(fitAnalysisService.triggerAsyncAiAnalysis).not.toHaveBeenCalled();
        });

        it('should preserve pre-supplied fit fields on restore without recomputing or triggering AI', async () => {
            const restored = buildApplication({
                id: 104,
                fit_score_deterministic: 76,
                fit_analysis_ai: { ai_score: 80, short_summary: 'Good match' },
            });
            applicationRepository.findDuplicate.mockResolvedValue({ data: null, error: null });
            applicationRepository.create.mockResolvedValue({ data: restored, error: null });
            applicationHistoryService.logChange.mockResolvedValue({});

            await applicationService.createApplication('user-123', {
                company: 'RestoredCo',
                role_id: 'SWE',
                info: 'Node.js role',
                fit_score_deterministic: 76,
                fit_analysis_ai: { ai_score: 80, short_summary: 'Good match' },
            }, supabaseClient);

            expect(fitAnalysisService.getFitContext).not.toHaveBeenCalled();
            expect(fitAnalysisService.calculateDeterministicFit).not.toHaveBeenCalled();
            expect(fitAnalysisService.triggerAsyncAiAnalysis).not.toHaveBeenCalled();
            expect(applicationRepository.create).toHaveBeenCalledWith(
                'user-123',
                expect.objectContaining({
                    fit_score_deterministic: 76,
                    fit_analysis_ai: { ai_score: 80, short_summary: 'Good match' },
                }),
                supabaseClient
            );
        });

        it('should still create application when deterministic fit calculation fails', async () => {
            const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
            fitAnalysisService.getFitContext.mockRejectedValue(new Error('DB hiccup'));
            applicationRepository.findDuplicate.mockResolvedValue({ data: null, error: null });
            const newApp = buildApplication({ id: 105, company: 'SafeCo', role_id: 'SWE' });
            applicationRepository.create.mockResolvedValue({ data: newApp, error: null });
            applicationHistoryService.logChange.mockResolvedValue({});

            const result = await applicationService.createApplication('user-123', {
                company: 'SafeCo',
                role_id: 'SWE',
                info: 'Some JD',
            }, supabaseClient);

            expect(result).toEqual(newApp);
            expect(fitAnalysisService.triggerAsyncAiAnalysis).not.toHaveBeenCalled();
            consoleErrorSpy.mockRestore();
        });
    });

    describe('deleteApplication', () => {
        it('should return { success: true } on success', async () => {
            // Arrange
            applicationRepository.remove.mockResolvedValue({ error: null });

            // Act
            const result = await applicationService.deleteApplication('user-123', 1, supabaseClient);

            // Assert
            expect(result).toEqual({ success: true });
        });

        it('should throw on repo error', async () => {
            // Arrange
            applicationRepository.remove.mockResolvedValue({
                error: { message: 'Delete failed' },
            });

            // Act & Assert
            await expect(applicationService.deleteApplication('user-123', 1, supabaseClient))
                .rejects.toThrow('Delete failed');
        });
    });

    describe('bulkCreateApplications', () => {
        it('should return success count', async () => {
            // Arrange
            const apps = [buildApplication(), buildApplication({ id: 2 })];
            applicationRepository.bulkInsert.mockResolvedValue({ data: apps, error: null });

            // Act
            const result = await applicationService.bulkCreateApplications('user-123', apps, supabaseClient);

            // Assert
            expect(result).toEqual({ success: true, count: 2 });
        });

        it('should throw on repo error', async () => {
            // Arrange
            const err = new Error('Bulk insert failed');
            applicationRepository.bulkInsert.mockResolvedValue({ data: null, error: err });

            // Act & Assert
            await expect(applicationService.bulkCreateApplications('user-123', [], supabaseClient))
                .rejects.toThrow();
        });
    });

    describe('updateApplication — conflict detection', () => {
        it('should throw CONFLICTING_EVENT when conflict exists and no resolution', async () => {
            // Arrange
            const oldApp = buildApplication({ id: 1, status: 'Applied', stage: null });
            applicationRepository.findById.mockResolvedValue({ data: oldApp });
            applicationRepository.update.mockImplementation((uid, id, d) =>
                Promise.resolve({ data: { ...d, id } })
            );
            applicationHistoryService.logChange.mockResolvedValue({});

            const today = new Date().toISOString().split('T')[0];
            applicationHistoryService.getHistoryByApplicationId.mockResolvedValue([
                buildHistoryEntry({
                    id: 5,
                    event_date: new Date().toISOString(),
                    new_status: 'Assessment',
                    new_stage: null,
                }),
            ]);

            // Act & Assert
            await expect(
                applicationService.updateApplication('user-123', 1, {
                    status: 'Interviewing',
                    stage: null,
                }, supabaseClient)
            ).rejects.toThrow('Conflicting event on this date');
        });

        it('should preserve Rejected status and save rejection_reason when retro-filling without status change', async () => {
            const oldApp = buildApplication({ id: 7, status: 'Rejected', stage: null, rejection_reason: null, automatic_rejection: false });
            applicationRepository.findById.mockResolvedValue({ data: oldApp });
            applicationRepository.update.mockImplementation((uid, id, d) =>
                Promise.resolve({ data: { ...oldApp, ...d, id } })
            );
            // Simulate legacy app whose history only contains an Applied entry
            applicationHistoryService.getHistoryByApplicationId.mockResolvedValue([
                buildHistoryEntry({ id: 1, event_type: 'Application Added', new_status: 'Applied', new_stage: null }),
            ]);

            const result = await applicationService.updateApplication('user-123', 7, {
                status: 'Rejected',
                stage: null,
                rejection_reason: 'Position filled internally',
                automatic_rejection: false,
            }, supabaseClient);

            expect(result.status).toBe('Rejected');
            expect(result.rejection_reason).toBe('Position filled internally');
            expect(applicationHistoryService.logChange).not.toHaveBeenCalled();
        });

        it('should calculate deterministic fit and trigger async AI analysis when info is added to an unscored application', async () => {
            const oldApp = buildApplication({
                id: 12,
                status: 'Applied',
                stage: '',
                info: '',
                fit_score_deterministic: null,
                fit_analysis_ai: null,
            });
            const fitContext = {
                candidateData: { experiences: [{ years: 3 }], skills: [{ name: 'Node.js' }] },
                fitConfig: { enabled: true, provider: 'groq' },
            };
            fitAnalysisService.getFitContext.mockResolvedValue(fitContext);
            fitAnalysisService.calculateDeterministicFit.mockReturnValue({ score: 88, classification: 'Green', reasons: [] });
            applicationRepository.findById.mockResolvedValue({ data: oldApp });
            applicationRepository.update.mockImplementation((uid, appId, d) =>
                Promise.resolve({ data: { ...oldApp, ...d, id: appId }, error: null })
            );

            const result = await applicationService.updateApplication('user-123', 12, {
                info: '3+ years Node.js backend engineer',
            }, supabaseClient);

            expect(fitAnalysisService.getFitContext).toHaveBeenCalledWith('user-123', supabaseClient);
            expect(fitAnalysisService.calculateDeterministicFit).toHaveBeenCalledWith(
                fitContext.candidateData,
                '3+ years Node.js backend engineer'
            );
            expect(result.fit_score_deterministic).toBe(88);
            expect(fitAnalysisService.triggerAsyncAiAnalysis).toHaveBeenCalledWith(
                'user-123',
                12,
                '3+ years Node.js backend engineer',
                supabaseClient,
                fitContext
            );
        });

        it('should NOT re-run fit analysis on update when application already has a fit score', async () => {
            const oldApp = buildApplication({
                id: 13,
                status: 'Applied',
                stage: '',
                info: 'Original JD',
                fit_score_deterministic: 75,
                fit_analysis_ai: { ai_score: 78 },
            });
            applicationRepository.findById.mockResolvedValue({ data: oldApp });
            applicationRepository.update.mockImplementation((uid, appId, d) =>
                Promise.resolve({ data: { ...oldApp, ...d, id: appId }, error: null })
            );

            await applicationService.updateApplication('user-123', 13, {
                info: 'Original JD edited slightly',
                location: 'Tel Aviv',
            }, supabaseClient);

            expect(fitAnalysisService.getFitContext).not.toHaveBeenCalled();
            expect(fitAnalysisService.calculateDeterministicFit).not.toHaveBeenCalled();
            expect(fitAnalysisService.triggerAsyncAiAnalysis).not.toHaveBeenCalled();
        });

        it('should still update application if deterministic fit fails on update', async () => {
            const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
            const oldApp = buildApplication({
                id: 14,
                status: 'Applied',
                stage: '',
                info: '',
                fit_score_deterministic: null,
            });
            fitAnalysisService.getFitContext.mockRejectedValue(new Error('DB hiccup'));
            applicationRepository.findById.mockResolvedValue({ data: oldApp });
            applicationRepository.update.mockImplementation((uid, appId, d) =>
                Promise.resolve({ data: { ...oldApp, ...d, id: appId }, error: null })
            );

            const result = await applicationService.updateApplication('user-123', 14, {
                info: 'Full job description pasted later',
            }, supabaseClient);

            expect(result.info).toBe('Full job description pasted later');
            expect(fitAnalysisService.triggerAsyncAiAnalysis).not.toHaveBeenCalled();
            consoleErrorSpy.mockRestore();
        });
    });

    describe('getAnalyticsMetrics', () => {
        it('should calculate avg interview cycle and longest cycle for interviewed apps', async () => {
            applicationRepository.findAll.mockResolvedValue({
                data: [
                    { id: 10, company: 'Google', role_id: 'Staff FE', status: 'Rejected', date: '2023-01-01' },
                    { id: 20, company: 'Stripe', role_id: 'Backend Eng', status: 'Offer', date: '2023-02-01' },
                    { id: 30, company: 'Apple', role_id: 'iOS Eng', status: 'Rejected', date: '2023-03-01' }
                ],
                error: null
            });
            applicationHistoryRepo.findByAppIds.mockResolvedValue({
                data: [
                    // Google (cycle: 30 days)
                    { application_id: 10, event_date: '2023-01-01', event_type: 'Application Added' },
                    { application_id: 10, event_date: '2023-01-10', new_status: 'Interviewing' },
                    { application_id: 10, event_date: '2023-01-31', new_status: 'Rejected' },
                    // Stripe (cycle: 14 days)
                    { application_id: 20, event_date: '2023-02-01', event_type: 'Application Added' },
                    { application_id: 20, event_date: '2023-02-05', new_status: 'Interviewing' },
                    { application_id: 20, event_date: '2023-02-15', new_status: 'Offer' },
                    // Apple (screening reject without interview -> ignored in interview cycle)
                    { application_id: 30, event_date: '2023-03-01', event_type: 'Application Added' },
                    { application_id: 30, event_date: '2023-03-05', new_status: 'Rejected' }
                ],
                error: null
            });

            const result = await applicationService.getAnalyticsMetrics('user-123', supabaseClient);
            expect(result.interviewCycle).toEqual({ averageDays: 22, count: 2 });
            expect(result.longestInterviewCycle).toEqual({
                days: 30,
                company: 'Google',
                role: 'Staff FE',
                outcome: 'Rejected'
            });
        });

        it('should extract historicalInterviewAppIds from history transitions', async () => {
            applicationRepository.findAll.mockResolvedValue({
                data: [{ id: 1 }, { id: 2 }, { id: 3 }],
                error: null
            });
            applicationHistoryRepo.findByAppIds.mockResolvedValue({
                data: [
                    { application_id: 1, new_status: 'Interviewing', event_date: '2023-01-01' },
                    { application_id: 1, new_status: 'Rejected', event_date: '2023-01-05' },
                    { application_id: 2, event_type: 'Interview', event_date: '2023-01-02' },
                    { application_id: 3, new_status: 'Rejected', event_date: '2023-01-03' }
                ],
                error: null
            });

            const result = await applicationService.getAnalyticsMetrics('user-123', supabaseClient);
            expect(result.historicalInterviewAppIds).toEqual([1, 2]);
        });

        it('should return zero metrics for empty apps', async () => {
            // Arrange
            applicationRepository.findAll.mockResolvedValue({ data: [], error: null });

            // Act
            const result = await applicationService.getAnalyticsMetrics('user-123', supabaseClient);

            // Assert
            expect(result).toEqual({
                timeToReject: { averageDays: 0, count: 0 },
                timeToInterview: { averageDays: 0, count: 0 },
                timeToOffer: { averageDays: 0, count: 0 },
                interviewCycle: { averageDays: 0, count: 0 },
                longestInterviewCycle: { days: 0, company: '', role: '', outcome: '' },
                hrToTechnical: { averageDays: 0, count: 0 },
                technicalToFinal: { averageDays: 0, count: 0 },
                historicalInterviewAppIds: []
            });
        });

        it('should throw on repo error', async () => {
            // Arrange
            applicationRepository.findAll.mockResolvedValue({
                data: null, error: { message: 'Metrics fetch failed' },
            });

            // Act & Assert
            await expect(applicationService.getAnalyticsMetrics('user-123', supabaseClient))
                .rejects.toThrow('Metrics fetch failed');
        });

        it('should use Postgres RPC fast path via applicationRepository when get_user_analytics_metrics is available', async () => {
            const rpcPayload = {
                timeToReject: { averageDays: 5, count: 2 },
                timeToInterview: { averageDays: 8, count: 1 },
                timeToOffer: { averageDays: 20, count: 1 },
                interviewCycle: { averageDays: 20, count: 1 },
                longestInterviewCycle: { days: 20, company: 'Stripe', role: 'BE', outcome: 'Offer' },
                hrToTechnical: { averageDays: 4, count: 1 },
                technicalToFinal: { averageDays: 6, count: 1 },
                historicalInterviewAppIds: [10],
            };
            const rpcClient = { rpc: jest.fn() };
            applicationRepository.getUserAnalyticsMetricsRpc.mockResolvedValue({ data: rpcPayload, error: null });

            const result = await applicationService.getAnalyticsMetrics('user-123', rpcClient);

            expect(applicationRepository.getUserAnalyticsMetricsRpc).toHaveBeenCalledWith('user-123', rpcClient);
            expect(result).toEqual(rpcPayload);
            expect(applicationRepository.findAll).not.toHaveBeenCalled();
            expect(applicationHistoryRepo.findByAppIds).not.toHaveBeenCalled();
        });

        it('should fall back to narrow JS query path when RPC is not yet deployed (PGRST202)', async () => {
            const rpcClient = { rpc: jest.fn() };
            applicationRepository.getUserAnalyticsMetricsRpc.mockResolvedValue({
                data: null,
                error: { code: 'PGRST202', message: 'Could not find the function public.get_user_analytics_metrics' },
            });
            applicationRepository.findAll.mockResolvedValue({ data: [], error: null });

            const result = await applicationService.getAnalyticsMetrics('user-123', rpcClient);

            expect(applicationRepository.getUserAnalyticsMetricsRpc).toHaveBeenCalledTimes(1);
            expect(applicationRepository.findAll).toHaveBeenCalledWith(
                'user-123',
                rpcClient,
                'id, company, role_id, date, status, stage, last_status_date'
            );
            expect(result.historicalInterviewAppIds).toEqual([]);
        });

        it('should cache metrics per user, coalesce concurrent calls, and invalidate on write', async () => {
            const analyticsCache = require('../../utils/analyticsCache');
            analyticsCache.clear();
            analyticsCache.setTtlMs(60_000);
            try {
                const rpcPayload = {
                    timeToReject: { averageDays: 3, count: 1 },
                    timeToInterview: { averageDays: 0, count: 0 },
                    timeToOffer: { averageDays: 0, count: 0 },
                    interviewCycle: { averageDays: 0, count: 0 },
                    longestInterviewCycle: { days: 0, company: '', role: '', outcome: '' },
                    hrToTechnical: { averageDays: 0, count: 0 },
                    technicalToFinal: { averageDays: 0, count: 0 },
                    historicalInterviewAppIds: [],
                };
                const rpcClient = { rpc: jest.fn() };
                applicationRepository.getUserAnalyticsMetricsRpc.mockResolvedValue({ data: rpcPayload, error: null });

                // Concurrent calls coalesce into 1 RPC
                const [first, second] = await Promise.all([
                    applicationService.getAnalyticsMetrics('user-cache', rpcClient),
                    applicationService.getAnalyticsMetrics('user-cache', rpcClient),
                ]);
                expect(first).toEqual(rpcPayload);
                expect(second).toEqual(rpcPayload);
                expect(applicationRepository.getUserAnalyticsMetricsRpc).toHaveBeenCalledTimes(1);

                // Subsequent call hits TTL cache (0 DB calls)
                await applicationService.getAnalyticsMetrics('user-cache', rpcClient);
                expect(applicationRepository.getUserAnalyticsMetricsRpc).toHaveBeenCalledTimes(1);

                // Delete invalidates cache
                applicationRepository.remove.mockResolvedValue({ error: null });
                await applicationService.deleteApplication('user-cache', 99, supabaseClient);
                await applicationService.getAnalyticsMetrics('user-cache', rpcClient);
                expect(applicationRepository.getUserAnalyticsMetricsRpc).toHaveBeenCalledTimes(2);
            } finally {
                analyticsCache.clear();
                analyticsCache.setTtlMs(0);
            }
        });
    });
});
