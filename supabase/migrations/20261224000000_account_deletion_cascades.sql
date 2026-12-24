-- Migration: Ensure ON DELETE CASCADE on all user-owned tables + service_role-only safety purge RPC
-- Guarantees atomic all-or-nothing user deletion via auth.admin.deleteUser(userId) with zero orphaned PII/secrets.

-- 1. Clean up any pre-existing orphaned rows before adding FK constraints
DELETE FROM public.app_settings
 WHERE user_id IS NOT NULL
   AND user_id NOT IN (SELECT id FROM auth.users);

DELETE FROM public.ai_analysis_reports
 WHERE user_id IS NOT NULL
   AND user_id NOT IN (SELECT id FROM auth.users);

DELETE FROM public.notifications
 WHERE user_id IS NOT NULL
   AND user_id NOT IN (SELECT id FROM auth.users);

DELETE FROM public.scraped_jobs
 WHERE user_id IS NOT NULL
   AND user_id NOT IN (SELECT id FROM auth.users);

-- 2. Add idempotent ON DELETE CASCADE foreign keys to auth.users(id)
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'app_settings_user_id_fkey'
    ) THEN
        ALTER TABLE public.app_settings
            ADD CONSTRAINT app_settings_user_id_fkey
            FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'ai_analysis_reports_user_id_fkey'
    ) THEN
        ALTER TABLE public.ai_analysis_reports
            ADD CONSTRAINT ai_analysis_reports_user_id_fkey
            FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'notifications_user_id_fkey'
    ) THEN
        ALTER TABLE public.notifications
            ADD CONSTRAINT notifications_user_id_fkey
            FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'scraped_jobs_user_id_fkey'
    ) THEN
        ALTER TABLE public.scraped_jobs
            ADD CONSTRAINT scraped_jobs_user_id_fkey
            FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
    END IF;

    -- Optional tables created outside baseline init.sql (e.g., email_logs, cv_versions)
    IF to_regclass('public.email_logs') IS NOT NULL THEN
        EXECUTE 'DELETE FROM public.email_logs WHERE user_id IS NOT NULL AND user_id NOT IN (SELECT id FROM auth.users)';
        IF NOT EXISTS (
            SELECT 1 FROM pg_constraint WHERE conname = 'email_logs_user_id_fkey'
        ) THEN
            EXECUTE 'ALTER TABLE public.email_logs ADD CONSTRAINT email_logs_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE';
        END IF;
    END IF;

    IF to_regclass('public.cv_versions') IS NOT NULL THEN
        EXECUTE 'DELETE FROM public.cv_versions WHERE user_id IS NOT NULL AND user_id NOT IN (SELECT id FROM auth.users)';
        IF NOT EXISTS (
            SELECT 1 FROM pg_constraint WHERE conname = 'cv_versions_user_id_fkey'
        ) THEN
            EXECUTE 'ALTER TABLE public.cv_versions ADD CONSTRAINT cv_versions_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE';
        END IF;
    END IF;
END $$;

-- 3. Service-role-only atomic safety sweep RPC (uncallable from browser anon/authenticated roles)
CREATE OR REPLACE FUNCTION public.purge_user_data(p_user_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF p_user_id IS NULL THEN
        RAISE EXCEPTION 'p_user_id must not be null';
    END IF;

    DELETE FROM public.app_settings WHERE user_id = p_user_id;
    DELETE FROM public.ai_analysis_reports WHERE user_id = p_user_id;
    DELETE FROM public.notifications WHERE user_id = p_user_id;
    DELETE FROM public.scraped_jobs WHERE user_id = p_user_id;

    IF to_regclass('public.email_logs') IS NOT NULL THEN
        EXECUTE 'DELETE FROM public.email_logs WHERE user_id = $1' USING p_user_id;
    END IF;

    IF to_regclass('public.cv_versions') IS NOT NULL THEN
        EXECUTE 'DELETE FROM public.cv_versions WHERE user_id = $1' USING p_user_id;
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.purge_user_data(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.purge_user_data(UUID) FROM anon;
REVOKE ALL ON FUNCTION public.purge_user_data(UUID) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.purge_user_data(UUID) TO service_role;
