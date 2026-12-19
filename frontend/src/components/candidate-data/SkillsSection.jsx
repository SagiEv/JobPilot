import React, { useState } from 'react';
import InlineSpinner from '../InlineSpinner';

const SKILL_CATEGORIES = ['Languages', 'Frameworks', 'Tools', 'Soft Skills', 'Other'];

const SkillsSection = ({ skills = [], loading, addSkill, deleteSkill }) => {
    const [newSkillName, setNewSkillName] = useState('');
    const [selectedCategory, setSelectedCategory] = useState('Languages');

    const handleAdd = () => {
        if (!newSkillName.trim()) return;
        addSkill(newSkillName, selectedCategory);
        setNewSkillName('');
    };

    const handleKeyDown = (e) => {
        if (e.key === 'Enter') {
            handleAdd();
        }
    };

    const groupedSkills = skills.reduce((acc, skill) => {
        if (!acc[skill.category]) acc[skill.category] = [];
        acc[skill.category].push(skill);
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
                        className="field-input skill-tag-input"
                        placeholder="Type skill and press Enter..."
                        value={newSkillName}
                        onChange={(e) => setNewSkillName(e.target.value)}
                        onKeyDown={handleKeyDown}
                    />
                    <button
                        className="btn btn-primary"
                        onClick={handleAdd}
                    >
                        Add
                    </button>
                </div>
            </div>

            <div className="skills-matrix-grid">
                {SKILL_CATEGORIES.map((cat) => (
                    <div key={cat} className="card matrix-card">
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
                                        <div key={skill.id} className="skill-tag-pill">
                                            <span>{skill.name}</span>
                                            <button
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
                ))}
            </div>
        </div>
    );
};

export default SkillsSection;
