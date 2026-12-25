'use strict';

/**
 * Public facade for JobPilot web scraping utilities.
 * Implementation is split into focused modules under `utils/scraper/`.
 */
const {
    validateSafeHttpUrl,
    clearFailedUrlCache,
    normalizeUrlCacheKey,
    canonicalizeJobUrl,
} = require('./scraper/urlSecurity');
const {
    scheduleJinaRequest,
    configureJinaPacer,
} = require('./scraper/jinaClient');
const {
    isAuthWallOrBlocked,
    isExpiredOrErrorJobPage,
} = require('./scraper/contentGuards');
const {
    validateExtractedJob,
    parseRoleAndCompanyFromTitle,
    normalizeLocation,
} = require('./scraper/metadataExtractors');
const {
    extractLinkedInJobFromMarkdown,
    extractLinkedInGuestHtml,
} = require('./scraper/linkedinExtractor');
const { scrapeJobPage } = require('./scraper/jobPageScraper');
const { scrapeCareerLinks } = require('./scraper/careerLinksScraper');

module.exports = {
    scrapeCareerLinks,
    scrapeJobPage,
    validateSafeHttpUrl,
    isAuthWallOrBlocked,
    isExpiredOrErrorJobPage,
    validateExtractedJob,
    parseRoleAndCompanyFromTitle,
    extractLinkedInJobFromMarkdown,
    extractLinkedInGuestHtml,
    normalizeLocation,
    clearFailedUrlCache,
    normalizeUrlCacheKey,
    canonicalizeJobUrl,
    scheduleJinaRequest,
    configureJinaPacer,
};
