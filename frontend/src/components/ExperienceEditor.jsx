import React, { useState, useMemo } from 'react';
import { useRolesBank } from '../hooks/useRolesBank';
import { useToast } from './ToastProvider';
import { useConfirm } from './ConfirmProvider';

const ExperienceEditor = ({ experiences = [], onChange, status }) => {
    const { data: rolesBank = [], isLoading } = useRolesBank();
    const { addToast } = useToast();
    const confirm = useConfirm();
    const localExperiences = experiences.filter(exp => exp.status === status);
    const [showAll, setShowAll] = useState(false);
    const [invalidDateDrafts, setInvalidDateDrafts] = useState({});

    // Calculate the most recent previous experience to display by default
    const mostRecentIndex = useMemo(() => {
        if (status !== 'previous' || localExperiences.length === 0) return -1;
        let latestIdx = 0;
        let latestDate = 0;
        localExperiences.forEach((exp, i) => {
            const dateVal = exp.end_date ? new Date(exp.end_date).getTime() : (exp.start_date ? new Date(exp.start_date).getTime() : 0);
            if (dateVal > latestDate) {
                latestDate = dateVal;
                latestIdx = i;
            }
        });
        return latestIdx;
    }, [localExperiences, status]);

    const handleAdd = async () => {
        if (localExperiences.length > 0) {
            const lastExp = localExperiences[localExperiences.length - 1];
            const isFilled = lastExp.start_date || lastExp.end_date || (lastExp.years !== null && lastExp.years !== undefined && lastExp.years > 0);
            if (!isFilled) {
                addToast("Please fill out the existing experience before adding a new one.", "error");
                return;
            }
        }

        if (status === 'current' && localExperiences.length >= 1) {
            const choice = await confirm(
                "You already have a current role. What would you like to do?",
                {
                    buttons: [
                        { text: 'Cancel', value: 'cancel', style: 'secondary' },
                        { text: 'Move to Previous', value: 'move', style: 'secondary' },
                        { text: 'Overwrite', value: 'overwrite', style: 'primary' }
                    ]
                }
            );

            if (choice === 'cancel' || !choice) return;

            let updated = [...experiences];
            if (choice === 'move') {
                const currentExpIndex = updated.findIndex(e => e.status === 'current');
                if (currentExpIndex > -1) {
                    updated[currentExpIndex] = { ...updated[currentExpIndex], status: 'previous' };
                }
            } else if (choice === 'overwrite') {
                updated = updated.filter(e => e.status !== 'current');
            }

            const newExp = {
                role_id: rolesBank.length > 0 ? rolesBank[0].id : '',
                status: 'current',
                years: 0,
                start_date: '',
                end_date: ''
            };
            updated.push(newExp);
            onChange(updated);
            return;
        }

        const newExp = {
            role_id: rolesBank.length > 0 ? rolesBank[0].id : '',
            status,
            years: 0,
            start_date: '',
            end_date: ''
        };
        const updated = [...experiences, newExp];
        onChange(updated);
    };

    const handleUpdate = (index, field, value) => {
        const filtered = experiences.filter(exp => exp.status === status);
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
        const filtered = experiences.filter(exp => exp.status === status);
        const itemToRemove = filtered[index];
        const globalIndex = experiences.indexOf(itemToRemove);
        
        if (globalIndex > -1) {
            const updated = experiences.filter((_, i) => i !== globalIndex);
            onChange(updated);
        }
    };

    const calculateDuration = (start) => {
        if (!start) return '';
        const startDate = new Date(start);
        const now = new Date();
        if (startDate > now) return 'Start date in future';
        let months = (now.getFullYear() - startDate.getFullYear()) * 12;
        months -= startDate.getMonth();
        months += now.getMonth();
        if (months <= 0) return 'Just started';
        const years = Math.floor(months / 12);
        const remainingMonths = months % 12;
        
        const yearStr = years > 0 ? `${years} year${years > 1 ? 's' : ''}` : '';
        const monthStr = remainingMonths > 0 ? `${remainingMonths} month${remainingMonths > 1 ? 's' : ''}` : '';
        
        if (yearStr && monthStr) return `${yearStr}, ${monthStr}`;
        if (yearStr) return yearStr;
        return monthStr;
    };

    return (
        <div className={`experience-editor experience-editor--${status}`} style={{ marginTop: '20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                <div className="field-label experience-editor__title" style={{ margin: 0 }}>
                    <span className={`experience-status-dot experience-status-dot--${status}`} aria-hidden="true" />
                    <span>{status === 'current' ? 'Current Position' : 'Past Positions'}</span>
                </div>
                <button
                    type="button"
                    className={`btn btn-sm ${status === 'current' ? 'btn-position-current' : 'btn-position-previous'}`}
                    onClick={handleAdd}
                >
                    + Add Position
                </button>
            </div>
            
            {localExperiences.length === 0 && status === 'current' && (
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

            {localExperiences.length === 0 && status === 'previous' && (
                <p className="empty-hint" style={{ margin: '6px 0 0', fontSize: '12.5px' }}>
                    No past positions added yet — optional for juniors or career starters.
                </p>
            )}
            
            {localExperiences.map((exp, index) => {
                if (status === 'previous' && !showAll && localExperiences.length > 1 && index !== mostRecentIndex) {
                    return null;
                }
                
                return (
                    <div key={index} className={`field-group animate-slide-down experience-item-card experience-item-card--${status}`}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px' }}>
                        <div style={{ flex: 1, marginRight: '10px' }}>
                            <div className="field-label">Position</div>
                            <select 
                                className="field-input" 
                                value={exp.role_id || ''}
                                onChange={(e) => handleUpdate(index, 'role_id', parseInt(e.target.value, 10))}
                            >
                                <option value="" disabled>Select a position...</option>
                                {isLoading ? (
                                    <option value="" disabled>Loading positions...</option>
                                ) : (
                                    rolesBank.map(role => (
                                        <option key={role.id} value={role.id}>{role.name}</option>
                                    ))
                                )}
                            </select>
                        </div>
                        <button className="action-btn delete" onClick={() => handleRemove(index)} style={{ alignSelf: 'flex-end', marginBottom: '4px' }}>✕</button>
                    </div>

                    <div style={{ display: 'flex', gap: '15px', flexWrap: 'wrap' }}>
                        {status === 'current' ? (
                            <>
                                <div style={{ flex: 1, minWidth: '150px' }}>
                                    <div className="field-label">Years of Experience (Manual)</div>
                                    <input 
                                        type="number" 
                                        className="field-input" 
                                        min="0"
                                        value={exp.years !== null && exp.years !== undefined ? exp.years : ''}
                                        onChange={(e) => handleUpdate(index, 'years', e.target.value === '' ? null : parseInt(e.target.value, 10))}
                                        placeholder="e.g. 0"
                                    />
                                </div>
                                <div style={{ flex: 1, minWidth: '150px' }}>
                                    <div className="field-label">Start Date (Optional)</div>
                                    <input 
                                        type="date" 
                                        className="field-input" 
                                        value={exp.start_date ? exp.start_date.split('T')[0] : ''}
                                        onChange={(e) => handleUpdate(index, 'start_date', e.target.value || null)}
                                    />
                                </div>
                                {exp.start_date && (
                                    <div style={{ flex: '1 1 100%', fontSize: '0.9em', color: 'var(--t2)' }}>
                                        Dynamic duration: <strong>{calculateDuration(exp.start_date)}</strong>
                                    </div>
                                )}
                            </>
                        ) : (
                            <>
                                {(() => {
                                    const gIdx = experiences.indexOf(exp);
                                    const draft = invalidDateDrafts[gIdx] || {};
                                    const startVal = draft.start_date !== undefined ? draft.start_date : exp.start_date;
                                    const endVal = draft.end_date !== undefined ? draft.end_date : exp.end_date;
                                    const isInvalidRange = Boolean(startVal && endVal && endVal < startVal);
                                    return (
                                        <>
                                            <div style={{ flex: 1, minWidth: '150px' }}>
                                                <div className="field-label">Start Date</div>
                                                <input 
                                                    type="date" 
                                                    className={`field-input${isInvalidRange ? ' field-input--error' : ''}`}
                                                    aria-invalid={isInvalidRange}
                                                    value={startVal ? startVal.split('T')[0] : ''}
                                                    onChange={(e) => handleUpdate(index, 'start_date', e.target.value || null)}
                                                />
                                            </div>
                                            <div style={{ flex: 1, minWidth: '150px' }}>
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
                                    );
                                })()}
                            </>
                        )}
                    </div>
                </div>
                );
            })}

            {status === 'previous' && localExperiences.length > 1 && (
                <div style={{ textAlign: 'center', marginTop: '10px' }}>
                    <button 
                        type="button"
                        className="btn btn-sm" 
                        onClick={() => setShowAll(!showAll)}
                        style={{ color: 'var(--primary)', backgroundColor: 'transparent', border: 'none', cursor: 'pointer', padding: '5px 10px' }}
                    >
                        {showAll ? '▲ Hide older positions' : `▼ Show all previous positions (${localExperiences.length})`}
                    </button>
                </div>
            )}
        </div>
    );
};

export default ExperienceEditor;
