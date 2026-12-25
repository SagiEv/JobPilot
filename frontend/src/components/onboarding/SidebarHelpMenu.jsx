import React, { useState, useRef, useEffect } from 'react';
import { useOnboarding } from './OnboardingProvider';
import { TOURS } from './tourConfigs';

const resolveTourForTab = (activeTab) => {
    if (activeTab === 'settings') return TOURS['settings-ai'];
    return TOURS[activeTab] || TOURS.dashboard;
};

/**
 * Single subtle "?" help icon placed in the Sidebar footer.
 * Opens an upward context-aware popover with 1-click page tour, Quick Setup, and All Tutorials.
 */
const SidebarHelpMenu = ({ activeTab = 'dashboard', onNavigate = null }) => {
    const onboarding = useOnboarding();
    const [open, setOpen] = useState(false);
    const wrapRef = useRef(null);

    useEffect(() => {
        if (!open) return undefined;
        const onOutside = (e) => {
            if (wrapRef.current && !wrapRef.current.contains(e.target)) {
                setOpen(false);
            }
        };
        const onKey = (e) => {
            if (e.key === 'Escape') setOpen(false);
        };
        document.addEventListener('mousedown', onOutside);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('mousedown', onOutside);
            document.removeEventListener('keydown', onKey);
        };
    }, [open]);

    if (!onboarding) return null;

    const currentTour = resolveTourForTab(activeTab);

    return (
        <div className="sidebar-help-wrap" ref={wrapRef}>
            <button
                type="button"
                className={`sidebar-help-trigger${open ? ' is-open' : ''}`}
                aria-expanded={open}
                aria-label="Help and interactive guides"
                title="Help & guides"
                onClick={() => setOpen((v) => !v)}
                data-testid="sidebar-help-btn"
            >
                ?
            </button>

            {open && (
                <div className="sidebar-help-popover" role="menu" aria-label="Help and guides" data-testid="sidebar-help-menu">
                    <div className="sidebar-help-popover__head">Help &amp; Guides</div>

                    <button
                        type="button"
                        role="menuitem"
                        className="sidebar-help-item sidebar-help-item--primary"
                        onClick={() => {
                            setOpen(false);
                            onNavigate?.();
                            onboarding.startTour(currentTour.id);
                        }}
                    >
                        <span>
                            <strong>Guide for this page</strong>
                            <small>{currentTour.title}</small>
                        </span>
                        <span className="sidebar-help-item__arrow" aria-hidden="true">→</span>
                    </button>

                    <button
                        type="button"
                        role="menuitem"
                        className="sidebar-help-item"
                        onClick={() => {
                            setOpen(false);
                            onNavigate?.();
                            onboarding.openWizard();
                        }}
                    >
                        <span>
                            <strong>Quick Setup Wizard</strong>
                            <small>Import CV, sheet &amp; AI setup</small>
                        </span>
                    </button>

                    <button
                        type="button"
                        role="menuitem"
                        className="sidebar-help-item"
                        onClick={() => {
                            setOpen(false);
                            onNavigate?.();
                            window.dispatchEvent(
                                new CustomEvent('jobpilot:navigate', {
                                    detail: { tab: 'settings', settingsTab: 'general' },
                                })
                            );
                            setTimeout(() => {
                                window.dispatchEvent(new CustomEvent('jobpilot:open-guides'));
                            }, 60);
                        }}
                    >
                        <span>
                            <strong>All Page Tutorials</strong>
                            <small>Core Workspace &amp; Power Tools</small>
                        </span>
                    </button>

                    <a
                        href="/tutorials"
                        target="_blank"
                        rel="noopener noreferrer"
                        role="menuitem"
                        className="sidebar-help-item"
                        style={{ textDecoration: 'none' }}
                        onClick={() => setOpen(false)}
                    >
                        <span>
                            <strong>Full Tutorials &amp; FAQ</strong>
                            <small>Visual guides, examples &amp; Q&amp;A</small>
                        </span>
                        <span className="sidebar-help-item__arrow" aria-hidden="true">↗</span>
                    </a>
                </div>
            )}
        </div>
    );
};

export default SidebarHelpMenu;
