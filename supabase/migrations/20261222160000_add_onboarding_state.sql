-- Migration: Add onboarding_state JSONB column to app_settings
-- Stores per-user tutorial / quick-setup progress, dismissed empty-state guides, and preferences.

ALTER TABLE app_settings
ADD COLUMN IF NOT EXISTS onboarding_state JSONB DEFAULT '{}'::jsonb;
