import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import TailorPage from '../TailorPage';
import { AiHealthProvider } from '../../components/AiHealthProvider';
import { useSettings } from '../../hooks/useSettings';
import { useTailor } from '../../hooks/useTailor';
import { useProfile } from '../../hooks/useProfile';
import { useCvVersions } from '../../hooks/useCvVersions';
import { useTokenEstimate } from '../../hooks/useTokenEstimate';

vi.mock('../../hooks/useSettings', () => ({ useSettings: vi.fn() }));
vi.mock('../../hooks/useTailor', () => ({ useTailor: vi.fn() }));
vi.mock('../../hooks/useProfile', () => ({ useProfile: vi.fn() }));
vi.mock('../../hooks/useCvVersions', () => ({ useCvVersions: vi.fn() }));
vi.mock('../../hooks/useTokenEstimate', () => ({ useTokenEstimate: vi.fn() }));
vi.mock('../../components/ToastProvider', () => ({
    useToast: () => ({ addToast: vi.fn() }),
}));
vi.mock('../../components/ConfirmProvider', () => ({
    useConfirm: () => vi.fn().mockResolvedValue(true),
}));
vi.mock('react-quill', () => ({
    default: () => <div data-testid="mock-quill" />,
}));

describe('TailorPage', () => {
    const mockRunAITailor = vi.fn();
    const mockSetJobUrl = vi.fn();
    const mockSetJobDescription = vi.fn();
    const mockApplyParsedJobJson = vi.fn();
    const mockHandleJobPaste = vi.fn();
    const mockHandleJobUrlPaste = vi.fn();
    const mockHandleFetchJobUrl = vi.fn();
    const mockSetPipelineMode = vi.fn();
    const mockSetUseProfileCv = vi.fn();
    const mockSetSelectedCvVersionId = vi.fn();
    const mockOpenStudio = vi.fn();
    const mockCloseStudio = vi.fn();
    const mockSaveAiRouting = vi.fn();
    const mockCreateVersion = vi.fn().mockResolvedValue({ id: 'v3', name: 'Tailored_CV.pdf' });

    beforeEach(() => {
        vi.clearAllMocks();

        useCvVersions.mockReturnValue({
            versions: [
                { id: 'v1', name: 'Main_CV.pdf', isDefault: true, cvData: { summary: '<p>Main</p>' } },
                { id: 'v2', name: 'Backend_CV.pdf', isDefault: false, cvData: { summary: '<p>Backend</p>' } },
            ],
            maxVersions: 10,
            defaultVersion: { id: 'v1', name: 'Main_CV.pdf', isDefault: true, cvData: {} },
            canCreateMore: true,
            isFallbackMode: false,
            createVersion: mockCreateVersion,
        });

        useSettings.mockReturnValue({
            settings: { ai_routing: { cvTailoring: { provider: 'groq' } }, groq_token_set: true },
            saveAiRouting: mockSaveAiRouting,
            loading: false,
        });

        useTailor.mockReturnValue({
            state: {
                jobUrl: 'https://example.com/job',
                jobDescription: '',
                jobMetadata: {
                    roleTitle: 'Fullstack Developer',
                    company: 'Gini-Apps',
                    location: 'Tel Aviv (Hybrid)',
                    source: 'json',
                },
                isFetchingJob: false,
                cvFile: null,
                useProfileCv: true,
                selectedCvVersionId: 'v1',
                tailorFocus: 'full',
                pipelineMode: 'standard',
                output: '## Summary\nTailored Output Preview',
                currentMarkdown: '## Summary\nTailored Output Preview',
                report: { job_title: 'Fullstack Developer' },
                scores: { overall: 72, projected: 89 },
                draftCvData: { summary: '<p>Tailored Output Preview</p>' },
                draftPersonalInfo: { name: 'Alex Morgan' },
                isDraftModified: false,
                savedVersionId: null,
                savedVersionName: null,
                recentRuns: [
                    {
                        id: 'run-1',
                        jobMetadata: { roleTitle: 'Fullstack Developer', company: 'Gini-Apps' },
                        scores: { overall: 72, projected: 89 },
                        savedVersionName: null,
                    },
                ],
                activeRunId: 'run-1',
                isStudioOpen: false,
                studioInitialTab: 'overview',
                isProcessing: false,
                statusMessage: '',
                errorMsg: null,
                normalizedJobTextForAi: '',
            },
            actions: {
                runAITailor: mockRunAITailor,
                setJobUrl: mockSetJobUrl,
                setJobDescription: mockSetJobDescription,
                applyParsedJobJson: mockApplyParsedJobJson,
                handleJobPaste: mockHandleJobPaste,
                handleJobUrlPaste: mockHandleJobUrlPaste,
                handleFetchJobUrl: mockHandleFetchJobUrl,
                clearJobMetadata: vi.fn(),
                clearJobInput: vi.fn(),
                setUseProfileCv: mockSetUseProfileCv,
                setSelectedCvVersionId: mockSetSelectedCvVersionId,
                setTailorFocus: vi.fn(),
                setPipelineMode: mockSetPipelineMode,
                handleFileUpload: vi.fn(),
                clearCvFile: vi.fn(),
                handleDownload: vi.fn(),
                handleCopy: vi.fn(),
                updateDraftSection: vi.fn(),
                updateDraftPersonalInfo: vi.fn(),
                resetDraftToAi: vi.fn(),
                openStudio: mockOpenStudio,
                closeStudio: mockCloseStudio,
                loadRecentRun: vi.fn(),
                clearRecentRuns: vi.fn(),
                markCurrentRunSaved: vi.fn(),
            },
            refs: { fileInputRef: { current: null } },
        });

        useProfile.mockReturnValue({ profile: {}, loading: false, handleProfileChange: vi.fn() });
        useTokenEstimate.mockReturnValue({ tokens: 5000, isCalculating: false });
    });

    it('renders compact tailor page, Deep/Fast modes, job metadata bar, and result summary strip', () => {
        render(<TailorPage />);
        expect(screen.getByText('Tailor Your CV')).toBeInTheDocument();
        expect(screen.getByText('Job Source')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Deep' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Fast' })).toBeInTheDocument();
        expect(screen.getByText('Full tailor — all sections (recommended)')).toBeInTheDocument();
        expect(screen.getByText('Adjust summary / objective only')).toBeInTheDocument();
        expect(screen.getByTestId('job-metadata-bar')).toHaveTextContent('Fullstack Developer');
        expect(screen.getByTestId('job-metadata-bar')).toHaveTextContent('Gini-Apps');
        expect(screen.getByTestId('tailor-result-strip')).toHaveTextContent('Score 72 → 89');
    });

    it('handles job URL input and Fetch button click', () => {
        render(<TailorPage />);
        const urlInput = screen.getByPlaceholderText('https://jobs...');
        fireEvent.change(urlInput, { target: { value: 'https://example.com/job-2' } });
        expect(mockSetJobUrl).toHaveBeenCalledWith('https://example.com/job-2');

        fireEvent.click(screen.getByRole('button', { name: 'Fetch' }));
        expect(mockHandleFetchJobUrl).toHaveBeenCalledTimes(1);
    });

    it('opens Tailored CV Studio directly on Edit tab when Edit Tailored CV is clicked', () => {
        render(<TailorPage />);
        fireEvent.click(screen.getByRole('button', { name: /Edit Tailored CV/i }));
        expect(mockOpenStudio).toHaveBeenCalledWith('edit');
    });

    it('shows inline loading animation instead of 0 while calculating context tokens', () => {
        useTokenEstimate.mockReturnValue({ tokens: 0, isCalculating: true });
        render(<TailorPage />);

        expect(screen.getByRole('status', { name: 'Calculating tokens' })).toBeInTheDocument();
        expect(screen.getByText('Calculating tokens…')).toBeInTheDocument();
        expect(screen.queryByText(/~0 ctx tokens/)).not.toBeInTheDocument();
    });

    it('handles run AI tailor click', () => {
        render(<TailorPage />);
        const runButton = screen.getByText('✦ Run AI Tailor');
        fireEvent.click(runButton);
        expect(mockRunAITailor).toHaveBeenCalled();
    });

    it('renders live progress strip with step label, elapsed seconds, and live fallback notice while processing', () => {
        useTailor.mockReturnValue({
            ...useTailor(),
            state: {
                ...useTailor().state,
                isProcessing: true,
                elapsedSeconds: 12,
                progress: {
                    step: 2,
                    totalSteps: 3,
                    label: 'Tailoring CV sections to fit the role…',
                    fallbackUsed: true,
                    fallbackNotice: 'Gemini is at daily quota — switched to Groq…',
                },
            },
        });

        render(<TailorPage />);
        expect(screen.getByTestId('tailor-progress-strip')).toHaveTextContent(
            'Step 2/3 · Tailoring CV sections to fit the role…'
        );
        expect(screen.getByTestId('tailor-progress-strip')).toHaveTextContent('12s');
        expect(screen.getByTestId('live-fallback-notice')).toHaveTextContent(
            'Gemini is at daily quota — switched to Groq…'
        );
    });

    it('renders Tailored CV Studio modal when open with draft isolation badge and fallback note', () => {
        useTailor.mockReturnValue({
            ...useTailor(),
            state: {
                ...useTailor().state,
                isStudioOpen: true,
                studioInitialTab: 'overview',
                report: {
                    job_title: 'Fullstack Developer',
                    fallback_used: true,
                    provider_used: 'groq',
                    requested_provider: 'gemini',
                    fallback_notice: 'Gemini is at daily quota — switched to Groq…',
                },
            },
        });

        render(<TailorPage />);
        expect(screen.getByRole('dialog', { name: 'Tailored CV Studio' })).toBeInTheDocument();
        expect(screen.getByText(/Temporary · Not saved/i)).toBeInTheDocument();
        expect(screen.getByTestId('studio-fallback-note')).toHaveTextContent(
            'Gemini is at daily quota — switched to Groq…'
        );
        expect(screen.getByText('Tailored Output Preview')).toBeInTheDocument();
    });

    it('allows switching My CVs versions on TailorPage and displays Temporary badge', () => {
        render(<TailorPage />);
        const cvSelect = screen.getByLabelText('My CV Version');
        expect(cvSelect).toHaveValue('v1');
        fireEvent.change(cvSelect, { target: { value: 'v2' } });
        expect(mockSetSelectedCvVersionId).toHaveBeenCalledWith('v2');
        expect(screen.getByTestId('tailor-result-strip')).toHaveTextContent('Temporary');
    });

    it('shows API key missing message if no key is set', () => {
        useSettings.mockReturnValue({
            settings: { ai_routing: { cvTailoring: { provider: 'groq' } }, groq_token_set: false },
            saveAiRouting: mockSaveAiRouting,
            loading: false,
        });

        render(<TailorPage />);
        expect(screen.getByText(/API key not configured/)).toBeInTheDocument();
        const runBtn = screen.getByRole('button', { name: /run ai tailor/i });
        expect(runBtn).toBeDisabled();
        expect(runBtn).toHaveClass('btn-ai-blocked');
    });

    it('disables Run AI Tailor when the active provider key is known-invalid in session health', () => {
        window.sessionStorage.setItem(
            'jobpilot_ai_health_v1',
            JSON.stringify({
                groq: {
                    status: 'invalid',
                    code: 'INVALID_API_KEY',
                    message: 'Your Groq API key appears invalid or revoked.',
                    updatedAt: Date.now(),
                    retryUntil: null,
                },
            })
        );
        try {
            useSettings.mockReturnValue({
                settings: {
                    ai_routing: { cvTailoring: { provider: 'groq' } },
                    groq_token_set: true,
                    gemini_token_set: true,
                },
                saveAiRouting: mockSaveAiRouting,
                loading: false,
            });

            render(
                <AiHealthProvider>
                    <TailorPage />
                </AiHealthProvider>
            );

            const runBtn = screen.getByRole('button', { name: /run ai tailor/i });
            expect(runBtn).toBeDisabled();
            expect(runBtn).toHaveClass('btn-ai-blocked', 'btn-ai-blocked--invalid');
            fireEvent.click(runBtn);
            expect(mockRunAITailor).not.toHaveBeenCalled();

            // Shows 1-click Switch to Gemini button because Gemini is also configured
            expect(screen.getByRole('button', { name: 'Switch to Gemini' })).toBeInTheDocument();
        } finally {
            window.sessionStorage.clear();
        }
    });

    it('shows SnapJob desktop hint on PC browsers and hides it on mobile browsers', () => {
        const originalUa = navigator.userAgent;
        try {
            Object.defineProperty(navigator, 'userAgent', {
                value: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0',
                configurable: true,
            });
            const { unmount } = render(<TailorPage />);
            expect(screen.getByTestId('tailor-snapjob-hint')).toBeInTheDocument();
            unmount();

            Object.defineProperty(navigator, 'userAgent', {
                value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148',
                configurable: true,
            });
            render(<TailorPage />);
            expect(screen.queryByTestId('tailor-snapjob-hint')).not.toBeInTheDocument();
        } finally {
            Object.defineProperty(navigator, 'userAgent', {
                value: originalUa,
                configurable: true,
            });
        }
    });

    it('applies pasted SnapJob JSON containing a jobLink via window paste without triggering URL fetch', () => {
        render(<TailorPage />);
        const payload = JSON.stringify({
            company: 'Wiz',
            roleTitle: 'Frontend Engineer',
            jobLink: 'https://boards.greenhouse.io/wiz/jobs/999',
            description: 'Build cloud security UIs.',
        });

        const pasteEvent = new window.Event('paste', { bubbles: true, cancelable: true });
        Object.defineProperty(pasteEvent, 'clipboardData', {
            value: { getData: () => payload },
        });
        window.dispatchEvent(pasteEvent);

        expect(mockApplyParsedJobJson).toHaveBeenCalledWith(
            expect.objectContaining({
                company: 'Wiz',
                roleTitle: 'Frontend Engineer',
                jobLink: 'https://boards.greenhouse.io/wiz/jobs/999',
            })
        );
        expect(mockHandleFetchJobUrl).not.toHaveBeenCalled();
    });
});
