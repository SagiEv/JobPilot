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

const GENERIC_JOB_HOSTS = new Set([
    'linkedin.com', 'indeed.com', 'glassdoor.com', 'ziprecruiter.com', 'wellfound.com',
    'angel.co', 'monster.com', 'dice.com', 'builtin.com', 'drushim.co.il', 'alljobs.co.il',
    'jobmaster.co.il', 'gotfriends.co.il', 'ethosia.co.il', 'hired.com', 'simplyhired.com',
]);

const ATS_PATH_HOSTS = new Set([
    'boards.greenhouse.io', 'job-boards.greenhouse.io', 'jobs.lever.co',
    'jobs.ashbyhq.com', 'apply.workable.com', 'jobs.smartrecruiters.com',
    'careers.smartrecruiters.com', 'comeet.com', 'www.comeet.com',
]);

const ATS_SUBDOMAIN_BASES = [
    '.bamboohr.com', '.recruitee.com', '.breezy.hr', '.comeet.com',
    '.myworkdayjobs.com', '.pinpointhq.com', '.rippling.com',
];

const toTitleCaseSlug = (slug = '') =>
    String(slug || '')
        .replace(/[-_]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/\b[a-z]/g, (ch) => ch.toUpperCase());

const truncateWordBoundary = (text = '', maxLen = 34) => {
    const cleaned = String(text || '').replace(/\s+/g, ' ').trim();
    if (cleaned.length <= maxLen) return cleaned;
    const sliced = cleaned.slice(0, maxLen);
    const lastSpace = sliced.lastIndexOf(' ');
    const cut = lastSpace >= Math.floor(maxLen * 0.55) ? sliced.slice(0, lastSpace) : sliced;
    return `${cut.replace(/[\s\-–—:,/|]+$/, '')}…`;
};

const formatMessageTimestamp = (isoDate, timezone) => {
    try {
        const dt = isoDate ? new Date(isoDate) : new Date();
        if (Number.isNaN(dt.getTime())) return '';
        const opts = {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
        };
        if (timezone) opts.timeZone = timezone;
        return new Intl.DateTimeFormat('en-US', opts).format(dt);
    } catch {
        const dt = isoDate ? new Date(isoDate) : new Date();
        if (Number.isNaN(dt.getTime())) return '';
        return new Intl.DateTimeFormat('en-US', {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
        }).format(dt);
    }
};

const extractCompanyFromUrl = (jobLink = '') => {
    const link = String(jobLink || '').trim();
    if (!link) return '';
    try {
        const url = new URL(/^https?:\/\//i.test(link) ? link : `https://${link}`);
        const host = url.hostname.toLowerCase().replace(/^www\./, '');
        if (!host) return '';

        if (ATS_PATH_HOSTS.has(host)) {
            const segments = url.pathname.split('/').filter(Boolean);
            const slug = segments[0] === 'jobs' && segments[1] ? segments[1] : segments[0];
            if (slug && slug.length >= 2 && !/^\d+$/.test(slug)) {
                return toTitleCaseSlug(slug);
            }
            return '';
        }

        for (const base of ATS_SUBDOMAIN_BASES) {
            if (host.endsWith(base)) {
                const sub = host.slice(0, -base.length).split('.')[0];
                if (sub && sub.length >= 2 && !['www', 'jobs', 'careers', 'apply'].includes(sub)) {
                    return toTitleCaseSlug(sub);
                }
                return '';
            }
        }

        const hostParts = host.split('.');
        const registrable = hostParts.length >= 2 ? hostParts.slice(-2).join('.') : host;
        if (GENERIC_JOB_HOSTS.has(host) || GENERIC_JOB_HOSTS.has(registrable)) {
            return '';
        }

        const meaningfulParts = hostParts.filter(
            (p) => !['www', 'jobs', 'careers', 'career', 'apply', 'boards', 'hire', 'join', 'com', 'io', 'co', 'org', 'net', 'il', 'ai', 'dev', 'app', 'tech'].includes(p)
        );
        if (meaningfulParts.length > 0 && meaningfulParts[0].length >= 2) {
            return toTitleCaseSlug(meaningfulParts[0]);
        }
    } catch {
        // Ignore invalid URL
    }
    return '';
};

const extractContextFromSubject = (message = '') => {
    const text = String(message || '').trim();
    if (!text) return '';
    const match = text.match(/^(?:Subject|נושא)\s*:\s*(.+?)(?:\r?\n|$)/i);
    if (!match) return '';
    let subject = match[1].trim();
    subject = subject
        .replace(/^(?:re|fwd)\s*:\s*/i, '')
        .replace(/^(?:quick\s+)?(?:job\s+)?(?:referral\s+request|request\s+for\s+(?:a\s+)?referral|referral|application|applying|interest|inquiry|regarding)\s*(?:for|to|at|regarding|:|-|–|—)?\s*/i, '')
        .replace(/^(?:the\s+)?(?:position|role|opportunity)\s+(?:of|as)\s+/i, '')
        .replace(/^(?:בקשה להמלצה|הגשת מועמדות|מועמדות)\s*(?:למשרת|לתפקיד|ב|ל|:|-|–|—)?\s*/i, '')
        .replace(/\s+(?:referral\s+request|application|job\s+inquiry)(?:\s*(?:-|–|—|\|)\s*.+)?$/i, '')
        .replace(/\s*(?:-|–|—|\|)\s*(?:referral\s+request|application|job\s+inquiry)$/i, '')
        .replace(/\s+/g, ' ')
        .trim();
    if (subject.length < 3) return '';
    return truncateWordBoundary(subject, 52);
};

const extractStructuredContextFromDescription = (description = '') => {
    const raw = String(description || '').trim();
    if (!raw) return '';

    // 1. JSON payload pasted (e.g. from SnapJob)
    if (raw.startsWith('{')) {
        try {
            const parsed = JSON.parse(raw);
            const company = String(parsed?.company || parsed?.companyName || '').trim();
            const role = String(parsed?.roleTitle || parsed?.role || parsed?.title || parsed?.position || '').trim();
            if (company && role) return truncateWordBoundary(`${company} · ${role}`, 30);
            if (company) return truncateWordBoundary(company, 26);
            if (role) return truncateWordBoundary(role, 26);
        } catch {
            // Regex fallback for truncated/partial JSON so we never fall back to raw "{"
            const jsonCompany = raw.match(/"(?:company|companyName)"\s*:\s*"([^"]{2,60})"/i)?.[1]?.trim() || '';
            const jsonRole = raw.match(/"(?:roleTitle|role|title|position)"\s*:\s*"([^"]{2,60})"/i)?.[1]?.trim() || '';
            if (jsonCompany && jsonRole) return truncateWordBoundary(`${jsonCompany} · ${jsonRole}`, 30);
            if (jsonCompany) return truncateWordBoundary(jsonCompany, 26);
            if (jsonRole) return truncateWordBoundary(jsonRole, 26);
        }
        return '';
    }

    // 2. Explicit key-value headers only (never slice arbitrary prose!)
    const companyMatch = raw.match(/^(?:company|organization|employer|חברה)\s*:\s*([^\r\n]{2,60})/im);
    const roleMatch = raw.match(/^(?:role|position|job\s*title|title|תפקיד|משרה)\s*:\s*([^\r\n]{2,60})/im);
    const company = companyMatch ? companyMatch[1].trim() : '';
    const role = roleMatch ? roleMatch[1].trim() : '';
    if (company && role) return truncateWordBoundary(`${company} · ${role}`, 30);
    if (company) return truncateWordBoundary(company, 26);
    if (role) return truncateWordBoundary(role, 26);
    return '';
};

export const deriveMessageLabel = ({
    recipientName,
    jobLink,
    description,
    message,
    purpose,
    createdAt,
    timezone,
}) => {
    const purposeLabel = purpose === 'application' ? 'Application' : 'Referral';
    const recipient = truncateWordBoundary(String(recipientName || '').trim(), 20);
    const context =
        extractStructuredContextFromDescription(description) ||
        extractCompanyFromUrl(jobLink) ||
        extractContextFromSubject(message);

    if (recipient && context) {
        return truncateWordBoundary(`${purposeLabel} — ${recipient} (${context})`, 64);
    }
    if (context) {
        return truncateWordBoundary(`${purposeLabel} — ${context}`, 64);
    }
    if (recipient) {
        return truncateWordBoundary(`${purposeLabel} — ${recipient}`, 52);
    }

    const formattedTime = formatMessageTimestamp(createdAt, timezone);
    return formattedTime ? `${purposeLabel} · ${formattedTime}` : purposeLabel;
};

const isCorruptedCachedLabel = (label = '') => {
    const trimmed = String(label || '').trim();
    if (!trimmed) return true;
    // Detect old broken labels derived from raw JSON braces or punctuation-only strings
    if (/^[{}[\]]+$/.test(trimmed)) return true;
    if (/^[\s{}[\].,:;|\-–—/\\]+$/.test(trimmed)) return true;
    if (/^(?:referral|application)\s*[—\-·:]\s*[{}[\]]+$/i.test(trimmed)) return true;
    return !/[\p{L}\p{N}]/u.test(trimmed);
};

export const getDisplayMessageLabel = (entry = {}, timezone = undefined) => {
    const rawLabel = String(entry?.label || '').trim();
    if (!isCorruptedCachedLabel(rawLabel)) {
        return rawLabel;
    }
    return deriveMessageLabel({
        recipientName: entry?.recipientName,
        jobLink: entry?.jobLink,
        description: '',
        message: entry?.message,
        purpose: entry?.purpose,
        createdAt: entry?.createdAt,
        timezone,
    });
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
    timezone = undefined,
}) => {
    const createdAt = new Date().toISOString();
    return {
        id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        createdAt,
        purpose,
        language,
        label: deriveMessageLabel({
            recipientName,
            jobLink,
            description,
            message,
            purpose,
            createdAt,
            timezone,
        }),
        recipientName: String(recipientName || '').trim(),
        recipientEmail: String(recipientEmail || '').trim(),
        jobLink: String(jobLink || '').trim(),
        provider: String(provider || '').trim(),
        message: String(message || ''),
    };
};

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
