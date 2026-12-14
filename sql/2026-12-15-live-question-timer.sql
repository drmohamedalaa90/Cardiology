-- Live questions: an optional countdown per question.
-- time_limit_s: seconds the admin chose for this question (NULL = no timer).
-- closes_at:    when answers stop on the current run (NULL = no countdown running).
-- Additive only: existing questions keep working with no timer.
ALTER TABLE public.hall_polls ADD COLUMN IF NOT EXISTS time_limit_s integer;
ALTER TABLE public.hall_polls ADD COLUMN IF NOT EXISTS closes_at timestamptz;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hall_polls_time_limit_s_check') THEN
    ALTER TABLE public.hall_polls ADD CONSTRAINT hall_polls_time_limit_s_check CHECK (time_limit_s IS NULL OR time_limit_s BETWEEN 5 AND 3600);
  END IF;
END $$;
