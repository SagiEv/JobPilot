-- Backfill applications.date from application_history so legacy rows whose date
-- was overwritten by status updates (e.g., Ignored / Rejected) reflect their
-- original application date.
-- Safe & idempotent: only restores date when current applications.date is NULL
-- or later than the earliest recorded history date.
UPDATE public.applications AS a
SET date = src.applied_date
FROM (
    SELECT
        application_id,
        COALESCE(
            MIN(CASE WHEN event_type = 'Application Added' THEN (event_date AT TIME ZONE 'UTC')::date END),
            MIN((event_date AT TIME ZONE 'UTC')::date)
        ) AS applied_date
    FROM public.application_history
    WHERE event_date IS NOT NULL
    GROUP BY application_id
) AS src
WHERE a.id = src.application_id
  AND src.applied_date IS NOT NULL
  AND (a.date IS NULL OR a.date > src.applied_date);
