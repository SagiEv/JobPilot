import React, { useState } from 'react';
import ReactQuill from 'react-quill';
import 'react-quill/dist/quill.snow.css';
import { useConfirm } from './ConfirmProvider';
import { useToast } from './ToastProvider';
import InlineSpinner from './InlineSpinner';
import { validateCvSectionHtml } from '../utils/inputValidation';

const QUILL_MODULES = {
    toolbar: [
        ['bold', 'italic', 'underline', 'strike'],
        [{ color: [] }, { background: [] }],
        [{ list: 'ordered' }, { list: 'bullet' }],
        ['link', 'clean'],
    ],
};

const EditableCVField = ({
    title,
    value,
    onChange,
    extraActions = null,
    dragHandle = null,
    wrapperProps = {},
    className = '',
    compact = false,
    loading = false,
}) => {
    const confirm = useConfirm();
    const { addToast } = useToast() || {};
    const [isEditing, setIsEditing] = useState(false);
    const [tempValue, setTempValue] = useState(value || '');
    const [validationError, setValidationError] = useState(null);

    const handleSave = () => {
        const check = validateCvSectionHtml(tempValue, { label: title, minLen: 3 });
        if (!check.valid) {
            setValidationError(check.error);
            addToast?.(check.error, 'warn');
            return;
        }
        setValidationError(null);
        onChange(check.isEmpty ? '' : tempValue);
        setIsEditing(false);
    };

    const handleClear = async () => {
        if (await confirm('Are you sure you want to clear this section?')) {
            setTempValue('');
            setValidationError(null);
            onChange('');
            setIsEditing(false);
        }
    };

    if (loading) {
        return (
            <div className={`card profile-span view-mode ${compact ? 'cv-field-compact' : ''}`}>
                <div className="card-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <span>{title}</span>
                </div>
                <div className="section-inline-loader section-inline-loader--compact">
                    <InlineSpinner size="sm" label={`Loading ${title}`} />
                </div>
            </div>
        );
    }

    if (isEditing) {
        return (
            <div className={`card profile-span ${compact ? 'cv-field-compact' : ''}`}>
                <div className="card-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <span>{title}</span>
                    <div className="tile-actions" style={{ position: 'static', opacity: 1, display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <button
                            type="button"
                            className="action-btn save"
                            title={`Save ${title}`}
                            aria-label="Save"
                            onClick={handleSave}
                        >
                            <svg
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
                                <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
                                <polyline points="17 21 17 13 7 13 7 21" />
                                <polyline points="7 3 7 8 15 8" />
                            </svg>
                        </button>
                        <button
                            type="button"
                            className="action-btn cancel"
                            title={`Cancel editing ${title}`}
                            aria-label="Cancel"
                            onClick={() => { setValidationError(null); setIsEditing(false); }}
                        >
                            ✕
                        </button>
                    </div>
                </div>
                {validationError && (
                    <div
                        role="alert"
                        style={{
                            color: '#b91c1c',
                            backgroundColor: '#fef2f2',
                            border: '1px solid #fecaca',
                            borderRadius: '6px',
                            padding: '6px 10px',
                            fontSize: '12px',
                            marginBottom: '8px',
                        }}
                    >
                        {validationError}
                    </div>
                )}
                <div style={{ borderRadius: 'var(--r)', overflow: 'hidden', border: validationError ? '1.5px solid #dc2626' : undefined }}>
                    <ReactQuill
                        theme="snow"
                        value={tempValue}
                        onChange={(nextVal) => {
                            setTempValue(nextVal);
                            if (validationError) setValidationError(null);
                        }}
                        modules={QUILL_MODULES}
                        style={{ minHeight: compact ? '120px' : '150px', backgroundColor: 'var(--bg)', color: 'var(--t1)' }}
                    />
                </div>
            </div>
        );
    }

    return (
        <div
            {...wrapperProps}
            className={`card profile-span view-mode ${compact ? 'cv-field-compact' : ''} ${className}`.trim()}
        >
            <div className="card-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    {dragHandle}
                    <span>{title}</span>
                </span>
                <div className="tile-actions" style={{ position: 'static', opacity: 1, display: 'flex', alignItems: 'center', gap: '8px' }}>
                    {extraActions}
                    <button
                        type="button"
                        className="action-btn edit"
                        title={`Edit ${title}`}
                        aria-label={`Edit ${title}`}
                        onClick={() => {
                            setTempValue(value || '');
                            setIsEditing(true);
                        }}
                    >
                        ✎
                    </button>
                    <button
                        type="button"
                        className="action-btn delete"
                        title={`Clear ${title}`}
                        aria-label={`Clear ${title}`}
                        onClick={handleClear}
                    >
                        ✕
                    </button>
                </div>
            </div>
            <div
                className="experience-display-text"
                dangerouslySetInnerHTML={{ __html: value || '<p style="color:#aaa">Empty</p>' }}
            />
        </div>
    );
};

export default EditableCVField;
