'use strict';

const {
    stripHtml,
    formatDomainAsCompany,
    extractTitleAndCompany,
    inferSeniority,
    normalizeRssItem,
} = require('../../utils/rssNormalize.util');

describe('rssNormalize.util', () => {
    describe('stripHtml', () => {
        it('removes HTML tags and decodes named and numeric entities', () => {
            expect(stripHtml('<b>Backend Developer</b> &amp; Cloud&#39;s Team &quot;IL&quot;')).toBe(
                'Backend Developer & Cloud\'s Team "IL"'
            );
            expect(stripHtml('<p>Line 1</p><p>Line 2<br/>Line 3</p>')).toBe('Line 1 Line 2 Line 3');
        });
    });

    describe('formatDomainAsCompany', () => {
        it('extracts company slug from known ATS hosts', () => {
            expect(formatDomainAsCompany('https://boards.greenhouse.io/stripe/jobs/12345')).toBe('Stripe');
            expect(formatDomainAsCompany('https://jobs.lever.co/figma/abc')).toBe('Figma');
            expect(formatDomainAsCompany('https://jobs.ashbyhq.com/linear-app/xyz')).toBe('Linear App');
            expect(formatDomainAsCompany('https://acme.myworkdayjobs.com/en-US/careers/job/1')).toBe('Acme');
        });

        it('falls back to clean domain stem instead of Google Alert Source', () => {
            expect(formatDomainAsCompany('https://careers.wiz.io/openings/123')).toBe('Wiz');
        });
    });

    describe('extractTitleAndCompany', () => {
        it('parses Google Alerts bold HTML titles with delimiter and strips job-board suffixes', () => {
            expect(extractTitleAndCompany('<b>Junior Backend Developer</b> - Acme Corp - LinkedIn', 'https://linkedin.com/jobs/1')).toEqual({
                title: 'Junior Backend Developer',
                company: 'Acme Corp',
            });
        });

        it('parses "Title at Company" syntax', () => {
            expect(extractTitleAndCompany('Software Engineer at Monday.com', 'https://example.com/1')).toEqual({
                title: 'Software Engineer',
                company: 'Monday.com',
            });
        });

        it('falls back to ATS company slug when title has no company', () => {
            expect(extractTitleAndCompany('Backend Engineer', 'https://boards.greenhouse.io/datadog/jobs/9')).toEqual({
                title: 'Backend Engineer',
                company: 'Datadog',
            });
        });
    });

    describe('inferSeniority', () => {
        it('detects Intern, Junior, Mid, Senior, Lead, or null deterministically', () => {
            expect(inferSeniority('Backend Intern', '')).toBe('Intern');
            expect(inferSeniority('Junior Software Engineer', '')).toBe('Junior');
            expect(inferSeniority('Software Engineer', '0-2 years of experience')).toBe('Junior');
            expect(inferSeniority('Mid-Level Developer', '')).toBe('Mid');
            expect(inferSeniority('Senior Backend Engineer', '')).toBe('Senior');
            expect(inferSeniority('Staff Software Architect', '')).toBe('Lead');
            expect(inferSeniority('Software Engineer', 'Build great systems')).toBeNull();
        });
    });

    describe('normalizeRssItem', () => {
        it('unwraps Google Alerts redirect URL, cleans HTML, preserves feed category, and avoids hardcoded Israel location', () => {
            const normalized = normalizeRssItem(
                {
                    title: '<b>Backend Developer</b> - Acme',
                    link: 'https://www.google.com/url?rct=j&sa=t&url=https://boards.greenhouse.io/acme/jobs/42?utm_source=ga&ct=ga',
                    content: '<b>0-2 years</b> Node.js &amp; Postgres',
                    isoDate: '2026-12-20T10:00:00Z',
                },
                'Backend'
            );

            expect(normalized.url).toBe('https://boards.greenhouse.io/acme/jobs/42');
            expect(normalized.title).toBe('Backend Developer');
            expect(normalized.company).toBe('Acme');
            expect(normalized.location).toBeNull();
            expect(normalized.description).toBe('0-2 years Node.js & Postgres');
            expect(normalized.category).toBe('Backend');
            expect(normalized.seniority).toBe('Junior');
        });
    });
});
