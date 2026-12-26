import React, { useState, useMemo } from 'react';
import { useRolesBank } from '../hooks/useRolesBank';
import { useToast } from './ToastProvider';
import { useConfirm } from './ConfirmProvider';
import PositionCombobox from './PositionCombobox';
import { validateEntityName } from '../utils/inputValidation';

export const MAX_PAST_POSITIONS = 5;

const resolveRoleLabel = (exp, rolesBank = []) => {
    if (!exp) return '';
    if (typeof exp.custom_role === 'string' && exp.custom_role.trim()) {
        return exp.custom_role.trim();
    }
    if (typeof exp.role_name === 'string' && exp.role_name.trim()) {
        return exp.role_name.trim();
    }
    if (exp.roles_dictionary?.name) {
        return exp.roles_dictionary.name;
    }
    if (exp.role_id) {
        const found = (rolesBank || []).find((r) => String(r.id) === String(exp.role_id));
        if (found?.name) return found.name;
    }
    return '';
};

const formatDurationBetween = (startStr, endStr = null) => {
    if (!startStr) return '';
    const start = new Date(startStr);
    const end = endStr ? new Date(endStr) : new Date();
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return '';
    if (start > end) return endStr ? '' : 'Start date in future';

    let months = (end.getFullYear() - start.getFullYear()) * 12 + (end.getMonth() - start.getMonth());
    if (months <= 0) return endStr ? '< 1 mo' : 'Just started';
    const years = Math.floor(months / 12);
    const remMonths = months % 12;

    const yearStr = years > 0 ? `${years} yr${years > 1 ? 's' : ''}` : '';
    const monthStr = remMonths > 0 ? `${remMonths} mo${remMonths > 1 ? 's' : ''}` : '';
    if (yearStr && monthStr) return `${yearStr}, ${monthStr}`;
    return yearStr || monthStr;
};

const ExperienceEditor = ({ experiences = [], onChange, status }) => {
    const { data: rawRolesBank = [], isLoading } = useRolesBank();
    const { addToast } = useToast();
    const confirm = useConfirm();

    const rolesBank = useMemo(
        () => (rawRolesBank || []).filter((r) => r && r.category !== 'tag'),
        [rawRolesBank]
    );

    const localExperiences = experiences.filter((exp) => exp.status === status);
    const pastCount = experiences.filter((exp) => exp.status === 'previous').length;

    // Local draft card when user clicks "+ Add Position" so we never write a dummy row to DB
    const [pendingDraft, setPendingDraft] = useState(null);
    const [pendingError, setPendingError] = useState(null);
    const [roleDrafts, setRoleDrafts] = useState({});
    const [roleErrors, setRoleErrors] = useState({});
    const [invalidDateDrafts, setInvalidDateDrafts] = useState({});

    const totalDisplayedCount = localExperiences.length + (pendingDraft ? 1 : 0);
    const isPastAtLimit = status === 'previous' && totalDisplayedCount >= MAX_PAST_POSITIONS;

    const matchRoleIdByName = (title) => {
        const lower = String(title || '').trim().toLowerCase();
        if (!lower) return null;
        const found = rolesBank.find((r) => String(r.name || '').trim().toLowerCase() === lower);
        return found ? found.id : null;
    };

    const handleAdd = async () => {
        if (pendingDraft) {
            addToast('Please fill out the existing experience before adding a new one.', 'error');
            return;
        }

        if (status === 'previous' && pastCount >= MAX_PAST_POSITIONS) {
            addToast(`You can add up to ${MAX_PAST_POSITIONS} past positions.`, 'warn');
            return;
        }

        if (localExperiences.length > 0) {
            const lastExp = localExperiences[localExperiences.length - 1];
            const hasDetails = Boolean(
                lastExp.start_date ||
                lastExp.end_date ||
                (lastExp.years !== null && lastExp.years !== undefined && Number(lastExp.years) > 0)
            );
            if (!hasDetails) {
                addToast('Please fill out the existing experience before adding a new one.', 'error');
                return;
            }
        }

        if (status === 'current' && localExperiences.length >= 1) {
            const buttons = [
                { text: 'Cancel', value: 'cancel', style: 'secondary' },
                ...(pastCount < MAX_PAST_POSITIONS
                    ? [{ text: 'Move to Previous', value: 'move', style: 'secondary' }]
                    : []),
                { text: 'Overwrite', value: 'overwrite', style: 'primary' },
            ];
            const choice = await confirm(
                pastCount >= MAX_PAST_POSITIONS
                    ? `You already have a current role and ${MAX_PAST_POSITIONS}/${MAX_PAST_POSITIONS} past positions. Overwrite your current role?`
                    : 'You already have a current role. What would you like to do?',
                { buttons }
            );

            if (choice === 'cancel' || !choice) return;

            let updated = [...experiences];
            if (choice === 'move') {
                const currentExpIndex = updated.findIndex((e) => e.status === 'current');
                if (currentExpIndex > -1) {
                    updated[currentExpIndex] = { ...updated[currentExpIndex], status: 'previous' };
                }
            } else if (choice === 'overwrite') {
                updated = updated.filter((e) => e.status !== 'current');
            }
            onChange(updated);
        }

        setPendingError(null);
        setPendingDraft({
            role_text: '',
            status,
            years: 0,
            start_date: '',
            end_date: '',
        });
    };

    const handleCommitPendingRole = (rawText, explicitRoleId = null) => {
        if (!pendingDraft) return;
        const check = validateEntityName(rawText, {
            label: 'Position',
            required: true,
            minLen: 2,
            maxLen: 80,
            requireLetter: true,
        });
        if (!check.valid) {
            if (String(rawText || '').trim()) {
                setPendingError(check.error);
            }
            return;
        }
        if (
            status === 'previous' &&
            pendingDraft.start_date &&
            pendingDraft.end_date &&
            pendingDraft.end_date < pendingDraft.start_date
        ) {
            setPendingError('End date cannot be before start date.');
            return;
        }

        const matchedId = explicitRoleId || matchRoleIdByName(check.value);
        const matchedObj = matchedId ? rolesBank.find((r) => String(r.id) === String(matchedId)) : null;
        const newExp = {
            role_id: matchedId || null,
            custom_role: matchedId ? null : check.value,
            roles_dictionary: matchedObj ? { id: matchedObj.id, name: matchedObj.name } : undefined,
            status,
            years: status === 'current' ? (pendingDraft.years ?? 0) : null,
            start_date: pendingDraft.start_date || null,
            end_date: status === 'previous' ? (pendingDraft.end_date || null) : null,
        };
        setPendingDraft(null);
        setPendingError(null);
        onChange([...experiences, newExp]);
    };

    const handleRoleDraftChange = (globalIndex, value) => {
        setRoleDrafts((prev) => ({ ...prev, [globalIndex]: value }));
        if (roleErrors[globalIndex]) {
            setRoleErrors((prev) => {
                const copy = { ...prev };
                delete copy[globalIndex];
                return copy;
            });
        }
    };

    const handleRoleCommit = (index, rawText, explicitRoleId = null) => {
        const filtered = experiences.filter((exp) => exp.status === status);
        const itemToUpdate = filtered[index];
        const globalIndex = experiences.indexOf(itemToUpdate);
        if (globalIndex < 0) return;

        const check = validateEntityName(rawText, {
            label: 'Position',
            required: true,
            minLen: 2,
            maxLen: 80,
            requireLetter: true,
        });
        if (!check.valid) {
            setRoleErrors((prev) => ({ ...prev, [globalIndex]: check.error }));
            return;
        }

        setRoleErrors((prev) => {
            if (!(globalIndex in prev)) return prev;
            const copy = { ...prev };
            delete copy[globalIndex];
            return copy;
        });
        setRoleDrafts((prev) => {
            if (!(globalIndex in prev)) return prev;
            const copy = { ...prev };
            delete copy[globalIndex];
            return copy;
        });

        const currentLabel = resolveRoleLabel(itemToUpdate, rolesBank);
        if (check.value === currentLabel) return;

        const matchedId = explicitRoleId || matchRoleIdByName(check.value);
        const matchedObj = matchedId ? rolesBank.find((r) => String(r.id) === String(matchedId)) : null;
        const updated = [...experiences];
        updated[globalIndex] = {
            ...itemToUpdate,
            role_id: matchedId || null,
            custom_role: matchedId ? null : check.value,
            roles_dictionary: matchedObj ? { id: matchedObj.id, name: matchedObj.name } : undefined,
        };
        onChange(updated);
    };

    const handleUpdate = (index, field, value) => {
        const filtered = experiences.filter((exp) => exp.status === status);
        const itemToUpdate = filtered[index];
        const globalIndex = experiences.indexOf(itemToUpdate);

        if (globalIndex > -1) {
            const draft = invalidDateDrafts[globalIndex] || {};
            const nextItem = { ...experiences[globalIndex], ...draft, [field]: value };
            if (status === 'previous' && nextItem.start_date && nextItem.end_date && nextItem.end_date < nextItem.start_date) {
                setInvalidDateDrafts((prev) => ({
                    ...prev,
                    [globalIndex]: { start_date: nextItem.start_date, end_date: nextItem.end_date },
                }));
                return;
            }
            setInvalidDateDrafts((prev) => {
                if (!(globalIndex in prev)) return prev;
                const copy = { ...prev };
                delete copy[globalIndex];
                return copy;
            });
            const updated = [...experiences];
            updated[globalIndex] = nextItem;
            onChange(updated);
        }
    };

    const handleRemove = (index) => {
        const filtered = experiences.filter((exp) => exp.status === status);
        const itemToRemove = filtered[index];
        const globalIndex = experiences.indexOf(itemToRemove);

        if (globalIndex > -1) {
            const updated = experiences.filter((_, i) => i !== globalIndex);
            setRoleDrafts({});
            setRoleErrors({});
            setInvalidDateDrafts({});
            onChange(updated);
        }
    };

    return (
        <div className={`experience-editor experience-editor--${status}`} style={{ marginTop: '20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', gap: '8px' }}>
                <div className="field-label experience-editor__title" style={{ margin: 0 }}>
                    <span className={`experience-status-dot experience-status-dot--${status}`} aria-hidden="true" />
                    <span>{status === 'current' ? 'Current Position' : 'Past Positions'}</span>
                    {status === 'previous' && (
                        <span className="experience-count-pill" aria-label={`${totalDisplayedCount} of ${MAX_PAST_POSITIONS} past positions`}>
                            {totalDisplayedCount} / {MAX_PAST_POSITIONS}
                        </span>
                    )}
                </div>
                <button
                    type="button"
                    className={`btn btn-sm ${status === 'current' ? 'btn-position-current' : 'btn-position-previous'}`}
                    onClick={handleAdd}
                    disabled={isPastAtLimit}
                    title={isPastAtLimit ? `Maximum of ${MAX_PAST_POSITIONS} past positions reached` : undefined}
                >
                    + Add Position
                </button>
            </div>

            {totalDisplayedCount === 0 && status === 'current' && (
                <div className="experience-junior-badge">
                    Junior
                    <span
                        title="It looks like you're at the beginning of your journey. Add a position to get started, or keep it this way if you're a junior!"
                        className="experience-junior-badge__info"
                    >
                        i
                    </span>
                </div>
            )}

            {totalDisplayedCount === 0 && status === 'previous' && (
                <p className="empty-hint" style={{ margin: '6px 0 0', fontSize: '12.5px' }}>
                    No past positions added yet — optional for juniors or career starters (up to {MAX_PAST_POSITIONS}).
                </p>
            )}

            {localExperiences.map((exp, index) => {
                const gIdx = experiences.indexOf(exp);
                const roleValue = gIdx in roleDrafts ? roleDrafts[gIdx] : resolveRoleLabel(exp, rolesBank);
                const roleErr = roleErrors[gIdx] || null;
                const draftDates = invalidDateDrafts[gIdx] || {};
                const startVal = draftDates.start_date !== undefined ? draftDates.start_date : exp.start_date;
                const endVal = draftDates.end_date !== undefined ? draftDates.end_date : exp.end_date;
                const isInvalidRange = Boolean(status === 'previous' && startVal && endVal && endVal < startVal);
                const durationLabel =
                    status === 'current'
                        ? formatDurationBetween(exp.start_date)
                        : (!isInvalidRange && startVal && endVal ? formatDurationBetween(startVal, endVal) : '');

                return (
                    <div key={exp.id ?? `exp-${gIdx}`} className={`field-group animate-slide-down experience-item-card experience-item-card--${status}`}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px', marginBottom: '10px' }}>
                            <div style={{ flex: 1, minWidth: 0 }}>
                                <div className="field-label" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                                    <span>Position</span>
                                    {status === 'previous' && durationLabel && (
                                        <span className="experience-duration-pill">{durationLabel}</span>
                                    )}
                                </div>
                                <PositionCombobox
                                    value={roleValue}
                                    options={rolesBank}
                                    loading={isLoading}
                                    error={roleErr}
                                    ariaLabel={status === 'current' ? 'Current Position' : `Past Position ${index + 1}`}
                                    onChange={(val) => handleRoleDraftChange(gIdx, val)}
                                    onCommit={(val, matchedId) => handleRoleCommit(index, val, matchedId)}
                                />
                            </div>
                            <button
                                type="button"
                                className="action-btn delete"
                                aria-label="Remove position"
                                title="Remove position"
                                onClick={() => handleRemove(index)}
                                style={{ marginTop: '20px', flexShrink: 0 }}
                            >
                                ✕
                            </button>
                        </div>

                        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
                            {status === 'current' ? (
                                <>
                                    <div style={{ flex: 1, minWidth: '140px' }}>
                                        <div className="field-label">Years of Experience (Manual)</div>
                                        <input
                                            type="number"
                                            className="field-input"
                                            min="0"
                                            max="50"
                                            value={exp.years !== null && exp.years !== undefined ? exp.years : ''}
                                            onChange={(e) => {
                                                const raw = e.target.value;
                                                if (raw === '') {
                                                    handleUpdate(index, 'years', null);
                                                    return;
                                                }
                                                const parsed = parseInt(raw, 10);
                                                if (Number.isFinite(parsed)) {
                                                    handleUpdate(index, 'years', Math.max(0, Math.min(50, parsed)));
                                                }
                                            }}
                                            placeholder="e.g. 0"
                                        />
                                    </div>
                                    <div style={{ flex: 1, minWidth: '140px' }}>
                                        <div className="field-label">Start Date (Optional)</div>
                                        <input
                                            type="date"
                                            className="field-input"
                                            value={exp.start_date ? exp.start_date.split('T')[0] : ''}
                                            onChange={(e) => handleUpdate(index, 'start_date', e.target.value || null)}
                                        />
                                    </div>
                                    {exp.start_date && durationLabel && (
                                        <div style={{ flex: '1 1 100%', fontSize: '0.85em', color: 'var(--t2)' }}>
                                            Dynamic duration: <strong>{durationLabel}</strong>
                                        </div>
                                    )}
                                </>
                            ) : (
                                <>
                                    <div style={{ flex: 1, minWidth: '140px' }}>
                                        <div className="field-label">Start Date</div>
                                        <input
                                            type="date"
                                            className={`field-input${isInvalidRange ? ' field-input--error' : ''}`}
                                            aria-invalid={isInvalidRange}
                                            value={startVal ? startVal.split('T')[0] : ''}
                                            onChange={(e) => handleUpdate(index, 'start_date', e.target.value || null)}
                                        />
                                    </div>
                                    <div style={{ flex: 1, minWidth: '140px' }}>
                                        <div className="field-label">End Date</div>
                                        <input
                                            type="date"
                                            className={`field-input${isInvalidRange ? ' field-input--error' : ''}`}
                                            aria-invalid={isInvalidRange}
                                            value={endVal ? endVal.split('T')[0] : ''}
                                            onChange={(e) => handleUpdate(index, 'end_date', e.target.value || null)}
                                        />
                                    </div>
                                    {isInvalidRange && (
                                        <div role="alert" className="field-error-msg" style={{ flex: '1 1 100%' }}>
                                            End date cannot be before start date.
                                        </div>
                                    )}
                                </>
                            )}
                        </div>
                    </div>
                );
            })}

            {pendingDraft && (
                <div className={`field-group animate-slide-down experience-item-card experience-item-card--${status} experience-item-card--draft`}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px', marginBottom: '10px' }}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                            <div className="field-label">Position</div>
                            <PositionCombobox
                                autoFocus
                                value={pendingDraft.role_text}
                                options={rolesBank}
                                loading={isLoading}
                                error={pendingError}
                                ariaLabel={status === 'current' ? 'New Current Position' : 'New Past Position'}
                                onChange={(val) => {
                                    setPendingDraft((prev) => (prev ? { ...prev, role_text: val } : prev));
                                    if (pendingError) setPendingError(null);
                                }}
                                onCommit={(val, matchedId) => handleCommitPendingRole(val, matchedId)}
                            />
                        </div>
                        <button
                            type="button"
                            className="action-btn delete"
                            aria-label="Cancel new position"
                            title="Cancel"
                            onClick={() => {
                                setPendingDraft(null);
                                setPendingError(null);
                            }}
                            style={{ marginTop: '20px', flexShrink: 0 }}
                        >
                            ✕
                        </button>
                    </div>

                    <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
                        {status === 'current' ? (
                            <>
                                <div style={{ flex: 1, minWidth: '140px' }}>
                                    <div className="field-label">Years of Experience (Manual)</div>
                                    <input
                                        type="number"
                                        className="field-input"
                                        min="0"
                                        max="50"
                                        value={pendingDraft.years ?? ''}
                                        onChange={(e) => setPendingDraft((prev) => ({
                                            ...prev,
                                            years: e.target.value === '' ? null : Math.max(0, Math.min(50, parseInt(e.target.value, 10) || 0)),
                                        }))}
                                        placeholder="e.g. 0"
                                    />
                                </div>
                                <div style={{ flex: 1, minWidth: '140px' }}>
                                    <div className="field-label">Start Date (Optional)</div>
                                    <input
                                        type="date"
                                        className="field-input"
                                        value={pendingDraft.start_date || ''}
                                        onChange={(e) => setPendingDraft((prev) => ({ ...prev, start_date: e.target.value || '' }))}
                                    />
                                </div>
                            </>
                        ) : (
                            <>
                                <div style={{ flex: 1, minWidth: '140px' }}>
                                    <div className="field-label">Start Date</div>
                                    <input
                                        type="date"
                                        className="field-input"
                                        value={pendingDraft.start_date || ''}
                                        onChange={(e) => setPendingDraft((prev) => ({ ...prev, start_date: e.target.value || '' }))}
                                    />
                                </div>
                                <div style={{ flex: 1, minWidth: '140px' }}>
                                    <div className="field-label">End Date</div>
                                    <input
                                        type="date"
                                        className="field-input"
                                        value={pendingDraft.end_date || ''}
                                        onChange={(e) => setPendingDraft((prev) => ({ ...prev, end_date: e.target.value || '' }))}
                                    />
                                </div>
                            </>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};

export default ExperienceEditor;
