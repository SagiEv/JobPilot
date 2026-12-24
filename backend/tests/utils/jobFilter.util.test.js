'use strict';

const {
    normalizeForMatch,
    extractUrlSlugText,
    matchesKeyword,
    filterByKeywords,
} = require('../../utils/jobFilter.util');

describe('jobFilter.util', () => {
    it('normalizes hyphenated/slashed/underscored tokens cleanly', () => {
        expect(normalizeForMatch('Full-Stack_Backend/Node.js')).toBe('full stack backend node.js');
    });

    it('extracts decoded URL pathname slug safely', () => {
        expect(extractUrlSlugText('https://acme.com/jobs/backend-engineer%20junior')).toBe(' jobs backend-engineer junior');
        expect(extractUrlSlugText('not-a-url')).toBe('');
    });

    it('matches boundary-aware variants without false positives', () => {
        expect(matchesKeyword('Full-Stack Engineer', 'Full Stack')).toBe(true);
        expect(matchesKeyword('Fullstack Developer', 'Full Stack')).toBe(true);
        expect(matchesKeyword('Node.js Backend Engineer', 'NodeJS')).toBe(true);
        expect(matchesKeyword('JavaScript Developer', 'Java')).toBe(false);
        expect(matchesKeyword('Internal Tools Engineer', 'Intern')).toBe(false);
        expect(matchesKeyword('Maintain Cloud Systems', 'AI')).toBe(false);
    });

    it('filters by keywords & excludes on title + URL slug by default', () => {
        const jobs = [
            { title: 'Junior Backend Engineer', url: 'https://acme.com/jobs/1', description: 'Python' },
            { title: 'Senior Backend Engineer', url: 'https://acme.com/jobs/2', description: 'Python' },
            { title: 'Account Executive', url: 'https://acme.com/jobs/3', description: 'Backend software team' },
        ];
        const result = filterByKeywords(jobs, ['backend'], ['senior']);
        expect(result.map((j) => j.title)).toEqual(['Junior Backend Engineer']);
    });

    it('optionally includes cleaned description snippets when includeDescription is true (RSS mode)', () => {
        const items = [
            { title: 'Software Role', url: 'https://acme.com/1', description: 'Looking for a Node.js backend engineer' },
            { title: 'Software Role', url: 'https://acme.com/2', description: 'Senior staff manager position' },
        ];
        expect(filterByKeywords(items, ['backend'], ['senior'], { includeDescription: false })).toEqual([]);
        const withDesc = filterByKeywords(items, ['backend'], ['senior'], { includeDescription: true });
        expect(withDesc).toHaveLength(1);
        expect(withDesc[0].url).toBe('https://acme.com/1');
    });
});
