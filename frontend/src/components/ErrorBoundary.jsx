import React from 'react';
import { getErrorHelpUrl } from '../utils/errorHelpLinks';

const GITHUB_NEW_ISSUE_URL = 'https://github.com/SagiEv/JobPilot/issues/new';

const isChunkLoadError = (error) => {
    const msg = String(error?.message || error || '');
    return (
        error?.name === 'ChunkLoadError' ||
        /Failed to fetch dynamically imported module|Importing a module script failed|Loading chunk \d+ failed/i.test(msg)
    );
};

class ErrorBoundary extends React.Component {
    constructor(props) {
        super(props);
        this.state = { hasError: false, error: null };
    }

    static getDerivedStateFromError(error) {
        return { hasError: true, error };
    }

    componentDidCatch(error, errorInfo) {
        console.error('[ErrorBoundary] Uncaught render error:', error, errorInfo);
    }

    handleReset = () => {
        this.setState({ hasError: false, error: null });
        this.props.onReset?.();
    };

    handleReload = () => {
        if (typeof window !== 'undefined') {
            window.location.reload();
        }
    };

    render() {
        if (!this.state.hasError) {
            return this.props.children;
        }

        const chunkErr = isChunkLoadError(this.state.error);
        const title = chunkErr
            ? 'A new version of JobPilot is available'
            : 'Something went wrong';
        const subtitle = chunkErr
            ? 'JobPilot was recently updated. Reload the page to load the latest version — your saved data is completely safe.'
            : 'An unexpected error interrupted this screen. Your saved applications, CVs, and settings are safe — reloading usually fixes this right away.';

        return (
            <div
                className="maint-overlay"
                role="alertdialog"
                aria-modal="true"
                aria-labelledby="err-boundary-title"
                data-testid="error-boundary-fallback"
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
                        <span className="maint-status-pill">
                            <span className="maint-status-pill__dot" aria-hidden="true" />
                            {chunkErr ? 'Update Ready' : 'Unexpected Error'}
                        </span>
                    </div>

                    <div className="maint-card__body">
                        <div className="maint-emblem" aria-hidden="true">
                            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                                <line x1="12" y1="9" x2="12" y2="13" />
                                <line x1="12" y1="17" x2="12.01" y2="17" />
                            </svg>
                        </div>
                        <h1 id="err-boundary-title" className="maint-title">{title}</h1>
                        <p className="maint-subtitle">{subtitle}</p>

                        <div className="maint-actions">
                            <button
                                type="button"
                                className="btn btn-primary maint-retry-btn"
                                onClick={this.handleReload}
                            >
                                Reload Page
                            </button>
                            {!chunkErr && (
                                <button
                                    type="button"
                                    className="btn maint-docs-btn"
                                    onClick={this.handleReset}
                                >
                                    Try Again
                                </button>
                            )}
                        </div>
                    </div>

                    <div className="maint-card__footer">
                        <span>If this keeps happening, let us know:</span>
                        <div className="maint-footer-links">
                            <a
                                href={getErrorHelpUrl('app-unexpected-error')}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="maint-issue-link"
                            >
                                Troubleshooting ↗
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
    }
}

export default ErrorBoundary;
