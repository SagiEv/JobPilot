import { getUserScopedKey } from './userScopedStorage';

export const MESSAGE_HISTORY_STORAGE_KEY = 'jobpilot_message_history_v1';
export const MAX_CACHED_MESSAGES = 5;

const getStorageKey = () => getUserScopedKey(MESSAGE_HISTORY_STORAGE_KEY);

export const readMessageHistory = () => {
    try {
        const raw = window.localStorage.getItem(getStorageKey());
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed.filter((item) => item && typeof item.message === 'string').slice(0, MAX_CACHED_MESSAGES);
    } catch {
        return [];
    }
};

export const writeMessageHistory = (entries) => {
    try {
        const key = getStorageKey();
        if (!Array.isArray(entries) || entries.length === 0) {
            window.localStorage.removeItem(key);
        } else {
            window.localStorage.setItem(
                key,
                JSON.stringify(entries.slice(0, MAX_CACHED_MESSAGES))
            );
        }
    } catch {
        // Ignore localStorage quota / private mode errors
    }
};

export const deriveMessageLabel = ({ recipientName, jobLink, description, purpose }) => {
    const name = String(recipientName || '').trim();
    if (name) return name;

    const link = String(jobLink || '').trim();
    if (link) {
        try {
            const url = new URL(/^https?:\/\//i.test(link) ? link : `https://${link}`);
            const host = url.hostname.replace(/^www\./i, '');
            if (host) return host;
        } catch {
            // Fall through
        }
    }

    const firstLine = String(description || '').trim().split(/\r?\n/)[0]?.trim();
    if (firstLine) {
        return firstLine.length > 26 ? `${firstLine.slice(0, 26)}…` : firstLine;
    }

    return purpose === 'application' ? 'Application' : 'Referral';
};

export const createCachedMessageEntry = ({
    message,
    purpose = 'referral',
    language = 'En',
    recipientName = '',
    recipientEmail = '',
    jobLink = '',
    description = '',
    provider = '',
}) => ({
    id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    createdAt: new Date().toISOString(),
    purpose,
    language,
    label: deriveMessageLabel({ recipientName, jobLink, description, purpose }),
    recipientName: String(recipientName || '').trim(),
    recipientEmail: String(recipientEmail || '').trim(),
    jobLink: String(jobLink || '').trim(),
    provider: String(provider || '').trim(),
    message: String(message || ''),
});

export const prependCachedMessage = (prev = [], entry) => {
    const next = [entry, ...(Array.isArray(prev) ? prev : [])].slice(0, MAX_CACHED_MESSAGES);
    writeMessageHistory(next);
    return next;
};

export const updateCachedMessageText = (prev = [], id, nextMessage) => {
    const next = (Array.isArray(prev) ? prev : []).map((item) =>
        item.id === id ? { ...item, message: nextMessage } : item
    );
    writeMessageHistory(next);
    return next;
};

export const buildMailtoHref = ({ recipientEmail = '', message = '' } = {}) => {
    const text = String(message || '').trim();
    let subject = '';
    let body = text;

    const subjectMatch = text.match(/^(?:Subject|נושא)\s*:\s*(.+?)(?:\r?\n|$)/i);
    if (subjectMatch) {
        subject = subjectMatch[1].trim();
        body = text.slice(subjectMatch[0].length).replace(/^\s+/, '');
    }

    const queryParts = [];
    if (subject) queryParts.push(`subject=${encodeURIComponent(subject)}`);
    if (body) queryParts.push(`body=${encodeURIComponent(body)}`);

    const email = encodeURIComponent(String(recipientEmail || '').trim());
    return `mailto:${email}${queryParts.length > 0 ? `?${queryParts.join('&')}` : ''}`;
};
