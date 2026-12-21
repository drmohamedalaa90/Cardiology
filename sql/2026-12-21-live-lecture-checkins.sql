-- Public live events: per-lecture check-ins, so each lecture's joining screen shows who is in
-- for that lecture (not everyone who ever joined the event).
-- Run on the Neon "production" branch (the Worker's database). Additive only: one new column
-- and one new table; nothing existing is changed or removed. The Worker works with or without it.
BEGIN;

ALTER TABLE public.live_events ADD COLUMN IF NOT EXISTS current_session integer;

CREATE TABLE IF NOT EXISTS public.live_event_checkins (
  event_id       uuid NOT NULL REFERENCES public.live_events (id) ON DELETE CASCADE,
  session_number integer NOT NULL CHECK (session_number BETWEEN 1 AND 50),
  guest_id       uuid NOT NULL REFERENCES public.live_event_guests (guest_id) ON DELETE CASCADE,
  checked_in_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, session_number, guest_id)
);

COMMIT;
