-- CardioCoin Challenge, part 2: episodes, fans answering every question, host timers, star question bank.
-- Additive: three new tables, new columns on the CardioCoin tables created earlier the same day.
BEGIN;

-- An episode holds several competitors in a row. Registration and the fans leaderboard belong to the episode.
CREATE TABLE IF NOT EXISTS public.live_game_episodes (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id   uuid NOT NULL REFERENCES public.live_events (id) ON DELETE CASCADE,
  number     integer NOT NULL CHECK (number > 0),
  is_current boolean NOT NULL DEFAULT true,
  status     text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'ended')),
  screen     text NOT NULL DEFAULT 'game' CHECK (screen IN ('game', 'standings')),
  speed_s    integer NOT NULL DEFAULT 20 CHECK (speed_s BETWEEN 5 AND 600),
  fan_s      integer NOT NULL DEFAULT 30 CHECK (fan_s BETWEEN 5 AND 600),
  vote_s     integer NOT NULL DEFAULT 20 CHECK (vote_s BETWEEN 5 AND 600),
  created_at timestamptz NOT NULL DEFAULT now(),
  ended_at   timestamptz
);
CREATE INDEX IF NOT EXISTS live_game_episodes_event_idx ON public.live_game_episodes (event_id, is_current, number);

CREATE TABLE IF NOT EXISTS public.live_episode_players (
  episode_id    uuid NOT NULL REFERENCES public.live_game_episodes (id) ON DELETE CASCADE,
  guest_id      uuid NOT NULL REFERENCES public.live_event_guests (guest_id) ON DELETE CASCADE,
  registered_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (episode_id, guest_id)
);

-- Every fan's answer to every question (also used as the attendee vote).
CREATE TABLE IF NOT EXISTS public.live_game_fan_answers (
  game_id     uuid NOT NULL REFERENCES public.live_games (id) ON DELETE CASCADE,
  question_id uuid NOT NULL,
  guest_id    uuid NOT NULL REFERENCES public.live_event_guests (guest_id) ON DELETE CASCADE,
  selected    integer NOT NULL CHECK (selected BETWEEN 0 AND 3),
  ms          integer NOT NULL DEFAULT 0,
  correct     boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (game_id, question_id, guest_id)
);

ALTER TABLE public.live_games
  ADD COLUMN IF NOT EXISTS episode_id uuid REFERENCES public.live_game_episodes (id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS closes_at timestamptz,
  ADD COLUMN IF NOT EXISTS scored_questions jsonb NOT NULL DEFAULT '[]'::jsonb;
CREATE INDEX IF NOT EXISTS live_games_episode_idx ON public.live_games (episode_id, created_at);

-- Difficulty: 0 = speed question, 1..5 stars (questions 1-3 one star, 4-6 two stars ... 13-15 five stars).
ALTER TABLE public.live_game_questions ADD COLUMN IF NOT EXISTS stars integer;
UPDATE public.live_game_questions SET stars = CASE WHEN level = 0 THEN 0 ELSE least(5, greatest(1, (level + 2) / 3)) END WHERE stars IS NULL;
ALTER TABLE public.live_game_questions ALTER COLUMN stars SET DEFAULT 1;
ALTER TABLE public.live_game_questions ALTER COLUMN stars SET NOT NULL;
ALTER TABLE public.live_game_questions ALTER COLUMN level DROP NOT NULL;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'live_game_questions_stars_check') THEN
    ALTER TABLE public.live_game_questions ADD CONSTRAINT live_game_questions_stars_check CHECK (stars BETWEEN 0 AND 5);
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS live_game_questions_stars_idx ON public.live_game_questions (event_id, stars);

COMMIT;
