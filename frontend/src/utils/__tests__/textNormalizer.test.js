import { describe, it, expect } from 'vitest';
import { normalizeMultilineText, normalizeLineArray } from '../textNormalizer';

describe('textNormalizer (frontend)', () => {
    it('preserves single line breaks and caps consecutive blank lines to one', () => {
        const input = '\n\nRole Overview\n\n\n\nBuild web apps.\n  \n  \nRequirements:\n- React\n- CSS\n\n\n';
        expect(normalizeMultilineText(input)).toBe('Role Overview\n\nBuild web apps.\n\nRequirements:\n- React\n- CSS');
    });

    it('normalizes CRLF and strips trailing line spaces', () => {
        expect(normalizeMultilineText('Note 1   \r\nNote 2\t\r\n\r\n\r\nNote 3')).toBe('Note 1\nNote 2\n\nNote 3');
    });

    it('normalizes line arrays by trimming and removing empty lines', () => {
        expect(normalizeLineArray('  Strong design  \n\n   \n  Ask clarifying questions \r\n')).toEqual([
            'Strong design',
            'Ask clarifying questions',
        ]);
    });
});
