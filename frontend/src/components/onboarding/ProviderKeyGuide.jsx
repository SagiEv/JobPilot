import React, { useState, useRef, useEffect } from 'react';
import { PROVIDER_KEY_GUIDES } from './tourConfigs';

const InfoCircleIcon = () => (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="10" />
        <line x1="12" y1="16" x2="12" y2="12" />
        <line x1="12" y1="8" x2="12.01" y2="8" />
    </svg>
);

const ExternalLinkIcon = () => (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
        <polyline points="15 3 21 3 21 9" />
        <line x1="10" y1="14" x2="21" y2="3" />
    </svg>
);

/**
 * Clickable (i) info button & popover explaining how to obtain an API key for a given AI provider.
 */
const ProviderKeyGuide = ({ provider, align = 'left', label = null }) => {
    const guide = PROVIDER_KEY_GUIDES[provider];
    const [open, setOpen] = useState(false);
    const wrapRef = useRef(null);

    useEffect(() => {
        if (!open) return undefined;
        const onClickOutside = (e) => {
            if (wrapRef.current && !wrapRef.current.contains(e.target)) {
                setOpen(false);
            }
        };
        const onKeyDown = (e) => {
            if (e.key === 'Escape') setOpen(false);
        };
        document.addEventListener('mousedown', onClickOutside);
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.removeEventListener('mousedown', onClickOutside);
            document.removeEventListener('keydown', onKeyDown);
        };
    }, [open]);

    if (!guide) return null;

    return (
        <span className="pk-guide-wrap" ref={wrapRef}>
            <button
                type="button"
                className={`pk-guide-trigger${label ? ' pk-guide-trigger--labeled' : ''}`}
                aria-expanded={open}
                aria-label={`How to get a ${guide.name} API key`}
                title={`How to get a ${guide.name} API key`}
                onClick={(e) => {
                    e.stopPropagation();
                    setOpen((prev) => !prev);
                }}
            >
                <InfoCircleIcon />
                {label && <span>{label}</span>}
            </button>

            {open && (
                <div
                    className={`pk-guide-popover pk-guide-popover--${align}`}
                    role="dialog"
                    aria-label={`${guide.name} API key guide`}
                >
                    <div className="pk-guide-header">
                        <div>
                            <div className="pk-guide-title">How to get a {guide.name} API key</div>
                            <span className={`pk-guide-tier pk-guide-tier--${guide.tierTone}`}>
                                {guide.tierLabel}
                            </span>
                        </div>
                        <button
                            type="button"
                            className="pk-guide-close"
                            onClick={() => setOpen(false)}
                            aria-label="Close guide"
                        >
                            ×
                        </button>
                    </div>

                    <p className="pk-guide-summary">{guide.summary}</p>

                    <ol className="pk-guide-steps">
                        {guide.steps.map((step, idx) => (
                            <li key={idx}>{step}</li>
                        ))}
                    </ol>

                    <div className="pk-guide-footer">
                        <span className="pk-guide-prefix">
                            Format: <code>{guide.prefix}</code>
                        </span>
                        <a
                            href={guide.consoleUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn btn-primary btn-sm pk-guide-link"
                        >
                            {guide.consoleLabel} <ExternalLinkIcon />
                        </a>
                    </div>
                </div>
            )}
        </span>
    );
};

export default ProviderKeyGuide;
