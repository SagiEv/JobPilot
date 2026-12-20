-- Refactor rss_feeds and rss_jobs to multi-tenant per-user tables with RLS.
-- Safe on both production (backfills existing unowned rows) and fresh CI Supabase stacks.

-- 1. Add user_id columns
ALTER TABLE rss_feeds
  ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE rss_jobs
  ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE;

-- 2. Backfill existing legacy rows without user_id (assign to primary user if present)
DO $$
DECLARE
  default_owner UUID;
BEGIN
  SELECT id INTO default_owner
  FROM auth.users
  WHERE LOWER(email) = 'sagievroni@gmail.com'
  LIMIT 1;

  IF default_owner IS NULL THEN
    SELECT id INTO default_owner
    FROM auth.users
    ORDER BY created_at ASC
    LIMIT 1;
  END IF;

  IF default_owner IS NOT NULL THEN
    UPDATE rss_feeds SET user_id = default_owner WHERE user_id IS NULL;
    UPDATE rss_jobs SET user_id = default_owner WHERE user_id IS NULL;
  END IF;
END $$;

-- 3. Replace global UNIQUE(url) on rss_jobs with per-user UNIQUE(user_id, url)
ALTER TABLE rss_jobs DROP CONSTRAINT IF EXISTS rss_jobs_url_key;
CREATE UNIQUE INDEX IF NOT EXISTS rss_jobs_user_url_uidx ON rss_jobs (user_id, url);

-- 4. Performance indexes
CREATE INDEX IF NOT EXISTS idx_rss_feeds_user_id ON rss_feeds (user_id);
CREATE INDEX IF NOT EXISTS idx_rss_jobs_user_created ON rss_jobs (user_id, created_at DESC);

-- 5. Enable Row-Level Security with strict per-user policies
ALTER TABLE rss_feeds ENABLE ROW LEVEL SECURITY;
ALTER TABLE rss_jobs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Dev Allow All" ON rss_feeds;
DROP POLICY IF EXISTS "Dev Allow All" ON rss_jobs;
DROP POLICY IF EXISTS "Users can view their own rss feeds" ON rss_feeds;
DROP POLICY IF EXISTS "Users can insert their own rss feeds" ON rss_feeds;
DROP POLICY IF EXISTS "Users can update their own rss feeds" ON rss_feeds;
DROP POLICY IF EXISTS "Users can delete their own rss feeds" ON rss_feeds;
DROP POLICY IF EXISTS "Users can view their own rss jobs" ON rss_jobs;
DROP POLICY IF EXISTS "Users can insert their own rss jobs" ON rss_jobs;
DROP POLICY IF EXISTS "Users can update their own rss jobs" ON rss_jobs;
DROP POLICY IF EXISTS "Users can delete their own rss jobs" ON rss_jobs;

CREATE POLICY "Users can view their own rss feeds"
  ON rss_feeds FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert their own rss feeds"
  ON rss_feeds FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update their own rss feeds"
  ON rss_feeds FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "Users can delete their own rss feeds"
  ON rss_feeds FOR DELETE USING (auth.uid() = user_id);

CREATE POLICY "Users can view their own rss jobs"
  ON rss_jobs FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can insert their own rss jobs"
  ON rss_jobs FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update their own rss jobs"
  ON rss_jobs FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "Users can delete their own rss jobs"
  ON rss_jobs FOR DELETE USING (auth.uid() = user_id);
