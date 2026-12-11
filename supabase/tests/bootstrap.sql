-- TEST FIXTURE ONLY. Never run this file against a hosted Supabase project.
-- Minimal Supabase Auth contract for policy tests in a disposable PostgreSQL DB.
\set ON_ERROR_STOP on

create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;

create schema auth;
create table auth.users (
  id uuid primary key,
  email text,
  raw_user_meta_data jsonb not null default '{}'::jsonb
);

-- Disposable fixture only: model relevant Auth session and factor columns.
create table auth.mfa_factors (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  factor_type text not null,
  status text not null
);
create table auth.sessions (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  factor_id uuid references auth.mfa_factors(id) on delete set null,
  aal text,
  not_after timestamptz
);
revoke all on auth.mfa_factors, auth.sessions from public, anon, authenticated, service_role;

-- Each synthetic test user has an explicit deterministic session ID equal to
-- its user ID. Real Auth integration uses actual independently issued JWTs.
create function auth.seed_fixture_session()
returns trigger language plpgsql set search_path = ''
as $fixture$
declare factor uuid := md5(new.id::text || ':fixture-totp')::uuid;
begin
  insert into auth.mfa_factors(id,user_id,factor_type,status)
    values(factor,new.id,'totp','verified');
  insert into auth.sessions(id,user_id,factor_id,aal)
    values(new.id,new.id,factor,'aal2');
  return new;
end $fixture$;
revoke all on function auth.seed_fixture_session() from public, anon, authenticated, service_role;
create trigger fixture_seed_session after insert on auth.users
for each row execute function auth.seed_fixture_session();

create function auth.uid()
returns uuid
language sql stable
as $$
  select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid
$$;

-- Synthetic claims for this disposable fixture only. The hosted gateway
-- verifies JWT signatures before setting request.jwt.claims.
create function auth.jwt() returns jsonb language sql stable
as $claims$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb) $claims$;
grant execute on function auth.jwt() to anon, authenticated, service_role;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;

-- Prove that migration backfill handles users who predate the application schema.
insert into auth.users (id, email, raw_user_meta_data) values (
  '00000000-0000-0000-0000-000000000001',
  'existing@example.invalid',
  '{"role":"admin","display_name":"Untrusted provider name"}'
);
