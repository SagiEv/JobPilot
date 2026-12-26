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
        expect(screen.getByRole('status', { name: 'Loading contact summary' })).toBeInTheDocument();
        expect(screen.getByRole('status', { name: 'Loading network' })).toBeInTheDocument();
        expect(screen.queryByText('No contacts in your network yet')).not.toBeInTheDocument();
    });

    it('shows visible validation error and red border when submitting spaces-only name', () => {
        render(<NetworkPage />);

        fireEvent.click(screen.getByRole('button', { name: /\+ Add\s*Contact/i }));
        const nameInput = screen.getByPlaceholderText('Full name');
        fireEvent.change(nameInput, { target: { value: '          ' } });

        const submitBtn = screen.getByRole('button', { name: /^Add Contact$/i });
        expect(submitBtn).not.toBeDisabled();
        fireEvent.click(submitBtn);

        expect(screen.getByRole('alert')).toHaveTextContent(/cannot be blank or spaces only/i);
        expect(nameInput).toHaveAttribute('aria-invalid', 'true');
        expect(mockAddContact).not.toHaveBeenCalled();
    });

    it('detects duplicate contact names and lets user Cancel, Create New, or Update Existing', async () => {
        mockAddContact.mockResolvedValue({ id: 99, name: 'Oren Savich' });
        mockUpdateContact.mockResolvedValue({ id: 1, name: 'Oren Savich' });

        render(<NetworkPage />);

        fireEvent.click(screen.getByRole('button', { name: /\+ Add\s*Contact/i }));
        const nameInput = screen.getByPlaceholderText('Full name');
        const companyInput = screen.getByPlaceholderText('Company');

        // Live amber notice while typing an existing contact's name (case-insensitive)
        fireEvent.change(nameInput, { target: { value: '  oren savich ' } });
        expect(screen.getByTestId('duplicate-contact-notice')).toHaveTextContent(/Oren Savich.*already exists/i);

        // Fill only Company (leave email/phone blank to verify non-destructive merge)
        fireEvent.change(companyInput, { target: { value: 'Wix' } });

        // Submit opens the resolution dialog instead of silently creating a duplicate
        fireEvent.click(screen.getByRole('button', { name: /^Add Contact$/i }));
        expect(screen.getByRole('dialog', { name: 'Contact Already Exists' })).toBeInTheDocument();
        expect(mockAddContact).not.toHaveBeenCalled();

        // 1) Cancel returns to the Add Contact form with typed values intact
        const dialog = screen.getByRole('dialog', { name: 'Contact Already Exists' });
        const cancelInDialog = Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent === 'Cancel');
        fireEvent.click(cancelInDialog);
        expect(screen.queryByRole('dialog', { name: 'Contact Already Exists' })).not.toBeInTheDocument();
        expect(screen.getByPlaceholderText('Company')).toHaveValue('Wix');

        // 2) Create New passes allowDuplicate: true
        fireEvent.click(screen.getByRole('button', { name: /^Add Contact$/i }));
        fireEvent.click(screen.getByRole('button', { name: 'Create New' }));
        await vi.waitFor(() => {
            expect(mockAddContact).toHaveBeenCalledWith(expect.objectContaining({
                name: 'oren savich',
                company: 'Wix',
                allowDuplicate: true,
            }));
        });

        // 3) Update Existing smart-merges new Company while preserving untouched email/phone/linkedin/link
        fireEvent.click(screen.getByRole('button', { name: /\+ Add\s*Contact/i }));
        fireEvent.change(screen.getByPlaceholderText('Full name'), { target: { value: 'Oren Savich' } });
        fireEvent.change(screen.getByPlaceholderText('Company'), { target: { value: 'Wix' } });
        fireEvent.click(screen.getByRole('button', { name: /^Add Contact$/i }));
        fireEvent.click(screen.getByRole('button', { name: 'Update Existing' }));

        await vi.waitFor(() => {
            expect(mockUpdateContact).toHaveBeenCalledWith(1, expect.objectContaining({
                name: 'Oren Savich',
                company: 'Wix',
                email: 'orensavich@gmail.com',
                phone: '0509112342',
                linkedin: 'https://linkedin.com/in/oren',
                link: 'https://jfrog.com/careers',
            }));
        });
    });

    it('auto-opens Add Contact modal when navigated with initialOpenNewModal', async () => {
        const onConsumed = vi.fn();
        render(<NetworkPage initialOpenNewModal onInitialOpenNewModalConsumed={onConsumed} />);

        expect(screen.getByRole('heading', { name: 'Add Contact' })).toBeInTheDocument();
        await vi.waitFor(() => {
            expect(onConsumed).toHaveBeenCalled();
        });
    });

    it('renders Import button label without CSV / VCF suffix', () => {
        render(<NetworkPage />);
        const importLabel = document.querySelector('[data-tour="network-import-btn"]');
        expect(importLabel).toBeInTheDocument();
        expect(importLabel.textContent.trim()).toBe('Import');
    });
});
