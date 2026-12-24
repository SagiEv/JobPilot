import { useConfirm } from '../components/ConfirmProvider';
import { useToast } from '../components/ToastProvider';
import React, { useState, useMemo, useEffect } from 'react';
import { useContacts } from '../hooks/useContacts';
import InlineSpinner from '../components/InlineSpinner';
import ModalPortal from '../components/ModalPortal';
import NetworkGraph from '../components/NetworkGraph';
import EmptyStateGuide from '../components/onboarding/EmptyStateGuide';
import { UsersIcon } from '../components/Icons';
import {
    validateEntityName,
    validateOptionalEmail,
    validateOptionalPhone,
    validateOptionalUrl,
    extractApiValidationError,
} from '../utils/inputValidation';
import '../styles/network-page.css';

const DEFAULT_RELATIONS = [
    'Colleague',
    'Friend',
    'Recruiter',
    'Friend of a friend',
    'Friend of family'
];

const EMPTY_CONTACT = {
    name: '',
    company: '',
    phone: '',
    email: '',
    linkedin: '',
    link: '',
    relation: 'Colleague',
    connected_by: ''
};

const normalizeContactName = (name = '') =>
    String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();

const getCleanInitials = (name = '') => {
    const words = String(name)
        .trim()
        .split(/\s+/)
        .map(w => w.replace(/^[^\p{L}\p{N}]+/u, ''))
        .filter(Boolean);
    if (words.length === 0) return '?';
    if (words.length === 1) return words[0][0].toUpperCase();
    return (words[0][0] + words[1][0]).toUpperCase();
};

const getAvatarHue = (seed = '') => {
    const str = String(seed || 'network');
    let hash = 0;
    for (let i = 0; i < str.length; i += 1) {
        hash = str.charCodeAt(i) + ((hash << 5) - hash);
    }
    return Math.abs(hash) % 360;
};

const getRelationVariant = (relation = '') => {
    const r = relation.toLowerCase().trim();
    if (r === 'colleague') return 'colleague';
    if (r === 'friend') return 'friend';
    if (r === 'recruiter') return 'recruiter';
    if (r === 'friend of family') return 'family';
    if (r === 'friend of a friend') return 'extended';
    return 'custom';
};

const NetworkPage = ({ initialOpenNewModal = false, onInitialOpenNewModalConsumed } = {}) => {
    const confirm = useConfirm();
    const { addToast } = useToast() || {};
    const { contacts, loading, isUploadingCsv, handleCSVUpload, addContact, updateContact, deleteContact } = useContacts();

    const [showModal, setShowModal] = useState(Boolean(initialOpenNewModal));
    const [prevInitialOpenNew, setPrevInitialOpenNew] = useState(Boolean(initialOpenNewModal));
    const [editingId, setEditingId] = useState(null);

    if (Boolean(initialOpenNewModal) !== prevInitialOpenNew) {
        setPrevInitialOpenNew(Boolean(initialOpenNewModal));
        if (initialOpenNewModal) {
            setEditingId(null);
            setShowModal(true);
        }
    }

    useEffect(() => {
        if (initialOpenNewModal) {
            onInitialOpenNewModalConsumed?.();
        }
    }, [initialOpenNewModal, onInitialOpenNewModalConsumed]);
    const [showMap, setShowMap] = useState(false);
    const [selectedContact, setSelectedContact] = useState(null);
    const [newContact, setNewContact] = useState(EMPTY_CONTACT);
    const [contactErrors, setContactErrors] = useState({});
    const [isSavingContact, setIsSavingContact] = useState(false);
    const [duplicatePrompt, setDuplicatePrompt] = useState(null);

    const [searchTerm, setSearchTerm] = useState('');
    const [sortBy, setSortBy] = useState('');
    const [filterRelation, setFilterRelation] = useState('');

    const uniqueCompaniesCount = useMemo(() => {
        const set = new Set();
        contacts.forEach(c => {
            const co = (c.company || '').trim().toLowerCase();
            if (co) set.add(co);
        });
        return set.size;
    }, [contacts]);

    const relationOptions = useMemo(() => {
        const seen = new Set(DEFAULT_RELATIONS.map(r => r.toLowerCase()));
        const extras = [];
        contacts.forEach(c => {
            const rel = (c.relation || '').trim();
            if (rel && !seen.has(rel.toLowerCase())) {
                seen.add(rel.toLowerCase());
                extras.push(rel);
            }
        });
        return [...DEFAULT_RELATIONS, ...extras.sort((a, b) => a.localeCompare(b))];
    }, [contacts]);

    const duplicateMatches = useMemo(() => {
        if (editingId) return [];
        const normalized = normalizeContactName(newContact.name);
        if (normalized.length < 2) return [];
        return contacts.filter((c) => normalizeContactName(c.name) === normalized);
    }, [contacts, editingId, newContact.name]);

    const hasActiveFilters = Boolean(searchTerm.trim() || filterRelation || sortBy);

    const displayedContacts = useMemo(() => {
        let result = [...contacts];

        if (searchTerm.trim()) {
            const lowerSearch = searchTerm.trim().toLowerCase();
            result = result.filter(c =>
                (c.name && c.name.toLowerCase().includes(lowerSearch)) ||
                (c.company && c.company.toLowerCase().includes(lowerSearch)) ||
                (c.connected_by && c.connected_by.toLowerCase().includes(lowerSearch))
            );
        }

        if (filterRelation) {
            result = result.filter(c => c.relation === filterRelation);
        }

        if (sortBy) {
            result.sort((a, b) => {
                const valA = String(a[sortBy] || '').toLowerCase();
                const valB = String(b[sortBy] || '').toLowerCase();
                return valA.localeCompare(valB);
            });
        }

        return result;
    }, [contacts, searchTerm, sortBy, filterRelation]);

    const resetFilters = () => {
        setSearchTerm('');
        setFilterRelation('');
        setSortBy('');
    };

    const handleSave = async (e) => {
        if (e && typeof e.preventDefault === 'function') e.preventDefault();
        if (isSavingContact) return;

        const errors = {};
        const nameCheck = validateEntityName(newContact.name, {
            label: 'Name',
            required: true,
            minLen: 2,
            maxLen: 120,
            requireLetter: true,
        });
        if (!nameCheck.valid) errors.name = nameCheck.error;

        const companyCheck = validateEntityName(newContact.company, {
            label: 'Company',
            required: false,
            minLen: 2,
            maxLen: 120,
        });
        if (!companyCheck.valid) errors.company = companyCheck.error;

        const phoneCheck = validateOptionalPhone(newContact.phone, { label: 'Phone' });
        if (!phoneCheck.valid) errors.phone = phoneCheck.error;

        const emailCheck = validateOptionalEmail(newContact.email, { label: 'Email' });
        if (!emailCheck.valid) errors.email = emailCheck.error;

        const linkedinCheck = validateOptionalUrl(newContact.linkedin, { label: 'LinkedIn' });
        if (!linkedinCheck.valid) errors.linkedin = linkedinCheck.error;

        const linkCheck = validateOptionalUrl(newContact.link, { label: 'Careers Link' });
        if (!linkCheck.valid) errors.link = linkCheck.error;

        const relationCheck = validateEntityName(newContact.relation, {
            label: 'Relation',
            required: true,
            minLen: 2,
            maxLen: 80,
            requireLetter: true,
        });
        if (!relationCheck.valid) errors.relation = relationCheck.error;

        const needsConnectedBy =
            relationCheck.value === 'Friend of a friend' || relationCheck.value === 'Friend of family';
        const connectedByCheck = validateEntityName(needsConnectedBy ? newContact.connected_by : '', {
            label: 'Connected By',
            required: false,
            minLen: 2,
            maxLen: 120,
            requireLetter: true,
        });
        if (!connectedByCheck.valid) errors.connected_by = connectedByCheck.error;

        if (Object.keys(errors).length > 0) {
            setContactErrors(errors);
            addToast?.(Object.values(errors)[0], 'warn');
            return;
        }

        const payload = {
            ...newContact,
            name: nameCheck.value,
            company: companyCheck.value,
            phone: phoneCheck.value,
            email: emailCheck.value,
            linkedin: linkedinCheck.value,
            link: linkCheck.value,
            relation: relationCheck.value,
            connected_by: connectedByCheck.value,
        };

        if (!editingId && duplicateMatches.length > 0) {
            setDuplicatePrompt({
                payload,
                existing: duplicateMatches,
                selectedId: duplicateMatches[0].id,
            });
            return;
        }

        setIsSavingContact(true);
        try {
            if (editingId) {
                await updateContact(editingId, payload);
            } else {
                await addContact(payload);
            }
            setContactErrors({});
            setNewContact(EMPTY_CONTACT);
            setShowModal(false);
            setEditingId(null);
        } catch (err) {
            if (!editingId && err?.response?.status === 409 && err?.response?.data?.code === 'DUPLICATE_CONTACT') {
                const existing = err.response.data?.details?.existing || [];
                if (existing.length > 0) {
                    setDuplicatePrompt({
                        payload,
                        existing,
                        selectedId: existing[0].id,
                    });
                    return;
                }
            }
            const msg = extractApiValidationError(err, 'Failed to save contact.');
            setContactErrors({ form: msg });
            addToast?.(msg, 'error');
        } finally {
            setIsSavingContact(false);
        }
    };

    const handleDuplicateCreateNew = async () => {
        if (!duplicatePrompt || isSavingContact) return;
        setIsSavingContact(true);
        try {
            await addContact({ ...duplicatePrompt.payload, allowDuplicate: true });
            const createdName = duplicatePrompt.payload.name;
            setDuplicatePrompt(null);
            setContactErrors({});
            setNewContact(EMPTY_CONTACT);
            setShowModal(false);
            setEditingId(null);
            addToast?.(`Created separate contact "${createdName}".`, 'success');
        } catch (err) {
            const msg = extractApiValidationError(err, 'Failed to create contact.');
            setDuplicatePrompt(null);
            setContactErrors({ form: msg });
            addToast?.(msg, 'error');
        } finally {
            setIsSavingContact(false);
        }
    };

    const handleDuplicateUpdateExisting = async () => {
        if (!duplicatePrompt || isSavingContact) return;
        const target =
            duplicatePrompt.existing.find((c) => c.id === duplicatePrompt.selectedId) ||
            duplicatePrompt.existing[0];
        if (!target) return;

        const { payload } = duplicatePrompt;
        const mergedPayload = {
            name: payload.name || target.name || '',
            company: payload.company || target.company || '',
            phone: payload.phone || target.phone || '',
            email: payload.email || target.email || '',
            linkedin: payload.linkedin || target.linkedin || '',
            link: payload.link || target.link || '',
            relation: payload.relation || target.relation || 'Colleague',
            connected_by: payload.connected_by || target.connected_by || '',
        };

        setIsSavingContact(true);
        try {
            await updateContact(target.id, mergedPayload);
            setDuplicatePrompt(null);
            setContactErrors({});
            setNewContact(EMPTY_CONTACT);
            setShowModal(false);
            setEditingId(null);
            addToast?.(`Updated existing contact "${mergedPayload.name}".`, 'success');
        } catch (err) {
            const msg = extractApiValidationError(err, 'Failed to update existing contact.');
            setDuplicatePrompt(null);
            setContactErrors({ form: msg });
            addToast?.(msg, 'error');
        } finally {
            setIsSavingContact(false);
        }
    };

    const handleEdit = (contact) => {
        setContactErrors({});
        setNewContact({
            name: contact.name || '',
            company: contact.company || '',
            phone: contact.phone || '',
            email: contact.email || '',
            linkedin: contact.linkedin || '',
            link: contact.link || '',
            relation: contact.relation || 'Colleague',
            connected_by: contact.connected_by || ''
        });
        setEditingId(contact.id);
        setShowModal(true);
    };

    const handleDelete = async (id) => {
        if (await confirm('Are you sure you want to delete this contact?')) {
            deleteContact(id);
        }
    };

    const openAddModal = () => {
        setEditingId(null);
        setContactErrors({});
        setNewContact(EMPTY_CONTACT);
        setShowModal(true);
    };

    const renderContactCard = (contact) => {
        const avatarHue = getAvatarHue(contact.company || contact.name);
        const relVariant = getRelationVariant(contact.relation);
        const hasLinks = Boolean(contact.email || contact.phone || contact.linkedin);

        return (
            <div key={contact.id} className="net-card">
                <div className="net-card__head">
                    <div
                        className="net-avatar"
                        style={{ '--avatar-hue': avatarHue }}
                        aria-hidden="true"
                    >
                        {getCleanInitials(contact.name)}
                    </div>

                    <div className="net-card__identity">
                        <div className="net-card__name" dir="auto" title={contact.name}>
                            {contact.name}
                        </div>
                        {contact.company && (
                            <div className="net-card__company" dir="auto" title={contact.company}>
                                {contact.link ? (
                                    <a
                                        href={contact.link}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="net-card__company-link"
                                    >
                                        <span>{contact.company}</span>
                                        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                            <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                                            <polyline points="15 3 21 3 21 9" />
                                            <line x1="10" y1="14" x2="21" y2="3" />
                                        </svg>
                                    </a>
                                ) : (
                                    contact.company
                                )}
                            </div>
                        )}
                    </div>

                    <div className="net-card__actions">
                        <button
                            type="button"
                            className="net-icon-btn net-icon-btn--edit"
                            onClick={() => {
                                setSelectedContact(null);
                                handleEdit(contact);
                            }}
                            title="Edit"
                            aria-label={`Edit ${contact.name}`}
                        >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                                <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                            </svg>
                        </button>
                        <button
                            type="button"
                            className="net-icon-btn net-icon-btn--delete"
                            onClick={() => {
                                setSelectedContact(null);
                                handleDelete(contact.id);
                            }}
                            title="Delete"
                            aria-label={`Delete ${contact.name}`}
                        >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <polyline points="3 6 5 6 21 6" />
                                <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                                <path d="M10 11v6" />
                                <path d="M14 11v6" />
                                <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
                            </svg>
                        </button>
                    </div>
                </div>

                {(contact.relation || contact.connected_by) && (
                    <div className="net-card__meta">
                        {contact.relation && (
                            <span className={`net-rel-badge net-rel-badge--${relVariant}`}>
                                {contact.relation}
                            </span>
                        )}
                        {contact.connected_by && (
                            <span className="net-via-pill" title={`Connected by ${contact.connected_by}`}>
                                <span className="net-via-pill__prefix">via</span>
                                {contact.connected_by}
                            </span>
                        )}
                    </div>
                )}

                {hasLinks && (
                    <div className="net-card__links">
                        {contact.email && (
                            <a
                                href={`mailto:${contact.email}`}
                                className="net-chip net-chip--email"
                                title={contact.email}
                            >
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                    <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
                                    <polyline points="22,6 12,13 2,6" />
                                </svg>
                                <span>{contact.email}</span>
                            </a>
                        )}
                        {contact.phone && (
                            <a
                                href={`tel:${contact.phone.replace(/\s+/g, '')}`}
                                className="net-chip net-chip--phone"
                                title={`Call ${contact.phone}`}
                            >
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                    <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                                </svg>
                                <span>{contact.phone}</span>
                            </a>
                        )}
                        {contact.linkedin && (
                            <a
                                href={contact.linkedin}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="net-chip net-chip--linkedin"
                                title="Open LinkedIn profile"
                            >
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                                    <path d="M19 0h-14c-2.761 0-5 2.239-5 5v14c0 2.761 2.239 5 5 5h14c2.762 0 5-2.239 5-5v-14c0-2.761-2.238-5-5-5zm-11 19h-3v-11h3v11zm-1.5-12.268c-.966 0-1.75-.79-1.75-1.764s.784-1.764 1.75-1.764 1.75.79 1.75 1.764-.783 1.764-1.75 1.764zm13.5 12.268h-3v-5.604c0-3.368-4-3.113-4 0v5.604h-3v-11h3v1.765c1.396-2.586 7-2.777 7 2.476v6.759z" />
                                </svg>
                                <span>LinkedIn</span>
                            </a>
                        )}
                    </div>
                )}
            </div>
        );
    };

    return (
        <div className="section net-page">
            <div className="page-header net-header">
                <div className="page-header__left desktop-only">
                    <h2 className="section-title">Network Edge</h2>
                    <p className="section-subtitle">
                        {loading ? (
                            <InlineSpinner size="xs" tone="default" label="Loading network counts" />
                        ) : (
                            `${contacts.length} ${contacts.length === 1 ? 'contact' : 'contacts'} · ${uniqueCompaniesCount} ${uniqueCompaniesCount === 1 ? 'company' : 'companies'}`
                        )}
                    </p>
                </div>

                <div className="page-header__actions net-header__actions">
                    <div className="net-view-toggle" role="group" aria-label="Network view mode">
                        <button
                            type="button"
                            className={`net-view-btn${!showMap ? ' is-active' : ''}`}
                            onClick={() => setShowMap(false)}
                        >
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <rect x="3" y="3" width="7" height="7" />
                                <rect x="14" y="3" width="7" height="7" />
                                <rect x="14" y="14" width="7" height="7" />
                                <rect x="3" y="14" width="7" height="7" />
                            </svg>
                            Grid
                        </button>
                        <button
                            type="button"
                            className={`net-view-btn${showMap ? ' is-active' : ''}`}
                            data-tour="network-map-btn"
                            onClick={() => setShowMap(true)}
                        >
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <circle cx="18" cy="5" r="3" />
                                <circle cx="6" cy="12" r="3" />
                                <circle cx="18" cy="19" r="3" />
                                <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
                                <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
                            </svg>
                            Map
                        </button>
                    </div>

                    <div className="net-header__right-btns">
                        <label
                            className="btn net-action-btn"
                            data-tour="network-import-btn"
                            htmlFor="net-csv"
                            title="Import Contacts CSV"
                            aria-label="Import CSV"
                            aria-busy={isUploadingCsv || undefined}
                            style={{ cursor: isUploadingCsv ? 'default' : 'pointer', ...(isUploadingCsv ? { opacity: 0.7, pointerEvents: 'none' } : {}) }}
                        >
                            {isUploadingCsv ? (
                                <>
                                    <InlineSpinner size="xs" tone="inherit" label="Importing CSV" />
                                    <span>Importing…</span>
                                </>
                            ) : (
                                <>
                                    <svg
                                        viewBox="0 0 24 24"
                                        fill="none"
                                        stroke="currentColor"
                                        strokeWidth="2"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        width="14"
                                        height="14"
                                        aria-hidden="true"
                                    >
                                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                                        <polyline points="17 8 12 3 7 8" />
                                        <line x1="12" y1="3" x2="12" y2="15" />
                                    </svg>
                                    <span>Import<span className="net-action-label-ext"> CSV</span></span>
                                </>
                            )}
                            <input id="net-csv" type="file" accept=".csv" disabled={isUploadingCsv} onChange={handleCSVUpload} style={{ display: 'none' }} />
                        </label>
                        <button type="button" className="btn btn-primary net-action-btn" data-tour="network-add-btn" onClick={openAddModal}>
                            + Add<span className="net-action-label-ext"> Contact</span>
                        </button>
                    </div>
                </div>
            </div>

            {!showMap && (
                <div className="net-toolbar">
                    <div className="net-search-wrap">
                        <span className="net-search-icon" aria-hidden="true">
                            <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" fill="currentColor" viewBox="0 0 16 16">
                                <path d="M11.742 10.344a6.5 6.5 0 1 0-1.397 1.398h-.001c.03.04.062.078.098.115l3.85 3.85a1 1 0 0 0 1.415-1.414l-3.85-3.85a1.007 1.007 0 0 0-.115-.1zM12 6.5a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0z" />
                            </svg>
                        </span>
                        <input
                            type="text"
                            placeholder="Search name, company, or connector..."
                            className="net-search-input"
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            aria-label="Search contacts"
                        />
                        {searchTerm && (
                            <button
                                type="button"
                                className="net-search-clear"
                                aria-label="Clear search"
                                onClick={() => setSearchTerm('')}
                            >
                                ✕
                            </button>
                        )}
                    </div>

                    <div className="net-filter-controls">
                        <select
                            className="net-select"
                            value={filterRelation}
                            onChange={(e) => setFilterRelation(e.target.value)}
                            aria-label="Filter by relation"
                        >
                            <option value="">All Relations</option>
                            {relationOptions.map(rel => (
                                <option key={rel} value={rel}>{rel}</option>
                            ))}
                        </select>

                        <select
                            className="net-select"
                            value={sortBy}
                            onChange={(e) => setSortBy(e.target.value)}
                            aria-label="Sort contacts"
                        >
                            <option value="">Sort by...</option>
                            <option value="name">Name (A–Z)</option>
                            <option value="company">Company (A–Z)</option>
                            <option value="relation">Relation (A–Z)</option>
                        </select>
                    </div>

                    <div className="net-toolbar-meta">
                        <span>
                            {loading ? (
                                <InlineSpinner size="xs" tone="default" label="Loading contact summary" />
                            ) : hasActiveFilters ? (
                                `Showing ${displayedContacts.length} of ${contacts.length}`
                            ) : (
                                `${contacts.length} ${contacts.length === 1 ? 'contact' : 'contacts'} · ${uniqueCompaniesCount} ${uniqueCompaniesCount === 1 ? 'company' : 'companies'}`
                            )}
                        </span>
                        {!loading && hasActiveFilters && (
                            <button type="button" className="net-reset-btn" onClick={resetFilters}>
                                Reset
                            </button>
                        )}
                    </div>
                </div>
            )}

            {loading ? (
                <div className="net-scroll-area">
                    <div className="card section-inline-loader">
                        <InlineSpinner size="md" label="Loading network" />
                        <span>Loading network…</span>
                    </div>
                </div>
            ) : showMap ? (
                <div className="net-map-stage">
                    {contacts.length === 0 && (
                        <EmptyStateGuide
                            guideId="network"
                            icon={<UsersIcon size={22} />}
                            title="Build your referral network"
                            description="Add friends, former colleagues, or recruiters — or import a LinkedIn Connections CSV. JobPilot automatically highlights referrals in Applications and Auto Search."
                            primaryAction={{ label: 'Add First Contact', onClick: openAddModal }}
                            secondaryAction={{
                                label: 'Upload Contacts CSV',
                                onClick: () => document.getElementById('net-csv')?.click(),
                            }}
                            tourId="network"
                        />
                    )}
                    <NetworkGraph contacts={contacts} onContactClick={setSelectedContact} />
                </div>
            ) : (
                <div className="net-scroll-area">
                    {contacts.length === 0 && (
                        <EmptyStateGuide
                            guideId="network"
                            icon={<UsersIcon size={22} />}
                            title="Build your referral network"
                            description="Add friends, former colleagues, or recruiters — or import a LinkedIn Connections CSV. JobPilot automatically highlights referrals in Applications and Auto Search."
                            primaryAction={{ label: 'Add First Contact', onClick: openAddModal }}
                            secondaryAction={{
                                label: 'Upload Contacts CSV',
                                onClick: () => document.getElementById('net-csv')?.click(),
                            }}
                            tourId="network"
                        />
                    )}
                    {displayedContacts.length === 0 ? (
                        <div className="net-empty">
                            <p className="net-empty__title">
                                {contacts.length === 0 ? 'No contacts in your network yet' : 'No contacts match your filters'}
                            </p>
                            <p className="net-empty__desc">
                                {contacts.length === 0
                                    ? 'Add contacts manually or import a CSV to track referrals and company connections.'
                                    : 'Try adjusting your search or relation filter.'}
                            </p>
                            {contacts.length === 0 ? (
                                <button type="button" className="btn btn-primary" onClick={openAddModal}>
                                    + Add Contact
                                </button>
                            ) : (
                                <button type="button" className="btn" onClick={resetFilters}>
                                    Reset filters
                                </button>
                            )}
                        </div>
                    ) : (
                        <div className="net-grid">
                            {displayedContacts.map(contact => renderContactCard(contact))}
                        </div>
                    )}
                </div>
            )}

            {/* Add / Edit Contact Modal */}
            {showModal && (
                <ModalPortal>
                <div className="modal-overlay" onClick={() => !isSavingContact && setShowModal(false)}>
                    <div className="modal modal--wide" onClick={(e) => e.stopPropagation()}>
                        <div className="modal-header">
                            <h2>{editingId ? 'Edit Contact' : 'Add Contact'}</h2>
                            <button type="button" className="modal-close" onClick={() => setShowModal(false)} disabled={isSavingContact}>✕</button>
                        </div>
                        <form onSubmit={handleSave} noValidate>
                            <div className="modal-body">
                                {contactErrors.form && (
                                    <div role="alert" style={{ color: '#b91c1c', backgroundColor: '#fef2f2', border: '1px solid #fecaca', borderRadius: '6px', padding: '8px 10px', fontSize: '12.5px', marginBottom: '10px' }}>
                                        {contactErrors.form}
                                    </div>
                                )}
                                <div className="modal-grid-2">
                                    {/* Left column: Identity & Company */}
                                    <div className="modal-col modal-col--divider">
                                        <div className="modal-col-title">Identity &amp; Company</div>
                                        <div className="modal-section">
                                            <label>Name *</label>
                                            <input
                                                className={`field-input${contactErrors.name ? ' field-input--error' : ''}`}
                                                aria-invalid={Boolean(contactErrors.name)}
                                                value={newContact.name}
                                                onChange={(e) => {
                                                    setNewContact({ ...newContact, name: e.target.value });
                                                    if (contactErrors.name) setContactErrors(prev => ({ ...prev, name: null }));
                                                }}
                                                placeholder="Full name"
                                                dir="auto"
                                                required
                                            />
                                            {contactErrors.name && <div role="alert" className="field-error-msg">{contactErrors.name}</div>}
                                            {!editingId && duplicateMatches.length > 0 && !contactErrors.name && (
                                                <div role="status" data-testid="duplicate-contact-notice" className="field-warning-notice">
                                                    A contact named <strong>{duplicateMatches[0].name}</strong> already exists
                                                    {duplicateMatches.length > 1
                                                        ? ` (${duplicateMatches.length} matches)`
                                                        : (duplicateMatches[0].company || duplicateMatches[0].relation)
                                                            ? ` (${[duplicateMatches[0].company, duplicateMatches[0].relation].filter(Boolean).join(' · ')})`
                                                            : ''}. Submitting will let you update them or create a separate contact.
                                                </div>
                                            )}
                                        </div>
                                        <div className="modal-section">
                                            <label>Relation *</label>
                                            <select
                                                className={`field-input${contactErrors.relation ? ' field-input--error' : ''}`}
                                                aria-invalid={Boolean(contactErrors.relation)}
                                                value={newContact.relation}
                                                onChange={(e) => {
                                                    setNewContact({ ...newContact, relation: e.target.value });
                                                    if (contactErrors.relation) setContactErrors(prev => ({ ...prev, relation: null }));
                                                }}
                                            >
                                                {relationOptions.map(rel => (
                                                    <option key={rel} value={rel}>{rel}</option>
                                                ))}
                                            </select>
                                            {contactErrors.relation && <div role="alert" className="field-error-msg">{contactErrors.relation}</div>}
                                        </div>
                                        {(newContact.relation === 'Friend of a friend' || newContact.relation === 'Friend of family') && (
                                            <div className="modal-section">
                                                <label>Connected By <span style={{ opacity: 0.55, fontWeight: 400 }}>(optional)</span></label>
                                                <input
                                                    className={`field-input${contactErrors.connected_by ? ' field-input--error' : ''}`}
                                                    aria-invalid={Boolean(contactErrors.connected_by)}
                                                    value={newContact.connected_by || ''}
                                                    onChange={(e) => {
                                                        setNewContact({ ...newContact, connected_by: e.target.value });
                                                        if (contactErrors.connected_by) setContactErrors(prev => ({ ...prev, connected_by: null }));
                                                    }}
                                                    placeholder="Name of the person who connected you"
                                                    dir="auto"
                                                />
                                                {contactErrors.connected_by && <div role="alert" className="field-error-msg">{contactErrors.connected_by}</div>}
                                            </div>
                                        )}
                                        <div className="modal-section">
                                            <label>Company <span style={{ opacity: 0.55, fontWeight: 400 }}>(optional)</span></label>
                                            <input
                                                className={`field-input${contactErrors.company ? ' field-input--error' : ''}`}
                                                aria-invalid={Boolean(contactErrors.company)}
                                                value={newContact.company}
                                                onChange={(e) => {
                                                    setNewContact({ ...newContact, company: e.target.value });
                                                    if (contactErrors.company) setContactErrors(prev => ({ ...prev, company: null }));
                                                }}
                                                placeholder="Company"
                                                dir="auto"
                                            />
                                            {contactErrors.company && <div role="alert" className="field-error-msg">{contactErrors.company}</div>}
                                        </div>
                                        <div className="modal-section">
                                            <label>Careers Link <span style={{ opacity: 0.55, fontWeight: 400 }}>(optional)</span></label>
                                            <input
                                                className={`field-input${contactErrors.link ? ' field-input--error' : ''}`}
                                                aria-invalid={Boolean(contactErrors.link)}
                                                value={newContact.link}
                                                onChange={(e) => {
                                                    setNewContact({ ...newContact, link: e.target.value });
                                                    if (contactErrors.link) setContactErrors(prev => ({ ...prev, link: null }));
                                                }}
                                                placeholder="Company Careers URL"
                                            />
                                            {contactErrors.link && <div role="alert" className="field-error-msg">{contactErrors.link}</div>}
                                        </div>
                                    </div>

                                    {/* Right column: Contact Details */}
                                    <div className="modal-col">
                                        <div className="modal-col-title">Contact Details</div>
                                        <div className="modal-section">
                                            <label>Phone <span style={{ opacity: 0.55, fontWeight: 400 }}>(optional)</span></label>
                                            <input
                                                className={`field-input${contactErrors.phone ? ' field-input--error' : ''}`}
                                                aria-invalid={Boolean(contactErrors.phone)}
                                                value={newContact.phone}
                                                onChange={(e) => {
                                                    setNewContact({ ...newContact, phone: e.target.value });
                                                    if (contactErrors.phone) setContactErrors(prev => ({ ...prev, phone: null }));
                                                }}
                                                placeholder="Phone number"
                                            />
                                            {contactErrors.phone && <div role="alert" className="field-error-msg">{contactErrors.phone}</div>}
                                        </div>
                                        <div className="modal-section">
                                            <label>Email <span style={{ opacity: 0.55, fontWeight: 400 }}>(optional)</span></label>
                                            <input
                                                className={`field-input${contactErrors.email ? ' field-input--error' : ''}`}
                                                aria-invalid={Boolean(contactErrors.email)}
                                                value={newContact.email}
                                                onChange={(e) => {
                                                    setNewContact({ ...newContact, email: e.target.value });
                                                    if (contactErrors.email) setContactErrors(prev => ({ ...prev, email: null }));
                                                }}
                                                placeholder="Email address"
                                            />
                                            {contactErrors.email && <div role="alert" className="field-error-msg">{contactErrors.email}</div>}
                                        </div>
                                        <div className="modal-section">
                                            <label>LinkedIn <span style={{ opacity: 0.55, fontWeight: 400 }}>(optional)</span></label>
                                            <input
                                                className={`field-input${contactErrors.linkedin ? ' field-input--error' : ''}`}
                                                aria-invalid={Boolean(contactErrors.linkedin)}
                                                value={newContact.linkedin}
                                                onChange={(e) => {
                                                    setNewContact({ ...newContact, linkedin: e.target.value });
                                                    if (contactErrors.linkedin) setContactErrors(prev => ({ ...prev, linkedin: null }));
                                                }}
                                                placeholder="LinkedIn Profile URL"
                                            />
                                            {contactErrors.linkedin && <div role="alert" className="field-error-msg">{contactErrors.linkedin}</div>}
                                        </div>
                                    </div>
                                </div>
                            </div>
                            <div className="modal-footer">
                                <button type="button" className="btn" onClick={() => setShowModal(false)} disabled={isSavingContact}>Cancel</button>
                                <button type="submit" className="btn btn-primary" disabled={isSavingContact}>
                                    {isSavingContact ? 'Saving…' : editingId ? 'Update Contact' : 'Add Contact'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
                </ModalPortal>
            )}

            {/* Duplicate Contact Resolution Modal */}
            {duplicatePrompt && (
                <ModalPortal>
                <div
                    className="modal-overlay"
                    style={{ zIndex: 1300 }}
                    role="dialog"
                    aria-modal="true"
                    aria-label="Contact Already Exists"
                    onClick={() => !isSavingContact && setDuplicatePrompt(null)}
                >
                    <div className="modal" style={{ maxWidth: '480px' }} onClick={(e) => e.stopPropagation()}>
                        <div className="modal-header">
                            <h2>Contact Already Exists</h2>
                            <button
                                type="button"
                                className="modal-close"
                                onClick={() => setDuplicatePrompt(null)}
                                disabled={isSavingContact}
                                aria-label="Close"
                            >
                                ✕
                            </button>
                        </div>
                        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                            <p style={{ margin: 0, fontSize: '13.5px', color: 'var(--t2)', lineHeight: 1.5 }}>
                                You already have {duplicatePrompt.existing.length > 1 ? `${duplicatePrompt.existing.length} contacts` : 'a contact'} named{' '}
                                <strong>{duplicatePrompt.payload.name}</strong>. Would you like to update the existing contact or create a separate one?
                            </p>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '200px', overflowY: 'auto' }}>
                                {duplicatePrompt.existing.map((existingContact) => {
                                    const isSelected = duplicatePrompt.selectedId === existingContact.id;
                                    const metaParts = [
                                        existingContact.company,
                                        existingContact.relation,
                                        existingContact.email,
                                        existingContact.phone,
                                    ].filter(Boolean);
                                    return (
                                        <label
                                            key={existingContact.id}
                                            style={{
                                                display: 'flex',
                                                alignItems: 'flex-start',
                                                gap: '10px',
                                                padding: '10px 12px',
                                                borderRadius: '8px',
                                                border: `1.5px solid ${isSelected ? 'var(--accent, #2563eb)' : 'var(--border2, #d1d5db)'}`,
                                                background: isSelected ? 'var(--accent-light, #eff6ff)' : 'var(--bg2, #f8fafc)',
                                                cursor: duplicatePrompt.existing.length > 1 ? 'pointer' : 'default',
                                            }}
                                        >
                                            {duplicatePrompt.existing.length > 1 && (
                                                <input
                                                    type="radio"
                                                    name="duplicate-contact-target"
                                                    checked={isSelected}
                                                    onChange={() => setDuplicatePrompt((prev) => ({ ...prev, selectedId: existingContact.id }))}
                                                    style={{ marginTop: '3px' }}
                                                />
                                            )}
                                            <div style={{ minWidth: 0, flex: 1 }}>
                                                <div style={{ fontWeight: 600, fontSize: '13.5px', color: 'var(--t1)' }}>
                                                    {existingContact.name}
                                                </div>
                                                <div style={{ fontSize: '12px', color: 'var(--t2)', marginTop: '2px', wordBreak: 'break-word' }}>
                                                    {metaParts.length > 0 ? metaParts.join(' · ') : 'No additional details saved yet'}
                                                </div>
                                            </div>
                                        </label>
                                    );
                                })}
                            </div>
                            <div style={{ fontSize: '12px', color: 'var(--t3)' }}>
                                <strong>Update Existing</strong> merges any new details you entered without erasing existing info you left blank.
                            </div>
                        </div>
                        <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', flexWrap: 'wrap' }}>
                            <button
                                type="button"
                                className="btn"
                                onClick={() => setDuplicatePrompt(null)}
                                disabled={isSavingContact}
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                className="btn"
                                onClick={handleDuplicateCreateNew}
                                disabled={isSavingContact}
                            >
                                {isSavingContact ? 'Saving…' : 'Create New'}
                            </button>
                            <button
                                type="button"
                                className="btn btn-primary"
                                onClick={handleDuplicateUpdateExisting}
                                disabled={isSavingContact}
                            >
                                {isSavingContact ? 'Saving…' : 'Update Existing'}
                            </button>
                        </div>
                    </div>
                </div>
                </ModalPortal>
            )}

            {/* Contact Details Modal (for graph clicks) */}
            {selectedContact && (
                <ModalPortal>
                <div className="modal-overlay" onClick={() => setSelectedContact(null)}>
                    <div className="modal net-contact-modal" onClick={(e) => e.stopPropagation()}>
                        <div className="net-contact-modal__wrap">
                            <button
                                type="button"
                                className="net-contact-modal__close"
                                aria-label="Close contact details"
                                onClick={() => setSelectedContact(null)}
                            >
                                ✕
                            </button>
                            {renderContactCard(selectedContact)}
                        </div>
                    </div>
                </div>
                </ModalPortal>
            )}
        </div>
    );
};

export default NetworkPage;
