import React, { createContext, useContext, useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useSettings } from '../../hooks/useSettings';
import { useIntegrationStatus } from '../../hooks/useIntegrationStatus';
import { useApplications } from '../../hooks/useApplications';
import { useProfile } from '../../hooks/useProfile';
import { useCvVersions } from '../../hooks/useCvVersions';
import { useSkills } from '../../hooks/useSkills';
import { useExperience } from '../../hooks/useExperience';
import { TOURS } from './tourConfigs';
import { getUserScopedKey } from '../../utils/userScopedStorage';

const OnboardingContext = createContext(null);

const LOCAL_STORAGE_KEY = 'jobpilot_onboarding_state_v1';
const getOnboardingStorageKey = () => getUserScopedKey(LOCAL_STORAGE_KEY);
const SESSION_WIZARD_SNOOZE_KEY = 'jobpilot_wizard_snoozed_session';
const SESSION_PROMPT_SNOOZE_KEY = 'jobpilot_prompt_snoozed_session';

const DEFAULT_STATE = {
    wizardStatus: 'not_started', // 'not_started' | 'completed' | 'skipped' | 'remind_later'
    completedTours: [],
    dismissedEmptyGuides: [],
    dismissedAiCandidateNudge: false,
    showEmptyGuides: true,
    showPagePrompts: true,
};

const readLocalState = () => {
    try {
        const raw = window.localStorage.getItem(getOnboardingStorageKey());
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
        return null;
    }
};

const writeLocalState = (state) => {
    try {
        window.localStorage.setItem(getOnboardingStorageKey(), JSON.stringify(state));
    } catch {
        // Ignore storage quota errors
    }
};

const readSessionFlag = (key) => {
    try {
        return window.sessionStorage.getItem(key) === '1';
    } catch {
        return false;
    }
};

const writeSessionFlag = (key, val) => {
    try {
        if (val) window.sessionStorage.setItem(key, '1');
        else window.sessionStorage.removeItem(key);
    } catch {
        // Ignore storage errors
    }
};

const readSessionSet = (key) => {
    try {
        const raw = window.sessionStorage.getItem(key);
        const arr = raw ? JSON.parse(raw) : [];
        return Array.isArray(arr) ? arr : [];
    } catch {
        return [];
    }
};

const writeSessionSet = (key, arr) => {
    try {
        window.sessionStorage.setItem(key, JSON.stringify(arr));
    } catch {
        // Ignore storage errors
    }
};

const hasPopulatedCvData = (cvData) => {
    if (!cvData || typeof cvData !== 'object') return false;
    return Object.values(cvData).some(
        (val) => typeof val === 'string' && val.replace(/<[^>]+>/g, '').trim().length > 0
    );
};

const isAutomatedBrowser = () => {
    if (typeof navigator === 'undefined') return false;
    return Boolean(navigator.webdriver);
};

export const OnboardingProvider = ({ children, activeTab = 'dashboard', isAuthenticated = false }) => {
    const { settings, loading: settingsLoading, saveOnboardingState } = useSettings();
    const { hasAnyAiKey, isEmailConfigured } = useIntegrationStatus();
    const { applications = [], loading: appsLoading } = useApplications();

    const [localState, setLocalState] = useState(() => ({
        ...DEFAULT_STATE,
        ...(readLocalState() || {}),
    }));
    const [prevServerState, setPrevServerState] = useState(null);
    const [prevAuthenticated, setPrevAuthenticated] = useState(isAuthenticated);
    const [wizardOverride, setWizardOverride] = useState(null); // null | true | false
    const [wizardLatchedOpen, setWizardLatchedOpen] = useState(false);
    const [wizardSnoozedSession, setWizardSnoozedSession] = useState(() => readSessionFlag(SESSION_WIZARD_SNOOZE_KEY));
    const [activeTour, setActiveTour] = useState(null); // { tourId, stepIndex }
    const [snoozedPrompts, setSnoozedPrompts] = useState(() => readSessionSet(SESSION_PROMPT_SNOOZE_KEY));
    const grandfatheredRef = useRef(false);

    // Sync server onboarding_state during render when it arrives (avoids setState in useEffect)
    const serverState = isAuthenticated && !settingsLoading ? settings?.onboarding_state : null;
    if (serverState && serverState !== prevServerState && typeof serverState === 'object') {
        setPrevServerState(serverState);
        if (Object.keys(serverState).length > 0) {
            const merged = { ...DEFAULT_STATE, ...localState, ...serverState };
            setLocalState(merged);
            writeLocalState(merged);
        }
    }

    // Only eagerly load candidate data (profile, cv_versions, skills, projects) when onboarding
    // actually needs it (wizard open/pending or active AI nudge), avoiding 4 redundant cold-boot calls.
    const effectiveWizardStatus = localState.wizardStatus || 'not_started';
    const wizardNeedsCandidateData =
        wizardOverride === true ||
        wizardLatchedOpen ||
        (effectiveWizardStatus !== 'completed' && effectiveWizardStatus !== 'skipped');
    const nudgeNeedsCandidateData = Boolean(hasAnyAiKey && !localState.dismissedAiCandidateNudge);
    const shouldFetchCandidateData = Boolean(
        isAuthenticated && (wizardNeedsCandidateData || nudgeNeedsCandidateData)
    );

    const { profile = {}, loading: profileLoading } = useProfile({ enabled: shouldFetchCandidateData });
    const { defaultVersion, loading: cvLoading } = useCvVersions({ enabled: shouldFetchCandidateData });
    const { skills = [], loading: skillsLoading } = useSkills({ enabled: shouldFetchCandidateData });
    const { projects = [], loading: projectsLoading } = useExperience({ enabled: shouldFetchCandidateData });

    // Sync per-user local onboarding state on login/logout transitions
    if (prevAuthenticated !== isAuthenticated) {
        setPrevAuthenticated(isAuthenticated);
        if (!isAuthenticated) {
            setLocalState(DEFAULT_STATE);
            setWizardOverride(null);
            setWizardLatchedOpen(false);
            setActiveTour(null);
            setPrevServerState(null);
        } else {
            setLocalState({
                ...DEFAULT_STATE,
                ...(readLocalState() || {}),
            });
            setPrevServerState(null);
        }
    }

    const persistState = useCallback(
        (updater) => {
            setLocalState((prev) => {
                const patch = typeof updater === 'function' ? updater(prev) : updater;
                const next = {
                    ...prev,
                    ...patch,
                    updatedAt: new Date().toISOString(),
                };
                writeLocalState(next);
                if (isAuthenticated && typeof saveOnboardingState === 'function') {
                    saveOnboardingState(next).catch(() => {
                        // LocalStorage already persisted; backend column may not be migrated yet
                    });
                }
                return next;
            });
        },
        [isAuthenticated, saveOnboardingState]
    );

    const hasExistingCv = useMemo(
        () => hasPopulatedCvData(defaultVersion?.cvData) || hasPopulatedCvData(profile?.cvData),
        [defaultVersion?.cvData, profile?.cvData]
    );

    const isDataReady = Boolean(
        isAuthenticated && !settingsLoading && !appsLoading && !cvLoading && !profileLoading
    );

    const looksLikeExistingUser =
        applications.length > 0 || hasExistingCv || hasAnyAiKey || isEmailConfigured;

    const autoShouldOpenWizard = useMemo(() => {
        if (!isDataReady || isAutomatedBrowser()) return false;
        const status = localState.wizardStatus || 'not_started';
        if (status === 'completed' || status === 'skipped') return false;
        if (status === 'remind_later') return !wizardSnoozedSession;
        return !looksLikeExistingUser;
    }, [isDataReady, localState.wizardStatus, wizardSnoozedSession, looksLikeExistingUser]);

    // Latch the wizard open once it auto-opens so uploading a CV / CSV / AI key mid-wizard
    // never unmounts the wizard or prematurely grandfathers the user.
    if (isAuthenticated && wizardOverride === null && autoShouldOpenWizard && !wizardLatchedOpen) {
        setWizardLatchedOpen(true);
    }

    const isWizardOpen = isAuthenticated && (
        wizardOverride !== null ? wizardOverride : (wizardLatchedOpen || autoShouldOpenWizard)
    );

    // Quietly grandfather existing accounts in storage/DB once data settles (never while wizard is active)
    useEffect(() => {
        if (!isAuthenticated) {
            grandfatheredRef.current = false;
            return;
        }
        if (
            grandfatheredRef.current ||
            !isDataReady ||
            isAutomatedBrowser() ||
            isWizardOpen ||
            wizardLatchedOpen ||
            localState.wizardStatus !== 'not_started' ||
            !looksLikeExistingUser
        ) {
            return;
        }
        grandfatheredRef.current = true;
        const next = {
            ...localState,
            wizardStatus: 'completed',
            updatedAt: new Date().toISOString(),
        };
        writeLocalState(next);
        if (typeof saveOnboardingState === 'function') {
            saveOnboardingState(next).catch(() => {});
        }
    }, [isAuthenticated, isDataReady, isWizardOpen, wizardLatchedOpen, localState, looksLikeExistingUser, saveOnboardingState]);

    // Wizard controls
    const openWizard = useCallback(() => {
        setActiveTour(null);
        setWizardOverride(true);
    }, []);

    const closeWizard = useCallback(() => {
        setWizardLatchedOpen(false);
        setWizardOverride(false);
    }, []);

    const completeWizard = useCallback(
        ({ startPageTour = false } = {}) => {
            setWizardLatchedOpen(false);
            setWizardOverride(false);
            persistState({ wizardStatus: 'completed' });
            if (startPageTour) {
                setTimeout(() => {
                    const tourId = TOURS[activeTab] ? activeTab : 'dashboard';
                    setActiveTour({ tourId, stepIndex: 0 });
                }, 150);
            }
        },
        [persistState, activeTab]
    );

    const skipWizard = useCallback(() => {
        setWizardLatchedOpen(false);
        setWizardOverride(false);
        persistState({ wizardStatus: 'skipped' });
    }, [persistState]);

    const remindLaterWizard = useCallback(() => {
        setWizardLatchedOpen(false);
        setWizardOverride(false);
        setWizardSnoozedSession(true);
        writeSessionFlag(SESSION_WIZARD_SNOOZE_KEY, true);
        persistState({ wizardStatus: 'remind_later' });
    }, [persistState]);

    // Tour controls
    const markTourCompleted = useCallback(
        (tourId) => {
            if (!tourId) return;
            persistState((prev) => {
                const existing = Array.isArray(prev.completedTours) ? prev.completedTours : [];
                if (existing.includes(tourId)) return prev;
                return { completedTours: [...existing, tourId] };
            });
        },
        [persistState]
    );

    const startTour = useCallback((tourId) => {
        const def = TOURS[tourId];
        if (!def) return;
        setWizardOverride(false);

        const navDetail = def.settingsTab
            ? { tab: def.tab, settingsTab: def.settingsTab }
            : def.tab;

        window.dispatchEvent(new CustomEvent('jobpilot:navigate', { detail: navDetail }));
        // Wait one tick so the target page mounts before measuring targets
        setTimeout(() => {
            setActiveTour({ tourId, stepIndex: 0 });
        }, 120);
    }, []);

    const nextTourStep = useCallback(() => {
        setActiveTour((prev) => {
            if (!prev) return null;
            const def = TOURS[prev.tourId];
            if (!def) return null;
            if (prev.stepIndex + 1 >= def.steps.length) {
                markTourCompleted(prev.tourId);
                return null;
            }
            return { ...prev, stepIndex: prev.stepIndex + 1 };
        });
    }, [markTourCompleted]);

    const prevTourStep = useCallback(() => {
        setActiveTour((prev) => {
            if (!prev || prev.stepIndex <= 0) return prev;
            return { ...prev, stepIndex: prev.stepIndex - 1 };
        });
    }, []);

    const finishTour = useCallback(() => {
        if (activeTour?.tourId) {
            markTourCompleted(activeTour.tourId);
        }
        setActiveTour(null);
    }, [activeTour, markTourCompleted]);

    const skipTour = useCallback(() => {
        if (activeTour?.tourId) {
            markTourCompleted(activeTour.tourId);
        }
        setActiveTour(null);
    }, [activeTour, markTourCompleted]);

    const snoozeTour = useCallback(() => {
        if (activeTour?.tourId) {
            setSnoozedPrompts((prev) => {
                const next = prev.includes(activeTour.tourId) ? prev : [...prev, activeTour.tourId];
                writeSessionSet(SESSION_PROMPT_SNOOZE_KEY, next);
                return next;
            });
        }
        setActiveTour(null);
    }, [activeTour]);

    // Gentle page-visit prompt pill logic
    const snoozePagePrompt = useCallback((tourId) => {
        setSnoozedPrompts((prev) => {
            const next = prev.includes(tourId) ? prev : [...prev, tourId];
            writeSessionSet(SESSION_PROMPT_SNOOZE_KEY, next);
            return next;
        });
    }, []);

    const dismissPagePrompt = useCallback(
        (tourId) => {
            markTourCompleted(tourId);
        },
        [markTourCompleted]
    );

    const pagePromptTour = useMemo(() => {
        if (!isAuthenticated || isWizardOpen || activeTour || isAutomatedBrowser()) return null;
        if (!localState.showPagePrompts) return null;
        if (localState.wizardStatus === 'skipped' || localState.wizardStatus === 'not_started') return null;

        const tourDef = TOURS[activeTab];
        if (!tourDef) return null;

        const completed = Array.isArray(localState.completedTours) ? localState.completedTours : [];
        if (completed.includes(tourDef.id)) return null;
        if (snoozedPrompts.includes(tourDef.id)) return null;

        return tourDef;
    }, [
        isAuthenticated,
        isWizardOpen,
        activeTour,
        localState.showPagePrompts,
        localState.wizardStatus,
        localState.completedTours,
        activeTab,
        snoozedPrompts,
    ]);

    // Empty-state guides
    const shouldShowEmptyGuide = useCallback(
        (guideId) => {
            if (!localState.showEmptyGuides) return false;
            const dismissed = Array.isArray(localState.dismissedEmptyGuides)
                ? localState.dismissedEmptyGuides
                : [];
            return !dismissed.includes(guideId);
        },
        [localState.showEmptyGuides, localState.dismissedEmptyGuides]
    );

    const dismissEmptyGuide = useCallback(
        (guideId) => {
            persistState((prev) => {
                const existing = Array.isArray(prev.dismissedEmptyGuides) ? prev.dismissedEmptyGuides : [];
                if (existing.includes(guideId)) return prev;
                return { dismissedEmptyGuides: [...existing, guideId] };
            });
        },
        [persistState]
    );

    // AI-integrated -> Candidate Data nudge
    const missingCandidateAreas = useMemo(() => {
        if (profileLoading || skillsLoading || projectsLoading || cvLoading) return [];
        const missing = [];
        if (!hasExistingCv) missing.push('Active CV');
        const hasCareerGoals = Boolean(
            String(profile?.roles || '').trim() ||
            (Array.isArray(profile?.experiences) && profile.experiences.length > 0)
        );
        if (!hasCareerGoals) missing.push('Career & Goals');
        if (!skills || skills.length === 0) missing.push('Skills');
        if (!projects || projects.length === 0) missing.push('Portfolio');
        return missing;
    }, [profileLoading, skillsLoading, projectsLoading, cvLoading, hasExistingCv, profile, skills, projects]);

    const firstIncompleteCandidateSubTab = useMemo(() => {
        if (!hasExistingCv) return 'cv';
        const hasCareerGoals = Boolean(
            String(profile?.roles || '').trim() ||
            (Array.isArray(profile?.experiences) && profile.experiences.length > 0)
        );
        if (!hasCareerGoals) return 'career';
        if (!skills || skills.length === 0) return 'skills';
        if (!projects || projects.length === 0) return 'portfolio';
        return 'career';
    }, [hasExistingCv, profile, skills, projects]);

    const shouldShowAiCandidateNudge = Boolean(
        isAuthenticated &&
        hasAnyAiKey &&
        !localState.dismissedAiCandidateNudge &&
        missingCandidateAreas.length > 0
    );

    const dismissAiCandidateNudge = useCallback(() => {
        persistState({ dismissedAiCandidateNudge: true });
    }, [persistState]);

    const updatePreferences = useCallback(
        (patch) => {
            persistState(patch);
        },
        [persistState]
    );

    const resetOnboarding = useCallback(() => {
        writeSessionFlag(SESSION_WIZARD_SNOOZE_KEY, false);
        try {
            window.sessionStorage.removeItem(SESSION_PROMPT_SNOOZE_KEY);
        } catch {
            // ignore
        }
        setWizardSnoozedSession(false);
        setWizardLatchedOpen(false);
        setWizardOverride(null);
        setSnoozedPrompts([]);
        grandfatheredRef.current = false;
        persistState({ ...DEFAULT_STATE });
    }, [persistState]);

    const value = useMemo(
        () => ({
            state: localState,
            isWizardOpen,
            openWizard,
            closeWizard,
            completeWizard,
            skipWizard,
            remindLaterWizard,
            activeTour,
            startTour,
            nextTourStep,
            prevTourStep,
            finishTour,
            skipTour,
            snoozeTour,
            pagePromptTour,
            snoozePagePrompt,
            dismissPagePrompt,
            shouldShowEmptyGuide,
            dismissEmptyGuide,
            shouldShowAiCandidateNudge,
            missingCandidateAreas,
            firstIncompleteCandidateSubTab,
            dismissAiCandidateNudge,
            updatePreferences,
            resetOnboarding,
        }),
        [
            localState,
            isWizardOpen,
            openWizard,
            closeWizard,
            completeWizard,
            skipWizard,
            remindLaterWizard,
            activeTour,
            startTour,
            nextTourStep,
            prevTourStep,
            finishTour,
            skipTour,
            snoozeTour,
            pagePromptTour,
            snoozePagePrompt,
            dismissPagePrompt,
            shouldShowEmptyGuide,
            dismissEmptyGuide,
            shouldShowAiCandidateNudge,
            missingCandidateAreas,
            firstIncompleteCandidateSubTab,
            dismissAiCandidateNudge,
            updatePreferences,
            resetOnboarding,
        ]
    );

    return <OnboardingContext.Provider value={value}>{children}</OnboardingContext.Provider>;
};

export const useOnboarding = () => useContext(OnboardingContext);
