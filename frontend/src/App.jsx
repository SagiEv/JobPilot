import { useState, useEffect, lazy, Suspense } from 'react';
import { useLocation } from 'react-router-dom';
import Layout from './components/layout/Layout';
import ErrorBoundary from './components/ErrorBoundary';
import MaintenanceScreen from './components/MaintenanceScreen';
import { useToast } from './components/ToastProvider';
import { OnboardingProvider, useOnboarding } from './components/onboarding/OnboardingProvider';
import SpotlightTour from './components/onboarding/SpotlightTour';

const QuickSetupWizard = lazy(() => import('./components/onboarding/QuickSetupWizard'));
const TutorialsPage = lazy(() => import('./pages/TutorialsPage'));

const ALLOWED_DEEP_LINK_TABS = new Set([
    'dashboard', 'cv-editor', 'candidate-data', 'applications',
    'network', 'search', 'tailor', 'recon', 'interview', 'analytics', 'settings'
]);
const ALLOWED_SETTINGS_TABS = new Set(['general', 'ai', 'mail', 'extensions', 'about']);

const readInitialDeepLink = () => {
    if (typeof window === 'undefined') return { tab: 'dashboard', settingsTab: null, hadParams: false };
    const params = new window.URLSearchParams(window.location.search);
    const rawTab = params.get('tab');
    const rawSettingsTab = params.get('settingsTab');
    const tab = rawTab && ALLOWED_DEEP_LINK_TABS.has(rawTab) ? rawTab : 'dashboard';
    const settingsTab = tab === 'settings' && rawSettingsTab && ALLOWED_SETTINGS_TABS.has(rawSettingsTab)
        ? rawSettingsTab
        : null;
    return { tab, settingsTab, hadParams: Boolean(rawTab || rawSettingsTab) };
};

const OnboardingOverlays = () => {
    const onboarding = useOnboarding();
    return (
        <>
            {onboarding?.isWizardOpen && (
                <Suspense fallback={null}>
                    <QuickSetupWizard />
                </Suspense>
            )}
            <SpotlightTour />
        </>
    );
};
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import CVEditorPage from './pages/CVEditorPage';
import CandidateDataPage from './pages/CandidateDataPage';
import ApplicationsPage from './pages/ApplicationsPage';
import NetworkPage from './pages/NetworkPage';
import SearchPage from './pages/SearchPage';
import TailorPage from './pages/TailorPage';
import ReconPage from './pages/ReconPage';
import InterviewInsightsPage from './pages/InterviewInsightsPage';
import AnalyticsPage from './pages/AnalyticsPage';
import SettingsPage from './pages/SettingsPage';
import { useBackendHealth } from './hooks/useBackendHealth';
import { useAuthSession } from './hooks/useAuthSession';

function WorkspaceApp() {
    const initialDeepLink = readInitialDeepLink();
    const [activeTab, setActiveTab] = useState(initialDeepLink.tab);
    const [pendingAppId, setPendingAppId] = useState(null);
    const [pendingInsightId, setPendingInsightId] = useState(null);
    const [pendingInsightDraft, setPendingInsightDraft] = useState(null);
    const [pendingCandidateSubTab, setPendingCandidateSubTab] = useState(null);
    const [pendingSearchSubTab, setPendingSearchSubTab] = useState(null);
    const [pendingSettingsTab, setPendingSettingsTab] = useState(initialDeepLink.settingsTab);
    const [pendingSettingsProvider, setPendingSettingsProvider] = useState(null);
    const [pendingOpenNewModalTab, setPendingOpenNewModalTab] = useState(null);
    const [pendingNewAppDraft, setPendingNewAppDraft] = useState(null);
    const [pendingReconDraft, setPendingReconDraft] = useState(null);
    const { addToast } = useToast();
    const health = useBackendHealth({
        onRecovered: () => addToast('Connection restored — welcome back!', 'success'),
    });
    const backendStatus = health.isMaintenance ? 'disconnected' : health.status;
    const {
        isAuthenticated,
        setIsAuthenticated,
        isInitialising,
        isPasswordRecovery,
        completePasswordRecovery
    } = useAuthSession();
    const showLoginOverlay = !isAuthenticated || isPasswordRecovery;

    // Clean deep-link query params from the URL bar once consumed
    useEffect(() => {
        if (initialDeepLink.hadParams && window.history?.replaceState) {
            window.history.replaceState(null, '', '/');
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Reset workspace navigation cleanly on logout so the blurred background
    // and next login always land on Dashboard without a hard page reload.
    const [prevAuthForReset, setPrevAuthForReset] = useState(isAuthenticated);
    if (prevAuthForReset !== isAuthenticated) {
        setPrevAuthForReset(isAuthenticated);
        if (!isAuthenticated) {
            setActiveTab('dashboard');
            setPendingAppId(null);
            setPendingInsightId(null);
            setPendingInsightDraft(null);
            setPendingCandidateSubTab(null);
            setPendingSearchSubTab(null);
            setPendingSettingsTab(null);
            setPendingSettingsProvider(null);
            setPendingOpenNewModalTab(null);
            setPendingNewAppDraft(null);
            setPendingReconDraft(null);
        }
    }

    // 1. Listen for Navigation/Login Events
    useEffect(() => {
        const handler = (e) => {
            const detail = e.detail;
            const nextTab = typeof detail === 'string' ? detail : detail?.tab;
            const nextAppId = typeof detail === 'object' ? (detail?.appId ?? null) : null;
            const nextInsightId = typeof detail === 'object' ? (detail?.insightId ?? null) : null;
            const nextInsightDraft = typeof detail === 'object' ? (detail?.newInsightDraft ?? null) : null;
            const nextSubTab = typeof detail === 'object' ? (detail?.subTab ?? null) : null;
            const nextSettingsTab = typeof detail === 'object' ? (detail?.settingsTab ?? null) : null;
            const nextSettingsProvider = typeof detail === 'object' ? (detail?.settingsProvider ?? null) : null;
            const nextOpenNewModalTab = typeof detail === 'object' && detail?.openNewModal ? nextTab : null;
            const nextNewAppDraft = typeof detail === 'object' ? (detail?.newAppDraft ?? null) : null;
            const nextReconDraft = typeof detail === 'object' ? (detail?.reconDraft ?? null) : null;
            if (!nextTab) return;
            setActiveTab(nextTab);
            setPendingAppId(nextAppId);
            setPendingInsightId(nextInsightId);
            setPendingInsightDraft(nextInsightDraft);
            setPendingCandidateSubTab(nextTab === 'candidate-data' ? nextSubTab : null);
            setPendingSearchSubTab(nextTab === 'search' ? nextSubTab : null);
            setPendingSettingsTab(nextSettingsTab);
            setPendingSettingsProvider(nextSettingsProvider);
            setPendingOpenNewModalTab(nextOpenNewModalTab);
            setPendingNewAppDraft(nextTab === 'applications' ? nextNewAppDraft : null);
            setPendingReconDraft(nextTab === 'recon' ? nextReconDraft : null);
            if (nextTab !== 'login') {
                setIsAuthenticated(true);
            }
        };
        window.addEventListener('jobpilot:navigate', handler);
        return () => window.removeEventListener('jobpilot:navigate', handler);
    }, [setIsAuthenticated]);

    if (isInitialising) {
        return (
            <div style={{ display: 'flex', height: '100vh', justifyContent: 'center', alignItems: 'center', fontFamily: 'sans-serif' }}>
                <p>Establishing Secure Session...</p>
            </div>
        );
    }

    const renderContent = () => {
        const contentKey = `${activeTab}-${isAuthenticated}`;
        switch (activeTab) {
            case 'dashboard': return <DashboardPage key={contentKey} />;
            case 'cv-editor': return <CVEditorPage key={contentKey} />;
            case 'candidate-data': return (
                <CandidateDataPage
                    key={contentKey}
                    initialSubTab={pendingCandidateSubTab}
                    onInitialSubTabConsumed={() => setPendingCandidateSubTab(null)}
                />
            );
            case 'applications': return (
                <ApplicationsPage
                    key={contentKey}
                    initialAppId={pendingAppId}
                    onInitialAppConsumed={() => setPendingAppId(null)}
                    initialOpenNewModal={pendingOpenNewModalTab === 'applications'}
                    onInitialOpenNewModalConsumed={() => setPendingOpenNewModalTab(null)}
                    initialNewAppDraft={pendingNewAppDraft}
                    onInitialNewAppDraftConsumed={() => setPendingNewAppDraft(null)}
                />
            );
            case 'network': return (
                <NetworkPage
                    key={contentKey}
                    initialOpenNewModal={pendingOpenNewModalTab === 'network'}
                    onInitialOpenNewModalConsumed={() => setPendingOpenNewModalTab(null)}
                />
            );
            case 'search': return (
                <SearchPage
                    key={contentKey}
                    initialView={pendingSearchSubTab}
                    onInitialViewConsumed={() => setPendingSearchSubTab(null)}
                />
            );
            case 'tailor': return <TailorPage key={contentKey} />;
            case 'recon': return (
                <ReconPage
                    key={contentKey}
                    initialReconDraft={pendingReconDraft}
                    onInitialReconDraftConsumed={() => setPendingReconDraft(null)}
                />
            );
            case 'interview': return (
                <InterviewInsightsPage
                    key={contentKey}
                    initialInsightId={pendingInsightId}
                    onInitialInsightConsumed={() => setPendingInsightId(null)}
                    initialNewInsightDraft={pendingInsightDraft}
                    onInitialNewInsightDraftConsumed={() => setPendingInsightDraft(null)}
                />
            );
            case 'analytics': return <AnalyticsPage key={contentKey} />;
            case 'settings': return (
                <SettingsPage
                    key={contentKey}
                    initialMainTab={pendingSettingsTab}
                    initialProviderTab={pendingSettingsProvider}
                    onInitialSettingsConsumed={() => {
                        setPendingSettingsTab(null);
                        setPendingSettingsProvider(null);
                    }}
                />
            );
            default: return <DashboardPage key={contentKey} />;
        }
    };

    return (
        <OnboardingProvider activeTab={activeTab} isAuthenticated={!showLoginOverlay}>
            <div style={{ position: 'relative', height: '100%', width: '100%', overflow: 'hidden', backgroundColor: 'var(--bg3)' }}>
                {/* DASHBOARD LAYER */}
                <div style={{
                    filter: !showLoginOverlay ? 'none' : 'blur(10px) grayscale(20%)',
                    pointerEvents: !showLoginOverlay ? 'auto' : 'none',
                    transition: showLoginOverlay ? 'filter 0.5s ease, transform 0.5s ease' : 'none',
                    transform: !showLoginOverlay ? 'none' : 'scale(0.98)',
                    height: '100%'
                }}>
                    <Layout
                        activeTab={activeTab}
                        setActiveTab={setActiveTab}
                        backendStatus={backendStatus}
                    >
                        {renderContent()}
                    </Layout>
                </div>

                {!showLoginOverlay && <OnboardingOverlays />}

                {/* LOGIN OVERLAY LAYER */}
                {showLoginOverlay && (
                    <div style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        right: 0,
                        bottom: 0,
                        zIndex: 999,
                        display: 'flex',
                        justifyContent: 'center',
                        alignItems: 'center',
                        backgroundColor: 'rgba(255, 255, 255, 0.3)', // Glass effect
                        backdropFilter: 'brightness(0.9)'
                    }}>
                        <LoginPage
                            isPasswordRecovery={isPasswordRecovery}
                            onRecoveryComplete={completePasswordRecovery}
                        />
                    </div>
                )}

                {/* BACKEND DOWN / MAINTENANCE OVERLAY LAYER */}
                {health.isMaintenance && (
                    <MaintenanceScreen
                        isOffline={health.isOffline}
                        isRetrying={health.isRetrying}
                        autoRetryPaused={health.autoRetryPaused}
                        nextRetryInSec={health.nextRetryInSec}
                        retryCooldownSec={health.retryCooldownSec}
                        lastCheckedAt={health.lastCheckedAt}
                        maintenanceMessage={health.maintenanceMessage}
                        maintenanceEta={health.maintenanceEta}
                        onRetry={health.retryNow}
                    />
                )}
            </div>
        </OnboardingProvider>
    );
}

function App() {
    const location = useLocation();
    const isTutorialsRoute = location.pathname === '/tutorials' || location.pathname.startsWith('/tutorials/');

    if (isTutorialsRoute) {
        return (
            <ErrorBoundary>
                <Suspense
                    fallback={
                        <div style={{ display: 'flex', height: '100vh', justifyContent: 'center', alignItems: 'center', fontFamily: 'sans-serif' }}>
                            <p>Loading JobPilot Tutorials…</p>
                        </div>
                    }
                >
                    <TutorialsPage />
                </Suspense>
            </ErrorBoundary>
        );
    }

    return <WorkspaceApp />;
}

export default App;
