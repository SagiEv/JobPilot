'use strict';


const supabase = require('../../supabaseClient');
const jobService = require('../../services/job.service');

describe('job.service', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    describe('createJob', () => {
        it('should return job ID', async () => {
            // Arrange
            supabase.__chain.single.mockResolvedValue({ data: { id: 'job-uuid' }, error: null });

            // Act
            const result = await jobService.createJob('user-123', 'tailor_cv', supabase);

            // Assert
            expect(result).toBe('job-uuid');
            expect(supabase.from).toHaveBeenCalledWith('ai_jobs');
        });

        it('should throw on error', async () => {
            // Arrange
            supabase.__chain.single.mockResolvedValue({ data: null, error: { message: 'DB fail' } });

            // Act & Assert
            await expect(jobService.createJob('user-123', 'tailor_cv', supabase))
                .rejects.toThrow('Failed to create background job');
        });
    });

    describe('completeJob', () => {
        it('should update status to completed with result_data', async () => {
            // Arrange
            // mock the awaitable chain directly
            supabase.__chain.then.mockImplementationOnce((resolve) => resolve({ error: null }));

            // Act
            await jobService.completeJob('job-123', { tailored_cv: 'data' }, supabase);

            // Assert
            expect(supabase.__chain.update).toHaveBeenCalledWith(
                expect.objectContaining({ status: 'completed', result_data: { tailored_cv: 'data' } })
            );
        });
    });

    describe('failJob', () => {
        it('should handle string error', async () => {
            // Arrange
            supabase.__chain.then.mockImplementationOnce((resolve) => resolve({ error: null }));

            // Act
            await jobService.failJob('job-123', 'Something broke', supabase);

            // Assert
            expect(supabase.__chain.update).toHaveBeenCalledWith(
                expect.objectContaining({ status: 'failed', error_message: 'Something broke' })
            );
        });

        it('should handle object error with suggested_model', async () => {
            // Arrange
            supabase.__chain.then.mockImplementationOnce((resolve) => resolve({ error: null }));

            // Act
            await jobService.failJob('job-123', { error: 'Model too large', suggested_model: 'llama-3' }, supabase);

            // Assert
            expect(supabase.__chain.update).toHaveBeenCalledWith(
                expect.objectContaining({
                    error_message: 'Model too large',
                    result_data: { suggested_model: 'llama-3' },
                })
            );
        });

        it('should handle object error with only message', async () => {
            // Arrange
            supabase.__chain.then.mockImplementationOnce((resolve) => resolve({ error: null }));

            // Act
            await jobService.failJob('job-123', { message: 'Timeout' }, supabase);

            // Assert
            expect(supabase.__chain.update).toHaveBeenCalledWith(
                expect.objectContaining({ error_message: 'Timeout' })
            );
        });
    });

    describe('getJob', () => {
        it('should return job data', async () => {
            // Arrange
            supabase.__chain.single.mockResolvedValue({
                data: { id: 'job-123', status: 'completed' }, error: null,
            });

            // Act
            const result = await jobService.getJob('job-123', supabase);

            // Assert
            expect(result).toEqual(expect.objectContaining({ id: 'job-123' }));
        });

        it('should throw on not found', async () => {
            // Arrange
            supabase.__chain.single.mockResolvedValue({ data: null, error: { message: 'Not found' } });

            // Act & Assert
            await expect(jobService.getJob('bad-id', supabase)).rejects.toThrow('Job not found');
        });
    });

    describe('getJobForUser', () => {
        it('returns owned job and hydrates in-memory progress when pending', async () => {
            supabase.__chain.single.mockResolvedValue({
                data: { id: 'job-pending', user_id: 'user-123', status: 'pending' },
                error: null,
            });
            jobService.setJobProgress('job-pending', { step: 1, totalSteps: 3, label: 'Planning…' });

            const result = await jobService.getJobForUser('user-123', 'job-pending', supabase);
            expect(result).toEqual({
                id: 'job-pending',
                user_id: 'user-123',
                status: 'pending',
                progress: { step: 1, totalSteps: 3, label: 'Planning…' },
            });
            jobService.clearJobProgress('job-pending');
        });

        it('throws 403 when job belongs to a different user', async () => {
            supabase.__chain.single.mockResolvedValue({
                data: { id: 'job-other', user_id: 'other-user', status: 'completed' },
                error: null,
            });

            await expect(jobService.getJobForUser('user-123', 'job-other', supabase)).rejects.toMatchObject({
                status: 403,
                message: 'Unauthorized',
            });
        });
    });
});
