'use strict';

// ── Text normalization entities ──────────────────────────────────────────────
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

// ── Status keyword dictionaries (English + Hebrew) ───────────────────────────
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
    'move forward with candidates',
    'moving forward with candidates',
    'move ahead with candidates',
    'moving ahead with candidates',
    'proceed with candidates',
    'proceeding with candidates',
    'pursue candidates whose',
    'more closely aligns',
    'more closely align',
    'more closely match',
    'more closely meet',
    'closer match for',
    "isn't the outcome",
    'is not the outcome',
    'not the outcome',
    'outcome you may have hoped for',
    'outcome you were hoping for',
    'disappointing news',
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
        'after carefully reviewing',
        'after reviewing your application',
        'we have decided',
        "we've decided",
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
    "confirm that we've received",
    'received your resume',
    'received your cv',
    'your application is queued',
    'will review your application',
    'now reviewing all applications',
    'קורות החיים שלך נקלטו',
    'מועמדותך התקבלה',
];

const EXPLICIT_INVITE_SIGNALS = [
    'calendar invite', 'zoom.us/', 'meet.google.com/', 'teams.microsoft.com/',
    'interview slot', 'book a time', 'scheduling your', 'הזמנה:', 'הזמנה משולח',
];

const CALENDAR_INVITE_MARKERS = ['הזמנה:', 'הזמנה משולח', 'invitation:', 'calendar invite'];
const VIDEO_MEETING_LINKS = ['meet.google.com/', 'zoom.us/j/', 'teams.microsoft.com/'];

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

const ACKNOWLEDGMENT_SUBJECT_PATTERN = /^(?:thank you|thanks)\s+for\s+(?:applying|your application)\b/i;

const OFFER_REFERRAL_SUPPRESSORS = [
    'been referred to',
    'referred you to',
    'referral confirmation',
];

const TERMINAL_STATUSES = new Set(['rejected', 'offer', 'hired', 'withdrawn', 'ignored']);

const COMPANY_SUFFIXES = /\b(inc|ltd|llc|gmbh|corp|co|company|group|holdings|plc|ag|sa|srl|bv)\b\.?/gi;

const INDUSTRY_SUFFIXES = new Set([
    'technologies', 'technology', 'security', 'systems', 'solutions', 'software',
    'labs', 'consulting', 'networks', 'analytics', 'digital', 'israel',
    'insurance', 'media', 'interactive', 'ventures', 'capital', 'robotics',
    'games', 'gaming', 'health', 'financial', 'investment', 'house', 'it', 'tech', 'ai',
    'renewable', 'energy', 'international', 'global', 'corporation', 'solar', 'power',
    'cyber', 'cybersecurity', 'semiconductors', 'pharmaceuticals', 'communications',
]);

const GENERIC_COMPANY_WORDS = new Set([
    'align', 'cover', 'rise', 'chalk', 'twine', 'morning', 'bestie', 'minute',
    'next', 'scale', 'bond', 'guide', 'point', 'frame', 'solid', 'final',
    'match', 'spark', 'shift', 'pulse', 'clear', 'trust', 'prime', 'core',
]);

const ATS_DOMAIN_SEGMENTS = new Set([
    'myworkday', 'myworkdaybio', 'myworkdayjobs', 'workday', 'greenhouse', 'greenhouse-mail',
    'lever', 'bamboohr', 'ashbyhq', 'smartrecruiters', 'workable', 'icims',
    'successfactors', 'comeet-notifications', 'comeet', 'taleo', 'jobvite',
    'recruitee', 'pinpointhq', 'teamtailor', 'personio', 'recruitly',
    'coderpad', 'hackerrank', 'codility', 'dueto',
    'breezy-mail', 'adamtotal', 'hunterhrms', 'hrmony', 'eightfold', 'niloos', 'niloosoft',
]);

const GENERIC_SUBDOMAINS = new Set([
    'mail', 'email', 'mailer', 'smtp', 'send', 'reply', 'noreply',
    'no-reply', 'donotreply', 'do-not-reply', 'careers', 'jobs', 'joinus',
    'notifications', 'notification', 'alerts', 'info', 'support', 'contact', 'hr',
    'talent', 'recruiting', 'recruitment', 'bounce', 'bounce-handler', 'otp', 'calendars',
    'hire', 'us', 'eu', 'uk', 'ca', 'au', 'match', 'shortlist', 'jobalerts',
]);

const AGGREGATOR_DOMAINS = new Set([
    'linkedin.com', 'indeed.com', 'glassdoor.com', 'ziprecruiter.com',
    'monster.com', 'careerbuilder.com', 'dice.com',
]);

const COMMON_TLDS = new Set(['com', 'net', 'org', 'io', 'ai', 'co', 'gov', 'edu', 'uk', 'us', 'de', 'fr', 'il']);

const GENERIC_ROLE_WORDS = new Set([
    'engineer', 'engineering', 'developer', 'software', 'junior', 'senior', 'position', 'role', 'level', 'entry',
]);

const INTERN_TRACK_RE = /\b(?:intern|internship|student)\b/i;

module.exports = {
    HTML_ENTITY_MAP,
    NOISE_SENDER_ADDRESSES,
    NOISE_SENDER_DOMAINS,
    ACCOUNT_SETUP_NOISE_SUBJECT_PATTERNS,
    PERSONAL_EMAIL_DOMAINS,
    LINKEDIN_NOISE_TEMPLATE_PREFIXES,
    AGGREGATOR_NOISE_SUBJECT_PATTERNS,
    AGGREGATOR_NOISE_BODY_PHRASES,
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
    TERMINAL_STATUSES,
    COMPANY_SUFFIXES,
    INDUSTRY_SUFFIXES,
    GENERIC_COMPANY_WORDS,
    ATS_DOMAIN_SEGMENTS,
    GENERIC_SUBDOMAINS,
    AGGREGATOR_DOMAINS,
    COMMON_TLDS,
    GENERIC_ROLE_WORDS,
    INTERN_TRACK_RE,
};
