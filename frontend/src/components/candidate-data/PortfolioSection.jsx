import React, { useState } from 'react';
import { useConfirm } from '../ConfirmProvider';
import InlineSpinner from '../InlineSpinner';

const EMPTY_FORM = { name: '', tech: '', summary: '', link: '' };

const PortfolioSection = ({ projects = [], loading, addProject, updateProject, deleteProject }) => {
    const confirm = useConfirm();
    const [projectModal, setProjectModal] = useState({ show: false, mode: 'add', id: null });
    const [formData, setFormData] = useState(EMPTY_FORM);

    const openAddProject = () => {
        setFormData(EMPTY_FORM);
        setProjectModal({ show: true, mode: 'add', id: null });
    };

    const openEditProject = (project) => {
        setFormData({
            name: project.name || '',
            tech: project.tech || '',
            summary: (project.bullets || []).join('\n'),
            link: project.link || '',
        });
        setProjectModal({ show: true, mode: 'edit', id: project.id });
    };

    const handleProjectSubmit = (e) => {
        e.preventDefault();
        if (projectModal.mode === 'add') addProject(formData);
        else updateProject(projectModal.id, formData);

        setFormData(EMPTY_FORM);
        setProjectModal({ show: false, mode: 'add', id: null });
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
                    {projects.map((project) => (
                        <div key={project.id} className="project-tile">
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
                                <h4>{project.name}</h4>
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

            {projectModal.show && (
                <div className="modal-overlay" onClick={() => setProjectModal({ ...projectModal, show: false })}>
                    <div className="modal" onClick={(e) => e.stopPropagation()}>
                        <div className="modal-header">
                            <h2>{projectModal.mode === 'add' ? 'Add Project' : 'Edit Project'}</h2>
                            <button
                                className="modal-close"
                                onClick={() => setProjectModal({ ...projectModal, show: false })}
                            >
                                ✕
                            </button>
                        </div>
                        <form onSubmit={handleProjectSubmit}>
                            <div className="modal-body">
                                <div className="modal-section">
                                    <label>Project Name</label>
                                    <input
                                        className="field-input"
                                        value={formData.name}
                                        onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                                        required
                                    />
                                </div>
                                <div className="modal-section">
                                    <label>Tech Stack</label>
                                    <input
                                        className="field-input"
                                        value={formData.tech}
                                        onChange={(e) => setFormData({ ...formData, tech: e.target.value })}
                                        required
                                    />
                                </div>
                                <div className="modal-section">
                                    <label>Link</label>
                                    <input
                                        className="field-input"
                                        value={formData.link}
                                        onChange={(e) => setFormData({ ...formData, link: e.target.value })}
                                    />
                                </div>
                                <div className="modal-section">
                                    <label>Summary (Bullet per line)</label>
                                    <textarea
                                        className="textarea"
                                        value={formData.summary}
                                        onChange={(e) => setFormData({ ...formData, summary: e.target.value })}
                                        required
                                    />
                                </div>
                            </div>
                            <div className="modal-footer">
                                <button type="submit" className="btn btn-primary">
                                    {projectModal.mode === 'add' ? 'Save Project' : 'Update Project'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
};

export default PortfolioSection;
