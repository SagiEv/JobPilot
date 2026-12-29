-- Migration: Persist per-user Company Intel curation states (Starred / Hidden) across devices
-- Raw scraped interview results remain ephemeral (client localStorage ring buffer + server LRU cache);
-- only compact user curation state lives in Postgres with strict RLS and ON DELETE CASCADE.

CREATE TABLE IF NOT EXISTS public.recon_item_states (
    id BIGSERIAL PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    scope_key TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'theworker',
    external_id TEXT NOT NULL,
    starred BOOLEAN NOT NULL DEFAULT false,
    hidden BOOLEAN NOT NULL DEFAULT false,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT recon_item_states_scope_key_len_chk CHECK (char_length(btrim(scope_key)) BETWEEN 1 AND 320),
    CONSTRAINT recon_item_states_source_len_chk CHECK (char_length(btrim(source)) BETWEEN 1 AND 32),
    CONSTRAINT recon_item_states_external_id_len_chk CHECK (char_length(btrim(external_id)) BETWEEN 1 AND 128),
    CONSTRAINT recon_item_states_non_empty_chk CHECK (starred OR hidden),
    CONSTRAINT recon_item_states_unique_user_item UNIQUE (user_id, scope_key, source, external_id)
);

CREATE INDEX IF NOT EXISTS idx_recon_item_states_user_scope
    ON public.recon_item_states (user_id, scope_key);

ALTER TABLE public.recon_item_states ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = 'recon_item_states' AND policyname = 'recon_item_states_select_own'
    ) THEN
        CREATE POLICY recon_item_states_select_own
            ON public.recon_item_states FOR SELECT
            USING (auth.uid() = user_id);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = 'recon_item_states' AND policyname = 'recon_item_states_insert_own'
    ) THEN
        CREATE POLICY recon_item_states_insert_own
            ON public.recon_item_states FOR INSERT
            WITH CHECK (auth.uid() = user_id);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = 'recon_item_states' AND policyname = 'recon_item_states_update_own'
    ) THEN
        CREATE POLICY recon_item_states_update_own
            ON public.recon_item_states FOR UPDATE
            USING (auth.uid() = user_id)
            WITH CHECK (auth.uid() = user_id);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = 'recon_item_states' AND policyname = 'recon_item_states_delete_own'
    ) THEN
        CREATE POLICY recon_item_states_delete_own
            ON public.recon_item_states FOR DELETE
            USING (auth.uid() = user_id);
    END IF;
END $$;
