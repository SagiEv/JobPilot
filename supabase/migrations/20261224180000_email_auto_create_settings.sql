-- Migration: Add email auto-creation and missing-application suggestion toggles to app_settings

ALTER TABLE app_settings
    ADD COLUMN IF NOT EXISTS smtp_auto_create_linkedin BOOLEAN DEFAULT true,
    ADD COLUMN IF NOT EXISTS smtp_suggest_missing_apps BOOLEAN DEFAULT true;
