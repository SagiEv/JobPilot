import React, { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
    DEFAULT_TIMEZONE,
    formatDate,
    getDateFormatForTimezone,
    getTodayInTimezone,
    parseLocalizedDateInput,
} from '../utils/helpers';

const MONTH_NAMES = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
];

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

const parseYearMonth = (isoDay, fallbackIso) => {
    const src = /^\d{4}-\d{2}-\d{2}$/.test(isoDay || '') ? isoDay : fallbackIso;
    const [y, m] = src.split('-').map(Number);
    return { year: y, month: m - 1 };
};

/**
 * Timezone-locale-aware date input component.
 * Displays & accepts dates in the user's configured timezone format
 * (DD/MM/YYYY for Israel/Europe/UTC, MM/DD/YYYY for US),
 * while storing and emitting canonical YYYY-MM-DD values.
 */
const LocalizedDateInput = ({
    id,
    value = '',
    onChange,
    timezone = DEFAULT_TIMEZONE,
    required = false,
    disabled = false,
    className = 'field-input',
    style,
    ariaLabel,
    placeholder,
}) => {
    const effectiveTz = timezone || DEFAULT_TIMEZONE;
    const displayFormat = getDateFormatForTimezone(effectiveTz);
    const todayIso = getTodayInTimezone(effectiveTz);

    const formattedFromValue = value ? formatDate(value, effectiveTz) : '';
    const syncKey = `${value || ''}|${effectiveTz}`;
    const [prevSyncKey, setPrevSyncKey] = useState(syncKey);
    const [textValue, setTextValue] = useState(formattedFromValue);
    const [isOpen, setIsOpen] = useState(false);
    const [viewDate, setViewDate] = useState(() => parseYearMonth(value, todayIso));
    const [popoverPos, setPopoverPos] = useState({ top: 0, left: 0 });

    const wrapperRef = useRef(null);
    const inputRef = useRef(null);
    const popoverRef = useRef(null);

    // Sync displayed text whenever canonical value or timezone changes externally
    if (syncKey !== prevSyncKey) {
        setPrevSyncKey(syncKey);
        setTextValue(formattedFromValue);
    }

    // Sync calendar month when popover opens
    const openCalendar = useCallback(() => {
        if (disabled) return;
        setViewDate(parseYearMonth(value, todayIso));
        setIsOpen(true);
    }, [disabled, value, todayIso]);

    const updatePosition = useCallback(() => {
        const anchor = wrapperRef.current;
        if (!anchor) return;
        const rect = anchor.getBoundingClientRect();
        const popoverWidth = 264;
        const popoverHeight = 292;
        const vw = window.innerWidth || 1024;
        const vh = window.innerHeight || 768;

        const spaceBelow = vh - rect.bottom - 8;
        const top = spaceBelow >= popoverHeight || spaceBelow >= rect.top
            ? Math.min(vh - popoverHeight - 8, rect.bottom + 6)
            : Math.max(8, rect.top - popoverHeight - 6);

        const left = Math.max(8, Math.min(rect.left, vw - popoverWidth - 8));
        setPopoverPos({ top, left });
    }, []);

    useLayoutEffect(() => {
        if (!isOpen) return;
        updatePosition();
        window.addEventListener('resize', updatePosition);
        window.addEventListener('scroll', updatePosition, true);
        return () => {
            window.removeEventListener('resize', updatePosition);
            window.removeEventListener('scroll', updatePosition, true);
        };
    }, [isOpen, updatePosition]);

    useEffect(() => {
        if (!isOpen) return;
        const handleOutside = (e) => {
            if (
                wrapperRef.current && wrapperRef.current.contains(e.target)
            ) return;
            if (
                popoverRef.current && popoverRef.current.contains(e.target)
            ) return;
            setIsOpen(false);
        };
        const handleKeyDown = (e) => {
            if (e.key === 'Escape') setIsOpen(false);
        };
        document.addEventListener('mousedown', handleOutside);
        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('mousedown', handleOutside);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [isOpen]);

    const handleTextChange = (e) => {
        const raw = e.target.value;
        setTextValue(raw);
        if (inputRef.current) {
            inputRef.current.setCustomValidity('');
        }
        if (!raw.trim()) {
            onChange?.('');
            return;
        }
        const parsedIso = parseLocalizedDateInput(raw, effectiveTz);
        if (parsedIso) {
            onChange?.(parsedIso);
        }
    };

    const handleBlur = () => {
        const trimmed = textValue.trim();
        if (!trimmed) {
            onChange?.('');
            if (inputRef.current) inputRef.current.setCustomValidity('');
            return;
        }
        const parsedIso = parseLocalizedDateInput(trimmed, effectiveTz);
        if (parsedIso) {
            onChange?.(parsedIso);
            setTextValue(formatDate(parsedIso, effectiveTz));
            if (inputRef.current) inputRef.current.setCustomValidity('');
        } else if (inputRef.current) {
            inputRef.current.setCustomValidity(`Please enter a valid date in ${displayFormat} format`);
        }
    };

    const handleSelectDay = (day) => {
        const y = viewDate.year;
        const m = String(viewDate.month + 1).padStart(2, '0');
        const d = String(day).padStart(2, '0');
        const iso = `${y}-${m}-${d}`;
        onChange?.(iso);
        setTextValue(formatDate(iso, effectiveTz));
        if (inputRef.current) inputRef.current.setCustomValidity('');
        setIsOpen(false);
    };

    const handleSelectToday = () => {
        onChange?.(todayIso);
        setTextValue(formatDate(todayIso, effectiveTz));
        if (inputRef.current) inputRef.current.setCustomValidity('');
        setIsOpen(false);
    };

    const handleClear = () => {
        onChange?.('');
        setTextValue('');
        if (inputRef.current) inputRef.current.setCustomValidity('');
        setIsOpen(false);
    };

    const prevMonth = () => {
        setViewDate((prev) =>
            prev.month === 0 ? { year: prev.year - 1, month: 11 } : { year: prev.year, month: prev.month - 1 }
        );
    };

    const nextMonth = () => {
        setViewDate((prev) =>
            prev.month === 11 ? { year: prev.year + 1, month: 0 } : { year: prev.year, month: prev.month + 1 }
        );
    };

    const daysInMonth = new Date(viewDate.year, viewDate.month + 1, 0).getDate();
    const firstDayWeekday = new Date(viewDate.year, viewDate.month, 1).getDay();

    const popoverContent = isOpen ? (
        <div
            ref={popoverRef}
            className="localized-date-popover"
            role="dialog"
            aria-label="Choose date"
            style={{ top: `${popoverPos.top}px`, left: `${popoverPos.left}px` }}
            onMouseDown={(e) => e.stopPropagation()}
        >
            <div className="localized-date-popover__header">
                <button type="button" className="localized-date-popover__nav" onClick={prevMonth} aria-label="Previous month">
                    ‹
                </button>
                <span className="localized-date-popover__month">
                    {MONTH_NAMES[viewDate.month]} {viewDate.year}
                </span>
                <button type="button" className="localized-date-popover__nav" onClick={nextMonth} aria-label="Next month">
                    ›
                </button>
            </div>
            <div className="localized-date-popover__weekdays">
                {WEEKDAYS.map((wd) => (
                    <span key={wd}>{wd}</span>
                ))}
            </div>
            <div className="localized-date-popover__grid">
                {Array.from({ length: firstDayWeekday }).map((_, idx) => (
                    <span key={`empty-${idx}`} />
                ))}
                {Array.from({ length: daysInMonth }).map((_, idx) => {
                    const day = idx + 1;
                    const iso = `${viewDate.year}-${String(viewDate.month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                    const isSelected = iso === value;
                    const isToday = iso === todayIso;
                    return (
                        <button
                            key={day}
                            type="button"
                            className={`localized-date-popover__day${isSelected ? ' is-selected' : ''}${isToday ? ' is-today' : ''}`}
                            onClick={() => handleSelectDay(day)}
                        >
                            {day}
                        </button>
                    );
                })}
            </div>
            <div className="localized-date-popover__footer">
                <button type="button" className="localized-date-popover__action" onClick={handleSelectToday}>
                    Today
                </button>
                {!required && (
                    <button type="button" className="localized-date-popover__action localized-date-popover__action--muted" onClick={handleClear}>
                        Clear
                    </button>
                )}
            </div>
        </div>
    ) : null;

    return (
        <div ref={wrapperRef} className="localized-date-input" style={style}>
            <input
                ref={inputRef}
                id={id}
                type="text"
                inputMode="numeric"
                className={`${className} localized-date-input__field`}
                value={textValue}
                onChange={handleTextChange}
                onBlur={handleBlur}
                placeholder={placeholder || displayFormat}
                aria-label={ariaLabel}
                data-iso-value={value || ''}
                data-date-format={displayFormat}
                required={required}
                disabled={disabled}
                autoComplete="off"
                dir="ltr"
            />
            <button
                type="button"
                className="localized-date-input__btn"
                onClick={() => (isOpen ? setIsOpen(false) : openCalendar())}
                disabled={disabled}
                aria-label="Open calendar"
                title={`Pick date (${displayFormat})`}
            >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
                    <line x1="16" y1="2" x2="16" y2="6" />
                    <line x1="8" y1="2" x2="8" y2="6" />
                    <line x1="3" y1="10" x2="21" y2="10" />
                </svg>
            </button>
            {popoverContent && (typeof document !== 'undefined' ? createPortal(popoverContent, document.body) : popoverContent)}
        </div>
    );
};

export default LocalizedDateInput;
