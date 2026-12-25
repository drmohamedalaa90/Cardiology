-- Cardio Rescue Cup: its own join link, short player codes and the cup-day entry.
-- Run on the Neon "production" branch BEFORE pushing the Worker. Only adds columns and one index.
ALTER TABLE public.live_cups ADD COLUMN IF NOT EXISTS join_code text;                           -- the Cup's own link and QR
ALTER TABLE public.live_cups ADD COLUMN IF NOT EXISTS entry_open boolean NOT NULL DEFAULT false; -- cup day: players enter with their code
CREATE UNIQUE INDEX IF NOT EXISTS live_cups_join_code ON public.live_cups (join_code);
ALTER TABLE public.live_cup_players ADD COLUMN IF NOT EXISTS entered_at timestamptz;            -- arrived on cup day
ALTER TABLE public.live_cup_players ADD COLUMN IF NOT EXISTS code_fails integer NOT NULL DEFAULT 0;
ALTER TABLE public.live_cup_players ADD COLUMN IF NOT EXISTS code_fail_at timestamptz;          -- wrong codes in the last minute are limited
