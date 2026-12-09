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
