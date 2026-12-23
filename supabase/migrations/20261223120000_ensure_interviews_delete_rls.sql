-- Ensure authenticated users can delete their own interview insights and linked history rows.
-- Idempotent so re-running across environments repairs any drifted RLS policies safely.

ALTER TABLE public.interviews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can delete their own interviews" ON public.interviews;
CREATE POLICY "Users can delete their own interviews"
ON public.interviews
FOR DELETE
USING (auth.uid() = user_id);

ALTER TABLE public.application_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can delete their own application history" ON public.application_history;
CREATE POLICY "Users can delete their own application history"
ON public.application_history
FOR DELETE
USING (
    EXISTS (
        SELECT 1 FROM public.applications
        WHERE public.applications.id = public.application_history.application_id
        AND public.applications.user_id = auth.uid()
    )
);
