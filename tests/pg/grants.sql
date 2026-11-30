-- Match hosted Supabase: the API roles can reach public tables, and row level
-- security decides what a request sees. Then put back the locks the migrations
-- asked for, which a later GRANT ALL would otherwise undo.

grant usage on schema public to anon, authenticated, service_role;
grant all privileges on all tables in schema public to anon, authenticated, service_role;
grant all privileges on all sequences in schema public to anon, authenticated, service_role;
grant execute on all functions in schema public to anon, authenticated, service_role;

revoke all on function public.claim_pending_commands(uuid, integer, timestamptz) from public, anon, authenticated;
grant execute on function public.claim_pending_commands(uuid, integer, timestamptz) to service_role;

revoke all on function public.submit_agent_report(uuid, uuid, text, text, text, text, integer, jsonb, text, text, timestamptz, timestamptz, text, text, text) from public, anon, authenticated;
grant execute on function public.submit_agent_report(uuid, uuid, text, text, text, text, integer, jsonb, text, text, timestamptz, timestamptz, text, text, text) to service_role;

revoke all on table public.assignment_controls from public, anon;
grant select on table public.assignment_controls to authenticated;
grant all on table public.assignment_controls to service_role;

revoke all on function public.agent_belongs_to_org(uuid, uuid) from public, anon;
grant execute on function public.agent_belongs_to_org(uuid, uuid) to authenticated, service_role;

revoke all on table public.early_access_requests from public, anon, authenticated;
revoke all on function public.request_early_access(text, text, text) from public;
grant execute on function public.request_early_access(text, text, text) to anon, authenticated;

revoke all on table public.organization_agent_directory from public, anon;
revoke insert, update, delete, truncate, references, trigger on table public.organization_agent_directory from authenticated;
grant select on table public.organization_agent_directory to authenticated;

alter role anon set search_path = public;
alter role authenticated set search_path = public;
alter role service_role set search_path = public;

-- Local harness fix: match hosted Supabase, where the API
-- roles can use the auth schema helpers.
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
grant execute on function auth.role() to anon, authenticated, service_role;
grant execute on function auth.jwt() to anon, authenticated, service_role;
