-- Public early-access requests. Anonymous visitors can submit through the
-- function below. They cannot read the table.

create table if not exists public.early_access_requests (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  company_name text,
  use_case text,
  created_at timestamptz not null default now(),
  constraint early_access_email_shape check (
    char_length(email) between 3 and 320
    and email = lower(email)
    and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  ),
  constraint early_access_company_length check (
    company_name is null or char_length(company_name) between 1 and 120
  ),
  constraint early_access_use_case check (
    use_case is null or use_case in (
      'AI automation agency',
      'Finance team',
      'Research team',
      'Business operations',
      'Other'
    )
  )
);

create unique index if not exists early_access_requests_email_idx
  on public.early_access_requests (email);

alter table public.early_access_requests enable row level security;

revoke all on public.early_access_requests from public, anon, authenticated;

create or replace function public.request_early_access(
  p_email text,
  p_company text,
  p_use_case text
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  new_id uuid;
  normalized text;
  company text;
begin
  normalized := lower(btrim(coalesce(p_email, '')));
  if char_length(normalized) > 320
     or normalized !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'invalid_email' using errcode = '22023';
  end if;

  company := nullif(btrim(coalesce(p_company, '')), '');
  if company is not null and char_length(company) > 120 then
    raise exception 'invalid_company' using errcode = '22023';
  end if;

  if p_use_case is not null and btrim(p_use_case) <> '' and p_use_case not in (
    'AI automation agency',
    'Finance team',
    'Research team',
    'Business operations',
    'Other'
  ) then
    raise exception 'invalid_use_case' using errcode = '22023';
  end if;

  insert into public.early_access_requests (email, company_name, use_case)
  values (
    normalized,
    company,
    nullif(btrim(coalesce(p_use_case, '')), '')
  )
  returning id into new_id;

  return new_id;
exception
  when unique_violation then
    raise exception 'already_recorded' using errcode = '23505';
end;
$$;

revoke all on function public.request_early_access(text, text, text) from public;
grant execute on function public.request_early_access(text, text, text) to anon, authenticated;
