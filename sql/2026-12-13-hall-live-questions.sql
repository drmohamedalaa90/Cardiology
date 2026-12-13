-- Live questions in the Visitors' Hall (production branch, used by the acl-neon-api Worker).
-- Adds two new tables only; no existing table or row is changed.
BEGIN;

CREATE TABLE IF NOT EXISTS public.hall_polls (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  module_id      text NOT NULL,
  session_number integer NOT NULL CHECK (session_number BETWEEN 1 AND 50),
  question       text NOT NULL CHECK (char_length(question) BETWEEN 1 AND 600),
  options        jsonb NOT NULL CHECK (jsonb_typeof(options) = 'array' AND jsonb_array_length(options) BETWEEN 2 AND 6),
  correct        jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(correct) = 'array'),
  image_url      text,
  display_order  integer NOT NULL DEFAULT 0,
  status         text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'open', 'closed')),
  reveal         text NOT NULL DEFAULT 'none' CHECK (reveal IN ('none', 'results', 'answer')),
  display        text NOT NULL DEFAULT 'none' CHECK (display IN ('none', 'fast', 'all', 'correct')),
  is_current     boolean NOT NULL DEFAULT false,
  opened_at      timestamptz,
  created_by     text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hall_polls_module_session_idx ON public.hall_polls (module_id, session_number, display_order);
-- At most one question is on screen per course.
CREATE UNIQUE INDEX IF NOT EXISTS hall_polls_one_current_idx ON public.hall_polls (module_id) WHERE is_current;

CREATE TABLE IF NOT EXISTS public.hall_poll_responses (
  poll_id      uuid NOT NULL REFERENCES public.hall_polls (id) ON DELETE CASCADE,
  user_id      text NOT NULL,
  selected     integer NOT NULL CHECK (selected BETWEEN 0 AND 5),
  is_correct   boolean,
  response_ms  integer NOT NULL CHECK (response_ms >= 0),
  responded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (poll_id, user_id)
);
CREATE INDEX IF NOT EXISTS hall_poll_responses_speed_idx ON public.hall_poll_responses (poll_id, response_ms);

COMMIT;
