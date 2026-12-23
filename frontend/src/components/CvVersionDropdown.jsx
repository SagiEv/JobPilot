import React, { useState, useRef, useEffect } from 'react';
import InlineSpinner from './InlineSpinner';
import { TrashIcon } from './Icons';
import '../styles/cv-versions.css';

const SOURCE_LABELS = {
    tailored: 'Tailored',
    imported: 'Imported PDF',
    cloned: 'Cloned',
};

const CvVersionDropdown = ({
    versions = [],
    activeVersion,
    maxVersions = 10,
    canCreateMore = true,
    isFallbackMode = false,
    isMutating = false,
    loading = false,
    onSelectVersion,
    onSetDefault,
    onDeleteVersion,
    onOpenNewModal,
}) => {
    const [isOpen, setIsOpen] = useState(false);
    const wrapRef = useRef(null);

    useEffect(() => {
        if (!isOpen) return undefined;
        const handleOutside = (e) => {
            if (wrapRef.current && !wrapRef.current.contains(e.target)) {
                setIsOpen(false);
            }
        };
        const handleKey = (e) => {
            if (e.key === 'Escape') setIsOpen(false);
        };
        document.addEventListener('mousedown', handleOutside);
        window.addEventListener('keydown', handleKey);
        return () => {
            document.removeEventListener('mousedown', handleOutside);
            window.removeEventListener('keydown', handleKey);
        };
    }, [isOpen]);

    if (loading && (!versions || versions.length === 0)) {
        return (
            <div className="cv-ver-wrap" data-testid="cv-versions-bar">
                <button
                    type="button"
                    className="cv-ver-trigger"
                    disabled
                    aria-label="Loading CV versions"
                >
                    <InlineSpinner size="xs" tone="inherit" label="Loading CV versions" />
                    <span className="cv-ver-trigger__name">Loading CVs…</span>
                </button>
            </div>
        );
    }

    if (!versions || versions.length === 0) return null;

    return (
        <div className="cv-ver-wrap" ref={wrapRef} data-testid="cv-versions-bar">
            <button
                type="button"
                className={`cv-ver-trigger ${isOpen ? 'open' : ''}`}
                aria-haspopup="listbox"
                aria-expanded={isOpen}
                aria-label="Select CV Version"
                onClick={() => setIsOpen((v) => !v)}
            >
                <svg
                    className="cv-ver-trigger__icon"
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                >
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                    <polyline points="14 2 14 8 20 8" />
                </svg>
                <span className="cv-ver-trigger__name">
                    {activeVersion?.name || 'Main CV'}
                </span>
                {activeVersion?.isDefault && (
                    <span className="cv-ver-trigger__star" title="Active default CV">★</span>
                )}
                <svg
                    className="cv-ver-trigger__chevron"
                    width="13"
                    height="13"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                >
                    <polyline points="6 9 12 15 18 9" />
                </svg>
            </button>

            {isOpen && (
                <div className="cv-ver-menu" role="listbox" aria-label="CV Versions">
                    <div className="cv-ver-menu__header">
                        <span>CV Versions</span>
                        <span className="cv-ver-menu__count">
                            {versions.length} / {maxVersions}
                        </span>
                    </div>

                    <div className="cv-ver-menu__list">
                        {versions.map((v) => {
                            const isSelected = v.id === activeVersion?.id;
                            const isReal = !v._fallback;
                            return (
                                <div
                                    key={v.id}
                                    role="option"
                                    aria-selected={isSelected}
                                    className={`cv-ver-row ${isSelected ? 'selected' : ''}`}
                                    onClick={() => {
                                        onSelectVersion(v.id);
                                        setIsOpen(false);
                                    }}
                                >
                                    <span className="cv-ver-row__check">{isSelected ? '✓' : ''}</span>
                                    <div className="cv-ver-row__main">
                                        <span className="cv-ver-row__name">{v.name}</span>
                                        {(v.isDefault || SOURCE_LABELS[v.source]) && (
                                            <div className="cv-ver-row__tags">
                                                {v.isDefault && (
                                                    <span className="cv-ver-tag cv-ver-tag--default">Default</span>
                                                )}
                                                {SOURCE_LABELS[v.source] && (
                                                    <span className="cv-ver-tag">{SOURCE_LABELS[v.source]}</span>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                    {isReal && (
                                        <div
                                            className="cv-ver-row__actions"
                                            onClick={(e) => e.stopPropagation()}
                                        >
                                            {!v.isDefault && (
                                                <button
                                                    type="button"
                                                    className="cv-ver-icon-btn cv-ver-icon-btn--star"
                                                    disabled={isMutating}
                                                    title={`Set "${v.name}" as default`}
                                                    aria-label={`Set ${v.name} as default`}
                                                    onClick={() => {
                                                        onSetDefault(v);
                                                        setIsOpen(false);
                                                    }}
                                                >
                                                    ★
                                                </button>
                                            )}
                                            {versions.length > 1 && (
                                                <button
                                                    type="button"
                                                    className="cv-ver-icon-btn cv-ver-icon-btn--delete"
                                                    disabled={isMutating}
                                                    title={`Delete "${v.name}"`}
                                                    aria-label={`Delete ${v.name}`}
                                                    onClick={() => {
                                                        setIsOpen(false);
                                                        onDeleteVersion(v);
                                                    }}
                                                >
                                                    <TrashIcon size={14} />
                                                </button>
                                            )}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>

                    {!isFallbackMode && (
                        <div className="cv-ver-menu__footer">
                            <button
                                type="button"
                                className="cv-ver-new-btn"
                                disabled={isMutating}
                                onClick={() => {
                                    setIsOpen(false);
                                    onOpenNewModal();
                                }}
                            >
                                {canCreateMore ? '+ New Version' : 'Replace a Version (10/10)'}
                            </button>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

export default CvVersionDropdown;
