-- Extra regression for the insert-policy hardening. Runs after assertions.sql.
-- Attack paths must be denied; legitimate paths must still work.

-- User B becomes an operator of Org A as well (multi-org membership case).
insert into public.organization_members (organization_id, user_id, role)
  values ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', 'operator');

-- Attack 1: even as an Org A operator, user B cannot pair their own Org-B agent
-- with an Org A command (membership alone is not enough).
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claim.role', 'authenticated', false);
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-4000-8000-000000000002"}', false);
set role authenticated;
select public.isolation_denied(
  'member_cannot_pair_foreign_agent_with_org',
  $$insert into public.agent_commands (id, user_id, agent_id, organization_id, command)
    values ('20000000-0000-4000-8000-000000000096', '00000000-0000-4000-8000-000000000002', '40000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 'foreign-agent')$$
);
-- Positive: the same member files into Org A with an Org A agent.
insert into public.agent_commands (id, user_id, agent_id, organization_id, command)
  values ('20000000-0000-4000-8000-000000000094', '00000000-0000-4000-8000-000000000002', '40000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'member-own-org');
select public.isolation_ok('member_creates_with_org_agent',
  (select count(*) from public.agent_commands where id = '20000000-0000-4000-8000-000000000094') = 1);
reset role;

-- Attack 2: an Org A operator cannot attach Org B's agent to an Org A command.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000004', false);
select set_config('request.jwt.claim.role', 'authenticated', false);
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-4000-8000-000000000004"}', false);
set role authenticated;
select public.isolation_denied(
  'operator_cannot_attach_foreign_agent',
  $$insert into public.agent_commands (id, user_id, agent_id, organization_id, command)
    values ('20000000-0000-4000-8000-000000000093', '00000000-0000-4000-8000-000000000004', '40000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 'operator-foreign-agent')$$
);
reset role;

-- Helper execution privileges: authenticated and service_role only, never anon.
reset role;
select public.isolation_ok('helper_not_executable_by_anon',
  not has_function_privilege('anon', 'public.agent_belongs_to_org(uuid,uuid)', 'execute'), '');
select public.isolation_ok('helper_executable_by_authenticated',
  has_function_privilege('authenticated', 'public.agent_belongs_to_org(uuid,uuid)', 'execute'), '');
select public.isolation_ok('helper_executable_by_service_role',
  has_function_privilege('service_role', 'public.agent_belongs_to_org(uuid,uuid)', 'execute'), '');

-- Stop the run when any regression check failed. Same guard as assertions.sql.
do $$
declare
  failed text;
begin
  select string_agg(name || ': ' || detail, ' | ' order by name) into failed
  from public.isolation_results
  where not ok;
  if failed is not null then
    raise exception '%', failed;
  end if;
end $$;
