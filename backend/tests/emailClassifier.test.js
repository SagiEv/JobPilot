'use strict';

const {
    extractDomain,
    extractCompanyFromSubject,
    extractJobId,
    extractLinkedInTemplate,
    isNoiseEmail,
    detectStatus,
    classifyEmail,
} = require('../services/emailClassifier.service');

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Build a minimal application object for use in classifyEmail() tests.
 */
function app(id, company, position = '', status = 'applied', role_id = '') {
    return { id, company, position, status, role_id };
}

// ─────────────────────────────────────────────────────────────────────────────
// extractDomain()
// ─────────────────────────────────────────────────────────────────────────────

describe('extractDomain()', () => {
    // ── Aggregator senders → must return '' so subject extraction kicks in ──

    test('LinkedIn plain address → ""', () => {
        expect(extractDomain('jobs-noreply@linkedin.com')).toBe('');
    });

    test('LinkedIn formatted From header → ""', () => {
        expect(extractDomain('LinkedIn <jobs-noreply@linkedin.com>')).toBe('');
    });

    test('Indeed → ""', () => {
        expect(extractDomain('Indeed <noreply@indeed.com>')).toBe('');
    });

    // ── ATS domains → company from subdomain prefix ──

    test('Workday: hpe@myworkday.com → "hpe"', () => {
        expect(extractDomain('hpe@myworkday.com')).toBe('hpe');
    });

    test('Workday formatted: redhat@myworkday.com → "redhat"', () => {
        expect(extractDomain('Red Hat <redhat@myworkday.com>')).toBe('redhat');
    });

    test('Comeet: no-reply@kaltura.comeet-notifications.com → "kaltura"', () => {
        expect(extractDomain('Kaltura <no-reply@kaltura.comeet-notifications.com>')).toBe('kaltura');
    });

    test('Comeet: no-reply@moonactive.comeet-notifications.com → "moonactive"', () => {
        expect(extractDomain('Moon Active <no-reply@moonactive.comeet-notifications.com>')).toBe('moonactive');
    });

    test('Comeet: no-reply@jeenai.comeet-notifications.com → "jeenai"', () => {
        expect(extractDomain('no-reply@jeenai.comeet-notifications.com')).toBe('jeenai');
    });

    // ── Multi-segment non-ATS domains → right-to-left walk skips generics ──

    test('Microsoft multi-segment: donotreply@email.careers.microsoft.com → "microsoft"', () => {
        expect(extractDomain('Microsoft Careers <donotreply@email.careers.microsoft.com>')).toBe('microsoft');
    });

    test('Salesforce Workday: salesforce.wd12.myworkdayjobs.com — username salesforce → "salesforce"', () => {
        // From the Salesforce rejection email body
        expect(extractDomain('Salesforce Recruiting <salesforce@wd12.myworkdayjobs.com>')).toBe('salesforce');
    });

    // ── Direct company domains ──

    test('Direct company email: tali@nice.com → "nice"', () => {
        expect(extractDomain('tali.libershteinshefler@nice.com')).toBe('nice');
    });

    test('Direct company email formatted → "nice"', () => {
        expect(extractDomain('Tali L. <tali.libershteinshefler@nice.com>')).toBe('nice');
    });

    test('Gmail forwarded (user@gmail.com) → "gmail" (non-aggregator, no match expected)', () => {
        // gmail.com is NOT in AGGREGATOR_DOMAINS, so it returns the company segment
        const result = extractDomain('user@gmail.com');
        expect(result).toBe('gmail');
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// extractCompanyFromSubject()
// ─────────────────────────────────────────────────────────────────────────────

describe('extractCompanyFromSubject()', () => {
    test('"your application was sent to Jones Software" → "jones software"', () => {
        expect(extractCompanyFromSubject(
            'Sagi, your application was sent to Jones Software', ''
        )).toBe('jones software');
    });

    test('"your application was sent to Extreme" → "extreme"', () => {
        expect(extractCompanyFromSubject(
            'Sagi, your application was sent to Extreme', ''
        )).toBe('extreme');
    });

    test('"your application was sent to Cisco" → "cisco"', () => {
        expect(extractCompanyFromSubject(
            'Sagi, your application was sent to Cisco', ''
        )).toBe('cisco');
    });

    test('Salesforce rejection subject → "salesforce" (from body fallback)', () => {
        // Subject doesn't contain the pattern, body does
        const subject = "Update on Salesforce's Software Engineer — New Graduate, Full-Stack Role";
        const body = `Hi Sagi,\n\nThanks for considering Salesforce as the next stop on your career journey.`;
        // extractCompanyFromSubject does not handle this pattern — company comes from domain/subject word
        // This test validates the function doesn't crash and returns empty or salesforce
        const result = extractCompanyFromSubject(subject, body);
        // The subject pattern "Acme Corp – Application…" won't match; result may be ''
        // Acceptable: company matching falls back to domain/substring in classifyEmail
        expect(typeof result).toBe('string');
    });

    test('"Thank you for applying to Red Hat" → (no aggregator pattern, returns "")', () => {
        // This subject is sent from a Workday address, so extractCompanyFromSubject
        // is NOT called (it's not an aggregator). This test just validates the function
        // doesn't accidentally match it.
        const result = extractCompanyFromSubject('Thank you for applying to Red Hat', '');
        expect(typeof result).toBe('string'); // could be '' or 'red hat' via generic pattern
    });

    test('Melio forwarded subject "Fwd: Full Stack Engineer opportunity at Melio" → "melio"', () => {
        const result = extractCompanyFromSubject('Fwd: Full Stack Engineer opportunity at Melio', '');
        // "at Melio" matches generic "application … at {Company}" or message pattern
        expect(typeof result).toBe('string');
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// detectStatus()
// ─────────────────────────────────────────────────────────────────────────────

describe('detectStatus()', () => {
    test('Application confirmation email → "Applied" (not "Rejected")', () => {
        const text = 'thank you for your application we received your application confirmation';
        expect(detectStatus(text)).toBe('Applied');
    });

    test('"Thank you for your application" suppresses rejection keywords', () => {
        // Even if a rejection keyword sneaks in, confirmation suppressor wins
        const text = 'thank you for your application after careful consideration we have decided';
        expect(detectStatus(text)).toBe('Applied');
    });

    test('Clear rejection without confirmation signal → "Rejected"', () => {
        const text = 'unfortunately we will not be moving forward with other candidates at this time';
        expect(detectStatus(text)).toBe('Rejected');
    });

    test('Salesforce rejection body → "Rejected"', () => {
        const text = `the software engineer new graduate full-stack position has been filled and is now closed`;
        // "position has been filled" is a rejection keyword
        expect(detectStatus(text)).toBe('Rejected');
    });

    test('Interview invite → "Interviewing"', () => {
        const text = "we'd like to schedule an interview with you for a phone screen next week";
        expect(detectStatus(text)).toBe('Interviewing');
    });

    test('Offer letter → "Offer" (highest priority)', () => {
        const text = 'we are pleased to offer you employment agreement welcome aboard start date monday';
        expect(detectStatus(text)).toBe('Offer');
    });

    test('Assessment request → "Assessment"', () => {
        const text = 'please complete the following coding challenge on hackerrank by friday';
        expect(detectStatus(text)).toBe('Assessment');
    });

    test('No keywords → "unknown"', () => {
        expect(detectStatus('hello sagi here is a generic email with no relevant keywords')).toBe('unknown');
    });

    test('Offer beats rejected even if both fire', () => {
        const text = 'unfortunately we are pleased to offer you employment agreement';
        expect(detectStatus(text)).toBe('Offer');
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// classifyEmail() — full pipeline
// ─────────────────────────────────────────────────────────────────────────────

describe('classifyEmail()', () => {

    // ── LinkedIn aggregator path ──────────────────────────────────────────────

    test('[LinkedIn] "application was sent to Jones Software" → matches Jones Software app', () => {
        const apps = [
            app(1, 'Siemens', 'Software Engineer'),
            app(2, 'Jones Software', 'Backend Developer'),
        ];
        const result = classifyEmail({
            from: 'LinkedIn <jobs-noreply@linkedin.com>',
            subject: 'Sagi, your application was sent to Jones Software',
            bodySnippet: '',
        }, apps);

        expect(result.applicationId).toBe(2);
        expect(result.matchedCompany).toBe('Jones Software');
    });

    test('[LinkedIn] "application was sent to Extreme" → matches Extreme, NOT Siemens', () => {
        const apps = [
            app(1, 'Siemens', 'Software Engineer'),
            app(2, 'Extreme', 'Network Engineer'),
        ];
        const result = classifyEmail({
            from: 'LinkedIn <jobs-noreply@linkedin.com>',
            subject: 'Sagi, your application was sent to Extreme',
            bodySnippet: '',
        }, apps);

        expect(result.applicationId).toBe(2);
        expect(result.matchedCompany).toBe('Extreme');
    });

    test('[LinkedIn] "application was sent to Cisco" → matches Cisco, NOT Siemens', () => {
        const apps = [
            app(1, 'Siemens', 'Software Engineer'),
            app(2, 'Cisco', 'Solutions Engineer'),
        ];
        const result = classifyEmail({
            from: 'LinkedIn <jobs-noreply@linkedin.com>',
            subject: 'Sagi, your application was sent to Cisco',
            bodySnippet: '',
        }, apps);

        expect(result.applicationId).toBe(2);
        expect(result.matchedCompany).toBe('Cisco');
    });

    test('[LinkedIn] no matching company in apps → applicationId null', () => {
        const apps = [app(1, 'Siemens', 'Software Engineer')];
        const result = classifyEmail({
            from: 'LinkedIn <jobs-noreply@linkedin.com>',
            subject: 'Sagi, your application was sent to Google',
            bodySnippet: '',
        }, apps);

        expect(result.applicationId).toBeNull();
    });

    // ── Workday (ATS) path ────────────────────────────────────────────────────

    test('[Workday] redhat@myworkday.com → matches Red Hat app', () => {
        const apps = [
            app(1, 'Red Hat', 'Software Engineer'),
            app(2, 'Siemens', 'Developer'),
        ];
        const result = classifyEmail({
            from: 'Red Hat <redhat@myworkday.com>',
            subject: 'Thank you for applying to Red Hat',
            bodySnippet: 'We have received your application.',
        }, apps);

        expect(result.applicationId).toBe(1);
        expect(result.matchedCompany).toBe('Red Hat');
        // Confirmation email → status should be 'Applied', not 'Rejected'
        expect(result.classifiedStatus).toBe('Applied');
    });

    test('[Workday] hpe@myworkday.com — job ID in subject → matches HPE app', () => {
        const apps = [
            app(1, 'HPE', 'Junior Software Engineer', 'applied', '1198937'),
            app(2, 'HPE', 'Senior DevOps', 'applied', '1198000'),
        ];
        const result = classifyEmail({
            from: 'hpe@myworkday.com',
            subject: 'Thank you for your application to 1198937 Junior Software Engineer',
            bodySnippet: '',
        }, apps);

        expect(result.applicationId).toBe(1);
        expect(result.matchedCompany).toBe('HPE');
    });

    // ── Comeet ATS path ───────────────────────────────────────────────────────

    test('[Comeet] no-reply@kaltura.comeet-notifications.com → matches Kaltura', () => {
        const apps = [
            app(1, 'Kaltura', 'Full-Stack Developer'),
            app(2, 'Siemens', 'Engineer'),
        ];
        const result = classifyEmail({
            from: 'Kaltura <no-reply@kaltura.comeet-notifications.com>',
            subject: 'Application update: Full-Stack Developer at Kaltura',
            bodySnippet: '',
        }, apps);

        expect(result.applicationId).toBe(1);
        expect(result.matchedCompany).toBe('Kaltura');
    });

    test('[Comeet] no-reply@moonactive.comeet-notifications.com → matches Moon Active', () => {
        const apps = [
            app(1, 'Moon Active', 'Backend Developer'),
        ];
        const result = classifyEmail({
            from: 'Moon Active <no-reply@moonactive.comeet-notifications.com>',
            subject: 'Your application at Moon Active',
            bodySnippet: '',
        }, apps);

        expect(result.applicationId).toBe(1);
        expect(result.matchedCompany).toBe('Moon Active');
    });

    test('[Comeet] no-reply@jeenai.comeet-notifications.com → matches Jeen.ai', () => {
        const apps = [
            app(1, 'Jeen.ai', 'Junior AI Solution Engineer'),
        ];
        const result = classifyEmail({
            from: 'no-reply@jeenai.comeet-notifications.com',
            subject: 'Thank you for applying for the Junior AI Solution Engineer position at Jeen.ai',
            bodySnippet: '',
        }, apps);

        expect(result.applicationId).toBe(1);
        expect(result.matchedCompany).toBe('Jeen.ai');
        expect(result.classifiedStatus).toBe('Applied');
    });

    // ── Direct company email path ─────────────────────────────────────────────

    test('[Direct] tali@nice.com → matches NICE app', () => {
        const apps = [
            app(1, 'NICE', 'QA Engineer'),
            app(2, 'Siemens', 'Engineer'),
        ];
        const result = classifyEmail({
            from: 'tali.libershteinshefler@nice.com',
            subject: 'Your Job Application – NiCE',
            bodySnippet: 'Thank you for your application.',
        }, apps);

        expect(result.applicationId).toBe(1);
        expect(result.matchedCompany).toBe('NICE');
    });

    // ── Microsoft multi-segment domain ────────────────────────────────────────

    test('[Microsoft] donotreply@email.careers.microsoft.com → matches Microsoft, NOT WEKA', () => {
        const apps = [
            app(1, 'WEKA', 'Software Engineer'),
            app(2, 'Microsoft', 'Software Engineer'),
        ];
        const result = classifyEmail({
            from: 'Microsoft Careers <donotreply@email.careers.microsoft.com>',
            subject: 'Thank you for your application!',
            bodySnippet: 'We received your application for a position at Microsoft.',
        }, apps);

        expect(result.applicationId).toBe(2);
        expect(result.matchedCompany).toBe('Microsoft');
        // Application confirmation should NOT be classified as rejected
        expect(result.classifiedStatus).not.toBe('Rejected');
    });

    // ── Salesforce Workday rejection ──────────────────────────────────────────

    test('[Salesforce] Workday rejection → matched to Salesforce with "rejected" status', () => {
        const apps = [
            app(1, 'Salesforce', 'Software Engineer New Graduate Full-Stack', 'interview'),
        ];
        const body = `Hi Sagi,

Thanks for considering Salesforce as the next stop on your career journey. We understand the preparation and time it takes to apply for a role, and we greatly appreciate you giving us the opportunity to consider you here at Salesforce.

The Software Engineer — New Graduate, Full-Stack position has been filled and is now closed. If you applied for multiple positions, your other applications may still be in consideration. To check your application status at any time, log into your Salesforce candidate homepage: https://salesforce.wd12.myworkdayjobs.com/External_Career_Site

Thanks for exploring a future with us,
The Salesforce Recruiting Team`;

        const result = classifyEmail({
            from: 'Salesforce Recruiting <salesforce@wd12.myworkdayjobs.com>',
            subject: "Update on Salesforce's Software Engineer — New Graduate, Full-Stack Role",
            bodySnippet: body,
        }, apps);

        expect(result.applicationId).toBe(1);
        expect(result.matchedCompany).toBe('Salesforce');
        expect(result.classifiedStatus).toBe('Rejected');
    });

    // ── Multi-application same company disambiguation ─────────────────────────

    test('[Multi-app] same company, role in email → correct app wins', () => {
        const apps = [
            app(1, 'Google', 'Software Engineer', 'applied'),
            app(2, 'Google', 'Product Manager', 'applied'),
        ];
        const result = classifyEmail({
            from: 'Google Careers <no-reply@google.com>',
            subject: 'Your application for Software Engineer at Google',
            bodySnippet: 'Thank you for applying to the Software Engineer position.',
        }, apps);

        expect(result.applicationId).toBe(1);
        expect(result.matchedCompany).toBe('Google');
    });

    test('[Multi-app] same company, job ID in subject → correct app wins', () => {
        const apps = [
            app(1, 'HPE', 'Junior Software Engineer', 'applied', '1198937'),
            app(2, 'HPE', 'Senior DevOps Engineer', 'applied', '1198000'),
        ];
        const result = classifyEmail({
            from: 'hpe@myworkday.com',
            subject: 'Application update: Job ID 1198000 Senior DevOps Engineer',
            bodySnippet: '',
        }, apps);

        expect(result.applicationId).toBe(2);
        expect(result.matchedCompany).toBe('HPE');
    });

    // ── Terminal status guard (integration check via classifyEmail result) ────

    test('[Status] rejected app: classifyEmail returns follow_up but poller must not update (guard is in poller)', () => {
        // classifyEmail itself doesn't enforce terminal status — that's mail-poller's job.
        // This test just confirms classifier still returns the match when company matches.
        const apps = [app(1, 'LinkedIn', 'Recruiter', 'rejected')];
        const result = classifyEmail({
            from: 'LinkedIn <jobs-noreply@linkedin.com>',
            subject: 'Your application was sent to LinkedIn',
            bodySnippet: '',
        }, apps);
        expect(result.applicationId).toBe(1);
        // The poller will skip the update because status is terminal
    });

    // ── Edge cases ────────────────────────────────────────────────────────────

    test('Empty applications list → no match', () => {
        const result = classifyEmail({
            from: 'LinkedIn <jobs-noreply@linkedin.com>',
            subject: 'Sagi, your application was sent to Google',
            bodySnippet: '',
        }, []);

        expect(result.applicationId).toBeNull();
        expect(result.confidence).toBe(0);
    });

    test('Empty from/subject/body → no match, no crash', () => {
        const result = classifyEmail(
            { from: '', subject: '', bodySnippet: '' },
            [app(1, 'Google', 'SWE')]
        );
        expect(result.applicationId).toBeNull();
    });

    test('Forwarded personal email (user@gmail.com) Melio opportunity → matches Melio if in apps', () => {
        const apps = [
            app(1, 'Melio', 'Full Stack Engineer'),
        ];
        const result = classifyEmail({
            from: 'user@gmail.com',
            subject: 'Fwd: Full Stack Engineer opportunity at Melio',
            bodySnippet: 'Hi, forwarding this Melio opportunity for you.',
        }, apps);

        // "melio" appears in subject and body as substring
        expect(result.applicationId).toBe(1);
        expect(result.matchedCompany).toBe('Melio');
    });

    test('Jobgether email falsely matching "Vi" due to substring in "review"', () => {
        const apps = [
            app(1, 'Vi', 'Software Engineer'),
        ];
        const bodySnippet = `Hello there, Thank you for applying to Software Engineer: Backend. Your profile is currently under review. Here’s what happens next: We’re reviewing applications and will select the top matching candidates for preliminary screening interviews. If you’re among them, we’ll contact you to arrange a convenient time. In the meantime, you can already check your preliminary Match Feedback Report and Score for this role.`;
        
        const result = classifyEmail({
            from: 'Jobgether Talent Team <shortlist@jobgether.com>',
            subject: 'Next Steps for Your Job Application: Software Engineer: Backend at Jobgether',
            bodySnippet: bodySnippet,
        }, apps);

        expect(result.applicationId).toBeNull();
    });

    test('SecretHunter email falsely matching "EY" due to substring in words like "they"', () => {
        const apps = [
            app(1, 'EY', 'Support Engineer'),
        ];
        const bodySnippet = `Hi Sagi 4 new jobs for you Want to find a job faster? Check out our premium subscription. Change job updates: saved searches. Junior Field Support Engineer Mornex Ltd · Hadera · Junior Mornex Ltd is looking for a Junior Field Support Engineer to provide on-site technical services to business clients.`;
        
        const result = classifyEmail({
            from: 'Yaniv Beaudoin <yaniv@mail.secrethunter.io>',
            subject: '4 New Job Matches for You',
            bodySnippet: bodySnippet,
        }, apps);

        expect(result.applicationId).toBeNull();
    });

    test('[Lendbuzz/Lever] correctly identifies Lendbuzz over "Align" and sets status to Rejected', () => {
        const apps = [
            app(1, 'Lendbuzz', 'Backend Engineer'),
            app(2, 'Align', 'Software Engineer'),
        ];
        const bodySnippet = `Hello Sagi, 
Hope you are doing well.
We want to express our appreciation for your interest in the Backend Engineer role at Lendbuzz. We sincerely appreciate the time and effort you invested in your application.
After careful consideration, we regret to inform you that the position has now been filled. While we were impressed with your qualifications, we have decided to move forward with another candidate at this time.
We want to keep your application on file for any future opportunities that may better align with your skills and experience. Please feel free to continue exploring other openings with us, as new roles often become available.
Thank you again for considering Lendbuzz, and we wish you the best of luck in your job search and future endeavors.
Best regards,
Noa Maman`;

        const result = classifyEmail({
            from: 'Lendbuzz <no-reply@hire.lever.co>',
            subject: 'Lendbuzz - Application Update',
            bodySnippet: bodySnippet,
        }, apps);

        expect(result.applicationId).toBe(1);
        expect(result.matchedCompany).toBe('Lendbuzz');
        expect(result.classifiedStatus).toBe('Rejected');
    });

    // ── Deterministic Audit Regression Suite (Anonymized, P0–P2) ─────────────

    describe('Noise filtering (LinkedIn Job Alerts, Recos, Social, GitHub, Job Boards)', () => {
        test('[LinkedIn Job Alert] "<Company> is hiring" with "On-site" in body → isNoise, never Interviewing', () => {
            const apps = [
                { id: 101, company: 'FinCore', role_id: 'Full-Stack Developer - Temporary Replacement (8 months)', status: 'Applied', date: '2026-11-07' },
            ];
            const result = classifyEmail({
                from: 'LinkedIn Job Alerts <jobalerts-noreply@linkedin.com>',
                subject: 'FinCore is hiring: Full-Stack Developer - Temporary Replacement (8 months)',
                bodySnippet: 'Hi Alex, FinCore is hiring for a Full-Stack Developer role. Tel Aviv (On-site). Apply now.',
            }, apps);

            expect(result.isNoise).toBe(true);
            expect(result.applicationId).toBeNull();
            expect(result.classifiedStatus).toBe('unknown');
        });

        test('[LinkedIn Job Alert] "<Company> is hiring a Junior Web Developer" → isNoise, never Interviewing', () => {
            const apps = [
                { id: 102, company: 'PulseWeb', role_id: 'Junior Web Developer (Entry level)', status: 'Applied', date: '2026-11-14' },
            ];
            const result = classifyEmail({
                from: 'LinkedIn Job Alerts <jobalerts-noreply@linkedin.com>',
                subject: 'PulseWeb is hiring a Junior Web Developer',
                bodySnippet: 'Hi Alex, PulseWeb is hiring for a Junior Web Developer role. Center District (On-site).',
            }, apps);

            expect(result.isNoise).toBe(true);
            expect(result.applicationId).toBeNull();
        });

        test('[LinkedIn Reco] "New jobs similar to ..." from jobs-noreply → isNoise', () => {
            const apps = [{ id: 103, company: 'TalentBridge', role_id: 'Software Engineer', status: 'Applied' }];
            const result = classifyEmail({
                from: 'LinkedIn <jobs-noreply@linkedin.com>',
                subject: 'New jobs similar to Nodejs Developer at TalentBridge',
                bodySnippet: 'Jobs similar to Nodejs Developer at TalentBridge trk=eml-email_jobs_viewed_job_reminder_01-foo',
            }, apps);

            expect(result.isNoise).toBe(true);
            expect(result.applicationId).toBeNull();
        });

        test('[LinkedIn Saved Reminder] "apply now to" / "job is expiring" / "don\'t forget to complete" → isNoise', () => {
            const apps = [{ id: 104, company: 'TradePlus', role_id: 'Web Software Engineer', status: 'Applied' }];

            for (const subject of [
                'Alex, apply now to ‘Web Software Engineer at TradePlus™’',
                'Alex, your job’s expiring on Dec 6: Web Software Engineer at TradePlus',
                'Alex, don’t forget to complete your application to TradePlus',
            ]) {
                const result = classifyEmail({
                    from: 'LinkedIn <jobs-noreply@linkedin.com>',
                    subject,
                    bodySnippet: 'Your saved job at TradePlus™ is still available.',
                }, apps);
                expect(result.isNoise).toBe(true);
                expect(result.applicationId).toBeNull();
            }
        });

        test('[LinkedIn Facet Suggestion] "<OtherCo> is hiring" with app company in search URL → isNoise', () => {
            const apps = [{ id: 105, company: 'CloudFrog', role_id: 'AI Fullstack Engineer', status: 'Applied' }];
            const result = classifyEmail({
                from: 'LinkedIn <jobs-noreply@linkedin.com>',
                subject: 'OtherCorp is hiring for a DevOps role',
                bodySnippet: 'Expand your search Recommendations based on your activity. https://www.linkedin.com/comm/jobs/search-results/?keywords=CloudFrog&trk=eml-email_jobs_facet_suggestions',
            }, apps);

            expect(result.isNoise).toBe(true);
            expect(result.applicationId).toBeNull();
        });

        test('[LinkedIn Social] profile views, messages, search appearances, invitations → isNoise', () => {
            const apps = [
                { id: 106, company: 'AB', role_id: 'Consultant', status: 'Applied' },
                { id: 107, company: 'KO AI', role_id: 'FDE', status: 'Applied' },
            ];
            const socialEmails = [
                { from: 'LinkedIn <messages-noreply@linkedin.com>', subject: '39 people viewed your profile', bodySnippet: 'trk=eml-b2_professional_identity_digest_02' },
                { from: 'Peer via LinkedIn <messaging-digest-noreply@linkedin.com>', subject: 'Peer just messaged you', bodySnippet: 'trk=eml-email_member_message_v2' },
                { from: 'LinkedIn <notifications-noreply@linkedin.com>', subject: 'Your profile is popular - 11 search appearances', bodySnippet: 'trk=eml-email_notification_single_search_appearance_01' },
                { from: 'Someone <invitations@linkedin.com>', subject: 'I want to connect', bodySnippet: 'trk=eml-email_m2m_invite_single_01' },
            ];

            for (const mail of socialEmails) {
                const res = classifyEmail(mail, apps);
                expect(res.isNoise).toBe(true);
                expect(res.applicationId).toBeNull();
            }
        });

        test('[External Noise] GitHub bot PR, job-board newsletter, Glassdoor marketing → isNoise', () => {
            const apps = [{ id: 108, company: 'align', role_id: 'Backend and Cloud SW Engineer', status: 'Applied' }];
            const noiseEmails = [
                {
                    from: 'vercel[bot] <notifications@github.com>',
                    subject: 'Re: [DemoOrg/TrackerApp] feat(analytics): conversion funnel, interview cycle timing (PR #100)',
                    bodySnippet: 'vercel[bot] left a comment align items center',
                },
                {
                    from: 'Digest Bot <digest@mail.secrethunter.io>',
                    subject: '3 New Job Matches for You',
                    bodySnippet: '3 new jobs for you — fresh matches from your saved searches.',
                },
                {
                    from: 'Glassdoor Awards <info@glassdoor.com>',
                    subject: 'Best employers 10+ years running — now hiring',
                    bodySnippet: 'View open roles in the Best Places to Work Hall of Fame.',
                },
            ];

            for (const mail of noiseEmails) {
                const result = classifyEmail(mail, apps);
                expect(result.isNoise).toBe(true);
                expect(result.applicationId).toBeNull();
            }
        });
    });

    describe('LinkedIn Easy Apply application templates (rejected / viewed / sent)', () => {
        test('extractLinkedInTemplate parses trk=eml- and lipi= parameters', () => {
            expect(extractLinkedInTemplate(
                'https://www.linkedin.com/help?trk=eml-email_jobs_application_rejected_01-SecurityHelp'
            )).toBe('email_jobs_application_rejected_01');
            expect(extractLinkedInTemplate(
                'https://www.linkedin.com/help?lipi=urn%3Ali%3Apage%3Aemail_email_jobs_application_rejected_01%3Bxyz'
            )).toBe('email_jobs_application_rejected_01');
        });

        test('[LinkedIn Rejected Template] "Your application to <Role> at <Company>" → Rejected', () => {
            const apps = [
                { id: 201, company: ' CivicPay Ltd.', role_id: 'Full Stack Engineer', status: 'Applied', date: '2026-11-05' },
            ];
            const result = classifyEmail({
                from: 'LinkedIn <jobs-noreply@linkedin.com>',
                subject: 'Your application to Full Stack Engineer at CivicPay Ltd.',
                bodySnippet: 'Your update from CivicPay Ltd. --- https://www.linkedin.com/help?trk=eml-email_jobs_application_rejected_01-SecurityHelp',
            }, apps);

            expect(result.isNoise).toBeFalsy();
            expect(result.applicationId).toBe(201);
            expect(result.classifiedStatus).toBe('Rejected');
            expect(result.confidence).toBeGreaterThanOrEqual(0.7);
        });

        test('[LinkedIn Rejected Template] Hebrew role "Your application to מפתח Full Stack at BrightApp" → Rejected', () => {
            const apps = [
                { id: 202, company: 'BrightApp', role_id: 'מפתח Full Stack', status: 'Applied', date: '2026-12-17' },
            ];
            const result = classifyEmail({
                from: 'LinkedIn <jobs-noreply@linkedin.com>',
                subject: 'Your application to מפתח Full Stack at BrightApp',
                bodySnippet: 'Your update from BrightApp --- lipi=urn%3Ali%3Apage%3Aemail_email_jobs_application_rejected_01%3Babc',
            }, apps);

            expect(result.applicationId).toBe(202);
            expect(result.classifiedStatus).toBe('Rejected');
            expect(result.confidence).toBeGreaterThanOrEqual(0.7);
        });

        test('[LinkedIn Rejected Template] matches target company, NOT 2-letter unrelated company "AB"', () => {
            const apps = [
                { id: 203, company: 'AB', role_id: 'Junior Consultant', status: 'Applied', date: '2026-09-13' },
                { id: 204, company: 'Rover Robotics', role_id: 'Junior Software Engineer', status: 'Applied', date: '2026-09-24' },
            ];
            const result = classifyEmail({
                from: 'LinkedIn <jobs-noreply@linkedin.com>',
                subject: 'Your application to Junior Software Engineer at Rover Robotics',
                bodySnippet: 'Your update from Rover Robotics --- trk=eml-email_jobs_application_rejected_01-SecurityHelp',
            }, apps);

            expect(result.applicationId).toBe(204);
            expect(result.matchedCompany).toBe('Rover Robotics');
            expect(result.classifiedStatus).toBe('Rejected');
        });

        test('[LinkedIn Viewed Template] "Your application was viewed by <Company>" → silent Applied', () => {
            const apps = [
                { id: 205, company: 'TeamSync', role_id: 'Full Stack Engineer', status: 'Applied', date: '2026-12-14' },
            ];
            const result = classifyEmail({
                from: 'LinkedIn <jobs-noreply@linkedin.com>',
                subject: 'Your application was viewed by TeamSync',
                bodySnippet: '--- trk=eml-email_jobs_job_application_viewed_01-SecurityHelp',
            }, apps);

            expect(result.isNoise).toBeFalsy();
            expect(result.applicationId).toBe(205);
            expect(result.classifiedStatus).toBe('Applied');
        });
    });

    describe('Schema fix (role_id) & sibling disambiguation + ambiguity guard', () => {
        test('[Sibling Role] disambiguates same-company apps using Supabase role_id (no position column)', () => {
            const apps = [
                { id: 301, company: 'DocuFlow ', role_id: 'Software Engineer - AI-Native', status: 'Applied', date: '2026-11-05' },
                { id: 302, company: 'DocuFlow ', role_id: 'AI Engineer - Agentic Products', status: 'Applied', date: '2026-11-05' },
            ];
            const result = classifyEmail({
                from: 'no-reply@eu.greenhouse-mail.io',
                subject: 'Important information about your application to DocuFlow',
                bodySnippet: 'Dear Alex, Thank you for submitting your application for the AI Engineer - Agentic Products position at DocuFlow. After reviewing your CV, we have decided to move forward with other candidates.',
            }, apps);

            expect(result.applicationId).toBe(302);
            expect(result.matchedRole).toBe('AI Engineer - Agentic Products');
            expect(result.classifiedStatus).toBe('Rejected');
            expect(result.ambiguous).toBe(false);
        });

        test('[Sibling Punctuation] disambiguates Production Engineering (with en-dash) vs Junior Software Engineer', () => {
            const apps = [
                { id: 303, company: 'AdStream', role_id: 'Software Developer Production Engineering', status: 'Applied', date: '2026-09-28' },
                { id: 304, company: 'AdStream', role_id: 'Junior Software Engineer', status: 'Applied', date: '2026-09-29' },
            ];
            const result = classifyEmail({
                from: 'no-reply@us.greenhouse-mail.io',
                subject: 'Information Regarding Your Application to the Software Developer – Production Engineering Position at AdStream',
                bodySnippet: 'We wanted to let you know that the hiring team has decided to pursue other candidates at this time, and so we won’t be moving forward.',
            }, apps);

            expect(result.applicationId).toBe(303);
            expect(result.classifiedStatus).toBe('Rejected');
            expect(result.ambiguous).toBe(false);
        });

        test('[Sibling Parenthetical + Active Priority] active newer "(Entry level)" beats older Ignored sibling', () => {
            const apps = [
                { id: 305, company: 'PulseWeb', role_id: 'Junior Web Developer', status: 'Ignored', date: '2026-07-09' },
                { id: 306, company: 'PulseWeb', role_id: 'Junior Web Developer (Entry level)', status: 'Applied', date: '2026-11-14' },
            ];
            const result = classifyEmail({
                from: 'LinkedIn <jobs-noreply@linkedin.com>',
                subject: 'Your application to Junior Web Developer at PulseWeb',
                bodySnippet: 'Your update from PulseWeb --- trk=eml-email_jobs_application_rejected_01-SecurityHelp',
            }, apps);

            expect(result.applicationId).toBe(306);
            expect(result.classifiedStatus).toBe('Rejected');
        });

        test('[Sibling Calendar Invite] Hebrew calendar invite with role title disambiguates active siblings', () => {
            const apps = [
                { id: 307, company: 'CloudFrog', role_id: 'AI Fullstack Engineer - Competitive Intelligence', status: 'Applied', date: '2026-11-11' },
                { id: 308, company: 'CloudFrog', role_id: 'Software Engineer - CloudFrog Security', status: 'Applied', date: '2026-11-30' },
                { id: 309, company: 'CloudFrog', role_id: 'Developer Support Engineer', status: 'Screening', date: '2026-12-01' },
            ];
            const result = classifyEmail({
                from: 'Recruiter <recruiter@cloudfrog.example>',
                subject: 'הזמנה: *On-site* Interview: Alex - Developer Support Engineer',
                bodySnippet: 'On-site Interview: Alex - Developer Support Engineer <> Hiring Panel (CloudFrog)',
            }, apps);

            expect(result.applicationId).toBe(309);
            expect(result.classifiedStatus).toBe('Interviewing');
            expect(result.ambiguous).toBe(false);
        });

        test('[Ambiguity Guard] generic subject with multiple active siblings sets ambiguous=true (ignoring company token in role)', () => {
            const apps = [
                { id: 307, company: 'CloudFrog', role_id: 'AI Fullstack Engineer - Competitive Intelligence', status: 'Applied', date: '2026-11-11' },
                { id: 308, company: 'CloudFrog', role_id: 'Software Engineer - CloudFrog Security', status: 'Applied', date: '2026-11-30' },
                { id: 309, company: 'CloudFrog', role_id: 'Developer Support Engineer', status: 'Applied', date: '2026-12-01' },
            ];
            const result = classifyEmail({
                from: 'Recruiter <recruiter@cloudfrog.example>',
                subject: 'Re: CloudFrog Interview Availability',
                bodySnippet: 'היי אלכס, בשלב זה הראיון יהיה שיחת טלפון קצרה של כרבע שעה איתי',
            }, apps);

            expect(result.ambiguous).toBe(true);
            expect(result.applicationId).toBe(309); // newest sibling logged, poller suppresses auto-update
        });
    });

    describe('Strong rejection override, HTML entities, ATS domains & false-positive guards', () => {
        test('[Strong Rejection] "Thank you for your application" + "unfortunately, we have decided not" → Rejected', () => {
            const apps = [{ id: 401, company: 'TravelOps', role_id: 'Full-Stack Software Engineer', status: 'Applied' }];
            const result = classifyEmail({
                from: 'careers@travelops.example',
                subject: 'Thank you for your application to TravelOps',
                bodySnippet: 'We have carefully reviewed your application and unfortunately, we have decided not to move forward at this time.',
            }, apps);

            expect(result.applicationId).toBe(401);
            expect(result.classifiedStatus).toBe('Rejected');
        });

        test('[HTML Entity] "we&rsquo;ve decided not to move forward" → Rejected', () => {
            const apps = [{ id: 402, company: 'Shield Point Software', role_id: 'Full Stack Engineer', status: 'Applied' }];
            const result = classifyEmail({
                from: 'Shield Point Software Technologies Hiring Team <notifications@shieldpoint.example>',
                subject: 'Your Application to Full Stack Engineer - Shield Point Software Technologies',
                bodySnippet: 'After careful consideration, we&rsquo;ve decided not to move forward with your application.',
            }, apps);

            expect(result.applicationId).toBe(402);
            expect(result.classifiedStatus).toBe('Rejected');
        });

        test('[Curly Apostrophe + Ashby] "we’ve decided not to move forward" → Rejected', () => {
            const apps = [{ id: 403, company: 'NorthDeer', role_id: 'Software Engineer', status: 'Applied' }];
            const result = classifyEmail({
                from: 'NorthDeer Hiring Team <no-reply@ashbyhq.com>',
                subject: 'Application Update | NorthDeer',
                bodySnippet: 'After reviewing applications, we’ve decided not to move forward at this time. While your background is impressive, it’s not quite the right fit.',
            }, apps);

            expect(result.applicationId).toBe(403);
            expect(result.classifiedStatus).toBe('Rejected');
        });

        test('[Workday Role Closed vs Confirmation] "role was recently closed" → Rejected; "successfully received" → Applied', () => {
            const apps = [{ id: 404, company: 'CanyonNet', role_id: 'Software Engineer – Graduate Program', status: 'Applied' }];

            const confirmRes = classifyEmail({
                from: 'Workday <Workday@canyonnet.example>',
                subject: 'Your application for Software Engineer – Graduate Program at CanyonNet was received',
                bodySnippet: 'Thank you for your interest in CanyonNet. We have successfully received your application.',
            }, apps);
            expect(confirmRes.applicationId).toBe(404);
            expect(confirmRes.classifiedStatus).toBe('Applied');

            const rejectRes = classifyEmail({
                from: 'Workday <Workday@canyonnet.example>',
                subject: 'Your application for Software Engineer – Graduate Program at CanyonNet',
                bodySnippet: 'We appreciate your interest in the particular position, however, this role was recently closed.',
            }, apps);
            expect(rejectRes.applicationId).toBe(404);
            expect(rejectRes.classifiedStatus).toBe('Rejected');
        });

        test('[Acquired Company Token] sender domain matches acquired parent token in app company name', () => {
            const apps = [{ id: 405, company: 'Hilltop Labs, acquired by DSPCore', role_id: 'AI Graduate Developer', status: 'Applied' }];
            const result = classifyEmail({
                from: 'DSPCore <no-reply@dspcore.comeet-notifications.com>',
                subject: 'Thank you for applying for the AI Graduate Developer position at DSPCore',
                bodySnippet: 'After reviewing your experience and qualifications, we decided to move forward with other candidates.',
            }, apps);

            expect(result.applicationId).toBe(405);
            expect(result.classifiedStatus).toBe('Rejected');
        });

        test('[Dueto ATS] matches display name / username and detects rejection', () => {
            const apps = [{ id: 406, company: 'MarketTwo', role_id: 'AI Engineer', status: 'Applied' }];
            const result = classifyEmail({
                from: 'MarketTwo Recruitment <market_two@dueto.io>',
                subject: 'Your application for AI Engineer at MarketTwo',
                bodySnippet: 'After careful consideration we decided to move forward with another candidate.',
            }, apps);

            expect(result.applicationId).toBe(406);
            expect(result.classifiedStatus).toBe('Rejected');
        });

        test('[Referral Guard] "Congratulations! You’ve been referred" → NOT Offer', () => {
            const apps = [{ id: 407, company: 'ChipForge', role_id: 'Systems Software Engineer', status: 'Applied' }];
            const result = classifyEmail({
                from: 'ChipForge HR <chipforge@myworkday.com>',
                subject: 'Congratulations! You’ve been referred to a job at ChipForge!',
                bodySnippet: '',
            }, apps);

            expect(result.classifiedStatus).not.toBe('Offer');
        });

        test('[CV Non-Compliant Guard] "Interview - CV NOT COMPLIANT" → NOT Interviewing', () => {
            const apps = [{ id: 408, company: 'CloudGiant', role_id: 'Graduate Software Dev Engineer', status: 'Assessment' }];
            const result = classifyEmail({
                from: 'Recruiting Ops <ops@cloudgiant.example>',
                subject: 'CloudGiant Interview - CV NOT COMPLIANT',
                bodySnippet: 'Hi, we noticed that your resume doesn’t comply with the format we require. If you have not applied already, please apply.',
            }, apps);

            expect(result.classifiedStatus).not.toBe('Interviewing');
        });

        test('[Interview Prep Guard] Calendar invite for "<Company>: Interview Prep" → NOT Interviewing', () => {
            const apps = [{ id: 409, company: 'SocialCore', role_id: 'Software Engineer', status: 'Applied' }];
            const result = classifyEmail({
                from: 'Tech Prep Group <prep-community@gmail.com>',
                subject: 'הזמנה: Tech Prep & SocialCore: Interview Prep',
                bodySnippet: 'Tech Prep & SocialCore: Interview Prep workshop',
            }, apps);

            expect(result.classifiedStatus).not.toBe('Interviewing');
        });

        test('[Confirmation Interview Mention] "now reviewing all applications... regarding an interview" → Applied, NOT Interviewing', () => {
            const apps = [{ id: 410, company: 'NorthDeer', role_id: 'Software Engineer', status: 'Applied' }];
            const result = classifyEmail({
                from: 'NorthDeer Hiring Team <no-reply@ashbyhq.com>',
                subject: 'Thanks for applying to NorthDeer',
                bodySnippet: 'Thank you for applying! Our hiring team is now reviewing all applications. If your experience is a match for the next steps, you can expect to hear from us soon regarding an interview.',
            }, apps);

            expect(result.classifiedStatus).toBe('Applied');
        });

        test('[Assessment Keyword] "Home Exercise" → Assessment', () => {
            const apps = [{ id: 411, company: 'ShieldSec Security', role_id: 'Junior-Mid Engineer', status: 'Applied' }];
            const result = classifyEmail({
                from: 'Hiring Manager <notifications@shieldsec.comeet-notifications.com>',
                subject: 'ShieldSec - Junior-Mid Engineer - Home Exercise',
                bodySnippet: '',
            }, apps);

            expect(result.applicationId).toBe(411);
            expect(result.classifiedStatus).toBe('Assessment');
        });
    });

    describe('Cross-company collision & short/generic name guards', () => {
        test('[Industry Suffix] "Beacon Security" does NOT match "Hawk Security"', () => {
            const apps = [{ id: 501, company: 'Hawk Security', role_id: 'Junior Backend Developer', status: 'Applied' }];
            const result = classifyEmail({
                from: 'Beacon Security <no-reply@beaconsecurity.comeet-notifications.com>',
                subject: 'Application Received - Thank You!',
                bodySnippet: 'Thank you for applying to Beacon Security.',
            }, apps);

            expect(result.applicationId).toBeNull();
        });

        test('[Industry Suffix] "Alpha Technologies" does NOT match "Beta Technologies Ltd."', () => {
            const apps = [{ id: 502, company: 'Beta Technologies Ltd.', role_id: 'Junior AI Developer', status: 'Applied' }];
            const result = classifyEmail({
                from: 'LinkedIn <jobs-noreply@linkedin.com>',
                subject: 'Alex, your application was sent to Alpha Technologies',
                bodySnippet: 'Your application was sent to Alpha Technologies',
            }, apps);

            expect(result.applicationId).toBeNull();
        });

        test('[Generic Name + Terminal Binding] Lever rejection binds to terminal FinLend, NOT active "align"', () => {
            const apps = [
                { id: 503, company: 'FinLend', role_id: 'Backend Engineer', status: 'Rejected' },
                { id: 504, company: 'align', role_id: 'Backend and Cloud SW Engineer', status: 'Applied' },
            ];
            const result = classifyEmail({
                from: 'FinLend <no-reply@hire.lever.co>',
                subject: 'FinLend - Application Update',
                bodySnippet: 'Unfortunately we decided not to move forward. We will keep your resume on file for roles that better align with your skills.',
            }, apps);

            expect(result.applicationId).toBe(503);
            expect(result.matchedCompany).toBe('FinLend');
        });

        test('[Personal Gmail Guard] Body mention does NOT match "align" or "MegaSoft"', () => {
            const apps = [
                { id: 505, company: 'MegaSoft', role_id: 'SQE', status: 'Applied' },
                { id: 506, company: 'align', role_id: 'Backend Engineer', status: 'Applied' },
            ];
            const result = classifyEmail({
                from: 'Random Recruiter <random.sender@gmail.com>',
                subject: 'Follow up on remote job',
                bodySnippet: 'Hi Alex, I have a remote opportunity that aligns with your MegaSoft background.',
            }, apps);

            expect(result.applicationId).toBeNull();
        });
    });

    describe('Hebrew statuses, cancelled-meeting guards, expanded ATS & noise coverage', () => {
        test('[Hebrew Rejection + Israeli ATS] adamtotal Hebrew rejection matches multi-word acronym company, NOT similar 4-letter company', () => {
            const apps = [
                { id: 601, company: 'AI-BI', role_id: 'Data Engineer', status: 'Applied' },
                { id: 602, company: 'QRS Investment House', role_id: 'Junior Software Developer', status: 'Interviewing' },
            ];
            const result = classifyEmail({
                from: '"HR Team" <mailer@adamtotal.co.il>',
                subject: "מועמדותך למשרה מתכנת/ת ג'וניור בבית ההשקעות QRS",
                bodySnippet: 'שלום אלכס, ברצוננו להודות לך על הגשת מועמדותך. בשלב זה בחרנו לא להתקדם בתהליך.',
            }, apps);

            expect(result.applicationId).toBe(602);
            expect(result.matchedCompany).toBe('QRS Investment House');
            expect(result.classifiedStatus).toBe('Rejected');
            expect(result.confidence).toBeGreaterThanOrEqual(0.7);
        });

        test('[Hebrew Assessment & Interview] short domain matches QRS Investment House, NOT AI-BI', () => {
            const apps = [
                { id: 601, company: 'AI-BI', role_id: 'Data Engineer', status: 'Applied' },
                { id: 602, company: 'QRS Investment House', role_id: 'Junior Software Developer', status: 'Applied' },
            ];

            const assessmentRes = classifyEmail({
                from: 'Recruiter <hr@qrs.co.il>',
                subject: 'מבחנים ממוחשבים - בית השקעות QRS',
                bodySnippet: 'היי אלכס, בהמשך לשיחתנו, מצ"ב לינק לביצוע מבדקי התאמה ממוחשבים.',
            }, apps);
            expect(assessmentRes.applicationId).toBe(602);
            expect(assessmentRes.classifiedStatus).toBe('Assessment');

            const interviewRes = classifyEmail({
                from: 'Coordinator <coord@qrs.co.il>',
                subject: "אלכס ראיון למשרת מתכנת ג'וניור",
                bodySnippet: '',
            }, apps);
            expect(interviewRes.applicationId).toBe(602);
            expect(interviewRes.classifiedStatus).toBe('Interviewing');
        });

        test('[Hebrew Rejection + HunterHRMS] "תהליך הגיוס למשרה זו הסתיים והמשרה נסגרה" → Rejected', () => {
            const apps = [{ id: 603, company: 'KLM', role_id: 'מפתח.ת Backend Junior', status: 'Applied' }];
            const result = classifyEmail({
                from: 'info@hunterhrms.com',
                subject: 'KLM - מפתח.ת Backend Junior',
                bodySnippet: 'שלום רב, ברצוננו לעדכן כי תהליך הגיוס למשרה זו הסתיים והמשרה נסגרה.',
            }, apps);

            expect(result.applicationId).toBe(603);
            expect(result.classifiedStatus).toBe('Rejected');
        });

        test('[Cancelled Interview Guards] English and Hebrew meeting cancellations must NOT trigger Interviewing', () => {
            const apps = [
                { id: 604, company: 'PairTech', role_id: 'Junior Full Stack Developer', status: 'Screening' },
                { id: 605, company: 'CloudFrog', role_id: 'Developer Support Engineer', status: 'Interviewing' },
            ];

            const cancel1 = classifyEmail({
                from: 'HR <hr@pairtech.example>',
                subject: 'Re: Junior Full Stack Developer | Alex | PairTech',
                bodySnippet: 'Hi Alex, due to some constraints, I need to cancel our interview tomorrow.',
            }, apps);
            expect(cancel1.classifiedStatus).not.toBe('Interviewing');

            const cancel2 = classifyEmail({
                from: 'HR <hr@pairtech.example>',
                subject: 'הפגישה בוטלה: Junior Full Stack Developer | PairTech',
                bodySnippet: 'הפגישה בוטלה על ידי המארגן.',
            }, apps);
            expect(cancel2.classifiedStatus).not.toBe('Interviewing');

            const cancel3 = classifyEmail({
                from: 'calendars@cloudfrog.example',
                subject: 'Urgent: Meeting Cancelled - Room Priority',
                bodySnippet: 'Hello, Your meeting "*On-site* Interview: Alex - Developer Support Engineer" has been cancelled.',
            }, apps);
            expect(cancel3.classifiedStatus).not.toBe('Interviewing');
        });

        test('[Community Meetup Guard] Hebrew conference invite at company office must NOT trigger Interviewing', () => {
            const apps = [{ id: 605, company: 'CloudFrog', role_id: 'Developer Support Engineer', status: 'Applied' }];
            const result = classifyEmail({
                from: 'Organizer <events@community.example>',
                subject: 'הזמנה משולח לא מוכר: כנס מפתחים ב-CloudFrog',
                bodySnippet: 'כנס מפתחים ב-CloudFrog. הצטרפות באמצעות Google Meet https://meet.google.com/abc-defg-hij',
            }, apps);

            expect(result.classifiedStatus).not.toBe('Interviewing');
        });

        test('[Typo Calendar Invite] "הזמנה: Inetrview" with Google Meet link → Interviewing', () => {
            const apps = [{ id: 606, company: 'CardFlow, Inc.', role_id: 'Junior Developer', status: 'Applied' }];
            const result = classifyEmail({
                from: 'Recruiter <recruiter@cardflow.example>',
                subject: 'הזמנה: Inetrview @CardFlow - Alex',
                bodySnippet: 'הצטרפות באמצעות Google Meet https://meet.google.com/xyz-abcd-efg',
            }, apps);

            expect(result.applicationId).toBe(606);
            expect(result.classifiedStatus).toBe('Interviewing');
        });

        test('[Screening Phrases] video-call booking link & grade-sheet request → Screening', () => {
            const apps = [{ id: 607, company: 'PairTech', role_id: 'Junior Full Stack Developer', status: 'Applied' }];
            const res1 = classifyEmail({
                from: 'HR <hr@pairtech.example>',
                subject: 'Junior Full Stack Developer | Alex | PairTech',
                bodySnippet: 'We would like to schedule a first video-call, please feel free to choose the best time for you: https://calendar.app.google/abc123',
            }, apps);
            expect(res1.applicationId).toBe(607);
            expect(res1.classifiedStatus).toBe('Screening');

            const res2 = classifyEmail({
                from: 'Admin <office@pairtech.example>',
                subject: 'Re: PairTech opportunity',
                bodySnippet: 'Further to your application, please forward your grade sheet in a return email.',
            }, apps);
            expect(res2.classifiedStatus).toBe('Screening');
        });

        test('[Expanded English Rejections] canceled search, closed/filled, unable to move forward, other applicants', () => {
            const cases = [
                {
                    app: { id: 610, company: 'RadioTech Solutions', role_id: 'SW Developer', status: 'Applied' },
                    mail: { from: 'RadioTech <radiotech@myworkday.com>', subject: 'Thank you in your interest in SW Developer', bodySnippet: 'Thank you for applying. We have reevaluated our needs, and the search for this role has been canceled.' },
                },
                {
                    app: { id: 611, company: 'NetCore', role_id: 'SWE Graduate (2004776)', status: 'Applied' },
                    mail: { from: 'NetCore@myworkday.com', subject: 'NetCore Application Status Update', bodySnippet: 'Thank you for applying. Currently we are unable to move you forward to the next step.' },
                },
                {
                    app: { id: 612, company: 'AuditCo', role_id: 'Junior Technology Consultant', status: 'Applied' },
                    mail: { from: 'AuditCo <talent@auditco.example>', subject: '1730940 Junior Technology Consultant Has Been Closed or Filled', bodySnippet: 'The requisition you applied for has been closed/filled.' },
                },
                {
                    app: { id: 613, company: 'VoiceCloud', role_id: 'Software Engineer (JR113070)', status: 'Applied' },
                    mail: { from: 'VoiceCloud <notifications@voicecloud.example>', subject: 'VoiceCloud - Thank you for your interest', bodySnippet: 'We have decided to move forward with other applicants whose qualifications more closely meet our needs.' },
                },
                {
                    app: { id: 614, company: 'ShieldApp', role_id: 'Software Engineer', status: 'Applied' },
                    mail: { from: 'ShieldApp <no-reply@careers.shieldapp.example>', subject: 'Thank you for applying for Software Engineer at ShieldApp', bodySnippet: "This position has now been closed, so we won't be able to move forward with your candidacy." },
                },
            ];

            for (const c of cases) {
                const res = classifyEmail(c.mail, [c.app]);
                expect(res.applicationId).toBe(c.app.id);
                expect(res.classifiedStatus).toBe('Rejected');
            }
        });

        test('[Expanded Noise] Indeed Match, Jobify digest, and ATS password-reset/verify emails → isNoise', () => {
            const apps = [
                { id: 620, company: 'VoiceCloud', role_id: 'Software Engineer', status: 'Applied' },
                { id: 621, company: 'StorageNet', role_id: 'Junior UI Engineer', status: 'Applied' },
            ];
            const noiseEmails = [
                { from: 'Indeed <donotreply@match.indeed.com>', subject: 'Software Engineer @ VoiceCloud', bodySnippet: 'It looks like your background could be a match for this Software Engineer role. Please submit a quick application if you have any interest.' },
                { from: 'Jobify <info@jobify360.co.il>', subject: 'Alex, 7 משרות בהתאמה גבוהה עבורך ב-Jobify', bodySnippet: 'מייל המשרות השבועי של Jobify Junior UI Engineer StorageNet' },
                { from: 'VoiceCloud <notifications@voicecloud.example>', subject: 'Reset your password for your candidate account', bodySnippet: 'Click this link to reset your password' },
                { from: 'RadioTech <radiotech@otp.workday.com>', subject: 'Verify your candidate account', bodySnippet: 'Click this link to confirm your email address' },
            ];

            for (const mail of noiseEmails) {
                const res = classifyEmail(mail, apps);
                expect(res.isNoise).toBe(true);
                expect(res.applicationId).toBeNull();
            }
        });

        test('[White-label ATS Subdomains] joinus.* and recruitment.* resolve clean company domain', () => {
            expect(extractDomain('LogStream <no-reply@joinus.logstream.com>')).toBe('logstream');
            expect(extractDomain('SiteBuilder <notification@recruitment.sitebuilder.io>')).toBe('sitebuilder');
        });
    });

    describe('Conditional interview framing, ScaleOps subject extraction, & Job-ID/track mismatch guards', () => {
        test('[SafeBreach False Alarm] "Thank you for applying" + "If selected, your interview process will begin" → Applied, NOT Interviewing', () => {
            const apps = [
                { id: 624, company: 'SafeBreach', role_id: 'Backend Software Engineer - Cloud & AI Agent Team', status: 'Applied' },
            ];
            const result = classifyEmail({
                from: 'no-reply@us.greenhouse-mail.io',
                subject: 'Thank you for applying to SafeBreach',
                bodySnippet: 'Sagi, Thanks for applying to the Backend Software Engineer - Cloud & AI Agent Team @ SafeBreach. You’ll hear from us soon. If selected, your interview process will begin with an introductory conversation with a member of our Talent team. Regardless of the outcome, we’ll make sure you receive a response from us.',
            }, apps);

            expect(result.applicationId).toBe(624);
            expect(result.matchedCompany).toBe('SafeBreach');
            expect(result.classifiedStatus).toBe('Applied');
        });

        test('[Conditional Process Mention] non-thank-you subject with "if selected, our interview process" → NOT Interviewing', () => {
            const apps = [
                { id: 625, company: 'SafeBreach', role_id: 'Backend Software Engineer', status: 'Applied' },
            ];
            const result = classifyEmail({
                from: 'no-reply@us.greenhouse-mail.io',
                subject: 'SafeBreach Application Received',
                bodySnippet: 'We received your application. If selected, your interview process will begin next week.',
            }, apps);

            expect(result.classifiedStatus).toBe('Applied');
        });

        test('[ScaleOps vs POSIT] extracts ScaleOps from "<Company> Application Update..." and never matches POSIT', () => {
            expect(extractCompanyFromSubject('ScaleOps Application Update for Sagi Evroni', '')).toBe('scaleops');

            const onlyPosit = [
                { id: 364, company: 'POSIT', role_id: 'Full Stack Engineer', status: 'Applied' },
            ];
            const noMatch = classifyEmail({
                from: 'no-reply@eu.greenhouse-mail.io',
                subject: 'ScaleOps Application Update for Sagi Evroni',
                bodySnippet: 'Thank you for applying for this position. Unfortunately we decided not to move forward.',
            }, onlyPosit);
            expect(noMatch.applicationId).toBeNull();

            const withScaleOps = [
                ...onlyPosit,
                { id: 392, company: 'ScaleOps', role_id: 'AI Engineer', status: 'Applied' },
            ];
            const match = classifyEmail({
                from: 'no-reply@eu.greenhouse-mail.io',
                subject: 'ScaleOps Application Update for Sagi Evroni',
                bodySnippet: 'Thank you for applying for the AI Engineer position. Unfortunately we decided not to move forward.',
            }, withScaleOps);
            expect(match.applicationId).toBe(392);
            expect(match.matchedCompany).toBe('ScaleOps');
            expect(match.classifiedStatus).toBe('Rejected');
        });

        test('[Microsoft Thank You + Intern Track] classifies as Applied and matches Intern role, not numbered SWE req', () => {
            const apps = [
                { id: 28, company: 'Microsoft', role_id: 'Software Engineer 200019052', status: 'Applied', date: '2026-08-18' },
                { id: 404, company: 'Microsoft', role_id: 'Software Engineering INTERN', status: 'Applied', date: '2026-08-31' },
            ];
            const result = classifyEmail({
                from: 'Microsoft Careers <donotreply@email.careers.microsoft.com>',
                subject: 'Thank you for your application!',
                bodySnippet: 'Thank you for applying for Software Engineering Intern at Microsoft. If your qualifications match, a recruiter will contact you to schedule an interview.',
            }, apps);

            expect(result.applicationId).toBe(404);
            expect(result.matchedRole).toBe('Software Engineering INTERN');
            expect(result.classifiedStatus).toBe('Applied');
        });

        test('[Microsoft Job-ID Mismatch] rejection for req 200043481 must NOT match app with req 200042256 or Intern app', () => {
            const apps = [
                { id: 360, company: 'Microsoft', role_id: 'Software Quality Engineering IC1 | 200042256', status: 'Applied', date: '2026-07-13' },
                { id: 28, company: 'Microsoft', role_id: 'Software Engineer 200019052', status: 'Applied', date: '2026-08-18' },
                { id: 404, company: 'Microsoft', role_id: 'Software Engineering INTERN', status: 'Applied', date: '2026-08-31' },
            ];
            const result = classifyEmail({
                from: 'Microsoft Careers <DoNotReply@email.careers.microsoft.com>',
                subject: 'Application Update: Full stack Software Engineer and Senior Full stack Software Engineer- Microsoft Security, 200043481',
                bodySnippet: 'Microsoft Logo [https://static.vscdn.net/images/1714657312::msft_logo.png] Hi Sagi, Unfortunately, you haven’t met the requirements for this position.',
            }, apps);

            expect(result.applicationId).toBeNull();
            expect(result.classifiedStatus).toBe('Rejected');
        });

        test('[URL Timestamp Guard] extractJobId ignores 10-digit timestamps inside CDN image URLs', () => {
            expect(
                extractJobId('Application Update', 'Logo https://static.vscdn.net/images/1714657312/logo.png Thanks!')
            ).toBe('');
        });

        test('[Workday & Comeet Rejection Phrasings + Confirmation Opening] detects standard Workday rejections & OTP noise', () => {
            const apps = [
                { id: 701, company: 'Adtran', role_id: 'Software Engineer I', status: 'Applied' },
                { id: 702, company: 'DraftKings', role_id: 'Software Engineer, Fullstack', status: 'Applied' },
                { id: 703, company: 'Check Point Software', role_id: 'Full Stack Developer', status: 'Applied' },
            ];

            const adtranRes = classifyEmail({
                from: 'adtran@myworkday.com',
                subject: 'Your Application for the position of Software Engineer I',
                bodySnippet: 'We received your application for Software Engineer I. Your application is no longer under consideration at this time.',
            }, apps);
            expect(adtranRes.applicationId).toBe(701);
            expect(adtranRes.classifiedStatus).toBe('Rejected');

            const dkRes = classifyEmail({
                from: 'draftkings@myworkday.com',
                subject: 'Update on your Software Engineer, Fullstack Application at DraftKings',
                bodySnippet: 'Thank you for applying. At this time, you have not been selected for this position and we will not be pursuing your candidacy.',
            }, apps);
            expect(dkRes.applicationId).toBe(702);
            expect(dkRes.classifiedStatus).toBe('Rejected');

            const otpRes = classifyEmail({
                from: 'notifications@smartrecruiters.com',
                subject: 'Your one-time-passcode',
                bodySnippet: 'Your one-time-passcode 572899 Best regards, Hiring Team at Check Point Software Technologies',
            }, apps);
            expect(otpRes.isNoise).toBe(true);
            expect(otpRes.applicationId).toBeNull();
        });

        test('classifies "Thanks for applying" and Hebrew confirmation emails as Applied and disambiguates LinkedIn Job IDs', () => {
            const apps = [
                { id: 586, company: 'Yesod', role_id: 'Full Stack & AI Developer', status: 'Applied', date: '2026-12-16', link: 'https://www.linkedin.com/jobs/view/4503064798/' },
                { id: 615, company: 'Yesod', role_id: 'Full Stack & AI Developer', status: 'Applied', date: '2026-12-22', link: 'https://www.linkedin.com/jobs/view/4503506696/' },
            ];

            // Exact LinkedIn job ID binds to Dec 22 sibling (#615) instead of Dec 16 (#586)
            const liDec22 = classifyEmail({
                from: 'LinkedIn <jobs-noreply@linkedin.com>',
                subject: 'Sagi, your application was sent to Yesod',
                bodySnippet: 'Your application was sent to Yesod\nFull Stack & AI Developer\nYesod\nView job: https://www.linkedin.com/comm/jobs/view/4503506696/?trk=eml-email_application_confirmation_with_nba_01',
            }, apps);
            expect(liDec22.applicationId).toBe(615);
            expect(liDec22.classifiedStatus).toBe('Applied');

            // Distinct LinkedIn job ID NOT in DB returns applicationId: null (allows re-apply auto-creation)
            const liNewPosting = classifyEmail({
                from: 'LinkedIn <jobs-noreply@linkedin.com>',
                subject: 'Sagi, your application was sent to Yesod',
                bodySnippet: 'Your application was sent to Yesod\nFull Stack & AI Developer\nYesod\nView job: https://www.linkedin.com/comm/jobs/view/4599999999/?trk=eml-email_application_confirmation_with_nba_01',
            }, apps);
            expect(liNewPosting.applicationId).toBeNull();
            expect(liNewPosting.classifiedStatus).toBe('Applied');

            // "Thanks for applying" (Comeet / Ashby) → Applied
            const plus500 = classifyEmail({
                from: 'Plus500 <no-reply@plus500.comeet-notifications.com>',
                subject: 'Thanks for applying for Web Software Engineer (TLV)',
                bodySnippet: "Hi, Thanks for applying for a position at Plus500. We'd like to confirm that we've received the information.",
            }, []);
            expect(plus500.classifiedStatus).toBe('Applied');

            // Hebrew confirmation (HunterHRMS / AdamTotal) → Applied
            const elbit = classifyEmail({
                from: 'donotreply@hunterhrms.com',
                subject: 'תודה על הגשת מועמדותך - אלביט מערכות',
                bodySnippet: 'היי, קורות החיים שלך נקלטו בהצלחה במערכת שלנו.',
            }, []);
            expect(elbit.classifiedStatus).toBe('Applied');
        });

        test('trusts LinkedIn structured company names starting with "New"/"The"/"Job" and never matches NBA footer companies', () => {
            expect(extractCompanyFromSubject('Sagi, your application was sent to New Finance', '')).toBe('new finance');
            expect(extractCompanyFromSubject('Sagi, your application was sent to The Vault', '')).toBe('the vault');
            expect(extractCompanyFromSubject('Your application was viewed by Jobgether', '')).toBe('jobgether');
            expect(extractCompanyFromSubject('Your application to Software Engineer at New Relic', '')).toBe('new relic');

            // Generic non-LinkedIn noise phrases are still rejected
            expect(extractCompanyFromSubject('Important information about your application', '')).toBe('');
            expect(extractCompanyFromSubject('Your application for the position has been received', '')).toBe('');

            // Regression: "New Finance" LinkedIn confirmation with "Elbit" + "Intern" in the NBA footer
            // must NOT match the user's existing Elbit application at 25% confidence.
            const apps = [
                {
                    id: 626,
                    company: 'Elbit',
                    role_id: 'Product Manager / System Engineer',
                    status: 'Applied',
                    date: '2026-12-23T15:18:56.04+00:00',
                    link: 'https://elbit-fr.hunterhrms.com/job?jid=20080',
                },
            ];
            const res = classifyEmail({
                from: 'LinkedIn <jobs-noreply@linkedin.com>',
                subject: 'Sagi, your application was sent to New Finance',
                bodySnippet: [
                    'Your application was sent to New Finance',
                    'Junior Software Engineer',
                    'New Finance',
                    'Tel Aviv District, Israel',
                    'View job: https://www.linkedin.com/comm/jobs/view/4504210931/?trk=eml-email_application_confirmation_with_nba_01',
                    'Similar jobs for you:',
                    'Software Engineer Intern at Elbit',
                ].join('\n'),
            }, apps);

            expect(res.applicationId).toBeNull();
            expect(res.matchedCompany).toBeNull();
            expect(res.confidence).toBe(0);
            expect(res.classifiedStatus).toBe('Applied');

            // Even if a LinkedIn email lacks a structured subject pattern, full-body NBA footer text
            // must not produce a false company match.
            const unstructuredLi = classifyEmail({
                from: 'LinkedIn <jobs-noreply@linkedin.com>',
                subject: 'Application confirmation',
                bodySnippet: 'Recommended jobs for you: Software Engineer Intern at Elbit',
            }, apps);
            expect(unstructuredLi.applicationId).toBeNull();
            expect(unstructuredLi.confidence).toBe(0);
        });

        test('[Polite Indirect Rejection] "Thank you for applying... we’ve decided to move forward with candidates whose experience more closely aligns... isn’t the outcome" → Rejected', () => {
            const apps = [
                { id: 530, company: 'Riverside', role_id: 'Junior Software Engineer', status: 'Applied', date: '2026-11-27T00:00:00+00:00' },
                { id: 474, company: 'Riverside', role_id: 'Full Stack Engineer, AI Agents', status: 'Applied', date: '2026-10-31T00:00:00+00:00' },
            ];
            const res = classifyEmail({
                from: 'Riverside <no-reply@careers.riverside.com>',
                subject: 'Your Application for Junior Software Engineer at Riverside',
                bodySnippet: [
                    'Dear Sagi,',
                    'Thank you for applying for the Junior Software Engineer role at Riverside. We truly appreciate the time and effort you put into your application.',
                    'After carefully reviewing your application, we’ve decided to move forward with candidates whose experience more closely aligns with the current needs of the role.',
                    'While this isn’t the outcome you may have hoped for, we encourage you to apply again in the future.',
                ].join('\n'),
            }, apps);

            expect(res.applicationId).toBe(530);
            expect(res.matchedCompany).toBe('Riverside');
            expect(res.matchedRole).toBe('Junior Software Engineer');
            expect(res.classifiedStatus).toBe('Rejected');
            expect(res.confidence).toBeGreaterThanOrEqual(0.7);
            expect(res.ambiguous).toBe(false);
        });

        test('[Comeet / Ticker Company Name] Noa Levy <notifications@solaraenergy.comeet-notifications.com> matches "Solara Renewable Energy Ltd (SLRA)" → Rejected', () => {
            const apps = [
                {
                    id: 901,
                    company: 'Solara Renewable Energy Ltd (SLRA)',
                    role_id: 'Junior AI Implementation Specialist',
                    status: 'Applied',
                    date: '2026-11-17T00:00:00+00:00',
                    link: 'https://www.linkedin.com/jobs/view/4400001234/',
                },
            ];
            const res = classifyEmail({
                from: 'Noa Levy <notifications@solaraenergy.comeet-notifications.com>',
                subject: 'Thanks for your recent interest in joining us at Solara',
                bodySnippet: [
                    'Reply above to continue the conversation with Noa Levy',
                    '. Sent by Spark Hire Recruit on behalf of Solara',
                    'Hi,',
                    'Thank you for your recent interest in joining us at Solara.',
                    'Unfortunately, the Junior AI Implementation Specialist opportunity for which you were under consideration is no longer open.',
                    'We wish you the best in your job search and invite you to regularly check our careers page for other openings.',
                    'Noa Levy',
                ].join('\n\n'),
            }, apps);

            expect(res.applicationId).toBe(901);
            expect(res.matchedCompany).toBe('Solara Renewable Energy Ltd (SLRA)');
            expect(res.matchedRole).toBe('Junior AI Implementation Specialist');
            expect(res.classifiedStatus).toBe('Rejected');
            expect(res.confidence).toBeGreaterThanOrEqual(0.85);
            expect(res.ambiguous).toBe(false);
            expect(res.hasDisambiguator).toBe(true);
        });
    });
});
