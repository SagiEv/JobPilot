-- Lookup auth user confirmation status and linked providers by email (service_role only).
-- Used by POST /auth/forgot-password to avoid sending password reset emails to Google-linked
-- or unconfirmed accounts while keeping responses non-enumerating.

CREATE OR REPLACE FUNCTION public.get_auth_user_providers(p_email TEXT)
RETURNS TABLE (
  email_confirmed BOOLEAN,
  providers TEXT[]
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  RETURN QUERY
  SELECT
    (u.email_confirmed_at IS NOT NULL) AS email_confirmed,
    COALESCE(
      ARRAY(
        SELECT DISTINCT i.provider::TEXT
        FROM auth.identities i
        WHERE i.user_id = u.id
      ),
      ARRAY[]::TEXT[]
    ) AS providers
  FROM auth.users u
  WHERE lower(u.email) = lower(trim(p_email))
    AND u.deleted_at IS NULL
  LIMIT 1;
END;
$$;

REVOKE ALL ON FUNCTION public.get_auth_user_providers(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_auth_user_providers(TEXT) FROM anon;
REVOKE ALL ON FUNCTION public.get_auth_user_providers(TEXT) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.get_auth_user_providers(TEXT) TO service_role;
