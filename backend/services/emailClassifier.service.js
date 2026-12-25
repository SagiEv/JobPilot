const stringSimilarity = require('string-similarity');
const { extractLinkedInJobId } = require('../utils/emailApplicationExtractor.util');

// ── Text normalization ───────────────────────────────────────────────────────
const HTML_ENTITY_MAP = {
    '&nbsp;': ' ',
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&apos;': "'",
    '&#39;': "'",
    '&#x27;': "'",
    '&rsquo;': "'",
    '&lsquo;': "'",
    '&rdquo;': '"',
    '&ldquo;': '"',
    '&ndash;': '-',
    '&mdash;': '-',
};

function normalizeText(str) {
    if (!str) return '';
    return String(str)
        .replace(/&(?:nbsp|amp|lt|gt|quot|apos|#39|#x27|rsquo|lsquo|rdquo|ldquo|ndash|mdash);/gi, (m) => HTML_ENTITY_MAP[m.toLowerCase()] || ' ')
        .replace(/&#(\d+);/g, (_, code) => {
            const n = Number(code);
            return Number.isFinite(n) && n >= 32 && n <= 126 ? String.fromCharCode(n) : ' ';
        })
        .replace(/[\u2018\u2019\u2032]/g, "'")
        .replace(/[\u201C\u201D]/g, '"')
        .replace(/[\u2013\u2014]/g, '-')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
}

// ── Noise / non-application filtering ────────────────────────────────────────
const NOISE_SENDER_ADDRESSES = new Set([
    'jobalerts-noreply@linkedin.com',
    'messages-noreply@linkedin.com',
    'notifications-noreply@linkedin.com',
    'messaging-digest-noreply@linkedin.com',
    'invitations@linkedin.com',
    'updates-noreply@linkedin.com',
    'newsletters-noreply@linkedin.com',
    'editors-noreply@linkedin.com',
    'groups-noreply@linkedin.com',
    'notifications@github.com',
    'noreply@github.com',
    'info@glassdoor.com',
    'donotreply@match.indeed.com',
    'info@jobify360.co.il',
]);

const NOISE_SENDER_DOMAINS = new Set([
    'github.com',
    'secrethunter.io',
    'jobify360.co.il',
]);

const ACCOUNT_SETUP_NOISE_SUBJECT_PATTERNS = [
    /^(?:reset your password|verify your (?:candidate )?account|confirm your email|activate your (?:candidate )?account|welcome to .+?'s career site)/i,
    /^(?:your )?(?:one-time[- ]passcode|one-time password|verification code|security code|login code|otp\b)/i,
];

const PERSONAL_EMAIL_DOMAINS = new Set([
    'gmail', 'yahoo', 'outlook', 'hotmail', 'icloud', 'live', 'msn', 'aol', 'proton', 'protonmail',
]);

// LinkedIn embedded template prefixes (from lipi= / trk=eml- URL params)
const LINKEDIN_NOISE_TEMPLATE_PREFIXES = [
    'email_job_alert',
    'email_jobs_viewed_job_reminder',
    'email_jobs_saved_job_reminder',
    'email_jobs_facet_suggestions',
    'email_jobs_qualification_board',
    'email_jobs_weekly_saved_jobs',
    'email_jobs_first_time_job_seeker',
    'b2_professional_identity_digest',
    'email_member_message',
    'email_notification_single_search_appearance',
    'email_notification_digest',
    'email_accept_invite',
    'email_m2m_invite',
];

const AGGREGATOR_NOISE_SUBJECT_PATTERNS = [
    /^(?:new jobs similar to|jobs similar to|top job picks|new job match|\d+\s+new job matches)/i,
    /^.+?,\s*(?:apply (?:now )?to|don't forget to complete your application|your job's expiring|looking for a new job)/i,
    /^.+?\s+is hiring(?:\b|:)/i,
    /^new jobs? (?:at|for you)/i,
    /^you may be a fit for\b/i,
    /\band \d+ other jobs you may be interested in\b/i,
];

const AGGREGATOR_NOISE_BODY_PHRASES = [
    'your job alert for',
    'your saved job at',
    'jobs that match your profile',
    'expand your search',
    'recommendations based on your activity',
    'new jobs match your preferences',
    'a new job matches your preferences',
    'this is based on your alert for',
    'it looks like your background could be a match',
    'please submit a quick application if you have any interest',
];

// ── Status keyword dictionaries ──────────────────────────────────────────────
const STRONG_REJECTION_KEYWORDS = [
    'unfortunately',
    'not moving forward',
    'not to move forward',
    'decided not to move forward',
    "won't be moving forward",
    'will not be moving forward',
    "won't be able to move forward",
    'will not be able to move forward',
    'unable to move you forward',
    'unable to move forward',
    'cannot move forward',
    "can't move forward",
    'chosen not to move forward',
    'will not be advancing',
    "won't be advancing",
    'not advancing',
    'decided not to proceed',
    'not to proceed',
    'unable to proceed',
    'will not be proceeding',
    "won't be proceeding",
    'will not be pursuing',
    'not be pursuing',
    'not progressing',
    "won't be progressing",
    'will not be progressing',
    'unable to progress',
    'no longer under consideration',
    'no longer being considered',
    'not under consideration',
    'have not met the requirements',
    "haven't met the requirements",
    'other candidates',
    'another candidate',
    'pursue other candidates',
    'moving ahead with other candidates',
    'move ahead with other candidates',
    'other applicants',
    'another applicant',
    'regret to inform',
    'not selected',
    'not been selected',
    'have not been selected',
    'not been chosen',
    'position has been filled',
    'role has been filled',
    'role was recently closed',
    'position has been closed',
    'position has now been closed',
    'position has recently been closed',
    'has been closed/filled',
    'has been closed or filled',
    'position closed',
    'position is now closed',
    'role has been closed',
    'search for this role has been canceled',
    'search for this role has been cancelled',
    'role has been canceled',
    'role has been cancelled',
    'is no longer open',
    'no longer open',
    'is no longer relevant',
    'not a fit',
    'not quite the right fit',
    'not the right fit',
    "didn't find it to be a good match",
    'did not find it to be a good match',
    'not a good match',
    // Hebrew explicit rejection phrases
    'בחרנו לא להתקדם',
    'לא להתקדם בתהליך',
    'לא נמשיך בתהליך',
    'הוחלט שלא להתקדם',
    'הוחלט לא להתקדם',
    'תהליך הגיוס למשרה זו הסתיים',
    'המשרה נסגרה',
    'לא נמצאה התאמה',
    'מועמדים אחרים',
    'לצערנו',
];

const STATUS_KEYWORDS = {
    Interviewing: [
        'interview', 'schedule an interview', 'schedule a call', 'schedule a meeting',
        'schedule your', 'scheduling your', 'call with', 'meet with', 'zoom link',
        'teams meeting', 'phone screen', 'on-site interview', 'onsite interview',
        'in-person interview', 'virtual interview', 'calendar invite',
        'interview slot', 'book a time', 'interview availability',
        // Hebrew interview phrases
        'ראיון', 'ריאיון', 'זימון לראיון', 'נקבעה פגישה', 'תיאום ראיון', 'תאום ראיון',
    ],
    Rejected: [
        ...STRONG_REJECTION_KEYWORDS,
        'after careful consideration',
        'we have decided',
    ],
    Offer: [
        'offer letter', "we'd like to offer", 'we would like to offer',
        'pleased to offer', 'formal offer', 'job offer', 'compensation package',
        'employment agreement', 'welcome aboard',
    ],
    Assessment: [
        'assessment', 'coding challenge', 'take-home', 'take home',
        'home exercise', 'home assignment', 'technical exercise', 'coding exercise',
        'technical test', 'online test', 'hackerrank', 'codility', 'coderpad',
        'leetcode', 'assignment',
        // Hebrew assessment phrases
        'מבחנים ממוחשבים', 'מבדקי התאמה', 'מבחן בית', 'מטלת בית', 'תרגיל בית',
    ],
    Screening: [
        'fill in more details', 'additional details needed', 'screening',
        'quick chat', 'hr screen', 'recruiter screen', 'more information required',
        'first video-call', 'first video call', 'choose the best time for you',
        'calendar.app.google/', 'grade sheet', 'university transcript',
        'שיחת טלפון קצרה',
    ],
    // Informational only — application received/confirmation. Never triggers a status
    // update or notification; used purely for conflict resolution inside detectStatus().
    Applied: [
        'application was sent', 'application has been submitted',
        'we received your application', 'thank you for applying',
        'thanks for applying', 'thank you for your application',
        'thanks for your application', 'thank you for submitting',
        'thanks for submitting', 'application received',
        'successfully submitted', 'your application to',
        'we have received your application', 'confirmation of your application',
        'your application has been received', 'application confirmation',
        'we got your application', "we've received your application",
        'successfully received your application', 'we got it',
        'we received your information', 'your application was viewed by',
        "confirm that we've received", 'received your resume',
        'received your cv', 'your application is queued',
        // Hebrew confirmation phrases
        'תודה על הגשת מועמדות',
        'קורות החיים שלך נקלטו',
        'מועמדותך התקבלה',
        'פנייתך התקבלה',
        'קיבלנו את קורות החיים',
    ],
};

// Strict receipt/confirmation phrases that reliably indicate an application-received
// confirmation (and NOT a rejection email that merely opens with "Thank you for applying").
const CONFIRMATION_SUPPRESSORS = [
    'application was sent',
    'application has been submitted',
    'successfully submitted',
    'we received your application',
    'your application has been received',
    'application received',
    "we've received your application",
    'we have received your application',
    'successfully received your application',
    'we got your application',
    'we got it',
    'we received your information',
    'confirm that we\'ve received',
    'received your resume',
    'received your cv',
    'your application is queued',
    'will review your application',
    'now reviewing all applications',
    'קורות החיים שלך נקלטו',
    'מועמדותך התקבלה',
];

// Explicit invite/scheduling markers that override non-interview negative guards
const EXPLICIT_INVITE_SIGNALS = [
    'calendar invite', 'zoom.us/', 'meet.google.com/', 'teams.microsoft.com/',
    'interview slot', 'book a time', 'scheduling your', 'הזמנה:', 'הזמנה משולח',
];

// Calendar invite + video-meeting link pair (catches typoed invites like "הזמנה: Inetrview @Co")
const CALENDAR_INVITE_MARKERS = ['הזמנה:', 'הזמנה משולח', 'invitation:', 'calendar invite'];
const VIDEO_MEETING_LINKS = ['meet.google.com/', 'zoom.us/j/', 'teams.microsoft.com/'];

// Non-interview contexts where the word "interview" must NEVER trigger Interviewing
// even if the email is a calendar invite (e.g. "הזמנה: Meta: Interview Prep" or cancelled meetings)
const HARD_INTERVIEW_NEGATIVE_GUARDS = [
    'cv not compliant',
    "resume doesn't comply",
    'not compliant with the process',
    'interview prep',
    'הכנה לראיון',
    'if you have not applied already',
    'meeting cancelled',
    'meeting canceled',
    'has been cancelled',
    'has been canceled',
    'cancel our interview',
    'cancel the interview',
    'cancelled our interview',
    'canceled our interview',
    'הפגישה בוטלה',
    'האירוע בוטל',
    'כנס ',
    'meetup',
    'webinar',
];

// Soft confirmation contexts where "interview" is suppressed unless an explicit invite signal is present
const SOFT_INTERVIEW_NEGATIVE_GUARDS = [
    'hear from us soon regarding an interview',
    'contact you to arrange',
    'if your experience is a match',
    'if there is a good match',
    'if your background matches',
    'if selected',
    'if you are selected',
    'should you be selected',
    'interview process will begin',
    'our interview process',
    'the interview process',
    'if your qualifications match',
    'if your skills match',
    'if your profile matches',
    'if we decide to move forward',
    'if we move forward',
    'if we find a match',
    'if there is a match',
    'regardless of the outcome',
    "you'll hear from us soon",
    'you will hear from us soon',
    'reach out if',
    'contact you if',
    'be in touch if',
];

// Fresh automated acknowledgment subjects (excluding Re:/Fwd: replies) where bare
// "interview" mentions in the body explain future steps rather than scheduling an interview.
const ACKNOWLEDGMENT_SUBJECT_PATTERN = /^(?:thank you|thanks)\s+for\s+(?:applying|your application)\b/i;

const OFFER_REFERRAL_SUPPRESSORS = [
    'been referred to',
    'referred you to',
    'referral confirmation',
];

// Terminal statuses used for tie-breaking (prefer active app when same company matches)
const TERMINAL_STATUSES = new Set(['rejected', 'offer', 'hired', 'withdrawn', 'ignored']);

// Common legal suffixes to strip for normalization
const COMPANY_SUFFIXES = /\b(inc|ltd|llc|gmbh|corp|co|company|group|holdings|plc|ag|sa|srl|bv)\b\.?/gi;

// Generic industry suffixes stripped only during similarity comparison (when other tokens remain)
const INDUSTRY_SUFFIXES = new Set([
    'technologies', 'technology', 'security', 'systems', 'solutions', 'software',
    'labs', 'consulting', 'networks', 'analytics', 'digital', 'israel',
    'insurance', 'media', 'interactive', 'ventures', 'capital', 'robotics',
    'games', 'gaming', 'health', 'financial', 'investment', 'house', 'it', 'tech', 'ai',
]);

// Common English words that appear in company names and cause false body-text matches
const GENERIC_COMPANY_WORDS = new Set([
    'align', 'cover', 'rise', 'chalk', 'twine', 'morning', 'bestie', 'minute',
    'next', 'scale', 'bond', 'guide', 'point', 'frame', 'solid', 'final',
    'match', 'spark', 'shift', 'pulse', 'clear', 'trust', 'prime', 'core',
]);

// Known ATS provider domain segments — company name comes from the subdomain prefix or username
const ATS_DOMAIN_SEGMENTS = new Set([
    'myworkday', 'myworkdaybio', 'myworkdayjobs', 'workday', 'greenhouse', 'greenhouse-mail',
    'lever', 'bamboohr', 'ashbyhq', 'smartrecruiters', 'workable', 'icims',
    'successfactors', 'comeet-notifications', 'comeet', 'taleo', 'jobvite',
    'recruitee', 'pinpointhq', 'teamtailor', 'personio', 'recruitly',
    'coderpad', 'hackerrank', 'codility', 'dueto',
    'breezy-mail', 'adamtotal', 'hunterhrms', 'hrmony', 'eightfold', 'niloos', 'niloosoft',
]);

// Generic subdomains that carry no company-identity signal
const GENERIC_SUBDOMAINS = new Set([
    'mail', 'email', 'mailer', 'smtp', 'send', 'reply', 'noreply',
    'no-reply', 'donotreply', 'do-not-reply', 'careers', 'jobs', 'joinus',
    'notifications', 'notification', 'alerts', 'info', 'support', 'contact', 'hr',
    'talent', 'recruiting', 'recruitment', 'bounce', 'bounce-handler', 'otp', 'calendars',
    'hire', 'us', 'eu', 'uk', 'ca', 'au', 'match', 'shortlist', 'jobalerts',
]);

// Aggregator senders whose domain is irrelevant — real company is in subject/body
const AGGREGATOR_DOMAINS = new Set([
    'linkedin.com', 'indeed.com', 'glassdoor.com', 'ziprecruiter.com',
    'monster.com', 'careerbuilder.com', 'dice.com',
]);

// Common TLDs to ignore when selecting the meaningful domain segment
const COMMON_TLDS = new Set(['com', 'net', 'org', 'io', 'ai', 'co', 'gov', 'edu', 'uk', 'us', 'de', 'fr', 'il']);

function _escapeRegex(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function _extractEmailAddress(from) {
    if (!from) return '';
    const addrMatch = String(from).match(/<([^>]+)>/);
    return (addrMatch ? addrMatch[1] : String(from)).trim().toLowerCase();
}

function _getRootDomain(address) {
    const atIdx = address.indexOf('@');
    if (atIdx === -1) return '';
    const fullDomain = address.slice(atIdx + 1).toLowerCase();
    const segments = fullDomain.split('.');
    return segments.slice(-2).join('.');
}

/**
 * Extract LinkedIn's machine-readable email template identifier from URL tracking parameters.
 * e.g. `trk=eml-email_jobs_application_rejected_01-...` → `"email_jobs_application_rejected_01"`
 */
function extractLinkedInTemplate(bodySnippet) {
    if (!bodySnippet) return '';
    const src = String(bodySnippet);
    const trkMatch = src.match(/trk=eml-([a-z0-9_]+)/i);
    if (trkMatch && trkMatch[1]) return trkMatch[1].toLowerCase();
    const lipiMatch = src.match(/lipi=urn(?:%3A|:)li(?:%3A|:)page(?:%3A|:)email_([a-z0-9_]+)/i);
    if (lipiMatch && lipiMatch[1]) return lipiMatch[1].toLowerCase();
    return '';
}

/**
 * Detect whether an email is non-application noise (job alerts, recommendations,
 * LinkedIn social/messaging digests, GitHub bot notifications, job board newsletters).
 */
function isNoiseEmail(email) {
    const { from, subject, bodySnippet } = email || {};
    const address = _extractEmailAddress(from);
    if (!address) return false;

    if (NOISE_SENDER_ADDRESSES.has(address)) return true;

    const rootDomain = _getRootDomain(address);
    if (NOISE_SENDER_DOMAINS.has(rootDomain)) return true;

    const normSubject = normalizeText(subject);
    const normBody = normalizeText(bodySnippet);

    // Account verification / password reset emails from ATS portals
    if (ACCOUNT_SETUP_NOISE_SUBJECT_PATTERNS.some((re) => re.test(normSubject))) {
        return true;
    }

    // LinkedIn-specific template inspection
    if (rootDomain === 'linkedin.com') {
        const tmpl = extractLinkedInTemplate(bodySnippet);
        if (tmpl) {
            if (tmpl.startsWith('email_jobs_application_rejected')) return false;
            if (tmpl.startsWith('email_application_confirmation')) return false;
            if (tmpl.startsWith('email_jobs_job_application_viewed')) return false;
            if (LINKEDIN_NOISE_TEMPLATE_PREFIXES.some((prefix) => tmpl.startsWith(prefix))) {
                return true;
            }
        }
    }

    if (AGGREGATOR_DOMAINS.has(rootDomain)) {
        if (AGGREGATOR_NOISE_SUBJECT_PATTERNS.some((re) => re.test(normSubject))) {
            return true;
        }
        if (AGGREGATOR_NOISE_BODY_PHRASES.some((phrase) => normBody.includes(phrase))) {
            return true;
        }
    }

    return false;
}

/**
 * Normalize a company name for matching.
 */
function normalizeCompany(name) {
    if (!name) return '';
    return name
        .toLowerCase()
        .replace(/\.(ai|io|com|net|org|co)\b/gi, '')
        .replace(COMPANY_SUFFIXES, '')
        .replace(/[^a-z0-9\s]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Strip generic industry words ("technologies", "security", "software", ...)
 * when at least one distinctive token remains, preventing cross-company collisions
 * like "Alpha Security" matching "Beta Security".
 */
function _coreCompanyName(normName) {
    if (!normName) return '';
    const tokens = normName.split(' ').filter(Boolean);
    const filtered = tokens.filter((t) => !INDUSTRY_SUFFIXES.has(t));
    return filtered.length > 0 ? filtered.join(' ') : normName;
}

function _isShortOrGenericCompany(normName) {
    if (!normName) return true;
    if (normName.length <= 4) return true;
    const core = _coreCompanyName(normName);
    if (core.length <= 4) return true;
    return GENERIC_COMPANY_WORDS.has(normName) || GENERIC_COMPANY_WORDS.has(core);
}

/**
 * Extract the local-part (username) from an email address, stripping generic prefixes.
 */
function _extractCleanUsername(address) {
    const match = address.match(/^([^@]+)@/);
    if (!match) return '';
    return match[1]
        .toLowerCase()
        .replace(/^(no-reply|noreply|donotreply|do-not-reply|careers|jobs|hr|talent|info|support|hello|notifications|notification|alerts|bounce|scheduler|shortlist)[-_]?/i, '')
        .trim();
}

/**
 * Extract the display name from a "Name <address>" formatted From header,
 * stripping generic words like "Careers", "Talent", "Jobs".
 */
function _extractDisplayName(email) {
    const nameMatch = String(email || '').match(/^(.+?)\s*</);
    if (!nameMatch) return '';
    return nameMatch[1]
        .trim()
        .replace(/\b(careers|talent|jobs|recruiting|recruitment|hr|hiring|noreply|notifications|alerts|team|support|acquisition)\b/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Extract a meaningful company identifier from an email From header.
 *
 * Strategy (in priority order):
 *  1. Known aggregator → '' (caller falls back to subject extraction).
 *  2. Known ATS provider → subdomain prefix (skipping instance IDs like wd12, us, eu)
 *     or clean username, else display-name fallback.
 *  3. Walk non-ATS domain segments right-to-left, skipping TLDs and generic words.
 *  4. Display name fallback.
 */
function extractDomain(email) {
    if (!email) return '';

    const address = _extractEmailAddress(email);
    const atIndex = address.indexOf('@');
    if (atIndex === -1) return '';
    const fullDomain = address.slice(atIndex + 1).toLowerCase();
    const segments = fullDomain.split('.');

    // 1. Known aggregator → caller must use subject extraction
    const rootDomain = segments.slice(-2).join('.');
    if (AGGREGATOR_DOMAINS.has(rootDomain)) {
        return '';
    }

    // 2. ATS detection — scan all segments
    const atsSegment = segments.find((seg) => ATS_DOMAIN_SEGMENTS.has(seg));
    if (atsSegment) {
        const atsIdx = segments.indexOf(atsSegment);
        if (atsIdx > 0) {
            const candidate = segments[atsIdx - 1];
            const isInstanceId = candidate && candidate.length <= 5 && /\d/.test(candidate);
            if (candidate && !isInstanceId && !GENERIC_SUBDOMAINS.has(candidate) && !COMMON_TLDS.has(candidate)) {
                return candidate;
            }
        }
        const username = _extractCleanUsername(address);
        if (username && !GENERIC_SUBDOMAINS.has(username)) return username;

        // ATS with generic address (e.g. no-reply@ashbyhq.com, no-reply@hire.lever.co,
        // no-reply@eu.greenhouse-mail.io): try display name first, else signal ATS-generic
        const displayName = normalizeCompany(_extractDisplayName(email));
        if (displayName) return displayName;
        return '';
    }

    // 3. Walk segments right-to-left, skipping TLDs, generic words, and ATS domains
    const reversed = [...segments].reverse();
    for (const seg of reversed) {
        if (COMMON_TLDS.has(seg)) continue;
        if (GENERIC_SUBDOMAINS.has(seg)) continue;
        if (ATS_DOMAIN_SEGMENTS.has(seg)) continue;
        if (seg.length < 2) continue;
        return seg;
    }

    // 4. Display name fallback
    const displayName = _extractDisplayName(email);
    if (displayName) return displayName.toLowerCase().split(/\s+/)[0];

    return '';
}

/**
 * For known aggregator senders (LinkedIn, Indeed…) or generic ATS addresses,
 * extract the real target company name from the subject line or body snippet.
 */
function extractCompanyFromSubject(subject, bodySnippet) {
    const src = subject || '';
    const body = bodySnippet || '';

    // Trusted structured templates (LinkedIn confirmation/viewed/update) always contain the
    // verbatim LinkedIn Company Page name (e.g. "New Finance", "The Vault", "Jobgether").
    const TRUSTED_STRUCTURED_PATTERNS = [
        // LinkedIn application confirmation: "Sagi, your application was sent to New Finance"
        /your application was sent to ([^.!?\n]+)/i,
        // LinkedIn application viewed: "Your application was viewed by Connecteam"
        /your application was viewed by ([^.!?\n]+)/i,
        // LinkedIn update/rejection: "Your application to Full Stack Engineer at Acme Corp"
        /your application to .+\s+at\s+([^.!?\n,]+)/i,
        // LinkedIn apply confirm: "You applied to Software Engineer at Acme Corp"
        /you applied to .+\s+at\s+([^.!?\n,]+)/i,
        // LinkedIn update body header: "Your update from Acme Corp"
        /your update from ([^.!?\n-]+)/i,
    ];

    const GENERIC_PATTERNS = [
        // LinkedIn message forward: "Message from Jane at Acme Corp"
        /(?:message|response) from .+\s+at\s+([^.!?\n,]+)/i,
        // Generic: "Your application to Acme Corp has..." or "Important information about your application to Acme Corp"
        /your application (?:to|for(?: the)?) ([^.!?\n,]+?)(?:\s+(?:has|is|was|job|role|position)|$)/i,
        // Generic: "Application for … at Acme Corp"
        /application (?:for .+\s+)?at\s+([^.!?\n,]+)/i,
        // Generic subject "Acme Corp – Application Received" or "Application Update | Acme Corp"
        /^application update\s*[|\-–]\s*([^.!?\n,]+)/i,
        /^([A-Z][\w\s&.-]+?)\s*[–|\-]\s*(?:application|your application|job application)/i,
        // Generic subject "ScaleOps Application Update for Sagi Evroni" (no dash/pipe separator)
        /^([A-Z][\w&.-]+(?:\s+[\w&.-]+){0,3})\s+application\s+(?:update|received|confirmation|status)\b/i,
    ];

    const INVALID_GENERIC_COMPANY_PREFIX =
        /^(?:your|my|important|thank|thanks|re|fwd)\b|^(?:the|new|job|position|role|opportunity|opening|application|company|team)$|^(?:the\s+(?:team|company|role|position|job|hiring|recruiting|talent)|new\s+(?:role|position|job|opportunity|opening|graduate)|job\s+(?:application|opportunity|opening|alert|offer))\b/i;

    for (const re of TRUSTED_STRUCTURED_PATTERNS) {
        let m = src.match(re);
        if (!m) m = body.match(re);
        if (m && m[1]) {
            const candidate = normalizeCompany(m[1].trim());
            if (candidate && candidate.length >= 2 && candidate !== 'linkedin') {
                return candidate;
            }
        }
    }

    for (const re of GENERIC_PATTERNS) {
        let m = src.match(re);
        if (!m) m = body.match(re);
        if (m && m[1]) {
            const rawCandidate = m[1].trim();
            if (INVALID_GENERIC_COMPANY_PREFIX.test(rawCandidate)) continue;
            const candidate = normalizeCompany(rawCandidate);
            if (candidate && candidate.length >= 2) {
                return candidate;
            }
        }
    }

    return '';
}

const EXPLICIT_JOB_ID_PATTERNS = [
    /\bjob\s*(?:id|#|no\.?|number|ref(?:erence)?)\s*[:#]?\s*([A-Z0-9][A-Z0-9_\-]{1,30})/gi,
    /\breq(?:uisition)?\s*(?:id|#|no\.?)?\s*[:#]?\s*([A-Z0-9][A-Z0-9_\-]{1,30})/gi,
    /\bposition\s*(?:id|#|no\.?|code)\s*[:#]?\s*([A-Z0-9][A-Z0-9_\-]{1,30})/gi,
    /\bref(?:erence)?\s*(?:id|#|no\.?)?\s*[:#]?\s*([A-Z0-9][A-Z0-9_\-]{1,30})/gi,
    /\bopening\s*(?:id|#)?\s*[:#]?\s*([A-Z0-9][A-Z0-9_\-]{1,30})/gi,
    // Workday / enterprise requisition IDs like JR2028826, R287349
    /\b((?:JR|REQ|JB|R)\-?\d{3,10})\b/gi,
    // Standalone hash-prefixed IDs at word boundary (e.g. "#R123456", "#1360")
    /(?:^|\s)#([A-Z0-9][A-Z0-9_\-]{2,30})(?:\s|$)/gi,
];

// Numeric requisition IDs of 5-10 digits (e.g. Microsoft 200042256, HPE 1198937, MalamTeam 533850)
const BARE_NUMERIC_JOB_ID_PATTERN = /\b(\d{5,10})\b/g;

function _stripUrls(str) {
    return String(str || '').replace(/https?:\/\/\S+/gi, ' ');
}

/**
 * Extract all job/requisition IDs from email subject and body (with URLs stripped
 * so CDN image timestamps or tracking numbers are never mistaken for requisition IDs).
 *
 * `explicitIds` contains labeled IDs (Job ID, Req #, JR...) and bare numeric IDs in the subject;
 * `allIds` additionally includes bare 5-10 digit numeric IDs in the body for matching.
 */
function extractJobIds(subject, bodySnippet) {
    const explicitIds = new Set();
    const allIds = new Set();
    let primaryId = '';

    const record = (val, isExplicit) => {
        const clean = String(val || '').toLowerCase().trim();
        if (!clean) return;
        if (!primaryId) primaryId = clean;
        allIds.add(clean);
        if (isExplicit) explicitIds.add(clean);
    };

    const sources = [
        [_stripUrls(subject), true],
        [_stripUrls(bodySnippet), false],
    ];

    for (const [src, isSubject] of sources) {
        if (!src) continue;
        for (const re of EXPLICIT_JOB_ID_PATTERNS) {
            re.lastIndex = 0;
            let m;
            while ((m = re.exec(src)) !== null) {
                if (m[1]) record(m[1], true);
            }
        }
        BARE_NUMERIC_JOB_ID_PATTERN.lastIndex = 0;
        let m;
        while ((m = BARE_NUMERIC_JOB_ID_PATTERN.exec(src)) !== null) {
            if (m[1]) record(m[1], isSubject);
        }
    }

    return { primaryId, explicitIds, allIds };
}

/**
 * Extract the primary job/requisition ID from email subject, body text, or an application's role_id.
 */
function extractJobId(subject, bodySnippet) {
    return extractJobIds(subject, bodySnippet).primaryId;
}

function _extractAppRoleAndId(app) {
    // Supabase stores the role title in `role_id` (there is no `position` column in prod).
    // Unit tests may pass both `position` (title) and `role_id` (job ID).
    const hasPosition = Boolean(app.position && String(app.position).trim());
    const hasRoleId = Boolean(app.role_id && String(app.role_id).trim());

    const roleTitle = hasPosition
        ? String(app.position).trim()
        : (hasRoleId ? String(app.role_id).trim() : '');

    let jobId = '';
    if (hasPosition && hasRoleId) {
        jobId = String(app.role_id).toLowerCase().trim();
    } else if (roleTitle) {
        jobId = extractJobId(roleTitle, '');
    }

    return {
        roleTitle,
        normRole: normalizeText(roleTitle),
        jobId,
    };
}

function _normalizeRoleTokens(str) {
    if (!str) return '';
    return normalizeText(str)
        .replace(/\([^)]*\)/g, ' ')
        .replace(/[^a-z0-9\u0590-\u05ff\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

const GENERIC_ROLE_WORDS = new Set([
    'engineer', 'engineering', 'developer', 'software', 'junior', 'senior', 'position', 'role', 'level', 'entry',
]);
const INTERN_TRACK_RE = /\b(?:intern|internship|student)\b/i;
function _parseAppDateMs(app) {
    const raw = app.date || app.last_status_date;
    if (!raw) return 0;
    const ms = Date.parse(raw);
    return Number.isFinite(ms) ? ms : 0;
}

/**
 * Classify a single email against the user's applications.
 *
 * @param {{ from: string, subject: string, bodySnippet: string }} email
 * @param {Array<{ id: number, company: string, position?: string, role_id?: string, status: string, date?: string }>} applications
 * @returns {{ applicationId: number|null, matchedCompany: string|null, matchedRole: string|null, classifiedStatus: string, confidence: number, isNoise?: boolean, ambiguous?: boolean }}
 */
function classifyEmail(email, applications) {
    const { from, subject, bodySnippet } = email || {};

    // 0. Drop known non-application noise (LinkedIn job alerts/recos, GitHub, SecretHunter, etc.)
    if (isNoiseEmail(email)) {
        return {
            applicationId: null,
            matchedCompany: null,
            matchedRole: null,
            classifiedStatus: 'unknown',
            confidence: 0,
            isNoise: true,
        };
    }

    const address = _extractEmailAddress(from);
    const rootDomain = _getRootDomain(address);
    const isLinkedIn = rootDomain === 'linkedin.com';
    const linkedInTemplate = isLinkedIn ? extractLinkedInTemplate(bodySnippet) : '';

    const normSubject = normalizeText(subject);
    const normDisplayName = normalizeCompany(_extractDisplayName(from));
    const text = normalizeText(`${from || ''} ${subject || ''} ${bodySnippet || ''}`);
    const roleMatchText = _normalizeRoleTokens(`${subject || ''} ${bodySnippet || ''}`);

    const senderDomain = extractDomain(from);
    const isAggregatorOrGenericAts = senderDomain === '';
    const isPersonalSender = PERSONAL_EMAIL_DOMAINS.has(senderDomain);
    const extractedCompany = isAggregatorOrGenericAts
        ? extractCompanyFromSubject(subject, bodySnippet)
        : '';

    const emailJobIds = extractJobIds(subject, bodySnippet);
    const emailLinkedInJobId = isLinkedIn
        ? (extractLinkedInJobId(`${subject || ''} ${bodySnippet || ''}`)?.jobId || null)
        : null;
    const emailIsIntern = INTERN_TRACK_RE.test(roleMatchText);

    // Detect status once (independent of which app matches)
    let detectedStatus;
    if (linkedInTemplate.startsWith('email_jobs_application_rejected')) {
        detectedStatus = 'Rejected';
    } else if (
        linkedInTemplate.startsWith('email_application_confirmation') ||
        linkedInTemplate.startsWith('email_jobs_job_application_viewed')
    ) {
        detectedStatus = 'Applied';
    } else {
        detectedStatus = detectStatus(text, subject);
    }

    const candidates = [];

    for (const app of (applications || [])) {
        let score = 0;
        const normCompany = normalizeCompany(app.company);
        if (!normCompany) continue;

        const coreCompany = _coreCompanyName(normCompany);
        const isShortOrGeneric = _isShortOrGenericCompany(normCompany);
        const companyRegex = new RegExp(`\\b${_escapeRegex(normCompany)}\\b`);
        const coreRegex = coreCompany && coreCompany !== normCompany
            ? new RegExp(`\\b${_escapeRegex(coreCompany)}\\b`)
            : null;

        const inSubject = companyRegex.test(normSubject) ||
            (coreRegex && coreCompany.length >= 3 && (!GENERIC_COMPANY_WORDS.has(coreCompany)) && coreRegex.test(normSubject));
        const inDisplayName = Boolean(normDisplayName) && (
            companyRegex.test(normDisplayName) ||
            normDisplayName === normCompany ||
            (!isShortOrGeneric && coreCompany === _coreCompanyName(normDisplayName))
        );

        if (isAggregatorOrGenericAts) {
            // ── Aggregator (LinkedIn, Indeed) or generic ATS (no-reply@eu.greenhouse-mail.io) ──
            if (extractedCompany) {
                const extractedCore = _coreCompanyName(extractedCompany);
                const simFull = stringSimilarity.compareTwoStrings(normCompany, extractedCompany);
                const simCore = stringSimilarity.compareTwoStrings(coreCompany, extractedCore);
                const sim = Math.min(simFull, simCore) >= 0.5 ? Math.max(simFull, simCore) : simCore;

                if (sim >= 0.85 || normCompany === extractedCompany || (!isShortOrGeneric && coreCompany === extractedCore)) {
                    score += 0.85;
                } else if (sim >= 0.72) {
                    score += 0.65;
                } else if (
                    !isShortOrGeneric &&
                    (extractedCompany.includes(normCompany) || normCompany.includes(extractedCompany)) &&
                    Math.min(extractedCompany.length, normCompany.length) >= 4
                ) {
                    score += 0.60;
                } else {
                    continue;
                }
            } else if (isLinkedIn) {
                // LinkedIn emails include a "Recommended / Similar jobs" (NBA) footer that lists
                // unrelated companies. Never fall back to full-body company regex scanning; only
                // allow an exact LinkedIn job ID match or an explicit subject/displayName match.
                const appLinkedInJobId = emailLinkedInJobId && app.link
                    ? (extractLinkedInJobId(app.link)?.jobId || null)
                    : null;
                if (emailLinkedInJobId && appLinkedInJobId === emailLinkedInJobId) {
                    score += 0.55;
                } else if (inSubject || inDisplayName) {
                    score += 0.55;
                } else {
                    continue;
                }
            } else {
                // Subject extraction failed: require subject/displayName match for short/generic names
                if (isShortOrGeneric) {
                    if (!inSubject && !inDisplayName) continue;
                    score += 0.55;
                } else if (inSubject || inDisplayName) {
                    score += 0.55;
                } else if (companyRegex.test(text)) {
                    score += 0.45;
                } else {
                    continue;
                }
            }
        } else if (isPersonalSender) {
            // ── Personal email domain (gmail.com, outlook.com...) ──
            // Require company mention in subject to avoid spam/newsletter body matches
            if (!inSubject) continue;
            score += 0.60;
        } else {
            // ── Standard direct company or company-specific ATS subdomain path ──
            const normDomain = normalizeCompany(senderDomain);
            const domainCore = _coreCompanyName(normDomain);
            const directSimFull = stringSimilarity.compareTwoStrings(normCompany, normDomain);
            const directSimCore = stringSimilarity.compareTwoStrings(coreCompany, domainCore);
            const directSimilarity = Math.min(directSimFull, directSimCore) >= 0.5
                ? Math.max(directSimFull, directSimCore)
                : directSimCore;

            // Compact no-space comparison handles "Moon Active" vs "moonactive", "Jeen.ai" vs "jeenai".
            // For short domains (<= 4 chars, e.g. "qrs"), require exact match to prevent
            // Dice fuzzy collisions like "qrs" matching "aqrs" ("A-QRS").
            const compactCompany = normCompany.replace(/\s+/g, '');
            const compactCore = coreCompany.replace(/\s+/g, '');
            const compactDomain = normDomain.replace(/\s+/g, '');
            const isShortDomain = compactDomain.length <= 4;
            const exactDomainMatch = compactCompany === compactDomain || compactCore === compactDomain;
            const compactSim = isShortDomain
                ? (exactDomainMatch ? 1.0 : 0)
                : Math.max(
                    stringSimilarity.compareTwoStrings(compactCompany, compactDomain),
                    stringSimilarity.compareTwoStrings(compactCore, compactDomain)
                );
            const effectiveDomainSim = isShortDomain
                ? (exactDomainMatch ? 1.0 : 0)
                : Math.max(directSimilarity, compactSim);

            // Token-boundary check: e.g. senderDomain "ceva" inside "hillcrest labs acquired by ceva",
            // or "qrs" inside "qrs investment house"
            const domainTokenInCompany = normDomain.length >= 3 &&
                !INDUSTRY_SUFFIXES.has(normDomain) &&
                !GENERIC_COMPANY_WORDS.has(normDomain) &&
                new RegExp(`\\b${_escapeRegex(normDomain)}\\b`).test(normCompany);

            const substringMatch = companyRegex.test(text);

            if (effectiveDomainSim >= 0.8 || inDisplayName) {
                score += 0.75;
            } else if (domainTokenInCompany) {
                score += 0.70;
            } else if (isShortOrGeneric) {
                // Short/generic company names (align, EY, Vi, ...) cannot match via bare body substring
                if (!inSubject) continue;
                score += 0.55;
            } else if (substringMatch) {
                score += 0.55;
                if (effectiveDomainSim >= 0.5) {
                    score += 0.15;
                }
            } else if (effectiveDomainSim >= 0.72) {
                score += 0.50;
            } else {
                continue;
            }
        }

        // ── Role / Job-ID disambiguation ──────────────────────────────────────
        const { roleTitle, normRole, jobId: appJobId } = _extractAppRoleAndId(app);
        const cleanRole = _normalizeRoleTokens(roleTitle);
        const appIsIntern = INTERN_TRACK_RE.test(roleTitle);
        let hasDisambiguator = false;

        // LinkedIn numeric job posting ID check (exact link binding vs distinct sibling posting)
        if (emailLinkedInJobId && app.link) {
            const appLinkedInJobId = extractLinkedInJobId(app.link)?.jobId || null;
            if (appLinkedInJobId) {
                if (appLinkedInJobId === emailLinkedInJobId) {
                    score += 0.80;
                    hasDisambiguator = true;
                } else {
                    // Explicit LinkedIn confirmation for a DIFFERENT LinkedIn job ID — do not bind to an older sibling posting
                    continue;
                }
            }
        }

        // Disqualify when BOTH the app and email carry explicit requisition IDs that disagree
        if (appJobId && emailJobIds.explicitIds.size > 0 && !emailJobIds.allIds.has(appJobId)) {
            continue;
        }

        // Disqualify an Intern/Student app when the email carries an explicit non-intern requisition ID
        // or explicitly names a senior/lead/staff role in the subject
        if (
            appIsIntern &&
            !emailIsIntern &&
            (emailJobIds.explicitIds.size > 0 || /\b(?:senior|staff|principal|lead)\b/i.test(normSubject))
        ) {
            continue;
        }

        if (appJobId && emailJobIds.allIds.has(appJobId)) {
            score += 0.50;
            hasDisambiguator = true;
        }

        // Penalize cross-track mismatch when email explicitly mentions an intern/student role
        // and this application is a non-intern role
        if (emailIsIntern && !appIsIntern && !hasDisambiguator) {
            score -= 0.35;
        }

        if ((normRole && text.includes(normRole)) || (cleanRole && cleanRole.length >= 6 && roleMatchText.includes(cleanRole))) {
            score += 0.30;
            hasDisambiguator = true;
        } else if (cleanRole) {
            const companyTokens = new Set(normCompany.split(/\s+/).filter(Boolean));
            const roleWords = cleanRole
                .split(/\s+/)
                .filter((w) => w.length > 3 && !GENERIC_ROLE_WORDS.has(w) && !companyTokens.has(w));
            if (roleWords.length > 0) {
                const wordHits = roleWords.filter((w) => roleMatchText.includes(w));
                if (wordHits.length >= Math.ceil(roleWords.length / 2)) {
                    score += 0.20;
                    hasDisambiguator = true;
                }
            }
        }

        if (detectedStatus !== 'unknown') {
            score += 0.15;
        }

        const isTerminal = TERMINAL_STATUSES.has(String(app.status || '').toLowerCase());
        candidates.push({
            app,
            normCompany,
            roleTitle: roleTitle || null,
            score,
            hasDisambiguator,
            isTerminal,
            dateMs: _parseAppDateMs(app),
        });
    }

    if (candidates.length === 0) {
        return {
            applicationId: null,
            matchedCompany: null,
            matchedRole: null,
            classifiedStatus: detectedStatus,
            confidence: 0,
        };
    }

    // Sort candidates:
    //  1. Higher score first
    //  2. Same-company tie: prefer non-terminal (active) over terminal
    //  3. Prefer more recent application date, then higher ID
    candidates.sort((a, b) => {
        if (Math.abs(b.score - a.score) > 0.001) return b.score - a.score;
        if (a.normCompany === b.normCompany && a.isTerminal !== b.isTerminal) {
            return a.isTerminal ? 1 : -1;
        }
        if (b.dateMs !== a.dateMs) return b.dateMs - a.dateMs;
        return (Number(b.app.id) || 0) - (Number(a.app.id) || 0);
    });

    const winner = candidates[0];
    const MIN_MATCH_CONFIDENCE = 0.45;

    if (winner.score < MIN_MATCH_CONFIDENCE) {
        return {
            applicationId: null,
            matchedCompany: null,
            matchedRole: null,
            classifiedStatus: detectedStatus,
            confidence: 0,
        };
    }

    // Ambiguity guard: if ≥2 active sibling apps at the same company tied for top score
    // with no role/job-ID disambiguator, mark ambiguous so mailPoller logs but doesn't auto-update.
    const tiedActiveSiblings = candidates.filter((c) =>
        !c.isTerminal &&
        c.normCompany === winner.normCompany &&
        Math.abs(c.score - winner.score) <= 0.001
    );
    const ambiguous = !winner.isTerminal && !winner.hasDisambiguator && tiedActiveSiblings.length >= 2;

    return {
        applicationId: winner.app.id,
        matchedCompany: winner.app.company,
        matchedRole: winner.roleTitle,
        classifiedStatus: detectedStatus,
        confidence: Math.min(winner.score, 1.0),
        ambiguous,
        hasDisambiguator: Boolean(winner.hasDisambiguator),
    };
}

/**
 * Detect status category from email text using keyword dictionaries.
 *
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

    // Rule 1: Strict confirmation receipt suppresses Rejected (unless a strong rejection is present)
    // and suppresses soft Interviewing mentions (unless an explicit invite signal is present)
    if (hasConfirmationSignal) {
        if (!hasStrongRejection && hitCounts.Rejected > 0) {
            hitCounts.Rejected = 0;
        }
        if (!hasExplicitInvite && hitCounts.Interviewing > 0) {
            hitCounts.Interviewing = 0;
        }
    }

    // Rule 2: Applied vs Rejected conflict
    // Strong explicit rejection phrases ("unfortunately", "other candidates", "decided not to move forward", ...)
    // beat polite opening lines ("Thank you for applying", "Your application to ...").
    // Softer rejection phrases ("after careful consideration", "we have decided") without a strong
    // rejection phrase yield to Applied so confirmations are never misclassified as rejections.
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
