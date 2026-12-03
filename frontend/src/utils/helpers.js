import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezonePlugin from 'dayjs/plugin/timezone';

dayjs.extend(utc);
dayjs.extend(timezonePlugin);

export const getInitials = (name) => {
    return name.split(/\s+/).map(w => w[0]).join('').toUpperCase().slice(0, 2) || '?';
};

export const isArchivedStatus = (status) => {
    const v = (status || '').toLowerCase();
    return v === 'rejected' || v === 'ignored' || v === 'withdrawn';
};

export const isActiveStatus = (status) => {
    const v = (status || '').toLowerCase();
    return !v.includes('reject') && !v.includes('offer') && !v.includes('hired') && !v.includes('ignored') && !v.includes('withdrawn');
};

export const getTextDirection = (text) => {
    if (!text) return 'ltr';
    const rtlChars = (String(text).match(/[\u0590-\u05FF\u0600-\u06FF]/g) || []).length;
    const ltrChars = (String(text).match(/[A-Za-z]/g) || []).length;
    return rtlChars > ltrChars ? 'rtl' : 'ltr';
};

export const statusBadgeClass = (status) => {
    const v = (status || '').toLowerCase();
    if (v.includes('offer')) return 'badge-offer';
    if (v.includes('reject')) return 'badge-rejected';
    if (v.includes('tech')) return 'badge-tech';
    if (v.includes('phone')) return 'badge-phone';
    if (v.includes('applied')) return 'badge-applied';
    return 'badge-pending';
};

export const formatDate = (dateStr, timezone) => {
    if (!dateStr) return '';
    
    // Map timezone to preferred local format
    let format = 'MM/DD/YYYY'; // US default
    if (timezone === 'Asia/Jerusalem') {
        format = 'DD-MM-YYYY';
    } else if (timezone?.startsWith('Europe/') || timezone === 'UTC') {
        format = 'DD/MM/YYYY';
    }
    
    // Parse the date as UTC since the DB stores YYYY-MM-DD
    // and format it. We don't want timezone offset to shift the day back.
    // If dateStr is just YYYY-MM-DD, parsing it as UTC keeps it exactly on that day.
    const d = dayjs.utc(dateStr);
    if (!d.isValid()) return dateStr;
    
    return d.format(format);
};

export const getApplicationSortTimestamp = (app) => {
    const rawVal = app?.LAST_STATUS_DATE || app?.DATE;
    if (!rawVal) return 0;
    const raw = String(rawVal).trim();
    if (!raw) return 0;
    const normalized = /^\d{4}-\d{2}-\d{2}\s+\d{1,2}:\d{2}/.test(raw)
        ? raw.replace(/\s+/, 'T')
        : raw;
    const ms = Date.parse(normalized);
    return Number.isNaN(ms) ? 0 : ms;
};

export const compareApplicationsByDate = (a, b) => {
    const tsA = getApplicationSortTimestamp(a);
    const tsB = getApplicationSortTimestamp(b);
    if (tsB !== tsA) return tsB - tsA;
    return (Number(b?.id) || 0) - (Number(a?.id) || 0);
};