-- Migration: Add email auto-interview tracking columns to events and toggle to app_settings

ALTER TABLE public.events
    ADD COLUMN IF NOT EXISTS external_uid TEXT,
    ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'manual'
        CHECK (source IN ('manual', 'email_auto')),
    ADD COLUMN IF NOT EXISTS source_email_message_id TEXT;

CREATE INDEX IF NOT EXISTS idx_events_user_external_uid
    ON public.events (user_id, external_uid)
    WHERE external_uid IS NOT NULL;

ALTER TABLE public.app_settings
    ADD COLUMN IF NOT EXISTS smtp_auto_create_interviews BOOLEAN DEFAULT true,
    ADD COLUMN IF NOT EXISTS smtp_suggest_calendar_events BOOLEAN DEFAULT true;
