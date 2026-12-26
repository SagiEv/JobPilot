import React, { useState } from 'react';
import { useToast } from './ToastProvider';
import { hasDuplicateVersionName, resolveUniqueVersionName } from '../utils/cvVersionName';
import { getFriendlyApiError, validateCvFileName } from '../utils/inputValidation';

const suggestTailoredVersionName = (personalInfo, jobMetadata, report) => {
    const parts = [
        personalInfo?.name ? personalInfo.name.split(/\s+/)[0] : null,
        jobMetadata?.company,
        jobMetadata?.roleTitle || report?.job_title,
        'CV',
    ]
        .filter(Boolean)
        .map((p) => String(p).trim().replace(/[\\/:*?"<>|\s]+/g, '_'))
        .filter(Boolean);
    return parts.length > 0 ? `${parts.join('_')}.pdf` : 'Tailored_CV.pdf';
};

const SaveTailoredVersionModal = ({
    isOpen,
    onClose,
    versions = [],
    maxVersions = 10,
    canCreateMore = true,
    draftCvData,
    draftPersonalInfo,
    jobMetadata,
    report,
    onSaveVersion,
    onSaved,
}) => {
    const { addToast } = useToast();
    const defaultSuggested = suggestTailoredVersionName(draftPersonalInfo, jobMetadata, report);

    const [saveMode, setSaveMode] = useState(canCreateMore ? 'new' : 'replace');
    const [versionName, setVersionName] = useState(defaultSuggested);
    const [replaceId, setReplaceId] = useState(versions[0]?.id || '');
    const [setAsDefault, setSetAsDefault] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [nameError, setNameError] = useState('');
    const [prevOpen, setPrevOpen] = useState(isOpen);

    if (isOpen !== prevOpen) {
        setPrevOpen(isOpen);
        if (isOpen) {
            setSaveMode(canCreateMore ? 'new' : 'replace');
            setVersionName(defaultSuggested);
            setReplaceId(versions[0]?.id || '');
            setSetAsDefault(false);
            setNameError('');
        }
    }

    if (!isOpen) return null;

    const effectiveMode = canCreateMore ? saveMode : 'replace';
    const effectiveReplaceId = replaceId || versions[0]?.id || '';
    const excludeId = effectiveMode === 'replace' ? effectiveReplaceId : null;
    const isDuplicateName = hasDuplicateVersionName(versionName, versions, excludeId);
    const autoIncrementedName = isDuplicateName
        ? resolveUniqueVersionName(versionName, versions, excludeId)
        : '';

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!draftCvData) return;
        const cleanName = versionName.trim();
        if (effectiveMode === 'new' || cleanName) {
            const nameCheck = validateCvFileName(versionName, {
                label: 'CV version name',
                required: effectiveMode === 'new',
            });
            if (!nameCheck.valid) {
                setNameError(nameCheck.error);
                addToast(nameCheck.error, 'warn');
                return;
            }
        }
        setNameError('');
        if (effectiveMode === 'replace' && !effectiveReplaceId) {
            addToast('Select a version to replace.', 'warn');
            return;
        }

        setIsSaving(true);
        try {
            const saved = await onSaveVersion({
                name: cleanName || undefined,
                mode: 'tailored',
                cvData: draftCvData,
                source: 'tailored',
                sourceMeta: {
                    company: jobMetadata?.company || '',
                    roleTitle: jobMetadata?.roleTitle || report?.job_title || '',
                },
                setAsDefault,
                replaceVersionId: effectiveMode === 'replace' ? effectiveReplaceId : null,
            });
            addToast(
                effectiveMode === 'replace'
                    ? `Replaced CV version "${saved.name}".`
                    : `Saved "${saved.name}" to your CV versions.`,
                'success'
            );
            onSaved?.(saved);
            onClose();
        } catch (err) {
            const msg = getFriendlyApiError(err, 'Failed to save CV version.');
            addToast(msg, 'error');
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <div
            className="modal-overlay"
            style={{ zIndex: 1100 }}
            role="dialog"
            aria-modal="true"
            aria-label="Save Tailored CV as Version"
            onClick={(e) => {
                if (e.target === e.currentTarget) onClose();
            }}
        >
            <div className="modal" style={{ maxWidth: '460px' }}>
                <div className="modal-header">
                    <h2>Save as CV Version</h2>
                    <button type="button" className="modal-close" onClick={onClose} aria-label="Close">
                        ×
                    </button>
                </div>

                <form onSubmit={handleSubmit}>
                    <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px', color: 'var(--t2)' }}>
                            <span>Saved CV versions</span>
                            <span className="tailor-hint-badge">{versions.length} / {maxVersions} used</span>
                        </div>

                        <div className="tailor-segmented">
                            <button
                                type="button"
                                disabled={!canCreateMore}
                                className={`tailor-seg-btn ${effectiveMode === 'new' ? 'active' : ''}`}
                                style={{ opacity: canCreateMore ? 1 : 0.5 }}
                                onClick={() => setSaveMode('new')}
                            >
                                Save as New
                            </button>
                            <button
                                type="button"
                                disabled={versions.length === 0}
                                className={`tailor-seg-btn ${effectiveMode === 'replace' ? 'active' : ''}`}
                                onClick={() => setSaveMode('replace')}
                            >
                                Replace Existing
                            </button>
                        </div>

                        {!canCreateMore && (
                            <div className="tailor-fallback-pill">
                                Limit of {maxVersions} versions reached — select an existing version to replace.
                            </div>
                        )}

                        {effectiveMode === 'replace' && versions.length > 0 && (
                            <div className="field-group" style={{ margin: 0 }}>
                                <div className="field-label">Version to Replace</div>
                                <select
                                    className="field-input"
                                    value={effectiveReplaceId}
                                    onChange={(e) => setReplaceId(e.target.value)}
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
                            <div className="field-label">
                                {effectiveMode === 'replace' ? 'Version Name (CV File Name)' : 'New Version Name (CV File Name)'}
                            </div>
                            <input
                                className={`field-input${nameError ? ' field-input--error' : ''}`}
                                aria-invalid={Boolean(nameError)}
                                value={versionName}
                                placeholder="e.g. John_Doe_Acme_Backend_CV.pdf"
                                onChange={(e) => {
                                    setVersionName(e.target.value);
                                    if (nameError) setNameError('');
                                }}
                            />
                            {nameError && <div role="alert" className="field-error-msg">{nameError}</div>}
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
                        <button type="submit" className="btn btn-primary" disabled={isSaving}>
                            {isSaving ? 'Saving…' : effectiveMode === 'replace' ? 'Replace Version' : 'Save Version'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};

export default SaveTailoredVersionModal;
