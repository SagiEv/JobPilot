import React, { useState, useRef, useEffect } from 'react';
import { ClipboardIcon } from './Icons';
import { useToast } from './ToastProvider';

const CheckIcon = ({ size = 12 }) => (
    <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
    >
        <polyline points="20 6 9 17 4 12" />
    </svg>
);

const QuickPasteButton = ({
    onPasteText,
    ariaLabel = 'Paste from clipboard',
    title = 'Paste from clipboard',
    variant = 'inline', // 'inline' | 'textarea' | 'label'
    label = '',
    trim = false,
    disabled = false,
    className = '',
}) => {
    const { addToast } = useToast() || {};
    const [pasted, setPasted] = useState(false);
    const timerRef = useRef(null);

    useEffect(() => () => {
        if (timerRef.current) clearTimeout(timerRef.current);
    }, []);

    const handleClick = async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (disabled || typeof onPasteText !== 'function') return;

        try {
            if (!navigator?.clipboard?.readText) {
                throw new Error('Clipboard API unavailable');
            }
            const rawText = await navigator.clipboard.readText();
            const text = trim ? String(rawText || '').trim() : String(rawText || '');
            if (!text.trim()) {
                addToast?.('Clipboard is empty.', 'info');
                return;
            }
            onPasteText(text);
            setPasted(true);
            if (timerRef.current) clearTimeout(timerRef.current);
            timerRef.current = setTimeout(() => setPasted(false), 1200);
        } catch {
            addToast?.('Clipboard paste unavailable — use Ctrl+V or long-press to paste.', 'warn');
        }
    };

    const variantClass = `quick-paste-btn--${variant}`;

    return (
        <button
            type="button"
            className={`quick-paste-btn ${variantClass}${pasted ? ' is-pasted' : ''}${className ? ` ${className}` : ''}`}
            onClick={handleClick}
            disabled={disabled}
            title={pasted ? 'Pasted!' : title}
            aria-label={ariaLabel}
        >
            {pasted ? <CheckIcon size={12} /> : <ClipboardIcon size={12} />}
            {label && <span className="quick-paste-btn__label">{pasted ? 'Pasted' : label}</span>}
        </button>
    );
};

export default QuickPasteButton;
