-- Public live events: which tab participants' phones open on (live.html).
--   'lecture' = Lectures, 'ecg' = Quizzes (ECG Demystified), 'game' = CardioCoin.
-- Run on the Neon "production" branch (the Worker's database). Safe to run before or after pushing
-- the Worker: the Worker reads the column defensively and falls back to 'ecg' (Quizzes) without it.
-- Adds one column with a default; nothing existing is changed or removed.

ALTER TABLE public.live_events
  ADD COLUMN IF NOT EXISTS default_view text NOT NULL DEFAULT 'ecg';

DO $$ BEGIN
  ALTER TABLE public.live_events
    ADD CONSTRAINT live_events_default_view_check CHECK (default_view IN ('lecture', 'ecg', 'game'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
