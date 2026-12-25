-- Migration: Guarantee ON DELETE CASCADE on EVERY FK referencing auth.users(id) across public schema
-- Fixes "Database error deleting user" caused by pre-existing Dashboard-created FKs (e.g. app_settings)
-- that had ON DELETE NO ACTION and were skipped by `IF NOT EXISTS (conname = ...)`.
-- Also sets a safe default on public.profile.id when it is a UUID column without a default.

-- 1. Upgrade ANY existing foreign key in public schema referencing auth.users(id) without ON DELETE CASCADE
DO $$
DECLARE
    fk RECORD;
    col_list TEXT;
BEGIN
    FOR fk IN
        SELECT
            c.oid AS conoid,
            c.conname,
            n.nspname AS schema_name,
            t.relname AS table_name,
            c.conkey,
            c.confdeltype
        FROM pg_constraint c
        JOIN pg_class t ON t.oid = c.conrelid
        JOIN pg_namespace n ON n.oid = t.relnamespace
        WHERE c.contype = 'f'
          AND n.nspname = 'public'
          AND c.confrelid = 'auth.users'::regclass
          AND c.confdeltype <> 'c'
    LOOP
        SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY ord)
          INTO col_list
          FROM unnest(fk.conkey) WITH ORDINALITY AS k(attnum, ord)
          JOIN pg_attribute a ON a.attrelid = (quote_ident(fk.schema_name) || '.' || quote_ident(fk.table_name))::regclass
                             AND a.attnum = k.attnum;

        IF col_list IS NOT NULL THEN
            EXECUTE format(
                'ALTER TABLE %I.%I DROP CONSTRAINT %I',
                fk.schema_name, fk.table_name, fk.conname
            );
            EXECUTE format(
                'ALTER TABLE %I.%I ADD CONSTRAINT %I FOREIGN KEY (%s) REFERENCES auth.users(id) ON DELETE CASCADE',
                fk.schema_name, fk.table_name, fk.conname, col_list
            );
        END IF;
    END LOOP;
END $$;

-- 2. Ensure core user-owned tables without any FK to auth.users(id) get ON DELETE CASCADE FKs
DO $$
DECLARE
    tbl TEXT;
    con_name TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'app_settings',
        'ai_analysis_reports',
        'notifications',
        'scraped_jobs',
        'email_logs',
        'cv_versions'
    ]
    LOOP
        IF to_regclass('public.' || tbl) IS NOT NULL THEN
            EXECUTE format(
                'DELETE FROM public.%I WHERE user_id IS NOT NULL AND user_id NOT IN (SELECT id FROM auth.users)',
                tbl
            );
            IF NOT EXISTS (
                SELECT 1
                FROM pg_constraint c
                JOIN pg_class t ON t.oid = c.conrelid
                JOIN pg_namespace n ON n.oid = t.relnamespace
                WHERE c.contype = 'f'
                  AND n.nspname = 'public'
                  AND t.relname = tbl
                  AND c.confrelid = 'auth.users'::regclass
            ) THEN
                con_name := tbl || '_user_id_fkey';
                EXECUTE format(
                    'ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE',
                    tbl, con_name
                );
            END IF;
        END IF;
    END LOOP;
END $$;

-- 3. Ensure public.profile.id has a safe default when it is a UUID column without one
DO $$
DECLARE
    id_type TEXT;
    id_default TEXT;
BEGIN
    SELECT data_type, column_default
      INTO id_type, id_default
      FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'profile'
       AND column_name = 'id';

    IF id_type = 'uuid' AND id_default IS NULL THEN
        -- Only set default gen_random_uuid() when profile.id is not itself constrained as an FK to auth.users(id)
        IF NOT EXISTS (
            SELECT 1
            FROM pg_constraint c
            JOIN pg_class t ON t.oid = c.conrelid
            JOIN pg_namespace n ON n.oid = t.relnamespace
            JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(c.conkey)
            WHERE c.contype = 'f'
              AND n.nspname = 'public'
              AND t.relname = 'profile'
              AND a.attname = 'id'
              AND c.confrelid = 'auth.users'::regclass
        ) THEN
            EXECUTE 'ALTER TABLE public.profile ALTER COLUMN id SET DEFAULT gen_random_uuid()';
        END IF;
    END IF;
END $$;
