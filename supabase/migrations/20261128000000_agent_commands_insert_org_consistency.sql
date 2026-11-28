-- Hardening: direct inserts into agent_commands must stay inside the caller's tenancy.
-- Found by running tests/pg/assertions.sql on genuine PostgreSQL 16 (2026-11-28):
--
-- 1. "Users create own commands" ignored organization_id. A caller could file a
--    command into an organization they do not belong to by pairing their own
--    agent_id with a foreign organization_id (battery: cross_org_insert_command).
-- 2. "Operators create organization commands" checked org membership but not
--    that the command's agent belongs to that organization, so an operator could
--    attach another organization's agent to a command in their org.
--
-- Both policies now require: the caller files as themselves; an organization
-- command names an agent of that same organization; and the caller holds
-- operator-level membership in that organization (or owns the agent, now
-- restricted to the agent's own organization).
--
-- The agent/org binding is checked through a security-definer helper because
-- org members deliberately cannot SELECT the agents table (it holds
-- api_key_hash); a plain EXISTS in the policy would always read empty for them.

create or replace function public.agent_belongs_to_org(p_agent_id uuid, p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.agents
    where id = p_agent_id
      and organization_id = p_org
  );
$$;

revoke all on function public.agent_belongs_to_org(uuid, uuid) from public, anon;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function public.agent_belongs_to_org(uuid, uuid) to authenticated;
  end if;
end $$;

drop policy if exists "Users create own commands" on public.agent_commands;
create policy "Users create own commands" on public.agent_commands
  for insert with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.agents
      where agents.id = agent_commands.agent_id
        and agents.user_id = auth.uid()
    )
    and (
      agent_commands.organization_id is null
      or (
        public.agent_belongs_to_org(agent_commands.agent_id, agent_commands.organization_id)
        and public.is_org_member(agent_commands.organization_id)
      )
    )
  );

drop policy if exists "Operators create organization commands" on public.agent_commands;
create policy "Operators create organization commands" on public.agent_commands
  for insert with check (
    agent_commands.organization_id is not null
    and auth.uid() = agent_commands.user_id
    and public.is_org_member(
      agent_commands.organization_id,
      array['owner', 'administrator', 'manager', 'operator']
    )
    and public.agent_belongs_to_org(agent_commands.agent_id, agent_commands.organization_id)
  );
