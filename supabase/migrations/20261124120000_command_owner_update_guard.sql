-- Not applied by this branch. Review on a staging project before any production push.
-- Authenticated owners may only cancel an open command. Service-role queue updates stay allowed.
-- If a staging test shows the service role is blocked, do not apply this to production.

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
