import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import ApplicationDetailPage from '../ApplicationDetailPage';
import apiClient from '../../services/apiClient';
import { useSettings } from '../../hooks/useSettings';
import { useApplicationHistory } from '../../hooks/useApplicationHistory';
import { useEvents } from '../../hooks/useEvents';
import { useInterviews } from '../../hooks/useInterviews';
import { useToast } from '../../components/ToastProvider';
import { useConfirm } from '../../components/ConfirmProvider';

vi.mock('../../hooks/useSettings', () => ({ useSettings: vi.fn() }));
vi.mock('../../hooks/useApplicationHistory', () => ({ useApplicationHistory: vi.fn() }));
vi.mock('../../hooks/useEvents', () => ({ useEvents: vi.fn() }));
vi.mock('../../hooks/useInterviews', () => ({ useInterviews: vi.fn() }));
vi.mock('../../components/ToastProvider', () => ({ useToast: vi.fn() }));
vi.mock('../../components/ConfirmProvider', () => ({ useConfirm: vi.fn() }));

const mockApp = {
    id: '1',
    COMPANY: 'Google',
    ROLE_ID: 'Frontend',
    STATUS: 'Applied',
    STAGE: '',
    LINK: 'google.com/jobs',
    INFO: 'Nice job',
    DATE: '2023-01-01',
    LOCATION: 'Remote',
    REFERAL: 'John Doe',
    CV_FILE: 'resume.pdf'
};

describe('ApplicationDetailPage', () => {
    const mockOnBack = vi.fn();
    const mockOnUpdate = vi.fn();
    const mockAddNote = vi.fn();

    beforeEach(() => {
        vi.clearAllMocks();
        useSettings.mockReturnValue({ settings: { timezone: 'UTC' } });
        useApplicationHistory.mockReturnValue({ history: [], isLoading: false, addNote: mockAddNote });
        useEvents.mockReturnValue({ events: [] });
        useInterviews.mockReturnValue({ interviews: [] });
        useToast.mockReturnValue({ addToast: vi.fn() });
        useConfirm.mockReturnValue(vi.fn());
    });

    it('renders application details correctly', () => {
        render(<ApplicationDetailPage app={mockApp} onBack={mockOnBack} onUpdate={mockOnUpdate} />);
        
        expect(screen.getByText('Google')).toBeInTheDocument();
        expect(screen.getByText('Frontend')).toBeInTheDocument();
        expect(screen.getByText('Remote')).toBeInTheDocument();
        expect(screen.getByText('John Doe')).toBeInTheDocument();
        expect(screen.getByText('Nice job')).toBeInTheDocument();
    });

    it('enters edit mode and updates status', () => {
        render(<ApplicationDetailPage app={mockApp} onBack={mockOnBack} onUpdate={mockOnUpdate} />);
        
        // Enter edit mode
        const editButton = screen.getByRole('button', { name: /Update/i });
        fireEvent.click(editButton);
        
        // Change status to Interviewing
        const statusSelect = screen.getByDisplayValue('Applied');
        fireEvent.change(statusSelect, { target: { value: 'Interviewing' } });
        
        // Confirm change
        const confirmButton = screen.getByText('Confirm');
        fireEvent.click(confirmButton);
        
        // Check if onUpdate was called with new status
        expect(mockOnUpdate).toHaveBeenCalledWith(
            '1', 'Interviewing', '', expect.any(String), undefined, undefined, '', ''
        );
    });

    it('adds a note successfully', () => {
        render(<ApplicationDetailPage app={mockApp} onBack={mockOnBack} onUpdate={mockOnUpdate} />);
        
        // Open activity log
        const activityLogHeader = screen.getByText('Activity Log');
        fireEvent.click(activityLogHeader);
        
        // Add note
        const noteInput = screen.getByPlaceholderText('Add a note...');
        fireEvent.change(noteInput, { target: { value: 'Called recruiter' } });
        
        const addButton = screen.getByText('Add Note');
        fireEvent.click(addButton);
        
        expect(mockAddNote).toHaveBeenCalledWith('Called recruiter', '');
    });

    it('renders quick reject button for active applications and submits rejection via modal', () => {
        render(<ApplicationDetailPage app={mockApp} onBack={mockOnBack} onUpdate={mockOnUpdate} />);

        const quickRejectBtn = screen.getByTitle('Quick Reject');
        expect(quickRejectBtn).toBeInTheDocument();

        fireEvent.click(quickRejectBtn);

        expect(screen.getByText('Reject Application: Google')).toBeInTheDocument();

        const reasonInput = screen.getByPlaceholderText('e.g. They went with an internal candidate');
        fireEvent.change(reasonInput, { target: { value: 'Position closed' } });

        const autoRejectCheck = screen.getByLabelText(/Automatically rejected/);
        fireEvent.click(autoRejectCheck);

        const confirmBtn = screen.getByText('Confirm Rejection');
        fireEvent.click(confirmBtn);

        expect(mockOnUpdate).toHaveBeenCalledWith(
            '1',
            'Rejected',
            '',
            expect.any(String),
            'Position closed',
            true
        );
    });

    it('submits rejection modal with custom date when changed by user', () => {
        render(<ApplicationDetailPage app={mockApp} onBack={mockOnBack} onUpdate={mockOnUpdate} />);

        const quickRejectBtn = screen.getByTitle('Quick Reject');
        fireEvent.click(quickRejectBtn);

        const dateInput = screen.getByLabelText('Date');
        fireEvent.change(dateInput, { target: { value: '2026-05-15' } });

        const confirmBtn = screen.getByText('Confirm Rejection');
        fireEvent.click(confirmBtn);

        expect(mockOnUpdate).toHaveBeenCalledWith(
            '1',
            'Rejected',
            '',
            '2026-05-15',
            '',
            false
        );
    });

    it('does not render quick reject button for already rejected, ignored, or withdrawn applications', () => {
        const rejectedApp = { ...mockApp, STATUS: 'Rejected' };
        const { rerender } = render(<ApplicationDetailPage app={rejectedApp} onBack={mockOnBack} onUpdate={mockOnUpdate} />);
        expect(screen.queryByTitle('Quick Reject')).not.toBeInTheDocument();

        const ignoredApp = { ...mockApp, STATUS: 'Ignored' };
        rerender(<ApplicationDetailPage app={ignoredApp} onBack={mockOnBack} onUpdate={mockOnUpdate} />);
        expect(screen.queryByTitle('Quick Reject')).not.toBeInTheDocument();

        const withdrawnApp = { ...mockApp, STATUS: 'Withdrawn' };
        rerender(<ApplicationDetailPage app={withdrawnApp} onBack={mockOnBack} onUpdate={mockOnUpdate} />);
        expect(screen.queryByTitle('Quick Reject')).not.toBeInTheDocument();
    });

    it('renders sticky bottom ghosting suggestion bar for stale active apps and hides it for withdrawn apps', () => {
        const staleApp = { ...mockApp, STATUS: 'Applied', LAST_ACTIVITY_DATE: '2020-01-01' };
        const { container, rerender } = render(
            <ApplicationDetailPage app={staleApp} onBack={mockOnBack} onUpdate={mockOnUpdate} />
        );

        const stickyBar = container.querySelector('.adp-ghosting-bar');
        expect(stickyBar).toBeInTheDocument();
        expect(stickyBar).toHaveTextContent('No updates in a while');

        const staleWithdrawnApp = { ...staleApp, STATUS: 'Withdrawn' };
        rerender(<ApplicationDetailPage app={staleWithdrawnApp} onBack={mockOnBack} onUpdate={mockOnUpdate} />);
        expect(container.querySelector('.adp-ghosting-bar')).not.toBeInTheDocument();
    });

    it('renders custom backLabel when provided', () => {
        render(<ApplicationDetailPage app={mockApp} onBack={mockOnBack} onUpdate={mockOnUpdate} backLabel="Back to Dashboard" />);
        expect(screen.getByText('Back to Dashboard')).toBeInTheDocument();
    });

    it('preserves newlines in notes and sets rtl/ltr direction by majority language', () => {
        useApplicationHistory.mockReturnValue({
            history: [
                {
                    id: 'note-he',
                    event_type: 'Note',
                    event_date: '2026-06-01',
                    notes: 'HR: שיחה טובה\nשלב הבא ראיון טכני'
                },
                {
                    id: 'note-en',
                    event_type: 'Note',
                    event_date: '2026-06-02',
                    notes: 'Line one\nLine two with details'
                }
            ],
            isLoading: false,
            addNote: mockAddNote
        });

        render(<ApplicationDetailPage app={mockApp} onBack={mockOnBack} onUpdate={mockOnUpdate} />);

        fireEvent.click(screen.getByText('Activity Log'));

        const heNoteEl = screen.getByText(/HR: שיחה טובה/);
        expect(heNoteEl).toHaveAttribute('dir', 'rtl');
        expect(heNoteEl).toHaveStyle({ whiteSpace: 'pre-wrap', textAlign: 'right' });

        const enNoteEl = screen.getByText(/Line one/);
        expect(enNoteEl).toHaveAttribute('dir', 'ltr');
        expect(enNoteEl).toHaveStyle({ whiteSpace: 'pre-wrap', textAlign: 'left' });

        // Note input is a multiline textarea supporting newlines and dynamic dir
        const noteTextarea = screen.getByPlaceholderText('Add a note...');
        expect(noteTextarea.tagName).toBe('TEXTAREA');
        fireEvent.change(noteTextarea, { target: { value: 'שורה ראשונה\nשורה שנייה' } });
        expect(noteTextarea).toHaveAttribute('dir', 'rtl');

        fireEvent.click(screen.getByText('Add Note'));
        expect(mockAddNote).toHaveBeenCalledWith('שורה ראשונה\nשורה שנייה', '');
    });

    it('opens reject modal when selecting Rejected in the edit mode dropdown', () => {
        render(<ApplicationDetailPage app={mockApp} onBack={mockOnBack} onUpdate={mockOnUpdate} />);

        fireEvent.click(screen.getByRole('button', { name: /Update/i }));

        const statusSelect = screen.getByDisplayValue('Applied');
        fireEvent.change(statusSelect, { target: { value: 'Rejected' } });

        expect(screen.getByText('Reject Application: Google')).toBeInTheDocument();
    });

    it('shows View Insight button when linked insights exist and navigates to insights page', () => {
        const dispatchSpy = vi.spyOn(window, 'dispatchEvent');
        const { rerender } = render(<ApplicationDetailPage app={mockApp} onBack={mockOnBack} onUpdate={mockOnUpdate} />);
        expect(screen.queryByText(/View Insight/)).not.toBeInTheDocument();

        useInterviews.mockReturnValue({
            interviews: [{ id: 77, company: 'Google', application_id: 1 }]
        });
        rerender(<ApplicationDetailPage app={mockApp} onBack={mockOnBack} onUpdate={mockOnUpdate} />);

        const btn = screen.getByText('View Insight');
        expect(btn).toBeInTheDocument();
        fireEvent.click(btn);

        expect(dispatchSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                type: 'jobpilot:navigate',
                detail: { tab: 'interview', insightId: 77 }
            })
        );
        dispatchSpy.mockRestore();
    });

    it('renders linked interview insight history as Interview Insight Added without company as interviewer', () => {
        useApplicationHistory.mockReturnValue({
            history: [
                {
                    id: 'legacy-insight-evt',
                    event_type: 'Interview',
                    event_date: '2026-06-05',
                    notes: 'Interview insight added',
                    with_who: 'Google',
                    interview_id: 77,
                    interviews: { id: 77, company: 'Google', stage: 'Technical' }
                }
            ],
            isLoading: false,
            addNote: mockAddNote
        });

        render(<ApplicationDetailPage app={mockApp} onBack={mockOnBack} onUpdate={mockOnUpdate} />);

        fireEvent.click(screen.getByText('Activity Log'));

        expect(screen.getByText(/Interview Insight Added\s*-\s*Technical/)).toBeInTheDocument();
        expect(screen.queryByText(/Interviewer\(s\): Google/)).not.toBeInTheDocument();
        expect(screen.queryByText('Interview insight added')).not.toBeInTheDocument();
    });

    it('shows sticky rejection reason suggestion bar for non-automatic rejected apps without a reason and saves via modal', () => {
        localStorage.removeItem('dismissedRejectionReasonPrompts');
        const rejectedApp = {
            ...mockApp,
            id: 42,
            STATUS: 'Rejected',
            REJECTION_REASON: '',
            AUTOMATIC_REJECTION: false
        };

        render(<ApplicationDetailPage app={rejectedApp} onBack={mockOnBack} onUpdate={mockOnUpdate} />);

        expect(screen.getByText('Missing rejection reason')).toBeInTheDocument();

        // Open modal via Add Reason button
        fireEvent.click(screen.getByRole('button', { name: 'Add Reason' }));
        expect(screen.getByText('Rejection Reason: Google')).toBeInTheDocument();

        const textarea = screen.getByLabelText('Rejection Reason / Comments');
        fireEvent.change(textarea, { target: { value: 'Wanted more distributed systems experience' } });
        fireEvent.click(screen.getByRole('button', { name: 'Save Reason' }));

        expect(mockOnUpdate).toHaveBeenCalledWith(
            42,
            'Rejected',
            '',
            null,
            'Wanted more distributed systems experience',
            false
        );
    });

    it('hides rejection reason suggestion bar for automatic rejections, apps with a reason, or after dismiss', () => {
        localStorage.removeItem('dismissedRejectionReasonPrompts');

        const autoRejectedApp = { ...mockApp, id: 43, STATUS: 'Rejected', REJECTION_REASON: '', AUTOMATIC_REJECTION: true };
        const { rerender } = render(<ApplicationDetailPage app={autoRejectedApp} onBack={mockOnBack} onUpdate={mockOnUpdate} />);
        expect(screen.queryByText('Missing rejection reason')).not.toBeInTheDocument();

        const rejectedWithReason = { ...mockApp, id: 44, STATUS: 'Rejected', REJECTION_REASON: 'Role frozen', AUTOMATIC_REJECTION: false };
        rerender(<ApplicationDetailPage app={rejectedWithReason} onBack={mockOnBack} onUpdate={mockOnUpdate} />);
        expect(screen.queryByText('Missing rejection reason')).not.toBeInTheDocument();

        const nonAutoEmpty = { ...mockApp, id: 45, STATUS: 'Rejected', REJECTION_REASON: '', AUTOMATIC_REJECTION: false };
        rerender(<ApplicationDetailPage app={nonAutoEmpty} onBack={mockOnBack} onUpdate={mockOnUpdate} />);
        expect(screen.getByText('Missing rejection reason')).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
        expect(screen.queryByText('Missing rejection reason')).not.toBeInTheDocument();
        expect(JSON.parse(localStorage.getItem('dismissedRejectionReasonPrompts'))).toEqual({ 45: true });
    });

    it('displays LAST_STATUS_DATE in the Last Updated chip instead of stale DATE or note-only LAST_ACTIVITY_DATE', () => {
        useSettings.mockReturnValue({ settings: { timezone: 'Asia/Jerusalem' } });
        const rejectedApp = {
            ...mockApp,
            id: 50,
            COMPANY: 'IBI',
            STATUS: 'Rejected',
            DATE: '2026-11-08',
            APPLIED_DATE: '2026-11-01',
            LAST_STATUS_DATE: '2026-11-18',
            LAST_ACTIVITY_DATE: '2026-11-25',
            REJECTION_REASON: 'Not moving forward',
            AUTOMATIC_REJECTION: false
        };

        render(<ApplicationDetailPage app={rejectedApp} onBack={mockOnBack} onUpdate={mockOnUpdate} />);

        expect(screen.getByText('18/11/2026')).toBeInTheDocument();
        expect(screen.getByText('Applied 01/11/2026')).toBeInTheDocument();
    });

    it('lazy-fetches full description for archived rows with INFO_OMITTED and calls onHydrateInfo', async () => {
        const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
            data: { id: 77, info: 'Hydrated archived JD content' },
        });
        const onHydrateInfo = vi.fn();

        const slimArchivedApp = {
            ...mockApp,
            id: 77,
            STATUS: 'Rejected',
            INFO: '',
            INFO_OMITTED: true,
        };

        render(
            <ApplicationDetailPage
                app={slimArchivedApp}
                onBack={mockOnBack}
                onUpdate={mockOnUpdate}
                onHydrateInfo={onHydrateInfo}
            />
        );

        await waitFor(() => {
            expect(screen.getByText('Hydrated archived JD content')).toBeInTheDocument();
        });
        expect(getSpy).toHaveBeenCalledWith('/api/applications/77');
        expect(onHydrateInfo).toHaveBeenCalledWith(77, 'Hydrated archived JD content');
        getSpy.mockRestore();
    });

    it('animates Activity Log accordion open/close state via aria-expanded and is-open class', () => {
        const { container } = render(
            <ApplicationDetailPage app={mockApp} onBack={mockOnBack} onUpdate={mockOnUpdate} />
        );

        const toggleBtn = screen.getByRole('button', { name: /Activity Log/i });
        const collapseEl = container.querySelector('.adp-activity-collapse');

        expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');
        expect(collapseEl).not.toHaveClass('is-open');
        expect(collapseEl).toHaveAttribute('aria-hidden', 'true');

        fireEvent.click(toggleBtn);
        expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');
        expect(collapseEl).toHaveClass('is-open');
        expect(collapseEl).toHaveAttribute('aria-hidden', 'false');

        fireEvent.click(toggleBtn);
        expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');
        expect(collapseEl).not.toHaveClass('is-open');
    });

    it('submits optional note subject and displays Note subject in timeline headline without Interviewer label', () => {
        useApplicationHistory.mockReturnValue({
            history: [
                {
                    id: 'note-subject-1',
                    event_type: 'Note',
                    event_date: '2026-06-10',
                    notes: 'Expected salary 18000',
                    with_who: 'Application Form Answers',
                },
            ],
            isLoading: false,
            addNote: mockAddNote,
        });

        render(<ApplicationDetailPage app={mockApp} onBack={mockOnBack} onUpdate={mockOnUpdate} />);
        fireEvent.click(screen.getByRole('button', { name: /Activity Log/i }));

        expect(screen.getByText('Application Form Answers')).toBeInTheDocument();
        expect(screen.queryByText(/Interviewer\(s\): Application Form Answers/)).not.toBeInTheDocument();

        const subjectInput = screen.getByPlaceholderText('Subject or title (optional)');
        const noteInput = screen.getByPlaceholderText('Add a note...');
        fireEvent.change(subjectInput, { target: { value: 'HR Call — Dana' } });
        fireEvent.change(noteInput, { target: { value: 'Next step is tech screen' } });
        fireEvent.click(screen.getByRole('button', { name: 'Add Note' }));

        expect(mockAddNote).toHaveBeenCalledWith('Next step is tech screen', 'HR Call — Dana');
    });

    it('renders Application Progress stepper matching Activity Log (Screening + Assessment -> Withdrawn, remaining unreached)', () => {
        useApplicationHistory.mockReturnValue({
            history: [
                { id: 1, event_type: 'Application Added', new_status: 'Applied', event_date: '2026-12-01' },
                { id: 2, event_type: 'Status Change', old_status: 'Applied', new_status: 'Screening', event_date: '2026-12-03' },
                { id: 3, event_type: 'Status Change', old_status: 'Screening', new_status: 'Assessment', event_date: '2026-12-05' },
                { id: 4, event_type: 'Status Change', old_status: 'Assessment', new_status: 'Withdrawn', event_date: '2026-12-08' },
            ],
            isLoading: false,
            addNote: mockAddNote,
        });

        const withdrawnApp = { ...mockApp, STATUS: 'Withdrawn' };
        const { container } = render(
            <ApplicationDetailPage app={withdrawnApp} onBack={mockOnBack} onUpdate={mockOnUpdate} />
        );

        const stepEls = Array.from(container.querySelectorAll('.adp-step'));
        expect(stepEls.map((el) => `${el.getAttribute('data-step-key')}:${el.getAttribute('data-step-state')}`)).toEqual([
            'applied:done',
            'screening:done',
            'assessment:done',
            'withdrawn:withdrawn',
            'interviewing:unreached',
            'offer:unreached',
            'hired:unreached',
        ]);
    });

    it('marks skipped stages as bypassed when jumping directly from Applied to Interviewing', () => {
        useApplicationHistory.mockReturnValue({
            history: [
                { id: 1, event_type: 'Application Added', new_status: 'Applied', event_date: '2026-12-01' },
                { id: 2, event_type: 'Status Change', old_status: 'Applied', new_status: 'Interviewing', event_date: '2026-12-04' },
            ],
            isLoading: false,
            addNote: mockAddNote,
        });

        const interviewingApp = { ...mockApp, STATUS: 'Interviewing' };
        const { container } = render(
            <ApplicationDetailPage app={interviewingApp} onBack={mockOnBack} onUpdate={mockOnUpdate} />
        );

        const stepEls = Array.from(container.querySelectorAll('.adp-step'));
        expect(stepEls.map((el) => `${el.getAttribute('data-step-key')}:${el.getAttribute('data-step-state')}`)).toEqual([
            'applied:done',
            'screening:bypassed',
            'assessment:bypassed',
            'interviewing:active',
            'offer:future',
            'hired:future',
        ]);
    });

    it('renders chronological out-of-order steps and Interviewing sub-stage trail with legacy stage fallback', () => {
        useApplicationHistory.mockReturnValue({
            history: [
                { id: 1, event_type: 'Application Added', new_status: 'Applied', event_date: '2026-12-01' },
                { id: 2, event_type: 'Status & Stage Change', old_status: 'Applied', new_status: 'Interviewing', new_stage: 'HR Interview', event_date: '2026-12-03' },
                { id: 3, event_type: 'Stage Change', old_stage: 'HR Interview', new_stage: 'Technical Interview', event_date: '2026-12-05' },
                { id: 4, event_type: 'Status Change', old_status: 'Interviewing', new_status: 'Assessment', event_date: '2026-12-07' },
            ],
            isLoading: false,
            addNote: mockAddNote,
        });

        const outOfOrderApp = { ...mockApp, STATUS: 'Assessment', STAGE: '' };
        const { container, rerender } = render(
            <ApplicationDetailPage app={outOfOrderApp} onBack={mockOnBack} onUpdate={mockOnUpdate} />
        );

        const stepEls = Array.from(container.querySelectorAll('.adp-step'));
        expect(stepEls.map((el) => `${el.getAttribute('data-step-key')}:${el.getAttribute('data-step-state')}`)).toEqual([
            'applied:done',
            'interviewing:done',
            'assessment:active',
            'offer:future',
            'hired:future',
        ]);
        expect(screen.getByTestId('adp-interview-stages-sub')).toHaveTextContent('Technical Interview +1');
        expect(container.querySelector('[data-step-key="interviewing"]')).toHaveAttribute(
            'title',
            expect.stringContaining('HR Interview → Technical Interview')
        );

        // Verify legacy 'Recruiter / HR Screen' stage remains selectable in Edit mode alongside 'HR Interview'
        const legacyStageApp = { ...mockApp, STATUS: 'Interviewing', STAGE: 'Recruiter / HR Screen' };
        rerender(<ApplicationDetailPage app={legacyStageApp} onBack={mockOnBack} onUpdate={mockOnUpdate} />);
        fireEvent.click(screen.getByRole('button', { name: /Update/i }));
        expect(screen.getByDisplayValue('Recruiter / HR Screen')).toBeInTheDocument();
        expect(screen.getByRole('option', { name: 'HR Interview' })).toBeInTheDocument();
    });

    it('displays Dashboard-scheduled interview count badge and chronological popover breakdown on Interviewing step', () => {
        useApplicationHistory.mockReturnValue({
            history: [
                { id: 1, event_type: 'Application Added', new_status: 'Applied', event_date: '2026-07-10' },
                { id: 2, event_type: 'Status & Stage Change', old_status: 'Applied', new_status: 'Interviewing', new_stage: 'Technical Interview', event_date: '2026-08-12' },
                { id: 3, event_type: 'Status Change', old_status: 'Interviewing', new_status: 'Rejected', event_date: '2026-09-09' },
            ],
            isLoading: false,
            addNote: mockAddNote,
        });
        useEvents.mockReturnValue({
            events: [
                { id: 10, application_id: 1, type: 'interview', title: 'Technical Interview', date: '2026-08-23T10:00:00Z' },
                { id: 11, application_id: 1, type: 'interview', title: 'Frontal Tech Interview', date: '2026-08-25T10:00:00Z' },
                { id: 12, application_id: 1, type: 'interview', title: 'Zoom tech interview', date: '2026-09-02T11:00:00Z' },
            ],
        });

        const rejectedApp = { ...mockApp, id: 1, STATUS: 'Rejected', STAGE: 'Technical Interview' };
        render(<ApplicationDetailPage app={rejectedApp} onBack={mockOnBack} onUpdate={mockOnUpdate} />);

        expect(screen.getByTestId('adp-interview-count-badge')).toHaveTextContent('3');
        expect(screen.getByTestId('adp-interview-stages-sub')).toHaveTextContent('3 interviews');
        const popover = screen.getByTestId('adp-interview-popover');
        expect(popover).toHaveTextContent('Interviews (3)');
        expect(popover).toHaveTextContent('Frontal Tech Interview');
        expect(popover).toHaveTextContent('Zoom tech interview');
    });

    it('allows canceling a linked interview event from Activity Log and optionally marking app Ignored', async () => {
        const mockUpdateEvent = vi.fn().mockResolvedValue({ id: 55, status: 'canceled' });
        useEvents.mockReturnValue({
            events: [
                { id: 55, application_id: 1, type: 'interview', title: 'Intro Call', company: 'Google', date: '2026-11-22T10:00:00Z', status: 'scheduled' },
            ],
            updateEvent: mockUpdateEvent,
        });

        render(<ApplicationDetailPage app={{ ...mockApp, id: 1, STATUS: 'Screening' }} onBack={mockOnBack} onUpdate={mockOnUpdate} />);

        fireEvent.click(screen.getByRole('button', { name: /Activity Log/i }));
        fireEvent.click(screen.getByRole('button', { name: /^Cancel$/i }));

        expect(screen.getByRole('dialog', { name: 'Cancel Interview' })).toBeInTheDocument();
        fireEvent.change(screen.getByLabelText(/Reason/i), { target: { value: 'Company canceled and ghosted' } });
        fireEvent.click(screen.getByLabelText(/Mark as Ignored/i));
        fireEvent.click(screen.getByRole('button', { name: 'Cancel Interview' }));

        await waitFor(() => {
            expect(mockUpdateEvent).toHaveBeenCalledWith(55, {
                status: 'canceled',
                cancelReason: 'Company canceled and ghosted',
            });
        });
        expect(mockOnUpdate).toHaveBeenCalledWith(1, 'Ignored', '', expect.any(String));
    });

    it('deletes application after confirmation and navigates back', async () => {
        const mockOnDelete = vi.fn().mockResolvedValue('1');
        const mockConfirm = vi.fn().mockResolvedValue(true);
        useConfirm.mockReturnValue(mockConfirm);

        render(
            <ApplicationDetailPage
                app={mockApp}
                onBack={mockOnBack}
                onUpdate={mockOnUpdate}
                onDelete={mockOnDelete}
            />
        );

        fireEvent.click(screen.getByRole('button', { name: /Delete/i }));

        await waitFor(() => {
            expect(mockConfirm).toHaveBeenCalled();
            expect(mockOnDelete).toHaveBeenCalledWith('1');
            expect(mockOnBack).toHaveBeenCalled();
        });
    });

    it('does not delete application when confirmation is cancelled', async () => {
        const mockOnDelete = vi.fn();
        const mockConfirm = vi.fn().mockResolvedValue(false);
        useConfirm.mockReturnValue(mockConfirm);

        render(
            <ApplicationDetailPage
                app={mockApp}
                onBack={mockOnBack}
                onUpdate={mockOnUpdate}
                onDelete={mockOnDelete}
            />
        );

        fireEvent.click(screen.getByRole('button', { name: /Delete/i }));

        await waitFor(() => {
            expect(mockConfirm).toHaveBeenCalled();
        });
        expect(mockOnDelete).not.toHaveBeenCalled();
        expect(mockOnBack).not.toHaveBeenCalled();
    });

    it('opens Edit Details modal, validates inputs, and submits updated metadata and job description', async () => {
        const mockOnUpdateDetails = vi.fn().mockResolvedValue({
            id: '1',
            company: 'Alphabet',
            role_id: 'Staff Frontend',
            location: 'Tel Aviv',
            link: 'https://careers.google.com/jobs/123',
            referal: 'Jane Smith',
            cv_file: 'Master_CV.pdf',
            info: 'Lead frontend architecture and React systems.',
        });

        render(
            <ApplicationDetailPage
                app={mockApp}
                onBack={mockOnBack}
                onUpdate={mockOnUpdate}
                onUpdateDetails={mockOnUpdateDetails}
            />
        );

        fireEvent.click(screen.getByRole('button', { name: /Edit Details/i }));
        expect(screen.getByRole('dialog', { name: 'Edit Application Details' })).toBeInTheDocument();

        // Validation: clearing company blocks submit
        fireEvent.change(screen.getByLabelText('Company *'), { target: { value: '' } });
        fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
        expect(mockOnUpdateDetails).not.toHaveBeenCalled();
        expect(screen.getByRole('alert')).toBeInTheDocument();

        // Fill valid fields and submit
        fireEvent.change(screen.getByLabelText('Company *'), { target: { value: 'Alphabet' } });
        fireEvent.change(screen.getByLabelText('Role ID / Title *'), { target: { value: 'Staff Frontend' } });
        fireEvent.change(screen.getByLabelText(/Location/i), { target: { value: 'Tel Aviv' } });
        fireEvent.change(screen.getByLabelText(/Job Link/i), { target: { value: 'https://careers.google.com/jobs/123' } });
        fireEvent.change(screen.getByLabelText(/Referral Name/i), { target: { value: 'Jane Smith' } });
        fireEvent.change(screen.getByLabelText(/CV File Applied/i), { target: { value: 'Master_CV.pdf' } });
        fireEvent.change(screen.getByLabelText(/^Description/i), {
            target: { value: 'Lead frontend architecture and React systems.' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

        await waitFor(() => {
            expect(mockOnUpdateDetails).toHaveBeenCalledWith('1', {
                company: 'Alphabet',
                role_id: 'Staff Frontend',
                location: 'Tel Aviv',
                link: 'https://careers.google.com/jobs/123',
                referal: 'Jane Smith',
                cv_file: 'Master_CV.pdf',
                info: 'Lead frontend architecture and React systems.',
            });
        });
        expect(screen.queryByRole('dialog', { name: 'Edit Application Details' })).not.toBeInTheDocument();
    });

    it('opens Edit Details modal from Add Description button when description is empty', () => {
        const mockOnUpdateDetails = vi.fn();
        render(
            <ApplicationDetailPage
                app={{ ...mockApp, INFO: '' }}
                onBack={mockOnBack}
                onUpdate={mockOnUpdate}
                onUpdateDetails={mockOnUpdateDetails}
            />
        );

        fireEvent.click(screen.getByRole('button', { name: /Add Description/i }));
        expect(screen.getByRole('dialog', { name: 'Edit Application Details' })).toBeInTheDocument();
    });

    it('renders Re-analyze button on scored app and Run Role-Fit button on unscored app with JD', () => {
        const mockReanalyze = vi.fn();

        const { rerender } = render(
            <ApplicationDetailPage
                app={{ ...mockApp, fit_score_deterministic: 72, INFO: 'Senior React engineer role.' }}
                onBack={mockOnBack}
                onUpdate={mockOnUpdate}
                onReanalyzeFit={mockReanalyze}
            />
        );

        const reanalyzeBtn = screen.getByRole('button', { name: /Re-run Role-Fit analysis/i });
        fireEvent.click(reanalyzeBtn);
        expect(mockReanalyze).toHaveBeenCalledWith('1');

        mockReanalyze.mockClear();
        rerender(
            <ApplicationDetailPage
                app={{ ...mockApp, fit_score_deterministic: null, INFO: 'Senior React engineer role.' }}
                onBack={mockOnBack}
                onUpdate={mockOnUpdate}
                onReanalyzeFit={mockReanalyze}
            />
        );

        const runBtn = screen.getByRole('button', { name: /Run Role-Fit/i });
        fireEvent.click(runBtn);
        expect(mockReanalyze).toHaveBeenCalledWith('1');
    });

    it('renders top nav action buttons left-to-right as Delete, Edit Details, Company Intel, View Insight, View Job Posting for Israel timezone users', () => {
        useSettings.mockReturnValue({ settings: { timezone: 'Asia/Jerusalem' } });
        useInterviews.mockReturnValue({
            interviews: [{ id: 7, application_id: 1, date: '2026-06-01' }],
        });

        const { container } = render(
            <ApplicationDetailPage
                app={{ ...mockApp, id: 1 }}
                onBack={mockOnBack}
                onUpdate={mockOnUpdate}
                onUpdateDetails={vi.fn()}
                onDelete={vi.fn()}
            />
        );

        const labels = Array.from(container.querySelectorAll('.adp-nav__actions > *')).map((el) =>
            el.textContent.trim()
        );
        expect(labels).toEqual(['Delete', 'Edit Details', 'Company Intel', 'View Insight', 'View Job Posting']);

        expect(screen.getByRole('button', { name: 'Company Intel' })).toHaveAttribute('data-short-label', 'Intel');
        expect(screen.getByRole('button', { name: 'View Insight' })).toHaveAttribute('data-short-label', 'Insight');
        expect(screen.getByRole('link', { name: 'View Job Posting' })).toHaveAttribute('data-short-label', 'Job');

        const navSpy = vi.fn();
        window.addEventListener('jobpilot:navigate', navSpy);
        try {
            fireEvent.click(screen.getByRole('button', { name: 'Company Intel' }));
            expect(navSpy).toHaveBeenCalledTimes(1);
            expect(navSpy.mock.calls[0][0].detail).toEqual({
                tab: 'recon',
                reconDraft: {
                    appId: 1,
                    company: mockApp.COMPANY,
                    role: mockApp.ROLE_ID,
                },
            });
        } finally {
            window.removeEventListener('jobpilot:navigate', navSpy);
        }
    });

    it('hides the Company Intel shortcut button for non-Israel timezone users', () => {
        useSettings.mockReturnValue({ settings: { timezone: 'America/New_York' } });
        useInterviews.mockReturnValue({
            interviews: [{ id: 7, application_id: 1, date: '2026-06-01' }],
        });

        const { container } = render(
            <ApplicationDetailPage
                app={{ ...mockApp, id: 1 }}
                onBack={mockOnBack}
                onUpdate={mockOnUpdate}
                onUpdateDetails={vi.fn()}
                onDelete={vi.fn()}
            />
        );

        const labels = Array.from(container.querySelectorAll('.adp-nav__actions > *')).map((el) =>
            el.textContent.trim()
        );
        expect(labels).toEqual(['Delete', 'Edit Details', 'View Insight', 'View Job Posting']);
        expect(screen.queryByRole('button', { name: 'Company Intel' })).toBeNull();
    });

    it('renders distinct icons for Edit Details vs Update status and uses modal--wide in Edit Application modal', () => {
        render(
            <ApplicationDetailPage
                app={mockApp}
                onBack={mockOnBack}
                onUpdate={mockOnUpdate}
                onUpdateDetails={vi.fn()}
            />
        );

        const editDetailsBtn = screen.getByRole('button', { name: /Edit Details/i });
        const updateStatusBtn = screen.getByRole('button', { name: /Update/i });

        const editSvgHtml = editDetailsBtn.querySelector('svg')?.innerHTML;
        const updateSvgHtml = updateStatusBtn.querySelector('svg')?.innerHTML;
        expect(editSvgHtml).toBeTruthy();
        expect(updateSvgHtml).toBeTruthy();
        expect(updateSvgHtml).not.toBe(editSvgHtml);

        fireEvent.click(editDetailsBtn);
        const dialog = screen.getByRole('dialog', { name: 'Edit Application Details' });
        expect(dialog).toHaveClass('modal--wide');
        expect(screen.getByRole('button', { name: 'Fetch' })).toBeInTheDocument();
    });

    it('renders persistent sticky header with nav + hero and scrollable body below with mobile-ready icon labels', () => {
        const { container } = render(
            <ApplicationDetailPage
                app={mockApp}
                onBack={mockOnBack}
                onUpdate={mockOnUpdate}
                onUpdateDetails={vi.fn()}
                onDelete={vi.fn()}
            />
        );

        const stickyHeader = container.querySelector('.adp-sticky-header');
        const scrollBody = container.querySelector('.adp-scroll-body');
        expect(stickyHeader).toBeInTheDocument();
        expect(scrollBody).toBeInTheDocument();

        expect(stickyHeader.querySelector('.adp-nav')).toBeInTheDocument();
        expect(stickyHeader.querySelector('.adp-hero')).toBeInTheDocument();
        expect(scrollBody.querySelector('.adp-stepper-card')).toBeInTheDocument();
        expect(scrollBody.querySelector('.adp-notes-card')).toBeInTheDocument();

        const deleteBtn = screen.getByRole('button', { name: /^Delete$/i });
        const editBtn = screen.getByRole('button', { name: /^Edit Details$/i });
        const jobLink = screen.getByRole('link', { name: /^View Job Posting$/i });
        expect(deleteBtn.querySelector('.adp-btn-text')).toHaveTextContent('Delete');
        expect(editBtn.querySelector('.adp-btn-text')).toHaveTextContent('Edit Details');
        expect(jobLink.querySelector('.adp-btn-text')).toHaveTextContent('View Job Posting');
        expect(jobLink).toHaveAttribute('data-short-label', 'Job');
    });
});
