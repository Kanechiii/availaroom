-- Synthetic policy fixture: never run against hosted Auth.
\set ON_ERROR_STOP on
begin;
insert into auth.users(id,email) values
 ('81000000-0000-4000-8000-000000000001','live-session-a@example.invalid'),
 ('81000000-0000-4000-8000-000000000002','live-session-b@example.invalid');
insert into public.memberships(user_id,role,status) values
 ('81000000-0000-4000-8000-000000000001','student','active'),
 ('81000000-0000-4000-8000-000000000002','student','active');
insert into public.buildings(id,campus_name,code,name)
 values('81000000-0000-4000-8000-000000000003','Fictional campus','SESSION','Session fixture');

do $$ begin
  if has_function_privilege('anon','private.has_current_totp_binding()','EXECUTE')
     or has_function_privilege('service_role','private.has_current_totp_binding()','EXECUTE')
     or not has_function_privilege('authenticated','private.has_current_totp_binding()','EXECUTE')
     or has_any_column_privilege('authenticated','auth.sessions','SELECT,INSERT,UPDATE')
     or has_any_column_privilege('authenticated','auth.mfa_factors','SELECT,INSERT,UPDATE')
     or has_table_privilege('authenticated','auth.sessions','DELETE,TRUNCATE')
     or has_table_privilege('authenticated','auth.mfa_factors','DELETE,TRUNCATE')
     or not exists(select 1 from pg_proc where oid='private.has_current_totp_binding()'::regprocedure
       and prosecdef and provolatile='s' and prorettype='boolean'::regtype
       and proconfig=array['search_path=""'])
     then raise exception 'FAIL: session helper privileges or configuration'; end if;
end $$;
set local role authenticated;
select set_config('test.live_claims','{"sub":"81000000-0000-4000-8000-000000000001","session_id":"81000000-0000-4000-8000-000000000001","aal":"aal2","amr":[{"method":"totp"}]}',true);
select set_config('request.jwt.claims',current_setting('test.live_claims'),true);
do $$ declare claims jsonb:=current_setting('test.live_claims')::jsonb; bad jsonb; begin
  if not private.has_verified_totp_session() or not exists(select 1 from public.buildings where code='SESSION')
    then raise exception 'FAIL: valid verified session denied'; end if;
  perform public.operations_snapshot();
  foreach bad in array array[
    claims-'session_id',
    claims||'{"session_id":"not-a-uuid"}'::jsonb,
    claims||'{"session_id":"81000000-0000-4000-8000-000000000002"}'::jsonb,
    claims||'{"session_id":"81000000-0000-4000-8000-000000000099"}'::jsonb,
    claims||'{"aal":"aal1"}'::jsonb,
    claims||'{"amr":[{"method":"webauthn"}]}'::jsonb
  ] loop
    perform set_config('request.jwt.claims',bad::text,true);
    if private.has_verified_totp_session() or exists(select 1 from public.buildings where code='SESSION')
      then raise exception 'FAIL: invalid session claims admitted'; end if;
    begin perform public.operations_snapshot(); raise exception 'FAIL: invalid session admitted to RPC';
    exception when insufficient_privilege then null; end;
  end loop;
  perform set_config('request.jwt.claims',claims::text,true);
end $$;
reset role;
update auth.sessions set not_after=statement_timestamp()-interval '1 second'
 where id='81000000-0000-4000-8000-000000000001';
set local role authenticated;
do $$ begin
  if private.has_verified_totp_session() then raise exception 'FAIL: expired session admitted'; end if;
end $$;
reset role;
update auth.sessions set not_after=null, aal='aal1'
 where id='81000000-0000-4000-8000-000000000001';
set local role authenticated;
do $$ begin
  if private.has_verified_totp_session() then raise exception 'FAIL: downgraded server session admitted'; end if;
end $$;
reset role;
update auth.sessions set aal='aal2'
 where id='81000000-0000-4000-8000-000000000001';
update auth.mfa_factors set status='unverified' where user_id='81000000-0000-4000-8000-000000000001';
set local role authenticated;
do $$ begin
  if private.has_verified_totp_session() then raise exception 'FAIL: unverified factor admitted'; end if;
end $$;
reset role;
update auth.mfa_factors set status='verified',factor_type='webauthn' where user_id='81000000-0000-4000-8000-000000000001';
set local role authenticated;
do $$ begin
  if private.has_verified_totp_session() then raise exception 'FAIL: non-TOTP factor admitted'; end if;
end $$;
reset role;
update auth.mfa_factors set factor_type='totp' where user_id='81000000-0000-4000-8000-000000000001';
set local role authenticated;
do $$ begin
  if not private.has_verified_totp_session() then raise exception 'FAIL: restored valid session denied'; end if;
end $$;
reset role;
delete from auth.mfa_factors where user_id='81000000-0000-4000-8000-000000000001';
set local role authenticated;
do $$ begin
  if private.has_verified_totp_session() or exists(select 1 from public.buildings where code='SESSION')
    then raise exception 'FAIL: removed factor admitted'; end if;
end $$;
reset role;
delete from auth.sessions where id='81000000-0000-4000-8000-000000000002';
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"81000000-0000-4000-8000-000000000002","session_id":"81000000-0000-4000-8000-000000000002","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$ begin
  if private.has_verified_totp_session() or exists(select 1 from public.buildings where code='SESSION')
    then raise exception 'FAIL: deleted session admitted'; end if;
  begin perform public.operations_snapshot(); raise exception 'FAIL: deleted session admitted to RPC';
  exception when insufficient_privilege then null; end;
end $$;
rollback;
\echo 'PASS: explicit live-session and bound-TOTP policy tests'
