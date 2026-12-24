import React, { useRef, useEffect, useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNotifications } from '../../hooks/useNotifications';
import { useIntegrationStatus } from '../../hooks/useIntegrationStatus';
import { prefetchTabData } from '../../services/prefetchService';
import SetupGateIndicator from '../SetupGateIndicator';
import { navigateToSettings } from '../AiHealthProvider';
import SidebarHelpMenu from '../onboarding/SidebarHelpMenu';

const HOVER_PREFETCH_DELAY_MS = 180;

const Sidebar = ({ activeTab, setActiveTab, backendStatus, isOpen, onClose }) => {
    const queryClient = useQueryClient();
    const { unreadCount } = useNotifications({ includeList: false });
    const {
        hasAnyAiKey,
        hasAnyUsableAiKey,
        firstInvalidProvider,
        loading: settingsLoading,
    } = useIntegrationStatus();
    const hoverTimerRef = useRef(null);

    const cancelHoverPrefetch = useCallback(() => {
        if (hoverTimerRef.current) {
            clearTimeout(hoverTimerRef.current);
            hoverTimerRef.current = null;
        }
    }, []);

    const scheduleHoverPrefetch = useCallback((tabId) => {
        cancelHoverPrefetch();
        hoverTimerRef.current = setTimeout(() => {
            hoverTimerRef.current = null;
            prefetchTabData(queryClient, tabId);
        }, HOVER_PREFETCH_DELAY_MS);
    }, [cancelHoverPrefetch, queryClient]);

    useEffect(() => cancelHoverPrefetch, [cancelHoverPrefetch]);
    const coreTabs = [
        { id: 'dashboard', label: 'Dashboard' },
        { id: 'applications', label: 'Applications' },
        { id: 'cv-editor', label: 'CV Editor' },
        { id: 'interview', label: 'Interview Insights' },
        { id: 'network', label: 'Network Edge' },
        { id: 'analytics', label: 'Analytics' },
    ];

    const powerTabs = [
        { id: 'tailor', label: 'CV Tailoring' },
        { id: 'search', label: 'Auto Search' },
        { id: 'candidate-data', label: 'Candidate Data' },
    ];

    const bottomTabs = [
        { id: 'settings', label: 'Settings' },
    ];

    const renderNavItem = (tab) => {
        const needsAiSetup = tab.id === 'tailor' && !settingsLoading && !hasAnyAiKey;
        const hasOnlyInvalidAi = tab.id === 'tailor' && !settingsLoading && hasAnyAiKey && !hasAnyUsableAiKey;
        const showTailorGate = needsAiSetup || hasOnlyInvalidAi;
        return (
            <div
                key={tab.id}
                className={`nav-item ${activeTab === tab.id ? 'active' : ''}${showTailorGate ? ' nav-item--needs-setup' : ''}`}
                onClick={() => {
                    cancelHoverPrefetch();
                    setActiveTab(tab.id);
                }}
                onMouseEnter={() => scheduleHoverPrefetch(tab.id)}
                onMouseLeave={cancelHoverPrefetch}
                onFocus={() => scheduleHoverPrefetch(tab.id)}
                onBlur={cancelHoverPrefetch}
            >
                <span>{tab.label}</span>
                {tab.id === 'dashboard' && unreadCount > 0 && (
                    <span style={{ 
                        background: '#e63946', color: '#fff', fontSize: '0.7rem', 
                        padding: '2px 6px', borderRadius: '10px', marginLeft: 'auto',
                        fontWeight: 'bold'
                    }}>
                        {unreadCount}
                    </span>
                )}
                {showTailorGate && (
                    <SetupGateIndicator
                        type={hasOnlyInvalidAi ? 'invalid' : 'ai'}
                        interactive
                        size={13}
                        placement="right"
                        className="nav-item__setup-indicator"
                        tooltip={
                            hasOnlyInvalidAi
                                ? 'Your configured AI API key is invalid. Click to update it in Settings → AI Integration.'
                                : 'Requires an AI API key. Configure one in Settings → AI Integration to unlock CV Tailoring.'
                        }
                        ariaLabel={
                            hasOnlyInvalidAi
                                ? 'CV Tailoring has an invalid AI API key. Open AI settings.'
                                : 'CV Tailoring requires an AI API key. Open AI settings.'
                        }
                        onClick={() => {
                            cancelHoverPrefetch();
                            navigateToSettings('ai', hasOnlyInvalidAi ? firstInvalidProvider : null);
                            onClose?.();
                        }}
                    />
                )}
            </div>
        );
    };

    return (
        <div className={`sidebar ${isOpen ? 'mobile-open' : ''}`}>
            <div className="logo">
                <div className="logo-brand" onContextMenu={(e) => e.preventDefault()}>
                    <img
                        src="/icon.ico"
                        alt="JobPilot"
                        className="logo-icon"
                        draggable={false}
                        onContextMenu={(e) => e.preventDefault()}
                        onDragStart={(e) => e.preventDefault()}
                    />
                    <div className="logo-text">
                        <div className="logo-mark">JobPilot</div>
                        <div className="logo-sub">Career command center</div>
                    </div>
                </div>
                {/* Mobile close button */}
                <button className="sidebar-close-btn mobile-only" onClick={onClose} aria-label="Close Menu">
                    &times;
                </button>
            </div>

            <nav className="nav">
                <div data-tour="sidebar-core">
                    <div className="nav-section-label nav-section-label--core">Core Workspace</div>
                    {coreTabs.map(renderNavItem)}
                </div>
                <div data-tour="sidebar-power">
                    <div className="nav-section-label nav-section-label--power">Power Tools</div>
                    {powerTabs.map(renderNavItem)}
                </div>
                <div className="nav-divider" />
                {bottomTabs.map((tab) => (
                    <div
                        key={tab.id}
                        className={`nav-item ${activeTab === tab.id ? 'active' : ''}`}
                        onClick={() => {
                            cancelHoverPrefetch();
                            setActiveTab(tab.id);
                        }}
                        onMouseEnter={() => scheduleHoverPrefetch(tab.id)}
                        onMouseLeave={cancelHoverPrefetch}
                        onFocus={() => scheduleHoverPrefetch(tab.id)}
                        onBlur={cancelHoverPrefetch}
                    >
                        <span>{tab.label}</span>
                    </div>
                ))}
            </nav>

            <div className="sidebar-footer sidebar-footer--with-help">
                <div>
                    <button
                        type="button"
                        className="sidebar-version-link"
                        title="About JobPilot, Privacy Policy & Bug Reports"
                        onClick={() => {
                            cancelHoverPrefetch();
                            navigateToSettings('about');
                            onClose?.();
                        }}
                    >
                        JobPilot v2.0
                    </button>
                    <div
                        style={{
                            fontSize: '10px',
                            marginTop: '4px',
                            color: backendStatus === 'connected' ? '#0f6e56' : '#a32d2d'
                        }}
                    >
                        Backend: {backendStatus}
                    </div>
                </div>
                <SidebarHelpMenu activeTab={activeTab} onNavigate={onClose} />
            </div>
        </div>
    );
};

export default Sidebar;