-- Fix match_projects RPC to match actual projects table columns (id, name, tech, bullets)
-- Previously selected nonexistent columns (title, description, tech_stack), causing Postgres 42703 errors.
-- Uses to_jsonb(projects.bullets) so it works whether bullets is text[] or jsonb.

DROP FUNCTION IF EXISTS match_projects(vector(384), float, int, uuid);

CREATE OR REPLACE FUNCTION match_projects(
  query_embedding vector(384),
  match_threshold float,
  match_count int,
  p_user_id uuid
)
RETURNS TABLE (
  id bigint,
  name text,
  tech text,
  bullets jsonb,
  similarity float
)
LANGUAGE plpgsql
AS $$
BEGIN
  RETURN QUERY
  SELECT
    projects.id::bigint,
    projects.name,
    projects.tech,
    to_jsonb(projects.bullets),
    1 - (projects.embedding <=> query_embedding) AS similarity
  FROM projects
  WHERE projects.user_id = p_user_id
    AND projects.embedding IS NOT NULL
    AND 1 - (projects.embedding <=> query_embedding) > match_threshold
  ORDER BY projects.embedding <=> query_embedding
  LIMIT match_count;
END;
$$;
