export const DEFAULT_REORDERABLE_SECTIONS = [
    'technicalSkills',
    'education',
    'projects',
    'experience',
];

export const REORDERABLE_SECTION_SET = new Set(DEFAULT_REORDERABLE_SECTIONS);

export const CV_SECTION_TITLES = {
    summary: 'Summary',
    technicalSkills: 'Technical Skills',
    education: 'Education',
    projects: 'Projects',
    experience: 'Experience',
    additionalInformation: 'Additional Information',
};

export const normalizeSectionOrder = (rawOrder) => {
    if (!Array.isArray(rawOrder)) return [...DEFAULT_REORDERABLE_SECTIONS];
    const seen = new Set();
    const result = [];
    for (const key of rawOrder) {
        if (typeof key === 'string' && REORDERABLE_SECTION_SET.has(key) && !seen.has(key)) {
            seen.add(key);
            result.push(key);
        }
    }
    for (const key of DEFAULT_REORDERABLE_SECTIONS) {
        if (!seen.has(key)) {
            result.push(key);
        }
    }
    return result;
};

export const buildOrderedCvSections = (rawOrder) => {
    const middle = normalizeSectionOrder(rawOrder);
    return ['summary', ...middle, 'additionalInformation'].map((key) => ({
        key,
        title: CV_SECTION_TITLES[key],
        reorderable: REORDERABLE_SECTION_SET.has(key),
    }));
};

export const reorderMiddleSections = (currentOrder, fromKey, toKey) => {
    if (!REORDERABLE_SECTION_SET.has(fromKey) || !REORDERABLE_SECTION_SET.has(toKey) || fromKey === toKey) {
        return null;
    }
    const order = normalizeSectionOrder(currentOrder);
    const fromIdx = order.indexOf(fromKey);
    const toIdx = order.indexOf(toKey);
    if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return null;
    const next = [...order];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    return next;
};

export const moveMiddleSectionByDelta = (currentOrder, key, delta) => {
    if (!REORDERABLE_SECTION_SET.has(key) || !delta) return null;
    const order = normalizeSectionOrder(currentOrder);
    const idx = order.indexOf(key);
    const nextIdx = idx + delta;
    if (idx === -1 || nextIdx < 0 || nextIdx >= order.length) return null;
    const next = [...order];
    const [moved] = next.splice(idx, 1);
    next.splice(nextIdx, 0, moved);
    return next;
};
