import { getUserScopedKey } from './userScopedStorage';

export const RECON_HISTORY_STORAGE_KEY = 'jobpilot_recon_history_v1';
export const MAX_CACHED_RECON_RUNS = 5;

const getStorageKey = () => getUserScopedKey(RECON_HISTORY_STORAGE_KEY);

export const makeReconHistoryId = (targets = []) => {
    const keys = (Array.isArray(targets) ? targets : [])
        .map((t) => `${String(t?.source || 'theworker').toLowerCase()}:${String(t?.sourceId || '').trim()}`)
        .filter(Boolean)
        .sort();
    return keys.join('|');
};

export const formatCanonicalRunLabel = (targets = [], fallback = '') => {
    const names = (Array.isArray(targets) ? targets : [])
        .map((t) => String(t?.displayName || '').trim())
        .filter(Boolean);
    if (names.length === 0) return String(fallback || '').trim() || 'Company Intel';
    if (names.length === 1) return names[0];
    return `${names[0]} +${names.length - 1}`;
};

export const readReconHistory = () => {
    try {
        const raw = globalThis.localStorage?.getItem(getStorageKey());
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed
            .filter((entry) => entry && typeof entry.id === 'string' && entry.result && Array.isArray(entry.result.items))
            .map((entry) => ({
                ...entry,
                label: formatCanonicalRunLabel(entry.targets, entry.label || entry.companyQuery),
                customKeywords: Array.isArray(entry.customKeywords)
                    ? entry.customKeywords
                    : typeof entry.keywordsInput === 'string' && entry.keywordsInput.trim()
                        ? entry.keywordsInput.split(',').map((s) => s.trim()).filter(Boolean)
                        : [],
                excludedKeywords: Array.isArray(entry.excludedKeywords) ? entry.excludedKeywords : [],
            }))
            .slice(0, MAX_CACHED_RECON_RUNS);
    } catch {
        return [];
    }
};

const writeReconHistorySafely = (entries) => {
    const key = getStorageKey();
    if (!Array.isArray(entries) || entries.length === 0) {
        try {
            globalThis.localStorage?.removeItem(key);
        } catch {
            // Ignore storage errors
        }
        return [];
    }

    let trimmed = entries.slice(0, MAX_CACHED_RECON_RUNS);
    while (trimmed.length > 0) {
        try {
            globalThis.localStorage?.setItem(key, JSON.stringify(trimmed));
            return trimmed;
        } catch {
            trimmed = trimmed.slice(0, trimmed.length - 1);
        }
    }
    return [];
};

export const saveReconRunToHistory = (entry) => {
    if (!entry || !entry.id || !entry.result) return readReconHistory();
    const existing = readReconHistory().filter((item) => item.id !== entry.id);
    const targets = Array.isArray(entry.targets) ? entry.targets : [];
    const next = [
        {
            id: entry.id,
            savedAt: entry.savedAt || Date.now(),
            label: formatCanonicalRunLabel(targets, entry.label || entry.companyQuery),
            companyQuery: entry.companyQuery || '',
            targets,
            applicationId: entry.applicationId ?? null,
            roleInput: entry.roleInput || '',
            customKeywords: Array.isArray(entry.customKeywords) ? entry.customKeywords : [],
            excludedKeywords: Array.isArray(entry.excludedKeywords) ? entry.excludedKeywords : [],
            result: entry.result,
        },
        ...existing,
    ].slice(0, MAX_CACHED_RECON_RUNS);

    return writeReconHistorySafely(next);
};

export const removeReconRunFromHistory = (id) => {
    if (!id) return readReconHistory();
    const next = readReconHistory().filter((item) => item.id !== id);
    return writeReconHistorySafely(next);
};
