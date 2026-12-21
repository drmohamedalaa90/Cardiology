-- Live lecture questions (hall_polls, used by the Visitors' Hall and public live events):
-- an optional explanation (shown once the answer is revealed), hint (members can open it
-- while answering) and difficulty. Adds three nullable columns only; nothing existing changes.
-- Run on the Neon "production" branch (the Worker's database) BEFORE pushing the Worker.
ALTER TABLE public.hall_polls ADD COLUMN IF NOT EXISTS explanation text;
ALTER TABLE public.hall_polls ADD COLUMN IF NOT EXISTS hint text;
ALTER TABLE public.hall_polls ADD COLUMN IF NOT EXISTS difficulty text;
ALTER TABLE public.hall_polls DROP CONSTRAINT IF EXISTS hall_polls_difficulty_check;
ALTER TABLE public.hall_polls ADD CONSTRAINT hall_polls_difficulty_check CHECK (difficulty IS NULL OR difficulty IN ('easy', 'medium', 'hard'));
