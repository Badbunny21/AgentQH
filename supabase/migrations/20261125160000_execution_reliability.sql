-- Execution reliability, receipts, cost telemetry, and an additive organization path.
-- Not applied by this branch. Review on a staging project before any production push.
-- Apply this migration before deploying the matching edge functions.
-- Do not run it against production from automation.

-- ─── Assignment queue: leases, expiry, external run identity ─────────────

alter table public.agent_commands
  add column if not exists claimed_at timestamptz,
  -- SHA-256 of the lease token. The token itself is never stored, so a user,
  -- an organization member, or a database reader cannot recover it from this row.
  add column if not exists lease_token_hash text,
  add column if not exists lease_expires_at timestamptz,
  add column if not exists expires_at timestamptz,
  add column if not exists submit_started_at timestamptz,
  add column if not exists replay_offered_at timestamptz,
  add column if not exists external_run_id text,
  add column if not exists runtime text,
  add column if not exists started_at timestamptz,
  add column if not exists completed_at timestamptz,
  add column if not exists cancel_confirmed_at timestamptz,
  add column if not exists failure_class text,
  add column if not exists organization_id uuid,
  add column if not exists client_workspace_id uuid;

alter table public.agent_commands drop constraint if exists agent_commands_failure_class_check;
alter table public.agent_commands
  add constraint agent_commands_failure_class_check
  check (failure_class is null or failure_class in (
    'retryable', 'terminal', 'unknown_outcome', 'expired', 'auth', 'cancelled'
  ));

create index if not exists agent_commands_lease_idx
  on public.agent_commands (agent_id, status, lease_expires_at);

-- ─── Events ──────────────────────────────────────────────────────────────

alter table public.agent_reports
  add column if not exists schema_version int not null default 1,
  add column if not exists source text,
  add column if not exists failure_class text,
  add column if not exists sequence bigint,
  add column if not exists occurred_at timestamptz,
  add column if not exists recorded_at timestamptz not null default now(),
  add column if not exists organization_id uuid;

alter table public.agent_reports drop constraint if exists agent_reports_kind_check;
alter table public.agent_reports
  add constraint agent_reports_kind_check
  check (kind in (
    'ack', 'progress', 'result', 'error', 'stop', 'heartbeat', 'lease', 'cancel_confirmed'
  ));

alter table public.agent_reports drop constraint if exists agent_reports_source_check;
alter table public.agent_reports
  add constraint agent_reports_source_check
  check (source is null or source in ('runtime_reported', 'connector_observed', 'platform_observed'));

alter table public.agent_reports drop constraint if exists agent_reports_failure_class_check;
alter table public.agent_reports
  add constraint agent_reports_failure_class_check
  check (failure_class is null or failure_class in (
    'retryable', 'terminal', 'unknown_outcome', 'expired', 'auth', 'cancelled'
  ));

create unique index if not exists agent_reports_sequence_idx
  on public.agent_reports (command_id, sequence) where command_id is not null and sequence is not null;

create or replace function public.assign_agent_report_sequence()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.recorded_at is null then
    new.recorded_at := now();
  end if;
  if new.command_id is not null and new.sequence is null then
    perform pg_advisory_xact_lock(hashtext(new.command_id::text));
    select coalesce(max(sequence), 0) + 1 into new.sequence
    from public.agent_reports
    where command_id = new.command_id;
  end if;
  return new;
end;
$$;

drop trigger if exists agent_reports_assign_sequence on public.agent_reports;
create trigger agent_reports_assign_sequence
  before insert on public.agent_reports
  for each row execute function public.assign_agent_report_sequence();

-- ─── Atomic claim ────────────────────────────────────────────────────────

-- Returns the lease token once, to the service-role caller that made the claim.
-- Only its SHA-256 is written to the row. The result is a fixed column list
-- rather than the whole row, so a claim cannot leak columns added later.
drop function if exists public.claim_pending_commands(uuid, integer, timestamptz);
create function public.claim_pending_commands(
  p_agent_id uuid,
  p_limit integer,
  p_lease_until timestamptz
)
returns table (
  id uuid,
  command text,
  status text,
  created_at timestamptz,
  external_run_id text,
  submit_started_at timestamptz,
  lease_token text
)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  if p_limit is null or p_limit < 1 or p_limit > 10 then
    raise exception 'invalid_limit';
  end if;
  if p_lease_until is null or p_lease_until <= now() then
    raise exception 'invalid_lease';
  end if;

  return query
  with picked as (
    select
      pending.id,
      replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') as token
    from public.agent_commands as pending
    where pending.agent_id = p_agent_id
      and pending.status = 'pending'
      and (pending.expires_at is null or pending.expires_at > now())
    order by pending.created_at
    for update skip locked
    limit p_limit
  )
  update public.agent_commands as claimed
  set status = 'claimed',
      claimed_at = coalesce(claimed.claimed_at, now()),
      lease_token_hash = encode(sha256(convert_to(picked.token, 'UTF8')), 'hex'),
      lease_expires_at = p_lease_until,
      updated_at = now()
  from picked
  where claimed.id = picked.id
    and claimed.status = 'pending'
  returning
    claimed.id,
    claimed.command,
    claimed.status,
    claimed.created_at,
    claimed.external_run_id,
    claimed.submit_started_at,
    picked.token;
end;
$$;

revoke all on function public.claim_pending_commands(uuid, integer, timestamptz) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.claim_pending_commands(uuid, integer, timestamptz) from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on function public.claim_pending_commands(uuid, integer, timestamptz) from authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.claim_pending_commands(uuid, integer, timestamptz) to service_role;
  end if;
end $$;

-- ─── Owner updates may only cancel ───────────────────────────────────────
-- Replaces the column-by-column guard so newly added columns stay protected.

create or replace function public.guard_agent_command_owner_update()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if coalesce(auth.role(), '') = 'service_role'
     or coalesce(auth.jwt()->>'role', '') = 'service_role' then
    return new;
  end if;

  if auth.uid() is null or auth.uid() is distinct from old.user_id then
    raise exception 'not_allowed';
  end if;

  if old.status in ('done', 'failed', 'needs_review', 'cancelled') then
    raise exception 'command_already_closed';
  end if;

  if new.status is distinct from 'cancelled' then
    raise exception 'owners_may_only_cancel';
  end if;

  if (to_jsonb(old) - 'status' - 'updated_at') is distinct from (to_jsonb(new) - 'status' - 'updated_at') then
    raise exception 'owners_may_only_change_status';
  end if;

  return new;
end;
$$;

drop trigger if exists agent_commands_owner_update_guard on public.agent_commands;
create trigger agent_commands_owner_update_guard
  before update on public.agent_commands
  for each row execute function public.guard_agent_command_owner_update();

-- ─── Receipts and financial telemetry ────────────────────────────────────

create table if not exists public.work_receipts (
  id uuid primary key default gen_random_uuid(),
  command_id uuid not null unique references public.agent_commands(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  agent_id uuid not null references public.agents(id) on delete cascade,
  organization_id uuid,
  schema_version int not null default 1,
  document jsonb not null,
  created_at timestamptz not null default now()
);

create table if not exists public.assignment_usage (
  id uuid primary key default gen_random_uuid(),
  command_id uuid not null unique references public.agent_commands(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  agent_id uuid not null references public.agents(id) on delete cascade,
  organization_id uuid,
  schema_version int not null default 1,
  availability text not null check (availability in ('measured', 'unavailable')),
  input_tokens int,
  output_tokens int,
  total_tokens int,
  cache_read_tokens int,
  cache_write_tokens int,
  provider text,
  model text,
  recorded_at timestamptz,
  created_at timestamptz not null default now(),
  constraint assignment_usage_counts_match_availability check (
    (availability = 'unavailable' and input_tokens is null and output_tokens is null and total_tokens is null
      and cache_read_tokens is null and cache_write_tokens is null)
    or (availability = 'measured' and (
      input_tokens is not null or output_tokens is not null or total_tokens is not null
      or cache_read_tokens is not null or cache_write_tokens is not null
    ))
  )
);

create table if not exists public.assignment_costs (
  id uuid primary key default gen_random_uuid(),
  command_id uuid not null unique references public.agent_commands(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  agent_id uuid not null references public.agents(id) on delete cascade,
  organization_id uuid,
  schema_version int not null default 1,
  availability text not null check (availability in ('measured', 'estimated', 'unavailable')),
  amount numeric,
  currency text,
  resource_unit text,
  resource_quantity numeric,
  provider text,
  pricing_source text,
  recorded_at timestamptz,
  created_at timestamptz not null default now(),
  constraint assignment_costs_amount_match_availability check (
    (availability = 'unavailable' and amount is null and currency is null)
    or (availability in ('measured', 'estimated') and amount is not null and currency is not null
        and provider is not null and pricing_source is not null and recorded_at is not null)
  )
);

alter table public.work_receipts enable row level security;
alter table public.assignment_usage enable row level security;
alter table public.assignment_costs enable row level security;

drop policy if exists "Users read own receipts" on public.work_receipts;
create policy "Users read own receipts" on public.work_receipts
  for select using (auth.uid() = user_id);

drop policy if exists "Users read own assignment usage" on public.assignment_usage;
create policy "Users read own assignment usage" on public.assignment_usage
  for select using (auth.uid() = user_id);

drop policy if exists "Users read own assignment costs" on public.assignment_costs;
create policy "Users read own assignment costs" on public.assignment_costs
  for select using (auth.uid() = user_id);

-- ─── Organizations (additive; existing user_id rows stay valid) ──────────

create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 200),
  created_at timestamptz not null default now()
);

create table if not exists public.organization_members (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('owner', 'administrator', 'manager', 'operator', 'viewer')),
  created_at timestamptz not null default now(),
  primary key (organization_id, user_id)
);

create table if not exists public.client_workspaces (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 200),
  created_at timestamptz not null default now()
);

create index if not exists organization_members_user_idx
  on public.organization_members (user_id, organization_id);

alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;
alter table public.client_workspaces enable row level security;

alter table public.agents add column if not exists organization_id uuid;
alter table public.agents add column if not exists client_workspace_id uuid;

create or replace function public.add_organization_owner()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null then
    insert into public.organization_members (organization_id, user_id, role)
    values (new.id, auth.uid(), 'owner')
    on conflict do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists organizations_add_owner on public.organizations;
create trigger organizations_add_owner
  after insert on public.organizations
  for each row execute function public.add_organization_owner();

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'agents_organization_id_fkey') then
    alter table public.agents
      add constraint agents_organization_id_fkey
      foreign key (organization_id) references public.organizations(id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'agents_client_workspace_id_fkey') then
    alter table public.agents
      add constraint agents_client_workspace_id_fkey
      foreign key (client_workspace_id) references public.client_workspaces(id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'agent_commands_organization_id_fkey') then
    alter table public.agent_commands
      add constraint agent_commands_organization_id_fkey
      foreign key (organization_id) references public.organizations(id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'agent_commands_client_workspace_id_fkey') then
    alter table public.agent_commands
      add constraint agent_commands_client_workspace_id_fkey
      foreign key (client_workspace_id) references public.client_workspaces(id);
  end if;
end $$;

-- A workspace id by itself does not prove the organization. MATCH SIMPLE would
-- accept a workspace id paired with a null organization, so this is a trigger.
create or replace function public.guard_client_workspace_organization()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  workspace_org uuid;
begin
  if new.client_workspace_id is null then
    return new;
  end if;
  select organization_id into workspace_org
  from public.client_workspaces
  where id = new.client_workspace_id;
  if workspace_org is null or new.organization_id is distinct from workspace_org then
    raise exception 'workspace_organization_mismatch';
  end if;
  return new;
end;
$$;

drop trigger if exists agents_workspace_org_guard on public.agents;
create trigger agents_workspace_org_guard
  before insert or update of client_workspace_id, organization_id
  on public.agents
  for each row execute function public.guard_client_workspace_organization();

drop trigger if exists agent_commands_workspace_org_guard on public.agent_commands;
create trigger agent_commands_workspace_org_guard
  before insert or update of client_workspace_id, organization_id
  on public.agent_commands
  for each row execute function public.guard_client_workspace_organization();

create or replace function public.is_org_member(target_org uuid, roles text[] default null)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.organization_members
    where organization_id = target_org
      and user_id = auth.uid()
      and (roles is null or role = any(roles))
  );
$$;

revoke all on function public.is_org_member(uuid, text[]) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function public.is_org_member(uuid, text[]) to authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.is_org_member(uuid, text[]) to service_role;
  end if;
end $$;

drop policy if exists "Members read their organizations" on public.organizations;
create policy "Members read their organizations" on public.organizations
  for select using (public.is_org_member(id));

drop policy if exists "Authenticated users create organizations" on public.organizations;
create policy "Authenticated users create organizations" on public.organizations
  for insert with check (auth.uid() is not null);

drop policy if exists "Members read organization membership" on public.organization_members;
create policy "Members read organization membership" on public.organization_members
  for select using (public.is_org_member(organization_id) or user_id = auth.uid());

drop policy if exists "Owners and administrators manage membership" on public.organization_members;
create policy "Owners and administrators manage membership" on public.organization_members
  for insert with check (public.is_org_member(organization_id, array['owner', 'administrator']));

drop policy if exists "Owners and administrators update membership" on public.organization_members;
create policy "Owners and administrators update membership" on public.organization_members
  for update using (public.is_org_member(organization_id, array['owner', 'administrator']))
  with check (public.is_org_member(organization_id, array['owner', 'administrator']));

drop policy if exists "Members read client workspaces" on public.client_workspaces;
create policy "Members read client workspaces" on public.client_workspaces
  for select using (public.is_org_member(organization_id));

drop policy if exists "Managers create client workspaces" on public.client_workspaces;
create policy "Managers create client workspaces" on public.client_workspaces
  for insert with check (public.is_org_member(organization_id, array['owner', 'administrator', 'manager']));

drop policy if exists "Managers update client workspaces" on public.client_workspaces;
create policy "Managers update client workspaces" on public.client_workspaces
  for update using (public.is_org_member(organization_id, array['owner', 'administrator', 'manager']))
  with check (public.is_org_member(organization_id, array['owner', 'administrator', 'manager']));

-- Existing user_id policies remain. These add access only when organization_id is set.
drop policy if exists "Members read organization commands" on public.agent_commands;
create policy "Members read organization commands" on public.agent_commands
  for select using (organization_id is not null and public.is_org_member(organization_id));

drop policy if exists "Operators create organization commands" on public.agent_commands;
create policy "Operators create organization commands" on public.agent_commands
  for insert with check (
    organization_id is not null
    and auth.uid() = user_id
    and public.is_org_member(organization_id, array['owner', 'administrator', 'manager', 'operator'])
  );

drop policy if exists "Members read organization reports" on public.agent_reports;
create policy "Members read organization reports" on public.agent_reports
  for select using (organization_id is not null and public.is_org_member(organization_id));

drop policy if exists "Members read organization receipts" on public.work_receipts;
create policy "Members read organization receipts" on public.work_receipts
  for select using (organization_id is not null and public.is_org_member(organization_id));

-- Do not grant organization members SELECT on agents. That table holds
-- api_key_hash, which the signed-in owner still reads to show whether a key exists.
-- Other members get this directory, which has no credential column.
drop view if exists public.organization_agent_directory;
create view public.organization_agent_directory
with (security_barrier = true, security_invoker = false) as
select
  id,
  user_id,
  name,
  role,
  emblem,
  grad_key,
  status,
  activity,
  origin,
  bio,
  avatar_url,
  last_heartbeat_at,
  organization_id,
  client_workspace_id,
  created_at,
  updated_at
from public.agents
where organization_id is not null
  and public.is_org_member(organization_id);

revoke all on public.organization_agent_directory from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on public.organization_agent_directory from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant select on public.organization_agent_directory to authenticated;
  end if;
end $$;
