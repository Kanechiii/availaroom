-- TEST FIXTURE ONLY: run after bootstrap.sql and the application migrations.
-- Exercises actual PostgreSQL grants, RLS and triggers; no real OAuth/JWT service.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('11111111-1111-1111-1111-111111111111', 'student@example.invalid', '{"role":"admin"}'),
  ('22222222-2222-2222-2222-222222222222', 'admin@example.invalid', '{}'),
  ('33333333-3333-3333-3333-333333333333', 'suspended@example.invalid', '{}'),
  ('44444444-4444-4444-4444-444444444444', 'pending@example.invalid', '{"role":"admin","status":"active"}');

insert into public.memberships (user_id, role, status) values
  ('11111111-1111-1111-1111-111111111111', 'student', 'active'),
  ('22222222-2222-2222-2222-222222222222', 'admin', 'active'),
  ('33333333-3333-3333-3333-333333333333', 'instructor', 'suspended');

do $$
begin
  if (select count(*) from public.profiles) <> 5 then
    raise exception 'FAIL: trigger and migration must create all five profiles';
  end if;
  if exists (select 1 from public.profiles where display_name <> '') then
    raise exception 'FAIL: provider metadata must not populate protected defaults';
  end if;
  if (select count(*) from public.memberships) <> 3 then
    raise exception 'FAIL: trigger must not grant membership';
  end if;
  if has_table_privilege('authenticated', 'public.memberships', 'INSERT,UPDATE,DELETE,TRUNCATE') then
    raise exception 'FAIL: client role has a membership write grant';
  end if;
  if has_column_privilege('authenticated', 'public.profiles', 'id', 'UPDATE') then
    raise exception 'FAIL: client role can change profile ownership';
  end if;
  if has_function_privilege('authenticated', 'private.create_user_profile()', 'EXECUTE')
     or has_function_privilege('anon', 'private.create_user_profile()', 'EXECUTE') then
    raise exception 'FAIL: trigger function is directly executable by a client';
  end if;
end;
$$;

set local role anon;
select set_config('request.jwt.claims', '{}', true);
do $$
begin
  begin
    perform * from public.profiles;
    raise exception 'FAIL: anon could read profiles';
  exception when insufficient_privilege then null;
  end;
  begin
    perform * from public.memberships;
    raise exception 'FAIL: anon could read memberships';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","user_metadata":{"role":"admin"}}', true);
do $$
declare
  affected integer;
begin
  if (select count(*) from public.profiles) <> 1 then
    raise exception 'FAIL: signed-in user must see exactly their own profile';
  end if;
  if exists (select 1 from public.profiles where id = '22222222-2222-2222-2222-222222222222') then
    raise exception 'FAIL: user read another profile';
  end if;
  if (select count(*) from public.memberships) <> 1 then
    raise exception 'FAIL: user must see only their own membership';
  end if;
  if private.current_app_role() is distinct from 'student' then
    raise exception 'FAIL: authorization trusted editable metadata or returned the wrong role';
  end if;

  update public.profiles set display_name = 'Student One'
    where id = '11111111-1111-1111-1111-111111111111';
  get diagnostics affected = row_count;
  if affected <> 1 then raise exception 'FAIL: own display name update was rejected'; end if;

  update public.profiles set display_name = 'Tampered'
    where id = '22222222-2222-2222-2222-222222222222';
  get diagnostics affected = row_count;
  if affected <> 0 then raise exception 'FAIL: cross-user profile update succeeded'; end if;

  begin
    update public.profiles set id = '55555555-5555-5555-5555-555555555555';
    raise exception 'FAIL: profile ownership update succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.profiles set created_at = now();
    raise exception 'FAIL: immutable profile timestamp update succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.profiles (id) values ('11111111-1111-1111-1111-111111111111');
    raise exception 'FAIL: client profile insertion succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.profiles;
    raise exception 'FAIL: client profile deletion succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.memberships set role = 'admin' where user_id = auth.uid();
    raise exception 'FAIL: user promoted their own role';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.memberships (user_id, role, status) values (auth.uid(), 'admin', 'active');
    raise exception 'FAIL: user created a privileged membership';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.memberships where user_id = auth.uid();
    raise exception 'FAIL: user deleted an authorization record';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.profiles set display_name = repeat('x', 81) where id = auth.uid();
    raise exception 'FAIL: database did not enforce display name length';
  exception when check_violation then null;
  end;
end;
$$;

-- Parameters remain data, including quotes, comments and SQL-looking text.
prepare update_own_name(text) as
  update public.profiles set display_name = $1 where id = auth.uid();
execute update_own_name($attack$'; DROP TABLE public.memberships; --$attack$);
deallocate update_own_name;
do $$
begin
  if (select display_name from public.profiles where id = auth.uid())
     is distinct from $attack$'; DROP TABLE public.memberships; --$attack$ then
    raise exception 'FAIL: SQL-looking name was not stored literally';
  end if;
  if private.current_app_role() is distinct from 'student' then
    raise exception 'FAIL: SQL-looking input changed authorization';
  end if;
end;
$$;

-- Even the application admin role gets no client-side role-assignment capability.
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222"}', true);
do $$
begin
  if private.current_app_role() is distinct from 'admin' then
    raise exception 'FAIL: approved admin role missing';
  end if;
  if (select count(*) from public.memberships) <> 1 then
    raise exception 'FAIL: application admin can inspect other memberships';
  end if;
  begin
    update public.memberships set role = 'admin';
    raise exception 'FAIL: application admin can assign roles directly from a client';
  exception when insufficient_privilege then null;
  end;
end;
$$;

select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333"}', true);
do $$
begin
  if private.current_app_role() is not null then
    raise exception 'FAIL: suspended account retained an active application role';
  end if;
  if (select status from public.memberships where user_id = auth.uid()) is distinct from 'suspended' then
    raise exception 'FAIL: user cannot observe their own suspended status';
  end if;
  begin
    update public.memberships set status = 'active';
    raise exception 'FAIL: suspended account reactivated itself';
  exception when insufficient_privilege then null;
  end;
end;
$$;

select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-4444-444444444444","user_metadata":{"role":"admin","status":"active"}}', true);
do $$
begin
  if exists (select 1 from public.memberships) or private.current_app_role() is not null then
    raise exception 'FAIL: account without approval obtained campus access';
  end if;
end;
$$;

-- An authenticated request lacking a subject must not become a wildcard.
select set_config('request.jwt.claims', '{}', true);
do $$
begin
  if exists (select 1 from public.profiles) or exists (select 1 from public.memberships)
     or private.current_app_role() is not null then
    raise exception 'FAIL: request with no user ID read protected data';
  end if;
end;
$$;
reset role;

-- Existing JWT claims do not preserve a role after a trusted operator suspends it.
update public.memberships set status = 'suspended'
  where user_id = '11111111-1111-1111-1111-111111111111';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111"}', true);
do $$
begin
  if private.current_app_role() is not null then
    raise exception 'FAIL: database did not enforce a newly suspended membership';
  end if;
end;
$$;
reset role;

-- Constraints are a second line of defense, including for trusted provisioning.
do $$
begin
  begin
    insert into public.memberships (user_id, role, status)
      values ('44444444-4444-4444-4444-444444444444', 'superadmin', 'active');
    raise exception 'FAIL: unknown application role accepted';
  exception when check_violation then null;
  end;
  begin
    update public.memberships set status = 'approved';
    raise exception 'FAIL: unknown membership status accepted';
  exception when check_violation then null;
  end;
end;
$$;

delete from auth.users where id = '22222222-2222-2222-2222-222222222222';
do $$
begin
  if exists (select 1 from public.profiles where id = '22222222-2222-2222-2222-222222222222')
     or exists (select 1 from public.memberships where user_id = '22222222-2222-2222-2222-222222222222') then
    raise exception 'FAIL: deleting an auth user did not cascade';
  end if;
end;
$$;

rollback;
\echo 'PASS: auth foundation grants, RLS, authorization, triggers, and bound-input checks'
