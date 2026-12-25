export const SNAPJOB_EXTENSION_URL =
    'https://chromewebstore.google.com/detail/snapjob-%E2%80%94-job-description/denapoknnomfomnehagmhninkdhblaeh';

// Average response time in days (configurable for maintenance)
export const AVERAGE_RESPONSE_DAYS = 14;

// Ghosting threshold is defined as twice the average response time
export const GHOSTING_THRESHOLD_DAYS = AVERAGE_RESPONSE_DAYS * 2;

export const APPLICATION_STATUSES = [
    'Applied',
    'Screening',
    'Assessment',
    'Interviewing',
    'Offer',
    'Hired',
    'Rejected',
    'Withdrawn',
    'Ignored',
];

export const INTERVIEW_STAGES = [
    'HR Interview',
    'Introduction Interview',
    'Online Test',
    'Home Assignment',
    'Technical Interview',
    'Coding Interview',
    'System Design Interview',
    'Behavioral / Culture Interview',
    'Hiring Manager Interview',
    'Final Interview / On-site',
    'Team Matching',
    'Reference Check',
    'Background Check',
];

// Preserved for backward-compatible validation & display of historical rows
export const LEGACY_INTERVIEW_STAGES = [
    'Recruiter / HR Screen',
];

export const ALL_INTERVIEW_STAGES = [
    ...INTERVIEW_STAGES,
    ...LEGACY_INTERVIEW_STAGES,
];
