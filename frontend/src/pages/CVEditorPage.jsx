import { useToast } from '../components/ToastProvider';
import { useConfirm } from '../components/ConfirmProvider';
import React, { useState, useCallback, useMemo, useRef } from 'react';
import { useProfile } from '../hooks/useProfile';
import { useCvVersions } from '../hooks/useCvVersions';
import { useLocalStorage } from '../hooks/useLocalStorage';
import InlineSpinner from '../components/InlineSpinner';
import EditableCVField from '../components/EditableCVField';
import CVDesignPreview from '../components/CVDesignPreview';
import NewCvVersionModal from '../components/NewCvVersionModal';
import CvVersionDropdown from '../components/CvVersionDropdown';
import EmptyStateGuide from '../components/onboarding/EmptyStateGuide';
import PageGuideButton from '../components/onboarding/PageGuideButton';

const CVEditorPage = () => {
    const { addToast } = useToast();
    const confirm = useConfirm();
    const {
        profile,
        loading,
        error,
        handleProfileChange,
        handleMakeCV,
        handlePreviewCV,
        handleDownloadJSONResumeCV,
        isGeneratingCV,
    } = useProfile();

    const {
        versions,
        maxVersions,
        defaultVersion,
        loading: versionsLoading,
        canCreateMore,
        isFallbackMode,
        isMutating,
        createVersion,
        importPdfVersion,
        importCvFile,
        updateVersion,
        setDefaultVersion,
        deleteVersion,
    } = useCvVersions();

    const [selectedVersionId, setSelectedVersionId] = useState(null);
    const [showNewVersionModal, setShowNewVersionModal] = useState(false);
    const [showPreviewModal, setShowPreviewModal] = useState(false);
    const [selectedTheme, setSelectedTheme] = useState('claude');
    const [isQuickImporting, setIsQuickImporting] = useState(false);
    const quickImportInputRef = useRef(null);

    const [isPersonalMin, setIsPersonalMin] = useLocalStorage('profile_personal_minimized', false);

    const activeVersion = useMemo(() => {
        if (!versions || versions.length === 0) return null;
        if (selectedVersionId) {
            const match = versions.find((v) => v.id === selectedVersionId);
            if (match) return match;
        }
        return defaultVersion || versions[0];
    }, [versions, selectedVersionId, defaultVersion]);

    const hasRealVersion = Boolean(activeVersion && !activeVersion._fallback);
    const activeCvData = hasRealVersion ? activeVersion.cvData : profile.cvData;
    const activeCvName = hasRealVersion ? activeVersion.name : (profile.cv || '');

    const handleSectionChange = (sectionKey, htmlValue) => {
        if (hasRealVersion) {
            const nextCvData = { ...(activeVersion.cvData || {}), [sectionKey]: htmlValue };
            updateVersion({ id: activeVersion.id, cvData: nextCvData }).catch(() => {
                addToast('Failed to save CV section', 'error');
            });
            return;
        }
        handleProfileChange(`cvData.${sectionKey}`, htmlValue);
    };

    const handleCvFileNameChange = (newName) => {
        if (hasRealVersion) {
            updateVersion({ id: activeVersion.id, name: newName }).catch(() => {
                addToast('Failed to rename CV version', 'error');
            });
            return;
        }
        handleProfileChange('cv', newName);
    };

    const handleSetDefault = async (targetVersion) => {
        if (!targetVersion || targetVersion._fallback || targetVersion.isDefault) return;
        try {
            await setDefaultVersion(targetVersion.id);
            addToast(`"${targetVersion.name}" is now your active default CV.`, 'success');
        } catch (err) {
            addToast(err.response?.data?.message || 'Failed to set default CV', 'error');
        }
    };

    const handleDeleteVersion = async (targetVersion) => {
        if (!targetVersion || targetVersion._fallback || versions.length <= 1) return;
        const ok = await confirm(
            `Delete CV version "${targetVersion.name}"?${
                targetVersion.isDefault ? ' Another version will automatically become your default.' : ''
            }`
        );
        if (!ok) return;
        try {
            const res = await deleteVersion(targetVersion.id);
            if (activeVersion?.id === targetVersion.id) {
                setSelectedVersionId(res?.newDefaultId || null);
            }
            addToast(`Deleted "${targetVersion.name}".`, 'success');
        } catch (err) {
            addToast(err.response?.data?.message || 'Failed to delete CV version', 'error');
        }
    };

    const fetchActivePreviewHtml = useCallback(
        (themeId) => handlePreviewCV(themeId, activeCvData),
        [handlePreviewCV, activeCvData]
    );

    const handlePreviewError = useCallback(() => {
        addToast('Failed to load preview', 'error');
    }, [addToast]);

    const isCvLoading = loading || versionsLoading;

    const isActiveCvEmpty = useMemo(() => {
        if (!activeCvData || typeof activeCvData !== 'object') return true;
        return !Object.values(activeCvData).some(
            (val) => typeof val === 'string' && val.replace(/<[^>]+>/g, '').trim().length > 0
        );
    }, [activeCvData]);

    const handleQuickImportFile = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const uploader = importCvFile || importPdfVersion;
        if (!uploader) return;
        setIsQuickImporting(true);
        try {
            const created = await uploader({
                file,
                name: file.name,
                setAsDefault: isActiveCvEmpty || !hasRealVersion,
                replaceVersionId: !canCreateMore && activeVersion?.id && !activeVersion._fallback ? activeVersion.id : null,
                fillEmptyProfile: true,
            });
            if (created?.id) setSelectedVersionId(created.id);
            addToast(`Imported "${created?.name || file.name}" into your CV Editor.`, 'success');
        } catch (err) {
            addToast(err?.response?.data?.message || err?.message || 'Failed to import CV file.', 'error');
        } finally {
            setIsQuickImporting(false);
            if (quickImportInputRef.current) quickImportInputRef.current.value = '';
        }
    };

    if (error) {
        return (
            <div className="section" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '300px' }}>
                <div style={{ textAlign: 'center', color: '#ff6b6b' }}>
                    <div style={{ fontSize: '2rem', marginBottom: '12px' }}>⚠️</div>
                    <p>{error}</p>
                </div>
            </div>
        );
    }

    return (
        <div className="section profile-grid">
            <div className="toolbar profile-span cv-editor-toolbar">
                <div className="cv-editor-toolbar__left">
                    <h2 className="section-title desktop-only" style={{ margin: 0 }}>CV Editor</h2>
                    <div data-tour="cv-version-dropdown">
                    <CvVersionDropdown
                        versions={versions}
                        activeVersion={activeVersion}
                        maxVersions={maxVersions}
                        canCreateMore={canCreateMore}
                        isFallbackMode={isFallbackMode}
                        isMutating={isMutating}
                        loading={isCvLoading}
                        onSelectVersion={setSelectedVersionId}
                        onSetDefault={handleSetDefault}
                        onDeleteVersion={handleDeleteVersion}
                        onOpenNewModal={() => setShowNewVersionModal(true)}
                    />
                    </div>
                </div>

                <div className="cv-editor-toolbar__actions">
                    <button
                        type="button"
                        className="btn"
                        data-tour="cv-import-btn"
                        onClick={() => quickImportInputRef.current?.click()}
                        disabled={isQuickImporting || isCvLoading}
                        title="Import an existing PDF or Word (.docx) resume"
                    >
                        {isQuickImporting ? 'Importing…' : 'Import PDF / DOCX'}
                    </button>
                    <input
                        ref={quickImportInputRef}
                        type="file"
                        accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                        style={{ display: 'none' }}
                        onChange={handleQuickImportFile}
                    />
                    <button
                        className="btn btn-primary"
                        data-tour="cv-designs-btn"
                        onClick={() => setShowPreviewModal(true)}
                        disabled={isGeneratingCV || isCvLoading}
                    >
                        CV Designs
                    </button>
                    <button
                        className="btn"
                        onClick={() => handleMakeCV(activeCvData, activeCvName)}
                        disabled={isGeneratingCV || isCvLoading}
                    >
                        {isGeneratingCV ? 'Downloading...' : 'Download CV'}
                    </button>
                    <PageGuideButton tourId="cv-editor" />
                </div>
            </div>

            {!isCvLoading && isActiveCvEmpty && (
                <div className="profile-span">
                    <EmptyStateGuide
                        guideId="cv-editor"
                        icon="📄"
                        title="Load your existing CV or build one right here"
                        description="Upload a PDF or Word (.docx) resume to auto-populate every section and contact field in seconds, or start typing directly into the cards below."
                        primaryAction={{
                            label: isQuickImporting ? 'Importing…' : 'Upload Resume File',
                            onClick: () => quickImportInputRef.current?.click(),
                        }}
                        tourId="cv-editor"
                    />
                </div>
            )}

            <div className="card profile-span" data-tour="cv-personal-info">
                <div
                    className="card-title collapsible-header"
                    onClick={() => setIsPersonalMin(!isPersonalMin)}
                    style={{ marginBottom: isPersonalMin ? 0 : '14px', transition: 'margin 0.3s ease' }}
                >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                        Personal Info
                        {loading && <InlineSpinner size="xs" label="Loading personal info" />}
                    </span>
                    <svg className={`collapsible-icon ${isPersonalMin ? 'collapsed' : ''}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="18 15 12 9 6 15"></polyline>
                    </svg>
                </div>
                <div className={`collapsible-content ${isPersonalMin ? 'collapsed' : ''}`}>
                    <div className="collapsible-content-inner">
                        {loading ? (
                            <div className="section-inline-loader section-inline-loader--compact">
                                <InlineSpinner size="sm" label="Loading personal info fields" />
                            </div>
                        ) : (
                        <div className="personal-info-grid">
                            <div className="field-group">
                                <div className="field-label">Full Name</div>
                                <input className="field-input" value={profile.name || ''} onChange={(e) => handleProfileChange('name', e.target.value)} />
                            </div>
                            <div className="field-group">
                                <div className="field-label">Email Address</div>
                                <input className="field-input" type="email" value={profile.email || ''} onChange={(e) => handleProfileChange('email', e.target.value)} />
                            </div>
                            <div className="field-group">
                                <div className="field-label">Phone</div>
                                <input className="field-input" value={profile.phone || ''} onChange={(e) => handleProfileChange('phone', e.target.value)} />
                            </div>
                            <div className="field-group">
                                <div className="field-label">LinkedIn URL</div>
                                <input className="field-input" value={profile.linkedin || ''} onChange={(e) => handleProfileChange('linkedin', e.target.value)} />
                            </div>
                            <div className="field-group">
                                <div className="field-label">GitHub URL</div>
                                <input className="field-input" value={profile.github || profile.website || ''} onChange={(e) => handleProfileChange('github', e.target.value)} />
                            </div>
                            <div className="field-group">
                                <div className="field-label">CV File Name</div>
                                <input
                                    className="field-input"
                                    aria-label="CV File Name"
                                    placeholder="e.g. John_Doe_CV.pdf"
                                    value={activeCvName}
                                    onChange={(e) => handleCvFileNameChange(e.target.value)}
                                />
                            </div>
                        </div>
                        )}
                    </div>
                </div>
            </div>

            <EditableCVField title="Summary" value={activeCvData?.summary} loading={isCvLoading} onChange={(val) => handleSectionChange('summary', val)} />
            <EditableCVField title="Technical Skills" value={activeCvData?.technicalSkills} loading={isCvLoading} onChange={(val) => handleSectionChange('technicalSkills', val)} />
            <EditableCVField title="Education" value={activeCvData?.education} loading={isCvLoading} onChange={(val) => handleSectionChange('education', val)} />
            <EditableCVField title="Projects" value={activeCvData?.projects} loading={isCvLoading} onChange={(val) => handleSectionChange('projects', val)} />
            <EditableCVField title="Experience" value={activeCvData?.experience} loading={isCvLoading} onChange={(val) => handleSectionChange('experience', val)} />
            <EditableCVField title="Additional Information" value={activeCvData?.additionalInformation} loading={isCvLoading} onChange={(val) => handleSectionChange('additionalInformation', val)} />

            <NewCvVersionModal
                isOpen={showNewVersionModal}
                onClose={() => setShowNewVersionModal(false)}
                versions={versions}
                maxVersions={maxVersions}
                canCreateMore={canCreateMore}
                onCreateVersion={createVersion}
                onImportPdf={importCvFile || importPdfVersion}
                onCreated={(created) => {
                    if (created?.id) setSelectedVersionId(created.id);
                }}
            />

            {showPreviewModal && (
                <div style={{ position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', backgroundColor: 'rgba(0,0,0,0.6)', zIndex: 1000, display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
                    <div className="card" style={{ width: '90%', maxWidth: '900px', height: '90vh', display: 'flex', flexDirection: 'column', padding: '20px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                            <h3 style={{ margin: 0 }}>CV Preview {activeCvName ? `— ${activeCvName}` : ''}</h3>
                            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                                <button
                                    className="btn btn-primary"
                                    onClick={() => handleDownloadJSONResumeCV(selectedTheme, activeCvData, activeCvName)}
                                    disabled={isGeneratingCV}
                                    style={{ whiteSpace: 'nowrap' }}
                                >
                                    {isGeneratingCV ? 'Generating PDF…' : '⬇ Download PDF'}
                                </button>
                                <button className="btn" onClick={() => setShowPreviewModal(false)}>✕ Close</button>
                            </div>
                        </div>

                        <CVDesignPreview
                            selectedTheme={selectedTheme}
                            onSelectTheme={setSelectedTheme}
                            fetchPreviewHtml={fetchActivePreviewHtml}
                            onError={handlePreviewError}
                        />
                    </div>
                </div>
            )}
        </div>
    );
};

export default CVEditorPage;
