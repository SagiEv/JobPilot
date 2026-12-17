-- CV Versions table: up to 10 saved CV versions per user, 1 marked as default
CREATE TABLE IF NOT EXISTS public.cv_versions (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  cv_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_default BOOLEAN NOT NULL DEFAULT false,
  source TEXT NOT NULL DEFAULT 'manual', -- 'manual' | 'cloned' | 'imported' | 'tailored'
  source_meta JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_cv_versions_user_id ON public.cv_versions(user_id);

-- Enforce at most one default CV version per user
CREATE UNIQUE INDEX IF NOT EXISTS idx_cv_versions_one_default
  ON public.cv_versions(user_id) WHERE (is_default = true);

-- Enable Row Level Security
ALTER TABLE public.cv_versions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their own cv_versions" ON public.cv_versions;
CREATE POLICY "Users can view their own cv_versions"
  ON public.cv_versions FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert their own cv_versions" ON public.cv_versions;
CREATE POLICY "Users can insert their own cv_versions"
  ON public.cv_versions FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update their own cv_versions" ON public.cv_versions;
CREATE POLICY "Users can update their own cv_versions"
  ON public.cv_versions FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete their own cv_versions" ON public.cv_versions;
CREATE POLICY "Users can delete their own cv_versions"
  ON public.cv_versions FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);
