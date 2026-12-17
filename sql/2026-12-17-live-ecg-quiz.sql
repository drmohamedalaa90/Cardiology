-- ECG Quiz inside a public live event (live.html): self-paced, passcode, start/end window.
-- Run on the Neon "production" branch (the Worker's database) BEFORE pushing the Worker.
-- Adds two new tables only; nothing existing is changed.

CREATE TABLE IF NOT EXISTS public.live_ecg_quizzes (
  event_id   uuid PRIMARY KEY REFERENCES public.live_events (id) ON DELETE CASCADE,
  title      text NOT NULL DEFAULT 'ECG Demystified Quiz',
  passcode   text NOT NULL DEFAULT '',
  opens_at   timestamptz,
  closes_at  timestamptz,
  limit_s    integer NOT NULL DEFAULT 600 CHECK (limit_s BETWEEN 60 AND 7200),
  questions  jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.live_ecg_attempts (
  event_id    uuid NOT NULL REFERENCES public.live_events (id) ON DELETE CASCADE,
  guest_id    uuid NOT NULL REFERENCES public.live_event_guests (guest_id) ON DELETE CASCADE,
  started_at  timestamptz NOT NULL DEFAULT now(),
  deadline    timestamptz NOT NULL,
  pos         integer NOT NULL DEFAULT 0,      -- the ECG the participant is on (0-based)
  view        text,                            -- the one screen allowed to show it
  shown_at    timestamptz,                     -- when that ECG first appeared
  answers     jsonb NOT NULL DEFAULT '[]'::jsonb,
  finished_at timestamptz,
  score       integer NOT NULL DEFAULT 0,
  left_count  integer NOT NULL DEFAULT 0,
  PRIMARY KEY (event_id, guest_id)
);
