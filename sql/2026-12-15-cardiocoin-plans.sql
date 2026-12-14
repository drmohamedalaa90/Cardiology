-- CardioCoin episode planner: the host chooses each competitor's questions in advance.
-- One row per (event, episode number, competitor number). questions holds 15 entries (question id or null),
-- in ladder order; empty entries fall back to a random unused question of the right difficulty.
-- Additive only: no existing table or row is changed.
BEGIN;

CREATE TABLE IF NOT EXISTS public.live_game_plans (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id          uuid NOT NULL REFERENCES public.live_events (id) ON DELETE CASCADE,
  episode_number    integer NOT NULL CHECK (episode_number BETWEEN 1 AND 99),
  slot              integer NOT NULL CHECK (slot BETWEEN 1 AND 30),
  speed_question_id uuid REFERENCES public.live_game_questions (id) ON DELETE SET NULL,
  questions         jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, episode_number, slot)
);

COMMIT;
