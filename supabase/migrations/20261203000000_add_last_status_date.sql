-- 1. Add persisted last_status_date column to applications so reads don't
-- recompute status dates from application_history on every fetch.
ALTER TABLE public.applications
ADD COLUMN IF NOT EXISTS last_status_date TIMESTAMP WITH TIME ZONE;

CREATE INDEX IF NOT EXISTS idx_applications_last_status_date
ON public.applications (user_id, last_status_date DESC);

-- 2. Backfill legacy applications.date to original applied timestamp
-- (restores rows overwritten by Ignored or status updates before PR #104).
UPDATE public.applications AS a
SET date = src.applied_date
FROM (
    SELECT
        application_id,
        COALESCE(
            MIN(CASE WHEN event_type = 'Application Added' THEN event_date END),
            MIN(event_date)
        ) AS applied_date
    FROM public.application_history
    WHERE event_date IS NOT NULL
    GROUP BY application_id
) AS src
WHERE a.id = src.application_id
  AND src.applied_date IS NOT NULL
  AND (a.date IS NULL OR a.date > src.applied_date);

-- 3. Backfill last_status_date from the latest meaningful Status/Stage change
-- (strictly excludes Ignored, Note, and Interview events, and prefers explicit
-- Status/Stage changes over superseded Initial Import snapshots).
UPDATE public.applications AS a
SET last_status_date = COALESCE(
    src.latest_explicit_status_date,
    src.latest_initial_status_date,
    a.date
)
FROM (
    SELECT
        application_id,
        MAX(CASE
            WHEN event_type IN ('Status Change', 'Stage Change', 'Status & Stage Change')
             AND LOWER(COALESCE(new_status, '')) <> 'ignored'
            THEN event_date
        END) AS latest_explicit_status_date,
        MAX(CASE
            WHEN event_type IN ('Application Added', 'Application Created', 'Initial Import')
             AND LOWER(COALESCE(new_status, '')) <> 'ignored'
            THEN event_date
        END) AS latest_initial_status_date
    FROM public.application_history
    WHERE event_date IS NOT NULL
    GROUP BY application_id
) AS src
WHERE a.id = src.application_id;

-- Ensure any applications without history rows still have last_status_date populated
UPDATE public.applications
SET last_status_date = date
WHERE last_status_date IS NULL
  AND date IS NOT NULL;
