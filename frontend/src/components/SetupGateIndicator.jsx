import React, { useState, useRef, useCallback, useEffect } from 'react';

const KeySetupIcon = ({ size = 14 }) => (
    <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
    >
        <circle cx="7.5" cy="15.5" r="4.5" />
        <path d="M21 2l-9.6 9.6" />
        <path d="M15.5 7.5L19 11" />
    </svg>
);

const MailSetupIcon = ({ size = 14 }) => (
    <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
    >
        <rect x="3" y="5" width="18" height="14" rx="2" />
        <path d="M3 7l9 6 9-6" />
        <circle cx="19" cy="6" r="3" fill="#d97706" stroke="#fff" strokeWidth="1.5" />
    </svg>
);

const SearchSetupIcon = ({ size = 14 }) => (
    <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
    >
        <circle cx="11" cy="11" r="7.5" />
        <line x1="20.5" y1="20.5" x2="16.4" y2="16.4" />
        <circle cx="19" cy="5.5" r="3" fill="#d97706" stroke="#fff" strokeWidth="1.5" />
    </svg>
);

const PausedIcon = ({ size = 13 }) => (
    <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
    >
        <circle cx="12" cy="12" r="9" />
        <line x1="10" y1="9" x2="10" y2="15" />
        <line x1="14" y1="9" x2="14" y2="15" />
    </svg>
);

/**
 * Reusable setup/configuration gate indicator with a fixed-position accessible hover/focus tooltip
 * (avoids clipping inside overflow-y: auto containers like the sidebar or cards).
 */
const SetupGateIndicator = ({
    type = 'ai', // 'ai' | 'invalid' | 'email' | 'search' | 'paused'
    tooltip,
    label = null,
    placement = 'top', // 'top' | 'bottom' | 'right'
    size = 14,
    interactive = false,
    onClick = null,
    className = '',
    ariaLabel = null,
}) => {
    const [open, setOpen] = useState(false);
    const [coords, setCoords] = useState(null);
    const triggerRef = useRef(null);

    const computeCoords = useCallback(() => {
        const el = triggerRef.current;
        if (!el || typeof el.getBoundingClientRect !== 'function') return;
        const rect = el.getBoundingClientRect();
        const gap = 8;

        if (placement === 'right') {
            setCoords({
                top: rect.top + rect.height / 2,
                left: rect.right + gap,
            });
        } else if (placement === 'bottom') {
            setCoords({
                top: rect.bottom + gap,
                left: rect.left + rect.width / 2,
            });
        } else {
            setCoords({
                top: rect.top - gap,
                left: rect.left + rect.width / 2,
            });
        }
    }, [placement]);

    const handleShow = useCallback(() => {
        computeCoords();
        setOpen(true);
    }, [computeCoords]);

    const handleHide = useCallback(() => {
        setOpen(false);
    }, []);

    useEffect(() => {
        if (!open) return undefined;
        const onScrollOrResize = () => setOpen(false);
        window.addEventListener('scroll', onScrollOrResize, true);
        window.addEventListener('resize', onScrollOrResize);
        return () => {
            window.removeEventListener('scroll', onScrollOrResize, true);
            window.removeEventListener('resize', onScrollOrResize);
        };
    }, [open]);

    const icon =
        type === 'email' ? (
            <MailSetupIcon size={size} />
        ) : type === 'search' ? (
            <SearchSetupIcon size={size} />
        ) : type === 'paused' ? (
            <PausedIcon size={size} />
        ) : (
            <KeySetupIcon size={size} />
        );

    const resolvedAriaLabel = ariaLabel || tooltip || 'Configuration required';

    const commonProps = {
        ref: triggerRef,
        className: `setup-gate-indicator setup-gate-indicator--${type}${label ? ' setup-gate-indicator--labeled' : ''}${interactive ? ' setup-gate-indicator--interactive' : ''}${className ? ` ${className}` : ''}`,
        onMouseEnter: handleShow,
        onMouseLeave: handleHide,
        onFocus: handleShow,
        onBlur: handleHide,
        'aria-label': resolvedAriaLabel,
    };

    const handleClick = (e) => {
        if (onClick) {
            e.stopPropagation();
            setOpen(false);
            onClick(e);
        }
    };

    return (
        <>
            {interactive ? (
                <button type="button" {...commonProps} onClick={handleClick}>
                    {icon}
                    {label && <span className="setup-gate-indicator__label">{label}</span>}
                </button>
            ) : (
                <span {...commonProps} onClick={onClick ? handleClick : undefined}>
                    {icon}
                    {label && <span className="setup-gate-indicator__label">{label}</span>}
                </span>
            )}

            {open && tooltip && coords && (
                <span
                    role="tooltip"
                    className={`setup-gate-tooltip setup-gate-tooltip--${placement}`}
                    style={{
                        top: `${coords.top}px`,
                        left: `${coords.left}px`,
                    }}
                >
                    {tooltip}
                </span>
            )}
        </>
    );
};

export default SetupGateIndicator;
