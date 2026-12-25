export const DEFAULT_GMAIL_FILTER_LABEL = 'Job Applications';

const ATS_SENDER_DOMAINS = [
    'jobs-noreply@linkedin.com',
    'comeet-notifications.com',
    'greenhouse-mail.io',
    'greenhouse.io',
    'hire.lever.co',
    'lever.co',
    'ashbyhq.com',
    'myworkday.com',
    'myworkdayjobs.com',
    'smartrecruiters.com',
    'bamboohr.com',
    'successfactors.com',
    'icims.com',
    'taleo.net',
    'breezy-mail.com',
    'coderpad.io',
    'hackerrank.com',
    'codility.com',
    'dueto.io',
    'adamtotal.co.il',
    'adamtotal.com',
    'hunterhrms.com',
    'hrmony.ai',
    'niloos.ai',
    'eightfold.ai',
    'mail.amazon.jobs',
    '@careers.',
    '@joinus.',
    '@recruitment.',
];

const ATS_EXCLUDED_SENDERS = [
    'jobalerts-noreply@linkedin.com',
    'messages-noreply@linkedin.com',
    'notifications-noreply@linkedin.com',
    'messaging-digest-noreply@linkedin.com',
    'invitations@linkedin.com',
    'match.indeed.com',
    'secrethunter.io',
    'jobify360.co.il',
    'github.com',
    'me',
];

const ATS_EXCLUDED_SUBJECTS = [
    '"New jobs similar to"',
    '"apply now to"',
    '"is hiring"',
    '"expiring on"',
    '"forget to complete"',
    '"Reset your password"',
    '"Verify your candidate account"',
];

const DIRECT_REPLY_ENGLISH_PHRASES = [
    '"your application"',
    '"thank you for applying"',
    '"thanks for applying"',
    '"thank you for your interest"',
    '"update on your application"',
    '"application status"',
    '"other candidates"',
    '"other applicants"',
    '"another candidate"',
    '"not moving forward"',
    '"not to move forward"',
    '"won\'t be moving forward"',
    '"unable to move you forward"',
    '"not selected"',
    '"no longer open"',
    '"has been closed"',
    '"position closed"',
    '"interview"',
    '"technical assessment"',
    '"home exercise"',
    '"take-home"',
    '"coding challenge"',
    '"offer letter"',
    '"we\'d like to offer"',
];

const DIRECT_REPLY_HEBREW_PHRASES = [
    '"מועמדותך"',
    '"תהליך הגיוס"',
    '"בחרנו לא להתקדם"',
    '"המשרה נסגרה"',
    '"ראיון"',
    '"ריאיון"',
    '"מבחנים ממוחשבים"',
    '"מבדקי התאמה"',
    '"נקבעה פגישה"',
];

const DIRECT_REPLY_EXCLUDED_SENDERS = [
    'me',
    'linkedin.com',
    'indeed.com',
    'glassdoor.com',
    'secrethunter.io',
    'jobify360.co.il',
    'github.com',
];

const DIRECT_REPLY_EXCLUDED_SUBJECTS = [
    '"Reset your password"',
    '"Verify your candidate account"',
    '"Interview Prep"',
    '"כנס "',
];

export const buildAtsSendersQuery = () =>
    `(from:{${ATS_SENDER_DOMAINS.join(' ')}} OR "Sent via Spark Hire Recruit") -from:{${ATS_EXCLUDED_SENDERS.join(' ')}} -subject:{${ATS_EXCLUDED_SUBJECTS.join(' ')}}`;

export const buildDirectRepliesQuery = ({ includeHebrew = true } = {}) => {
    const phrases = includeHebrew
        ? [...DIRECT_REPLY_ENGLISH_PHRASES, ...DIRECT_REPLY_HEBREW_PHRASES]
        : DIRECT_REPLY_ENGLISH_PHRASES;
    return `{${phrases.join(' ')}} -from:{${DIRECT_REPLY_EXCLUDED_SENDERS.join(' ')}} -subject:{${DIRECT_REPLY_EXCLUDED_SUBJECTS.join(' ')}}`;
};

export const getForwardingFilters = ({ includeHebrew = true } = {}) => [
    {
        id: 'ats-senders',
        name: 'Filter 1: ATS & Recruiter Domains',
        description: 'Catches Greenhouse, Lever, Ashby, Workday, Comeet, BambooHR, LinkedIn applications & coding tests while blocking job-alert spam.',
        query: buildAtsSendersQuery(),
    },
    {
        id: 'direct-replies',
        name: 'Filter 2: Direct Recruiter Replies & Statuses',
        description: includeHebrew
            ? 'Catches direct recruiter confirmations, rejections, interviews, assessments & offers (English + Hebrew).'
            : 'Catches direct recruiter confirmations, rejections, interviews, assessments & offers (English).',
        query: buildDirectRepliesQuery({ includeHebrew }),
    },
];

export const escapeXmlAttr = (value = '') =>
    String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');

/**
 * Generates a personalized Gmail mailFilters.xml import file with zero hardcoded personal PII.
 */
export const generateGmailFiltersXml = ({
    forwardTo = '',
    label = DEFAULT_GMAIL_FILTER_LABEL,
    includeHebrew = true,
    updatedIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
} = {}) => {
    const cleanForwardTo = String(forwardTo || '').trim();
    const cleanLabel = String(label || '').trim() || DEFAULT_GMAIL_FILTER_LABEL;
    const filters = getForwardingFilters({ includeHebrew });

    const feedIdSuffix = filters.map((f, idx) => `jobpilot-filter-${idx + 1}-${f.id}`).join(',');

    const entriesXml = filters
        .map((filter, idx) => {
            const props = [
                `\t\t<apps:property name='hasTheWord' value='${escapeXmlAttr(filter.query)}'/>`,
                `\t\t<apps:property name='label' value='${escapeXmlAttr(cleanLabel)}'/>`,
            ];
            if (cleanForwardTo) {
                props.push(`\t\t<apps:property name='forwardTo' value='${escapeXmlAttr(cleanForwardTo)}'/>`);
            }
            props.push(`\t\t<apps:property name='sizeOperator' value='s_sl'/>`);
            props.push(`\t\t<apps:property name='sizeUnit' value='s_smb'/>`);

            return [
                `\t<entry>`,
                `\t\t<category term='filter'></category>`,
                `\t\t<title>Mail Filter</title>`,
                `\t\t<id>tag:mail.google.com,2008:filter:jobpilot-filter-${idx + 1}-${filter.id}</id>`,
                `\t\t<updated>${escapeXmlAttr(updatedIso)}</updated>`,
                `\t\t<content></content>`,
                ...props,
                `\t</entry>`,
            ].join('\n');
        })
        .join('\n');

    return [
        `<?xml version='1.0' encoding='UTF-8'?>`,
        `<feed xmlns='http://www.w3.org/2005/Atom' xmlns:apps='http://schemas.google.com/apps/2006'>`,
        `\t<title>JobPilot Mail Filters</title>`,
        `\t<id>tag:mail.google.com,2008:filters:${feedIdSuffix}</id>`,
        `\t<updated>${escapeXmlAttr(updatedIso)}</updated>`,
        entriesXml,
        `</feed>`,
        '',
    ].join('\n');
};

export const downloadGmailFiltersXml = (options = {}) => {
    const xml = generateGmailFiltersXml(options);
    const blob = new Blob([xml], { type: 'application/xml;charset=utf-8' });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'jobpilot-gmail-filters.xml');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.URL.revokeObjectURL(url);
    return xml;
};
