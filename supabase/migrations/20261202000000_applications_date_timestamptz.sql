-- Convert applications.date from DATE to TIMESTAMP WITH TIME ZONE so same-day
-- applications can preserve their exact creation hour/time while legacy and
-- retro-filled dates keep midnight UTC (00:00:00+00:00).
ALTER TABLE public.applications
ALTER COLUMN date TYPE TIMESTAMP WITH TIME ZONE
USING (date::timestamp AT TIME ZONE 'UTC');
