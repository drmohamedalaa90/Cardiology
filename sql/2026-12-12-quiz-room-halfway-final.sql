-- ACL Quiz Room: Halfway Quiz + Final Quiz (ECG diagnosis part, MCQ part)
-- Target: Neon project "ACL", branch "production" (the branch the acl-neon-api Worker uses).
-- Additive only: no rows are deleted or rewritten except the Halfway quiz settings
-- (title + closed flag). Existing quiz, attempts and sessions become quiz_key = 'halfway'.
--
-- Before running: create a Neon backup branch from "production" and record row counts:
--   select (select count(*) from public.acl_native_quizzes) quizzes,
--          (select count(*) from public.acl_native_quiz_attempts) attempts,
--          (select count(*) from public.acl_native_quiz_sessions) sessions;
-- Deploy the matching Worker immediately afterwards: the previous Worker's
-- ON CONFLICT(course_id) / (course_id, profile_id) clauses no longer match the new keys.

begin;

alter table public.acl_native_quizzes
  add column quiz_key text not null default 'halfway';

alter table public.acl_native_quiz_attempts
  add column quiz_key text not null default 'halfway',
  add column points numeric(6,1),
  add column review jsonb,
  add column review_status text;

alter table public.acl_native_quiz_sessions
  add column quiz_key text not null default 'halfway';

alter table public.acl_native_quizzes
  drop constraint acl_native_quizzes_pkey,
  add constraint acl_native_quizzes_pkey primary key (course_id, quiz_key);

alter table public.acl_native_quiz_attempts
  drop constraint acl_native_quiz_attempts_pkey,
  add constraint acl_native_quiz_attempts_pkey primary key (course_id, quiz_key, profile_id);

alter table public.acl_native_quiz_sessions
  drop constraint acl_native_quiz_sessions_pkey,
  add constraint acl_native_quiz_sessions_pkey primary key (course_id, quiz_key, profile_id);

alter table public.acl_native_quiz_attempts
  add constraint acl_native_quiz_attempts_quiz_key_check check (quiz_key in ('halfway','final-ecg','final-mcq','test-ecg')),
  add constraint acl_native_quiz_attempts_review_status_check check (review_status is null or review_status in ('pending','final'));

-- Halfway quiz: keep every existing setting (including ecg_locked), add title and close it.
update public.acl_native_quizzes
   set settings = settings || '{"title":"Halfway Quiz","closed":true,"published":false,"started":false}'::jsonb,
       updated_at = now()
 where quiz_key = 'halfway' and jsonb_typeof(settings) = 'object';

-- Existing Halfway attempts: points mirror the stored score.
update public.acl_native_quiz_attempts set points = score where quiz_key = 'halfway' and points is null;

commit;

-- Rollback (only if no Final Quiz rows exist yet):
-- begin;
-- alter table public.acl_native_quiz_attempts drop constraint acl_native_quiz_attempts_pkey, add constraint acl_native_quiz_attempts_pkey primary key (course_id, profile_id);
-- ... same for sessions and quizzes, then drop the added columns; restore settings from the backup branch.
-- commit;

-- 2026-12-12 (later): Test Quiz (ECG diagnosis) for access checks. Applied on production.
-- alter table public.acl_native_quiz_attempts drop constraint acl_native_quiz_attempts_quiz_key_check,
--   add constraint acl_native_quiz_attempts_quiz_key_check check (quiz_key in ('halfway','final-ecg','final-mcq','test-ecg'));
