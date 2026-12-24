import React, { useState } from 'react';
import { useConfirm } from '../ConfirmProvider';
import { useToast } from '../ToastProvider';
import InlineSpinner from '../InlineSpinner';
import ModalPortal from '../ModalPortal';
import {
    validateEntityName,
    validateOptionalUrl,
    validateInsightLines,
} from '../../utils/inputValidation';

const EMPTY_FORM = { name: '', tech: '', summary: '', link: '' };

const PROJECT_THEME_COUNT = 8;

const PortfolioSection = ({ projects = [], loading, addProject, updateProject, deleteProject }) => {
    const confirm = useConfirm();
    const { addToast } = useToast() || {};
    const [projectModal, setProjectModal] = useState({ show: false, mode: 'add', id: null });
    const [formData, setFormData] = useState(EMPTY_FORM);
    const [formErrors, setFormErrors] = useState({});

    const openAddProject = () => {
        setFormData(EMPTY_FORM);
        setFormErrors({});
        setProjectModal({ show: true, mode: 'add', id: null });
    };

    const openEditProject = (project) => {
        setFormData({
            name: project.name || '',
            tech: project.tech || '',
            summary: (project.bullets || []).join('\n'),
            link: project.link || '',
        });
        setFormErrors({});
        setProjectModal({ show: true, mode: 'edit', id: project.id });
    };

    const closeModal = () => {
        setFormErrors({});
        setProjectModal({ show: false, mode: 'add', id: null });
    };

    const handleProjectSubmit = (e) => {
        e.preventDefault();
        const errors = {};

        const nameCheck = validateEntityName(formData.name, {
            label: 'Project Name',
            required: true,
            minLen: 2,
            maxLen: 120,
        });
        if (!nameCheck.valid) errors.name = nameCheck.error;

        const techCheck = validateEntityName(formData.tech, {
            label: 'Tech Stack',
            required: true,
            minLen: 2,
            maxLen: 240,
        });
        if (!techCheck.valid) errors.tech = techCheck.error;

        const linkCheck = validateOptionalUrl(formData.link, { label: 'Project Link' });
        if (!linkCheck.valid) errors.link = linkCheck.error;

        const summaryCheck = validateInsightLines(formData.summary, { label: 'Summary', minLineLen: 3, maxLineLen: 600 });
        if (!summaryCheck.valid) {
            errors.summary = summaryCheck.error;
        } else if (summaryCheck.lines.length === 0) {
            errors.summary = 'Add at least one summary bullet point.';
        }

        if (Object.keys(errors).length > 0) {
            setFormErrors(errors);
            addToast?.(Object.values(errors)[0], 'warn');
            return;
        }

        const payload = {
            name: nameCheck.value,
            tech: techCheck.value,
            link: linkCheck.value,
            summary: summaryCheck.lines.join('\n'),
        };

        if (projectModal.mode === 'add') addProject(payload);
        else updateProject(projectModal.id, payload);

        setFormData(EMPTY_FORM);
        closeModal();
    };

    const handleDelete = async (id) => {
        if (await confirm('Are you sure you want to delete this project?')) {
            deleteProject(id);
        }
    };

    return (
        <div id="sec-experience" className="projects-section">
            <div className="candidate-section-toolbar">
                <h3 className="subsection-title" style={{ margin: 0 }}>Projects</h3>
                <button className="btn btn-primary btn-sm" onClick={openAddProject}>
                    + Add Project
                </button>
            </div>

            <div className="projects-scroll-area">
            {loading ? (
                <div className="card section-inline-loader">
                    <InlineSpinner size="md" label="Loading portfolio" />
                    <span>Loading portfolio…</span>
                </div>
            ) : projects.length === 0 ? (
                <div className="card" style={{ textAlign: 'center', padding: '36px 20px' }}>
                    <p className="empty-hint" style={{ fontSize: '14px', marginBottom: '12px' }}>
                        No projects added yet. Add projects so AI can highlight relevant work when analyzing role fit or tailoring your CV.
                    </p>
                    <button className="btn btn-primary btn-sm" onClick={openAddProject}>
                        + Add Your First Project
                    </button>
                </div>
            ) : (
                <div className="projects-grid">
                    {projects.map((project, idx) => (
                        <div key={project.id} className={`project-tile project-tile--c${idx % PROJECT_THEME_COUNT}`}>
                            <div className="tile-actions">
                                <button
                                    className="action-btn edit"
                                    aria-label={`Edit ${project.name}`}
                                    onClick={() => openEditProject(project)}
                                >
                                    ✎
                                </button>
                                <button
                                    className="action-btn delete"
                                    aria-label={`Delete ${project.name}`}
                                    onClick={() => handleDelete(project.id)}
                                >
                                    ✕
                                </button>
                            </div>

                            <div className="project-header">
                                <div className="project-title-row">
                                    <span className="project-color-dot" aria-hidden="true" />
                                    <h4>{project.name}</h4>
                                </div>
                                <div className="tech-stack-row">
                                    {(project.tech || '')
                                        .split(',')
                                        .map((t) => t.trim())
                                        .filter(Boolean)
                                        .map((tech, i) => (
                                            <span key={i} className="tech-pill">{tech}</span>
                                        ))}
                                </div>
                            </div>

                            <ul className="project-bullets">
                                {(project.bullets || []).map((bullet, i) => (
                                    <li key={i}>{bullet}</li>
                                ))}
                            </ul>

                            {project.link && (
                                <div className="project-footer">
                                    <a
                                        href={project.link}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="project-external-link"
                                    >
                                        View Project ↗
                                    </a>
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            )}
            </div>

            {projectModal.show && (
                <ModalPortal>
                <div className="modal-overlay" onClick={closeModal}>
                    <div className="modal modal--wide" onClick={(e) => e.stopPropagation()}>
                        <div className="modal-header">
                            <h2>{projectModal.mode === 'add' ? 'Add Project' : 'Edit Project'}</h2>
                            <button
                                type="button"
                                className="modal-close"
                                onClick={closeModal}
                                aria-label="Close"
                            >
                                ✕
                            </button>
                        </div>
                        <form onSubmit={handleProjectSubmit} noValidate>
                            <div className="modal-body">
                                <div className="modal-grid-2">
                                    <div className="modal-col">
                                        <div className="modal-section">
                                            <label>Project Name *</label>
                                            <input
                                                className={`field-input${formErrors.name ? ' field-input--error' : ''}`}
                                                aria-invalid={Boolean(formErrors.name)}
                                                value={formData.name}
                                                placeholder="e.g. JobPilot — AI Career Tracker"
                                                dir="auto"
                                                onChange={(e) => {
                                                    setFormData({ ...formData, name: e.target.value });
                                                    if (formErrors.name) setFormErrors((prev) => ({ ...prev, name: null }));
                                                }}
                                                required
                                            />
                                            {formErrors.name && <div role="alert" className="field-error-msg">{formErrors.name}</div>}
                                        </div>
                                        <div className="modal-section">
                                            <label>Tech Stack *</label>
                                            <input
                                                className={`field-input${formErrors.tech ? ' field-input--error' : ''}`}
                                                aria-invalid={Boolean(formErrors.tech)}
                                                value={formData.tech}
                                                placeholder="e.g. React, Node.js, PostgreSQL, Python"
                                                dir="auto"
                                                onChange={(e) => {
                                                    setFormData({ ...formData, tech: e.target.value });
                                                    if (formErrors.tech) setFormErrors((prev) => ({ ...prev, tech: null }));
                                                }}
                                                required
                                            />
                                            {formErrors.tech && <div role="alert" className="field-error-msg">{formErrors.tech}</div>}
                                        </div>
                                        <div className="modal-section">
                                            <label>Link <span style={{ opacity: 0.55, fontWeight: 400 }}>(optional)</span></label>
                                            <input
                                                className={`field-input${formErrors.link ? ' field-input--error' : ''}`}
                                                aria-invalid={Boolean(formErrors.link)}
                                                value={formData.link}
                                                placeholder="e.g. https://github.com/username/project"
                                                onChange={(e) => {
                                                    setFormData({ ...formData, link: e.target.value });
                                                    if (formErrors.link) setFormErrors((prev) => ({ ...prev, link: null }));
                                                }}
                                            />
                                            {formErrors.link && <div role="alert" className="field-error-msg">{formErrors.link}</div>}
                                        </div>
                                    </div>
                                    <div className="modal-col">
                                        <div className="modal-section">
                                            <label>Summary — Bullet per line *</label>
                                            <textarea
                                                className={`textarea${formErrors.summary ? ' textarea--error' : ''}`}
                                                aria-invalid={Boolean(formErrors.summary)}
                                                style={{ minHeight: '158px' }}
                                                value={formData.summary}
                                                placeholder={'Built REST APIs reducing latency by 40%\nDesigned responsive React dashboard for 500+ users'}
                                                dir="auto"
                                                onChange={(e) => {
                                                    setFormData({ ...formData, summary: e.target.value });
                                                    if (formErrors.summary) setFormErrors((prev) => ({ ...prev, summary: null }));
                                                }}
                                                required
                                            />
                                            {formErrors.summary && <div role="alert" className="field-error-msg">{formErrors.summary}</div>}
                                        </div>
                                    </div>
                                </div>
                            </div>
                            <div className="modal-footer">
                                <button type="button" className="btn" onClick={closeModal}>Cancel</button>
                                <button type="submit" className="btn btn-primary">
                                    {projectModal.mode === 'add' ? 'Save Project' : 'Update Project'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
                </ModalPortal>
            )}
        </div>
    );
};

export default PortfolioSection;
