import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useProfile } from '../hooks/useProfile';
import { useSkills } from '../hooks/useSkills';
import { useExperience } from '../hooks/useExperience';
import { useCvVersions } from '../hooks/useCvVersions';
import { useToast } from '../components/ToastProvider';
import InlineSpinner from '../components/InlineSpinner';
import CareerGoalsSection from '../components/candidate-data/CareerGoalsSection';
import SkillsSection from '../components/candidate-data/SkillsSection';
import PortfolioSection from '../components/candidate-data/PortfolioSection';
import CvVersionsSection from '../components/candidate-data/CvVersionsSection';
import EmptyStateGuide from '../components/onboarding/EmptyStateGuide';
import QueryErrorBanner from '../components/QueryErrorBanner';

const VALID_SUB_TABS = ['cv', 'career', 'skills', 'portfolio'];

const hasPopulatedCvData = (cvData) => {
    if (!cvData || typeof cvData !== 'object') return false;
    return Object.values(cvData).some(
        (val) => typeof val === 'string' && val.replace(/<[^>]+>/g, '').replace(/&nbsp;/gi, ' ').trim().length > 0
    );
};

const CandidateDataPage = ({ initialSubTab = null, onInitialSubTabConsumed }) => {
    const normalizedInitial = VALID_SUB_TABS.includes(initialSubTab) ? initialSubTab : 'cv';
    const [activeSubTab, setActiveSubTab] = useState(normalizedInitial);
    const [prevInitialSubTab, setPrevInitialSubTab] = useState(initialSubTab);

    const { addToast } = useToast();
    const {
        profile,
        loading: profileLoading,
        error: profileError,
        handleProfileChange,
        handlePreviewCV,
        handleDownloadJSONResumeCV,
        isGeneratingCV,
    } = useProfile();
    const { skills, loading: skillsLoading, error: skillsError, refetch: refetchSkills, addSkill, updateSkill, deleteSkill } = useSkills();
    const { projects, loading: projectsLoading, error: projectsError, refetch: refetchProjects, addProject, updateProject, deleteProject } = useExperience();
    const {
        versions: cvVersions,
        maxVersions: maxCvVersions,
        defaultVersion,
        loading: cvVersionsLoading,
        error: cvVersionsError,
        refetch: refetchCvVersions,
        isFallbackMode: isVersionsFallback,
        isMutating: isSwitchingCv,
        setDefaultVersion,
    } = useCvVersions();

    if (initialSubTab != null && initialSubTab !== prevInitialSubTab) {
        setPrevInitialSubTab(initialSubTab);
        if (VALID_SUB_TABS.includes(initialSubTab)) {
            setActiveSubTab(initialSubTab);
        }
    }

    useEffect(() => {
        if (initialSubTab != null) {
            onInitialSubTabConsumed?.();
        }
    }, [initialSubTab, onInitialSubTabConsumed]);

    useEffect(() => {
        const onTourAction = (e) => {
            const detail = e?.detail;
            if (detail?.page === 'candidate-data' && VALID_SUB_TABS.includes(detail.subTab)) {
                setActiveSubTab(detail.subTab);
            }
        };
        window.addEventListener('jobpilot:tour-action', onTourAction);
        return () => window.removeEventListener('jobpilot:tour-action', onTourAction);
    }, []);

    const hasPopulatedCv =
        hasPopulatedCvData(defaultVersion?.cvData) ||
        hasPopulatedCvData(profile?.cvData) ||
        (cvVersions || []).some((v) => hasPopulatedCvData(v.cvData));

    const pageRef = useRef(null);

    const handleSelectSubTab = useCallback((tabId) => {
        setActiveSubTab(tabId);
        const scrollParent = pageRef.current?.closest('.content');
        if (scrollParent && scrollParent.scrollTop > 0) {
            scrollParent.scrollTo({ top: 0, behavior: 'smooth' });
        }
    }, []);

    const handleActiveCvChange = async (versionId) => {
        if (!versionId || versionId === defaultVersion?.id || isVersionsFallback) return;
        const chosen = cvVersions.find((v) => v.id === versionId);
        try {
            await setDefaultVersion(versionId);
            addToast(`Default CV set to "${chosen?.name || 'selected version'}".`, 'success');
        } catch (err) {
            addToast(err.response?.data?.message || 'Failed to change default CV version', 'error');
        }
    };

    const handlePreviewError = useCallback(() => {
        addToast('Failed to load CV preview', 'error');
    }, [addToast]);

    const subTabs = [
        { id: 'cv', label: 'CV', count: cvVersions.length, loading: cvVersionsLoading },
        { id: 'career', label: 'Career & Goals', count: null, loading: false },
        { id: 'skills', label: 'Skills', count: skills.length, loading: skillsLoading },
        { id: 'portfolio', label: 'Portfolio', count: projects.length, loading: projectsLoading },
    ];

    return (
        <div ref={pageRef} className="section page-shell candidate-data-page">
            <div className="page-topbar-shell page-topbar-shell--tabbed candidate-topbar-shell">
                <div className="page-topbar candidate-topbar">
                    <div className="page-topbar__heading">
                        <h2 className="section-title desktop-only">Candidate Data</h2>
                        <p className="section-subtitle">
                            Your CVs, career goals, skills, and project portfolio — used for built-in Role-Fit scoring and AI-powered tools across JobPilot.
                        </p>
                    </div>

                    <div className="candidate-tabs-wrap">
                        <div className="candidate-tabs" role="tablist" aria-label="Candidate Data sections" data-tour="candidate-tabs">
                            {subTabs.map((tab) => (
                                <button
                                    key={tab.id}
                                    type="button"
                                    role="tab"
                                    data-tour={`candidate-tab-${tab.id}`}
                                    aria-selected={activeSubTab === tab.id}
                                    className={`candidate-tab ${activeSubTab === tab.id ? 'active' : ''}`}
                                    onClick={() => handleSelectSubTab(tab.id)}
                                >
                                    <span>{tab.label}</span>
                                    {tab.count !== null && (
                                        <span className="candidate-tab__count">
                                            {tab.loading ? (
                                                <InlineSpinner size="xs" tone="inherit" label={`Loading ${tab.label} count`} />
                                            ) : (
                                                tab.count
                                            )}
                                        </span>
                                    )}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            </div>

            <div className="candidate-data-body">
                <div className="candidate-tab-panel" role="tabpanel" data-tour="candidate-panel">
                    {activeSubTab === 'cv' && (
                        <>
                            {cvVersionsError && (
                                <QueryErrorBanner
                                    compact
                                    message={cvVersionsError}
                                    onRetry={refetchCvVersions}
                                />
                            )}
                            {!cvVersionsLoading && !profileLoading && !cvVersionsError && !hasPopulatedCv && (
                                <EmptyStateGuide
                                    guideId="candidate-cv"
                                    compact
                                    icon={
                                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                                            <polyline points="14 2 14 8 20 8" />
                                            <line x1="16" y1="13" x2="8" y2="13" />
                                            <line x1="16" y1="17" x2="8" y2="17" />
                                        </svg>
                                    }
                                    title="Upload or fill in your active CV first"
                                    description="Your default CV powers Role-Fit scores, Mail Creation, and CV Tailoring. Open CV Editor to upload a PDF/DOCX or build one cleanly with Personal Info, categorized Skills, and bold headings + bullet points for Experience and Education."
                                    primaryAction={{
                                        label: 'Open CV Editor →',
                                        onClick: () =>
                                            window.dispatchEvent(new CustomEvent('jobpilot:navigate', { detail: 'cv-editor' })),
                                    }}
                                    tourId="cv-editor"
                                />
                            )}
                            <CvVersionsSection
                                versions={cvVersions}
                                maxVersions={maxCvVersions}
                                loading={cvVersionsLoading}
                                isFallbackMode={isVersionsFallback}
                                isSwitching={isSwitchingCv}
                                onSelectActive={handleActiveCvChange}
                                profile={profile}
                                onPreviewCV={handlePreviewCV}
                                onDownloadPdf={handleDownloadJSONResumeCV}
                                isGeneratingCV={isGeneratingCV}
                                onPreviewError={handlePreviewError}
                            />
                        </>
                    )}
                    {activeSubTab === 'career' && (
                        <div className="candidate-tab-scroll">
                            {!profileLoading && !String(profile?.roles || '').trim() && (!profile?.experiences || profile.experiences.length === 0) && (
                                <EmptyStateGuide
                                    guideId="candidate-career"
                                    compact
                                    icon={
                                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                            <circle cx="12" cy="12" r="10" />
                                            <circle cx="12" cy="12" r="6" />
                                            <circle cx="12" cy="12" r="2" />
                                        </svg>
                                    }
                                    title="Tell AI what roles you're targeting"
                                    description="Add your target role titles and work experience below so Role-Fit scoring and CV Tailoring prioritize the right seniority and domain."
                                />
                            )}
                            <CareerGoalsSection
                                profile={profile}
                                loading={profileLoading}
                                error={profileError}
                                onProfileChange={handleProfileChange}
                            />
                        </div>
                    )}
                    {activeSubTab === 'skills' && (
                        <>
                            {skillsError && (
                                <QueryErrorBanner
                                    compact
                                    message={skillsError}
                                    onRetry={refetchSkills}
                                />
                            )}
                            {!skillsLoading && !skillsError && skills.length === 0 && (
                                <EmptyStateGuide
                                    guideId="candidate-skills"
                                    compact
                                    icon={
                                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                            <polyline points="16 18 22 12 16 6" />
                                            <polyline points="8 6 2 12 8 18" />
                                        </svg>
                                    }
                                    title="Add your core skills"
                                    description="Listing your technical and domain skills helps AI accurately score job descriptions and highlight verified matches in tailored CVs."
                                />
                            )}
                            <SkillsSection
                                skills={skills}
                                loading={skillsLoading}
                                addSkill={addSkill}
                                updateSkill={updateSkill}
                                deleteSkill={deleteSkill}
                            />
                        </>
                    )}
                    {activeSubTab === 'portfolio' && (
                        <>
                            {projectsError && (
                                <QueryErrorBanner
                                    compact
                                    message={projectsError}
                                    onRetry={refetchProjects}
                                />
                            )}
                            {!projectsLoading && !projectsError && projects.length === 0 && (
                                <EmptyStateGuide
                                    guideId="candidate-portfolio"
                                    compact
                                    icon={
                                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                            <rect x="2" y="7" width="20" height="14" rx="2" ry="2" />
                                            <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
                                        </svg>
                                    }
                                    title="Add notable projects to your portfolio"
                                    description="AI draws from your project list when tailoring your CV so relevant achievements can be surfaced without fabricating experience."
                                />
                            )}
                            <PortfolioSection
                                projects={projects}
                                loading={projectsLoading}
                                addProject={addProject}
                                updateProject={updateProject}
                                deleteProject={deleteProject}
                            />
                        </>
                    )}
                </div>
            </div>
        </div>
    );
};

export default CandidateDataPage;
