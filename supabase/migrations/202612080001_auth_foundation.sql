-- Login foundation. Apply to a Supabase project as the migration owner.
-- No membership is created automatically: authentication does not grant campus access.
begin;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default ''
    constraint profiles_display_name_length check (char_length(display_name) <= 80),
  created_at timestamptz not null default now()
);

create table public.memberships (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null
    constraint memberships_role_valid check (role in ('student', 'instructor', 'security', 'admin')),
  status text not null default 'suspended'
    constraint memberships_status_valid check (status in ('active', 'suspended')),
  created_at timestamptz not null default now()
);

comment on table public.memberships is
  'Trusted campus authorization. An absent row means pending approval. Only a trusted operator or server may assign roles or activate access.';
comment on column public.memberships.role is
  'Application role, never supplied by a login form or user_metadata. This is not a PostgreSQL role.';

alter table public.profiles enable row level security;
alter table public.memberships enable row level security;

-- Replace any project default table grants with the intended privileges.
revoke all on table public.profiles, public.memberships
  from public, anon, authenticated, service_role;

grant select on table public.profiles, public.memberships to authenticated;
grant update (display_name) on table public.profiles to authenticated;
grant select, insert, update, delete on table public.profiles, public.memberships to service_role;

create policy profiles_read_own
  on public.profiles for select to authenticated
  using (id = (select auth.uid()));

create policy profiles_update_own_name
  on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create policy memberships_read_own
  on public.memberships for select to authenticated
  using (user_id = (select auth.uid()));

-- Trigger uses elevated privileges only to insert this new user's empty profile.
-- Metadata (including any claimed role or campus) is deliberately not copied.
create function private.create_user_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id)
    on conflict (id) do nothing;
  return new;
end;
$$;

revoke all on function private.create_user_profile() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.create_user_profile();

-- Existing authenticated users still need explicit membership approval.
insert into public.profiles (id)
  select id from auth.users
  on conflict (id) do nothing;

-- Reusable predicate for future campus-data policies. No SECURITY DEFINER bypass:
-- the invoker can see only their own membership through RLS. Use it in policies
-- declared TO authenticated, alongside the appropriate row ownership checks.
create function private.current_app_role()
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select m.role
  from public.memberships as m
  where m.user_id = (select auth.uid()) and m.status = 'active';
$$;

revoke all on function private.current_app_role() from public, anon, authenticated;
grant execute on function private.current_app_role() to authenticated;

commit;
