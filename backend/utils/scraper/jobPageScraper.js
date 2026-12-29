'use strict';

const axios = require('axios');
const AppError = require('../AppError');
const {
    BROWSER_USER_AGENT,
    normalizeUrlCacheKey,
    getCachedFailure,
    recordCachedFailure,
    validateSafeHttpUrl,
    resolveShortenerRedirect,
} = require('./urlSecurity');
const { scheduleJinaRequest, buildJinaHeaders } = require('./jinaClient');
const {
    htmlToReadableText,
    cleanJinaMarkdown,
    isCookieConsentDump,
    isExpiredOrErrorJobPage,
    isNonJobMarketingHomepage,
    isCodeOrConfigDump,
    isJobDirectoryListing,
    isNonJobLinkedInUrl,
    isLinkedInCompanyPage,
    isAuthWallOrBlocked,
    sanitizeMetadataField,
} = require('./contentGuards');
const {
    extractLocationFromHeaderLines,
    extractRoleTitleFromMarkdown,
    validateExtractedJob,
    extractJobPostingJsonLd,
    extractHtmlTitle,
    extractHtmlSiteName,
    extractGreenhouseBoardTokenFromHtml,
    inferCompanyFallback,
    parseRoleAndCompanyFromTitle,
} = require('./metadataExtractors');
const {
    isLinkedInJobContent,
    extractLinkedInJobFromMarkdown,
} = require('./linkedinExtractor');
const { tryFetchPublicAtsJob } = require('./publicAtsFetcher');

/**
 * Scrape a single job posting page and return structured metadata + clean description text.
 * Strategy:
 * 1. Sanitize URL + resolve known shortener redirects + check negative cache.
 * 2. Stage 1 — Official public ATS & structured job-card endpoints.
 * 3. Stage 2 — Fast direct HTML fetch (404/410 expired detection, JSON-LD fast-path, embedded ATS token discovery).
 * 4. Stage 3 — Jina AI Reader fallback with universal EN/HE boilerplate stripping & quality guards.
 */
const scrapeJobPage = async (rawUrl) => {
    const initialUrl = validateSafeHttpUrl(rawUrl);
    const initialCacheKey = normalizeUrlCacheKey(initialUrl);

    const cachedInitial = getCachedFailure(initialCacheKey);
    if (cachedInitial) {
        const cachedErr = new AppError(cachedInitial.message, 422, cachedInitial.code);
        cachedErr.fromNegativeCache = true;
        throw cachedErr;
    }

    const cleanUrl = await resolveShortenerRedirect(initialUrl);
    const cacheKey = normalizeUrlCacheKey(cleanUrl);
    if (cacheKey !== initialCacheKey) {
        const cachedResolved = getCachedFailure(cacheKey);
        if (cachedResolved) {
            const cachedErr = new AppError(cachedResolved.message, 422, cachedResolved.code);
            cachedErr.fromNegativeCache = true;
            throw cachedErr;
        }
    }

    const recordBothCaches = (message, code) => {
        recordCachedFailure(initialCacheKey, message, code);
        if (cacheKey !== initialCacheKey) {
            recordCachedFailure(cacheKey, message, code);
        }
    };

    const MAX_DESC_LEN = 15000;
    const EXPIRED_MESSAGE = 'This job posting appears to be closed or no longer available.';
    const NON_JOB_PROFILE_MESSAGE =
        'This link points to a LinkedIn company or profile page rather than a specific job posting. Open a specific role and paste its direct link.';

    // ── Early reject: LinkedIn company/profile/feed URLs (not a job posting) ──
    if (isNonJobLinkedInUrl(cleanUrl)) {
        recordBothCaches(NON_JOB_PROFILE_MESSAGE, 'NOT_A_JOB_POSTING');
        throw new AppError(NON_JOB_PROFILE_MESSAGE, 422, 'NOT_A_JOB_POSTING');
    }

    // ── Stage 1: Official Public ATS & LinkedIn Guest Fast-Path ──
    const atsResult = await tryFetchPublicAtsJob(cleanUrl, MAX_DESC_LEN);
    if (atsResult?.expired) {
        recordBothCaches(EXPIRED_MESSAGE, 'JOB_EXPIRED');
        throw new AppError(EXPIRED_MESSAGE, 422, 'JOB_EXPIRED');
    }
    if (atsResult?.job) {
        return atsResult;
    }

    // ── Stage 2: Fast Direct HTML Fetch (404/410, JSON-LD, og:site_name, ATS embed discovery) ──
    let htmlJsonLd = null;
    let htmlText = '';
    let htmlTitle = '';
    let htmlSiteName = '';
    let htmlBlocked = false;
    let htmlExpired = false;
    let isDirectoryPage = false;
    let isCompanyProfilePage = false;

    const isLinkedInUrl = /(?:^|\.)linkedin\.com\/jobs/i.test(cleanUrl);
    if (!isLinkedInUrl) {
        try {
            const htmlRes = await axios.get(cleanUrl, {
                headers: {
                    'User-Agent': BROWSER_USER_AGENT,
                    Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
                },
                timeout: 6000,
                maxContentLength: 2 * 1024 * 1024,
            });
            if (htmlRes?.status === 200 && typeof htmlRes.data === 'string') {
                const rawHtml = htmlRes.data;
                htmlTitle = extractHtmlTitle(rawHtml);
                htmlSiteName = extractHtmlSiteName(rawHtml);
                htmlJsonLd = extractJobPostingJsonLd(rawHtml);

                if (htmlJsonLd && htmlJsonLd.description) {
                    const parsedTitle = parseRoleAndCompanyFromTitle(htmlTitle, cleanUrl, htmlSiteName);
                    const jsonLdCandidate = validateExtractedJob(
                        {
                            roleTitle: htmlJsonLd.roleTitle || parsedTitle.roleTitle,
                            company: htmlJsonLd.company || parsedTitle.company || inferCompanyFallback(cleanUrl, '', htmlSiteName),
                            location: htmlJsonLd.location || parsedTitle.location || '',
                            jobLink: cleanUrl,
                            description: htmlJsonLd.description.slice(0, MAX_DESC_LEN),
                        },
                        { structured: true }
                    );
                    if (jsonLdCandidate) {
                        return { source: 'jsonld', job: jsonLdCandidate, warning: null };
                    }
                }

                const ghTokenFromHtml = extractGreenhouseBoardTokenFromHtml(rawHtml);
                if (ghTokenFromHtml && /[?&]gh_jid=\d+/i.test(cleanUrl)) {
                    const embeddedGh = await tryFetchPublicAtsJob(cleanUrl, MAX_DESC_LEN, {
                        greenhouseBoardHint: ghTokenFromHtml,
                    });
                    if (embeddedGh?.expired) {
                        recordBothCaches(EXPIRED_MESSAGE, 'JOB_EXPIRED');
                        throw new AppError(EXPIRED_MESSAGE, 422, 'JOB_EXPIRED');
                    }
                    if (embeddedGh?.job) {
                        return embeddedGh;
                    }
                }

                htmlText = cleanJinaMarkdown(htmlToReadableText(rawHtml));
                if (isExpiredOrErrorJobPage(htmlText, htmlTitle)) {
                    htmlExpired = true;
                } else if (isLinkedInCompanyPage(htmlText)) {
                    isCompanyProfilePage = true;
                } else if (isJobDirectoryListing(htmlText, htmlTitle)) {
                    isDirectoryPage = true;
                } else {
                    htmlBlocked =
                        isAuthWallOrBlocked(htmlText, htmlTitle) ||
                        isCookieConsentDump(htmlText) ||
                        isCodeOrConfigDump(htmlText);
                }
            }
        } catch (err) {
            if (err instanceof AppError) throw err;
            const status = err?.response?.status;
            if (status === 404 || status === 410) {
                recordBothCaches(EXPIRED_MESSAGE, 'JOB_EXPIRED');
                throw new AppError(EXPIRED_MESSAGE, 422, 'JOB_EXPIRED');
            }
        }
    }

    // ── Stage 3: Jina AI Reader Fallback ──
    let jinaContent = '';
    let jinaTitle = '';
    let jinaMeta = { roleTitle: '', company: '', location: '' };
    let jinaBlocked = false;
    let jinaExpired = false;

    try {
        const jinaUrl = `https://r.jina.ai/${cleanUrl}`;
        const fetchJina = (extraHeaders = {}) =>
            scheduleJinaRequest(
                () =>
                    axios.get(jinaUrl, {
                        headers: buildJinaHeaders({
                            Accept: 'application/json',
                            'X-Return-Format': 'markdown',
                            ...extraHeaders,
                        }),
                        timeout: 25000,
                    }),
                { priority: 'high' }
            );

        let jinaRes = await fetchJina();

        // Retry once with caching opt-out when Jina returns an empty/unloaded cached SPA snapshot (e.g. HiBob)
        if (
            jinaRes?.status === 200 &&
            typeof jinaRes.data === 'object' &&
            jinaRes.data?.data &&
            String(jinaRes.data.data.content || '').trim().length < 50 &&
            /cached\s+snapshot|not\s+yet\s+fully\s+loaded/i.test(String(jinaRes.data.data.warning || ''))
        ) {
            try {
                const freshRes = await fetchJina({ 'X-No-Cache': 'true' });
                if (freshRes?.status === 200 && freshRes.data) {
                    jinaRes = freshRes;
                }
            } catch {
                // Keep initial response
            }
        }

        if (jinaRes?.status === 200 && jinaRes.data) {
            let rawMarkdown = '';
            if (typeof jinaRes.data === 'object' && jinaRes.data.data) {
                jinaTitle = String(jinaRes.data.data.title || '').trim();
                rawMarkdown = String(jinaRes.data.data.content || '');
            } else if (typeof jinaRes.data === 'string') {
                const titleLine = jinaRes.data.match(/^Title:\s*(.+)$/im);
                jinaTitle = titleLine ? titleLine[1].trim() : '';
                rawMarkdown = jinaRes.data;
            }

            if (isLinkedInJobContent(cleanUrl, rawMarkdown)) {
                const liParsed = extractLinkedInJobFromMarkdown(rawMarkdown, jinaTitle);
                jinaContent = liParsed.description;
                jinaMeta = {
                    roleTitle: liParsed.roleTitle,
                    company: liParsed.company,
                    location: liParsed.location,
                };
                jinaBlocked = !jinaContent || isAuthWallOrBlocked(jinaContent, jinaTitle);
            } else if (isExpiredOrErrorJobPage(rawMarkdown, jinaTitle)) {
                jinaContent = '';
                jinaExpired = true;
            } else if (isCookieConsentDump(rawMarkdown) || isCodeOrConfigDump(rawMarkdown)) {
                jinaContent = '';
                jinaBlocked = true;
            } else if (isLinkedInCompanyPage(rawMarkdown)) {
                jinaContent = '';
                isCompanyProfilePage = true;
            } else if (isJobDirectoryListing(rawMarkdown, jinaTitle)) {
                jinaContent = '';
                isDirectoryPage = true;
            } else {
                const cleanedMd = cleanJinaMarkdown(rawMarkdown);
                if (isExpiredOrErrorJobPage(cleanedMd, jinaTitle) || isNonJobMarketingHomepage(cleanedMd, jinaTitle, cleanUrl)) {
                    jinaContent = '';
                    jinaExpired = true;
                } else {
                    jinaContent = cleanedMd;
                    const fallbackCompany = inferCompanyFallback(cleanUrl, rawMarkdown, htmlSiteName);
                    const parsedTitle = parseRoleAndCompanyFromTitle(jinaTitle || htmlTitle, cleanUrl, fallbackCompany);
                    const resolvedCompany = parsedTitle.company || fallbackCompany;
                    const resolvedRoleTitle =
                        sanitizeMetadataField(parsedTitle.roleTitle, { isRole: true }) ||
                        extractRoleTitleFromMarkdown(jinaContent, resolvedCompany);
                    const headerLoc =
                        parsedTitle.location ||
                        extractLocationFromHeaderLines(jinaContent, {
                            roleTitle: resolvedRoleTitle,
                            company: resolvedCompany,
                        });
                    jinaMeta = {
                        roleTitle: resolvedRoleTitle,
                        company: resolvedCompany,
                        location: headerLoc,
                    };
                    jinaBlocked = isAuthWallOrBlocked(jinaContent, jinaTitle);
                }
            }
        }
    } catch {
        // Jina failed -> fall back to Stage 2 static HTML text if available
    }

    const jinaCandidate = !jinaBlocked && !jinaExpired && !isDirectoryPage && !isCompanyProfilePage
        ? validateExtractedJob(
              {
                  roleTitle: jinaMeta.roleTitle,
                  company: jinaMeta.company,
                  location: jinaMeta.location,
                  jobLink: cleanUrl,
                  description: jinaContent.slice(0, MAX_DESC_LEN),
              },
              { structured: false }
          )
        : null;

    if (jinaCandidate) {
        return { source: 'jina', job: jinaCandidate, warning: null };
    }

    if (htmlText && !htmlBlocked && !htmlExpired && !isDirectoryPage && !isCompanyProfilePage && !isNonJobMarketingHomepage(htmlText, htmlTitle, cleanUrl)) {
        const fallbackCompany = inferCompanyFallback(cleanUrl, htmlText, htmlSiteName);
        const parsedTitle = parseRoleAndCompanyFromTitle(htmlTitle, cleanUrl, fallbackCompany);
        const resolvedCompany = htmlJsonLd?.company || parsedTitle.company || fallbackCompany;
        const resolvedRoleTitle =
            htmlJsonLd?.roleTitle ||
            sanitizeMetadataField(parsedTitle.roleTitle, { isRole: true }) ||
            extractRoleTitleFromMarkdown(htmlText, resolvedCompany);
        const htmlCandidate = validateExtractedJob(
            {
                roleTitle: resolvedRoleTitle,
                company: resolvedCompany,
                location:
                    htmlJsonLd?.location ||
                    parsedTitle.location ||
                    extractLocationFromHeaderLines(htmlText, {
                        roleTitle: resolvedRoleTitle,
                        company: resolvedCompany,
                    }),
                jobLink: cleanUrl,
                description: htmlText.slice(0, MAX_DESC_LEN),
            },
            { structured: false }
        );
        if (htmlCandidate) {
            return { source: 'html', job: htmlCandidate, warning: null };
        }
    }

    const isExpired = jinaExpired || htmlExpired;
    const errorCode = isCompanyProfilePage
        ? 'NOT_A_JOB_POSTING'
        : isExpired
            ? 'JOB_EXPIRED'
            : 'SITE_NOT_FETCHABLE';
    const errorMessage = isCompanyProfilePage
        ? NON_JOB_PROFILE_MESSAGE
        : isDirectoryPage
            ? 'This link appears to be a careers listing page rather than a specific job posting. Open a specific role and paste its direct link.'
            : isExpired
                ? EXPIRED_MESSAGE
                : jinaBlocked || htmlBlocked
                    ? 'This job page requires login or blocked automated scraping (bot/security check). Please paste or fill in the job details manually.'
                    : 'Could not extract job details from this URL. Please paste or fill in the job details manually.';

    recordBothCaches(errorMessage, errorCode);
    throw new AppError(errorMessage, 422, errorCode);
};

module.exports = {
    scrapeJobPage,
};
