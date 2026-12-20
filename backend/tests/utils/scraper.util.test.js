'use strict';

jest.mock('axios');
const axios = require('axios');
const { scrapeJobPage, validateSafeHttpUrl, clearFailedUrlCache } = require('../../utils/scraper.util');

describe('scraper.util — scrapeJobPage', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        clearFailedUrlCache();
    });

    it('rejects non-HTTP and private/localhost URLs (SSRF protection)', () => {
        expect(() => validateSafeHttpUrl('ftp://example.com/job')).toThrow();
        expect(() => validateSafeHttpUrl('http://localhost:5000/api')).toThrow();
        expect(() => validateSafeHttpUrl('http://127.0.0.1/secret')).toThrow();
        expect(() => validateSafeHttpUrl('http://169.254.169.254/latest/meta-data')).toThrow();
        expect(() => validateSafeHttpUrl('http://192.168.1.10/admin')).toThrow();
        expect(validateSafeHttpUrl('https://boards.greenhouse.io/acme/jobs/123')).toBe(
            'https://boards.greenhouse.io/acme/jobs/123'
        );
    });

    it('extracts job data via Jina AI Reader primary strategy', async () => {
        const longDesc =
            'We are seeking a Fullstack Developer to build scalable React and Node.js systems. ' +
            'Responsibilities include designing APIs, mentoring engineers, and shipping reliable cloud features.';

        axios.get.mockResolvedValueOnce({
            status: 200,
            data: {
                data: {
                    title: 'Fullstack Developer at Gini-Apps | Careers',
                    content: longDesc,
                },
            },
        });

        const result = await scrapeJobPage('https://careers.gini-apps.com/jobs/123');
        expect(result.source).toBe('jina');
        expect(result.job.roleTitle).toBe('Fullstack Developer');
        expect(result.job.company).toBe('Gini-Apps | Careers');
        expect(result.job.description).toContain('Fullstack Developer');
        expect(axios.get).toHaveBeenCalledTimes(1);
    });

    it('falls back to JSON-LD JobPosting metadata when Jina fails', async () => {
        axios.get.mockRejectedValueOnce(new Error('Jina timeout'));
        const jsonLdHtml = `
            <html>
                <head>
                    <script type="application/ld+json">
                        {
                            "@context": "https://schema.org/",
                            "@type": "JobPosting",
                            "title": "Backend Engineer",
                            "hiringOrganization": { "name": "TechCorp" },
                            "jobLocation": { "address": { "addressLocality": "Tel Aviv", "addressCountry": "IL" } },
                            "description": "<p>Build distributed microservices with Node.js, PostgreSQL, and Redis at scale for global enterprise customers.</p>"
                        }
                    </script>
                </head>
                <body>Job page</body>
            </html>
        `;
        axios.get.mockResolvedValueOnce({ status: 200, data: jsonLdHtml });

        const result = await scrapeJobPage('https://jobs.techcorp.io/backend-1');
        expect(result.source).toBe('jsonld');
        expect(result.job).toEqual({
            roleTitle: 'Backend Engineer',
            company: 'TechCorp',
            location: 'Tel Aviv, IL',
            jobLink: 'https://jobs.techcorp.io/backend-1',
            description: expect.stringContaining('distributed microservices'),
        });
    });

    it('strips pre-title nav, empty social links, and trailing Apply Here / footer blocks from Jina markdown', async () => {
        const jfrogLikeMd = `[](https://jfrog.com/)

* Press
* Products
* Customers

< Back

# Developer Support Engineer - Netanya

Netanya/Tel Aviv, Israel | Technical Support

Share position
* [](https://join.jfrog.com/job/1#)
* [](https://join.jfrog.com/job/1#)

We are looking for top-notch Developer Support Engineers to troubleshoot complex CI/CD scenarios, write Bash and Python debugging scripts, analyze JVM logs, and collaborate with R&D teams in a hybrid Netanya role.

##### Requirements
* B.Sc. in Computer Science
* Deep Linux and Docker experience

## Apply Here

First Name*
Last Name*
Email*

### Products
* Artifactory

© 2026 JFrog Ltd All Rights Reserved`;

        axios.get.mockResolvedValueOnce({
            status: 200,
            data: { data: { title: 'Developer Support Engineer - JFrog', content: jfrogLikeMd } },
        });

        const result = await scrapeJobPage('https://join.jfrog.com/job/8264438-developer-support-engineer/');
        expect(result.source).toBe('jina');
        expect(result.job.description).toContain('# Developer Support Engineer - Netanya');
        expect(result.job.description).toContain('Deep Linux and Docker experience');
        expect(result.job.description).not.toContain('Press');
        expect(result.job.description).not.toContain('Share position');
        expect(result.job.description).not.toContain('[](https://');
        expect(result.job.description).not.toContain('Apply Here');
        expect(result.job.description).not.toContain('First Name*');
        expect(result.job.description).not.toContain('All Rights Reserved');
    });

    it('throws a friendly 422 error when blocked by login wall', async () => {
        axios.get.mockResolvedValueOnce({
            status: 200,
            data: { data: { title: 'LinkedIn', content: 'Sign in to view this job posting.' } },
        });
        axios.get.mockResolvedValueOnce({
            status: 200,
            data: '<html><body>Sign in to view this job. Authwall</body></html>',
        });

        await expect(scrapeJobPage('https://www.linkedin.com/jobs/view/4446836244/')).rejects.toThrow(
            /requires login or blocked/i
        );
    });

    it('rejects Robot Challenge / cookie security screens with 422 SITE_NOT_FETCHABLE and caches failure', async () => {
        const targetUrl = 'https://play-perfect.com/careers/co/tel-aviv/61.773/backend-developer/all/';
        axios.get.mockResolvedValueOnce({
            status: 200,
            data: {
                data: {
                    title: 'Robot Challenge Screen',
                    content:
                        '# play-perfect.com\n\nChecking the site connection security\n\nThis page requires cookies to be enabled in your browser settings. Please check this setting and enable cookies (if disabled)',
                },
            },
        });
        axios.get.mockResolvedValueOnce({
            status: 200,
            data: '<html><head><title>Robot Challenge Screen</title></head><body>Checking the site connection security. This page requires cookies to be enabled.</body></html>',
        });

        await expect(scrapeJobPage(targetUrl)).rejects.toMatchObject({
            status: 422,
            code: 'SITE_NOT_FETCHABLE',
        });
        expect(axios.get).toHaveBeenCalledTimes(2);

        // Repeat call must short-circuit from negative cache with 0 extra HTTP requests
        await expect(scrapeJobPage(targetUrl)).rejects.toMatchObject({
            status: 422,
            code: 'SITE_NOT_FETCHABLE',
        });
        expect(axios.get).toHaveBeenCalledTimes(2);
    });

    it('falls back to static HTML JSON-LD when Jina receives a Robot Challenge Screen', async () => {
        axios.get.mockResolvedValueOnce({
            status: 200,
            data: {
                data: {
                    title: 'Robot Challenge Screen',
                    content: 'Checking the site connection security. This page requires cookies to be enabled.',
                },
            },
        });
        axios.get.mockResolvedValueOnce({
            status: 200,
            data: `
                <html>
                    <head>
                        <script type="application/ld+json">
                            {
                                "@type": "JobPosting",
                                "title": "Backend Developer",
                                "hiringOrganization": { "name": "Acme Gaming" },
                                "jobLocation": { "address": { "addressLocality": "Tel Aviv", "addressCountry": "IL" } },
                                "description": "<p>Design and build high-throughput backend services in Node.js and Go for real-time gaming workloads.</p>"
                            }
                        </script>
                    </head>
                    <body>Careers</body>
                </html>
            `,
        });

        const result = await scrapeJobPage('https://acme-gaming.example/careers/backend');
        expect(result.source).toBe('jsonld');
        expect(result.job.roleTitle).toBe('Backend Developer');
        expect(result.job.company).toBe('Acme Gaming');
        expect(result.job.location).toBe('Tel Aviv, IL');
    });

    it('uses public Greenhouse ATS JSON fast-path for boards.greenhouse.io job URLs', async () => {
        axios.get.mockResolvedValueOnce({
            status: 200,
            data: {
                title: 'Staff Frontend Engineer',
                company_name: 'Wiz',
                location: { name: 'Tel Aviv, Israel' },
                content:
                    '&lt;p&gt;Join our frontend platform team to build cloud security visualizations using React, TypeScript, and GraphQL.&lt;/p&gt;',
            },
        });

        const result = await scrapeJobPage('https://boards.greenhouse.io/wiz/jobs/987654');
        expect(result.source).toBe('ats_api');
        expect(result.job).toEqual({
            roleTitle: 'Staff Frontend Engineer',
            company: 'Wiz',
            location: 'Tel Aviv, Israel',
            jobLink: 'https://boards.greenhouse.io/wiz/jobs/987654',
            description: expect.stringContaining('React, TypeScript, and GraphQL'),
        });
        expect(axios.get).toHaveBeenCalledTimes(1);
    });
});
