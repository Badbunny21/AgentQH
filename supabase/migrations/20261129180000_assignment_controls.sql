-- AgentHQ Controls evidence. One row per control evaluation for an assignment.
-- Execution status stays on agent_commands. This table never invents a passed
-- validation from a completed assignment by itself.

create table if not exists public.assignment_controls (
  id uuid primary key default gen_random_uuid(),
  command_id uuid not null references public.agent_commands(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  agent_id uuid not null references public.agents(id) on delete cascade,
  organization_id uuid,
  control_id text not null,
  control_version text not null,
  status text not null check (status in ('not_evaluated', 'passed', 'failed', 'unavailable')),
  review_required boolean not null default true,
  document jsonb not null,
  created_at timestamptz not null default now(),
  constraint assignment_controls_one_per_control unique (command_id, control_id)
);

create index if not exists assignment_controls_user_idx
  on public.assignment_controls (user_id, created_at desc);

alter table public.assignment_controls enable row level security;

drop policy if exists "Users read own assignment controls" on public.assignment_controls;
create policy "Users read own assignment controls" on public.assignment_controls
  for select using (auth.uid() = user_id);

drop policy if exists "Members read organization assignment controls" on public.assignment_controls;
create policy "Members read organization assignment controls" on public.assignment_controls
  for select using (
    organization_id is not null
    and public.is_org_member(organization_id, array['owner', 'admin', 'operator', 'viewer'])
  );

-- Writes are service-role only. Owners cannot insert a forged passed control.
revoke all on table public.assignment_controls from public;
grant select on table public.assignment_controls to authenticated;
grant all on table public.assignment_controls to service_role;
