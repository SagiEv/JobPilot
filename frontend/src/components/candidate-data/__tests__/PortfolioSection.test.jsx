import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import PortfolioSection from '../PortfolioSection';
import { useConfirm } from '../../ConfirmProvider';

vi.mock('../../ConfirmProvider', () => ({ useConfirm: vi.fn() }));

describe('PortfolioSection Add Project modal', () => {
    it('renders placeholders, explicit required/optional labels, validates empty/bad inputs, and submits valid data', () => {
        useConfirm.mockReturnValue(vi.fn());
        const addProject = vi.fn();

        render(
            <PortfolioSection
                projects={[]}
                loading={false}
                addProject={addProject}
                updateProject={vi.fn()}
                deleteProject={vi.fn()}
            />
        );

        fireEvent.click(screen.getByRole('button', { name: '+ Add Project' }));

        const nameInput = screen.getByPlaceholderText(/JobPilot/i);
        const techInput = screen.getByPlaceholderText(/React, Node\.js/i);
        const linkInput = screen.getByPlaceholderText(/github\.com\/username\/project/i);
        const summaryInput = screen.getByPlaceholderText(/Built REST APIs/i);

        expect(screen.getByText('Project Name *')).toBeInTheDocument();
        expect(screen.getByText('Tech Stack *')).toBeInTheDocument();
        expect(screen.getByText('(optional)')).toBeInTheDocument();
        expect(screen.getByText('Summary — Bullet per line *')).toBeInTheDocument();

        // Rejects empty/invalid submit
        fireEvent.click(screen.getByRole('button', { name: 'Save Project' }));
        expect(addProject).not.toHaveBeenCalled();
        expect(screen.getByText(/Project Name is required/i)).toBeInTheDocument();

        // Fill valid fields and submit
        fireEvent.change(nameInput, { target: { value: '  JobPilot  ' } });
        fireEvent.change(techInput, { target: { value: 'React, Node.js' } });
        fireEvent.change(linkInput, { target: { value: 'github.com/sagi/jobpilot' } });
        fireEvent.change(summaryInput, { target: { value: 'Built automated CV tailoring workflow' } });

        fireEvent.click(screen.getByRole('button', { name: 'Save Project' }));
        expect(addProject).toHaveBeenCalledWith({
            name: 'JobPilot',
            tech: 'React, Node.js',
            link: 'github.com/sagi/jobpilot',
            summary: 'Built automated CV tailoring workflow',
        });
    });
});
