-- Synthetic tenants. No production data. Run after the real migrations and grants.sql.

create table if not exists public.isolation_results (
  name text primary key,
  ok boolean not null,
  detail text not null default ''
);

create or replace function public.isolation_ok(check_name text, pass boolean, detail text default '')
returns void
language plpgsql
as $$
begin
  insert into public.isolation_results (name, ok, detail)
  values (check_name, pass, coalesce(detail, ''))
  on conflict (name) do update
  set ok = public.isolation_results.ok and excluded.ok,
      detail = case
        when not public.isolation_results.ok then public.isolation_results.detail
        else excluded.detail
      end;
end;
$$;

create or replace function public.isolation_denied(check_name text, statement text)
returns void
language plpgsql
as $$
begin
  execute statement;
  perform public.isolation_ok(check_name, false, 'statement was allowed');
exception
  when others then
    if sqlerrm ~* '(row-level security|permission denied|workspace_organization_mismatch|owners_may_only|not_allowed|command_already_closed)' then
      perform public.isolation_ok(check_name, true, sqlerrm);
    else
      perform public.isolation_ok(check_name, false, sqlerrm);
    end if;
end;
$$;

grant all on table public.isolation_results to anon, authenticated, service_role;
grant execute on function public.isolation_ok(text, boolean, text) to anon, authenticated, service_role;
grant execute on function public.isolation_denied(text, text) to anon, authenticated, service_role;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-8000-000000000001', 'a@example.com', '{"name":"Synthetic A"}'),
  ('00000000-0000-4000-8000-000000000002', 'b@example.com', '{"name":"Synthetic B"}'),
  ('00000000-0000-4000-8000-000000000003', 'viewer@example.com', '{"name":"Synthetic Viewer"}'),
  ('00000000-0000-4000-8000-000000000004', 'operator@example.com', '{"name":"Synthetic Operator"}');

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claim.role', 'authenticated', false);
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-4000-8000-000000000001"}', false);
set role authenticated;
insert into public.organizations (id, name) values ('10000000-0000-4000-8000-000000000001', 'Org A');
insert into public.client_workspaces (id, organization_id, name)
  values ('30000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'Workspace A');
insert into public.organization_members (organization_id, user_id, role) values
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000003', 'viewer'),
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000004', 'operator');
insert into public.agents (id, user_id, name, organization_id, client_workspace_id, api_key_hash)
  values (
    '40000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000001',
    'Agent A',
    '10000000-0000-4000-8000-000000000001',
    '30000000-0000-4000-8000-000000000001',
    'synthetic-hash-not-a-secret'
  );
insert into public.agent_commands (id, user_id, agent_id, organization_id, client_workspace_id, command)
  values (
    '20000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000001',
    '40000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000001',
    '30000000-0000-4000-8000-000000000001',
    'org-a-command'
  );
insert into public.agent_commands (id, user_id, agent_id, command)
  values (
    '20000000-0000-4000-8000-000000000003',
    '00000000-0000-4000-8000-000000000001',
    '40000000-0000-4000-8000-000000000001',
    'personal-command'
  );
insert into public.agent_commands (id, user_id, agent_id, organization_id, command, status)
  values (
    '20000000-0000-4000-8000-000000000004',
    '00000000-0000-4000-8000-000000000001',
    '40000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000001',
    'claim-me',
    'pending'
  );
insert into public.agent_commands (id, user_id, agent_id, organization_id, command)
  values (
    '20000000-0000-4000-8000-000000000005',
    '00000000-0000-4000-8000-000000000001',
    '40000000-0000-4000-8000-000000000001',
    '10000000-0000-4000-8000-000000000001',
    'cancel-me'
  );
insert into public.memories (user_id, agent_id, text)
  values ('00000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'synthetic-memory');
reset role;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claim.role', 'authenticated', false);
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-4000-8000-000000000002"}', false);
set role authenticated;
insert into public.organizations (id, name) values ('10000000-0000-4000-8000-000000000002', 'Org B');
insert into public.client_workspaces (id, organization_id, name)
  values ('30000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'Workspace B');
insert into public.agents (id, user_id, name, organization_id, api_key_hash)
  values (
    '40000000-0000-4000-8000-000000000002',
    '00000000-0000-4000-8000-000000000002',
    'Agent B',
    '10000000-0000-4000-8000-000000000002',
    'other-agent-hash'
  );
insert into public.agent_commands (id, user_id, agent_id, organization_id, command)
  values (
    '20000000-0000-4000-8000-000000000002',
    '00000000-0000-4000-8000-000000000002',
    '40000000-0000-4000-8000-000000000002',
    '10000000-0000-4000-8000-000000000002',
    'org-b-command'
  );
reset role;

insert into public.agent_reports (command_id, agent_id, user_id, organization_id, kind, message, source)
values (
  '20000000-0000-4000-8000-000000000001',
  '40000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000001',
  'result',
  'synthetic runtime result',
  'runtime_reported'
);
insert into public.work_receipts (command_id, user_id, agent_id, organization_id, document)
values (
  '20000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000001',
  '40000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000001',
  '{"artifacts":{"items":[{"name":"org-a-research-note.txt"}]}}'::jsonb
);
insert into public.work_receipts (command_id, user_id, agent_id, document)
values (
  '20000000-0000-4000-8000-000000000003',
  '00000000-0000-4000-8000-000000000001',
  '40000000-0000-4000-8000-000000000001',
  '{"artifacts":{"items":[{"name":"personal-research-note.txt"}]}}'::jsonb
);
insert into public.agent_telegram_connections (agent_id, user_id, bot_token, bot_username, webhook_secret)
values (
  '40000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000001',
  'synthetic-telegram-token',
  'synthetic_bot',
  'synthetic-webhook-secret'
);

-- Owner of A.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claim.role', 'authenticated', false);
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-4000-8000-000000000001"}', false);
set role authenticated;
select public.isolation_ok('owner_sees_own_org_command', (select count(*) from public.agent_commands where command = 'org-a-command') = 1);
select public.isolation_ok('owner_does_not_see_other_org', (select count(*) from public.agent_commands where command = 'org-b-command') = 0);
select public.isolation_ok('owner_sees_own_workspace_only', (select count(*) from public.client_workspaces) = 1);
select public.isolation_ok('owner_reads_own_key_hash', (select api_key_hash from public.agents where id = '40000000-0000-4000-8000-000000000001') = 'synthetic-hash-not-a-secret');
select public.isolation_denied(
  'owner_cannot_attach_other_org_workspace',
  $$insert into public.agent_commands (id, user_id, agent_id, organization_id, client_workspace_id, command)
    values ('20000000-0000-4000-8000-000000000099', '00000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000002', 'cross-workspace')$$
);
select public.isolation_denied(
  'owner_cannot_rewrite_command_text',
  $$update public.agent_commands set status = 'cancelled', command = 'rewritten' where id = '20000000-0000-4000-8000-000000000005'$$
);
update public.agent_commands set status = 'cancelled', updated_at = now() where id = '20000000-0000-4000-8000-000000000005';
select public.isolation_ok('owner_can_cancel', (select status from public.agent_commands where id = '20000000-0000-4000-8000-000000000005') = 'cancelled');
reset role;

-- Owner of B, authenticated, direct table access.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claim.role', 'authenticated', false);
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-4000-8000-000000000002"}', false);
set role authenticated;
select public.isolation_ok('cross_org_read_commands', (select count(*) from public.agent_commands where command = 'org-a-command') = 0);
select public.isolation_ok('cross_org_read_personal', (select count(*) from public.agent_commands where command = 'personal-command') = 0);
select public.isolation_ok('cross_org_read_workspaces', (select count(*) from public.client_workspaces where name = 'Workspace A') = 0);
select public.isolation_ok('cross_org_read_agents', (select count(*) from public.agents where id = '40000000-0000-4000-8000-000000000001') = 0);
select public.isolation_ok('cross_org_read_directory', (select count(*) from public.organization_agent_directory where id = '40000000-0000-4000-8000-000000000001') = 0);
select public.isolation_ok('cross_org_read_reports', (select count(*) from public.agent_reports where message = 'synthetic runtime result') = 0);
select public.isolation_ok('cross_org_read_receipt', (select count(*) from public.work_receipts where document::text like '%org-a-research-note.txt%') = 0);
select public.isolation_ok('cross_org_read_personal_artifact', (select count(*) from public.work_receipts where document::text like '%personal-research-note.txt%') = 0);
select public.isolation_ok('cross_org_read_memory', (select count(*) from public.memories where text = 'synthetic-memory') = 0);
select public.isolation_ok('cross_org_read_telegram', (select count(*) from public.agent_telegram_connections) = 0);
update public.agents set api_key_hash = 'stolen' where id = '40000000-0000-4000-8000-000000000001';
update public.agent_commands set status = 'cancelled' where id = '20000000-0000-4000-8000-000000000001';
select public.isolation_denied(
  'cross_org_insert_command',
  $$insert into public.agent_commands (id, user_id, agent_id, organization_id, command)
    values ('20000000-0000-4000-8000-000000000098', '00000000-0000-4000-8000-000000000002', '40000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 'forged')$$
);
select public.isolation_denied(
  'cross_org_insert_receipt',
  $$insert into public.work_receipts (command_id, user_id, agent_id, organization_id, document)
    values ('20000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000002', '40000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', '{"artifacts":{"items":[{"name":"forged.txt"}]}}'::jsonb)$$
);
reset role;
select public.isolation_ok('cross_org_write_did_not_change_hash', (select api_key_hash from public.agents where id = '40000000-0000-4000-8000-000000000001') = 'synthetic-hash-not-a-secret');
select public.isolation_ok('cross_org_write_did_not_cancel', (select status from public.agent_commands where id = '20000000-0000-4000-8000-000000000001') = 'pending');

-- Viewer in org A.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000003', false);
select set_config('request.jwt.claim.role', 'authenticated', false);
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-4000-8000-000000000003"}', false);
set role authenticated;
select public.isolation_ok('viewer_reads_org_command', (select count(*) from public.agent_commands where command = 'org-a-command') = 1);
select public.isolation_ok('viewer_does_not_read_personal_command', (select count(*) from public.agent_commands where command = 'personal-command') = 0);
select public.isolation_ok('viewer_does_not_read_other_org', (select count(*) from public.agent_commands where command = 'org-b-command') = 0);
select public.isolation_ok('viewer_reads_org_receipt', (select count(*) from public.work_receipts where document::text like '%org-a-research-note.txt%') = 1);
select public.isolation_ok('viewer_does_not_read_personal_artifact', (select count(*) from public.work_receipts where document::text like '%personal-research-note.txt%') = 0);
select public.isolation_ok('viewer_does_not_read_agent_row', (select count(*) from public.agents where id = '40000000-0000-4000-8000-000000000001') = 0);
select public.isolation_ok('viewer_reads_directory_name', (select name from public.organization_agent_directory where id = '40000000-0000-4000-8000-000000000001') = 'Agent A');
select public.isolation_ok('viewer_directory_has_no_key_column', (
  select count(*) from information_schema.columns
  where table_schema = 'public' and table_name = 'organization_agent_directory' and column_name = 'api_key_hash'
) = 0);
select public.isolation_ok('viewer_does_not_read_telegram', (select count(*) from public.agent_telegram_connections) = 0);
select public.isolation_denied(
  'viewer_cannot_insert_command',
  $$insert into public.agent_commands (id, user_id, agent_id, organization_id, command)
    values ('20000000-0000-4000-8000-000000000097', '00000000-0000-4000-8000-000000000003', '40000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'viewer-write')$$
);
select public.isolation_denied(
  'viewer_cannot_insert_workspace',
  $$insert into public.client_workspaces (id, organization_id, name)
    values ('30000000-0000-4000-8000-000000000099', '10000000-0000-4000-8000-000000000001', 'Viewer workspace')$$
);
reset role;

-- Operator can create an assignment only as themselves.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000004', false);
select set_config('request.jwt.claim.role', 'authenticated', false);
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-4000-8000-000000000004"}', false);
set role authenticated;
insert into public.agent_commands (id, user_id, agent_id, organization_id, command)
values (
  '20000000-0000-4000-8000-000000000006',
  '00000000-0000-4000-8000-000000000004',
  '40000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000001',
  'operator-own'
);
select public.isolation_ok('operator_inserts_as_self', (select count(*) from public.agent_commands where command = 'operator-own') = 1);
select public.isolation_denied(
  'operator_cannot_insert_as_someone_else',
  $$insert into public.agent_commands (id, user_id, agent_id, organization_id, command)
    values ('20000000-0000-4000-8000-000000000096', '00000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'operator-forged')$$
);
reset role;

-- Anonymous direct API role, the key the public client uses before sign-in.
select set_config('request.jwt.claim.sub', '', false);
select set_config('request.jwt.claim.role', 'anon', false);
select set_config('request.jwt.claims', '{"role":"anon"}', false);
set role anon;
select public.isolation_ok('anon_reads_no_commands', (select count(*) from public.agent_commands) = 0);
select public.isolation_ok('anon_reads_no_receipts', (select count(*) from public.work_receipts) = 0);
select public.isolation_ok('anon_reads_no_agents', (select count(*) from public.agents) = 0);
select public.isolation_ok('anon_reads_no_reports', (select count(*) from public.agent_reports) = 0);
select public.isolation_ok('anon_reads_no_telegram', (select count(*) from public.agent_telegram_connections) = 0);
select public.isolation_denied(
  'anon_cannot_insert_command',
  $$insert into public.agent_commands (id, user_id, agent_id, command)
    values ('20000000-0000-4000-8000-000000000095', '00000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', 'anon')$$
);
select public.isolation_denied(
  'anon_cannot_claim',
  $$select public.claim_pending_commands('40000000-0000-4000-8000-000000000001', 1, now() + interval '5 minutes')$$
);
reset role;
-- Close the older pending commands for this agent so the lease block below
-- claims exactly the seeded 'claim-me' row (seed-data fix, genuine PostgreSQL).
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claim.role', 'authenticated', false);
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-4000-8000-000000000001"}', false);
set role authenticated;
update public.agent_commands set status = 'cancelled', updated_at = now()
  where id in ('20000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000003');
reset role;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000004', false);
select set_config('request.jwt.claim.role', 'authenticated', false);
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-4000-8000-000000000004"}', false);
set role authenticated;
update public.agent_commands set status = 'cancelled', updated_at = now()
  where id = '20000000-0000-4000-8000-000000000006';
reset role;


-- Service role without the service JWT is blocked by the owner-update trigger.
select set_config('request.jwt.claim.sub', '', false);
select set_config('request.jwt.claim.role', '', false);
select set_config('request.jwt.claims', '{}', false);
set role service_role;
select public.isolation_denied(
  'claim_without_service_jwt',
  $$select public.claim_pending_commands('40000000-0000-4000-8000-000000000001', 1, now() + interval '5 minutes')$$
);
select set_config('request.jwt.claim.role', 'service_role', false);
select set_config('request.jwt.claims', '{"role":"service_role"}', false);
do $$
declare
  claimed record;
  claimed_count int := 0;
  stored text;
begin
  for claimed in
    select * from public.claim_pending_commands('40000000-0000-4000-8000-000000000001', 1, now() + interval '5 minutes')
  loop
    claimed_count := claimed_count + 1;
    select lease_token_hash into stored from public.agent_commands where id = claimed.id;
    perform public.isolation_ok(
      'claim_returns_token_and_stores_only_its_hash',
      claimed.lease_token ~ '^[0-9a-f]{64}$'
        and stored = encode(sha256(convert_to(claimed.lease_token, 'UTF8')), 'hex')
        and stored is distinct from claimed.lease_token
    );
  end loop;
  perform public.isolation_ok('service_role_claims_one', claimed_count = 1);
end $$;
select public.isolation_ok(
  'second_claim_is_empty',
  (select count(*) from public.claim_pending_commands('40000000-0000-4000-8000-000000000001', 1, now() + interval '5 minutes')) = 0
);
select public.isolation_ok(
  'claimed_row_has_lease',
  (select status = 'claimed' and lease_token_hash ~ '^[0-9a-f]{64}$' from public.agent_commands where id = '20000000-0000-4000-8000-000000000004')
);
select public.isolation_ok(
  'no_plaintext_lease_column',
  (select count(*) from information_schema.columns
   where table_schema = 'public' and table_name = 'agent_commands' and column_name = 'lease_token') = 0
);
update public.agents set api_key_hash = null where id = '40000000-0000-4000-8000-000000000001';
select public.isolation_ok(
  'revoked_hash_is_not_found',
  (select count(*) from public.agents where api_key_hash = 'synthetic-hash-not-a-secret') = 0
);
select public.isolation_ok(
  'other_agent_hash_remains',
  (select count(*) from public.agents where api_key_hash = 'other-agent-hash') = 1
);
reset role;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000004', false);
select set_config('request.jwt.claim.role', 'authenticated', false);
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-4000-8000-000000000004"}', false);
set role authenticated;
select public.isolation_denied(
  'authenticated_cannot_claim',
  $$select public.claim_pending_commands('40000000-0000-4000-8000-000000000001', 1, now() + interval '5 minutes')$$
);
reset role;

select public.isolation_ok('lease_index_exists', (select count(*) from pg_indexes where schemaname = 'public' and indexname = 'agent_commands_lease_idx') = 1);
select public.isolation_ok(
  'report_sequence_assigned',
  (select sequence from public.agent_reports where message = 'synthetic runtime result') = 1
);

do $$
begin
  insert into public.assignment_costs (command_id, user_id, agent_id, availability, amount)
  values (
    '20000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000001',
    '40000000-0000-4000-8000-000000000001',
    'unavailable',
    0
  );
  perform public.isolation_ok('unavailable_cost_rejects_amount', false, 'insert succeeded');
exception
  when check_violation then
    perform public.isolation_ok('unavailable_cost_rejects_amount', true, sqlerrm);
  when others then
    perform public.isolation_ok('unavailable_cost_rejects_amount', false, sqlerrm);
end $$;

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

select 'ISOLATION_OK' as isolation_result;
