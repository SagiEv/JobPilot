import React, { useState, useEffect } from 'react';
import Sidebar from './Sidebar';
import Topbar from './Topbar';

const Layout = ({ children, activeTab, setActiveTab, backendStatus }) => {
    const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

    // Clear residual iOS Safari / WebKit viewport scroll offsets after rotating between portrait & landscape
    useEffect(() => {
        if (typeof window === 'undefined') return undefined;
        let timerId = null;
        let rafId = null;

        const resetWindowScroll = () => {
            if (window.scrollY !== 0 || window.scrollX !== 0) {
                window.scrollTo(0, 0);
            }
            if (rafId) window.cancelAnimationFrame(rafId);
            rafId = window.requestAnimationFrame(() => {
                if (window.scrollY !== 0 || window.scrollX !== 0) {
                    window.scrollTo(0, 0);
                }
            });
            if (timerId) clearTimeout(timerId);
            timerId = setTimeout(() => {
                if (window.scrollY !== 0 || window.scrollX !== 0) {
                    window.scrollTo(0, 0);
                }
            }, 160);
        };

        const handleOrientationChange = () => {
            window.scrollTo(0, 0);
            resetWindowScroll();
        };

        window.addEventListener('orientationchange', handleOrientationChange);
        window.visualViewport?.addEventListener('resize', resetWindowScroll);
        return () => {
            window.removeEventListener('orientationchange', handleOrientationChange);
            window.visualViewport?.removeEventListener('resize', resetWindowScroll);
            if (rafId) window.cancelAnimationFrame(rafId);
            if (timerId) clearTimeout(timerId);
        };
    }, []);

    return (
        <div className="app">
            {isMobileMenuOpen && (
                <div 
                    className="mobile-sidebar-overlay"
                    onClick={() => setIsMobileMenuOpen(false)}
                />
            )}
            <Sidebar 
                activeTab={activeTab} 
                setActiveTab={(tab) => {
                    setActiveTab(tab);
                    setIsMobileMenuOpen(false); // Close sidebar on mobile when navigating
                }} 
                backendStatus={backendStatus} 
                isOpen={isMobileMenuOpen}
                onClose={() => setIsMobileMenuOpen(false)}
            />
            <div className="main">
                <Topbar 
                    activeTab={activeTab} 
                    onMenuClick={() => setIsMobileMenuOpen(true)}
                />
                <div className="content">
                    {children}
                </div>
            </div>
        </div>
    );
};

export default Layout;