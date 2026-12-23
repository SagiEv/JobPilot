import React, { useState, useEffect, useCallback } from 'react';
import CVDesignPreview from '../CVDesignPreview';
import { DownloadIcon } from '../Icons';

const PREVIEW_SECTIONS = [
    { key: 'summary', label: 'Summary' },
    { key: 'technicalSkills', label: 'Technical Skills' },
    { key: 'experience', label: 'Experience' },
    { key: 'projects', label: 'Projects' },
    { key: 'education', label: 'Education' },
    { key: 'additionalInformation', label: 'Additional Information' },
];

const hasText = (html = '') => String(html || '').replace(/<[^>]+>/g, '').trim().length > 0;

const CvVersionPreviewModal = ({
    version,
    profile = {},
    onClose,
    onPreviewCV,
    onDownloadPdf,
    isGeneratingCV = false,
    onError,
}) => {
    const [activeMode, setActiveMode] = useState('data'); // 'data' | 'design'
    const [selectedTheme, setSelectedTheme] = useState('claude');

    useEffect(() => {
        if (!version) return;
        const handleKeyDown = (e) => {
            if (e.key === 'Escape') onClose?.();
        };
        document.addEventListener('keydown', handleKeyDown);
        return () => document.removeEventListener('keydown', handleKeyDown);
    }, [version, onClose]);

    const fetchPreviewHtml = useCallback(
        (themeId) => onPreviewCV?.(themeId, version?.cvData),
        [onPreviewCV, version?.cvData]
    );

    if (!version) return null;

    const cvData = version.cvData || {};
    const contactItems = [
        profile.email,
        profile.phone,
        profile.linkedin,
        profile.github || profile.website,
    ].filter(Boolean);

    return (
        <div
            className="cv-preview-overlay"
            role="dialog"
            aria-modal="true"
            aria-label={`CV Preview — ${version.name}`}
            onClick={onClose}
        >
            <div className="cv-preview-modal card" onClick={(e) => e.stopPropagation()}>
                <div className="cv-preview-modal__header">
                    <div className="cv-preview-modal__title-wrap">
                        <h3 className="cv-preview-modal__title">{version.name}</h3>
                        {version.isDefault && (
                            <span className="candidate-cv-active-pill">★ Active</span>
                        )}
                    </div>

                    <div className="cv-preview-modal__actions">
                        {onPreviewCV && (
                            <div className="cv-preview-mode-toggle" role="tablist" aria-label="Preview mode">
                                <button
                                    type="button"
                                    role="tab"
                                    aria-selected={activeMode === 'data'}
                                    className={`cv-preview-mode-btn ${activeMode === 'data' ? 'active' : ''}`}
                                    onClick={() => setActiveMode('data')}
                                >
                                    Content Data
                                </button>
                                <button
                                    type="button"
                                    role="tab"
                                    aria-selected={activeMode === 'design'}
                                    className={`cv-preview-mode-btn ${activeMode === 'design' ? 'active' : ''}`}
                                    onClick={() => setActiveMode('design')}
                                >
                                    Designed Preview
                                </button>
                            </div>
                        )}

                        {activeMode === 'design' && onDownloadPdf && (
                            <button
                                type="button"
                                className="btn btn-sm btn-primary"
                                style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                                disabled={isGeneratingCV}
                                onClick={() => onDownloadPdf(selectedTheme, version.cvData, version.name)}
                            >
                                {isGeneratingCV ? 'Generating PDF…' : <><DownloadIcon size={13} /> Download PDF</>}
                            </button>
                        )}

                        <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => {
                                onClose?.();
                                window.dispatchEvent(new CustomEvent('jobpilot:navigate', { detail: 'cv-editor' }));
                            }}
                        >
                            Edit in CV Editor ↗
                        </button>

                        <button
                            type="button"
                            className="btn btn-sm"
                            aria-label="Close preview"
                            onClick={onClose}
                        >
                            ✕ Close
                        </button>
                    </div>
                </div>

                {activeMode === 'data' ? (
                    <div className="cv-preview-modal__body custom-scrollbar">
                        {(profile.name || contactItems.length > 0) && (
                            <div className="cv-preview-personal">
                                {profile.name && (
                                    <div className="cv-preview-personal__name">{profile.name}</div>
                                )}
                                {contactItems.length > 0 && (
                                    <div className="cv-preview-personal__meta">
                                        {contactItems.join(' • ')}
                                    </div>
                                )}
                            </div>
                        )}

                        <div className="cv-preview-sections">
                            {PREVIEW_SECTIONS.map((sec) => {
                                const html = cvData[sec.key];
                                const populated = hasText(html);
                                return (
                                    <div key={sec.key} className="cv-preview-section">
                                        <div className="cv-preview-section__label">{sec.label}</div>
                                        {populated ? (
                                            <div
                                                className="experience-display-text cv-preview-section__content"
                                                dangerouslySetInnerHTML={{ __html: html }}
                                            />
                                        ) : (
                                            <p className="cv-preview-section__empty">Not filled in yet.</p>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                ) : (
                    <div className="cv-preview-modal__design">
                        <CVDesignPreview
                            selectedTheme={selectedTheme}
                            onSelectTheme={setSelectedTheme}
                            fetchPreviewHtml={fetchPreviewHtml}
                            onError={onError}
                        />
                    </div>
                )}
            </div>
        </div>
    );
};

export default CvVersionPreviewModal;
