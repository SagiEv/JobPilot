import apiClient from '../services/apiClient';
import { DEFAULT_TIMEZONE, getDayBoundsInTimezone } from '../utils/helpers';

export const QUERY_KEYS = {
    APPLICATIONS: ['applications'],
    APPLICATION_DETAIL: (id) => ['applicationDetail', id],
    ANALYTICS_METRICS: ['analytics', 'metrics'],
    APPLICATION_HISTORY: (id) => (id !== undefined ? ['applicationHistory', id] : ['applicationHistory']),
    EVENTS: ['events'],
    DAILY_STATS: ['dailyStats'],
    NOTIFICATIONS: ['notifications'],
    NOTIFICATIONS_UNREAD: ['notifications', 'unread-count'],
    SETTINGS: ['settings'],
    RSS_FEEDS: ['rssFeeds'],
    RSS_JOBS: ['rssJobs'],
    SCRAPED_JOBS: ['scrapedJobs'],
    SEARCH_SETTINGS: ['searchSettings'],
    PROFILE: ['profile'],
    CV_VERSIONS: ['cvVersions'],
    CONTACTS: ['contacts'],
    INTERVIEWS: ['interviews'],
    AI_REPORTS: ['aiReports'],
    SKILLS: ['skills'],
    EXPERIENCE: ['experience'],
};

// Map between DB schema and frontend application state
export const fromDbApplication = (row) => ({
    id: row.id,
    COMPANY: row.company || '',
    ROLE_ID: row.role_id || '',
    DATE: row.date || '',
    APPLIED_DATE: row.applied_date || row.date || '',
    STATUS: row.status || '',
    STAGE: row.stage || '',
    LOCATION: row.location || '',
    INFO: row.info || '',
    INFO_OMITTED: Boolean(row.info_omitted),
    REFERAL: row.referal || '',
    LINK: row.link || '',
    CV_FILE: row.cv_file || '',
    LAST_ACTIVITY_DATE: row.last_activity_date || row.date || '',
    LAST_STATUS_DATE: row.last_status_date || row.date || '',
    REJECTION_REASON: row.rejection_reason || '',
    AUTOMATIC_REJECTION: row.automatic_rejection || false,
    fit_score_deterministic: row.fit_score_deterministic,
    fit_analysis_ai: row.fit_analysis_ai,
});

export const applicationsQuery = {
    queryKey: QUERY_KEYS.APPLICATIONS,
    queryFn: async () => {
        const { data } = await apiClient.get('/api/applications', {
            params: { slim: 'archived' },
        });
        return (data || []).map(fromDbApplication);
    },
};

export const applicationDetailQuery = (id) => ({
    queryKey: QUERY_KEYS.APPLICATION_DETAIL(id),
    queryFn: async () => {
        const { data } = await apiClient.get(`/api/applications/${id}`);
        return fromDbApplication(data);
    },
    staleTime: Infinity,
});

export const analyticsMetricsQuery = {
    queryKey: QUERY_KEYS.ANALYTICS_METRICS,
    queryFn: async () => {
        const { data } = await apiClient.get('/api/applications/analytics/metrics');
        return data;
    },
};

export const eventsQuery = {
    queryKey: QUERY_KEYS.EVENTS,
    queryFn: async () => {
        const { data } = await apiClient.get('/api/events');
        return data || [];
    },
};

export const dailyStatsQuery = {
    queryKey: QUERY_KEYS.DAILY_STATS,
    queryFn: async ({ client } = {}) => {
        const tz = client?.getQueryData?.(QUERY_KEYS.SETTINGS)?.timezone || DEFAULT_TIMEZONE;
        const { startIso, endIso } = getDayBoundsInTimezone(tz);
        const { data } = await apiClient.get(
            `/api/applications/stats/daily?start=${startIso}&end=${endIso}`
        );
        return data;
    },
};

export const notificationsQuery = {
    queryKey: QUERY_KEYS.NOTIFICATIONS,
    queryFn: async () => {
        const res = await apiClient.get('/api/notifications');
        return res.data || [];
    },
    staleTime: 60_000,
};

export const unreadCountQuery = {
    queryKey: QUERY_KEYS.NOTIFICATIONS_UNREAD,
    queryFn: async () => {
        const res = await apiClient.get('/api/notifications/unread-count');
        return res.data?.count ?? 0;
    },
    staleTime: 60_000,
};

export const settingsQuery = {
    queryKey: QUERY_KEYS.SETTINGS,
    queryFn: async () => {
        const res = await apiClient.get('/api/settings');
        return res.data;
    },
};

export const rssFeedsQuery = {
    queryKey: QUERY_KEYS.RSS_FEEDS,
    queryFn: async () => {
        const { data } = await apiClient.get('/api/rss-feeds/feeds');
        return data || [];
    },
};

export const rssJobsQuery = {
    queryKey: QUERY_KEYS.RSS_JOBS,
    queryFn: async () => {
        const { data } = await apiClient.get('/api/rss-feeds/jobs');
        return data || [];
    },
};

export const scrapedJobsQuery = {
    queryKey: QUERY_KEYS.SCRAPED_JOBS,
    queryFn: async () => {
        const { data } = await apiClient.get('/api/search-settings/scraped-jobs');
        return data || [];
    },
};

export const searchSettingsQuery = {
    queryKey: QUERY_KEYS.SEARCH_SETTINGS,
    queryFn: async () => {
        const [settingsRes, sitesRes] = await Promise.all([
            apiClient.get('/api/search-settings'),
            apiClient.get('/api/search-settings/sites'),
        ]);

        return {
            ...(settingsRes.data && Object.keys(settingsRes.data).length > 0 ? {
                id: settingsRes.data.id,
                keywords: settingsRes.data.keywords || [],
                excludeKeywords: settingsRes.data.exclude_keywords || [],
                email: settingsRes.data.email || '',
                scheduleFrequency: settingsRes.data.schedule_frequency || 'Manual only',
                lastResults: settingsRes.data.last_results || [],
            } : {
                id: null,
                keywords: [],
                excludeKeywords: [],
                email: '',
                scheduleFrequency: 'Manual only',
                lastResults: [],
            }),
            targetSites: [...(sitesRes.data || [])].sort((a, b) => (a.id || 0) - (b.id || 0)),
        };
    },
};

export const profileQuery = {
    queryKey: QUERY_KEYS.PROFILE,
    queryFn: async () => {
        const response = await apiClient.get('/api/profile/');
        return response.data || {};
    },
};

export const cvVersionsQuery = {
    queryKey: QUERY_KEYS.CV_VERSIONS,
    queryFn: async () => {
        const response = await apiClient.get('/api/cv/versions');
        return response.data || { versions: [], maxVersions: 10 };
    },
};

export const contactsQuery = {
    queryKey: QUERY_KEYS.CONTACTS,
    queryFn: async () => {
        const { data } = await apiClient.get('/api/contacts');
        return data || [];
    },
};

export const interviewsQuery = {
    queryKey: QUERY_KEYS.INTERVIEWS,
    queryFn: async () => {
        const { data } = await apiClient.get('/api/interviews');
        return data || [];
    },
};

export const aiReportsQuery = {
    queryKey: QUERY_KEYS.AI_REPORTS,
    queryFn: async () => {
        const { data } = await apiClient.get('/api/interviews/reports');
        return data || [];
    },
};

export const skillsQuery = {
    queryKey: QUERY_KEYS.SKILLS,
    queryFn: async () => {
        const { data } = await apiClient.get('/api/skills');
        return data || [];
    },
};

export const experienceQuery = {
    queryKey: QUERY_KEYS.EXPERIENCE,
    queryFn: async () => {
        const projRes = await apiClient.get('/api/experience/projects');
        return { projects: projRes.data || [] };
    },
};

export const CORE_INITIAL_QUERIES = [
    applicationsQuery,
    eventsQuery,
    dailyStatsQuery,
    settingsQuery,
];

export const BACKGROUND_INITIAL_QUERIES = [
    notificationsQuery,
    unreadCountQuery,
    rssFeedsQuery,
    rssJobsQuery,
    scrapedJobsQuery,
    searchSettingsQuery,
];

export const TAB_PREFETCH_QUERIES = {
    dashboard: [...CORE_INITIAL_QUERIES, notificationsQuery],
    applications: [applicationsQuery, settingsQuery, profileQuery, contactsQuery],
    analytics: [applicationsQuery, interviewsQuery, eventsQuery, analyticsMetricsQuery],
    'cv-editor': [profileQuery, cvVersionsQuery],
    'candidate-data': [profileQuery, cvVersionsQuery, experienceQuery, skillsQuery],
    network: [contactsQuery],
    search: [searchSettingsQuery, rssFeedsQuery, rssJobsQuery, scrapedJobsQuery, contactsQuery],
    tailor: [profileQuery, cvVersionsQuery, settingsQuery],
    interview: [interviewsQuery, aiReportsQuery, applicationsQuery],
    settings: [settingsQuery],
};
