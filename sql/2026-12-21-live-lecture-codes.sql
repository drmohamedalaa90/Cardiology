-- Public live events: each lecture gets its own join code and QR. A phone that opens a lecture's
-- code checks in to that lecture and only sees that lecture's questions.
-- Run on the Neon "production" branch (the Worker's database). Additive only: one new table.
-- Codes are created by the Worker the first time the host opens a lecture.
BEGIN;

CREATE TABLE IF NOT EXISTS public.live_event_lectures (
  event_id       uuid NOT NULL REFERENCES public.live_events (id) ON DELETE CASCADE,
  session_number integer NOT NULL CHECK (session_number BETWEEN 1 AND 50),
  code           text NOT NULL UNIQUE CHECK (code ~ '^[A-Z2-9]{6}$'),
  created_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, session_number)
);

COMMIT;
