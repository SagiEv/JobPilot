-- Migration: Add seen & dismissed flags to rss_jobs for persistent Role Suggestions deduplication
-- Safe & idempotent: existing rows default to seen = false, dismissed = false.

ALTER TABLE public.rss_jobs
  ADD COLUMN IF NOT EXISTS seen BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS dismissed BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_rss_jobs_user_dismissed
  ON public.rss_jobs(user_id, dismissed);
