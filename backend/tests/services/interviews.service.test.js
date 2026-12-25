'use strict';

jest.mock('../../repositories/interviews.repository');
jest.mock('../../services/applicationHistory.service');
jest.mock('../../services/settings.service');
jest.mock('axios');

const interviewRepository = require('../../repositories/interviews.repository');
const applicationHistoryService = require('../../services/applicationHistory.service');
const settingsService = require('../../services/settings.service');
const axios = require('axios');
const interviewService = require('../../services/interviews.service');
const { buildInterview } = require('../helpers/factories');

describe('interviews.service', () => {
    beforeEach(() => jest.clearAllMocks());

    describe('getAllInterviews', () => {
        it('should return data', async () => {
            const interviews = [buildInterview()];
            interviewRepository.findAll.mockResolvedValue({ data: interviews, error: null });
            const result = await interviewService.getAllInterviews('user-123');
            expect(result).toEqual(interviews);
        });

        it('should throw on error', async () => {
            interviewRepository.findAll.mockResolvedValue({ data: null, error: { message: 'fail' } });
            await expect(interviewService.getAllInterviews('u')).rejects.toThrow('fail');
        });
    });

    describe('createInterview', () => {
        it('should log history as Interview Insight Added without company as interviewer when application_id is present', async () => {
            // Arrange
            const interview = buildInterview({ id: 10, application_id: 5, stage: 'Technical', decision: 'passed', company: 'Dell' });
            interviewRepository.create.mockResolvedValue({ data: interview, error: null });
            applicationHistoryService.logChange.mockResolvedValue({});

            // Act
            const mockClient = {};
            const result = await interviewService.createInterview('user-123', {}, mockClient);

            // Assert
            expect(result).toEqual(interview);
            expect(applicationHistoryService.logChange).toHaveBeenCalledWith(
                5, 'Interview Insight Added', null, null, null, null,
                'Decision: Passed',
                null, 10, null, mockClient
            );
        });

        it('should log Interview Insight Added with null notes when no decision is set', async () => {
            const interview = buildInterview({ id: 12, application_id: 7, stage: null, decision: null, company: 'Acme' });
            interviewRepository.create.mockResolvedValue({ data: interview, error: null });
            applicationHistoryService.logChange.mockResolvedValue({});

            const mockClient = {};
            await interviewService.createInterview('user-123', { application_id: 7, company: 'Acme' }, mockClient);

            expect(applicationHistoryService.logChange).toHaveBeenCalledWith(
                7, 'Interview Insight Added', null, null, null, null,
                null,
                null, 12, null, mockClient
            );
        });

        it('should skip history logging when no application_id', async () => {
            // Arrange
            const interview = buildInterview({ id: 11, application_id: null });
            interviewRepository.create.mockResolvedValue({ data: interview, error: null });

            // Act
            await interviewService.createInterview('user-123', {});

            // Assert
            expect(applicationHistoryService.logChange).not.toHaveBeenCalled();
        });

        it('should throw on error', async () => {
            interviewRepository.create.mockResolvedValue({ data: null, error: { message: 'fail' } });
            await expect(interviewService.createInterview('u', {})).rejects.toThrow('fail');
        });
    });

    describe('updateInterview', () => {
        it('should return updated record', async () => {
            const updated = buildInterview({ stage: 'Final' });
            interviewRepository.update.mockResolvedValue({ data: updated, error: null });
            const result = await interviewService.updateInterview('user-123', 1, {});
            expect(result.stage).toBe('Final');
        });

        it('should sync application_history when application_id is linked on update', async () => {
            const updated = buildInterview({ id: 1, application_id: 9, stage: null, company: 'Stripe' });
            interviewRepository.update.mockResolvedValue({ data: updated, error: null });
            applicationHistoryService.removeByInterviewId.mockResolvedValue({ error: null });
            applicationHistoryService.logChange.mockResolvedValue({});
            const mockClient = { authClient: true };

            const result = await interviewService.updateInterview('user-123', 1, { application_id: 9 }, mockClient);

            expect(result.application_id).toBe(9);
            expect(applicationHistoryService.removeByInterviewId).toHaveBeenCalledWith(1, mockClient);
            expect(applicationHistoryService.logChange).toHaveBeenCalledWith(
                9, 'Interview Insight Added', null, null, null, null,
                null,
                null, 1, null, mockClient
            );
        });

        it('should remove history link when application_id is unlinked on update', async () => {
            const updated = buildInterview({ id: 1, application_id: null, company: 'Stripe' });
            interviewRepository.update.mockResolvedValue({ data: updated, error: null });
            applicationHistoryService.removeByInterviewId.mockResolvedValue({ error: null });
            const mockClient = { authClient: true };

            await interviewService.updateInterview('user-123', 1, { application_id: null }, mockClient);

            expect(applicationHistoryService.removeByInterviewId).toHaveBeenCalledWith(1, mockClient);
            expect(applicationHistoryService.logChange).not.toHaveBeenCalled();
        });

        it('should throw on error', async () => {
            interviewRepository.update.mockResolvedValue({ data: null, error: { message: 'fail' } });
            await expect(interviewService.updateInterview('u', 1, {})).rejects.toThrow('fail');
        });
    });

    describe('deleteInterview', () => {
        it('should return success when a row is deleted and clean up linked history via applicationHistoryService', async () => {
            const mockClient = { authClient: true };
            applicationHistoryService.removeByInterviewId.mockResolvedValue({ error: null });
            interviewRepository.remove.mockResolvedValue({ data: [{ id: 1 }], error: null });
            const result = await interviewService.deleteInterview('user-123', 1, mockClient);
            expect(applicationHistoryService.removeByInterviewId).toHaveBeenCalledWith(1, mockClient);
            expect(result).toEqual({ success: true });
        });

        it('should throw 404 when 0 rows were deleted (e.g. missing row or RLS block)', async () => {
            interviewRepository.remove.mockResolvedValue({ data: [], error: null });
            await expect(interviewService.deleteInterview('user-123', 999))
                .rejects.toThrow(/not found or could not be deleted/i);
        });

        it('should throw on error', async () => {
            interviewRepository.remove.mockResolvedValue({ data: null, error: { message: 'fail' } });
            await expect(interviewService.deleteInterview('u', 1)).rejects.toThrow('fail');
        });
    });

    describe('getAiReports', () => {
        it('should return reports', async () => {
            const reports = [{ id: 1, keep_report: 'good' }];
            interviewRepository.getAnalysisReports.mockResolvedValue({ data: reports, error: null });
            const result = await interviewService.getAiReports('user-123');
            expect(result).toEqual(reports);
        });

        it('should throw on error', async () => {
            interviewRepository.getAnalysisReports.mockResolvedValue({ data: null, error: { message: 'fail' } });
            await expect(interviewService.getAiReports('u')).rejects.toThrow('fail');
        });
    });

    describe('generateAiReport', () => {
        it('should throw on no interview data', async () => {
            // Arrange
            interviewRepository.findAll.mockResolvedValue({ data: [], error: null });

            // Act & Assert
            await expect(interviewService.generateAiReport('user-123'))
                .rejects.toThrow('No interview data available');
        });

        it('should throw on missing AI config', async () => {
            // Arrange
            interviewRepository.findAll.mockResolvedValue({
                data: [buildInterview()], error: null,
            });
            settingsService.getAllAiConfigs.mockResolvedValue({
                ai_routing: { interviewInsights: { provider: 'groq' } },
                // groq_token is missing
            });

            // Act & Assert
            await expect(interviewService.generateAiReport('user-123'))
                .rejects.toThrow('API key');
        });

        it('should call AI service and save result', async () => {
            // Arrange
            interviewRepository.findAll.mockResolvedValue({
                data: [buildInterview({ stage: 'Technical 2', decision: 'passed' })], error: null,
            });
            settingsService.getAllAiConfigs.mockResolvedValue({
                groq_token: 'gsk_test',
                ai_routing: { interviewInsights: { provider: 'groq' } },
            });
            axios.post.mockResolvedValue({
                data: {
                    report: {
                        keep_report: 'Keep doing X',
                        improve_report: 'Improve Y',
                        overall_trends: 'Trending up',
                    },
                },
            });
            interviewRepository.saveAnalysisReport.mockResolvedValue({
                data: { id: 1 }, error: null,
            });

            // Act
            const result = await interviewService.generateAiReport('user-123');

            // Assert
            expect(result).toEqual(expect.objectContaining({
                id: 1,
                ai_meta: expect.objectContaining({
                    provider_used: 'groq',
                    fallback_used: false,
                }),
            }));
            expect(axios.post).toHaveBeenCalledWith(
                'http://127.0.0.1:8001/analyze-interviews',
                expect.objectContaining({
                    interviews_data: [
                        expect.objectContaining({
                            stage: 'Technical 2',
                            decision: 'passed',
                        }),
                    ],
                })
            );
            expect(interviewRepository.saveAnalysisReport).toHaveBeenCalled();
        });

        it('should wrap AI service errors', async () => {
            // Arrange
            interviewRepository.findAll.mockResolvedValue({
                data: [buildInterview()], error: null,
            });
            settingsService.getAllAiConfigs.mockResolvedValue({
                groq_token: 'gsk_test',
                ai_routing: { interviewInsights: { provider: 'groq' } },
            });
            axios.post.mockRejectedValue({
                response: { data: { detail: 'Model overloaded' } },
            });

            // Act & Assert
            await expect(interviewService.generateAiReport('user-123'))
                .rejects.toMatchObject({
                    code: 'PROVIDER_OVERLOADED',
                    message: expect.stringContaining('high demand'),
                });
        });
    });
});
