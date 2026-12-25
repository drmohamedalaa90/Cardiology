-- Cardio Rescue Cup inside a public live event (live.html): registration by year, pots, qualifying,
-- play-off, then knockout rounds to the final.
-- Run on the Neon "production" branch (the Worker's database) BEFORE pushing the Worker.
-- Adds six new tables only; nothing existing is changed.

CREATE TABLE IF NOT EXISTS public.live_cups (
  event_id   uuid PRIMARY KEY REFERENCES public.live_events (id) ON DELETE CASCADE,
  reg_open   boolean NOT NULL DEFAULT true,
  drawn_at   timestamptz,                          -- the pots draw closed the registration
  settings   jsonb NOT NULL DEFAULT '{}'::jsonb,   -- bracket size, questions and seconds per stage
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- pot: 1-5 = year 1-5, 6 = intern year 1, 7 = intern year 2
CREATE TABLE IF NOT EXISTS public.live_cup_players (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id      uuid NOT NULL REFERENCES public.live_events (id) ON DELETE CASCADE,
  guest_id      uuid REFERENCES public.live_event_guests (guest_id) ON DELETE SET NULL,
  name          text NOT NULL,
  name_key      text NOT NULL,
  pot           smallint NOT NULL CHECK (pot BETWEEN 1 AND 7),
  code          text NOT NULL,                     -- lets the player come back on another day or phone
  registered_at timestamptz NOT NULL DEFAULT now(),
  removed_at    timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS live_cup_players_name  ON public.live_cup_players (event_id, name_key) WHERE removed_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS live_cup_players_guest ON public.live_cup_players (event_id, guest_id) WHERE removed_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS live_cup_players_code  ON public.live_cup_players (event_id, code);

-- stage: q (qualifying), p (play-off), r32, r16, r8, r4, r2 (final). pot 0 = for every year
CREATE TABLE IF NOT EXISTS public.live_cup_questions (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id   uuid NOT NULL REFERENCES public.live_events (id) ON DELETE CASCADE,
  stage      text NOT NULL CHECK (stage IN ('q', 'p', 'r32', 'r16', 'r8', 'r4', 'r2')),
  pot        smallint NOT NULL DEFAULT 0 CHECK (pot BETWEEN 0 AND 7),
  position   integer NOT NULL DEFAULT 0,
  question   text NOT NULL,
  options    jsonb NOT NULL,
  correct    integer NOT NULL,
  image_url  text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS live_cup_questions_set ON public.live_cup_questions (event_id, stage, pot, position);

-- One timed run of a stage. The questions are copied in when it starts, so later edits never change it.
CREATE TABLE IF NOT EXISTS public.live_cup_heats (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id   uuid NOT NULL REFERENCES public.live_events (id) ON DELETE CASCADE,
  stage      text NOT NULL,
  pot        smallint NOT NULL DEFAULT 0,          -- qualifying runs per pot; 0 for the other stages
  count      integer NOT NULL,
  seconds    integer NOT NULL,
  sets       jsonb NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  closes_at  timestamptz NOT NULL,
  closed_at  timestamptz,
  UNIQUE (event_id, stage, pot)
);

CREATE TABLE IF NOT EXISTS public.live_cup_attempts (
  heat_id     uuid NOT NULL REFERENCES public.live_cup_heats (id) ON DELETE CASCADE,
  player_id   uuid NOT NULL REFERENCES public.live_cup_players (id) ON DELETE CASCADE,
  plan        jsonb NOT NULL,                      -- this player's order of questions and choices
  pos         integer NOT NULL DEFAULT 0,
  shown_at    timestamptz NOT NULL DEFAULT now(),
  answers     jsonb NOT NULL DEFAULT '[]'::jsonb,
  score       integer NOT NULL DEFAULT 0,
  ms          integer NOT NULL DEFAULT 0,
  finished_at timestamptz,
  PRIMARY KEY (heat_id, player_id)
);

CREATE TABLE IF NOT EXISTS public.live_cup_matches (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id  uuid NOT NULL REFERENCES public.live_events (id) ON DELETE CASCADE,
  stage     text NOT NULL,
  slot      integer NOT NULL,
  p1        uuid NOT NULL REFERENCES public.live_cup_players (id) ON DELETE CASCADE,
  p2        uuid REFERENCES public.live_cup_players (id) ON DELETE CASCADE,   -- NULL = goes through without a match
  winner    uuid,
  decided   text,                                  -- score, time, walkover, seed, bye, host
  UNIQUE (event_id, stage, slot)
);
