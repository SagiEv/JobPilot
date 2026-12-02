import React, { useState, useMemo, useRef, useEffect } from 'react';

const ContactAutocompleteInput = ({
    contacts = [],
    value = '',
    onChange,
    onSelectContact,
    companyContext = '',
    id,
    placeholder = 'e.g. Jane Smith',
    ariaLabel = 'Referral Name',
    maxResults = 8,
}) => {
    const [isOpen, setIsOpen] = useState(false);
    const [highlightedIdx, setHighlightedIdx] = useState(-1);
    const containerRef = useRef(null);

    const normalizedCompany = companyContext.trim().toLowerCase();

    const matches = useMemo(() => {
        const q = value.trim().toLowerCase();
        const validContacts = (contacts || []).filter((c) => c && (c.name || '').trim());

        const filtered = q
            ? validContacts.filter(
                  (c) =>
                      (c.name || '').toLowerCase().includes(q) ||
                      (c.company || '').toLowerCase().includes(q) ||
                      (c.relation || '').toLowerCase().includes(q)
              )
            : validContacts;

        const isCompanyMatch = (c) =>
            Boolean(normalizedCompany) &&
            Boolean(c.company) &&
            (c.company.toLowerCase().includes(normalizedCompany) ||
                normalizedCompany.includes(c.company.toLowerCase()));

        return [...filtered]
            .sort((a, b) => {
                const aMatch = isCompanyMatch(a) ? 1 : 0;
                const bMatch = isCompanyMatch(b) ? 1 : 0;
                if (bMatch !== aMatch) return bMatch - aMatch;
                return (a.name || '').localeCompare(b.name || '');
            })
            .slice(0, maxResults);
    }, [contacts, value, normalizedCompany, maxResults]);

    useEffect(() => {
        if (!isOpen) return;
        const handleClickOutside = (e) => {
            if (containerRef.current && !containerRef.current.contains(e.target)) {
                setIsOpen(false);
                setHighlightedIdx(-1);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [isOpen]);

    const handlePick = (contact) => {
        onSelectContact?.(contact);
        setIsOpen(false);
        setHighlightedIdx(-1);
    };

    const handleKeyDown = (e) => {
        if (!isOpen && e.key === 'ArrowDown' && matches.length > 0) {
            e.preventDefault();
            setIsOpen(true);
            setHighlightedIdx(0);
            return;
        }
        if (!isOpen || matches.length === 0) return;

        if (e.key === 'ArrowDown') {
            e.preventDefault();
            setHighlightedIdx((prev) => (prev + 1) % matches.length);
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setHighlightedIdx((prev) => (prev <= 0 ? matches.length - 1 : prev - 1));
        } else if (e.key === 'Enter' && highlightedIdx >= 0 && matches[highlightedIdx]) {
            e.preventDefault();
            handlePick(matches[highlightedIdx]);
        } else if (e.key === 'Escape') {
            setIsOpen(false);
            setHighlightedIdx(-1);
        }
    };

    return (
        <div className="insight-app-picker" ref={containerRef}>
            <input
                id={id}
                type="text"
                className="field-input"
                value={value}
                onFocus={() => setIsOpen(true)}
                onChange={(e) => {
                    onChange?.(e.target.value);
                    setHighlightedIdx(-1);
                    setIsOpen(true);
                }}
                onKeyDown={handleKeyDown}
                placeholder={placeholder}
                aria-label={ariaLabel}
                aria-autocomplete="list"
                aria-expanded={isOpen && matches.length > 0}
                dir="auto"
                autoComplete="off"
            />
            {isOpen && matches.length > 0 && (
                <div className="insight-app-picker__dropdown" role="listbox" aria-label="Network contacts">
                    {matches.map((contact, idx) => {
                        const companyMatch =
                            Boolean(normalizedCompany) &&
                            Boolean(contact.company) &&
                            (contact.company.toLowerCase().includes(normalizedCompany) ||
                                normalizedCompany.includes(contact.company.toLowerCase()));
                        return (
                            <button
                                key={contact.id ?? `${contact.name}-${idx}`}
                                type="button"
                                role="option"
                                aria-selected={idx === highlightedIdx}
                                className={`insight-app-picker__option ${
                                    idx === highlightedIdx ? 'insight-app-picker__option--active' : ''
                                }`}
                                onMouseEnter={() => setHighlightedIdx(idx)}
                                onClick={() => handlePick(contact)}
                            >
                                <div className="dashboard-quick-search__item-main">
                                    <div className="dashboard-quick-search__company">{contact.name}</div>
                                    {contact.company && (
                                        <div className="dashboard-quick-search__role">
                                            {contact.company}
                                            {companyMatch ? ' • Same company' : ''}
                                        </div>
                                    )}
                                </div>
                                {contact.relation && (
                                    <div className="dashboard-quick-search__meta">
                                        <span
                                            className="badge"
                                            style={{
                                                background: 'var(--bg2)',
                                                color: 'var(--t2)',
                                                fontSize: '10px',
                                            }}
                                        >
                                            {contact.relation}
                                        </span>
                                    </div>
                                )}
                            </button>
                        );
                    })}
                </div>
            )}
        </div>
    );
};

export default ContactAutocompleteInput;
