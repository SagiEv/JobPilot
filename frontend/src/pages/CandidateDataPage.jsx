import React, { useState, useEffect } from 'react';
import { useProfile } from '../hooks/useProfile';
import { useSkills } from '../hooks/useSkills';
import { useExperience } from '../hooks/useExperience';
import CareerGoalsSection from '../components/candidate-data/CareerGoalsSection';
import SkillsSection from '../components/candidate-data/SkillsSection';
import PortfolioSection from '../components/candidate-data/PortfolioSection';

const VALID_SUB_TABS = ['career', 'skills', 'portfolio'];

const CandidateDataPage = ({ initialSubTab = null, onInitialSubTabConsumed }) => {
    const normalizedInitial = VALID_SUB_TABS.includes(initialSubTab) ? initialSubTab : 'career';
    const [activeSubTab, setActiveSubTab] = useState(normalizedInitial);
    const [prevInitialSubTab, setPrevInitialSubTab] = useState(initialSubTab);

    const { profile, loading: profileLoading, error: profileError, handleProfileChange } = useProfile();
    const { skills, loading: skillsLoading, addSkill, deleteSkill } = useSkills();
    const { projects, loading: projectsLoading, addProject, updateProject, deleteProject } = useExperience();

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

    const subTabs = [
        { id: 'career', label: 'Career & Goals', count: null },
        { id: 'skills', label: 'Skills', count: skills.length },
        { id: 'portfolio', label: 'Portfolio', count: projects.length },
    ];

    return (
        <div className="section candidate-data-page">
            <div className="page-header">
                <div className="page-header__left">
                    <h2 className="section-title desktop-only">Candidate Data</h2>
                    <p className="section-subtitle">
                        Your career goals, skills, and project portfolio — used by AI for role-fit scoring and CV tailoring.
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
                </div>
            </div>
        </div>
    );
};

export default CandidateDataPage;
