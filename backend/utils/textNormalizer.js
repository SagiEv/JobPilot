/**
 * Shared multiline text and line-array normalization helpers.
 * Preserves intentional line breaks (\n) while removing leading/trailing blank enters,
 * trailing whitespace per line, and excessive consecutive blank lines.
 */

const normalizeMultilineText = (value, { maxBlankLines = 1 } = {}) => {
    if (value === null || value === undefined) return value;
    const raw = String(value);
    if (!raw) return '';

    const safeMaxBlank = Number.isInteger(maxBlankLines) && maxBlankLines >= 0 ? maxBlankLines : 1;

    // Normalize line endings and trim trailing horizontal whitespace on each line
    const normalizedLines = raw
        .replace(/\r\n?/g, '\n')
        .split('\n')
        .map((line) => line.replace(/[ \t]+$/g, ''))
        .map((line) => (line.trim() === '' ? '' : line));

    const joined = normalizedLines.join('\n');

    // Collapse runs of more than maxBlankLines consecutive blank lines
    // maxBlankLines = 1 => at most 2 consecutive \n (\n\n)
    // maxBlankLines = 0 => at most 1 consecutive \n (\n)
    const maxNewlines = safeMaxBlank + 1;
    const collapsePattern = new RegExp(`\\n{${maxNewlines + 1},}`, 'g');
    const replacement = '\n'.repeat(maxNewlines);

    return joined.replace(collapsePattern, replacement).trim();
};

const normalizeLineArray = (value) => {
    if (value === null || value === undefined) return [];
    if (typeof value === 'string') {
        return value
            .replace(/\r\n?/g, '\n')
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean);
    }
    if (Array.isArray(value)) {
        return value
            .map((item) => normalizeMultilineText(item == null ? '' : String(item), { maxBlankLines: 1 }))
            .filter(Boolean);
    }
    return [];
};

module.exports = {
    normalizeMultilineText,
    normalizeLineArray,
};
