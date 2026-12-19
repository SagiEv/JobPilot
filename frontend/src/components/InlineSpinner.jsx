import React from 'react';

/**
 * Compact inline loading spinner animation for metrics, badges, and cards.
 * Sizes: 'xs' (11px), 'sm' (16px), 'md' (22px), 'lg' (30px).
 * Tones: 'default' | 'accent' | 'green' | 'danger' | 'light' | 'inherit'.
 */
const InlineSpinner = ({
    size = 'sm',
    tone = 'accent',
    label = 'Loading…',
    className = '',
    style,
}) => (
    <span
        role="status"
        aria-label={label}
        className={`inline-spinner inline-spinner--${size} inline-spinner--${tone}${className ? ` ${className}` : ''}`}
        style={style}
    />
);

export default InlineSpinner;
