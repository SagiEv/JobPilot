'use strict';

jest.mock('axios');
const axios = require('axios');
const {
    scrapeJobPage,
    validateSafeHttpUrl,
    parseRoleAndCompanyFromTitle,
    normalizeLocation,
    clearFailedUrlCache,
} = require('../../utils/scraper.util');

describe('scraper.util — scrapeJobPage', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        clearFailedUrlCache();
    });

    it('rejects non-HTTP and private/localhost URLs (SSRF protection) and sanitizes multi-URL / Workday apply paths', () => {
        expect(() => validateSafeHttpUrl('ftp://example.com/job')).toThrow();
        expect(() => validateSafeHttpUrl('http://localhost:5000/api')).toThrow();
        expect(() => validateSafeHttpUrl('http://127.0.0.1/secret')).toThrow();
        expect(() => validateSafeHttpUrl('http://169.254.169.254/latest/meta-data')).toThrow();
        expect(() => validateSafeHttpUrl('http://192.168.1.10/admin')).toThrow();
        expect(validateSafeHttpUrl('https://boards.greenhouse.io/acme/jobs/123')).toBe(
            'https://boards.greenhouse.io/acme/jobs/123'
        );
        expect(
            validateSafeHttpUrl(
                'https://www.taboola.com/careers/job/junior?gh_jid=123   https://www.linkedin.com/jobs/view/999/'
            )
        ).toBe('https://www.taboola.com/careers/job/junior?gh_jid=123');
        expect(
            validateSafeHttpUrl(
                'https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite/job/Tel-Aviv/SWE_JR123/apply/autofillWithResume?shared_id=abc'
            )
        ).toBe('https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite/job/Tel-Aviv/SWE_JR123?shared_id=abc');
    });

    it('extracts job data via Jina AI Reader when direct HTML has no JSON-LD', async () => {
        const longDesc =
            'We are seeking a Fullstack Developer to build scalable React and Node.js systems. ' +
            'Responsibilities include designing APIs, mentoring engineers, and shipping reliable cloud features.';

        // Stage 2: Direct HTML returns SPA shell without JSON-LD
        axios.get.mockResolvedValueOnce({
            status: 200,
            data: '<html><head><meta property="og:site_name" content="Gini-Apps" /></head><body><div id="app"></div></body></html>',
        });
        // Stage 3: Jina AI Reader returns full markdown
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
        expect(result.job.company).toBe('Gini-Apps');
        expect(result.job.description).toContain('Fullstack Developer');
        expect(axios.get).toHaveBeenCalledTimes(2);
    });

    it('uses fast Direct HTML JSON-LD JobPosting BEFORE calling Jina', async () => {
        const jsonLdHtml = `
            <html>
                <head>
                    <meta property="og:site_name" content="Twine" />
                    <meta property="og:title" content="Software Engineer - Customer Solutions - Careers" />
                    <script type="application/ld+json">
                        {
                            "@context": "https://schema.org/",
                            "@type": "JobPosting",
                            "title": "Software Engineer - Customer Solutions",
                            "hiringOrganization": { "name": "Twine" },
                            "jobLocation": { "address": { "addressLocality": "Tel Aviv", "addressCountry": "IL" } },
                            "description": "<p>Build distributed microservices with Node.js, PostgreSQL, and Redis at scale for global enterprise customers.</p>"
                        }
                    </script>
                </head>
                <body>Cookie preferences...</body>
            </html>
        `;
        axios.get.mockResolvedValueOnce({ status: 200, data: jsonLdHtml });

        const result = await scrapeJobPage('https://www.twinesecurity.com/open-positions/software-engineer---customer-solutions');
        expect(result.source).toBe('jsonld');
        expect(result.job).toEqual({
            roleTitle: 'Software Engineer - Customer Solutions',
            company: 'Twine',
            location: 'Tel Aviv, Israel',
            jobLink: 'https://www.twinesecurity.com/open-positions/software-engineer---customer-solutions',
            description: expect.stringContaining('distributed microservices'),
        });
        // Never had to call Jina!
        expect(axios.get).toHaveBeenCalledTimes(1);
    });

    it('immediately rejects HTTP 410 Gone / 404 from direct HTML as 422 JOB_EXPIRED without calling Jina', async () => {
        const err410 = new Error('Request failed with status code 410');
        err410.response = { status: 410 };
        axios.get.mockRejectedValueOnce(err410);

        await expect(
            scrapeJobPage('https://careers.hpe.com/us/en/job/1211020/Backend-Intern')
        ).rejects.toMatchObject({
            status: 422,
            code: 'JOB_EXPIRED',
        });
        expect(axios.get).toHaveBeenCalledTimes(1);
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

        axios.get.mockRejectedValueOnce(new Error('403 on direct HTML'));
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

    it('uses fast LinkedIn public guest card endpoint for LinkedIn job URLs (EN & HE)', async () => {
        const guestHtml = `
            <section class="top-card-layout">
                <h2 class="top-card-layout__title">מפתח Full Stack</h2>
                <a class="topcard__org-name-link">Bestie</a>
                <span class="topcard__flavor topcard__flavor--bullet">Ramat Gan, Tel Aviv District, Israel</span>
            </section>
            <div class="show-more-less-html__markup">
                <p>ל-Bestie חברת און ליין בצמיחה דרוש/ה מפתח/ת Full Stack מנוסה בפיתוח מערכות Node.js ו-React.</p>
                <div><ul><li>ניסיון של שנתיים ומעלה בפיתוח תוכנה</li><li>תואר במדעי המחשב</li></ul></div>
            </div>
        `;
        axios.get.mockResolvedValueOnce({ status: 200, data: guestHtml });

        const result = await scrapeJobPage('https://www.linkedin.com/jobs/view/4503485700/');
        expect(result.source).toBe('linkedin_guest');
        expect(result.job.roleTitle).toBe('מפתח Full Stack');
        expect(result.job.company).toBe('Bestie');
        expect(result.job.location).toBe('Ramat Gan, Tel Aviv District, Israel');
        expect(result.job.description).toContain('Node.js ו-React');
        expect(axios.get).toHaveBeenCalledTimes(1);
    });

    it('throws a friendly 422 error when LinkedIn guest and Jina are both blocked by login wall', async () => {
        // 1. LinkedIn guest rate-limited
        axios.get.mockRejectedValueOnce(new Error('429'));
        // 2. Jina returns login wall (Stage 2 direct HTML is skipped for LinkedIn)
        axios.get.mockResolvedValueOnce({
            status: 200,
            data: { data: { title: 'LinkedIn', content: 'Sign in to view this job posting.' } },
        });

        await expect(scrapeJobPage('https://www.linkedin.com/jobs/view/4446836244/')).rejects.toThrow(
            /requires login or blocked/i
        );
    });

    it('rejects Robot Challenge / cookie security screens with 422 SITE_NOT_FETCHABLE and caches failure', async () => {
        const targetUrl = 'https://play-perfect.com/careers/co/tel-aviv/61.773/backend-developer/all/';
        axios.get.mockResolvedValueOnce({
            status: 200,
            data: '<html><head><title>Robot Challenge Screen</title></head><body>Checking the site connection security. This page requires cookies to be enabled.</body></html>',
        });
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

        await expect(scrapeJobPage(targetUrl)).rejects.toMatchObject({
            status: 422,
            code: 'SITE_NOT_FETCHABLE',
        });
        expect(axios.get).toHaveBeenCalledTimes(2);

        // Repeat call must short-circuit from negative cache with 0 extra HTTP requests
        await expect(scrapeJobPage(targetUrl)).rejects.toMatchObject({
            status: 422,
            code: 'SITE_NOT_FETCHABLE',
            fromNegativeCache: true,
        });
        expect(axios.get).toHaveBeenCalledTimes(2);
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

    it('resolves grnh.se shorteners and fetches embedded ?gh_jid= via Greenhouse public API', async () => {
        // 1. grnh.se 301 redirect
        axios.get.mockResolvedValueOnce({
            status: 301,
            headers: { location: 'https://bigid.com/company/careers/job-details/8958308002?gh_jid=8958308002' },
        });
        // 2. Embedded ?gh_jid= guessed domain stem 'bigid' -> Greenhouse API hit!
        axios.get.mockResolvedValueOnce({
            status: 200,
            data: {
                title: 'Associate Software Engineer',
                company_name: 'BigID',
                location: { name: 'Tel Aviv, Israel' },
                content: '<p>Build data security and privacy engineering services in Go, TypeScript, and Kubernetes.</p>',
            },
        });

        const result = await scrapeJobPage('https://grnh.se/2mnsow432us');
        expect(result.source).toBe('ats_api');
        expect(result.job.roleTitle).toBe('Associate Software Engineer');
        expect(result.job.company).toBe('BigID');
        expect(result.job.location).toBe('Tel Aviv, Israel');
        expect(axios.get).toHaveBeenCalledTimes(2);
    });

    it('discovers non-obvious Greenhouse board token from HTML embed when domain-stem guess fails', async () => {
        // 1. Stage 1 guessed 'nextinsurance' -> 404
        const err404 = new Error('Not found');
        err404.response = { status: 404 };
        axios.get.mockRejectedValueOnce(err404);
        // 2. Stage 2 HTML reveals actual board token 'nextinsurance66'
        axios.get.mockResolvedValueOnce({
            status: 200,
            data: '<html><head><title>Careers</title></head><body><script src="https://boards.greenhouse.io/embed/job_board/js?for=nextinsurance66"></script></body></html>',
        });
        // 3. Stage 2 retries Greenhouse API with discovered token -> 200!
        axios.get.mockResolvedValueOnce({
            status: 200,
            data: {
                title: 'Graduate Backend Software Engineer',
                company_name: 'ERGO NEXT',
                location: { name: 'Kfar Saba, IL' },
                content: '<p>Build backend financial insurance services using Java, Kotlin, and microservices architecture.</p>',
            },
        });

        const result = await scrapeJobPage('https://www.nextinsurance.com/careers/?gh_jid=7979131003');
        expect(result.source).toBe('ats_api');
        expect(result.job.company).toBe('ERGO NEXT');
        expect(result.job.location).toBe('Kfar Saba, Israel');
    });

    it('uses public Ashby posting API and detects expired Ashby jobs', async () => {
        axios.get.mockResolvedValueOnce({
            status: 200,
            data: {
                organizationName: 'Reindeer',
                jobs: [
                    {
                        id: 'e9d06794-4e37-40fe-9b52-15322350d871',
                        title: 'Frontend & UX Engineer',
                        location: 'Tel Aviv',
                        descriptionPlain: 'Build real-time agentic AI user interfaces with React, TypeScript, and modern design systems.',
                    },
                ],
            },
        });

        const live = await scrapeJobPage(
            'https://jobs.ashbyhq.com/reindeer-ai/e9d06794-4e37-40fe-9b52-15322350d871?utm_source=test'
        );
        expect(live.source).toBe('ats_api');
        expect(live.job.company).toBe('Reindeer');
        expect(live.job.roleTitle).toBe('Frontend & UX Engineer');

        // Expired UUID not in open jobs list
        axios.get.mockResolvedValueOnce({
            status: 200,
            data: {
                jobs: [{ id: 'other-open-id', title: 'Other Role', descriptionPlain: 'Open role' }],
            },
        });
        await expect(
            scrapeJobPage('https://jobs.ashbyhq.com/reindeer-ai/00000000-0000-0000-0000-000000000000')
        ).rejects.toMatchObject({ status: 422, code: 'JOB_EXPIRED' });
    });

    it('uses public Workable v2 API and cleanly flags closed jobs as 422 JOB_EXPIRED', async () => {
        const err404 = new Error('404');
        err404.response = { status: 404 };
        axios.get.mockRejectedValueOnce(err404);

        await expect(
            scrapeJobPage('https://apply.workable.com/rayzone-group/j/9D36B3FC02/')
        ).rejects.toMatchObject({ status: 422, code: 'JOB_EXPIRED' });
        expect(axios.get).toHaveBeenCalledTimes(1);
    });

    it('uses white-label Eightfold PCS API for custom domains like apply.careers.microsoft.com', async () => {
        axios.get.mockResolvedValueOnce({
            status: 200,
            data: {
                name: 'Software Engineering INTERN',
                location: 'Israel, Multiple Locations',
                job_description: '<p>Join Microsoft Specialized Clouds to build cloud infrastructure and AI developer tooling.</p>',
            },
        });

        const result = await scrapeJobPage(
            'https://apply.careers.microsoft.com/careers/job/1970393556957962?domain=microsoft.com'
        );
        expect(result.source).toBe('ats_api');
        expect(result.job.roleTitle).toBe('Software Engineering INTERN');
        expect(result.job.company).toBe('Microsoft');
        expect(result.job.location).toBe('Israel, Multiple Locations');
        expect(axios.get).toHaveBeenCalledTimes(1);
    });

    it('deduplicates negative cache across tracking query params (e.g. ?trk= / ?utm_source=)', async () => {
        axios.get.mockResolvedValueOnce({
            status: 200,
            data: '<html><head><title>Robot Challenge Screen</title></head><body>Requires cookies to be enabled</body></html>',
        });
        axios.get.mockResolvedValueOnce({
            status: 200,
            data: { data: { title: 'Robot Challenge Screen', content: 'Checking the site connection security' } },
        });

        await expect(
            scrapeJobPage('https://play-perfect.com/careers/co/tel-aviv/61.773/backend-developer/all/?utm_source=linkedin')
        ).rejects.toMatchObject({ status: 422, code: 'SITE_NOT_FETCHABLE' });
        expect(axios.get).toHaveBeenCalledTimes(2);

        await expect(
            scrapeJobPage('https://play-perfect.com/careers/co/tel-aviv/61.773/backend-developer/all/?trk=abc123')
        ).rejects.toMatchObject({ status: 422, code: 'SITE_NOT_FETCHABLE', fromNegativeCache: true });
        expect(axios.get).toHaveBeenCalledTimes(2);
    });

    it('parses LinkedIn, em-dash, and Hebrew titles without misclassifying Job IDs or seniority as company/location', () => {
        expect(
            parseRoleAndCompanyFromTitle('Plus500™ hiring Web Software Engineer in Tel Aviv-Yafo, Tel Aviv District, Israel | LinkedIn')
        ).toEqual({
            company: 'Plus500™',
            roleTitle: 'Web Software Engineer',
            location: 'Tel Aviv-Yafo, Tel Aviv District, Israel',
        });

        expect(
            parseRoleAndCompanyFromTitle('Web Software Engineer - Plus500™ — Tel Aviv-Yafo, Tel Aviv District, Israel | LinkedIn')
        ).toEqual({
            company: 'Plus500™',
            roleTitle: 'Web Software Engineer',
            location: 'Tel Aviv-Yafo, Tel Aviv District, Israel',
        });

        expect(
            parseRoleAndCompanyFromTitle("Junior Software Engineer לחברת הייטק | GotFriends | מס' משרה: 132910")
        ).toEqual({
            roleTitle: 'Junior Software Engineer לחברת הייטק',
            company: 'GotFriends',
            location: '',
        });

        expect(
            parseRoleAndCompanyFromTitle('מפתח/ת תוכנה Junior – רמה א׳ - משרה 4821, מספר משרה: 4821')
        ).toEqual({
            roleTitle: 'מפתח/ת תוכנה Junior - רמה א׳',
            company: '',
            location: '',
        });

        expect(normalizeLocation('locations Tel Aviv, Israel')).toBe('Tel Aviv, Israel');
        expect(normalizeLocation('Petah Tikva, il')).toBe('Petah Tikva, Israel');
        expect(normalizeLocation('משרה 4821, מספר משרה: 4821')).toBe('');
        expect(normalizeLocation('Careers')).toBe('');
    });

    it('cleans LinkedIn Jina fallback markdown even when legal links use markdown link syntax and leading image badges', async () => {
        const linkedInPlus500Md = `Skip to main contentLinkedIn
# Web Software Engineer
#### Plus500™ Tel Aviv-Yafo, Tel Aviv District, Israel
See who Plus500™ has hired for this role
## Sign in to access AI-powered advices
Continue with Google
By clicking Continue to join or sign in, you agree to LinkedIn’s [User Agreement](https://linkedin.com/legal/ua), [Privacy Policy](https://linkedin.com/legal/pp), and [Cookie Policy](https://linkedin.com/legal/cp).

![Image 8](https://media.licdn.com/logo.png)

**Description******What to Expect - The Role****We are looking for a highly motivated Web engineer specializing in creating exceptional user experiences for our users.

You will be responsible for designing architecture, writing correct, robust code, maintaining and improving existing functionality, and shipping new features.

**Compensation And Benefits**Along with competitive pay, as a full-time Plus employee, you are eligible for benefits.

****Where you'll be****
* We offer a hybrid work policy : 3 on-site plus 2 flexible days.

Show more Show less

Referrals increase your chances of interviewing at Plus500™ by 2x
Get notified about new Web Software Engineer jobs in **Tel Aviv-Yafo, Tel Aviv District, Israel**.`;

        // 1. LinkedIn guest fails (e.g. 429) -> falls back cleanly to Jina
        axios.get.mockRejectedValueOnce(new Error('429'));
        axios.get.mockResolvedValueOnce({
            status: 200,
            data: {
                data: {
                    title: 'Web Software Engineer - Plus500™ — Tel Aviv-Yafo, Tel Aviv District, Israel | LinkedIn',
                    content: linkedInPlus500Md,
                },
            },
        });

        const result = await scrapeJobPage('https://www.linkedin.com/jobs/view/4491602910/');
        expect(result.source).toBe('jina');
        expect(result.job.company).toBe('Plus500™');
        expect(result.job.roleTitle).toBe('Web Software Engineer');
        expect(result.job.location).toBe('Tel Aviv-Yafo, Tel Aviv District, Israel');
        expect(result.job.description).toContain('What to Expect - The Role');
        expect(result.job.description).not.toContain('![Image');
        expect(result.job.description).not.toContain('Continue with Google');
        expect(result.job.description).not.toContain('Cookie Policy');
        expect(result.job.description).not.toContain('Show more Show less');
        expect(result.job.description).not.toContain('****');
    });

    it('extracts clean company, role, location, and description from LinkedIn Thinkz/Spora Jina fallback with job poster block', async () => {
        const linkedInThinkzMd = `# Junior Full-Stack Engineer
#### Thinkz Tel Aviv-Yafo, Tel Aviv District, Israel
See who Thinkz has hired for this role
## Sign in to tailor your resume
Continue with Google
By clicking Continue to join or sign in, you agree to LinkedIn’s User Agreement, Privacy Policy, and Cookie Policy.

Direct message the job poster from Thinkz

Ron Vardinon

### Ron Vardinon

Tel Aviv · Hybrid · Full-time · 1–3 years of experience

Spora is hiring a junior full-stack engineer with a backend emphasis, in Tel Aviv, to build the next stage of our platform: new integrations, new product features, and the architecture for a network of connected homes.

**What you'll do**
* Build new integrations and product features end to end.

Show more Show less

Referrals increase your chances of interviewing at Thinkz by 2x`;

        axios.get.mockRejectedValueOnce(new Error('429'));
        axios.get.mockResolvedValueOnce({
            status: 200,
            data: {
                data: {
                    title: 'Junior Full-Stack Engineer - Thinkz — Tel Aviv-Yafo, Tel Aviv District, Israel | LinkedIn',
                    content: linkedInThinkzMd,
                },
            },
        });

        const result = await scrapeJobPage(
            'https://www.linkedin.com/jobs/view/4503079187/?trk=eml-email_jobs_job_application_viewed_01'
        );
        expect(result.source).toBe('jina');
        expect(result.job.company).toBe('Thinkz');
        expect(result.job.roleTitle).toBe('Junior Full-Stack Engineer');
        expect(result.job.location).toBe('Tel Aviv-Yafo, Tel Aviv District, Israel');
        expect(result.job.description).toMatch(/^Tel Aviv · Hybrid · Full-time/);
        expect(result.job.description).not.toContain('Direct message the job poster');
        expect(result.job.description).not.toContain('Ron Vardinon');
    });

    it('cleans Comeet job title prefix, extracts location from header line, fixes bold headings, and strips trailing footer', async () => {
        const comeetCoralogixMd = `# Software Engineer (Coralogix AI) @ Coralogix

## Engineering

Ramat Gan, Israel, IL Senior Full-time

All Jobs

### Description

Coralogix is a modern, full-stack observability platform transforming how businesses process and understand their data. Our unique architecture powers in-stream analytics without reliance on expensive indexing or hot storage.

### Requirements

****Requirements:****

* Minimum of 4 years of experience in software development within a cloud environment
* Strong proficiency in designing and developing scalable, distributed systems

****Cultural Fit****

We're seeking candidates who are hungry, humble, and smart.

Apply for this job

All Jobs

Terms & Policies·Cookies`;

        axios.get.mockResolvedValueOnce({ status: 200, data: '<html><body><div id="root"></div></body></html>' });
        axios.get.mockResolvedValueOnce({
            status: 200,
            data: {
                data: {
                    title: 'Job opportunity: Software Engineer (Coralogix AI) - Coralogix',
                    content: comeetCoralogixMd,
                },
            },
        });

        const result = await scrapeJobPage(
            'https://www.comeet.com/jobs/coralogix/06.004/software-engineer-coralogix-ai/FB.254?coref=source_LinkedIn.1'
        );
        expect(result.source).toBe('jina');
        expect(result.job.roleTitle).toBe('Software Engineer (Coralogix AI)');
        expect(result.job.company).toBe('Coralogix');
        expect(result.job.location).toBe('Ramat Gan, Israel');
        expect(result.job.description).toContain('**Requirements:**');
        expect(result.job.description).toContain('**Cultural Fit**');
        expect(result.job.description).not.toContain('****');
        expect(result.job.description).not.toContain('Apply for this job');
        expect(result.job.description).not.toContain('Terms & Policies');
    });

    it('extracts Workday company & clean location and detects Workday soft-404 expired pages', async () => {
        // Live Workday via Jina (direct HTML returned 429)
        axios.get.mockRejectedValueOnce(new Error('429'));
        axios.get.mockResolvedValueOnce({
            status: 200,
            data: {
                data: {
                    title: 'Software Engineer',
                    content:
                        '# Careers at Genesys\n\nSign In\n\nSoftware Engineer page is loaded\n\n## Software Engineer\n\nlocations Tel Aviv, Israel\n\ntime type Full time\n\nWe are looking for a Software Engineer with strong backend and cloud experience to build scalable microservices, distributed event-driven pipelines, resilient APIs, and AI-powered customer experience features across global cloud regions in collaboration with cross-functional engineering and product teams.\n\nApplicant Privacy Policy',
                },
            },
        });

        const live = await scrapeJobPage(
            'https://genesys.wd1.myworkdayjobs.com/en-US/Genesys/job/Software-Engineer_JR113070-1'
        );
        expect(live.source).toBe('jina');
        expect(live.job.company).toBe('Genesys');
        expect(live.job.location).toBe('Tel Aviv, Israel');
        expect(live.job.description).not.toContain('page is loaded');
        expect(live.job.description).not.toContain('Applicant Privacy Policy');

        // Expired Workday soft-404
        axios.get.mockRejectedValueOnce(new Error('429'));
        axios.get.mockResolvedValueOnce({
            status: 200,
            data: {
                data: {
                    title: 'Careers',
                    content: "# CAREERS AT NVIDIA\n\nThe page you are looking for doesn't exist.\n\nSearch for Jobs",
                },
            },
        });

        await expect(
            scrapeJobPage('https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite/job/Tel-Aviv/SWE_JR2031257')
        ).rejects.toMatchObject({ status: 422, code: 'JOB_EXPIRED' });
    });

    it('rejects Cookiebot / cookie-consent catalog dumps and Hebrew cookie-only shells with 422', async () => {
        const cookieDumpMd = `* Consent
* Details
* About

This website uses cookies

We use cookies to personalise content and ads.

Consent Selection

Essential 25- [x] Essential cookies help make a website usable.

* Cloudflare 1Learn more about this provider**cf.turnstile.u** **Maximum Storage Duration**: Persistent**Type**: HTML Local Storage
* Cookiebot 1Learn more about this provider**CookieConsent** **Maximum Storage Duration**: 1 year**Type**: HTTP Cookie
* Google 3Learn more about this provider**_ga** **Maximum Storage Duration**: 2 years**Type**: HTTP Cookie`;

        axios.get.mockResolvedValueOnce({
            status: 200,
            data: '<html><head><title>AI Builder - Agents & Gateway</title></head><body>This website uses cookies. Consent Selection.</body></html>',
        });
        axios.get.mockResolvedValueOnce({
            status: 200,
            data: {
                data: {
                    title: 'AI Builder - Agents & Gateway',
                    content: cookieDumpMd,
                },
            },
        });

        await expect(
            scrapeJobPage('https://earnix.com/career/21.77f/ai-builder-agents-and-gateway/?Share&coref=1.11.pEA_3E17')
        ).rejects.toMatchObject({ status: 422, code: 'SITE_NOT_FETCHABLE' });
    });

    it('rejects multi-job careers directory pages with a clear 422 listing-page message', async () => {
        const directoryMd = `## Alma Lasers

## About Alma Lasers

Alma is a global innovator of Laser, Light-based, Radiofrequency, Plasma and Ultrasound solutions.

## Current Openings

Location

* [- [x] Princeton, New Jersey (3)](https://www.comeet.com/)
* [- [x] Manhattan, New York (5)](https://www.comeet.com/)
* [- [x] Caesarea (6)](https://www.comeet.com/)

Select all Clear

## R&D

* Electronics Engineer * Caesarea
* Embedded SW Engineer * Caesarea
* Software QA * Caesarea
* V&V Standards compliance Engineer * Caesarea
* Area Business Director * Princeton, New Jersey * Associate * Full-time
* Area Sales Manager - NYC * Manhattan, New York * Senior * Full-time`;

        axios.get.mockResolvedValueOnce({ status: 200, data: '<html><body><div id="root"></div></body></html>' });
        axios.get.mockResolvedValueOnce({
            status: 200,
            data: {
                data: {
                    title: 'Job opportunities - Alma Lasers',
                    content: directoryMd,
                },
            },
        });

        await expect(
            scrapeJobPage('https://www.comeet.com/jobs/almalasers/67.006')
        ).rejects.toThrow(/careers listing page rather than a specific job posting/i);
    });

    it('rejects raw SPA JSON / CSS hydration dumps (e.g. Eightfold) when ATS API is unavailable', async () => {
        // 1. Eightfold ATS API fails -> falls through
        axios.get.mockRejectedValueOnce(new Error('403'));
        // 2. Direct HTML returns SPA shell without JSON-LD
        axios.get.mockResolvedValueOnce({
            status: 200,
            data: '<html><head><title>Careers - PayPal</title></head><body><div id="root"></div></body></html>',
        });
        // 3. Jina returns raw backticked JSON + CSS theme blob
        axios.get.mockResolvedValueOnce({
            status: 200,
            data: {
                data: {
                    title: 'Careers - PayPal',
                    content:
                        '`{"themeOptions": {"customTheme": {"button-primary-background-color": "#2c8cc9"}}, "navbarData": {"css": ".nav-item a { color: #fff !important; } .btn-primary { background-color: #005F98 !important; } .hero-image { height: 500px !important; } .navbar1 { display: flex; margin-top: 10px !important; } .linkholder { font-size: 16px !important; }"}}`\n\nCandidate Login',
                },
            },
        });

        await expect(
            scrapeJobPage('https://paypal.eightfold.ai/careers/job/274923178347?source=JobBoardIndeed-Organic')
        ).rejects.toMatchObject({ status: 422, code: 'SITE_NOT_FETCHABLE' });
    });

    it('strips "| LinkedIn Jobs" suffix from parsed titles and locations', () => {
        expect(
            parseRoleAndCompanyFromTitle(
                'Acme hiring Backend Software Engineer in Tel Aviv-Yafo, Tel Aviv District, Israel | LinkedIn Jobs'
            )
        ).toEqual({
            company: 'Acme',
            roleTitle: 'Backend Software Engineer',
            location: 'Tel Aviv-Yafo, Tel Aviv District, Israel',
        });

        expect(normalizeLocation('Tel Aviv-Yafo, Tel Aviv District, Israel | LinkedIn Jobs')).toBe(
            'Tel Aviv-Yafo, Tel Aviv District, Israel'
        );
        expect(normalizeLocation('Technology, Information and Internet')).toBe('');
    });

    it('rejects LinkedIn company/profile pages with 422 NOT_A_JOB_POSTING', async () => {
        await expect(
            scrapeJobPage(
                'https://www.linkedin.com/company/ifor-fintech/life?lipi=urn%3Ali%3Apage%3Ad_flagship3_nlsearch_srp_jobs'
            )
        ).rejects.toMatchObject({ status: 422, code: 'NOT_A_JOB_POSTING' });
        expect(axios.get).not.toHaveBeenCalled();
    });

    it('strips CookieYes ("We value your privacy" / "Customise Consent Preferences"), Wix nav, and trailing application form/footer', async () => {
        const wixCookieYesMd = `We value your privacy

This website uses information-collection technologies such as cookies, including by third parties, to ensure its proper operation.

OK

Powered by

Customise Consent Preferences

Necessary Always Active

Necessary cookies are required to enable the basic features of this site.

Functional

Functional cookies help perform certain functionalities.

Analytics

Analytical cookies are used to understand how visitors interact with the website.

Performance

Performance cookies are used to understand and analyse the key performance indexes.

Advertisement

Advertisement cookies are used to provide visitors with customised advertisements.

Uncategorised

- [x]

Save My Preferences OK

Powered by

top of page

* Home
* Office life
* Our products
* Social values
* Industry updates
* Open positions

Use tab to navigate through the menu items.

Contact us

# Automation Solution Engineer

# JB-960

We are looking for a hands-on, curious, and product-minded engineer who is passionate about AI and automation and enjoys turning business challenges into practical technology solutions.

## Responsibilities

• Identify business needs and proactively propose AI-powered solutions.
• Design, build, deploy, and maintain AI agents and automated workflows using LLMs and automation platforms.

## Requirements

• At least 1 year of experience in software development, QA Automation, SDET, or Technical Support.
• Hands-on experience in building AI agents or automated workflows.

Join Us

Submit your application

First Name

Last Name

Email

Phone

CV Upload

Upload File

# Thanks for submitting!

Copyright © iFOR Fintech. All rights reserved.

Terms of Use|Privacy Policy

bottom of page`;

        axios.get.mockResolvedValueOnce({
            status: 200,
            data: '<html><head><title>Automation Solution Engineer, JB-960 | iFORFintech</title></head><body><div id="root"></div></body></html>',
        });
        axios.get.mockResolvedValueOnce({
            status: 200,
            data: {
                data: {
                    title: 'Automation Solution Engineer, JB-960 | iFORFintech',
                    content: wixCookieYesMd,
                },
            },
        });

        const result = await scrapeJobPage(
            'https://www.iforfintech.com/open-positions/automation-solution-engineer/jb-960'
        );
        expect(result.source).toBe('jina');
        expect(result.job.company).toBe('iFORFintech');
        expect(result.job.roleTitle).toBe('Automation Solution Engineer, JB-960');
        expect(result.job.location).toBe('');
        expect(result.job.description).toMatch(/^# Automation Solution Engineer/);
        expect(result.job.description).toContain('## Responsibilities');
        expect(result.job.description).toContain('## Requirements');
        expect(result.job.description).not.toContain('We value your privacy');
        expect(result.job.description).not.toContain('Customise Consent Preferences');
        expect(result.job.description).not.toContain('Use tab to navigate');
        expect(result.job.description).not.toContain('Submit your application');
        expect(result.job.description).not.toContain('First Name');
        expect(result.job.description).not.toContain('Copyright © iFOR Fintech');
        expect(result.job.description).not.toContain('bottom of page');
    });

    it('ignores placeholder website-builder titles ("My Framer Site") and detects single-city badge location (Norman AI)', async () => {
        const normanMd = `###### [Home](https://norman-ai.com/)

###### Developers

###### [Join Us](https://norman-ai.com/join-us)

# Full Stack Software Developer

# Full Stack Software Developer

Bnei-Brak

Hybrid

Hybrid

Full-Time

At Norman, we're on a mission to make AI accessible to everyone. We're searching for talented full-stack developers who share our vision and are eager to build innovative solutions that change the way the world interacts with AI.

Your Technical Toolbox:

Experience developing servers in a microservice architecture.

Skilled in deploying code in containers and working with orchestration frameworks (Kubernetes, EKS).`;

        axios.get.mockResolvedValueOnce({
            status: 200,
            data: '<html><head><title>Full Stack Software Developer - My Framer Site</title></head><body><div id="main"></div></body></html>',
        });
        axios.get.mockResolvedValueOnce({
            status: 200,
            data: {
                data: {
                    title: 'Full Stack Software Developer - My Framer Site',
                    content: normanMd,
                },
            },
        });

        const result = await scrapeJobPage('https://norman-ai.com/join-us/full-stack-software-developer');
        expect(result.source).toBe('jina');
        expect(result.job.roleTitle).toBe('Full Stack Software Developer');
        expect(result.job.company).toBe('Norman');
        expect(result.job.location).toBe('Bnei-Brak');
        expect(result.job.description).toContain('At Norman');
    });

    it('extracts company, role, location, and clean description from HiBob SPA pages (including X-No-Cache retry on empty cached snapshot)', async () => {
        const hibobMd = `[![Image 1: Company logo](https://media-process.hibob.com/logo.png)](https://sapiens.com/)

[Careers Homepage](https://sapiens.careers.hibob.com/)[Current Openings](https://sapiens.careers.hibob.com/)

 Back Developer - eMerge

Hybrid · Israel

[Overview](https://sapiens.careers.hibob.com/)

[Application](https://sapiens.careers.hibob.com/)

About this job

 Apply  Share job 

Employment type

Employee

 Job description 

Location: Holon
Working Model: Our flexible work arrangement combines both remote and in-office work, optimizing flexibility and productivity.
Job Description:
Development of complex information systems in eMerge.
Learning and expertise in SQL and with unique internal technology.

Requirements:

* Computer Science graduate – Must
* SQL at a high level - Must
* Ability to work both within a team and independently.

About Sapiens:
Sapiens International Corporation (NASDAQ and TASE: SPNS) is a global leader in intelligent insurance software solutions.`;

        // Stage 2: Angular SPA shell with generic title "Careers"
        axios.get.mockResolvedValueOnce({
            status: 200,
            data: '<html><head><title>Careers</title></head><body><careers-app-root></careers-app-root></body></html>',
        });
        // Stage 3a: Jina returns empty cached snapshot with warning
        axios.get.mockResolvedValueOnce({
            status: 200,
            data: {
                data: {
                    title: 'Careers',
                    content: '',
                    warning: 'This is a cached snapshot of the original page, consider retry with caching opt-out.',
                },
            },
        });
        // Stage 3b: Jina retry with X-No-Cache returns full rendered markdown
        axios.get.mockResolvedValueOnce({
            status: 200,
            data: {
                data: {
                    title: 'Careers',
                    content: hibobMd,
                },
            },
        });

        const result = await scrapeJobPage('https://sapiens.careers.hibob.com/jobs/6066db3e-a766-4cdf-8a90-dde18b191ebf');
        expect(result.source).toBe('jina');
        expect(result.job.company).toBe('Sapiens');
        expect(result.job.roleTitle).toBe('Developer - eMerge');
        expect(result.job.location).toBe('Holon');
        expect(result.job.description).toContain('Developer - eMerge');
        expect(result.job.description).toContain('Location: Holon');
        expect(result.job.description).toContain('Computer Science graduate');
        expect(result.job.description).not.toContain('Careers Homepage');
        expect(result.job.description).not.toContain('Current Openings');
        expect(result.job.description).not.toContain('Back Developer');
        expect(result.job.description).not.toContain('Apply Share job');
        expect(result.job.description).not.toMatch(/^Overview$/m);
        expect(result.job.description).not.toMatch(/^Application$/m);
        expect(axios.get).toHaveBeenCalledTimes(3);
        expect(axios.get.mock.calls[2][1].headers['X-No-Cache']).toBe('true');
    });

    it('preserves "Back End Developer" role titles without stripping the leading "Back"', async () => {
        axios.get.mockResolvedValueOnce({
            status: 200,
            data: '<html><head><title>Careers</title></head><body><div id="root"></div></body></html>',
        });
        axios.get.mockResolvedValueOnce({
            status: 200,
            data: {
                data: {
                    title: 'Careers',
                    content:
                        'Back End Developer\n\nHybrid · Israel\n\nWe are looking for a Back End Developer to build distributed microservices, PostgreSQL data pipelines, and cloud APIs with Node.js and TypeScript.',
                },
            },
        });

        const result = await scrapeJobPage('https://acme.careers.hibob.com/jobs/11111111-2222-3333-4444-555555555555');
        expect(result.job.company).toBe('Acme');
        expect(result.job.roleTitle).toBe('Back End Developer');
        expect(result.job.location).toBe('Israel');
    });
});
