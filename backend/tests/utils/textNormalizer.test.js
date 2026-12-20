'use strict';

const { normalizeMultilineText, normalizeLineArray } = require('../../utils/textNormalizer');

describe('textNormalizer', () => {
    describe('normalizeMultilineText', () => {
        it('preserves null and undefined', () => {
            expect(normalizeMultilineText(null)).toBeNull();
            expect(normalizeMultilineText(undefined)).toBeUndefined();
            expect(normalizeMultilineText('')).toBe('');
        });

        it('preserves intentional single line breaks', () => {
            expect(normalizeMultilineText('Line 1\nLine 2\nLine 3')).toBe('Line 1\nLine 2\nLine 3');
        });

        it('strips leading and trailing blank lines and whitespace', () => {
            expect(normalizeMultilineText('\n\n  \nHello world\n   \n\n')).toBe('Hello world');
        });

        it('collapses 3+ consecutive newlines to a single blank line (\\n\\n) for readability', () => {
            const raw = 'About the Role\n\n\n\nWe build cool stuff.\n   \n\t\n\nRequirements:\n- React\n- Node.js\n\n\n';
            expect(normalizeMultilineText(raw)).toBe(
                'About the Role\n\nWe build cool stuff.\n\nRequirements:\n- React\n- Node.js'
            );
        });

        it('normalizes CRLF and trailing spaces on lines', () => {
            const raw = 'First line   \r\nSecond line\t \r\n\r\n\r\nThird line  ';
            expect(normalizeMultilineText(raw)).toBe('First line\nSecond line\n\nThird line');
        });

        it('supports maxBlankLines = 0 to remove all blank lines', () => {
            expect(normalizeMultilineText('A\n\nB\n\n\nC', { maxBlankLines: 0 })).toBe('A\nB\nC');
        });
    });

    describe('normalizeLineArray', () => {
        it('splits string input, trims entries, and removes blank lines', () => {
            expect(normalizeLineArray('  Good point \n\n\n  Another point  \r\n   \n')).toEqual([
                'Good point',
                'Another point',
            ]);
        });

        it('normalizes array items and drops whitespace-only entries', () => {
            expect(normalizeLineArray(['  Keep 1  ', '   ', '\n\n', 'Keep 2\n\n\nDetail'])).toEqual([
                'Keep 1',
                'Keep 2\n\nDetail',
            ]);
        });

        it('returns empty array for null/undefined', () => {
            expect(normalizeLineArray(null)).toEqual([]);
            expect(normalizeLineArray(undefined)).toEqual([]);
        });
    });
});
