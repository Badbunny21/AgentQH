-- Atomic execution report.
--
-- One transaction locks the assignment, checks the agent, account, and
-- organization against the stored rows, checks lease ownership before any
-- successful deduplication, checks expiry with the clock time after that
-- lock, then inserts the report and updates the command together.
-- A failed check or a failed write rolls the whole call back.
--
-- The function is security definer so the lease check and the writes commit
-- or roll back as one statement. It does not grant that bypass to API roles.
-- Execute is revoked from public, anon, and authenticated. Only service_role,
-- which the edge functions already use, may call it. Table RLS policies are
-- unchanged. Caller-supplied user and organization ids are not accepted;
-- both are read from the locked command and must match the agent row.

create or replace function public.submit_agent_report(
  p_agent_id uuid,
  p_command_id uuid,
  p_kind text,
  p_lease_hash text,
  p_client_key text,
  p_message text,
  p_progress integer,
  p_step jsonb,
  p_source text,
  p_failure_class text,
  p_occurred_at timestamptz,
  p_lease_until timestamptz,
  p_external_run_id text,
  p_runtime text,
  p_phase text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  v_agent_user uuid;
  v_agent_org uuid;
  cmd public.agent_commands%rowtype;
  existing public.agent_reports%rowtype;
  v_now timestamptz;
  v_next text;
  v_failure text;
begin
  if p_kind is null or p_kind not in (
    'ack', 'progress', 'result', 'error', 'stop', 'lease', 'cancel_confirmed'
  ) then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 400, 'error', 'invalid_kind');
  end if;
  if p_source is null or p_source not in ('runtime_reported', 'connector_observed') then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 400, 'error', 'invalid_source');
  end if;
  if p_failure_class is not null and p_failure_class not in (
    'retryable', 'terminal', 'unknown_outcome', 'expired', 'auth', 'cancelled'
  ) then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 400, 'error', 'invalid_failure_class');
  end if;
  if p_progress is not null and (p_progress < 0 or p_progress > 100) then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 400, 'error', 'invalid_progress');
  end if;
  if p_client_key is not null and pg_catalog.length(p_client_key) > 200 then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 400, 'error', 'invalid_client_key');
  end if;
  if p_step is not null and pg_catalog.octet_length(p_step::text) > 8000 then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 400, 'error', 'invalid_step');
  end if;
  if p_message is not null then
    p_message := pg_catalog.left(p_message, 4000);
  end if;
  if p_kind = 'error' and p_failure_class is null then
    p_failure_class := 'terminal';
  end if;

  select agents.user_id, agents.organization_id
    into v_agent_user, v_agent_org
  from public.agents as agents
  where agents.id = p_agent_id;
  if not found then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 404, 'error', 'command_not_found');
  end if;

  select * into cmd
  from public.agent_commands
  where id = p_command_id
  for update;
  -- Clock time after the lock. now() would stay at the transaction start and
  -- could still show a lease as live while this call waited for the row.
  v_now := pg_catalog.clock_timestamp();

  if not found or cmd.agent_id is distinct from p_agent_id then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 404, 'error', 'command_not_found');
  end if;
  if cmd.user_id is distinct from v_agent_user then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 403, 'error', 'account_mismatch');
  end if;
  if cmd.organization_id is not null
     and v_agent_org is not null
     and cmd.organization_id is distinct from v_agent_org then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 403, 'error', 'organization_mismatch');
  end if;

  -- Ownership is decided before any successful dedup response. A stale token
  -- must not be told that an earlier report was accepted.
  if p_lease_hash is null or p_lease_hash !~ '^[0-9a-f]{64}$' then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 400, 'error', 'lease_token_required');
  end if;
  if cmd.lease_token_hash is null then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 409, 'error', 'lease_required');
  end if;
  if cmd.lease_token_hash is distinct from p_lease_hash then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 409, 'error', 'lease_held');
  end if;

  if p_client_key is not null then
    -- Same client key on two commands must resolve to one outcome.
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended(p_agent_id::text || pg_catalog.chr(31) || p_client_key, 0)
    );
    select * into existing
    from public.agent_reports
    where agent_id = p_agent_id and client_key = p_client_key
    for update;
    if found then
      if existing.command_id is distinct from p_command_id or existing.kind is distinct from p_kind then
        return pg_catalog.jsonb_build_object('ok', false, 'status', 409, 'error', 'client_key_conflict');
      end if;
      if p_kind not in ('lease', 'cancel_confirmed')
         and (cmd.lease_expires_at is null or cmd.lease_expires_at <= v_now) then
        return pg_catalog.jsonb_build_object('ok', false, 'status', 409, 'error', 'lease_expired');
      end if;
      return pg_catalog.jsonb_build_object(
        'ok', true,
        'deduplicated', true,
        'commandId', existing.command_id,
        'kind', existing.kind,
        'commandStatus', cmd.status
      );
    end if;
  end if;

  if p_kind not in ('lease', 'cancel_confirmed')
     and (cmd.lease_expires_at is null or cmd.lease_expires_at <= v_now) then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 409, 'error', 'lease_expired');
  end if;
  if p_kind = 'lease'
     and (p_lease_until is null or p_lease_until <= v_now or p_lease_until > v_now + interval '10 minutes') then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 400, 'error', 'invalid_lease');
  end if;

  -- Same transitions as checkReport. Closed work stays closed, except a
  -- cancellation confirmation for an assignment that is already cancelled.
  if p_kind = 'cancel_confirmed' then
    if cmd.status is distinct from 'cancelled' then
      return pg_catalog.jsonb_build_object('ok', false, 'status', 409, 'error', 'cancel_not_requested');
    end if;
    v_next := null;
  elsif cmd.status in ('done', 'failed', 'needs_review', 'cancelled') then
    return pg_catalog.jsonb_build_object('ok', false, 'status', 409, 'error', 'command_already_closed');
  elsif p_kind = 'error' and p_failure_class = 'unknown_outcome' then
    v_next := 'needs_review';
  elsif p_kind = 'lease' then
    v_next := null;
  elsif p_kind = 'ack' then
    v_next := 'acknowledged';
  elsif p_kind = 'progress' then
    v_next := 'in_progress';
  elsif p_kind = 'result' then
    v_next := 'done';
  elsif p_kind = 'error' then
    v_next := 'failed';
  elsif p_kind = 'stop' then
    v_next := 'needs_review';
  else
    return pg_catalog.jsonb_build_object('ok', false, 'status', 400, 'error', 'invalid_kind');
  end if;

  v_failure := case
    when p_kind = 'error' then p_failure_class
    else p_failure_class
  end;

  -- The owner-update trigger allows a service-role write. This function is
  -- already executable only by service_role; the setting is not caller input.
  perform pg_catalog.set_config('request.jwt.claim.role', 'service_role', true);
  perform pg_catalog.set_config('request.jwt.claims', '{"role":"service_role"}', true);

  insert into public.agent_reports (
    command_id, agent_id, user_id, kind, message, progress, step, client_key,
    source, failure_class, occurred_at, recorded_at, organization_id, schema_version
  ) values (
    p_command_id, p_agent_id, cmd.user_id, p_kind, p_message, p_progress, p_step, p_client_key,
    p_source, v_failure, p_occurred_at, v_now, cmd.organization_id, 1
  );

  update public.agent_commands
  set status = coalesce(v_next, status),
      progress = case
        when p_kind = 'result' then 100
        when v_next is not null and p_progress is not null then p_progress
        else progress
      end,
      result = case when p_kind = 'result' then p_message else result end,
      started_at = case when p_kind = 'ack' and started_at is null then v_now else started_at end,
      completed_at = case when p_kind = 'result' then v_now else completed_at end,
      failure_class = case
        when p_kind = 'error' then p_failure_class
        when p_kind = 'cancel_confirmed' then coalesce(p_failure_class, 'cancelled')
        else failure_class
      end,
      cancel_confirmed_at = case when p_kind = 'cancel_confirmed' then v_now else cancel_confirmed_at end,
      lease_token_hash = case when p_kind = 'lease' then p_lease_hash else lease_token_hash end,
      lease_expires_at = case when p_kind = 'lease' then p_lease_until else lease_expires_at end,
      submit_started_at = case
        when p_phase = 'submit_intent' and submit_started_at is null then v_now
        else submit_started_at
      end,
      external_run_id = case
        when p_phase = 'submitted'
         and external_run_id is null
         and p_external_run_id ~ '^[A-Za-z0-9_.:-]{1,200}$'
        then p_external_run_id
        else external_run_id
      end,
      runtime = case
        when p_runtime is not null and pg_catalog.length(pg_catalog.btrim(p_runtime)) > 0
        then pg_catalog.left(pg_catalog.btrim(p_runtime), 80)
        else runtime
      end,
      updated_at = v_now
  where id = cmd.id
    and lease_token_hash = p_lease_hash
    and (
      p_kind in ('lease', 'cancel_confirmed')
      or (lease_expires_at is not null and lease_expires_at > v_now)
    );

  if not found then
    raise exception 'lease_lost';
  end if;

  return pg_catalog.jsonb_build_object(
    'ok', true,
    'deduplicated', false,
    'commandId', p_command_id,
    'kind', p_kind,
    'commandStatus', coalesce(v_next, cmd.status)
  );
exception
  when unique_violation then
    select * into existing
    from public.agent_reports
    where agent_id = p_agent_id and client_key = p_client_key;
    if not found
       or existing.command_id is distinct from p_command_id
       or existing.kind is distinct from p_kind then
      return pg_catalog.jsonb_build_object('ok', false, 'status', 409, 'error', 'client_key_conflict');
    end if;
    if p_kind not in ('lease', 'cancel_confirmed')
       and (cmd.lease_expires_at is null or cmd.lease_expires_at <= v_now) then
      return pg_catalog.jsonb_build_object('ok', false, 'status', 409, 'error', 'lease_expired');
    end if;
    return pg_catalog.jsonb_build_object(
      'ok', true,
      'deduplicated', true,
      'commandId', existing.command_id,
      'kind', existing.kind,
      'commandStatus', cmd.status
    );
end;
$$;

revoke all on function public.submit_agent_report(
  uuid, uuid, text, text, text, text, integer, jsonb, text, text, timestamptz, timestamptz, text, text, text
) from public;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.submit_agent_report(
      uuid, uuid, text, text, text, text, integer, jsonb, text, text, timestamptz, timestamptz, text, text, text
    ) from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on function public.submit_agent_report(
      uuid, uuid, text, text, text, text, integer, jsonb, text, text, timestamptz, timestamptz, text, text, text
    ) from authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.submit_agent_report(
      uuid, uuid, text, text, text, text, integer, jsonb, text, text, timestamptz, timestamptz, text, text, text
    ) to service_role;
  end if;
end $$;
