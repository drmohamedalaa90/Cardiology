-- Public live events: the host can ban a participant (e.g. a fake name).
-- A banned participant is signed out of the event, cannot answer, and is left out of
-- every on-screen list and ranking. Nothing is deleted: the host can lift the ban.
-- Run on the Neon "production" branch (the Worker's database). Safe before or after pushing
-- the Worker: it reads the column defensively and treats everyone as not banned without it.
-- Adds one nullable column; nothing existing is changed or removed.

ALTER TABLE public.live_event_guests ADD COLUMN IF NOT EXISTS banned_at timestamptz;
