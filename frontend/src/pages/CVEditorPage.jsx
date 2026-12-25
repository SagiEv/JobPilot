import { useToast } from '../components/ToastProvider';
import { useConfirm } from '../components/ConfirmProvider';
import React, { useState, useCallback, useMemo, useRef, useLayoutEffect, useEffect } from 'react';
import { useProfile } from '../hooks/useProfile';
import { useCvVersions } from '../hooks/useCvVersions';
import { useLocalStorage } from '../hooks/useLocalStorage';
import InlineSpinner from '../components/InlineSpinner';
import EditableCVField from '../components/EditableCVField';
import CVDesignPreview from '../components/CVDesignPreview';
import NewCvVersionModal from '../components/NewCvVersionModal';
import CvVersionDropdown from '../components/CvVersionDropdown';
import CvImportReview from '../components/CvImportReview';
import EmptyStateGuide from '../components/onboarding/EmptyStateGuide';
import { AlertTriangleIcon, DownloadIcon } from '../components/Icons';
import {
    validateEntityName,
    validateOptionalEmail,
    validateOptionalPhone,
    validateOptionalUrl,
    extractApiValidationError,
} from '../utils/inputValidation';
import {
    normalizeSectionOrder,
    buildOrderedCvSections,
    reorderMiddleSections,
    moveMiddleSectionByDelta,
} from '../utils/cvSectionOrder';

const GripIcon = ({ size = 13 }) => (
    <svg
        width={size}
        height={size}
        viewBox="0 0 16 16"
        fill="currentColor"
        aria-hidden="true"
        style={{ flexShrink: 0, opacity: 0.55 }}
    >
        <circle cx="5.5" cy="3.5" r="1.2" />
        <circle cx="10.5" cy="3.5" r="1.2" />
        <circle cx="5.5" cy="8" r="1.2" />
        <circle cx="10.5" cy="8" r="1.2" />
        <circle cx="5.5" cy="12.5" r="1.2" />
        <circle cx="10.5" cy="12.5" r="1.2" />
    </svg>
);

const hasHtmlContent = (html) =>
    typeof html === 'string' && html.replace(/<[^>]+>/g, '').replace(/&nbsp;/gi, ' ').trim().length > 0;

const CVEditorPage = () => {
    const { addToast } = useToast();
    const confirm = useConfirm();
    const {
        profile,
        loading,
        error,
        refetch: refetchProfile,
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
    const [importedCvForReview, setImportedCvForReview] = useState(null);
    const [personalErrors, setPersonalErrors] = useState({});
    const quickImportInputRef = useRef(null);

    const [isPersonalMin, setIsPersonalMin] = useLocalStorage('profile_personal_minimized', false);
    const [layoutMode, setLayoutMode] = useLocalStorage('jobpilot_cv_editor_view_v1', 'vertical');
    const [activeSectionTab, setActiveSectionTab] = useState('personal');
    const [draggingSectionKey, setDraggingSectionKey] = useState(null);
    const [dragOverSectionKey, setDragOverSectionKey] = useState(null);
    const [optimisticOrder, setOptimisticOrder] = useState(null);
    const tabRefs = useRef({});
    const [pillStyle, setPillStyle] = useState({ left: 0, width: 0, ready: false });

    const measureActivePill = useCallback(() => {
        const el = tabRefs.current[activeSectionTab];
        if (!el) return;
        setPillStyle({
            left: el.offsetLeft,
            width: el.offsetWidth,
            ready: true,
        });
    }, [activeSectionTab]);

    useLayoutEffect(() => {
        if (layoutMode !== 'horizontal') return;
        measureActivePill();
    }, [layoutMode, activeSectionTab, measureActivePill]);

    useEffect(() => {
        if (layoutMode !== 'horizontal') return undefined;
        const onResize = () => measureActivePill();
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
    }, [layoutMode, measureActivePill]);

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

    const persistedSectionOrder = useMemo(
        () => normalizeSectionOrder(activeCvData?.sectionOrder),
        [activeCvData?.sectionOrder]
    );
    const activeOrderKey = `${activeVersion?.id || 'profile'}:${persistedSectionOrder.join(',')}`;
    const sectionOrder = optimisticOrder && optimisticOrder.key === activeOrderKey
        ? optimisticOrder.order
        : persistedSectionOrder;
    const orderedCvSections = useMemo(() => buildOrderedCvSections(sectionOrder), [sectionOrder]);

    const effectiveCvData = useMemo(
        () => ({ ...(activeCvData || {}), sectionOrder }),
        [activeCvData, sectionOrder]
    );

    const handlePersistSectionOrder = useCallback((nextMiddleOrder) => {
        if (!nextMiddleOrder) return;
        setOptimisticOrder({ key: activeOrderKey, order: nextMiddleOrder });
        const nextCvData = { ...(activeCvData || {}), sectionOrder: nextMiddleOrder };
        if (hasRealVersion) {
            updateVersion({ id: activeVersion.id, cvData: nextCvData }).catch((err) => {
                setOptimisticOrder(null);
                addToast(extractApiValidationError(err, 'Failed to save CV section order'), 'error');
            });
        } else {
            handleProfileChange('cvData', nextCvData);
        }
    }, [activeOrderKey, activeCvData, hasRealVersion, activeVersion, updateVersion, handleProfileChange, addToast]);

    const handleSectionDragStart = (key, e) => {
        setDraggingSectionKey(key);
        if (e.dataTransfer) {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', key);
        }
    };

    const handleSectionDragOver = (targetKey, e) => {
        if (!draggingSectionKey || draggingSectionKey === targetKey) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        if (dragOverSectionKey !== targetKey) setDragOverSectionKey(targetKey);
    };

    const handleSectionDrop = (targetKey, e) => {
        e.preventDefault();
        const sourceKey = draggingSectionKey || e.dataTransfer?.getData('text/plain');
        setDraggingSectionKey(null);
        setDragOverSectionKey(null);
        const nextOrder = reorderMiddleSections(sectionOrder, sourceKey, targetKey);
        if (nextOrder) {
            handlePersistSectionOrder(nextOrder);
        }
    };

    const handleSectionDragEnd = () => {
        setDraggingSectionKey(null);
        setDragOverSectionKey(null);
    };

    const handleMoveSection = (key, delta) => {
        const nextOrder = moveMiddleSectionByDelta(sectionOrder, key, delta);
        if (nextOrder) {
            handlePersistSectionOrder(nextOrder);
        }
    };

    const handleSectionChange = (sectionKey, htmlValue) => {
        if (hasRealVersion) {
            const nextCvData = { ...(activeVersion.cvData || {}), sectionOrder, [sectionKey]: htmlValue };
            updateVersion({ id: activeVersion.id, cvData: nextCvData }).catch((err) => {
                addToast(extractApiValidationError(err, 'Failed to save CV section'), 'error');
            });
            return;
        }
        handleProfileChange(`cvData.${sectionKey}`, htmlValue);
    };

    const handleCvFileNameChange = (newName) => {
        if (personalErrors.cv) setPersonalErrors(prev => ({ ...prev, cv: null }));
        if (hasRealVersion) {
            updateVersion({ id: activeVersion.id, name: newName }).catch((err) => {
                addToast(extractApiValidationError(err, 'Failed to rename CV version'), 'error');
            });
            return;
        }
        handleProfileChange('cv', newName);
    };

    const validatePersonalFieldOnBlur = (field, rawVal) => {
        let check;
        if (field === 'name') {
            check = validateEntityName(rawVal, { label: 'Full Name', required: false, minLen: 2, maxLen: 120, requireLetter: true });
        } else if (field === 'email') {
            check = validateOptionalEmail(rawVal, { label: 'Email Address' });
        } else if (field === 'phone') {
            check = validateOptionalPhone(rawVal, { label: 'Phone' });
        } else if (field === 'linkedin') {
            check = validateOptionalUrl(rawVal, { label: 'LinkedIn URL' });
        } else if (field === 'github') {
            check = validateOptionalUrl(rawVal, { label: 'GitHub URL' });
        } else if (field === 'cv') {
            check = validateEntityName(rawVal, { label: 'CV File Name', required: false, minLen: 2, maxLen: 120 });
        }
        if (!check) return;
        setPersonalErrors(prev => ({ ...prev, [field]: check.valid ? null : check.error }));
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
            `Delete CV version "${targetVersion.name}"?${targetVersion.isDefault ? ' Another version will automatically become your default.' : ''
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
        (themeId) => handlePreviewCV(themeId, effectiveCvData),
        [handlePreviewCV, effectiveCvData]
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
            if (created) setImportedCvForReview(created);
            addToast(`Imported "${created?.name || file.name}" into your CV Editor.`, 'success');
        } catch (err) {
            addToast(err?.response?.data?.message || err?.message || 'Failed to import CV file.', 'error');
        } finally {
            setIsQuickImporting(false);
            if (quickImportInputRef.current) quickImportInputRef.current.value = '';
        }
    };

    const horizontalTabs = useMemo(() => {
        const hasPersonal = Boolean(
            profile?.name || profile?.email || profile?.phone || profile?.linkedin || profile?.github || profile?.website
        );
        return [
            { key: 'personal', title: 'Personal Info', filled: hasPersonal, reorderable: false },
            ...orderedCvSections.map((sec) => ({
                key: sec.key,
                title: sec.title,
                filled: hasHtmlContent(activeCvData?.[sec.key]),
                reorderable: sec.reorderable,
            })),
        ];
    }, [profile, activeCvData, orderedCvSections]);

    useLayoutEffect(() => {
        if (layoutMode !== 'horizontal') return;
        measureActivePill();
    }, [layoutMode, sectionOrder, measureActivePill]);

    if (error) {
        return (
            <div className="section" role="alert" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '300px' }}>
                <div style={{ textAlign: 'center', color: 'var(--danger-c)' }}>
                    <div style={{ marginBottom: '12px' }}><AlertTriangleIcon size={28} /></div>
                    <p style={{ marginBottom: '12px' }}>{error}</p>
                    {typeof refetchProfile === 'function' && (
                        <button type="button" className="btn btn-sm" onClick={() => refetchProfile()}>
                            Retry
                        </button>
                    )}
                </div>
            </div>
        );
    }

    const personalInfoCard = (
        <div className="card profile-span" data-tour="cv-personal-info">
            <div
                className="card-title collapsible-header"
                onClick={() => {
                    if (layoutMode === 'vertical') setIsPersonalMin(!isPersonalMin);
                }}
                style={{
                    marginBottom: layoutMode === 'vertical' && isPersonalMin ? 0 : '14px',
                    transition: 'margin 0.3s ease',
                    cursor: layoutMode === 'vertical' ? 'pointer' : 'default',
                }}
            >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                    Personal Info
                    {loading && <InlineSpinner size="xs" label="Loading personal info" />}
                </span>
                {layoutMode === 'vertical' && (
                    <svg className={`collapsible-icon ${isPersonalMin ? 'collapsed' : ''}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="18 15 12 9 6 15"></polyline>
                    </svg>
                )}
            </div>
            <div className={`collapsible-content ${layoutMode === 'vertical' && isPersonalMin ? 'collapsed' : ''}`}>
                <div className="collapsible-content-inner">
                    {loading ? (
                        <div className="section-inline-loader section-inline-loader--compact">
                            <InlineSpinner size="sm" label="Loading personal info fields" />
                        </div>
                    ) : (
                        <div className="personal-info-grid">
                            <div className="field-group">
                                <div className="field-label">Full Name <span style={{ opacity: 0.55, fontWeight: 400 }}>(optional)</span></div>
                                <input
                                    className={`field-input${personalErrors.name ? ' field-input--error' : ''}`}
                                    aria-invalid={Boolean(personalErrors.name)}
                                    value={profile.name || ''}
                                    onChange={(e) => {
                                        if (personalErrors.name) setPersonalErrors(prev => ({ ...prev, name: null }));
                                        handleProfileChange('name', e.target.value);
                                    }}
                                    onBlur={(e) => validatePersonalFieldOnBlur('name', e.target.value)}
                                />
                                {personalErrors.name && <div role="alert" className="field-error-msg">{personalErrors.name}</div>}
                            </div>
                            <div className="field-group">
                                <div className="field-label">Email Address <span style={{ opacity: 0.55, fontWeight: 400 }}>(optional)</span></div>
                                <input
                                    className={`field-input${personalErrors.email ? ' field-input--error' : ''}`}
                                    aria-invalid={Boolean(personalErrors.email)}
                                    type="email"
                                    value={profile.email || ''}
                                    onChange={(e) => {
                                        if (personalErrors.email) setPersonalErrors(prev => ({ ...prev, email: null }));
                                        handleProfileChange('email', e.target.value);
                                    }}
                                    onBlur={(e) => validatePersonalFieldOnBlur('email', e.target.value)}
                                />
                                {personalErrors.email && <div role="alert" className="field-error-msg">{personalErrors.email}</div>}
                            </div>
                            <div className="field-group">
                                <div className="field-label">Phone <span style={{ opacity: 0.55, fontWeight: 400 }}>(optional)</span></div>
                                <input
                                    className={`field-input${personalErrors.phone ? ' field-input--error' : ''}`}
                                    aria-invalid={Boolean(personalErrors.phone)}
                                    value={profile.phone || ''}
                                    onChange={(e) => {
                                        if (personalErrors.phone) setPersonalErrors(prev => ({ ...prev, phone: null }));
                                        handleProfileChange('phone', e.target.value);
                                    }}
                                    onBlur={(e) => validatePersonalFieldOnBlur('phone', e.target.value)}
                                />
                                {personalErrors.phone && <div role="alert" className="field-error-msg">{personalErrors.phone}</div>}
                            </div>
                            <div className="field-group">
                                <div className="field-label">LinkedIn URL <span style={{ opacity: 0.55, fontWeight: 400 }}>(optional)</span></div>
                                <input
                                    className={`field-input${personalErrors.linkedin ? ' field-input--error' : ''}`}
                                    aria-invalid={Boolean(personalErrors.linkedin)}
                                    value={profile.linkedin || ''}
                                    onChange={(e) => {
                                        if (personalErrors.linkedin) setPersonalErrors(prev => ({ ...prev, linkedin: null }));
                                        handleProfileChange('linkedin', e.target.value);
                                    }}
                                    onBlur={(e) => validatePersonalFieldOnBlur('linkedin', e.target.value)}
                                />
                                {personalErrors.linkedin && <div role="alert" className="field-error-msg">{personalErrors.linkedin}</div>}
                            </div>
                            <div className="field-group">
                                <div className="field-label">GitHub URL <span style={{ opacity: 0.55, fontWeight: 400 }}>(optional)</span></div>
                                <input
                                    className={`field-input${personalErrors.github ? ' field-input--error' : ''}`}
                                    aria-invalid={Boolean(personalErrors.github)}
                                    value={profile.github || profile.website || ''}
                                    onChange={(e) => {
                                        if (personalErrors.github) setPersonalErrors(prev => ({ ...prev, github: null }));
                                        handleProfileChange('github', e.target.value);
                                    }}
                                    onBlur={(e) => validatePersonalFieldOnBlur('github', e.target.value)}
                                />
                                {personalErrors.github && <div role="alert" className="field-error-msg">{personalErrors.github}</div>}
                            </div>
                            <div className="field-group">
                                <div className="field-label">CV File Name</div>
                                <input
                                    className={`field-input${personalErrors.cv ? ' field-input--error' : ''}`}
                                    aria-invalid={Boolean(personalErrors.cv)}
                                    aria-label="CV File Name"
                                    placeholder="e.g. John_Doe_CV.pdf"
                                    value={activeCvName}
                                    onChange={(e) => handleCvFileNameChange(e.target.value)}
                                    onBlur={(e) => validatePersonalFieldOnBlur('cv', e.target.value)}
                                />
                                {personalErrors.cv && <div role="alert" className="field-error-msg">{personalErrors.cv}</div>}
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );

    return (
        <div className="section cv-editor-page">
            <div className="toolbar cv-editor-toolbar">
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
                    <div className="cv-layout-toggle" role="group" aria-label="CV Editor layout view" data-tour="cv-layout-toggle">
                        <button
                            type="button"
                            className={`cv-layout-toggle__btn${layoutMode === 'vertical' ? ' is-active' : ''}`}
                            aria-pressed={layoutMode === 'vertical'}
                            onClick={() => setLayoutMode('vertical')}
                            title="Vertical stacked sections view"
                        >
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <rect x="3" y="3" width="18" height="7" rx="1.5" />
                                <rect x="3" y="14" width="18" height="7" rx="1.5" />
                            </svg>
                            <span className="cv-layout-toggle__label">Vertical</span>
                        </button>
                        <button
                            type="button"
                            className={`cv-layout-toggle__btn${layoutMode === 'horizontal' ? ' is-active' : ''}`}
                            aria-pressed={layoutMode === 'horizontal'}
                            onClick={() => setLayoutMode('horizontal')}
                            title="Horizontal pill tabs view"
                        >
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <rect x="3" y="3" width="5" height="4" rx="1" />
                                <rect x="10" y="3" width="5" height="4" rx="1" />
                                <rect x="17" y="3" width="4" height="4" rx="1" />
                                <rect x="3" y="10" width="18" height="11" rx="1.5" />
                            </svg>
                            <span className="cv-layout-toggle__label">Horizontal</span>
                        </button>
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
                        {isQuickImporting ? 'Importing…' : 'Import'}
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
                        data-tour="cv-download-btn"
                        onClick={() => handleMakeCV(effectiveCvData, activeCvName)}
                        disabled={isGeneratingCV || isCvLoading}
                    >
                        {isGeneratingCV ? 'Downloading...' : 'Download CV'}
                    </button>
                </div>
            </div>

            <div className="cv-editor-scroll">
            <div className="profile-grid cv-editor-grid" data-tour="cv-sections-area">
            {!isCvLoading && isActiveCvEmpty && (
                <div className="profile-span">
                    <EmptyStateGuide
                        guideId="cv-editor"
                        icon={
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                                <polyline points="14 2 14 8 20 8" />
                                <line x1="16" y1="13" x2="8" y2="13" />
                                <line x1="16" y1="17" x2="8" y2="17" />
                            </svg>
                        }
                        title="Upload your CV or fill it in for clean ATS & Design exports"
                        description="Upload a PDF/DOCX to auto-populate every section and review it right away — or type manually: fill Personal Info for the header, group Technical Skills by category (e.g. Languages: Python, Java) or bullets, and format Experience, Education & Projects with bold role/degree headings + dates followed by bullet points."
                        primaryAction={{
                            label: isQuickImporting ? 'Importing…' : 'Upload Resume File',
                            onClick: () => quickImportInputRef.current?.click(),
                        }}
                        tourId="cv-editor"
                    />
                </div>
            )}

            {layoutMode === 'horizontal' ? (
                <div className="profile-span">
                    <div className="cv-section-tabs-wrap">
                        <div className="cv-section-tabs" role="tablist" aria-label="CV sections">
                            <span
                                className="cv-section-tabs__pill"
                                aria-hidden="true"
                                style={{
                                    transform: `translateX(${pillStyle.left}px)`,
                                    width: `${pillStyle.width}px`,
                                    opacity: pillStyle.ready && pillStyle.width > 0 ? 1 : 0,
                                }}
                            />
                            {horizontalTabs.map((tab) => {
                                const isActive = activeSectionTab === tab.key;
                                const isDragging = draggingSectionKey === tab.key;
                                const isDragOver = dragOverSectionKey === tab.key;
                                return (
                                    <button
                                        key={tab.key}
                                        ref={(el) => {
                                            tabRefs.current[tab.key] = el;
                                        }}
                                        type="button"
                                        role="tab"
                                        aria-selected={isActive}
                                        draggable={tab.reorderable}
                                        data-section-key={tab.key}
                                        data-reorderable={tab.reorderable ? 'true' : 'false'}
                                        title={tab.reorderable ? 'Drag to reorder section in CV' : undefined}
                                        className={`cv-section-tab${isActive ? ' is-active' : ''}${tab.reorderable ? ' cv-section-tab--draggable' : ''}${isDragging ? ' is-dragging' : ''}${isDragOver ? ' is-drag-over' : ''}`}
                                        onClick={() => setActiveSectionTab(tab.key)}
                                        onDragStart={tab.reorderable ? (e) => handleSectionDragStart(tab.key, e) : undefined}
                                        onDragOver={tab.reorderable ? (e) => handleSectionDragOver(tab.key, e) : undefined}
                                        onDragLeave={tab.reorderable ? () => { if (dragOverSectionKey === tab.key) setDragOverSectionKey(null); } : undefined}
                                        onDrop={tab.reorderable ? (e) => handleSectionDrop(tab.key, e) : undefined}
                                        onDragEnd={tab.reorderable ? handleSectionDragEnd : undefined}
                                    >
                                        {tab.reorderable && <GripIcon size={11} />}
                                        <span>{tab.title}</span>
                                        {tab.filled && <span className="cv-section-tab__dot" aria-hidden="true" />}
                                    </button>
                                );
                            })}
                        </div>
                        <div className="cv-reorder-hint">
                            Drag Technical Skills, Education, Projects, or Experience to reorder how they appear in your CV.
                        </div>
                    </div>

                    <div className="cv-horizontal-stage" key={activeSectionTab} role="tabpanel">
                        {activeSectionTab === 'personal' ? (
                            personalInfoCard
                        ) : (() => {
                            const sec = orderedCvSections.find((s) => s.key === activeSectionTab) || orderedCvSections[0];
                            const middleIdx = sectionOrder.indexOf(sec.key);
                            return (
                                <EditableCVField
                                    key={sec.key}
                                    title={sec.title}
                                    value={activeCvData?.[sec.key]}
                                    loading={isCvLoading}
                                    extraActions={sec.reorderable ? (
                                        <span className="cv-reorder-btns">
                                            <button
                                                type="button"
                                                className="cv-reorder-btn"
                                                disabled={middleIdx <= 0}
                                                title={`Move ${sec.title} earlier`}
                                                aria-label={`Move ${sec.title} earlier`}
                                                onClick={() => handleMoveSection(sec.key, -1)}
                                            >
                                                ←
                                            </button>
                                            <button
                                                type="button"
                                                className="cv-reorder-btn"
                                                disabled={middleIdx === -1 || middleIdx >= sectionOrder.length - 1}
                                                title={`Move ${sec.title} later`}
                                                aria-label={`Move ${sec.title} later`}
                                                onClick={() => handleMoveSection(sec.key, 1)}
                                            >
                                                →
                                            </button>
                                        </span>
                                    ) : null}
                                    onChange={(val) => handleSectionChange(sec.key, val)}
                                />
                            );
                        })()}
                    </div>
                </div>
            ) : (
                <>
                    {personalInfoCard}
                    {orderedCvSections.map((sec) => {
                        const isDragging = draggingSectionKey === sec.key;
                        const isDragOver = dragOverSectionKey === sec.key;
                        const middleIdx = sectionOrder.indexOf(sec.key);
                        return (
                            <EditableCVField
                                key={sec.key}
                                title={sec.title}
                                value={activeCvData?.[sec.key]}
                                loading={isCvLoading}
                                className={`${sec.reorderable ? 'cv-card--draggable' : ''}${isDragging ? ' cv-card--dragging' : ''}${isDragOver ? ' cv-card--drag-over' : ''}`.trim()}
                                dragHandle={sec.reorderable ? (
                                    <span
                                        className="cv-card-drag-handle"
                                        title={`Drag to reorder ${sec.title}`}
                                        aria-hidden="true"
                                    >
                                        <GripIcon size={13} />
                                    </span>
                                ) : null}
                                extraActions={sec.reorderable ? (
                                    <span className="cv-reorder-btns">
                                        <button
                                            type="button"
                                            className="cv-reorder-btn"
                                            disabled={middleIdx <= 0}
                                            title={`Move ${sec.title} up`}
                                            aria-label={`Move ${sec.title} up`}
                                            onClick={() => handleMoveSection(sec.key, -1)}
                                        >
                                            ↑
                                        </button>
                                        <button
                                            type="button"
                                            className="cv-reorder-btn"
                                            disabled={middleIdx === -1 || middleIdx >= sectionOrder.length - 1}
                                            title={`Move ${sec.title} down`}
                                            aria-label={`Move ${sec.title} down`}
                                            onClick={() => handleMoveSection(sec.key, 1)}
                                        >
                                            ↓
                                        </button>
                                    </span>
                                ) : null}
                                wrapperProps={sec.reorderable ? {
                                    draggable: true,
                                    'data-section-key': sec.key,
                                    'data-reorderable': 'true',
                                    onDragStart: (e) => handleSectionDragStart(sec.key, e),
                                    onDragOver: (e) => handleSectionDragOver(sec.key, e),
                                    onDragLeave: () => { if (dragOverSectionKey === sec.key) setDragOverSectionKey(null); },
                                    onDrop: (e) => handleSectionDrop(sec.key, e),
                                    onDragEnd: handleSectionDragEnd,
                                } : {
                                    'data-section-key': sec.key,
                                    'data-reorderable': 'false',
                                }}
                                onChange={(val) => handleSectionChange(sec.key, val)}
                            />
                        );
                    })}
                </>
            )}
            </div>
            </div>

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
                    if (created?.source === 'imported') {
                        setImportedCvForReview(created);
                    }
                }}
            />

            <CvImportReview
                importedVersion={importedCvForReview}
                profile={profile}
                onSavePersonalInfo={handleProfileChange}
                onUpdateCvData={async (versionId, nextCvData) => {
                    await updateVersion({ id: versionId, cvData: nextCvData });
                    setImportedCvForReview((prev) => (prev ? { ...prev, cvData: nextCvData } : prev));
                }}
                onReupload={() => {
                    setImportedCvForReview(null);
                    quickImportInputRef.current?.click();
                }}
                onClose={() => setImportedCvForReview(null)}
            />

            {showPreviewModal && (
                <div style={{ position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', backgroundColor: 'rgba(0,0,0,0.6)', zIndex: 1000, display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
                    <div className="card" style={{ width: '90%', maxWidth: '900px', height: '90vh', display: 'flex', flexDirection: 'column', padding: '20px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                            <h3 style={{ margin: 0 }}>CV Preview {activeCvName ? `— ${activeCvName}` : ''}</h3>
                            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                                <button
                                    className="btn btn-primary"
                                    onClick={() => handleDownloadJSONResumeCV(selectedTheme, effectiveCvData, activeCvName)}
                                    disabled={isGeneratingCV}
                                    style={{ whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                                >
                                    {isGeneratingCV ? 'Generating PDF…' : <><DownloadIcon size={14} /> Download PDF</>}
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
