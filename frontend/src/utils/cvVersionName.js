const MAX_VERSION_NAME_LEN = 120;

const sanitizeRawName = (name = '') =>
    String(name || '')
        .trim()
        .replace(/[\\/:*?"<>|]+/g, '_')
        .trim()
        .slice(0, MAX_VERSION_NAME_LEN);

const splitNameExtension = (filename = '') => {
    const match = String(filename).match(/^(.*?)(\.(?:pdf|docx?))$/i);
    if (match && match[1]) {
        return { stem: match[1], ext: match[2] };
    }
    return { stem: String(filename), ext: '' };
};

export const hasDuplicateVersionName = (desiredName, existingVersions = [], excludeId = null) => {
    const cleaned = sanitizeRawName(desiredName);
    if (!cleaned) return false;
    const needle = cleaned.toLowerCase();
    return (existingVersions || []).some(
        (v) => v && v.id !== excludeId && sanitizeRawName(v.name).toLowerCase() === needle
    );
};

export const resolveUniqueVersionName = (desiredName, existingVersions = [], excludeId = null) => {
    const cleaned = sanitizeRawName(desiredName);
    if (!cleaned) return '';

    const used = new Set(
        (existingVersions || [])
            .filter((v) => v && v.id !== excludeId)
            .map((v) => sanitizeRawName(v.name).toLowerCase())
            .filter(Boolean)
    );

    if (!used.has(cleaned.toLowerCase())) {
        return cleaned;
    }

    const { stem, ext } = splitNameExtension(cleaned);
    const baseStem = stem.replace(/\s+\(\d+\)$/, '').trim() || stem;

    for (let counter = 1; counter <= 1000; counter++) {
        const suffix = ` (${counter})`;
        const maxStemLen = Math.max(1, MAX_VERSION_NAME_LEN - suffix.length - ext.length);
        const candidate = `${baseStem.slice(0, maxStemLen).trimEnd()}${suffix}${ext}`;
        if (!used.has(candidate.toLowerCase())) {
            return candidate;
        }
    }

    return cleaned;
};
