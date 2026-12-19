import React, { useState } from 'react';
import ReactQuill from 'react-quill';
import 'react-quill/dist/quill.snow.css';
import { useConfirm } from './ConfirmProvider';
import InlineSpinner from './InlineSpinner';

const QUILL_MODULES = {
    toolbar: [
        ['bold', 'italic', 'underline', 'strike'],
        [{ color: [] }, { background: [] }],
        [{ list: 'ordered' }, { list: 'bullet' }],
        ['link', 'clean'],
    ],
};

const EditableCVField = ({ title, value, onChange, extraActions = null, compact = false, loading = false }) => {
    const confirm = useConfirm();
    const [isEditing, setIsEditing] = useState(false);
    const [tempValue, setTempValue] = useState(value || '');

    const handleSave = () => {
        onChange(tempValue);
        setIsEditing(false);
    };

    const handleClear = async () => {
        if (await confirm('Are you sure you want to clear this section?')) {
            setTempValue('');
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
                <div className="card-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>{title}</span>
                    <div className="btn-group">
                        <button type="button" className="btn btn-primary btn-sm" onClick={handleSave}>Save</button>
                        <button type="button" className="btn btn-sm" onClick={() => setIsEditing(false)}>Cancel</button>
                    </div>
                </div>
                <div style={{ borderRadius: 'var(--r)', overflow: 'hidden' }}>
                    <ReactQuill
                        theme="snow"
                        value={tempValue}
                        onChange={setTempValue}
                        modules={QUILL_MODULES}
                        style={{ minHeight: compact ? '120px' : '150px', backgroundColor: 'var(--bg)', color: 'var(--t1)' }}
                    />
                </div>
            </div>
        );
    }

    return (
        <div className={`card profile-span view-mode ${compact ? 'cv-field-compact' : ''}`}>
            <div className="card-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                <span>{title}</span>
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
