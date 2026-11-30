-- Single-session execution ownership. Synthetic rows only.
-- Concurrent races are in tests/pg/concurrency.sh.
-- Direct updates in this session have to pass the owner-update trigger.
select set_config('request.jwt.claim.role', 'service_role', false);
select set_config('request.jwt.claims', '{"role":"service_role"}', false);

insert into auth.users (id, email, raw_user_meta_data) values
  ('11111111-1111-4111-8111-111111111111', 'owner@example.com', '{"name":"Owner"}'),
  ('11111111-1111-4111-8111-111111111112', 'other@example.com', '{"name":"Other"}');

insert into public.agents (id, user_id, name) values
  ('22222222-2222-4222-8222-222222222222', '11111111-1111-4111-8111-111111111111', 'Owner agent'),
  ('22222222-2222-4222-8222-222222222223', '11111111-1111-4111-8111-111111111112', 'Other agent');

insert into public.agent_commands (id, user_id, agent_id, command, status, lease_token_hash, lease_expires_at)
values
  ('33333333-3333-4333-8333-333333333331', '11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222',
   'Ownership assignment', 'in_progress', encode(sha256(convert_to('token-a', 'UTF8')), 'hex'), clock_timestamp() + interval '5 minutes'),
  ('33333333-3333-4333-8333-333333333332', '11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222',
   'Second assignment', 'in_progress', encode(sha256(convert_to('token-b', 'UTF8')), 'hex'), clock_timestamp() + interval '5 minutes'),
  ('33333333-3333-4333-8333-333333333333', '11111111-1111-4111-8111-111111111112', '22222222-2222-4222-8222-222222222222',
   'Mismatched account', 'in_progress', encode(sha256(convert_to('token-a', 'UTF8')), 'hex'), clock_timestamp() + interval '5 minutes');

select public.isolation_ok(
  'submit_report_revoked_from_anon',
  not has_function_privilege('anon', (
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'submit_agent_report'
  ), 'execute')
);

select public.isolation_ok(
  'submit_report_revoked_from_authenticated',
  not has_function_privilege('authenticated', (
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'submit_agent_report'
  ), 'execute')
);

select public.isolation_ok(
  'submit_report_granted_to_service_role',
  has_function_privilege('service_role', (
    select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'submit_agent_report'
  ), 'execute')
);

select public.isolation_ok(
  'submit_report_search_path_locked',
  exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'submit_agent_report' and p.prosecdef
      and exists (select 1 from unnest(p.proconfig) cfg where cfg like 'search_path=pg_catalog%')
  )
);

-- The report call and the row checks are separate statements. One statement
-- would not see the write it just made, and a rejected write could look absent.
create temporary table rc_call (body jsonb);

insert into rc_call
select public.submit_agent_report(
  '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333331',
  'result', encode(sha256(convert_to('token-b', 'UTF8')), 'hex'), 'stale-key', 'nope',
  null, null, 'runtime_reported', null, null, null, null, 'hermes', null
);
select public.isolation_ok(
  'stale_hash_does_not_write',
  (select body->>'error' = 'lease_held' from rc_call)
  and not exists (select 1 from public.agent_reports where client_key = 'stale-key')
  and (select status from public.agent_commands where id = '33333333-3333-4333-8333-333333333331') = 'in_progress',
  (select body::text from rc_call)
);

update public.agent_commands set lease_token_hash = null
where id = '33333333-3333-4333-8333-333333333332';

truncate rc_call;
insert into rc_call
select public.submit_agent_report(
  '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333332',
  'result', encode(sha256(convert_to('token-b', 'UTF8')), 'hex'), 'null-lease-key', 'nope',
  null, null, 'runtime_reported', null, null, null, null, null, null
);
select public.isolation_ok(
  'null_lease_is_not_a_bypass',
  (select body->>'error' = 'lease_required' from rc_call)
  and not exists (select 1 from public.agent_reports where client_key = 'null-lease-key'),
  (select body::text from rc_call)
);

update public.agent_commands
set lease_token_hash = encode(sha256(convert_to('token-b', 'UTF8')), 'hex'),
    lease_expires_at = clock_timestamp() - interval '1 second'
where id = '33333333-3333-4333-8333-333333333332';

truncate rc_call;
insert into rc_call
select public.submit_agent_report(
  '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333332',
  'result', encode(sha256(convert_to('token-b', 'UTF8')), 'hex'), 'expired-key', 'late',
  null, null, 'runtime_reported', null, null, null, null, 'hermes', null
);
select public.isolation_ok(
  'expired_lease_does_not_accept_a_result',
  (select body->>'error' = 'lease_expired' from rc_call)
  and not exists (select 1 from public.agent_reports where client_key = 'expired-key')
  and (select result from public.agent_commands where id = '33333333-3333-4333-8333-333333333332') is null,
  (select body::text from rc_call)
);

update public.agent_commands
set lease_expires_at = clock_timestamp() + interval '5 minutes'
where id = '33333333-3333-4333-8333-333333333332';

truncate rc_call;
insert into rc_call
select public.submit_agent_report(
  '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333331',
  'result', encode(sha256(convert_to('token-a', 'UTF8')), 'hex'), 'result-key', 'Finished',
  null, '{"runtime":"hermes"}'::jsonb, 'runtime_reported', null, null, null, null, 'hermes', 'result'
);
select public.isolation_ok(
  'accepted_result_is_one_row',
  (select body->>'commandStatus' = 'done' and body->>'ok' = 'true' from rc_call)
  and (select count(*) from public.agent_reports where client_key = 'result-key') = 1
  and (select result from public.agent_commands where id = '33333333-3333-4333-8333-333333333331') = 'Finished',
  (select body::text from rc_call)
);

truncate rc_call;
insert into rc_call
select public.submit_agent_report(
  '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333331',
  'result', encode(sha256(convert_to('token-a', 'UTF8')), 'hex'), 'result-key', 'Finished again',
  null, null, 'runtime_reported', null, null, null, null, null, null
);
select public.isolation_ok(
  'same_key_dedups_without_a_second_row',
  (select body->>'deduplicated' = 'true' and body->>'commandId' = '33333333-3333-4333-8333-333333333331' from rc_call)
  and (select count(*) from public.agent_reports where client_key = 'result-key') = 1
  and (select result from public.agent_commands where id = '33333333-3333-4333-8333-333333333331') = 'Finished',
  (select body::text from rc_call)
);

truncate rc_call;
insert into rc_call
select public.submit_agent_report(
  '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333332',
  'result', encode(sha256(convert_to('token-b', 'UTF8')), 'hex'), 'result-key', 'Other result',
  null, null, 'runtime_reported', null, null, null, null, null, null
);
select public.isolation_ok(
  'same_key_on_another_command_conflicts',
  (select body->>'error' = 'client_key_conflict' and body->>'commandId' is null from rc_call)
  and (select status from public.agent_commands where id = '33333333-3333-4333-8333-333333333332') = 'in_progress'
  and (select count(*) from public.agent_reports where command_id = '33333333-3333-4333-8333-333333333332') = 0,
  (select body::text from rc_call)
);

truncate rc_call;
insert into rc_call
select public.submit_agent_report(
  '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333331',
  'error', encode(sha256(convert_to('token-a', 'UTF8')), 'hex'), 'late-error', 'overwrite',
  null, null, 'connector_observed', 'terminal', null, null, null, null, null
);
select public.isolation_ok(
  'closed_command_rejects_a_different_terminal_report',
  (select body->>'error' = 'command_already_closed' from rc_call)
  and (select result from public.agent_commands where id = '33333333-3333-4333-8333-333333333331') = 'Finished'
  and not exists (select 1 from public.agent_reports where client_key = 'late-error'),
  (select body::text from rc_call)
);

truncate rc_call;
insert into rc_call
select public.submit_agent_report(
  '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333',
  'progress', encode(sha256(convert_to('token-a', 'UTF8')), 'hex'), 'mismatch-key', 'nope',
  10, null, 'connector_observed', null, null, null, null, null, null
);
select public.isolation_ok(
  'caller_cannot_supply_a_different_account',
  (select body->>'error' = 'account_mismatch' from rc_call)
  and not exists (select 1 from public.agent_reports where client_key = 'mismatch-key'),
  (select body::text from rc_call)
);

update public.agent_commands
set status = 'cancelled',
    lease_expires_at = clock_timestamp() - interval '1 minute'
where id = '33333333-3333-4333-8333-333333333332';

truncate rc_call;
insert into rc_call
select public.submit_agent_report(
  '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333332',
  'cancel_confirmed', encode(sha256(convert_to('token-b', 'UTF8')), 'hex'), 'cancel-key', 'stopped',
  null, null, 'runtime_reported', 'cancelled', null, null, null, null, null
);
select public.isolation_ok(
  'cancel_confirmation_survives_expiry_for_the_owner',
  (select body->>'ok' = 'true' from rc_call)
  and (select cancel_confirmed_at is not null from public.agent_commands where id = '33333333-3333-4333-8333-333333333332')
  and (select status from public.agent_commands where id = '33333333-3333-4333-8333-333333333332') = 'cancelled',
  (select body::text from rc_call)
);

truncate rc_call;
insert into rc_call
select public.submit_agent_report(
  '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333332',
  'cancel_confirmed', encode(sha256(convert_to('token-a', 'UTF8')), 'hex'), 'foreign-cancel', 'nope',
  null, null, 'runtime_reported', 'cancelled', null, null, null, null, null
);
select public.isolation_ok(
  'foreign_hash_cannot_confirm_cancellation',
  (select body->>'error' = 'lease_held' from rc_call)
  and (select count(*) from public.agent_reports where command_id = '33333333-3333-4333-8333-333333333332' and kind = 'cancel_confirmed') = 1,
  (select body::text from rc_call)
);

create or replace function public._rc_reject_sentinel()
returns trigger language plpgsql as $$
begin
  if new.result = 'force-rollback-sentinel' then
    raise exception 'forced_rollback';
  end if;
  return new;
end $$;

create trigger _rc_reject_sentinel
before update on public.agent_commands
for each row execute function public._rc_reject_sentinel();

insert into public.agent_commands (id, user_id, agent_id, command, status, lease_token_hash, lease_expires_at)
values (
  '33333333-3333-4333-8333-333333333334', '11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222',
  'Rollback assignment', 'in_progress', encode(sha256(convert_to('token-a', 'UTF8')), 'hex'), clock_timestamp() + interval '5 minutes'
);

do $$
begin
  perform public.submit_agent_report(
    '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333334',
    'result', encode(sha256(convert_to('token-a', 'UTF8')), 'hex'), 'rollback-key', 'force-rollback-sentinel',
    null, null, 'runtime_reported', null, null, null, null, null, null
  );
  raise exception 'submit should have rolled back';
exception
  when others then
    if sqlerrm not like '%forced_rollback%' then
      raise;
    end if;
end $$;

drop trigger _rc_reject_sentinel on public.agent_commands;
drop function public._rc_reject_sentinel();

select public.isolation_ok(
  'failed_command_update_rolls_back_the_report',
  not exists (select 1 from public.agent_reports where client_key = 'rollback-key')
  and (select status from public.agent_commands where id = '33333333-3333-4333-8333-333333333334') = 'in_progress'
);
