'use strict';

const {
    STRONG_REJECTION_KEYWORDS,
    STATUS_KEYWORDS,
    CONFIRMATION_SUPPRESSORS,
    EXPLICIT_INVITE_SIGNALS,
    CALENDAR_INVITE_MARKERS,
    VIDEO_MEETING_LINKS,
    HARD_INTERVIEW_NEGATIVE_GUARDS,
    SOFT_INTERVIEW_NEGATIVE_GUARDS,
    ACKNOWLEDGMENT_SUBJECT_PATTERN,
    OFFER_REFERRAL_SUPPRESSORS,
} = require('./rules');
const { normalizeText } = require('./extractors');

/**
 * Detect status category from email text using keyword dictionaries.
 * Priority order: Offer > Rejected > Interviewing > Assessment > Screening > Applied
 */
function detectStatus(rawText, rawSubject = '') {
    const text = normalizeText(rawText);
    if (!text) return 'unknown';

    const normSubj = normalizeText(rawSubject);
    const isAcknowledgmentSubject = Boolean(normSubj) && ACKNOWLEDGMENT_SUBJECT_PATTERN.test(normSubj);

    const STATUS_PRIORITY = {
        Offer: 100,
        Rejected: 80,
        Interviewing: 60,
        Assessment: 40,
        Screening: 30,
        Applied: 10,
    };

    const hitCounts = {};
    for (const [status, keywords] of Object.entries(STATUS_KEYWORDS)) {
        hitCounts[status] = keywords.filter((kw) => text.includes(kw)).length;
    }

    const hasStrongRejection = STRONG_REJECTION_KEYWORDS.some((kw) => text.includes(kw));
    const hasConfirmationSignal = CONFIRMATION_SUPPRESSORS.some((phrase) => text.includes(phrase));
    const hasExplicitInvite = EXPLICIT_INVITE_SIGNALS.some((sig) => text.includes(sig));
    const hasHardInterviewBlock = HARD_INTERVIEW_NEGATIVE_GUARDS.some((p) => text.includes(p));

    // Calendar invite + video-meeting link fallback (catches typoed invites like "הזמנה: Inetrview @Co")
    if (hitCounts.Interviewing === 0 && !hasHardInterviewBlock && !hasConfirmationSignal && !isAcknowledgmentSubject) {
        const hasCalendarMarker = CALENDAR_INVITE_MARKERS.some((m) => text.includes(m));
        const hasVideoLink = VIDEO_MEETING_LINKS.some((l) => text.includes(l));
        if (hasCalendarMarker && hasVideoLink) {
            hitCounts.Interviewing = 1;
        }
    }

    // Guard 1: Referral emails should not trigger Offer
    if (hitCounts.Offer > 0 && OFFER_REFERRAL_SUPPRESSORS.some((p) => text.includes(p))) {
        const hasFormalOffer = ['offer letter', 'formal offer', 'employment agreement'].some((p) => text.includes(p));
        if (!hasFormalOffer) hitCounts.Offer = 0;
    }

    // Guard 2: Non-interview contexts containing the word "interview"
    if (hitCounts.Interviewing > 0) {
        if (hasHardInterviewBlock) {
            hitCounts.Interviewing = 0;
        } else if (
            !hasExplicitInvite &&
            (isAcknowledgmentSubject || SOFT_INTERVIEW_NEGATIVE_GUARDS.some((p) => text.includes(p)))
        ) {
            hitCounts.Interviewing = 0;
        }
    }

    // Rule 1: Strict confirmation receipt suppresses soft Rejected & soft Interviewing mentions
    if (hasConfirmationSignal) {
        if (!hasStrongRejection && hitCounts.Rejected > 0) {
            hitCounts.Rejected = 0;
        }
        if (!hasExplicitInvite && hitCounts.Interviewing > 0) {
            hitCounts.Interviewing = 0;
        }
    }

    // Rule 2: Applied vs Rejected conflict
    if (hitCounts.Applied > 0 && hitCounts.Rejected > 0) {
        if (hasStrongRejection) {
            hitCounts.Applied = 0;
        } else {
            hitCounts.Rejected = 0;
        }
    }

    let bestStatus = 'unknown';
    let bestScore = 0;

    for (const [status, hits] of Object.entries(hitCounts)) {
        if (hits > 0) {
            const score = STATUS_PRIORITY[status] + (hits * 2);
            if (score > bestScore) {
                bestScore = score;
                bestStatus = status;
            }
        }
    }

    return bestStatus;
}

module.exports = {
    detectStatus,
};
