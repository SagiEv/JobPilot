'use strict';

const {
    extractLinkedInJobId,
    extractDirectJobUrl,
    extractLinkedInConfirmation,
    extractGenericApplicationCandidate,
    extractRoleFromText,
    isFreshApplicationConfirmation,
} = require('../../utils/emailApplicationExtractor.util');

describe('emailApplicationExtractor.util', () => {
    describe('extractLinkedInJobId', () => {
        it('extracts numeric job ID from /comm/jobs/view/ tracking URLs and returns canonical URL', () => {
            const url = 'View job: https://www.linkedin.com/comm/jobs/view/4504485425/?trackingId=5kIQUf&lipi=urn%3Ali%3Apage';
            expect(extractLinkedInJobId(url)).toEqual({
                jobId: '4504485425',
                canonicalUrl: 'https://www.linkedin.com/jobs/view/4504485425/',
            });
        });

        it('extracts numeric job ID from slugged LinkedIn URLs and currentJobId query params', () => {
            expect(extractLinkedInJobId('https://www.linkedin.com/jobs/view/full-stack-engineer-4503181201/')).toEqual({
                jobId: '4503181201',
                canonicalUrl: 'https://www.linkedin.com/jobs/view/4503181201/',
            });
            expect(extractLinkedInJobId('https://www.linkedin.com/jobs/search/?currentJobId=4498125498')).toEqual({
                jobId: '4498125498',
                canonicalUrl: 'https://www.linkedin.com/jobs/view/4498125498/',
            });
        });

        it('returns null for non-job LinkedIn URLs', () => {
            expect(extractLinkedInJobId('https://www.linkedin.com/help/linkedin/answer/4788?lang=en')).toBeNull();
            expect(extractLinkedInJobId('https://www.linkedin.com/company/4cast/')).toBeNull();
        });
    });

    describe('extractLinkedInConfirmation', () => {
        it('parses standard LinkedIn application confirmation emails cleanly', () => {
            const receivedAt = new Date('2026-12-23T17:36:47.000Z');
            const res = extractLinkedInConfirmation({
                from: 'LinkedIn <jobs-noreply@linkedin.com>',
                subject: 'Sagi, your application was sent to First Media US',
                bodyText: [
                    'Your application was sent to First Media US',
                    '',
                    'Mid-Level Full-Stack Developer',
                    'First Media US',
                    'Tel Aviv District, Israel',
                    'View job: https://www.linkedin.com/comm/jobs/view/4504485425/?trackingId=abc&trk=eml-email_application_confirmation_with_nba_01-application',
                ].join('\n'),
                receivedAt,
            });

            expect(res).toEqual({
                isLinkedInConfirmation: true,
                company: 'First Media US',
                roleTitle: 'Mid-Level Full-Stack Developer',
                location: 'Tel Aviv District, Israel',
                link: 'https://www.linkedin.com/jobs/view/4504485425/',
                jobId: '4504485425',
                date: '2026-12-23T17:36:47.000Z',
                detectedStatus: 'Applied',
                suggestedStatus: 'Applied',
            });
        });

        it('extracts LinkedIn job link from rawHtml when bodyText is truncated', () => {
            const res = extractLinkedInConfirmation({
                from: 'LinkedIn <jobs-noreply@linkedin.com>',
                subject: 'Sagi, your application was sent to 4Cast',
                bodyText: 'Your application was sent to 4Cast\nFull Stack Engineer\n4Cast\nPetah Tikva',
                rawHtml: '<a href="https://www.linkedin.com/comm/jobs/view/4503181201/?trk=eml-email_application_confirmation_with_nba_01">View job</a>',
                receivedAt: '2026-12-22T22:00:00.000Z',
            });

            expect(res).not.toBeNull();
            expect(res.jobId).toBe('4503181201');
            expect(res.link).toBe('https://www.linkedin.com/jobs/view/4503181201/');
            expect(res.company).toBe('4Cast');
            expect(res.roleTitle).toBe('Full Stack Engineer');
        });

        it('trusts LinkedIn company names starting with "New", "The", or "Job" (e.g. New Finance, The Vault, Jobgether)', () => {
            const newFinance = extractLinkedInConfirmation({
                from: 'LinkedIn <jobs-noreply@linkedin.com>',
                subject: 'Sagi, your application was sent to New Finance',
                bodyText: [
                    'Your application was sent to New Finance',
                    '',
                    'Junior Software Engineer',
                    'New Finance',
                    'Tel Aviv District, Israel',
                    'View job: https://www.linkedin.com/comm/jobs/view/4504210931/?trk=eml-email_application_confirmation_with_nba_01',
                ].join('\n'),
                receivedAt: '2026-12-24T16:59:25.000Z',
            });
            expect(newFinance).toMatchObject({
                isLinkedInConfirmation: true,
                company: 'New Finance',
                roleTitle: 'Junior Software Engineer',
                location: 'Tel Aviv District, Israel',
                jobId: '4504210931',
                link: 'https://www.linkedin.com/jobs/view/4504210931/',
            });

            const theVault = extractLinkedInConfirmation({
                from: 'LinkedIn <jobs-noreply@linkedin.com>',
                subject: 'Sagi, your application was sent to The Vault',
                bodyText: [
                    'Your application was sent to The Vault',
                    'Junior Full Stack Developer',
                    'The Vault',
                    'Tel Aviv, Israel',
                    'View job: https://www.linkedin.com/comm/jobs/view/4504207991/?trk=eml-email_application_confirmation_with_nba_01',
                ].join('\n'),
                receivedAt: '2026-12-24T17:19:30.000Z',
            });
            expect(theVault).toMatchObject({
                company: 'The Vault',
                roleTitle: 'Junior Full Stack Developer',
                jobId: '4504207991',
            });

            const jobgether = extractLinkedInConfirmation({
                from: 'LinkedIn <jobs-noreply@linkedin.com>',
                subject: 'Sagi, your application was sent to Jobgether',
                bodyText: [
                    'Your application was sent to Jobgether',
                    'Backend Engineer',
                    'Jobgether',
                    'Remote',
                    'View job: https://www.linkedin.com/comm/jobs/view/4504999999/?trk=eml-email_application_confirmation_with_nba_01',
                ].join('\n'),
                receivedAt: '2026-12-24T18:00:00.000Z',
            });
            expect(jobgether).toMatchObject({
                company: 'Jobgether',
                roleTitle: 'Backend Engineer',
                jobId: '4504999999',
            });
        });

        it('returns null for LinkedIn viewed and rejected emails', () => {
            expect(extractLinkedInConfirmation({
                from: 'LinkedIn <jobs-noreply@linkedin.com>',
                subject: 'Your application was viewed by 4Cast',
                bodyText: 'trk=eml-email_jobs_job_application_viewed_01',
            })).toBeNull();

            expect(extractLinkedInConfirmation({
                from: 'LinkedIn <jobs-noreply@linkedin.com>',
                subject: 'Your application to Full Stack Engineer at 4Cast',
                bodyText: 'Your update from 4Cast trk=eml-email_jobs_application_rejected_01',
            })).toBeNull();
        });
    });

    describe('extractDirectJobUrl', () => {
        it('ignores social, CDN, report-abuse, and ATS homepage links while keeping direct job postings', () => {
            const noisyBody = `
                Sent via http://www.comeet.co?referrer=ComeetEmail
                Watch us: https://www.youtube.com/watch?v=123
                Report: https://www.ashbyhq.com/resources/report-abuse?organizationId=abc
                Facebook: https://www.facebook.com/share/123
            `;
            expect(extractDirectJobUrl(noisyBody)).toBe('');

            const withGhLink = `${noisyBody}\nView posting: https://boards.greenhouse.io/acme/jobs/7654321?utm_source=email`;
            expect(extractDirectJobUrl(withGhLink)).toBe('https://boards.greenhouse.io/acme/jobs/7654321');
        });
    });

    describe('extractGenericApplicationCandidate', () => {
        it('extracts company and role from Comeet confirmations (Helfy, VAST Data, Plus500)', () => {
            const helfy = extractGenericApplicationCandidate({
                from: 'Helfy <no-reply@helfy.comeet-notifications.com>',
                subject: 'We Got It: Thanks for applying for Junior AI Full Stack Developer at Helfy',
                bodyText: 'Hi Sagi, Thank you for applying for the Junior AI Full Stack Developer position at Helfy.',
                receivedAt: '2026-11-29T14:57:40.000Z',
            }, { classifiedStatus: 'Applied' });

            expect(helfy).toMatchObject({
                company: 'Helfy',
                roleTitle: 'Junior AI Full Stack Developer',
                detectedStatus: 'Applied',
                suggestedStatus: 'Applied',
                link: '',
            });

            const vast = extractGenericApplicationCandidate({
                from: 'VAST Data <no-reply@vastdata.comeet-notifications.com>',
                subject: 'We Got It: Thanks for applying for Software Engineer -New College Grad',
                bodyText: 'Hi, Thank you for applying for a position at VAST Data.',
                receivedAt: '2026-11-29T10:58:29.000Z',
            }, { classifiedStatus: 'Applied' });

            expect(vast).toMatchObject({
                company: 'VAST Data',
                roleTitle: 'Software Engineer -New College Grad',
            });
        });

        it('extracts company and role from Ashby and SmartRecruiters confirmations', () => {
            const huskeys = extractGenericApplicationCandidate({
                from: 'Huskeys Hiring Team <no-reply@ashbyhq.com>',
                subject: 'Thanks for applying to Huskeys 🐺!',
                bodyText: 'Hi Sagi, Thank you for sending us your CV and expressing interest in opportunities at Huskeys.',
                receivedAt: '2026-12-17T12:16:43.000Z',
            }, { classifiedStatus: 'Applied' });
            expect(huskeys.company).toBe('Huskeys');

            const snow = extractGenericApplicationCandidate({
                from: 'ServiceNow <notification@smartrecruiters.com>',
                subject: 'Thank You for Applying to ServiceNow!',
                bodyText: 'Hi Sagi, Thanks for your interest in ServiceNow! We received your application for the Applications Dev Engineer position.',
                receivedAt: '2026-11-17T12:52:26.000Z',
            }, { classifiedStatus: 'Applied' });
            expect(snow.company).toBe('ServiceNow');
            expect(snow.roleTitle).toBe('Applications Dev Engineer');
        });

        it('extracts role from SuccessFactors "interest in <Company> and the <Role> role" emails (EY)', () => {
            const ey = extractGenericApplicationCandidate({
                from: 'EY Talent Acquisition <TalentAttractionandAcquisition@ey.com>',
                subject: 'Thank you for applying to EY',
                bodyText: 'Dear Sagi Evroni,\n\nThank you for your interest in EY and the Forward Deployed AI Engineer role.\n\nWe are reviewing your skills and experience.',
                receivedAt: '2026-12-25T11:40:53.000Z',
            }, { classifiedStatus: 'Applied' });

            expect(ey).toMatchObject({
                company: 'EY',
                roleTitle: 'Forward Deployed AI Engineer',
                detectedStatus: 'Applied',
                suggestedStatus: 'Applied',
            });
        });

        it('does not mistake company names with suffixes for role titles on "Thank you for applying to <Company>" subjects', () => {
            const checkpoint = extractGenericApplicationCandidate({
                from: 'Check Point Careers <careers@checkpoint.com>',
                subject: 'Thank you for applying to Check Point Software Technologies!',
                bodyText: 'Thank you for your application. Our recruiting team will review your profile.',
                receivedAt: '2026-12-22T14:00:00.000Z',
            }, { classifiedStatus: 'Applied' });

            expect(checkpoint).toMatchObject({
                company: 'Check Point',
                roleTitle: '',
            });
            expect(
                extractRoleFromText(
                    'Thank you for applying to Check Point Software Technologies!',
                    '',
                    'Check Point Software'
                )
            ).toBe('');

            // Explicit role with "applying to the <Role> Role at <Company>" still extracts cleanly
            const intuit = extractGenericApplicationCandidate({
                from: 'Intuit Talent <noreply@intuit.com>',
                subject: 'Application Received! Thanks for applying to the BackEnd Engineer intern - Trust & Safety Role at Intuit',
                bodyText: 'Thank you for applying.',
                receivedAt: '2026-12-24T12:00:00.000Z',
            }, { classifiedStatus: 'Applied' });
            expect(intuit).toMatchObject({
                company: 'Intuit',
                roleTitle: 'BackEnd Engineer intern - Trust & Safety',
            });
        });

        it('extracts Hebrew company from HunterHRMS and returns null for anonymous AdamTotal emails', () => {
            const elbit = extractGenericApplicationCandidate({
                from: 'donotreply@hunterhrms.com',
                subject: 'תודה על הגשת מועמדותך - אלביט מערכות',
                bodyText: 'היי Sagievroni עשית את הצעד הראשון שלך לקריירה באלביט מערכות.',
                receivedAt: '2026-12-23T12:36:49.000Z',
            }, { classifiedStatus: 'Applied' });
            expect(elbit).not.toBeNull();
            expect(elbit.company).toBe('אלביט מערכות');

            const adamTotal = extractGenericApplicationCandidate({
                from: 'mail@adamtotal.com',
                subject: 'תודה על הגשת מועמדות!',
                bodyText: 'שלום SAGI, קורות החיים שלך נקלטו בהצלחה במערכת שלנו.',
                receivedAt: '2026-12-22T16:46:43.000Z',
            }, { classifiedStatus: 'Applied' });
            expect(adamTotal).toBeNull();
        });

        it('recovers missing lifecycle apps like 4Cast viewed and 4Cast LinkedIn rejection', () => {
            const rejected4cast = extractGenericApplicationCandidate({
                from: 'LinkedIn <jobs-noreply@linkedin.com>',
                subject: 'Your application to Full Stack Engineer at 4Cast',
                bodyText: 'Your update from 4Cast',
                receivedAt: '2026-12-24T10:46:41.000Z',
            }, { classifiedStatus: 'Rejected' });

            expect(rejected4cast).toMatchObject({
                company: '4Cast',
                roleTitle: 'Full Stack Engineer',
                detectedStatus: 'Rejected',
                suggestedStatus: 'Rejected',
                isLifecycleRecovery: true,
            });
        });

        it('extracts company ("Solara", not recruiter name "Noa Levy") and role from Spark Hire Recruit / Comeet rejections', () => {
            const solara = extractGenericApplicationCandidate({
                from: 'Noa Levy <notifications@solaraenergy.comeet-notifications.com>',
                subject: 'Thanks for your recent interest in joining us at Solara',
                bodyText: [
                    'Reply above to continue the conversation with Noa Levy',
                    '. Sent by Spark Hire Recruit on behalf of Solara',
                    'Hi,',
                    'Thank you for your recent interest in joining us at Solara.',
                    'Unfortunately, the Junior AI Implementation Specialist opportunity for which you were under consideration is no longer open.',
                ].join('\n\n'),
                receivedAt: '2026-12-29T12:19:27.000Z',
            }, { classifiedStatus: 'Rejected' });

            expect(solara).toMatchObject({
                company: 'Solara',
                roleTitle: 'Junior AI Implementation Specialist',
                detectedStatus: 'Rejected',
                suggestedStatus: 'Rejected',
                isLifecycleRecovery: true,
            });
        });

        it('returns null for noise or unknown status emails', () => {
            expect(extractGenericApplicationCandidate({
                from: 'newsletter@acme.com',
                subject: 'Weekly newsletter',
                bodyText: 'Hello',
            }, { classifiedStatus: 'unknown' })).toBeNull();

            expect(extractGenericApplicationCandidate({
                from: 'jobalerts-noreply@linkedin.com',
                subject: 'PlexAI is hiring',
                bodyText: 'Alert',
            }, { classifiedStatus: 'Applied', isNoise: true })).toBeNull();
        });
    });

    describe('isFreshApplicationConfirmation', () => {
        it('returns true for Helfy Comeet receipt and LinkedIn confirmation, false for viewed and soft rejections', () => {
            expect(isFreshApplicationConfirmation({
                from: 'Helfy <no-reply@helfy.comeet-notifications.com>',
                subject: 'We Got It: Thanks for applying for Junior AI Full Stack Developer at Helfy',
                bodyText: "Hi Sagi, Thank you for applying for the Junior AI Full Stack Developer position at Helfy. We've received your application.",
            }, { classifiedStatus: 'Applied' })).toBe(true);

            expect(isFreshApplicationConfirmation({
                from: 'LinkedIn <jobs-noreply@linkedin.com>',
                subject: 'Your application was viewed by 4Cast',
                bodyText: 'trk=eml-email_jobs_job_application_viewed_01',
            }, { classifiedStatus: 'Applied' })).toBe(false);

            expect(isFreshApplicationConfirmation({
                from: 'Jeen.ai <no-reply@jeenai.comeet-notifications.com>',
                subject: 'Thank you for applying for the Full Stack Engineer position at Jeen.ai',
                bodyText: 'Thank you for applying. After careful consideration, we decided not to proceed.',
            }, { classifiedStatus: 'Applied' })).toBe(false);

            // Polite indirect rejection ("move forward with candidates whose experience more closely aligns")
            // must never pass as a fresh confirmation even if classifiedStatus were Applied.
            expect(isFreshApplicationConfirmation({
                from: 'Riverside <no-reply@careers.riverside.com>',
                subject: 'Your Application for Junior Software Engineer at Riverside',
                bodyText: "Dear Sagi, Thank you for applying for the Junior Software Engineer role at Riverside. After carefully reviewing your application, we’ve decided to move forward with candidates whose experience more closely aligns with the current needs of the role. While this isn’t the outcome you may have hoped for, we encourage you to stay in touch.",
            }, { classifiedStatus: 'Applied' })).toBe(false);
        });
    });
});
