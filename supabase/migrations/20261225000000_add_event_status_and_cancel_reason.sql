-- Add status ('scheduled' | 'canceled') and optional cancel_reason to events
ALTER TABLE public.events
    ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'scheduled'
        CHECK (status IN ('scheduled', 'canceled')),
    ADD COLUMN IF NOT EXISTS cancel_reason TEXT;
