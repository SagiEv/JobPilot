import React from 'react';
import { AlertTriangleIcon } from './Icons';
import { getErrorHelpUrl } from '../utils/errorHelpLinks';

const QueryErrorBanner = ({
    message = 'Could not load this data right now.',
    onRetry = null,
    compact = false,
    helpSlug = 'data-load-failed',
}) => (
    <div
        className={`query-error-banner${compact ? ' query-error-banner--compact' : ''}`}
        role="alert"
        data-testid="query-error-banner"
    >
        <div className="query-error-banner__content">
            <AlertTriangleIcon size={16} />
            <span>{message}</span>
        </div>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            {helpSlug && (
                <a
                    href={getErrorHelpUrl(helpSlug)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="error-help-link"
                >
                    Learn why ↗
                </a>
            )}
            {typeof onRetry === 'function' && (
                <button type="button" className="btn btn-sm" onClick={onRetry}>
                    Retry
                </button>
            )}
        </div>
    </div>
);

export default QueryErrorBanner;
