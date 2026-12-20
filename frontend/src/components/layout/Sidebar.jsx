import React, { useRef, useEffect, useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNotifications } from '../../hooks/useNotifications';
import { prefetchTabData } from '../../services/prefetchService';

const HOVER_PREFETCH_DELAY_MS = 180;

const Sidebar = ({ activeTab, setActiveTab, backendStatus, isOpen, onClose }) => {
    const queryClient = useQueryClient();
    const { unreadCount } = useNotifications({ includeList: false });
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
    const tabs = [
        { id: 'dashboard', label: 'Dashboard' },
        { id: 'applications', label: 'Applications' },
        { id: 'cv-editor', label: 'CV Editor' },
        { id: 'tailor', label: 'CV Tailoring' },
        { id: 'interview', label: 'Interview Insights' },
        { id: 'network', label: 'Network Edge' },
        { id: 'search', label: 'Auto Search' },
        { id: 'candidate-data', label: 'Candidate Data' },
        { id: 'analytics', label: 'Analytics' },
    ];

    const bottomTabs = [
        { id: 'settings', label: 'Settings' },
    ];

    return (
        <div className={`sidebar ${isOpen ? 'mobile-open' : ''}`}>
            <div className="logo" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                    <div className="logo-mark">JobPilot</div>
                    <div className="logo-sub">Career command center</div>
                </div>
                {/* Mobile close button */}
                <button className="sidebar-close-btn mobile-only" onClick={onClose} aria-label="Close Menu">
                    &times;
                </button>
            </div>

            <nav className="nav">
                {tabs.map((tab) => (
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
                        {tab.id === 'dashboard' && unreadCount > 0 && (
                            <span style={{ 
                                background: '#e63946', color: '#fff', fontSize: '0.7rem', 
                                padding: '2px 6px', borderRadius: '10px', marginLeft: 'auto',
                                fontWeight: 'bold'
                            }}>
                                {unreadCount}
                            </span>
                        )}
                    </div>
                ))}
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

            <div className="sidebar-footer">
                JobPilot v2.0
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
        </div>
    );
};

export default Sidebar;