import React, { useState, useEffect } from 'react';
import { useProfile } from '../hooks/useProfile';
import { useSkills } from '../hooks/useSkills';
import { useExperience } from '../hooks/useExperience';
import { useCvVersions } from '../hooks/useCvVersions';
import { useToast } from '../components/ToastProvider';
import CareerGoalsSection from '../components/candidate-data/CareerGoalsSection';
import SkillsSection from '../components/candidate-data/SkillsSection';
import PortfolioSection from '../components/candidate-data/PortfolioSection';
import CvVersionsSection from '../components/candidate-data/CvVersionsSection';

const VALID_SUB_TABS = ['career', 'skills', 'portfolio', 'cv'];

const CandidateDataPage = ({ initialSubTab = null, onInitialSubTabConsumed }) => {
    const normalizedInitial = VALID_SUB_TABS.includes(initialSubTab) ? initialSubTab : 'career';
    const [activeSubTab, setActiveSubTab] = useState(normalizedInitial);
    const [prevInitialSubTab, setPrevInitialSubTab] = useState(initialSubTab);

    const { addToast } = useToast();
    const { profile, loading: profileLoading, error: profileError, handleProfileChange } = useProfile();
    const { skills, loading: skillsLoading, addSkill, deleteSkill } = useSkills();
    const { projects, loading: projectsLoading, addProject, updateProject, deleteProject } = useExperience();
    const {
        versions: cvVersions,
        maxVersions: maxCvVersions,
        defaultVersion,
        loading: cvVersionsLoading,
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

    const handleActiveCvChange = async (versionId) => {
        if (!versionId || versionId === defaultVersion?.id || isVersionsFallback) return;
        const chosen = cvVersions.find((v) => v.id === versionId);
        try {
            await setDefaultVersion(versionId);
            addToast(`Active CV switched to "${chosen?.name || 'selected version'}".`, 'success');
        } catch (err) {
            addToast(err.response?.data?.message || 'Failed to change active CV version', 'error');
        }
    };

    const subTabs = [
        { id: 'career', label: 'Career & Goals', count: null },
        { id: 'skills', label: 'Skills', count: skills.length },
        { id: 'portfolio', label: 'Portfolio', count: projects.length },
        { id: 'cv', label: 'CV', count: cvVersions.length },
    ];

    return (
        <div className="section candidate-data-page">
            <div className="page-header">
                <div className="page-header__left">
                    <h2 className="section-title desktop-only">Candidate Data</h2>
                    <p className="section-subtitle">
                        Your career goals, skills, project portfolio, and active CV — used by AI for role-fit scoring and CV tailoring.
                    </p>
                </div>
            </div>

            <div className="candidate-data-body">
                <div className="candidate-tabs" role="tablist" aria-label="Candidate Data sections">
                    {subTabs.map((tab) => (
                        <button
                            key={tab.id}
                            type="button"
                            role="tab"
                            aria-selected={activeSubTab === tab.id}
                            className={`candidate-tab ${activeSubTab === tab.id ? 'active' : ''}`}
                            onClick={() => setActiveSubTab(tab.id)}
                        >
                            <span>{tab.label}</span>
                            {tab.count !== null && (
                                <span className="candidate-tab__count">{tab.count}</span>
                            )}
                        </button>
                    ))}
                </div>

                <div className="candidate-tab-panel" role="tabpanel">
                    {activeSubTab === 'career' && (
                        <CareerGoalsSection
                            profile={profile}
                            loading={profileLoading}
                            error={profileError}
                            onProfileChange={handleProfileChange}
                        />
                    )}
                    {activeSubTab === 'skills' && (
                        <SkillsSection
                            skills={skills}
                            loading={skillsLoading}
                            addSkill={addSkill}
                            deleteSkill={deleteSkill}
                        />
                    )}
                    {activeSubTab === 'portfolio' && (
                        <PortfolioSection
                            projects={projects}
                            loading={projectsLoading}
                            addProject={addProject}
                            updateProject={updateProject}
                            deleteProject={deleteProject}
                        />
                    )}
                    {activeSubTab === 'cv' && (
                        <CvVersionsSection
                            versions={cvVersions}
                            maxVersions={maxCvVersions}
                            loading={cvVersionsLoading}
                            isFallbackMode={isVersionsFallback}
                            isSwitching={isSwitchingCv}
                            onSelectActive={handleActiveCvChange}
                        />
                    )}
                </div>
            </div>
        </div>
    );
};

export default CandidateDataPage;
