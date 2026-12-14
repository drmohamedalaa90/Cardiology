-- CardioCoin Challenge: a 15-question prize-ladder game inside a public live event.
-- Additive only: four new tables, nothing existing is changed.
BEGIN;

-- Questions for the game. level 0 = the speed (qualifying) question; 1..15 = ladder levels.
-- Several questions per level are allowed: the first unused one is asked, the others are spares
-- for the "Change the question" help.
CREATE TABLE IF NOT EXISTS public.live_game_questions (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id   uuid NOT NULL REFERENCES public.live_events (id) ON DELETE CASCADE,
  level      integer NOT NULL CHECK (level BETWEEN 0 AND 15),
  question   text NOT NULL CHECK (char_length(question) BETWEEN 1 AND 600),
  options    jsonb NOT NULL CHECK (jsonb_typeof(options) = 'array' AND jsonb_array_length(options) = 4),
  correct    integer NOT NULL CHECK (correct BETWEEN 0 AND 3),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS live_game_questions_event_idx ON public.live_game_questions (event_id, level, created_at);

-- One row per game played. Only one game per event is "current" (shown on screens).
CREATE TABLE IF NOT EXISTS public.live_games (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id       uuid NOT NULL REFERENCES public.live_events (id) ON DELETE CASCADE,
  is_current     boolean NOT NULL DEFAULT true,
  status         text NOT NULL DEFAULT 'registration'
                 CHECK (status IN ('registration', 'qualifier', 'ready', 'playing', 'won', 'lost', 'walked', 'ended')),
  contestant_id  uuid REFERENCES public.live_event_guests (guest_id) ON DELETE SET NULL,
  level          integer NOT NULL DEFAULT 1 CHECK (level BETWEEN 1 AND 15),
  question_id    uuid REFERENCES public.live_game_questions (id) ON DELETE SET NULL,
  used_questions jsonb NOT NULL DEFAULT '[]'::jsonb,
  removed        jsonb NOT NULL DEFAULT '[]'::jsonb,
  lifelines      jsonb NOT NULL DEFAULT '{}'::jsonb,
  help           jsonb NOT NULL DEFAULT '{}'::jsonb,
  answer         integer CHECK (answer BETWEEN 0 AND 3),
  answer_state   text NOT NULL DEFAULT 'none' CHECK (answer_state IN ('none', 'open', 'locked', 'correct', 'wrong')),
  opened_at      timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS live_games_event_idx ON public.live_games (event_id, is_current);

-- Attendees who registered for a game, with their speed-question answer.
CREATE TABLE IF NOT EXISTS public.live_game_players (
  game_id       uuid NOT NULL REFERENCES public.live_games (id) ON DELETE CASCADE,
  guest_id      uuid NOT NULL REFERENCES public.live_event_guests (guest_id) ON DELETE CASCADE,
  registered_at timestamptz NOT NULL DEFAULT now(),
  speed_answer  integer CHECK (speed_answer BETWEEN 0 AND 3),
  speed_ms      integer,
  speed_correct boolean,
  PRIMARY KEY (game_id, guest_id)
);

-- "Vote of the attendees" help: one vote per registered attendee per question.
CREATE TABLE IF NOT EXISTS public.live_game_votes (
  game_id     uuid NOT NULL REFERENCES public.live_games (id) ON DELETE CASCADE,
  question_id uuid NOT NULL,
  guest_id    uuid NOT NULL REFERENCES public.live_event_guests (guest_id) ON DELETE CASCADE,
  selected    integer NOT NULL CHECK (selected BETWEEN 0 AND 3),
  PRIMARY KEY (game_id, question_id, guest_id)
);

COMMIT;
