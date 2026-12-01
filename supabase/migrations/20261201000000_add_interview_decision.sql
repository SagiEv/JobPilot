-- Add pass/fail decision tracking to interview insights.
-- NULL represents Pending / Undecided so insights can be recorded immediately after an interview.
ALTER TABLE public.interviews
  ADD COLUMN IF NOT EXISTS decision TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'interviews_decision_check'
  ) THEN
    ALTER TABLE public.interviews
      ADD CONSTRAINT interviews_decision_check
      CHECK (decision IS NULL OR decision IN ('passed', 'failed'));
  END IF;
END $$;
