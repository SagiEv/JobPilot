import React, { useState, useMemo, useRef, useEffect } from 'react';

/**
 * Free-text combobox with autocomplete suggestions from rolesBank.
 * Users can pick a suggested role or type any valid custom position title.
 */
const PositionCombobox = ({
    value = '',
    options = [],
    loading = false,
    placeholder = 'Type or select a position (e.g. Backend Engineer)',
    error = null,
    autoFocus = false,
    ariaLabel = 'Position',
    onChange,
    onCommit,
}) => {
    const [isOpen, setIsOpen] = useState(false);
    const [activeIndex, setActiveIndex] = useState(-1);
    const wrapRef = useRef(null);
    const inputRef = useRef(null);

    useEffect(() => {
        if (autoFocus && inputRef.current) {
            inputRef.current.focus();
        }
    }, [autoFocus]);

    useEffect(() => {
        if (!isOpen) return undefined;
        const handleOutside = (e) => {
            if (wrapRef.current && !wrapRef.current.contains(e.target)) {
                setIsOpen(false);
            }
        };
        document.addEventListener('mousedown', handleOutside);
        return () => document.removeEventListener('mousedown', handleOutside);
    }, [isOpen]);

    const filteredOptions = useMemo(() => {
        const q = String(value || '').trim().toLowerCase();
        const list = (options || []).filter((opt) => opt && opt.name);
        if (!q) return list;
        return list.filter((opt) => opt.name.toLowerCase().includes(q));
    }, [options, value]);

    const handleSelect = (role) => {
        setIsOpen(false);
        setActiveIndex(-1);
        onChange?.(role.name);
        onCommit?.(role.name, role.id);
    };

    const handleKeyDown = (e) => {
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (!isOpen) {
                setIsOpen(true);
                setActiveIndex(0);
            } else if (filteredOptions.length > 0) {
                setActiveIndex((prev) => (prev + 1) % filteredOptions.length);
            }
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            if (isOpen && filteredOptions.length > 0) {
                setActiveIndex((prev) => (prev <= 0 ? filteredOptions.length - 1 : prev - 1));
            }
        } else if (e.key === 'Enter') {
            e.preventDefault();
            if (isOpen && activeIndex >= 0 && filteredOptions[activeIndex]) {
                handleSelect(filteredOptions[activeIndex]);
            } else {
                setIsOpen(false);
                onCommit?.(value, null);
            }
        } else if (e.key === 'Escape') {
            setIsOpen(false);
            setActiveIndex(-1);
        }
    };

    return (
        <div className="position-combobox" ref={wrapRef}>
            <div className="position-combobox__input-wrap">
                <input
                    ref={inputRef}
                    type="text"
                    role="combobox"
                    aria-label={ariaLabel}
                    aria-expanded={isOpen}
                    aria-autocomplete="list"
                    aria-invalid={Boolean(error)}
                    className={`field-input position-combobox__input${error ? ' field-input--error' : ''}`}
                    value={value}
                    placeholder={loading ? 'Loading suggestions…' : placeholder}
                    maxLength={80}
                    dir="auto"
                    onFocus={() => setIsOpen(true)}
                    onChange={(e) => {
                        onChange?.(e.target.value);
                        setIsOpen(true);
                        setActiveIndex(-1);
                    }}
                    onKeyDown={handleKeyDown}
                    onBlur={() => {
                        setTimeout(() => {
                            if (wrapRef.current && wrapRef.current.contains(document.activeElement)) return;
                            setIsOpen(false);
                            onCommit?.(value, null);
                        }, 120);
                    }}
                />
                <button
                    type="button"
                    className="position-combobox__toggle"
                    tabIndex={-1}
                    aria-label="Toggle role suggestions"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                        setIsOpen((prev) => !prev);
                        inputRef.current?.focus();
                    }}
                >
                    <svg
                        width="12"
                        height="12"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                        style={{ transform: isOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.14s ease' }}
                    >
                        <polyline points="6 9 12 15 18 9" />
                    </svg>
                </button>
            </div>

            {isOpen && filteredOptions.length > 0 && (
                <div className="position-combobox__menu" role="listbox" aria-label="Role suggestions">
                    {filteredOptions.map((opt, idx) => (
                        <button
                            key={opt.id ?? opt.name}
                            type="button"
                            role="option"
                            aria-selected={idx === activeIndex}
                            className={`position-combobox__option${idx === activeIndex ? ' is-active' : ''}`}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => handleSelect(opt)}
                        >
                            {opt.name}
                        </button>
                    ))}
                </div>
            )}
            {error && <div role="alert" className="field-error-msg">{error}</div>}
        </div>
    );
};

export default PositionCombobox;
