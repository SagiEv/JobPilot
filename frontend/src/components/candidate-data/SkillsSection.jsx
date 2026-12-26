import React, { useState } from 'react';
import InlineSpinner from '../InlineSpinner';
import { useToast } from '../ToastProvider';
import { EditIcon } from '../Icons';
import { validateEntityName, getFriendlyApiError } from '../../utils/inputValidation';

export const SKILL_CATEGORIES = ['Languages', 'Frameworks', 'Tools', 'Soft Skills', 'Other'];

export const normalizeSkillCategory = (rawCategory) => {
    const trimmed = String(rawCategory || '').trim().toLowerCase();
    if (!trimmed) return 'Other';
    const matched = SKILL_CATEGORIES.find((cat) => cat.toLowerCase() === trimmed);
    return matched || 'Other';
};

const CATEGORY_THEME_SLUG = {
    Languages: 'languages',
    Frameworks: 'frameworks',
    Tools: 'tools',
    'Soft Skills': 'soft-skills',
    Other: 'other',
};

const SkillsSection = ({ skills = [], loading, addSkill, updateSkill, deleteSkill }) => {
    const { addToast } = useToast() || {};
    const [newSkillName, setNewSkillName] = useState('');
    const [selectedCategory, setSelectedCategory] = useState('Languages');
    const [skillError, setSkillError] = useState('');
    const [editingSkill, setEditingSkill] = useState(null);
    const [editName, setEditName] = useState('');
    const [editCategory, setEditCategory] = useState('Languages');
    const [editError, setEditError] = useState('');
    const [isSavingEdit, setIsSavingEdit] = useState(false);

    const openEditModal = (skill) => {
        setEditingSkill(skill);
        setEditName(skill.name || '');
        setEditCategory(normalizeSkillCategory(skill.category));
        setEditError('');
    };

    const closeEditModal = () => {
        if (isSavingEdit) return;
        setEditingSkill(null);
        setEditError('');
    };

    const handleSaveEdit = async (e) => {
        e.preventDefault();
        if (!editingSkill || !updateSkill || isSavingEdit) return;

        const check = validateEntityName(editName, {
            label: 'Skill',
            required: true,
            minLen: 1,
            maxLen: 60,
        });
        if (!check.valid) {
            setEditError(check.error);
            addToast?.(check.error, 'warn');
            return;
        }

        if (check.value === editingSkill.name && editCategory === editingSkill.category) {
            setEditingSkill(null);
            return;
        }

        setIsSavingEdit(true);
        try {
            await updateSkill(editingSkill.id, { name: check.value, category: editCategory });
            addToast?.(`Updated skill "${check.value}"`, 'success');
            setEditingSkill(null);
        } catch (err) {
            addToast?.(`Failed to update skill: ${getFriendlyApiError(err, 'Please try again.')}`, 'error');
        } finally {
            setIsSavingEdit(false);
        }
    };

    const handleAdd = () => {
        const check = validateEntityName(newSkillName, {
            label: 'Skill',
            required: true,
            minLen: 1,
            maxLen: 60,
        });
        if (!check.valid) {
            setSkillError(check.error);
            addToast?.(check.error, 'warn');
            return;
        }
        setSkillError('');
        addSkill(check.value, selectedCategory);
        setNewSkillName('');
    };

    const handleKeyDown = (e) => {
        if (e.key === 'Enter') {
            handleAdd();
        }
    };

    const groupedSkills = skills.reduce((acc, skill) => {
        const category = normalizeSkillCategory(skill.category);
        if (!acc[category]) acc[category] = [];
        acc[category].push(skill);
        return acc;
    }, {});

    return (
        <div id="sec-skills">
            <div className="card skills-add-card">
                <div className="card-title">Quick Add Skill</div>
                <div className="skills-input-wrapper">
                    <select
                        className="category-select"
                        aria-label="Skill Category"
                        value={selectedCategory}
                        onChange={(e) => setSelectedCategory(e.target.value)}
                    >
                        {SKILL_CATEGORIES.map((cat) => (
                            <option key={cat} value={cat}>{cat}</option>
                        ))}
                    </select>
                    <input
                        type="text"
                        className={`field-input skill-tag-input${skillError ? ' field-input--error' : ''}`}
                        aria-invalid={Boolean(skillError)}
                        placeholder="Type skill and press Enter..."
                        value={newSkillName}
                        onChange={(e) => {
                            setNewSkillName(e.target.value);
                            if (skillError) setSkillError('');
                        }}
                        onKeyDown={handleKeyDown}
                    />
                    <button
                        className="btn btn-primary"
                        onClick={handleAdd}
                    >
                        Add
                    </button>
                </div>
                {skillError && <div role="alert" className="field-error-msg">{skillError}</div>}
            </div>

            <div className="skills-matrix-scroll">
            <div className="skills-matrix-grid">
                {SKILL_CATEGORIES.map((cat) => {
                    const slug = CATEGORY_THEME_SLUG[cat] || 'other';
                    return (
                    <div key={cat} className={`card matrix-card matrix-card--${slug}`}>
                        <div className="matrix-category-header">
                            <h3>{cat}</h3>
                            <span className="count-badge">
                                {loading ? (
                                    <InlineSpinner size="xs" tone="inherit" label={`Loading ${cat} count`} />
                                ) : (
                                    groupedSkills[cat]?.length || 0
                                )}
                            </span>
                        </div>
                        <div className="skills-tag-container">
                            {loading ? (
                                <div className="section-inline-loader section-inline-loader--compact" style={{ width: '100%' }}>
                                    <InlineSpinner size="sm" label={`Loading ${cat}`} />
                                </div>
                            ) : (
                                <>
                                    {groupedSkills[cat]?.map((skill) => (
                                        <div key={skill.id} className={`skill-tag-pill skill-tag-pill--${slug}`}>
                                            <span>{skill.name}</span>
                                            {updateSkill && (
                                                <button
                                                    type="button"
                                                    className="tag-edit-btn"
                                                    aria-label={`Edit ${skill.name}`}
                                                    title={`Edit ${skill.name}`}
                                                    onClick={() => openEditModal(skill)}
                                                >
                                                    <EditIcon size={11} />
                                                </button>
                                            )}
                                            <button
                                                type="button"
                                                className="tag-delete-btn"
                                                aria-label={`Delete ${skill.name}`}
                                                onClick={() => deleteSkill(skill.id)}
                                            >
                                                ✕
                                            </button>
                                        </div>
                                    ))}
                                    {!groupedSkills[cat] && (
                                        <p className="empty-hint">No {cat.toLowerCase()} added yet.</p>
                                    )}
                                </>
                            )}
                        </div>
                    </div>
                    );
                })}
            </div>
            </div>

            {editingSkill && (
                <div className="modal-overlay" onClick={closeEditModal}>
                    <div
                        className="modal"
                        role="dialog"
                        aria-modal="true"
                        aria-label="Edit Skill"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="modal-header">
                            <h2>Edit Skill</h2>
                            <button
                                type="button"
                                className="modal-close"
                                onClick={closeEditModal}
                                disabled={isSavingEdit}
                            >
                                ✕
                            </button>
                        </div>
                        <form onSubmit={handleSaveEdit} noValidate>
                            <div className="modal-body">
                                <div className="modal-section">
                                    <label htmlFor="edit-skill-name">Skill Name *</label>
                                    <input
                                        id="edit-skill-name"
                                        type="text"
                                        className={`field-input${editError ? ' field-input--error' : ''}`}
                                        aria-invalid={Boolean(editError)}
                                        value={editName}
                                        onChange={(e) => {
                                            setEditName(e.target.value);
                                            if (editError) setEditError('');
                                        }}
                                        autoFocus
                                        required
                                    />
                                    {editError && <div role="alert" className="field-error-msg">{editError}</div>}
                                </div>
                                <div className="modal-section">
                                    <label htmlFor="edit-skill-category">Category</label>
                                    <select
                                        id="edit-skill-category"
                                        className="field-input"
                                        value={editCategory}
                                        onChange={(e) => setEditCategory(e.target.value)}
                                    >
                                        {SKILL_CATEGORIES.map((cat) => (
                                            <option key={cat} value={cat}>{cat}</option>
                                        ))}
                                    </select>
                                </div>
                            </div>
                            <div className="modal-footer">
                                <button
                                    type="button"
                                    className="btn"
                                    onClick={closeEditModal}
                                    disabled={isSavingEdit}
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="btn btn-primary"
                                    disabled={isSavingEdit}
                                >
                                    {isSavingEdit ? 'Saving…' : 'Save Skill'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
};

export default SkillsSection;
