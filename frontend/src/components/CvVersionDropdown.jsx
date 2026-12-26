import React, { useState, useRef, useEffect } from 'react';
import InlineSpinner from './InlineSpinner';
import { TrashIcon } from './Icons';
import { validateCvFileName } from '../utils/inputValidation';
import '../styles/cv-versions.css';

const SOURCE_LABELS = {
    tailored: 'Tailored',
    imported: 'Imported PDF',
    cloned: 'Cloned',
};

const CvDocIcon = () => (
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
        aria-hidden="true"
    >
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <polyline points="14 2 14 8 20 8" />
    </svg>
);

const CvVersionDropdown = ({
    versions = [],
    activeVersion,
    maxVersions = 10,
    canCreateMore = true,
    isFallbackMode = false,
    isMutating = false,
    loading = false,
    onSelectVersion,
    onRenameVersion,
    onSetDefault,
    onDeleteVersion,
    onOpenNewModal,
}) => {
    const [isOpen, setIsOpen] = useState(false);
    const [renamingVersion, setRenamingVersion] = useState(null);
    const [renameDraft, setRenameDraft] = useState('');
    const [renameError, setRenameError] = useState('');
    const wrapRef = useRef(null);
    const renameInputRef = useRef(null);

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

    useEffect(() => {
        if (!renamingVersion) return undefined;
        const handleOutside = (e) => {
            if (wrapRef.current && !wrapRef.current.contains(e.target)) {
                setRenamingVersion(null);
                setRenameDraft('');
                setRenameError('');
            }
        };
        document.addEventListener('mousedown', handleOutside);
        return () => document.removeEventListener('mousedown', handleOutside);
    }, [renamingVersion]);

    useEffect(() => {
        if (renamingVersion && renameInputRef.current) {
            const el = renameInputRef.current;
            el.focus();
            const val = el.value || '';
            const caretPos = val.toLowerCase().endsWith('.pdf') ? val.length - 4 : val.length;
            try {
                el.setSelectionRange(caretPos, caretPos);
            } catch {
                // Ignore if selection range is unavailable in test/browser environment
            }
        }
    }, [renamingVersion]);

    const startRename = (target) => {
        if (!target) return;
        setIsOpen(false);
        setRenamingVersion(target);
        setRenameDraft(target.name || '');
        setRenameError('');
    };

    const cancelRename = () => {
        setRenamingVersion(null);
        setRenameDraft('');
        setRenameError('');
    };

    const commitRename = async (e) => {
        if (e) e.preventDefault();
        if (!renamingVersion || !onRenameVersion) {
            cancelRename();
            return;
        }
        const check = validateCvFileName(renameDraft, { label: 'CV File Name', required: true });
        if (!check.valid) {
            setRenameError(check.error);
            return;
        }
        if (check.value === renamingVersion.name) {
            cancelRename();
            return;
        }
        try {
            await onRenameVersion(renamingVersion, check.value);
            cancelRename();
        } catch (err) {
            setRenameError(err?.response?.data?.message || err?.message || 'Failed to rename CV version.');
        }
    };

    if (loading && (!versions || versions.length === 0)) {
        return (
            <div className="cv-ver-wrap" data-testid="cv-versions-bar">
                <div className="cv-ver-switcher-group is-loading">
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
            </div>
        );
    }

    if (!versions || versions.length === 0) return null;

    return (
        <div className="cv-ver-wrap" ref={wrapRef} data-testid="cv-versions-bar">
            <div
                className={`cv-ver-switcher-group${isOpen ? ' is-open' : ''}${renamingVersion ? ' is-editing' : ''}${renameError ? ' is-error' : ''}`}
            >
                {renamingVersion ? (
                    <form
                        className="cv-ver-rename-form"
                        onSubmit={commitRename}
                        noValidate
                    >
                        <div className="cv-ver-rename-field">
                            <CvDocIcon />
                            <input
                                ref={renameInputRef}
                                type="text"
                                className="cv-ver-rename-input"
                                aria-label="CV File Name"
                                aria-invalid={Boolean(renameError)}
                                placeholder="e.g. John_Doe_CV.pdf"
                                value={renameDraft}
                                disabled={isMutating}
                                onChange={(e) => {
                                    setRenameDraft(e.target.value);
                                    if (renameError) setRenameError('');
                                }}
                                onKeyDown={(e) => {
                                    if (e.key === 'Escape') {
                                        e.preventDefault();
                                        cancelRename();
                                    }
                                }}
                            />
                        </div>
                        <div className="cv-ver-rename-actions">
                            <button
                                type="submit"
                                className="cv-ver-rename-btn cv-ver-rename-btn--save"
                                disabled={isMutating}
                                title="Save name (Enter)"
                                aria-label="Save CV name"
                            >
                                <svg
                                    width="13"
                                    height="13"
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2.4"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    aria-hidden="true"
                                >
                                    <polyline points="20 6 9 17 4 12" />
                                </svg>
                            </button>
                            <button
                                type="button"
                                className="cv-ver-rename-btn cv-ver-rename-btn--cancel"
                                disabled={isMutating}
                                title="Cancel rename (Esc)"
                                aria-label="Cancel rename"
                                onClick={cancelRename}
                            >
                                <svg
                                    width="12"
                                    height="12"
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2.4"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    aria-hidden="true"
                                >
                                    <line x1="18" y1="6" x2="6" y2="18" />
                                    <line x1="6" y1="6" x2="18" y2="18" />
                                </svg>
                            </button>
                        </div>
                        {renameError && (
                            <div role="alert" className="cv-ver-rename-error">
                                {renameError}
                            </div>
                        )}
                    </form>
                ) : (
                    <>
                        <button
                            type="button"
                            className={`cv-ver-trigger ${isOpen ? 'open' : ''}${onRenameVersion ? ' cv-ver-trigger--joined' : ''}`}
                            aria-haspopup="listbox"
                            aria-expanded={isOpen}
                            aria-label="Select CV Version"
                            onClick={() => setIsOpen((v) => !v)}
                        >
                            <CvDocIcon />
                            <span className="cv-ver-trigger__name">
                                {activeVersion?.name || 'Main CV'}
                            </span>
                            {activeVersion?.isDefault && (
                                <span className="cv-ver-trigger__star" title="Default CV">★</span>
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
                                aria-hidden="true"
                            >
                                <polyline points="6 9 12 15 18 9" />
                            </svg>
                        </button>
                        {onRenameVersion && activeVersion && (
                            <button
                                type="button"
                                className="cv-ver-rename-trigger"
                                disabled={isMutating}
                                title={`Rename "${activeVersion.name || 'CV'}"`}
                                aria-label="Rename CV version"
                                onClick={() => startRename(activeVersion)}
                            >
                                <svg
                                    width="13"
                                    height="13"
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    aria-hidden="true"
                                >
                                    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                                    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                                </svg>
                            </button>
                        )}
                    </>
                )}
            </div>

            {isOpen && (
                <div className="cv-ver-menu" role="listbox" aria-label="My CVs">
                    <div className="cv-ver-menu__header">
                        <span>My CVs</span>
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
                                            {onRenameVersion && (
                                                <button
                                                    type="button"
                                                    className="cv-ver-icon-btn"
                                                    disabled={isMutating}
                                                    title={`Rename "${v.name}"`}
                                                    aria-label={`Rename ${v.name}`}
                                                    onClick={() => startRename(v)}
                                                >
                                                    ✎
                                                </button>
                                            )}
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
