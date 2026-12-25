import React from 'react';
import InlineSpinner from './InlineSpinner';
import { getErrorHelpUrl } from '../utils/errorHelpLinks';

const GITHUB_NEW_ISSUE_URL = 'https://github.com/SagiEv/JobPilot/issues/new';

const MaintenanceEmblem = ({ isOffline }) => (
    <div className={`maint-emblem${isOffline ? ' maint-emblem--offline' : ''}`} aria-hidden="true">
        {isOffline ? (
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <line x1="1" y1="1" x2="23" y2="23" />
                <path d="M16.72 11.06A10.94 10.94 0 0 1 19 12.55" />
                <path d="M5 12.55a10.94 10.94 0 0 1 5.17-2.39" />
                <path d="M10.71 5.05A16 16 0 0 1 22.58 9" />
                <path d="M1.42 9a15.91 15.91 0 0 1 4.7-2.88" />
                <path d="M8.53 16.11a6 6 0 0 1 6.95 0" />
                <line x1="12" y1="20" x2="12.01" y2="20" />
            </svg>
        ) : (
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
            </svg>
        )}
    </div>
);

const MaintenanceScreen = ({
    isOffline = false,
    isRetrying = false,
    autoRetryPaused = false,
    nextRetryInSec = null,
    retryCooldownSec = 0,
    lastCheckedAt = null,
    maintenanceMessage = null,
    maintenanceEta = null,
    onRetry,
}) => {
    const title = isOffline
        ? 'No internet connection'
        : 'JobPilot is currently under maintenance';

    const subtitle = isOffline
        ? 'Your device appears to be offline. Reconnect to the internet and JobPilot will resume automatically.'
        : (maintenanceMessage ||
            'We are updating our servers or temporarily unable to reach the JobPilot backend. Your applications, CVs, and settings are safe — we will reconnect automatically once service returns.');

    const statusText = isRetrying
        ? 'Checking server status…'
        : isOffline
            ? 'Waiting for your internet connection to return…'
            : autoRetryPaused
                ? 'Auto-retry paused — click Try Again when ready.'
                : nextRetryInSec != null
                    ? `Retrying automatically in ${nextRetryInSec}s`
                    : 'Waiting to reconnect…';

    const formattedChecked = lastCheckedAt instanceof Date && !Number.isNaN(lastCheckedAt.getTime())
        ? lastCheckedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
        : null;

    const retryDisabled = isRetrying || retryCooldownSec > 0;

    return (
        <div
            className="maint-overlay"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="maint-title"
            data-testid="maintenance-screen"
        >
            <div className="maint-card">
                <div className="maint-card__brand">
                    <div className="maint-brand-left">
                        <img
                            src="/icon.ico"
                            alt="JobPilot"
                            width="26"
                            height="26"
                            className="maint-brand-icon"
                            draggable={false}
                        />
                        <span className="maint-brand-name">JobPilot</span>
                    </div>
                    <span className={`maint-status-pill${isOffline ? ' maint-status-pill--offline' : ''}`}>
                        <span className="maint-status-pill__dot" aria-hidden="true" />
                        {isOffline ? 'Offline' : 'Under Maintenance'}
                    </span>
                </div>

                <div className="maint-card__body">
                    <MaintenanceEmblem isOffline={isOffline} />
                    <h1 id="maint-title" className="maint-title">{title}</h1>
                    <p className="maint-subtitle">{subtitle}</p>

                    {maintenanceEta && !isOffline && (
                        <div className="maint-eta-chip" data-testid="maintenance-eta">
                            Estimated return: <strong>{maintenanceEta}</strong>
                        </div>
                    )}

                    <div className="maint-status-bar" role="status" aria-live="polite">
                        <span className="maint-status-bar__left">
                            {isRetrying && <InlineSpinner size="xs" tone="inherit" label="Checking server status" />}
                            <span>{statusText}</span>
                        </span>
                        {formattedChecked && (
                            <span className="maint-status-bar__time">Checked {formattedChecked}</span>
                        )}
                    </div>

                    <div className="maint-actions">
                        <button
                            type="button"
                            className="btn btn-primary maint-retry-btn"
                            onClick={onRetry}
                            disabled={retryDisabled}
                        >
                            {isRetrying ? (
                                <>
                                    <InlineSpinner size="xs" tone="light" label="Retrying connection" />
                                    <span>Checking…</span>
                                </>
                            ) : retryCooldownSec > 0 ? (
                                `Try Again (${retryCooldownSec}s)`
                            ) : (
                                'Try Again'
                            )}
                        </button>

                        <a
                            href="/tutorials"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn maint-docs-btn"
                        >
                            Browse Tutorials &amp; Docs ↗
                        </a>
                    </div>
                </div>

                <div className="maint-card__footer">
                    <span>Still seeing this for more than a few minutes?</span>
                    <div className="maint-footer-links">
                        <a
                            href={getErrorHelpUrl(isOffline ? 'no-internet-connection' : 'under-maintenance')}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="maint-issue-link"
                        >
                            Why am I seeing this? ↗
                        </a>
                        <span aria-hidden="true">·</span>
                        <a
                            href={GITHUB_NEW_ISSUE_URL}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="maint-issue-link"
                        >
                            Report an Issue ↗
                        </a>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default MaintenanceScreen;
