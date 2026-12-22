import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import NetworkPage from '../NetworkPage';
import { useContacts } from '../../hooks/useContacts';
import { useConfirm } from '../../components/ConfirmProvider';

vi.mock('../../hooks/useContacts', () => ({ useContacts: vi.fn() }));
vi.mock('../../components/ConfirmProvider', () => ({ useConfirm: vi.fn() }));
vi.mock('../../components/NetworkGraph', () => ({
    default: ({ contacts }) => <div data-testid="network-graph">Graph ({contacts.length})</div>
}));

const mockContacts = [
    {
        id: 1,
        name: 'Oren Savich',
        company: 'JFrog',
        relation: 'Friend',
        email: 'orensavich@gmail.com',
        phone: '0509112342',
        linkedin: 'https://linkedin.com/in/oren',
        link: 'https://jfrog.com/careers'
    },
    {
        id: 2,
        name: "Tomer (Orit's Son)",
        company: 'Microsoft',
        relation: 'Friend of family',
        connected_by: 'Mom'
    },
    {
        id: 3,
        name: "Segev Miron's Brother",
        company: 'Google',
        relation: 'MILUIM'
    }
];

describe('NetworkPage', () => {
    const mockAddContact = vi.fn();
    const mockUpdateContact = vi.fn();
    const mockDeleteContact = vi.fn();

    beforeEach(() => {
        vi.clearAllMocks();
        useConfirm.mockReturnValue(vi.fn().mockResolvedValue(true));
        useContacts.mockReturnValue({
            contacts: mockContacts,
            loading: false,
            isUploadingCsv: false,
            handleCSVUpload: vi.fn(),
            addContact: mockAddContact,
            updateContact: mockUpdateContact,
            deleteContact: mockDeleteContact
        });
    });

    it('renders contacts with clean initials, clickable tel/mailto/LinkedIn chips, and company summary', () => {
        const { container } = render(<NetworkPage />);

        expect(screen.getByText('Oren Savich')).toBeInTheDocument();
        expect(screen.getByText("Tomer (Orit's Son)")).toBeInTheDocument();

        // Clean initials skip leading parenthesis ("Tomer (Orit's Son)" -> "TO", not "T(")
        const avatars = Array.from(container.querySelectorAll('.net-avatar')).map(el => el.textContent);
        expect(avatars).toEqual(['OS', 'TO', 'SM']);

        // Clickable mailto, tel, LinkedIn, and careers links
        expect(screen.getByRole('link', { name: 'orensavich@gmail.com' })).toHaveAttribute('href', 'mailto:orensavich@gmail.com');
        expect(screen.getByRole('link', { name: '0509112342' })).toHaveAttribute('href', 'tel:0509112342');
        expect(screen.getByRole('link', { name: 'LinkedIn' })).toHaveAttribute('href', 'https://linkedin.com/in/oren');
        expect(screen.getByRole('link', { name: 'JFrog' })).toHaveAttribute('href', 'https://jfrog.com/careers');
    });

    it('dynamically includes custom relations (e.g. MILUIM) in filter dropdown and supports reset', () => {
        render(<NetworkPage />);

        const relationSelect = screen.getByLabelText('Filter by relation');
        expect(screen.getByRole('option', { name: 'MILUIM' })).toBeInTheDocument();

        fireEvent.change(relationSelect, { target: { value: 'MILUIM' } });
        expect(screen.getByText("Segev Miron's Brother")).toBeInTheDocument();
        expect(screen.queryByText('Oren Savich')).not.toBeInTheDocument();
        expect(screen.getByText('Showing 1 of 3')).toBeInTheDocument();

        fireEvent.click(screen.getByText('Reset'));
        expect(screen.getByText('Oren Savich')).toBeInTheDocument();
    });

    it('switches cleanly between Grid and Map views', () => {
        render(<NetworkPage />);

        expect(screen.queryByTestId('network-graph')).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Map' }));
        expect(screen.getByTestId('network-graph')).toHaveTextContent('Graph (3)');

        fireEvent.click(screen.getByRole('button', { name: 'Grid' }));
        expect(screen.getByText('Oren Savich')).toBeInTheDocument();
    });

    it('opens Edit modal and triggers Delete with confirmation via icon actions', async () => {
        render(<NetworkPage />);

        fireEvent.click(screen.getByLabelText('Edit Oren Savich'));
        expect(screen.getByText('Edit Contact')).toBeInTheDocument();
        expect(screen.getByPlaceholderText('Full name')).toHaveValue('Oren Savich');
        fireEvent.click(screen.getByText('Cancel'));

        fireEvent.click(screen.getByLabelText('Delete Oren Savich'));
        await vi.waitFor(() => {
            expect(mockDeleteContact).toHaveBeenCalledWith(1);
        });
    });

    it('renders page shell and inline loaders while contacts are loading', () => {
        useContacts.mockReturnValue({
            contacts: [],
            loading: true,
            isUploadingCsv: false,
            handleCSVUpload: vi.fn(),
            addContact: mockAddContact,
            updateContact: mockUpdateContact,
            deleteContact: mockDeleteContact
        });

        render(<NetworkPage />);

        expect(screen.getByText('Network Edge')).toBeInTheDocument();
        expect(screen.getByLabelText('Search contacts')).toBeInTheDocument();
        expect(screen.getByRole('status', { name: 'Loading network counts' })).toBeInTheDocument();
        expect(screen.getByRole('status', { name: 'Loading network' })).toBeInTheDocument();
        expect(screen.queryByText('No contacts in your network yet')).not.toBeInTheDocument();
    });
});
