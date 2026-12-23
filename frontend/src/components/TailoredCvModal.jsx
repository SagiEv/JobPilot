import React, { useState, useEffect, useCallback, useRef } from 'react';
import apiClient from '../services/apiClient';
import { useToast } from './ToastProvider';
import { useConfirm } from './ConfirmProvider';
import EditableCVField from './EditableCVField';
import CVDesignPreview from './CVDesignPreview';
import SaveTailoredVersionModal from './SaveTailoredVersionModal';
import { CV_SECTION_DEFS } from '../utils/tailoredCvMapper';
import { DownloadIcon, EditIcon, ZapIcon } from './Icons';

const FOCUS_LABELS = {
    full: 'Full Tailor',
    skills: 'Highlight Matching Skills',
    reorder: 'Reorder by Relevance',
    summary: 'Summary Only',
};

const buildPdfFilename = (personalInfo, jobMetadata, themeId = '') => {
    const parts = [
        personalInfo?.name || 'Tailored',
        jobMetadata?.company,
        jobMetadata?.roleTitle,
        themeId || null,
        'CV',
    ]
        .filter(Boolean)
        .map((p) => String(p).trim().replace(/[\\/:*?"<>|\s]+/g, '_'))
        .filter(Boolean);
    return `${parts.join('_')}.pdf`;
};

const TailoredCvModal = ({
    isOpen,
    initialTab = 'overview',
    onClose,
    draftCvData,
    draftPersonalInfo,
    isModified,
    rawMarkdown,
    report,
    scores,
    jobMetadata,
    onUpdateSection,
    onUpdatePersonalInfo,
    onResetDraft,
    onApplySectionToMaster,
    onCopyMarkdown,
    onDownloadMarkdown,
    cvVersions = [],
    maxCvVersions = 10,
    canCreateCvVersion = true,
    savedVersionName = null,
    onSaveAsCvVersion,
    onSavedAsCvVersion,
}) => {
    const { addToast } = useToast();
    const confirm = useConfirm();
    const [activeTab, setActiveTab] = useState(initialTab);
    const [prevOpenSig, setPrevOpenSig] = useState(`${isOpen}:${initialTab}`);
    const [viewRawMd, setViewRawMd] = useState(false);
    const [showPersonalOverride, setShowPersonalOverride] = useState(false);
    const [showSaveVersionModal, setShowSaveVersionModal] = useState(false);
    const [selectedTheme, setSelectedTheme] = useState('claude');
    const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
    const [previewRefreshKey, setPreviewRefreshKey] = useState(0);
    const [showMoreMenu, setShowMoreMenu] = useState(false);
    const moreMenuRef = useRef(null);

    const openSig = `${isOpen}:${initialTab}`;
    if (openSig !== prevOpenSig) {
        setPrevOpenSig(openSig);
        if (isOpen) {
            setActiveTab(initialTab || 'overview');
        }
        setShowMoreMenu(false);
    }

    useEffect(() => {
        if (!isOpen) return undefined;
        const onKeyDown = (e) => {
            if (e.key === 'Escape') {
                if (showMoreMenu) {
                    setShowMoreMenu(false);
                } else {
                    onClose();
                }
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [isOpen, onClose, showMoreMenu]);

    useEffect(() => {
        if (!showMoreMenu) return undefined;
        const handleOutside = (e) => {
            if (moreMenuRef.current && !moreMenuRef.current.contains(e.target)) {
                setShowMoreMenu(false);
            }
        };
        document.addEventListener('mousedown', handleOutside);
        return () => document.removeEventListener('mousedown', handleOutside);
    }, [showMoreMenu]);

    const fetchTailoredPreview = useCallback(async (themeId) => {
        const response = await apiClient.post('/api/cv/preview-jsonresume', {
            themeId,
            cvData: draftCvData,
            personalInfo: draftPersonalInfo,
        });
        return response.data;
    }, [draftCvData, draftPersonalInfo]);

    const handlePreviewError = useCallback(() => {
        addToast('Failed to render CV design preview', 'error');
    }, [addToast]);

    const handleDownloadPdf = async (useThemed = true) => {
        setIsDownloadingPdf(true);
        try {
            const endpoint = useThemed ? '/api/cv/generate-jsonresume' : '/api/cv/generate';
            const body = useThemed
                ? { themeId: selectedTheme, cvData: draftCvData, personalInfo: draftPersonalInfo }
                : { cvData: draftCvData, personalInfo: draftPersonalInfo };

            const response = await apiClient.post(endpoint, body, { responseType: 'arraybuffer' });
            const url = window.URL.createObjectURL(new Blob([response.data], { type: 'application/pdf' }));
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', buildPdfFilename(draftPersonalInfo, jobMetadata, useThemed ? selectedTheme : ''));
            document.body.appendChild(link);
            link.click();
            link.parentNode.removeChild(link);
            window.URL.revokeObjectURL(url);
            addToast('Tailored CV PDF downloaded!', 'success');
        } catch (err) {
            console.error('Failed to export tailored PDF', err);
            addToast('Failed to generate PDF for tailored CV', 'error');
        } finally {
            setIsDownloadingPdf(false);
        }
    };

    const handleApplyToMaster = async (sectionKey, sectionTitle) => {
        if (!onApplySectionToMaster) return;
        const ok = await confirm(
            `Replace the "${sectionTitle}" section in your Master CV with this tailored version?`
        );
        if (ok) {
            onApplySectionToMaster(sectionKey, draftCvData?.[sectionKey] || '');
            addToast(`Updated "${sectionTitle}" in your Master CV.`, 'success');
        }
    };

    const handleReset = async () => {
        const ok = await confirm('Discard your manual edits and restore the original AI-tailored CV?');
        if (ok) {
            onResetDraft();
            setPreviewRefreshKey((k) => k + 1);
            addToast('Restored original AI output.', 'info');
        }
    };

    if (!isOpen) return null;

    const targetTitle = report?.job_title || jobMetadata?.roleTitle || '';
    const targetCompany = jobMetadata?.company || '';
    const addedSkills = report?.missing_skills_addressed || report?.added_skills || [];
    const highlightedSkills = report?.skills_highlighted || [];
    const atsAdded = report?.ats_keywords_added || report?.ats_keywords_injected || [];
    const atsMissing = report?.ats_keywords_still_missing || report?.missing_skills || [];
    const contactLine = [
        draftPersonalInfo?.email,
        draftPersonalInfo?.phone,
        draftPersonalInfo?.linkedin,
        draftPersonalInfo?.github,
    ].filter(Boolean).join('  |  ');

    return (
        <div
            className="studio-overlay"
            role="dialog"
            aria-modal="true"
            aria-label="Tailored CV Studio"
            onClick={(e) => {
                if (e.target === e.currentTarget) onClose();
            }}
        >
            <div className="studio-modal">
                {/* ── Header ── */}
                <div className="studio-header">
                    <div className="studio-header-left">
                        <h3 className="studio-title">Tailored CV Studio</h3>
                        {(targetTitle || targetCompany) && (
                            <span
                                className="tailor-hint-badge studio-role-badge"
                                title={[targetTitle, targetCompany].filter(Boolean).join(' · ')}
                            >
                                {[targetTitle, targetCompany].filter(Boolean).join(' · ')}
                            </span>
                        )}
                        {scores && (
                            <span className="tailor-score-badge">
                                Score {scores.overall} → {scores.projected}
                            </span>
                        )}
                        {savedVersionName ? (
                            <span
                                className="studio-saved-badge"
                                title={`Saved permanently as CV version "${savedVersionName}"`}
                            >
                                <span className="studio-desktop-only">✓ Saved · {savedVersionName}</span>
                                <span className="studio-mobile-only" aria-hidden="true">✓ Saved</span>
                            </span>
                        ) : (
                            <span
                                className="studio-draft-badge"
                                title="Only cached locally in this browser (last 5 runs). Click Save Version to store permanently in your CV Versions without altering your default CV."
                            >
                                <span className="studio-desktop-only">● Temporary · Not saved</span>
                                <span className="studio-mobile-only" aria-hidden="true">● Temporary</span>
                            </span>
                        )}
                    </div>

                    <div className="studio-header-actions">
                        {onSaveAsCvVersion && (
                            <button
                                type="button"
                                className="btn btn-sm studio-save-btn"
                                onClick={() => setShowSaveVersionModal(true)}
                            >
                                {savedVersionName ? (
                                    <>Save / Replace<span className="studio-mobile-hide"> Version</span></>
                                ) : (
                                    'Save Version'
                                )}
                            </button>
                        )}
                        <button
                            type="button"
                            className="btn btn-sm studio-desktop-only"
                            onClick={onCopyMarkdown}
                        >
                            Copy MD
                        </button>
                        <button
                            type="button"
                            className="btn btn-sm studio-desktop-only"
                            onClick={onDownloadMarkdown}
                        >
                            Download .md
                        </button>
                        <button
                            type="button"
                            className="btn btn-sm btn-primary studio-pdf-btn"
                            style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                            disabled={isDownloadingPdf}
                            onClick={() => handleDownloadPdf(activeTab === 'designs')}
                        >
                            {isDownloadingPdf ? (
                                'Generating…'
                            ) : (
                                <><DownloadIcon size={13} /><span><span className="studio-mobile-hide">Download </span>PDF</span></>
                            )}
                        </button>

                        <div className="studio-more-wrap" ref={moreMenuRef}>
                            <button
                                type="button"
                                className="btn btn-sm studio-more-btn"
                                aria-label="More export options"
                                aria-expanded={showMoreMenu}
                                onClick={() => setShowMoreMenu((v) => !v)}
                            >
                                ⋯
                            </button>
                            {showMoreMenu && (
                                <div className="studio-more-menu" role="menu">
                                    <button
                                        type="button"
                                        className="studio-more-item"
                                        role="menuitem"
                                        onClick={() => {
                                            setShowMoreMenu(false);
                                            onCopyMarkdown();
                                        }}
                                    >
                                        Copy Markdown
                                    </button>
                                    <button
                                        type="button"
                                        className="studio-more-item"
                                        role="menuitem"
                                        onClick={() => {
                                            setShowMoreMenu(false);
                                            onDownloadMarkdown();
                                        }}
                                    >
                                        Download .md
                                    </button>
                                </div>
                            )}
                        </div>

                        <button
                            type="button"
                            className="btn btn-sm studio-close-btn"
                            aria-label="Close Tailored CV Studio"
                            onClick={onClose}
                        >
                            ✕
                        </button>
                    </div>
                </div>

                {/* ── Tab Bar ── */}
                <div className="studio-tabs-bar">
                    <div className="studio-tabs" role="tablist">
                        <button
                            type="button"
                            role="tab"
                            aria-selected={activeTab === 'overview'}
                            className={`studio-tab ${activeTab === 'overview' ? 'active' : ''}`}
                            onClick={() => setActiveTab('overview')}
                        >
                            Overview<span className="studio-mobile-hide"> &amp; Report</span>
                        </button>
                        <button
                            type="button"
                            role="tab"
                            aria-selected={activeTab === 'edit'}
                            className={`studio-tab ${activeTab === 'edit' ? 'active' : ''}`}
                            style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                            onClick={() => setActiveTab('edit')}
                        >
                            <EditIcon size={13} /> Edit<span className="studio-mobile-hide"> Sections</span>{isModified ? ' •' : ''}
                        </button>
                        <button
                            type="button"
                            role="tab"
                            aria-selected={activeTab === 'designs'}
                            className={`studio-tab ${activeTab === 'designs' ? 'active' : ''}`}
                            onClick={() => {
                                setActiveTab('designs');
                                setPreviewRefreshKey((k) => k + 1);
                            }}
                        >
                            <span className="studio-mobile-hide">CV </span>Designs<span className="studio-mobile-hide"> &amp; PDF</span>
                        </button>
                    </div>
                </div>

                {/* ── Tab Body ── */}
                <div className="studio-body">
                    {activeTab === 'overview' && (
                        <div className="studio-overview-grid">
                            <div className="studio-doc-pane">
                                <div className="studio-doc-toolbar">
                                    <strong>{viewRawMd ? 'Markdown Source' : 'Formatted Preview'}</strong>
                                    <button
                                        type="button"
                                        className="btn btn-sm"
                                        onClick={() => setViewRawMd((v) => !v)}
                                    >
                                        {viewRawMd ? 'View Formatted' : 'View Markdown'}
                                    </button>
                                </div>
                                <div className="studio-doc-scroll">
                                    {viewRawMd ? (
                                        <pre className="studio-raw-md">{rawMarkdown}</pre>
                                    ) : (
                                        <div className="studio-rendered-cv">
                                            {draftPersonalInfo?.name && <h1>{draftPersonalInfo.name}</h1>}
                                            {contactLine && (
                                                <div className="studio-rendered-contact">{contactLine}</div>
                                            )}
                                            {CV_SECTION_DEFS.map((sec) => {
                                                const html = draftCvData?.[sec.key];
                                                if (!html) return null;
                                                return (
                                                    <div key={sec.key} className="studio-rendered-section">
                                                        <h3>{sec.title}</h3>
                                                        <div
                                                            className="experience-display-text"
                                                            dangerouslySetInnerHTML={{ __html: html }}
                                                        />
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                            </div>

                            <div className="studio-report-pane">
                                <div className="studio-report-card">
                                    <h4>Tailoring Summary</h4>
                                    {scores ? (
                                        <p style={{ margin: '0 0 6px' }}>
                                            <strong>Match Score:</strong> {scores.overall} → {scores.projected} / 100
                                        </p>
                                    ) : null}
                                    {report?.ats_score !== undefined && report?.ats_score > 0 && (
                                        <p style={{ margin: '0 0 6px' }}>
                                            <strong>ATS Score:</strong> {report.ats_score}/10
                                        </p>
                                    )}
                                    {report?.tailor_focus && (
                                        <p style={{ margin: '0 0 6px' }}>
                                            <strong>Focus:</strong> {FOCUS_LABELS[report.tailor_focus] || report.tailor_focus}
                                        </p>
                                    )}
                                    {report?.strategy && (
                                        <p style={{ margin: '0 0 6px', color: 'var(--t2)', lineHeight: 1.45 }}>
                                            {report.strategy}
                                        </p>
                                    )}
                                    {report?.fallback_used && (
                                        <div className="studio-fallback-note" data-testid="studio-fallback-note" style={{ display: 'flex', alignItems: 'flex-start', gap: '5px' }}>
                                            <ZapIcon size={13} style={{ marginTop: '2px' }} />
                                            <span>{report.fallback_notice ||
                                                `Switched to ${report.provider_used || 'backup engine'} because ${report.requested_provider || 'primary provider'} was busy or at quota.`}</span>
                                        </div>
                                    )}
                                    {report?.provider_used && (
                                        <p style={{ margin: 0, fontSize: '11px', color: 'var(--t3)' }}>
                                            Engine: {report.provider_used}{report.model_used ? ` · ${report.model_used}` : ''}
                                        </p>
                                    )}
                                    {!scores && !report?.strategy && (
                                        <p style={{ margin: 0, color: 'var(--t3)' }}>
                                            Review the tailored CV or switch to Edit Sections to fine-tune wording before exporting.
                                        </p>
                                    )}
                                </div>

                                {(addedSkills.length > 0 || highlightedSkills.length > 0) && (
                                    <div className="studio-report-card">
                                        <h4>Highlighted &amp; Added Skills</h4>
                                        <div className="studio-chip-list">
                                            {[...new Set([...addedSkills, ...highlightedSkills])].map((skill) => (
                                                <span key={skill} className="studio-chip positive">{skill}</span>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {atsAdded.length > 0 && (
                                    <div className="studio-report-card">
                                        <h4>ATS Keywords Matched</h4>
                                        <div className="studio-chip-list">
                                            {atsAdded.map((kw) => (
                                                <span key={kw} className="studio-chip">{kw}</span>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {atsMissing.length > 0 && (
                                    <div className="studio-report-card">
                                        <h4>Keywords to Consider Adding</h4>
                                        <div className="studio-chip-list">
                                            {atsMissing.map((kw) => (
                                                <span key={kw} className="studio-chip warn">{kw}</span>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {activeTab === 'edit' && (
                        <div className="studio-editor-scroll">
                            <div className="studio-editor-notice">
                                <span>
                                    Local draft — does <strong>not</strong> alter your default CV unless you save or replace a version.
                                </span>
                                <div className="studio-editor-notice-actions">
                                    {onSaveAsCvVersion && (
                                        <button
                                            type="button"
                                            className="btn btn-sm btn-primary"
                                            onClick={() => setShowSaveVersionModal(true)}
                                        >
                                            Save Version
                                        </button>
                                    )}
                                    {isModified && (
                                        <button type="button" className="btn btn-sm" onClick={handleReset}>
                                            ↺ Reset to AI Output
                                        </button>
                                    )}
                                </div>
                            </div>

                            {/* Optional collapsible personal info override */}
                            <div className="card profile-span">
                                <div
                                    className="card-title collapsible-header"
                                    onClick={() => setShowPersonalOverride((v) => !v)}
                                    style={{ marginBottom: showPersonalOverride ? '12px' : 0 }}
                                >
                                    Personal Info (Draft Override)
                                    <svg
                                        className={`collapsible-icon ${!showPersonalOverride ? 'collapsed' : ''}`}
                                        viewBox="0 0 24 24"
                                        fill="none"
                                        stroke="currentColor"
                                        strokeWidth="2"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                    >
                                        <polyline points="18 15 12 9 6 15"></polyline>
                                    </svg>
                                </div>
                                <div className={`collapsible-content ${!showPersonalOverride ? 'collapsed' : ''}`}>
                                    <div className="collapsible-content-inner">
                                        <div className="personal-info-grid">
                                            <div className="field-group">
                                                <div className="field-label">Full Name</div>
                                                <input
                                                    className="field-input"
                                                    value={draftPersonalInfo?.name || ''}
                                                    onChange={(e) => onUpdatePersonalInfo('name', e.target.value)}
                                                />
                                            </div>
                                            <div className="field-group">
                                                <div className="field-label">Email Address</div>
                                                <input
                                                    className="field-input"
                                                    type="email"
                                                    value={draftPersonalInfo?.email || ''}
                                                    onChange={(e) => onUpdatePersonalInfo('email', e.target.value)}
                                                />
                                            </div>
                                            <div className="field-group">
                                                <div className="field-label">Phone</div>
                                                <input
                                                    className="field-input"
                                                    value={draftPersonalInfo?.phone || ''}
                                                    onChange={(e) => onUpdatePersonalInfo('phone', e.target.value)}
                                                />
                                            </div>
                                            <div className="field-group">
                                                <div className="field-label">LinkedIn URL</div>
                                                <input
                                                    className="field-input"
                                                    value={draftPersonalInfo?.linkedin || ''}
                                                    onChange={(e) => onUpdatePersonalInfo('linkedin', e.target.value)}
                                                />
                                            </div>
                                            <div className="field-group">
                                                <div className="field-label">GitHub URL</div>
                                                <input
                                                    className="field-input"
                                                    value={draftPersonalInfo?.github || ''}
                                                    onChange={(e) => onUpdatePersonalInfo('github', e.target.value)}
                                                />
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {CV_SECTION_DEFS.map((sec) => (
                                <EditableCVField
                                    key={sec.key}
                                    title={sec.title}
                                    value={draftCvData?.[sec.key] || ''}
                                    onChange={(val) => onUpdateSection(sec.key, val)}
                                    compact
                                    extraActions={
                                        onApplySectionToMaster && draftCvData?.[sec.key] ? (
                                            <button
                                                type="button"
                                                className="studio-master-btn"
                                                title={`Copy this ${sec.title} section to your Master CV`}
                                                onClick={() => handleApplyToMaster(sec.key, sec.title)}
                                            >
                                                ↗ Save to Master
                                            </button>
                                        ) : null
                                    }
                                />
                            ))}
                        </div>
                    )}

                    {activeTab === 'designs' && (
                        <CVDesignPreview
                            selectedTheme={selectedTheme}
                            onSelectTheme={setSelectedTheme}
                            fetchPreviewHtml={fetchTailoredPreview}
                            onError={handlePreviewError}
                            refreshKey={previewRefreshKey}
                        />
                    )}
                </div>
            </div>

            {onSaveAsCvVersion && (
                <SaveTailoredVersionModal
                    isOpen={showSaveVersionModal}
                    onClose={() => setShowSaveVersionModal(false)}
                    versions={cvVersions}
                    maxVersions={maxCvVersions}
                    canCreateMore={canCreateCvVersion}
                    draftCvData={draftCvData}
                    draftPersonalInfo={draftPersonalInfo}
                    jobMetadata={jobMetadata}
                    report={report}
                    onSaveVersion={onSaveAsCvVersion}
                    onSaved={onSavedAsCvVersion}
                />
            )}
        </div>
    );
};

export default TailoredCvModal;
