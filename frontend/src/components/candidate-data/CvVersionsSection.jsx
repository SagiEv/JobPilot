import React, { useState, useCallback } from 'react';
import InlineSpinner from '../InlineSpinner';
import CvVersionPreviewModal from './CvVersionPreviewModal';
import '../../styles/cv-versions.css';

const SECTION_CHECKS = [
    { key: 'summary', label: 'Summary' },
    { key: 'technicalSkills', label: 'Skills' },
    { key: 'experience', label: 'Experience' },
    { key: 'projects', label: 'Projects' },
    { key: 'education', label: 'Education' },
];

const SOURCE_LABELS = {
    tailored: 'Tailored',
    imported: 'Imported CV',
    cloned: 'Cloned',
};

const hasText = (html = '') => String(html || '').replace(/<[^>]+>/g, '').trim().length > 0;

const CvVersionsSection = ({
    versions = [],
    maxVersions = 10,
    loading = false,
    isFallbackMode = false,
    isSwitching = false,
    onSelectActive,
    profile = {},
    onPreviewCV,
    onDownloadPdf,
    isGeneratingCV = false,
    onPreviewError,
}) => {
    const [previewVersion, setPreviewVersion] = useState(null);

    const handleClosePreview = useCallback(() => {
        setPreviewVersion(null);
    }, []);

    return (
        <div className="card candidate-section-card candidate-cv-card" data-testid="candidate-cv-section">
            <div className="candidate-cv-header">
                <div className="candidate-cv-header__left">
                    <div className="card-title" style={{ margin: 0 }}>Saved CVs</div>
                    <span className="tailor-hint-badge" style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                        {loading ? (
                            <InlineSpinner size="xs" tone="inherit" label="Loading CV versions count" />
                        ) : (
                            `${versions.length} / ${maxVersions} versions`
                        )}
                    </span>
                </div>
                <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() =>
                        window.dispatchEvent(new CustomEvent('jobpilot:navigate', { detail: 'cv-editor' }))
                    }
                >
                    Manage in CV Editor ↗
                </button>
            </div>

            {loading ? (
                <div className="section-inline-loader">
                    <InlineSpinner size="md" label="Loading CV versions" />
                    <span>Loading CV versions…</span>
                </div>
            ) : versions.length === 0 ? (
                <p style={{ margin: 0, fontSize: '13px', color: 'var(--t3)' }}>
                    No CV versions yet. Open CV Editor to create your first CV.
                </p>
            ) : (
                <div className="candidate-cv-list">
                    {versions.map((v) => {
                        const isActive = Boolean(v.isDefault);
                        return (
                            <div
                                key={v.id}
                                className={`candidate-cv-item ${isActive ? 'active' : ''}`}
                            >
                                <div className="candidate-cv-item__info">
                                    <div className="candidate-cv-item__title-row">
                                        <span className="candidate-cv-item__name">{v.name}</span>
                                        {isActive && (
                                            <span className="candidate-cv-active-pill">★ Default · Used for Fit Check &amp; Mail Creation</span>
                                        )}
                                        {SOURCE_LABELS[v.source] && (
                                            <span className="cv-ver-tag">{SOURCE_LABELS[v.source]}</span>
                                        )}
                                    </div>
                                    <div className="candidate-cv-sections">
                                        {SECTION_CHECKS.map((sec) => {
                                            const populated = hasText(v.cvData?.[sec.key]);
                                            return (
                                                <span
                                                    key={sec.key}
                                                    className={`candidate-cv-sec-chip ${populated ? '' : 'candidate-cv-sec-chip--empty'}`}
                                                >
                                                    {populated ? `✓ ${sec.label}` : sec.label}
                                                </span>
                                            );
                                        })}
                                    </div>
                                </div>

                                <div className="candidate-cv-item__actions">
                                    <button
                                        type="button"
                                        className="btn btn-sm"
                                        onClick={() => setPreviewVersion(v)}
                                    >
                                        Preview
                                    </button>
                                    {!isActive && (
                                        <button
                                            type="button"
                                            className="btn btn-sm"
                                            title="Use this CV for Role-Fit checks, Mail Creation, and as your default in CV Tailoring"
                                            disabled={isSwitching || isFallbackMode}
                                            onClick={() => onSelectActive(v.id)}
                                        >
                                            Set as Default
                                        </button>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            <CvVersionPreviewModal
                version={previewVersion}
                profile={profile}
                onClose={handleClosePreview}
                onPreviewCV={onPreviewCV}
                onDownloadPdf={onDownloadPdf}
                isGeneratingCV={isGeneratingCV}
                onError={onPreviewError}
            />
        </div>
    );
};

export default CvVersionsSection;
