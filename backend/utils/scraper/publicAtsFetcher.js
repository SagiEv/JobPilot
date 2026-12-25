'use strict';

const axios = require('axios');
const { BROWSER_USER_AGENT } = require('./urlSecurity');
const { decodeHtmlEntities, htmlToReadableText } = require('./contentGuards');
const {
    GENERIC_ATS_HOST_STEMS,
    humanizeSlug,
    validateExtractedJob,
} = require('./metadataExtractors');
const { extractLinkedInGuestHtml } = require('./linkedinExtractor');

/**
 * General public ATS JSON endpoints (documented, unauthenticated job-board APIs).
 * Only invoked when the URL explicitly matches a supported public ATS job URL.
 */
const fetchGreenhouseJob = async (boardToken, jobId, cleanUrl, maxDescLen, { strictExpiry = false } = {}) => {
    try {
        const res = await axios.get(
            `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(boardToken)}/jobs/${encodeURIComponent(jobId)}`,
            { timeout: 8000 }
        );
        const data = res?.data;
        if (res?.status === 200 && data && data.content) {
            const candidate = validateExtractedJob(
                {
                    roleTitle: decodeHtmlEntities(data.title || ''),
                    company: decodeHtmlEntities(data.company_name || humanizeSlug(boardToken)),
                    location: decodeHtmlEntities(data.location?.name || ''),
                    jobLink: cleanUrl,
                    description: htmlToReadableText(decodeHtmlEntities(data.content)).slice(0, maxDescLen),
                },
                { structured: true }
            );
            if (candidate) {
                return { source: 'ats_api', job: candidate, warning: null };
            }
        }
    } catch (err) {
        if (strictExpiry && (err?.response?.status === 404 || err?.response?.status === 410)) {
            return { expired: true };
        }
    }
    return null;
};

/**
 * General public ATS JSON & structured job-card endpoints (documented, unauthenticated).
 * Only invoked when the URL explicitly matches a supported public ATS / job-card URL.
 */
const tryFetchPublicAtsJob = async (cleanUrl, maxDescLen, { greenhouseBoardHint = '' } = {}) => {
    let parsed;
    try {
        parsed = new URL(cleanUrl);
    } catch {
        return null;
    }

    const host = parsed.hostname.toLowerCase();

    // 0. LinkedIn public guest job card: linkedin.com/jobs/view/<id> or ?currentJobId=<id>
    if (/(?:^|\.)linkedin\.com$/i.test(host) && /\/jobs/i.test(parsed.pathname)) {
        const viewMatch = parsed.pathname.match(/\/jobs\/view\/(?:[^/?#]*-)?(\d+)/i);
        const liJobId = viewMatch?.[1] || parsed.searchParams.get('currentJobId');
        if (liJobId && /^\d+$/.test(liJobId)) {
            try {
                const res = await axios.get(
                    `https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/${liJobId}`,
                    {
                        headers: { 'User-Agent': BROWSER_USER_AGENT, Accept: 'text/html' },
                        timeout: 8000,
                    }
                );
                if (res?.status === 200 && typeof res.data === 'string') {
                    const candidate = extractLinkedInGuestHtml(res.data, cleanUrl, maxDescLen);
                    if (candidate) {
                        return { source: 'linkedin_guest', job: candidate, warning: null };
                    }
                }
            } catch (err) {
                if (err?.response?.status === 404 || err?.response?.status === 410) {
                    return { expired: true };
                }
            }
        }
        return null;
    }

    // 1a. Greenhouse Direct: boards.greenhouse.io/<board>/jobs/<id> or job-boards(.eu).greenhouse.io/<board>/jobs/<id>
    const ghMatch = cleanUrl.match(/^https?:\/\/(?:job-)?boards(?:\.eu)?\.greenhouse\.io\/([^/?#]+)\/jobs\/(\d+)/i);
    if (ghMatch) {
        const [, boardToken, jobId] = ghMatch;
        return fetchGreenhouseJob(boardToken, jobId, cleanUrl, maxDescLen, { strictExpiry: true });
    }

    // 1b. Greenhouse Embedded on custom company domains via ?gh_jid=<id>
    const ghJid = parsed.searchParams.get('gh_jid');
    if (ghJid && /^\d+$/.test(ghJid)) {
        const hostLabels = host.replace(/^www\./, '').split('.');
        const guessedToken = hostLabels.length >= 2 ? hostLabels[hostLabels.length - 2] : '';
        const tokenToTry = greenhouseBoardHint || guessedToken;
        if (tokenToTry && !GENERIC_ATS_HOST_STEMS.has(tokenToTry)) {
            const ghRes = await fetchGreenhouseJob(tokenToTry, ghJid, cleanUrl, maxDescLen, {
                strictExpiry: Boolean(greenhouseBoardHint),
            });
            if (ghRes) return ghRes;
        }
    }

    // 2. Lever: jobs(.eu).lever.co/<company>/<uuid>
    const leverMatch = cleanUrl.match(/^https?:\/\/jobs(?:\.eu)?\.lever\.co\/([^/?#]+)\/([a-f0-9-]{8,})/i);
    if (leverMatch) {
        try {
            const [, companySlug, postingId] = leverMatch;
            const res = await axios.get(`https://api.lever.co/v0/postings/${encodeURIComponent(companySlug)}/${encodeURIComponent(postingId)}`, {
                timeout: 8000,
            });
            const data = res?.data;
            if (res?.status === 200 && data && (data.descriptionPlain || data.description)) {
                const listSections = Array.isArray(data.lists)
                    ? data.lists
                          .map((l) => `${l.text || ''}\n${htmlToReadableText(l.content || '')}`.trim())
                          .filter(Boolean)
                    : [];
                const combinedDesc = [
                    data.descriptionPlain || htmlToReadableText(data.description || ''),
                    ...listSections,
                    data.additionalPlain || htmlToReadableText(data.additional || ''),
                ]
                    .filter(Boolean)
                    .join('\n\n');

                const candidate = validateExtractedJob(
                    {
                        roleTitle: decodeHtmlEntities(data.text || ''),
                        company: humanizeSlug(companySlug),
                        location: decodeHtmlEntities(data.categories?.location || ''),
                        jobLink: cleanUrl,
                        description: combinedDesc.slice(0, maxDescLen),
                    },
                    { structured: true }
                );
                if (candidate) {
                    return { source: 'ats_api', job: candidate, warning: null };
                }
            }
        } catch (err) {
            if (err?.response?.status === 404 || err?.response?.status === 410) {
                return { expired: true };
            }
        }
    }

    // 3. SmartRecruiters: jobs.smartrecruiters.com/<company>/<postingId>
    const srMatch = cleanUrl.match(/^https?:\/\/jobs\.smartrecruiters\.com\/([^/?#]+)\/(\d+[^/?#]*)/i);
    if (srMatch) {
        try {
            const [, companySlug, rawPostingId] = srMatch;
            const postingId = rawPostingId.split('-')[0];
            const res = await axios.get(
                `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(companySlug)}/postings/${encodeURIComponent(postingId)}`,
                { timeout: 8000 }
            );
            const data = res?.data;
            const sections = data?.jobAd?.sections;
            if (res?.status === 200 && data && sections) {
                const descParts = [
                    sections.companyDescription?.text,
                    sections.jobDescription?.text,
                    sections.qualifications?.text,
                    sections.additionalInformation?.text,
                ]
                    .filter(Boolean)
                    .map((html) => htmlToReadableText(html));
                const loc = [data.location?.city, data.location?.region, data.location?.country]
                    .filter(Boolean)
                    .join(', ');
                const candidate = validateExtractedJob(
                    {
                        roleTitle: decodeHtmlEntities(data.name || ''),
                        company: decodeHtmlEntities(data.company?.name || humanizeSlug(companySlug)),
                        location: decodeHtmlEntities(loc),
                        jobLink: cleanUrl,
                        description: descParts.join('\n\n').slice(0, maxDescLen),
                    },
                    { structured: true }
                );
                if (candidate) {
                    return { source: 'ats_api', job: candidate, warning: null };
                }
            }
        } catch (err) {
            if (err?.response?.status === 404 || err?.response?.status === 410) {
                return { expired: true };
            }
        }
    }

    // 4. Ashby: jobs.ashbyhq.com/<org>/<uuid>
    const ashbyMatch = cleanUrl.match(/^https?:\/\/jobs\.ashbyhq\.com\/([^/?#]+)\/([a-f0-9-]{8,})/i);
    if (ashbyMatch) {
        try {
            const [, orgSlug, jobUuid] = ashbyMatch;
            const res = await axios.get(
                `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(orgSlug)}`,
                { timeout: 8000 }
            );
            const jobs = res?.data?.jobs;
            if (res?.status === 200 && Array.isArray(jobs)) {
                const match = jobs.find((j) => String(j.id || '').toLowerCase() === jobUuid.toLowerCase());
                if (match) {
                    const desc = match.descriptionPlain || htmlToReadableText(match.descriptionHtml || '');
                    const candidate = validateExtractedJob(
                        {
                            roleTitle: decodeHtmlEntities(match.title || ''),
                            company: decodeHtmlEntities(res.data?.organizationName || humanizeSlug(orgSlug)),
                            location: decodeHtmlEntities(match.location || ''),
                            jobLink: cleanUrl,
                            description: desc.slice(0, maxDescLen),
                        },
                        { structured: true }
                    );
                    if (candidate) {
                        return { source: 'ats_api', job: candidate, warning: null };
                    }
                } else if (jobs.length > 0) {
                    return { expired: true };
                }
            }
        } catch (err) {
            if (err?.response?.status === 404 || err?.response?.status === 410) {
                return { expired: true };
            }
        }
    }

    // 5. Workable: apply.workable.com/<org>/j/<shortcode>
    const workableMatch = cleanUrl.match(/^https?:\/\/apply\.workable\.com\/([^/?#]+)\/j\/([a-z0-9]+)/i);
    if (workableMatch) {
        try {
            const [, orgSlug, shortcode] = workableMatch;
            const res = await axios.get(
                `https://apply.workable.com/api/v2/accounts/${encodeURIComponent(orgSlug)}/jobs/${encodeURIComponent(shortcode)}`,
                { headers: { Accept: 'application/json' }, timeout: 8000 }
            );
            const data = res?.data;
            if (res?.status === 200 && data && data.description) {
                const descParts = [data.description, data.requirements, data.benefits]
                    .filter(Boolean)
                    .map((html) => htmlToReadableText(html));
                const loc = data.location
                    ? [data.location.city, data.location.region, data.location.country].filter(Boolean).join(', ')
                    : '';
                const candidate = validateExtractedJob(
                    {
                        roleTitle: decodeHtmlEntities(data.title || ''),
                        company: decodeHtmlEntities(data.company?.name || humanizeSlug(orgSlug)),
                        location: decodeHtmlEntities(loc),
                        jobLink: cleanUrl,
                        description: descParts.join('\n\n').slice(0, maxDescLen),
                    },
                    { structured: true }
                );
                if (candidate) {
                    return { source: 'ats_api', job: candidate, warning: null };
                }
            }
        } catch (err) {
            if (err?.response?.status === 404 || err?.response?.status === 410) {
                return { expired: true };
            }
        }
    }

    // 6. Eightfold PCS: <tenant>.eightfold.ai/careers/job/<id> OR white-label hosts with /careers/job/<id>?domain=<d> or /careers?...&domain=<d>&pid=<id>
    let efHost = '';
    let efJobId = '';
    let efDomain = '';

    const efDirectMatch = cleanUrl.match(/^https?:\/\/([a-z0-9-]+)\.eightfold\.ai\/careers\/job\/(\d+)/i);
    if (efDirectMatch) {
        efHost = `${efDirectMatch[1]}.eightfold.ai`;
        efJobId = efDirectMatch[2];
        efDomain = parsed.searchParams.get('domain') || `${efDirectMatch[1]}.com`;
    } else if (parsed.searchParams.get('domain')) {
        const pathJobMatch = parsed.pathname.match(/\/careers\/job\/(\d+)/i);
        const pidParam = parsed.searchParams.get('pid');
        const idCandidate = pathJobMatch?.[1] || (pidParam && /^\d+$/.test(pidParam) ? pidParam : '');
        if (idCandidate) {
            efHost = host;
            efJobId = idCandidate;
            efDomain = parsed.searchParams.get('domain');
        }
    }

    if (efHost && efJobId && efDomain) {
        try {
            const res = await axios.get(
                `https://${efHost}/api/apply/v2/jobs/${encodeURIComponent(efJobId)}?domain=${encodeURIComponent(efDomain)}`,
                {
                    headers: { Accept: 'application/json', 'User-Agent': BROWSER_USER_AGENT },
                    timeout: 8000,
                }
            );
            const data = res?.data;
            const rawDesc = data?.job_description || data?.description || '';
            if (res?.status === 200 && data && rawDesc) {
                const companyStem = efDomain.replace(/^www\./i, '').split('.')[0];
                const candidate = validateExtractedJob(
                    {
                        roleTitle: decodeHtmlEntities(data.name || data.title || ''),
                        company: humanizeSlug(companyStem),
                        location: decodeHtmlEntities(
                            Array.isArray(data.locations) ? data.locations[0] : (data.location || '')
                        ),
                        jobLink: cleanUrl,
                        description: htmlToReadableText(rawDesc).slice(0, maxDescLen),
                    },
                    { structured: true }
                );
                if (candidate) {
                    return { source: 'ats_api', job: candidate, warning: null };
                }
            }
        } catch (err) {
            if (err?.response?.status === 404 || err?.response?.status === 410) {
                return { expired: true };
            }
        }
    }

    return null;
};

module.exports = {
    fetchGreenhouseJob,
    tryFetchPublicAtsJob,
};
