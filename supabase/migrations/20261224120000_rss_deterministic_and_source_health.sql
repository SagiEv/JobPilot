-- Migration: Deterministic-first RSS metadata, bookmark parity, and Source Health circuit breaker
-- Covers both public.rss_feeds and public.search_sites plus public.rss_jobs enrichment/bookmark columns.
-- Safe & idempotent: all columns nullable or carry backward-compatible defaults; existing RLS policies remain unchanged.

-- 1. RSS Feeds: polling telemetry + failure backoff / auto-pause health
ALTER TABLE public.rss_feeds
  ADD COLUMN IF NOT EXISTS last_polled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_status TEXT,
  ADD COLUMN IF NOT EXISTS last_item_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_error TEXT,
  ADD COLUMN IF NOT EXISTS consecutive_failures INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS consecutive_empty_polls INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS next_retry_at TIMESTAMPTZ;

-- 2. Search Sites: scrape health + failure backoff / auto-pause
ALTER TABLE public.search_sites
  ADD COLUMN IF NOT EXISTS last_status TEXT,
  ADD COLUMN IF NOT EXISTS last_item_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_error TEXT,
  ADD COLUMN IF NOT EXISTS consecutive_failures INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS next_retry_at TIMESTAMPTZ;

-- 3. RSS Jobs: optional AI provenance + bookmark parity with scraped_jobs
ALTER TABLE public.rss_jobs
  ADD COLUMN IF NOT EXISTS ai_classified BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ai_reason TEXT,
  ADD COLUMN IF NOT EXISTS bookmarked BOOLEAN NOT NULL DEFAULT false;

-- 4. Indexes for efficient due-source cron queries
CREATE INDEX IF NOT EXISTS idx_rss_feeds_enabled_retry
  ON public.rss_feeds (enabled, next_retry_at);

CREATE INDEX IF NOT EXISTS idx_search_sites_user_enabled_retry
  ON public.search_sites (user_id, enabled, next_retry_at);
