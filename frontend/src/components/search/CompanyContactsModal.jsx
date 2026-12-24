import React, { useEffect } from 'react';
import ModalPortal from '../ModalPortal';

const getInitials = (name = '') => {
    const parts = String(name).trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return '?';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

const CompanyContactsModal = ({ company, contacts = [], onClose }) => {
    useEffect(() => {
        if (!company) return undefined;
        const onKeyDown = (e) => {
            if (e.key === 'Escape') onClose?.();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [company, onClose]);

    if (!company || !contacts.length) return null;

    const handleOpenNetwork = () => {
        onClose?.();
        window.dispatchEvent(new CustomEvent('jobpilot:navigate', { detail: 'network' }));
    };

    return (
        <ModalPortal>
            <div
                className="modal-overlay sp-contacts-overlay"
                role="dialog"
                aria-modal="true"
                aria-labelledby="sp-contacts-modal-title"
                onClick={onClose}
            >
                <div className="modal sp-contacts-modal" onClick={(e) => e.stopPropagation()}>
                    <div className="sp-contacts-modal__handle" aria-hidden="true" />
                    <div className="sp-contacts-modal__header">
                        <div className="sp-contacts-modal__title-wrap">
                            <h3 id="sp-contacts-modal-title" className="sp-contacts-modal__title">
                                {company}
                            </h3>
                            <span className="sp-contacts-modal__subtitle">
                                {contacts.length} network {contacts.length === 1 ? 'contact' : 'contacts'}
                            </span>
                        </div>
                        <button
                            type="button"
                            className="sp-contacts-modal__close"
                            onClick={onClose}
                            aria-label="Close contacts"
                        >
                            ✕
                        </button>
                    </div>

                    <div className="sp-contacts-modal__list">
                        {contacts.map((contact, idx) => {
                            const hasActions = Boolean(contact.email || contact.phone || contact.linkedin);
                            return (
                                <div key={contact.id ?? `${contact.name}-${idx}`} className="sp-contact-item">
                                    <div className="sp-contact-item__top">
                                        <div className="sp-contact-item__avatar" aria-hidden="true">
                                            {getInitials(contact.name)}
                                        </div>
                                        <div className="sp-contact-item__info">
                                            <div className="sp-contact-item__name-row">
                                                <span className="sp-contact-item__name">{contact.name || 'Unnamed Contact'}</span>
                                                {contact.relation && (
                                                    <span className="sp-contact-item__rel">{contact.relation}</span>
                                                )}
                                            </div>
                                            {(contact.role || contact.title || contact.connected_by) && (
                                                <div className="sp-contact-item__meta">
                                                    {(contact.role || contact.title) && (
                                                        <span>{contact.role || contact.title}</span>
                                                    )}
                                                    {contact.connected_by && (
                                                        <span className="sp-contact-item__via">via {contact.connected_by}</span>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    </div>

                                    {hasActions ? (
                                        <div className="sp-contact-item__actions">
                                            {contact.email && (
                                                <a
                                                    href={`mailto:${contact.email}`}
                                                    className="sp-contact-chip sp-contact-chip--email"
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
                                                    href={`tel:${String(contact.phone).replace(/\s+/g, '')}`}
                                                    className="sp-contact-chip sp-contact-chip--phone"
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
                                                    className="sp-contact-chip sp-contact-chip--linkedin"
                                                    title="Open LinkedIn profile"
                                                >
                                                    <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                                                        <path d="M19 0h-14c-2.761 0-5 2.239-5 5v14c0 2.761 2.239 5 5 5h14c2.762 0 5-2.239 5-5v-14c0-2.761-2.238-5-5-5zm-11 19h-3v-11h3v11zm-1.5-12.268c-.966 0-1.75-.79-1.75-1.764s.784-1.764 1.75-1.764 1.75.79 1.75 1.764-.783 1.764-1.75 1.764zm13.5 12.268h-3v-5.604c0-3.368-4-3.113-4 0v5.604h-3v-11h3v1.765c1.396-2.586 7-2.777 7 2.476v6.759z" />
                                                    </svg>
                                                    <span>LinkedIn</span>
                                                </a>
                                            )}
                                        </div>
                                    ) : (
                                        <div className="sp-contact-item__empty">No email, phone, or LinkedIn saved yet.</div>
                                    )}
                                </div>
                            );
                        })}
                    </div>

                    <div className="sp-contacts-modal__footer">
                        <button
                            type="button"
                            className="btn btn-sm sp-contacts-modal__nav-btn"
                            onClick={handleOpenNetwork}
                        >
                            Open Network Edge →
                        </button>
                    </div>
                </div>
            </div>
        </ModalPortal>
    );
};

export default CompanyContactsModal;
