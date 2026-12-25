'use strict';

/**
 * Public facade for JobPilot email classification.
 * Implementation is split into focused modules under `services/emailClassifier/`:
 * - `rules.js`: EN/HE status dictionaries, noise lists, ATS domains
 * - `extractors.js`: text/company normalization, domain/subject/job-ID extractors, noise guard
 * - `statusDetector.js`: status scoring & conflict resolution
 * - `matcher.js`: email-to-application candidate scoring & ambiguity guard
 */
const {
    normalizeCompany,
    normalizeText,
    extractDomain,
    extractCompanyFromSubject,
    extractJobId,
    extractJobIds,
    extractLinkedInTemplate,
    isNoiseEmail,
} = require('./emailClassifier/extractors');
const { detectStatus } = require('./emailClassifier/statusDetector');
const { classifyEmail } = require('./emailClassifier/matcher');

module.exports = {
    classifyEmail,
    normalizeCompany,
    normalizeText,
    extractDomain,
    extractCompanyFromSubject,
    extractJobId,
    extractJobIds,
    extractLinkedInTemplate,
    isNoiseEmail,
    detectStatus,
};
