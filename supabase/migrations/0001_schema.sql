-- =============================================================================
-- Smart Student Assessment Feedback System — database schema
-- Run in the Supabase SQL editor, or with `supabase db push`.
-- =============================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
do $$ begin
  create type user_role as enum ('instructor', 'student');
exception when duplicate_object then null; end $$;

do $$ begin
  create type assessment_type as enum (
    'quiz', 'midterm', 'final', 'assignment',
    'individual_project', 'group_project', 'practical', 'lab'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type feedback_status as enum ('draft', 'approved', 'published');
exception when duplicate_object then null; end $$;

do $$ begin
  create type notification_status as enum ('queued', 'sent', 'failed', 'skipped');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------------
-- Users (profiles linked 1:1 to auth.users)
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id             uuid primary key references auth.users (id) on delete cascade,
  email          text not null unique,
  full_name      text not null default '',
  role           user_role not null default 'student',
  student_number text,
  created_at     timestamptz not null default now()
);

-- Role comes ONLY from app_metadata, which can be set exclusively with the
-- service-role key (never by the user), so nobody can self-promote.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name, role, student_number)
  values (
    new.id,
    lower(new.email),
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    coalesce((new.raw_app_meta_data ->> 'role')::user_role, 'student'),
    new.raw_user_meta_data ->> 'student_number'
  )
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Courses & enrolment
-- ---------------------------------------------------------------------------
create table if not exists public.courses (
  id            uuid primary key default gen_random_uuid(),
  instructor_id uuid not null references public.profiles (id) on delete cascade,
  code          text not null,
  title         text not null,
  term          text not null default '',
  description   text not null default '',
  created_at    timestamptz not null default now(),
  unique (instructor_id, code, term)
);

create table if not exists public.course_students (
  course_id   uuid not null references public.courses (id) on delete cascade,
  student_id  uuid not null references public.profiles (id) on delete cascade,
  enrolled_at timestamptz not null default now(),
  primary key (course_id, student_id)
);
create index if not exists course_students_student_idx on public.course_students (student_id);

-- ---------------------------------------------------------------------------
-- Course Learning Outcomes
-- ---------------------------------------------------------------------------
create table if not exists public.clos (
  id          uuid primary key default gen_random_uuid(),
  course_id   uuid not null references public.courses (id) on delete cascade,
  code        text not null,
  description text not null,
  created_at  timestamptz not null default now(),
  unique (course_id, code)
);

-- ---------------------------------------------------------------------------
-- Assessments & questions/criteria
-- ---------------------------------------------------------------------------
create table if not exists public.assessments (
  id             uuid primary key default gen_random_uuid(),
  course_id      uuid not null references public.courses (id) on delete cascade,
  title          text not null,
  type           assessment_type not null,
  max_score      numeric(8,2) not null check (max_score > 0),
  pass_threshold numeric(5,2) not null default 60 check (pass_threshold between 0 and 100),
  clo_target     numeric(5,2) not null default 70 check (clo_target between 0 and 100),
  held_on        date,
  description    text not null default '',
  created_at     timestamptz not null default now()
);
create index if not exists assessments_course_idx on public.assessments (course_id);

create table if not exists public.assessment_questions (
  id                uuid primary key default gen_random_uuid(),
  assessment_id     uuid not null references public.assessments (id) on delete cascade,
  number            int not null check (number > 0),
  prompt            text not null default '',
  topic             text not null default '',
  max_score         numeric(8,2) not null check (max_score > 0),
  correct_answer    text not null default '',
  common_mistakes   text not null default '',
  lecture_reference text not null default '',
  unique (assessment_id, number)
);

create table if not exists public.question_clo_mapping (
  question_id uuid not null references public.assessment_questions (id) on delete cascade,
  clo_id      uuid not null references public.clos (id) on delete cascade,
  primary key (question_id, clo_id)
);

-- ---------------------------------------------------------------------------
-- Results & answers
-- ---------------------------------------------------------------------------
create table if not exists public.student_results (
  id            uuid primary key default gen_random_uuid(),
  assessment_id uuid not null references public.assessments (id) on delete cascade,
  student_id    uuid not null references public.profiles (id) on delete cascade,
  total_score   numeric(8,2) not null check (total_score >= 0),
  updated_at    timestamptz not null default now(),
  unique (assessment_id, student_id)
);
create index if not exists student_results_student_idx on public.student_results (student_id);

create table if not exists public.student_answers (
  id          uuid primary key default gen_random_uuid(),
  result_id   uuid not null references public.student_results (id) on delete cascade,
  question_id uuid not null references public.assessment_questions (id) on delete cascade,
  score       numeric(8,2) not null check (score >= 0),
  response    text not null default '',
  is_correct  boolean,
  note        text not null default '',
  unique (result_id, question_id)
);

-- ---------------------------------------------------------------------------
-- Feedback
-- ---------------------------------------------------------------------------
create table if not exists public.feedback (
  id               uuid primary key default gen_random_uuid(),
  assessment_id    uuid not null references public.assessments (id) on delete cascade,
  student_id       uuid not null references public.profiles (id) on delete cascade,
  result_id        uuid not null references public.student_results (id) on delete cascade,
  status           feedback_status not null default 'draft',
  source           text not null default 'rules' check (source in ('rules', 'ai', 'manual')),
  overall_summary  text not null default '',
  strengths        jsonb not null default '[]'::jsonb,
  improvements     jsonb not null default '[]'::jsonb,
  encouragement    text not null default '',
  generated_at     timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  approved_by      uuid references public.profiles (id),
  approved_at      timestamptz,
  published_at     timestamptz,
  first_viewed_at  timestamptz,
  last_viewed_at   timestamptz,
  view_count       int not null default 0,
  unique (assessment_id, student_id)
);
create index if not exists feedback_student_idx on public.feedback (student_id);

create table if not exists public.feedback_recommendations (
  id          uuid primary key default gen_random_uuid(),
  feedback_id uuid not null references public.feedback (id) on delete cascade,
  position    int not null default 0,
  text        text not null,
  category    text not null default 'general'
);

create table if not exists public.notifications (
  id                  uuid primary key default gen_random_uuid(),
  feedback_id         uuid not null references public.feedback (id) on delete cascade,
  student_id          uuid not null references public.profiles (id) on delete cascade,
  channel             text not null default 'email',
  recipient           text not null,
  status              notification_status not null default 'queued',
  provider_message_id text,
  error               text,
  created_by          uuid references public.profiles (id),
  created_at          timestamptz not null default now(),
  sent_at             timestamptz
);
create index if not exists notifications_feedback_idx on public.notifications (feedback_id);

-- ---------------------------------------------------------------------------
-- Audit log (append-only for clients)
-- ---------------------------------------------------------------------------
create table if not exists public.audit_logs (
  id          bigint generated always as identity primary key,
  actor_id    uuid references public.profiles (id) on delete set null,
  action      text not null,
  entity_type text not null,
  entity_id   text,
  details     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index if not exists audit_logs_actor_idx on public.audit_logs (actor_id, created_at desc);

-- =============================================================================
-- Helper functions for RLS (security definer avoids recursive policy checks)
-- =============================================================================
create or replace function public.is_instructor()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'instructor');
$$;

create or replace function public.owns_course(cid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from courses where id = cid and instructor_id = auth.uid());
$$;

create or replace function public.is_enrolled(cid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from course_students where course_id = cid and student_id = auth.uid());
$$;

create or replace function public.course_of_assessment(aid uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select course_id from assessments where id = aid;
$$;

create or replace function public.course_of_question(qid uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select a.course_id from assessment_questions q join assessments a on a.id = q.assessment_id where q.id = qid;
$$;

create or replace function public.course_of_result(rid uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select a.course_id from student_results r join assessments a on a.id = r.assessment_id where r.id = rid;
$$;

create or replace function public.course_of_feedback(fid uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select a.course_id from feedback f join assessments a on a.id = f.assessment_id where f.id = fid;
$$;

-- A student may see a result only once its feedback is published.
create or replace function public.result_released(rid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from student_results r
    join feedback f on f.result_id = r.id and f.status = 'published'
    where r.id = rid and r.student_id = auth.uid()
  );
$$;

create or replace function public.teaches_student(sid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from course_students cs join courses c on c.id = cs.course_id
    where cs.student_id = sid and c.instructor_id = auth.uid()
  );
$$;

-- Students record that they opened their feedback (delivery/access tracking).
create or replace function public.mark_feedback_viewed(fid uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  update feedback
     set view_count = view_count + 1,
         first_viewed_at = coalesce(first_viewed_at, now()),
         last_viewed_at = now()
   where id = fid and student_id = auth.uid() and status = 'published';
  if found then
    insert into audit_logs (actor_id, action, entity_type, entity_id)
    values (auth.uid(), 'feedback.viewed', 'feedback', fid::text);
  end if;
end $$;

revoke all on function public.mark_feedback_viewed(uuid) from public, anon;
grant execute on function public.mark_feedback_viewed(uuid) to authenticated;

-- =============================================================================
-- Row Level Security
-- =============================================================================
alter table public.profiles                 enable row level security;
alter table public.courses                  enable row level security;
alter table public.course_students          enable row level security;
alter table public.clos                     enable row level security;
alter table public.assessments              enable row level security;
alter table public.assessment_questions     enable row level security;
alter table public.question_clo_mapping     enable row level security;
alter table public.student_results          enable row level security;
alter table public.student_answers          enable row level security;
alter table public.feedback                 enable row level security;
alter table public.feedback_recommendations enable row level security;
alter table public.notifications            enable row level security;
alter table public.audit_logs               enable row level security;

-- Anonymous users get nothing.
revoke all on all tables in schema public from anon;

-- profiles ------------------------------------------------------------------
drop policy if exists profiles_self_select on public.profiles;
create policy profiles_self_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.teaches_student(id));

-- Users may only change their display name (column-level grant below).
drop policy if exists profiles_self_update on public.profiles;
create policy profiles_self_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
revoke update on public.profiles from authenticated;
grant update (full_name) on public.profiles to authenticated;

-- courses -------------------------------------------------------------------
drop policy if exists courses_instructor_all on public.courses;
create policy courses_instructor_all on public.courses for all to authenticated
  using (instructor_id = auth.uid())
  with check (instructor_id = auth.uid() and public.is_instructor());

drop policy if exists courses_student_select on public.courses;
create policy courses_student_select on public.courses for select to authenticated
  using (public.is_enrolled(id));

-- course_students -----------------------------------------------------------
drop policy if exists cs_instructor_all on public.course_students;
create policy cs_instructor_all on public.course_students for all to authenticated
  using (public.owns_course(course_id)) with check (public.owns_course(course_id));

drop policy if exists cs_student_select on public.course_students;
create policy cs_student_select on public.course_students for select to authenticated
  using (student_id = auth.uid());

-- clos ----------------------------------------------------------------------
drop policy if exists clos_instructor_all on public.clos;
create policy clos_instructor_all on public.clos for all to authenticated
  using (public.owns_course(course_id)) with check (public.owns_course(course_id));

drop policy if exists clos_student_select on public.clos;
create policy clos_student_select on public.clos for select to authenticated
  using (public.is_enrolled(course_id));

-- assessments ---------------------------------------------------------------
drop policy if exists assessments_instructor_all on public.assessments;
create policy assessments_instructor_all on public.assessments for all to authenticated
  using (public.owns_course(course_id)) with check (public.owns_course(course_id));

drop policy if exists assessments_student_select on public.assessments;
create policy assessments_student_select on public.assessments for select to authenticated
  using (public.is_enrolled(course_id));

-- assessment_questions ------------------------------------------------------
drop policy if exists questions_instructor_all on public.assessment_questions;
create policy questions_instructor_all on public.assessment_questions for all to authenticated
  using (public.owns_course(public.course_of_assessment(assessment_id)))
  with check (public.owns_course(public.course_of_assessment(assessment_id)));

drop policy if exists questions_student_select on public.assessment_questions;
create policy questions_student_select on public.assessment_questions for select to authenticated
  using (public.is_enrolled(public.course_of_assessment(assessment_id)));

-- question_clo_mapping ------------------------------------------------------
drop policy if exists qcm_instructor_all on public.question_clo_mapping;
create policy qcm_instructor_all on public.question_clo_mapping for all to authenticated
  using (public.owns_course(public.course_of_question(question_id)))
  with check (public.owns_course(public.course_of_question(question_id)));

drop policy if exists qcm_student_select on public.question_clo_mapping;
create policy qcm_student_select on public.question_clo_mapping for select to authenticated
  using (public.is_enrolled(public.course_of_question(question_id)));

-- student_results -----------------------------------------------------------
drop policy if exists results_instructor_all on public.student_results;
create policy results_instructor_all on public.student_results for all to authenticated
  using (public.owns_course(public.course_of_assessment(assessment_id)))
  with check (
    public.owns_course(public.course_of_assessment(assessment_id))
    and exists (select 1 from public.course_students cs
                where cs.student_id = student_results.student_id
                  and cs.course_id = public.course_of_assessment(assessment_id))
  );

drop policy if exists results_student_select on public.student_results;
create policy results_student_select on public.student_results for select to authenticated
  using (student_id = auth.uid() and public.result_released(id));

-- student_answers -----------------------------------------------------------
drop policy if exists answers_instructor_all on public.student_answers;
create policy answers_instructor_all on public.student_answers for all to authenticated
  using (public.owns_course(public.course_of_result(result_id)))
  with check (public.owns_course(public.course_of_result(result_id)));

drop policy if exists answers_student_select on public.student_answers;
create policy answers_student_select on public.student_answers for select to authenticated
  using (public.result_released(result_id));

-- feedback ------------------------------------------------------------------
drop policy if exists feedback_instructor_all on public.feedback;
create policy feedback_instructor_all on public.feedback for all to authenticated
  using (public.owns_course(public.course_of_assessment(assessment_id)))
  with check (public.owns_course(public.course_of_assessment(assessment_id)));

drop policy if exists feedback_student_select on public.feedback;
create policy feedback_student_select on public.feedback for select to authenticated
  using (student_id = auth.uid() and status = 'published');

-- feedback_recommendations --------------------------------------------------
drop policy if exists recs_instructor_all on public.feedback_recommendations;
create policy recs_instructor_all on public.feedback_recommendations for all to authenticated
  using (public.owns_course(public.course_of_feedback(feedback_id)))
  with check (public.owns_course(public.course_of_feedback(feedback_id)));

drop policy if exists recs_student_select on public.feedback_recommendations;
create policy recs_student_select on public.feedback_recommendations for select to authenticated
  using (exists (select 1 from public.feedback f
                 where f.id = feedback_id and f.student_id = auth.uid() and f.status = 'published'));

-- notifications (instructors only) ------------------------------------------
drop policy if exists notifications_instructor_select on public.notifications;
create policy notifications_instructor_select on public.notifications for select to authenticated
  using (public.owns_course(public.course_of_feedback(feedback_id)));

drop policy if exists notifications_instructor_insert on public.notifications;
create policy notifications_instructor_insert on public.notifications for insert to authenticated
  with check (public.owns_course(public.course_of_feedback(feedback_id)) and created_by = auth.uid());

drop policy if exists notifications_instructor_update on public.notifications;
create policy notifications_instructor_update on public.notifications for update to authenticated
  using (public.owns_course(public.course_of_feedback(feedback_id)))
  with check (public.owns_course(public.course_of_feedback(feedback_id)));

-- audit_logs: insert own rows; instructors read their own trail. No update/delete.
drop policy if exists audit_insert_own on public.audit_logs;
create policy audit_insert_own on public.audit_logs for insert to authenticated
  with check (actor_id = auth.uid());

drop policy if exists audit_select_own on public.audit_logs;
create policy audit_select_own on public.audit_logs for select to authenticated
  using (actor_id = auth.uid() and public.is_instructor());
