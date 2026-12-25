'use strict';

const {
    findMatchingApplication,
    isDuplicateSuggestion,
    isStaleOrTerminalForFreshConfirmation,
    isDistinctRoleForFreshConfirmation,
    computeRoleSimilarity,
    computeJdShingleSimilarity,
} = require('../../utils/applicationMatcher.util');

describe('applicationMatcher.util', () => {
    describe('Layer 1: Exact LinkedIn Job ID & Canonical URL', () => {
        it('matches manually saved LinkedIn app even when date differs by days (First Media US / Altius Capital)', () => {
            const existingApps = [
                {
                    id: 539,
                    company: 'Altius Capital',
                    role_id: 'Forward Deployed AI Engineer',
                    date: '2026-11-24T10:00:00.000Z',
                    link: 'https://www.linkedin.com/jobs/view/4493273992/?trk=eml-email_jobs_application_rejected_01',
                },
            ];

            const match = findMatchingApplication({
                company: 'Altius Capital',
                roleTitle: 'Forward Deployed AI Engineer',
                jobId: '4493273992',
                link: 'https://www.linkedin.com/jobs/view/4493273992/',
                date: '2026-11-21T16:42:10.000Z',
            }, existingApps);

            expect(match).not.toBeNull();
            expect(match.matchType).toBe('exact_linkedin_id');
            expect(match.app.id).toBe(539);
        });

        it('matches http vs https and stripped tracking params via canonical URL', () => {
            const existingApps = [
                {
                    id: 700,
                    company: 'Acme',
                    role_id: 'Backend Engineer',
                    date: '2026-12-01T10:00:00.000Z',
                    link: 'https://boards.greenhouse.io/acme/jobs/123456?utm_source=linkedin&ref=abc',
                },
            ];

            const match = findMatchingApplication({
                company: 'Acme Inc.',
                roleTitle: 'Backend Dev',
                link: 'https://boards.greenhouse.io/acme/jobs/123456',
                date: '2026-12-01T11:00:00.000Z',
            }, existingApps);

            expect(match?.matchType).toBe('exact_url');
            expect(match?.app.id).toBe(700);
        });
    });

    describe('Layer 2: Company + Requisition ID', () => {
        it('matches by shared numeric requisition ID even when link is blank', () => {
            const existingApps = [
                {
                    id: 622,
                    company: 'Yael Group',
                    role_id: 'AI Agent Developer(25922)',
                    date: '2026-12-22T16:46:38.000Z',
                    link: '',
                },
            ];

            const match = findMatchingApplication({
                company: 'Yael Group',
                roleTitle: 'AI Developer - 25922',
                date: '2026-12-22T16:46:28.000Z',
            }, existingApps);

            expect(match?.matchType).toBe('req_id');
            expect(match?.app.id).toBe(622);
        });
    });

    describe('Layer 3: Fuzzy Company + Role + Date Proximity (manual edits)', () => {
        it('matches manually edited company & shortened role without link (Alma / hms / Signalz)', () => {
            const existingApps = [
                {
                    id: 565,
                    company: 'Alma',
                    role_id: 'Junior Android SW Engineer',
                    date: '2026-12-14T12:00:00.000Z',
                    link: '',
                },
                {
                    id: 450,
                    company: ' hms - Strategic Financial IT',
                    role_id: 'Junior Forward Deployed Engineer',
                    date: '2026-11-23T00:00:00.000Z',
                    link: '',
                },
            ];

            const almaMatch = findMatchingApplication({
                company: 'Alma Lasers',
                roleTitle: 'Junior Android SW Engineer',
                date: '2026-12-14T12:46:39.000Z',
            }, existingApps);
            expect(almaMatch?.app.id).toBe(565);

            const hmsMatch = findMatchingApplication({
                company: 'hms - Strategic Financial IT',
                roleTitle: 'Junior Forward Deployed Engineer | AI Agents',
                date: '2026-11-24T09:18:55.000Z',
            }, existingApps);
            expect(hmsMatch?.app.id).toBe(450);
        });

        it('allows legitimate re-applications with DIFFERENT LinkedIn Job IDs > 48h apart (Yesod / Appdome)', () => {
            const existingApps = [
                {
                    id: 586,
                    company: 'Yesod',
                    role_id: 'Full Stack & AI Developer',
                    date: '2026-12-16T14:53:14.000Z',
                    link: 'https://www.linkedin.com/jobs/view/4503064798/',
                },
            ];

            const match = findMatchingApplication({
                company: 'Yesod',
                roleTitle: 'Full Stack & AI Developer',
                jobId: '4503506696',
                link: 'https://www.linkedin.com/jobs/view/4503506696/',
                date: '2026-12-22T15:58:19.000Z',
            }, existingApps);

            expect(match).toBeNull();
        });

        it('matches no-role company email (e.g. viewed/EY confirmation) against recent app at same company', () => {
            const existingApps = [
                {
                    id: 631,
                    company: '4Cast',
                    role_id: 'Full Stack Engineer',
                    date: '2026-12-22T22:00:00.000Z',
                    link: 'https://www.linkedin.com/jobs/view/4503181201/',
                },
            ];

            const match = findMatchingApplication({
                company: '4Cast',
                roleTitle: '',
                date: '2026-12-24T09:25:14.000Z',
            }, existingApps);

            expect(match?.app.id).toBe(631);
        });

        it('does NOT falsely match Intern vs Senior role at the same company', () => {
            const existingApps = [
                {
                    id: 1,
                    company: 'Check Point Software',
                    role_id: 'Software Developer Intern',
                    date: '2026-12-22T10:00:00.000Z',
                    link: '',
                },
            ];

            const match = findMatchingApplication({
                company: 'Check Point Software',
                roleTitle: 'Senior Backend Engineer',
                date: '2026-12-22T12:00:00.000Z',
            }, existingApps);

            expect(match).toBeNull();
        });
    });

    describe('Layer 4: Post-Scrape JD Similarity', () => {
        it('matches heavily renamed manual entry when scraped job description matches app.info', () => {
            const jdText =
                'We are looking for a passionate engineer to build scalable microservices in Node.js, TypeScript, and PostgreSQL. ' +
                'You will collaborate closely with product managers and data scientists to design resilient cloud pipelines on AWS, ' +
                'write clean automated tests, review pull requests, mentor junior teammates, and own production observability across high-throughput APIs.';

            expect(computeJdShingleSimilarity(jdText, jdText)).toBeGreaterThan(0.95);

            const existingApps = [
                {
                    id: 901,
                    company: 'Stealth Startup',
                    role_id: 'Fullstack Role',
                    date: '2026-12-20T10:00:00.000Z',
                    link: '',
                    info: jdText,
                },
            ];

            const match = findMatchingApplication({
                company: 'Acme Quantum Technologies',
                roleTitle: 'Platform Software Engineer',
                date: '2026-12-21T10:00:00.000Z',
                description: jdText,
            }, existingApps);

            expect(match?.matchType).toBe('jd_similarity');
            expect(match?.app.id).toBe(901);
        });
    });

    describe('isDuplicateSuggestion', () => {
        it('suppresses repeat suggestion when matching active or dismissed suggestion exists within window', () => {
            const recent = [
                {
                    id: 10,
                    type: 'email_app_suggestion',
                    created_at: '2026-12-23T10:00:00.000Z',
                    metadata: {
                        company: 'Helfy',
                        role_id: 'Junior AI Full Stack Developer',
                        date: '2026-12-23T10:00:00.000Z',
                        suggestion_status: 'dismissed',
                    },
                },
            ];

            expect(isDuplicateSuggestion({
                company: 'Helfy',
                roleTitle: 'Junior AI Full Stack Developer',
                date: '2026-12-24T10:00:00.000Z',
            }, recent, 14)).toBe(true);

            expect(isDuplicateSuggestion({
                company: 'VAST Data',
                roleTitle: 'Software Engineer',
                date: '2026-12-24T10:00:00.000Z',
            }, recent, 14)).toBe(false);
        });
    });

    describe('Stale & Terminal Re-Application Guard (Helfy case)', () => {
        it('marks old/rejected Helfy #319 stale for a fresh Dec 24 re-application and returns null from findMatchingApplication', () => {
            const oldHelfy = {
                id: 319,
                company: 'Helfy',
                role_id: 'Junior AI Full Stack Developer | R&D | ID: 124',
                date: '2026-07-11T00:00:00.000Z',
                last_status_date: '2026-07-11T00:00:00.000Z',
                status: 'Rejected',
                link: 'https://www.comeet.com/jobs/helfy/3A.008/junior-ai-full-stack-developer/D4.A50',
                info: 'We are looking for a motivated Junior Full-Stack Developer to build AI automations and AI-powered workflows '.repeat(6),
            };

            expect(isStaleOrTerminalForFreshConfirmation(oldHelfy, '2026-12-24T14:36:09.000Z')).toBe(true);

            // Fast re-apply 5 days after rejection is also considered a new re-application
            const recentlyRejected = {
                ...oldHelfy,
                date: '2026-12-10T00:00:00.000Z',
                last_status_date: '2026-12-15T00:00:00.000Z',
            };
            expect(isStaleOrTerminalForFreshConfirmation(recentlyRejected, '2026-12-20T10:00:00.000Z')).toBe(true);

            // Same-day active app is NOT stale
            const activeToday = { ...oldHelfy, date: '2026-12-24T14:00:00.000Z', status: 'Applied' };
            expect(isStaleOrTerminalForFreshConfirmation(activeToday, '2026-12-24T14:36:09.000Z')).toBe(false);

            // Even with identical reposted JD text, Layer 3 & Layer 4 do not falsely match old rejected Helfy #319
            const match = findMatchingApplication({
                company: 'Helfy',
                roleTitle: 'Junior AI Full Stack Developer',
                date: '2026-12-24T14:36:09.000Z',
                description: oldHelfy.info,
            }, [oldHelfy]);
            expect(match).toBeNull();
        });
    });

    describe('Distinct-Role Fresh Confirmation Guard (EY multi-role case)', () => {
        const eyFullStack = {
            id: 588,
            company: 'EY',
            role_id: 'Full Stack AI Engineer',
            status: 'Applied',
            date: '2026-12-22T12:02:36.979Z',
            link: 'https://www.linkedin.com/jobs/view/4503185339',
        };

        it('returns true when an active company app has a clearly different role outside the 2h grace window', () => {
            expect(
                isDistinctRoleForFreshConfirmation(eyFullStack, '2026-12-25T11:40:53.000Z', {
                    extractedRole: 'Forward Deployed AI Engineer',
                    hasDisambiguator: false,
                })
            ).toBe(true);
        });

        it('returns false when classifier already matched via role/job-ID disambiguator', () => {
            expect(
                isDistinctRoleForFreshConfirmation(eyFullStack, '2026-12-25T11:40:53.000Z', {
                    extractedRole: 'Forward Deployed AI Engineer',
                    hasDisambiguator: true,
                })
            ).toBe(false);
        });

        it('returns false within the 2h LinkedIn+ATS grace window (and 24h for legacy date-only rows)', () => {
            expect(
                isDistinctRoleForFreshConfirmation(eyFullStack, '2026-12-22T12:15:00.000Z', {
                    extractedRole: 'Forward Deployed AI Engineer',
                    hasDisambiguator: false,
                })
            ).toBe(false);

            const legacyMidnightApp = {
                ...eyFullStack,
                date: '2026-12-25T00:00:00.000Z',
            };
            expect(
                isDistinctRoleForFreshConfirmation(legacyMidnightApp, '2026-12-25T14:00:00.000Z', {
                    extractedRole: 'Forward Deployed AI Engineer',
                    hasDisambiguator: false,
                })
            ).toBe(false);
        });

        it('returns false when existing role is purely generic/shorthand or matches via abbreviation normalization', () => {
            expect(
                isDistinctRoleForFreshConfirmation(
                    { ...eyFullStack, role_id: 'SWE' },
                    '2026-12-25T11:40:53.000Z',
                    { extractedRole: 'Forward Deployed AI Engineer', hasDisambiguator: false }
                )
            ).toBe(false);

            expect(
                isDistinctRoleForFreshConfirmation(
                    { ...eyFullStack, role_id: 'Fullstack Dev' },
                    '2026-12-25T11:40:53.000Z',
                    { extractedRole: 'Full Stack Developer', hasDisambiguator: false }
                )
            ).toBe(false);

            expect(computeRoleSimilarity('Fullstack Dev', 'Full Stack Developer').matched).toBe(true);
            expect(computeRoleSimilarity('BE Engineer', 'Backend Software Engineer').matched).toBe(true);
        });

        it('returns false when LinkedIn job ID or canonical URL matches the existing application', () => {
            expect(
                isDistinctRoleForFreshConfirmation(eyFullStack, '2026-12-25T11:40:53.000Z', {
                    extractedRole: 'Forward Deployed AI Engineer',
                    hasDisambiguator: false,
                    jobId: '4503185339',
                    link: 'https://www.linkedin.com/jobs/view/4503185339/',
                })
            ).toBe(false);
        });
    });
});
