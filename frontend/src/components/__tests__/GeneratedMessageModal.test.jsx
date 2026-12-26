import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import GeneratedMessageModal from '../GeneratedMessageModal';

describe('GeneratedMessageModal', () => {
    const sampleMessages = [
        {
            id: 'm1',
            createdAt: new Date().toISOString(),
            purpose: 'referral',
            language: 'En',
            label: 'Maya Cohen',
            recipientName: 'Maya Cohen',
            recipientEmail: 'maya@wix.com',
            jobLink: 'https://wix.com/jobs/1',
            provider: 'groq',
            message: 'Subject: Referral at Wix\n\nHi Maya, would love to connect!',
        },
        {
            id: 'm2',
            createdAt: new Date().toISOString(),
            purpose: 'application',
            language: 'He',
            label: 'SafeBreach',
            recipientName: '',
            recipientEmail: '',
            jobLink: '',
            provider: 'gemini',
            message: 'היי, אשמח להגיש מועמדות למשרה.',
        },
    ];

    it('renders cached messages strip, switches active message, edits body, and copies text', async () => {
        const onSelectId = vi.fn();
        const onUpdateMessage = vi.fn();
        const onClearHistory = vi.fn();
        const onClose = vi.fn();
        const onCopied = vi.fn();
        const writeText = vi.fn().mockResolvedValue(undefined);
        Object.assign(navigator, { clipboard: { writeText } });

        render(
            <GeneratedMessageModal
                isOpen
                onClose={onClose}
                messages={sampleMessages}
                activeId="m1"
                onSelectId={onSelectId}
                onUpdateMessage={onUpdateMessage}
                onClearHistory={onClearHistory}
                onCopied={onCopied}
            />
        );

        expect(screen.getByText('Recent (2/5):')).toBeInTheDocument();
        const textarea = screen.getByLabelText('Generated message content');
        expect(textarea).toHaveValue('Subject: Referral at Wix\n\nHi Maya, would love to connect!');

        // Switch to 2nd cached message
        fireEvent.click(screen.getByRole('tab', { name: /SafeBreach/i }));
        expect(onSelectId).toHaveBeenCalledWith('m2');

        // Edit body
        fireEvent.change(textarea, { target: { value: 'Edited message' } });
        expect(onUpdateMessage).toHaveBeenCalledWith('m1', 'Edited message');

        // Copy message
        fireEvent.click(screen.getByRole('button', { name: 'Copy Message' }));
        expect(writeText).toHaveBeenCalledWith('Subject: Referral at Wix\n\nHi Maya, would love to connect!');

        // Clear history
        fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
        expect(onClearHistory).toHaveBeenCalledTimes(1);
    });

    it('sanitizes broken "{" cached chip labels into readable Subject labels', () => {
        render(
            <GeneratedMessageModal
                isOpen
                onClose={vi.fn()}
                messages={[
                    {
                        id: 'broken-1',
                        createdAt: new Date().toISOString(),
                        purpose: 'referral',
                        language: 'En',
                        label: '{',
                        recipientName: '',
                        recipientEmail: '',
                        jobLink: '',
                        provider: 'groq',
                        message: 'Subject: Referral Request for Senior Systems Analyst\n\nHello!',
                    },
                ]}
                activeId="broken-1"
                onSelectId={vi.fn()}
                onUpdateMessage={vi.fn()}
                onClearHistory={vi.fn()}
            />
        );

        expect(screen.getByRole('tab', { name: /Senior Systems Analyst/i })).toBeInTheDocument();
        expect(screen.queryByRole('tab', { name: /1\.\s*\{/ })).not.toBeInTheDocument();
    });
});
