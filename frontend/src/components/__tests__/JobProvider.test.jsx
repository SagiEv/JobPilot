import { render, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { JobProvider, useJobs } from '../JobProvider';
import apiClient from '../../services/apiClient';
import { useToast } from '../ToastProvider';

vi.mock('../../services/apiClient', () => ({
    default: {
        get: vi.fn(),
    },
}));

vi.mock('../ToastProvider', () => ({
    useToast: vi.fn(),
}));

describe('JobProvider', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        useToast.mockReturnValue({
            addToast: vi.fn(() => 'toast-1'),
            removeToast: vi.fn(),
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('polls job status via centralized apiClient instead of a separate client', async () => {
        apiClient.get.mockResolvedValueOnce({
            data: {
                status: 'completed',
                created_at: new Date().toISOString(),
                result_data: { cv: { name: 'Ada' } },
            },
        });

        let contextValue;
        const Consumer = () => {
            contextValue = useJobs();
            return null;
        };

        render(
            <JobProvider>
                <Consumer />
            </JobProvider>
        );

        const onComplete = vi.fn();
        await act(async () => {
            contextValue.startJob('job-123', onComplete, 'Tailor CV');
            await Promise.resolve();
        });

        expect(apiClient.get).toHaveBeenCalledWith('/api/tailor/jobs/job-123');
        expect(onComplete).toHaveBeenCalledWith(
            expect.objectContaining({ status: 'completed' })
        );
    });
});
