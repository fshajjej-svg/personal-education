-- =============================================================================
-- Table privileges for the Supabase API roles.
-- Newer Supabase projects no longer grant these automatically for tables created
-- in SQL. Row Level Security (0001_schema.sql) still decides which ROWS each
-- signed-in user can reach; these grants only allow the API to touch the tables.
-- =============================================================================

grant usage on schema public to authenticated, service_role;

-- Server-side admin client (account creation, seed script). Bypasses RLS by design.
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- Signed-in users: CRUD, filtered by RLS policies.
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- Users may only change their own display name (never role/email).
revoke insert, update, delete on public.profiles from authenticated;
grant update (full_name) on public.profiles to authenticated;

-- Audit log is append-only for clients.
revoke update, delete on public.audit_logs from authenticated;

-- View-tracking RPC and RLS helper functions (called inside policies as the querying user).
grant execute on function public.mark_feedback_viewed(uuid) to authenticated;
grant execute on function
  public.is_instructor(), public.owns_course(uuid), public.is_enrolled(uuid),
  public.course_of_assessment(uuid), public.course_of_question(uuid),
  public.course_of_result(uuid), public.course_of_feedback(uuid),
  public.result_released(uuid), public.teaches_student(uuid)
to authenticated;

-- Anonymous visitors get nothing.
revoke all on all tables in schema public from anon;
