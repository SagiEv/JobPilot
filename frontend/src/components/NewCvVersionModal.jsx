import React, { useState, useRef } from 'react';
import ModalPortal from './ModalPortal';
import { FileTextIcon } from './Icons';
import { useToast } from './ToastProvider';
import { hasDuplicateVersionName, resolveUniqueVersionName } from '../utils/cvVersionName';
import { getFriendlyApiError, validateCvFileName } from '../utils/inputValidation';

const NewCvVersionModal = ({
    isOpen,
    onClose,
    versions = [],
    maxVersions = 10,
    canCreateMore = true,
    onCreateVersion,
    onImportPdf,
    onCreated,
}) => {
    const { addToast } = useToast();
    const [creationMode, setCreationMode] = useState('clone'); // 'clone' | 'import' | 'blank'
    const [name, setName] = useState('');
    const [sourceVersionId, setSourceVersionId] = useState(versions[0]?.id || '');
    const [replaceVersionId, setReplaceVersionId] = useState(canCreateMore ? '' : (versions[0]?.id || ''));
    const [pdfFile, setPdfFile] = useState(null);
    const [setAsDefault, setSetAsDefault] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [formErrors, setFormErrors] = useState({});
    const fileInputRef = useRef(null);

    if (!isOpen) return null;

    const effectiveSourceId = sourceVersionId || versions[0]?.id || '';
    const effectiveReplaceId = !canCreateMore ? (replaceVersionId || versions[0]?.id || '') : '';
    const effectiveInputName = name.trim() || (creationMode === 'import' && pdfFile ? pdfFile.name : '');
    const isDuplicateName = hasDuplicateVersionName(effectiveInputName, versions, effectiveReplaceId || null);
    const autoIncrementedName = isDuplicateName
        ? resolveUniqueVersionName(effectiveInputName, versions, effectiveReplaceId || null)
        : '';

    const handleFileSelect = (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        setPdfFile(file);
        if (!name.trim()) {
            const rawName = String(file.name || '').trim();
            const isDocx = /\.docx$/i.test(rawName);
            const check = validateCvFileName(rawName, { label: 'CV File Name', required: true });
            if (check.valid) {
                setName(rawName);
            } else {
                const fallbackBase = isDocx ? 'CV.docx' : 'CV.pdf';
                setName(resolveUniqueVersionName(fallbackBase, versions, effectiveReplaceId || null));
            }
            if (formErrors.name) setFormErrors((prev) => ({ ...prev, name: null }));
        }
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        const trimmedName = name.trim();
        const errors = {};
        if (creationMode === 'import' && !pdfFile) {
            errors.file = 'Please select a PDF or DOCX file to import.';
        }
        if (trimmedName || !effectiveReplaceId) {
            // For imports, allow blank name (auto-falls back to CV.pdf/CV.docx on backend)
            if (creationMode === 'import' && !trimmedName) {
                // OK: backend resolves valid filename or clean CV.pdf/CV.docx fallback
            } else {
                const nameCheck = validateCvFileName(name, {
                    label: 'CV File Name',
                    required: !effectiveReplaceId,
                });
                if (!nameCheck.valid) {
                    errors.name = nameCheck.error;
                }
            }
        }
        if (Object.keys(errors).length > 0) {
            setFormErrors(errors);
            addToast(Object.values(errors)[0], 'warn');
            return;
        }
        setFormErrors({});

        setIsSubmitting(true);
        try {
            let created;
            if (creationMode === 'import') {
                created = await onImportPdf({
                    file: pdfFile,
                    name: trimmedName || undefined,
                    setAsDefault,
                    replaceVersionId: effectiveReplaceId || null,
                    fillEmptyProfile: true,
                });
            } else {
                created = await onCreateVersion({
                    name: trimmedName,
                    mode: creationMode,
                    sourceVersionId: creationMode === 'clone' ? effectiveSourceId : null,
                    setAsDefault,
                    replaceVersionId: effectiveReplaceId || null,
                });
            }
            const filledSuffix = Array.isArray(created?.filledProfileFields) && created.filledProfileFields.length > 0
                ? ` · Auto-filled ${created.filledProfileFields.join(', ')}`
                : '';
            addToast(
                effectiveReplaceId
                    ? `Replaced CV version "${created.name}"${filledSuffix}`
                    : `Created CV version "${created.name}"${filledSuffix}`,
                'success'
            );
            setName('');
            setPdfFile(null);
            setSetAsDefault(false);
            onCreated?.(created);
            onClose();
        } catch (err) {
            const msg = getFriendlyApiError(err, 'Failed to save CV version.');
            addToast(msg, 'error');
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <ModalPortal>
        <div
            className="modal-overlay"
            role="dialog"
            aria-modal="true"
            aria-label="New CV Version"
            onClick={(e) => {
                if (e.target === e.currentTarget) onClose();
            }}
        >
            <div className="modal" style={{ maxWidth: '500px' }}>
                <div className="modal-header">
                    <h2>{canCreateMore ? 'New CV Version' : 'Replace a CV Version'}</h2>
                    <button type="button" className="modal-close" onClick={onClose} aria-label="Close">
                        ×
                    </button>
                </div>

                <form onSubmit={handleSubmit}>
                    <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                        {!canCreateMore && (
                            <div className="tailor-fallback-pill">
                                You have {versions.length}/{maxVersions} CV versions. Choose an existing version to replace below, or delete one first.
                            </div>
                        )}

                        <div className="field-group" style={{ margin: 0 }}>
                            <div className="field-label" style={{ marginBottom: '6px' }}>Start From</div>
                            <div className="tailor-segmented">
                                <button
                                    type="button"
                                    className={`tailor-seg-btn ${creationMode === 'clone' ? 'active' : ''}`}
                                    onClick={() => setCreationMode('clone')}
                                >
                                    Copy Existing
                                </button>
                                <button
                                    type="button"
                                    className={`tailor-seg-btn ${creationMode === 'import' ? 'active' : ''}`}
                                    onClick={() => setCreationMode('import')}
                                >
                                    Import PDF / DOCX
                                </button>
                                <button
                                    type="button"
                                    className={`tailor-seg-btn ${creationMode === 'blank' ? 'active' : ''}`}
                                    onClick={() => setCreationMode('blank')}
                                >
                                    Blank CV
                                </button>
                            </div>
                        </div>

                        {creationMode === 'clone' && versions.length > 0 && (
                            <div className="field-group" style={{ margin: 0 }}>
                                <div className="field-label">Copy From Version</div>
                                <select
                                    className="field-input"
                                    value={effectiveSourceId}
                                    onChange={(e) => setSourceVersionId(e.target.value)}
                                >
                                    {versions.map((v) => (
                                        <option key={v.id} value={v.id}>
                                            {v.isDefault ? `★ ${v.name} (Default)` : v.name}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        )}

                        {creationMode === 'import' && (
                            <div className="field-group" style={{ margin: 0 }}>
                                <div className="field-label">Upload PDF or Word (.docx) Resume</div>
                                <div
                                    className="tailor-drop-compact"
                                    style={{ marginTop: 0, borderColor: formErrors.file ? '#dc2626' : undefined, backgroundColor: formErrors.file ? '#fef2f2' : undefined }}
                                    onClick={() => fileInputRef.current?.click()}
                                >
                                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>{pdfFile ? <><FileTextIcon size={14} /> {pdfFile.name}</> : 'Click to select a PDF or DOCX file'}</span>
                                    <input
                                        ref={fileInputRef}
                                        type="file"
                                        accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                                        style={{ display: 'none' }}
                                        onChange={(e) => {
                                            if (formErrors.file) setFormErrors((prev) => ({ ...prev, file: null }));
                                            handleFileSelect(e);
                                        }}
                                    />
                                </div>
                                {formErrors.file && <div role="alert" className="field-error-msg">{formErrors.file}</div>}
                            </div>
                        )}

                        {!canCreateMore && (
                            <div className="field-group" style={{ margin: 0 }}>
                                <div className="field-label">Version to Replace</div>
                                <select
                                    className="field-input"
                                    value={effectiveReplaceId}
                                    onChange={(e) => setReplaceVersionId(e.target.value)}
                                >
                                    {versions.map((v) => (
                                        <option key={v.id} value={v.id}>
                                            {v.isDefault ? `★ ${v.name} (Default)` : v.name}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        )}

                        <div className="field-group" style={{ margin: 0 }}>
                            <div className="field-label">CV File Name (Version Name)</div>
                            <input
                                className={`field-input${formErrors.name ? ' field-input--error' : ''}`}
                                aria-invalid={Boolean(formErrors.name)}
                                placeholder="e.g. John_Doe_Backend_CV.pdf"
                                value={name}
                                onChange={(e) => {
                                    setName(e.target.value);
                                    if (formErrors.name) setFormErrors((prev) => ({ ...prev, name: null }));
                                }}
                            />
                            {formErrors.name && <div role="alert" className="field-error-msg">{formErrors.name}</div>}
                            {isDuplicateName && (
                                <div
                                    role="status"
                                    data-testid="duplicate-cv-name-warning"
                                    style={{
                                        marginTop: '6px',
                                        fontSize: '12px',
                                        lineHeight: 1.4,
                                        color: '#92400e',
                                        backgroundColor: '#fffbeb',
                                        border: '1px solid #fde68a',
                                        borderRadius: '6px',
                                        padding: '6px 10px',
                                    }}
                                >
                                    This name is already used. You can rename it above, or continue to save automatically as{' '}
                                    <strong>{autoIncrementedName}</strong>.
                                </div>
                            )}
                        </div>

                        <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', cursor: 'pointer' }}>
                            <input
                                type="checkbox"
                                checked={setAsDefault}
                                onChange={(e) => setSetAsDefault(e.target.checked)}
                            />
                            Set as active default CV (used by Job Fit &amp; AI)
                        </label>
                    </div>

                    <div className="modal-footer" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', padding: '12px 20px', borderTop: '1px solid var(--border)' }}>
                        <button type="button" className="btn" onClick={onClose}>Cancel</button>
                        <button type="submit" className="btn btn-primary" disabled={isSubmitting}>
                            {isSubmitting ? 'Saving…' : effectiveReplaceId ? 'Replace Version' : 'Create Version'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
        </ModalPortal>
    );
};

export default NewCvVersionModal;
