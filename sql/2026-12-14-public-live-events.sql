-- Public live events: guests join with a name (no ACL login) and answer live questions.
-- Questions and answers reuse public.hall_polls / public.hall_poll_responses with module_id = 'event-<id>'.
-- Adds two new tables only; no existing table or row is changed.
BEGIN;

CREATE TABLE IF NOT EXISTS public.live_events (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code       text NOT NULL UNIQUE CHECK (code ~ '^[A-Z2-9]{6}$'),
  title      text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  is_open    boolean NOT NULL DEFAULT true,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.live_event_guests (
  guest_id  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id  uuid NOT NULL REFERENCES public.live_events (id) ON DELETE CASCADE,
  name      text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
  joined_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS live_event_guests_event_idx ON public.live_event_guests (event_id);

COMMIT;
