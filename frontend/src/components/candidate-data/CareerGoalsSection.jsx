import React, { useState, useMemo } from 'react';
import ExperienceEditor from '../ExperienceEditor';
import InlineSpinner from '../InlineSpinner';
import { AlertTriangleIcon } from '../Icons';
import { useToast } from '../ToastProvider';
import { validateEntityName } from '../../utils/inputValidation';

const parseRolesList = (rolesStr = '') => {
    if (!rolesStr || typeof rolesStr !== 'string') return [];
    const seen = new Set();
    const out = [];
    rolesStr.split(',').forEach((part) => {
        const cleaned = part.trim().replace(/\s+/g, ' ');
        if (!cleaned) return;
        const key = cleaned.toLowerCase();
        if (!seen.has(key)) {
            seen.add(key);
            out.push(cleaned);
        }
    });
    return out;
};

const CareerGoalsSection = ({ profile, loading, error, onProfileChange }) => {
    const { addToast } = useToast() || {};
    const [roleDraft, setRoleDraft] = useState('');
    const [roleError, setRoleError] = useState('');

    const roleTags = useMemo(() => parseRolesList(profile.roles), [profile.roles]);

    const commitRoles = (rawText, { silentOnEmpty = false } = {}) => {
        const parts = String(rawText || '').split(',');
        const nextTags = [...roleTags];
        const seen = new Set(nextTags.map((t) => t.toLowerCase()));
        let firstError = null;
        let addedCount = 0;
        let duplicateCount = 0;

        for (const rawPart of parts) {
            const trimmed = rawPart.trim();
            if (!trimmed) {
                if (parts.length === 1 && !silentOnEmpty) {
                    firstError = rawPart.length > 0
                        ? 'Target role cannot be blank or spaces only.'
                        : 'Enter a target role to add.';
                }
                continue;
            }
            const check = validateEntityName(trimmed, {
                label: 'Target role',
                required: true,
                minLen: 2,
                maxLen: 80,
                requireLetter: true,
            });
            if (!check.valid) {
                if (!firstError) firstError = check.error;
                continue;
            }
            const normalizedKey = check.value.toLowerCase();
            if (seen.has(normalizedKey)) {
                duplicateCount += 1;
                continue;
            }
            seen.add(normalizedKey);
            nextTags.push(check.value);
            addedCount += 1;
        }

        if (addedCount > 0) {
            onProfileChange('roles', nextTags.join(', '));
            setRoleDraft('');
            setRoleError('');
            return true;
        }

        if (firstError) {
            setRoleError(firstError);
            addToast?.(firstError, 'warn');
            return false;
        }

        if (duplicateCount > 0 && !silentOnEmpty) {
            const msg = 'That target role is already added.';
            setRoleError(msg);
            addToast?.(msg, 'warn');
            setRoleDraft('');
            return false;
        }

        return false;
    };

    const handleRoleInputChange = (e) => {
        const val = e.target.value;
        if (roleError) setRoleError('');
        if (val.includes(',')) {
            const segments = val.split(',');
            const remainder = segments.pop() || '';
            const toCommit = segments.join(',');
            if (toCommit.trim()) {
                commitRoles(toCommit, { silentOnEmpty: true });
            }
            setRoleDraft(remainder.trimStart());
            return;
        }
        setRoleDraft(val);
    };

    const handleRoleKeyDown = (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            commitRoles(roleDraft);
        } else if (e.key === 'Backspace' && !roleDraft && roleTags.length > 0) {
            e.preventDefault();
            const next = roleTags.slice(0, -1);
            onProfileChange('roles', next.join(', '));
        }
    };

    const handleRolePaste = (e) => {
        const pasted = e.clipboardData?.getData('text/plain') || '';
        if (pasted.includes(',') || pasted.includes('\n')) {
            e.preventDefault();
            const combined = [roleDraft, pasted.replace(/\r?\n/g, ',')].filter(Boolean).join(',');
            commitRoles(combined, { silentOnEmpty: true });
        }
    };

    const handleRemoveRole = (indexToRemove) => {
        const next = roleTags.filter((_, idx) => idx !== indexToRemove);
        onProfileChange('roles', next.join(', '));
    };

    if (error) {
        return (
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '220px' }}>
                <div style={{ textAlign: 'center', color: '#ff6b6b' }}>
                    <div style={{ marginBottom: '12px' }}><AlertTriangleIcon size={28} /></div>
                    <p>{error}</p>
                </div>
            </div>
        );
    }

    return (
        <div className="card candidate-section-card">
            <div className="card-title">Career &amp; Goals</div>
            {loading ? (
                <div className="section-inline-loader">
                    <InlineSpinner size="md" label="Loading career and goals" />
                    <span>Loading career &amp; goals…</span>
                </div>
            ) : (
                <>
                    <div className="field-group target-roles-section">
                        <div className="target-roles-header">
                            <div className="field-label" style={{ margin: 0 }}>Target Roles</div>
                            <span className="target-roles-hint">Press Enter or comma to add tags</span>
                        </div>
                        <div className="target-roles-input-row">
                            <input
                                className={`field-input target-roles-input${roleError ? ' field-input--error' : ''}`}
                                aria-label="Target Roles"
                                aria-invalid={Boolean(roleError)}
                                value={roleDraft}
                                placeholder="e.g. Backend Engineer, Full Stack Developer..."
                                onChange={handleRoleInputChange}
                                onKeyDown={handleRoleKeyDown}
                                onPaste={handleRolePaste}
                                onBlur={() => {
                                    if (roleDraft.trim()) {
                                        commitRoles(roleDraft, { silentOnEmpty: true });
                                    }
                                }}
                                dir="auto"
                            />
                            <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                onClick={() => commitRoles(roleDraft)}
                            >
                                Add
                            </button>
                        </div>
                        {roleError && <div role="alert" className="field-error-msg">{roleError}</div>}
                        <div className="target-roles-tags" aria-label="Selected target roles">
                            {roleTags.length > 0 ? (
                                roleTags.map((role, idx) => (
                                    <span key={`${role.toLowerCase()}-${idx}`} className="target-role-pill">
                                        <span>{role}</span>
                                        <button
                                            type="button"
                                            className="tag-delete-btn"
                                            aria-label={`Remove ${role}`}
                                            onClick={() => handleRemoveRole(idx)}
                                        >
                                            ✕
                                        </button>
                                    </span>
                                ))
                            ) : (
                                <span className="empty-hint" style={{ fontSize: '12px' }}>
                                    No target roles added yet — add roles to guide Role-Fit scoring and CV Tailoring.
                                </span>
                            )}
                        </div>
                    </div>

                    <div className="career-positions-grid">
                        <div className="career-position-panel career-position-panel--current">
                            <ExperienceEditor
                                experiences={profile.experiences || []}
                                onChange={(newExps) => onProfileChange('experiences', newExps)}
                                status="current"
                            />
                        </div>

                        <div className="career-position-panel career-position-panel--previous">
                            <ExperienceEditor
                                experiences={profile.experiences || []}
                                onChange={(newExps) => onProfileChange('experiences', newExps)}
                                status="previous"
                            />
                        </div>
                    </div>
                </>
            )}
        </div>
    );
};

export default CareerGoalsSection;
