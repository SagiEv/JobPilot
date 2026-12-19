-- Performance indexes for Analytics & Application History queries
CREATE INDEX IF NOT EXISTS idx_applications_user_id
    ON public.applications (user_id);

CREATE INDEX IF NOT EXISTS idx_application_history_app_date_id
    ON public.application_history (application_id, event_date ASC, id ASC);

CREATE INDEX IF NOT EXISTS idx_interviews_user_id
    ON public.interviews (user_id);

CREATE INDEX IF NOT EXISTS idx_events_user_id_type
    ON public.events (user_id, type);

-- Single-round-trip Postgres RPC that computes all Analytics timing metrics
-- and historicalInterviewAppIds inside PostgreSQL (1 pooled connection lease,
-- < 1 KB JSON payload, RLS preserved via SECURITY INVOKER).
CREATE OR REPLACE FUNCTION public.get_user_analytics_metrics(
    p_user_id UUID DEFAULT auth.uid()
)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
WITH user_apps AS (
    SELECT
        a.id,
        a.company,
        a.role_id,
        a.date,
        a.last_status_date,
        LOWER(COALESCE(a.status, '')) AS status_lower,
        LOWER(COALESCE(a.stage, '')) AS stage_lower
    FROM public.applications AS a
    WHERE a.user_id = COALESCE(p_user_id, auth.uid())
),
app_history_agg AS (
    SELECT
        h.application_id,
        MIN(h.event_date) AS first_history_date,
        MIN(h.event_date) FILTER (
            WHERE LOWER(COALESCE(h.new_status, '')) = 'rejected'
        ) AS first_reject_date,
        MIN(h.event_date) FILTER (
            WHERE LOWER(COALESCE(h.new_status, '')) = 'interviewing'
               OR h.event_type = 'Interview'
               OR h.interview_id IS NOT NULL
        ) AS first_interview_date,
        MIN(h.event_date) FILTER (
            WHERE LOWER(COALESCE(h.new_status, '')) IN ('offer', 'hired', 'accepted')
        ) AS first_offer_date,
        MIN(h.event_date) FILTER (
            WHERE LOWER(COALESCE(h.new_stage, '')) LIKE '%hr%'
               OR LOWER(COALESCE(h.new_stage, '')) LIKE '%recruiter%'
        ) AS hr_date,
        MIN(h.event_date) FILTER (
            WHERE LOWER(COALESCE(h.new_stage, '')) LIKE '%technical%'
        ) AS tech_date,
        MIN(h.event_date) FILTER (
            WHERE LOWER(COALESCE(h.new_stage, '')) LIKE '%final%'
        ) AS final_date,
        BOOL_OR(
            LOWER(COALESCE(h.new_status, '')) = 'interviewing'
            OR h.event_type = 'Interview'
            OR h.interview_id IS NOT NULL
        ) AS has_historical_interview
    FROM public.application_history AS h
    INNER JOIN user_apps AS ua ON ua.id = h.application_id
    GROUP BY h.application_id
),
per_app AS (
    SELECT
        ua.id,
        COALESCE(ua.company, '') AS company,
        COALESCE(ua.role_id, '') AS role_id,
        COALESCE(ha.first_history_date, ua.date) AS first_date,
        ha.first_reject_date,
        ha.first_interview_date,
        ha.first_offer_date,
        ha.hr_date,
        ha.tech_date,
        ha.final_date,
        COALESCE(ha.has_historical_interview, FALSE) AS has_historical_interview,
        (
            COALESCE(ha.has_historical_interview, FALSE)
            OR ua.status_lower LIKE '%interview%'
            OR ua.status_lower = 'offer'
            OR (ua.stage_lower <> '' AND ua.stage_lower NOT IN ('applied', 'none'))
        ) AS had_interview,
        CASE
            WHEN ha.first_offer_date IS NOT NULL THEN ha.first_offer_date
            WHEN ha.first_reject_date IS NOT NULL THEN ha.first_reject_date
            WHEN ua.status_lower IN ('offer', 'hired', 'accepted') THEN COALESCE(ua.last_status_date, ua.date)
            WHEN ua.status_lower LIKE '%reject%' THEN COALESCE(ua.last_status_date, ua.date)
            ELSE NULL
        END AS resolution_date,
        CASE
            WHEN ha.first_offer_date IS NOT NULL THEN 'Offer'
            WHEN ha.first_reject_date IS NOT NULL THEN 'Rejected'
            WHEN ua.status_lower IN ('offer', 'hired', 'accepted') THEN 'Offer'
            WHEN ua.status_lower LIKE '%reject%' THEN 'Rejected'
            ELSE NULL
        END AS outcome
    FROM user_apps AS ua
    LEFT JOIN app_history_agg AS ha ON ha.application_id = ua.id
),
durations AS (
    SELECT
        id,
        company,
        role_id,
        outcome,
        has_historical_interview,
        CASE
            WHEN first_date IS NOT NULL AND first_reject_date IS NOT NULL
            THEN CEIL(ABS(EXTRACT(EPOCH FROM (first_reject_date - first_date))) / 86400.0)::INTEGER
        END AS reject_days,
        CASE
            WHEN first_date IS NOT NULL AND first_interview_date IS NOT NULL
            THEN CEIL(ABS(EXTRACT(EPOCH FROM (first_interview_date - first_date))) / 86400.0)::INTEGER
        END AS interview_days,
        CASE
            WHEN first_date IS NOT NULL AND first_offer_date IS NOT NULL
            THEN CEIL(ABS(EXTRACT(EPOCH FROM (first_offer_date - first_date))) / 86400.0)::INTEGER
        END AS offer_days,
        CASE
            WHEN first_date IS NOT NULL AND had_interview AND resolution_date IS NOT NULL
            THEN CEIL(ABS(EXTRACT(EPOCH FROM (resolution_date - first_date))) / 86400.0)::INTEGER
        END AS cycle_days,
        CASE
            WHEN hr_date IS NOT NULL AND tech_date IS NOT NULL AND tech_date >= hr_date
            THEN CEIL(ABS(EXTRACT(EPOCH FROM (tech_date - hr_date))) / 86400.0)::INTEGER
        END AS hr_to_tech_days,
        CASE
            WHEN tech_date IS NOT NULL AND final_date IS NOT NULL AND final_date >= tech_date
            THEN CEIL(ABS(EXTRACT(EPOCH FROM (final_date - tech_date))) / 86400.0)::INTEGER
        END AS tech_to_final_days
    FROM per_app
),
longest AS (
    SELECT
        cycle_days AS days,
        company,
        role_id AS role,
        COALESCE(outcome, '') AS outcome
    FROM durations
    WHERE cycle_days IS NOT NULL
    ORDER BY cycle_days DESC, id DESC
    LIMIT 1
),
summary AS (
    SELECT
        COALESCE(ROUND(AVG(reject_days))::INTEGER, 0) AS reject_avg,
        COUNT(reject_days)::INTEGER AS reject_cnt,
        COALESCE(ROUND(AVG(interview_days))::INTEGER, 0) AS interview_avg,
        COUNT(interview_days)::INTEGER AS interview_cnt,
        COALESCE(ROUND(AVG(offer_days))::INTEGER, 0) AS offer_avg,
        COUNT(offer_days)::INTEGER AS offer_cnt,
        COALESCE(ROUND(AVG(cycle_days))::INTEGER, 0) AS cycle_avg,
        COUNT(cycle_days)::INTEGER AS cycle_cnt,
        COALESCE(ROUND(AVG(hr_to_tech_days))::INTEGER, 0) AS hr_tech_avg,
        COUNT(hr_to_tech_days)::INTEGER AS hr_tech_cnt,
        COALESCE(ROUND(AVG(tech_to_final_days))::INTEGER, 0) AS tech_final_avg,
        COUNT(tech_to_final_days)::INTEGER AS tech_final_cnt,
        COALESCE(
            jsonb_agg(id ORDER BY id) FILTER (WHERE has_historical_interview),
            '[]'::JSONB
        ) AS historical_interview_app_ids
    FROM durations
)
SELECT jsonb_build_object(
    'timeToReject', jsonb_build_object('averageDays', s.reject_avg, 'count', s.reject_cnt),
    'timeToInterview', jsonb_build_object('averageDays', s.interview_avg, 'count', s.interview_cnt),
    'timeToOffer', jsonb_build_object('averageDays', s.offer_avg, 'count', s.offer_cnt),
    'interviewCycle', jsonb_build_object('averageDays', s.cycle_avg, 'count', s.cycle_cnt),
    'longestInterviewCycle', COALESCE(
        (SELECT jsonb_build_object(
            'days', l.days,
            'company', l.company,
            'role', l.role,
            'outcome', l.outcome
        ) FROM longest AS l),
        jsonb_build_object('days', 0, 'company', '', 'role', '', 'outcome', '')
    ),
    'hrToTechnical', jsonb_build_object('averageDays', s.hr_tech_avg, 'count', s.hr_tech_cnt),
    'technicalToFinal', jsonb_build_object('averageDays', s.tech_final_avg, 'count', s.tech_final_cnt),
    'historicalInterviewAppIds', s.historical_interview_app_ids
)
FROM summary AS s;
$$;

GRANT EXECUTE ON FUNCTION public.get_user_analytics_metrics(UUID) TO authenticated, service_role;
