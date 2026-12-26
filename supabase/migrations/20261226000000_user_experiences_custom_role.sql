-- Allow free-text custom role titles on user_experiences (while keeping optional FK to roles_dictionary)
ALTER TABLE public.user_experiences
  ADD COLUMN IF NOT EXISTS custom_role TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'user_experiences_custom_role_len_chk'
  ) THEN
    ALTER TABLE public.user_experiences
      ADD CONSTRAINT user_experiences_custom_role_len_chk
      CHECK (custom_role IS NULL OR char_length(btrim(custom_role)) BETWEEN 2 AND 80);
  END IF;
END $$;
