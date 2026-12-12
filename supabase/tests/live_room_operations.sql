-- DISPOSABLE TEST FIXTURE ONLY. Run after all migrations in availaroom_auth_test.
\set ON_ERROR_STOP on
begin;

insert into auth.users(id,email) values
 ('11111111-1111-1111-1111-111111111111','student@example.invalid'),
 ('22222222-2222-2222-2222-222222222222','instructor@example.invalid'),
 ('33333333-3333-3333-3333-333333333333','security@example.invalid'),
 ('44444444-4444-4444-4444-444444444444','admin@example.invalid'),
 ('55555555-5555-5555-5555-555555555555','suspended@example.invalid'),
 ('66666666-6666-6666-6666-666666666666','pending@example.invalid');
insert into public.memberships(user_id,role,status) values
 ('11111111-1111-1111-1111-111111111111','student','active'),
 ('22222222-2222-2222-2222-222222222222','instructor','active'),
 ('33333333-3333-3333-3333-333333333333','security','active'),
 ('44444444-4444-4444-4444-444444444444','admin','active'),
 ('55555555-5555-5555-5555-555555555555','security','suspended');

do $$ begin
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='operations_revision') then
    raise exception 'FAIL: revision table not published';
  end if;
  if exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename in ('reservations','room_work_queue','room_busy_slots')) then
    raise exception 'FAIL: private booking projection directly published';
  end if;
  if has_table_privilege('authenticated','public.room_conditions','INSERT,UPDATE,DELETE')
     or has_table_privilege('authenticated','public.operations_revision','INSERT,UPDATE,DELETE')
     or has_table_privilege('authenticated','public.room_work_queue','INSERT,UPDATE,DELETE')
     or has_column_privilege('authenticated','public.room_work_queue','reservation_id','SELECT')
     or has_table_privilege('authenticated','private.room_action_events','SELECT,INSERT,UPDATE,DELETE')
     or has_function_privilege('anon','public.operations_snapshot()','EXECUTE')
     or has_function_privilege('anon','public.change_room_condition(uuid,text,integer,text)','EXECUTE')
     or has_function_privilege('anon','public.submit_room_request(uuid,uuid,timestamptz,timestamptz,text,text)','EXECUTE')
     or has_function_privilege('anon','public.propose_room_release(uuid,timestamptz)','EXECUTE')
     or has_function_privilege('anon','public.confirm_room_release(uuid,timestamptz,integer)','EXECUTE')
     or has_column_privilege('authenticated','public.reservations','status','UPDATE')
     or has_function_privilege('anon','public.set_reservation_status(uuid,text,timestamptz)','EXECUTE') then
    raise exception 'FAIL: operational write, private-data or anonymous grants';
  end if;
end $$;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"44444444-4444-4444-4444-444444444444","session_id":"44444444-4444-4444-4444-444444444444","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$
declare b uuid; r uuid; snap jsonb;
begin
  insert into public.buildings(campus_name,code,name) values('Fixture campus','OPS','Operations test building') returning id into b;
  insert into public.rooms(building_id,code,name,floor,capacity) values(b,'OPS1','Operations test room',1,20) returning id into r;
  perform set_config('test.ops_room',r::text,true);
  snap:=public.operations_snapshot();
  if jsonb_array_length(snap->'rooms')<>1 or snap->'conditions'->0->>'state' is distinct from 'unknown' or (snap->>'revision')::bigint<2 then
    raise exception 'FAIL: admin inventory/condition initialization or revision';
  end if;
end $$;

-- Active members without TOTP, suspended members, and unapproved accounts
-- must not read any operational snapshot or mutate conditions.
do $$
declare claims jsonb; r uuid:=current_setting('test.ops_room')::uuid;
begin
  foreach claims in array array[
    '{"sub":"33333333-3333-3333-3333-333333333333","session_id":"33333333-3333-3333-3333-333333333333","aal":"aal1","amr":[{"method":"password"}]}'::jsonb,
    '{"sub":"33333333-3333-3333-3333-333333333333","session_id":"33333333-3333-3333-3333-333333333333","aal":"aal2","amr":[{"method":"webauthn"}]}'::jsonb,
    '{"sub":"55555555-5555-5555-5555-555555555555","session_id":"55555555-5555-5555-5555-555555555555","aal":"aal2","amr":[{"method":"totp"}]}'::jsonb,
    '{"sub":"66666666-6666-6666-6666-666666666666","session_id":"66666666-6666-6666-6666-666666666666","aal":"aal2","amr":[{"method":"totp"}]}'::jsonb,
    '{"aal":"aal2","amr":[{"method":"totp"}]}'::jsonb
  ] loop
    perform set_config('request.jwt.claims',claims::text,true);
    if exists(select 1 from public.room_conditions) or exists(select id from public.room_work_queue) or exists(select 1 from public.operations_revision) then
      raise exception 'FAIL: unauthorized operational reads';
    end if;
    begin perform public.operations_snapshot(); raise exception 'FAIL: unauthorized snapshot'; exception when insufficient_privilege then null; end;
    begin perform public.change_room_condition(r,'vacant',0); raise exception 'FAIL: unauthorized condition mutation'; exception when insufficient_privilege then null; end;
  end loop;
end $$;

select set_config('request.jwt.claims','{"sub":"11111111-1111-1111-1111-111111111111","session_id":"11111111-1111-1111-1111-111111111111","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$
declare r uuid:=current_setting('test.ops_room')::uuid;
  k uuid:='a1000000-0000-4000-8000-000000000001';
  start_at timestamptz:=statement_timestamp()+interval '1 day';
  a uuid; duplicate_id uuid; snap jsonb;
begin
  begin perform public.change_room_condition(r,'vacant',0); raise exception 'FAIL: student confirmed vacancy'; exception when insufficient_privilege then null; end;
  begin insert into public.buildings(campus_name,code,name) values('Fixture','DENIED','Unauthorized'); raise exception 'FAIL: student registered building'; exception when insufficient_privilege then null; end;
  begin perform public.submit_room_request(r,k,start_at,start_at+interval '2 hours','Course A','  '); raise exception 'FAIL: empty purpose'; exception when check_violation then if sqlerrm<>'INVALID_REQUEST' then raise; end if; end;
  a:=public.submit_room_request(r,k,start_at,start_at+interval '2 hours','Course A','Student request');
  begin perform public.set_reservation_status(a,'approved',(select updated_at from public.reservations where id=a)); raise exception 'FAIL: student self-approved via RPC'; exception when insufficient_privilege then null; end;
  begin perform public.review_room_request(a,'approved',now()); raise exception 'FAIL: student review'; exception when insufficient_privilege then null; end;
  begin perform public.acknowledge_class(a,now(),0); raise exception 'FAIL: student acknowledgment'; exception when insufficient_privilege then null; end;
  duplicate_id:=public.submit_room_request(r,k,start_at,start_at+interval '2 hours','Course A','Student request');
  if a is distinct from duplicate_id or (select count(*) from public.reservations)<>1 then raise exception 'FAIL: duplicate request not idempotent'; end if;
  begin perform public.submit_room_request(r,k,start_at,start_at+interval '2 hours','Course A','Changed request'); raise exception 'FAIL: reused request key changed payload'; exception when unique_violation then null; end;
  perform set_config('test.ops_request',a::text,true);
  snap:=public.operations_snapshot();
  if jsonb_array_length(snap->'reservations')<>1 or jsonb_array_length(snap->'tasks')<>0 or jsonb_array_length(snap->'busy')<>0
     or snap->'reservations'->0->>'course' is distinct from 'Course A' then
    raise exception 'FAIL: student snapshot scope or pending occupancy';
  end if;
  perform set_config('test.ops_revision',snap->>'revision',true);
  begin perform public.propose_room_release(a,(select updated_at from public.reservations where id=a)); raise exception 'FAIL: pending reservation released'; exception when check_violation then null; end;
end $$;

select set_config('request.jwt.claims','{"sub":"22222222-2222-2222-2222-222222222222","session_id":"22222222-2222-2222-2222-222222222222","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$
declare r uuid:=current_setting('test.ops_room')::uuid;
  a uuid:=current_setting('test.ops_request')::uuid;
begin
  if jsonb_array_length(public.operations_snapshot()->'reservations')<>0 then raise exception 'FAIL: instructor read student reservation'; end if;
  begin perform public.propose_room_release(a,now()); raise exception 'FAIL: instructor accessed another owner release'; exception when insufficient_privilege then null; end;
  begin perform public.change_room_condition(r,'flag',0,'Water leak'); raise exception 'FAIL: instructor flagged room'; exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claims','{"sub":"33333333-3333-3333-3333-333333333333","session_id":"33333333-3333-3333-3333-333333333333","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$
declare r uuid:=current_setting('test.ops_room')::uuid;
  snap jsonb; task uuid; v bigint;
begin
  snap:=public.operations_snapshot();
  if jsonb_array_length(snap->'reservations')<>0 or jsonb_array_length(snap->'tasks')<>1 or (snap->'tasks'->0 ? 'reservation_id') or (snap->'tasks'->0 ? 'requester_id') then
    raise exception 'FAIL: Security queue missing or private details exposed';
  end if;
  task:=(snap->'tasks'->0->>'id')::uuid;
  if public.dashboard_snapshot()->'tasks'->0->>'purpose' is distinct from 'Student request' then raise exception 'FAIL: review scope'; end if;
  begin perform public.review_room_request(task,'approved',null); raise exception 'FAIL: stale decision'; exception when sqlstate 'PT409' then null; end;
  begin perform public.review_room_request(task,'cancelled',now()); raise exception 'FAIL: invalid decision'; exception when check_violation then null; end;
  begin
    perform public.review_room_request(task,'approved',(snap->'tasks'->0->>'updated_at')::timestamptz);
    if jsonb_array_length(public.dashboard_snapshot()->'tasks')<>0 then raise exception 'FAIL: completed task remains'; end if;
    raise sqlstate 'Z0001';
  exception when sqlstate 'Z0001' then null; end;
  begin
    perform public.review_room_request(task,'rejected',(snap->'tasks'->0->>'updated_at')::timestamptz);
    if jsonb_array_length(public.dashboard_snapshot()->'tasks')<>0 then raise exception 'FAIL: completed task remains'; end if;
    raise sqlstate 'Z0001';
  exception when sqlstate 'Z0001' then null; end;

  begin perform public.confirm_room_release(task,(snap->'tasks'->0->>'updated_at')::timestamptz,0); raise exception 'FAIL: confirmed release before approval/proposal'; exception when check_violation then null; end;
  begin perform public.submit_room_request(r,gen_random_uuid(),now()+interval '1 day',now()+interval '2 days','Course','Guard request'); raise exception 'FAIL: guard submitted booking'; exception when insufficient_privilege then null; end;
  begin
    perform public.change_room_condition(r,'vacant',0);
    snap:=public.operations_snapshot();
    if snap->'conditions'->0->>'state' is distinct from 'vacant' or (snap->'conditions'->0->>'version')::integer<>1
       or snap->'conditions'->0->>'observed_at' is null or (snap->>'revision')::bigint<=current_setting('test.ops_revision')::bigint
       or snap->'tasks'->0->>'status' is distinct from 'pending' then
      raise exception 'FAIL: vacancy did not update snapshot, or implicitly approved reservation';
    end if;
  end;
  v:=(snap->>'revision')::bigint;
  begin perform public.change_room_condition(r,null,1); raise exception 'FAIL: null action accepted'; exception when check_violation then if sqlerrm<>'INVALID_ROOM_ACTION' then raise; end if; end;
  begin perform public.change_room_condition(r,'occupied',0); raise exception 'FAIL: stale room version accepted'; exception when sqlstate 'PT409' then null; end;
  if (public.operations_snapshot()->>'revision')::bigint<>v then raise exception 'FAIL: stale action changed revision'; end if;
  perform public.change_room_condition(r,'occupied',1);
  if (select state from public.room_conditions where room_id=r) is distinct from 'occupied' then raise exception 'FAIL: occupied update missing'; end if;
  begin perform public.change_room_condition(r,'flag',2,'Unrecognized reason'); raise exception 'FAIL: invalid flag reason'; exception when check_violation then null; end;
  perform public.change_room_condition(r,'flag',2,'Water leak');
  if not exists(select 1 from public.room_conditions where room_id=r and state='restricted' and restriction_reason='Water leak' and version=3) then raise exception 'FAIL: safety flag missing'; end if;
  begin perform public.change_room_condition(r,'vacant',3); raise exception 'FAIL: Security bypassed restriction'; exception when check_violation then null; end;
  begin perform public.change_room_condition(r,'clear',3); raise exception 'FAIL: Security cleared restriction'; exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claims','{"sub":"11111111-1111-1111-1111-111111111111","session_id":"11111111-1111-1111-1111-111111111111","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$
declare r uuid:=current_setting('test.ops_room')::uuid;
begin
  if public.operations_snapshot()->'conditions'->0->>'state' is distinct from 'restricted' then raise exception 'FAIL: student did not see safety flag'; end if;
  begin perform public.submit_room_request(r,gen_random_uuid(),now()+interval '1 day',now()+interval '2 days','Course','Restricted booking'); raise exception 'FAIL: restricted booking submitted'; exception when check_violation then null; end;
end $$;

select set_config('request.jwt.claims','{"sub":"44444444-4444-4444-4444-444444444444","session_id":"44444444-4444-4444-4444-444444444444","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$
declare r uuid:=current_setting('test.ops_room')::uuid; a uuid:=current_setting('test.ops_request')::uuid;
  start_at timestamptz; active_id uuid; prior_stamp timestamptz;
begin
  begin perform public.set_reservation_status(a,'approved',(select updated_at from public.reservations where id=a)); raise exception 'FAIL: approved restricted room'; exception when check_violation then null; end;
  begin perform public.change_room_condition(r,'occupied',3); raise exception 'FAIL: admin attested physical occupancy'; exception when insufficient_privilege then null; end;
  perform public.change_room_condition(r,'clear',3);
  if not exists(select 1 from public.room_conditions where room_id=r and state='unknown' and observed_at is null and restriction_reason is null and version=4) then raise exception 'FAIL: clearing restriction incorrectly attested vacancy'; end if;
  select updated_at into prior_stamp from public.reservations where id=a;
  perform public.set_reservation_status(a,'approved',prior_stamp);
  begin perform public.set_reservation_status(a,'cancelled',prior_stamp); raise exception 'FAIL: stale decision accepted'; exception when sqlstate 'PT409' then null; end;
  begin update public.reservations set status='cancelled' where id=a; raise exception 'FAIL: raw admin status mutation'; exception when insufficient_privilege then null; end;
  if not exists(select room_id from public.room_busy_slots where room_id=r) then raise exception 'FAIL: approval did not create busy slot'; end if;
  -- Set up a second approved booking to become active naturally. Insert as
  -- the student, then approve as admin within the same statement.
  perform set_config('request.jwt.claims','{"sub":"11111111-1111-1111-1111-111111111111","session_id":"11111111-1111-1111-1111-111111111111","aal":"aal2","amr":[{"method":"totp"}]}',true);
  start_at:=statement_timestamp()+interval '2 seconds';
  active_id:=public.submit_room_request(r,gen_random_uuid(),start_at,start_at+interval '1 hour','Course B','Early release fixture');
  perform set_config('request.jwt.claims','{"sub":"44444444-4444-4444-4444-444444444444","session_id":"44444444-4444-4444-4444-444444444444","aal":"aal2","amr":[{"method":"totp"}]}',true);
  perform public.set_reservation_status(active_id,'approved',(select updated_at from public.reservations where id=active_id));
  perform set_config('test.ops_active',active_id::text,true);
end $$;
select pg_sleep(3);

select set_config('request.jwt.claims','{"sub":"44444444-4444-4444-4444-444444444444","session_id":"44444444-4444-4444-4444-444444444444","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$
declare a uuid:=current_setting('test.ops_active')::uuid;
begin
  begin
    perform public.set_reservation_status(a,'cancelled',(select updated_at from public.reservations where id=a));
    raise exception 'FAIL: administrator bypassed physical release';
  exception when check_violation then
    if sqlerrm<>'ACTIVE_RELEASE_REQUIRED' then raise; end if;
  end;
  if not exists(select 1 from public.reservations where id=a and status='approved') then raise exception 'FAIL: failed cancel mutated active reservation'; end if;
end $$;

select set_config('request.jwt.claims','{"sub":"11111111-1111-1111-1111-111111111111","session_id":"11111111-1111-1111-1111-111111111111","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$
declare a uuid:=current_setting('test.ops_active')::uuid; stamp timestamptz; snap jsonb;
begin
  select updated_at into stamp from public.reservations where id=a;
  begin perform public.set_reservation_status(a,'cancelled',stamp); raise exception 'FAIL: owner bypassed physical release'; exception when check_violation then if sqlerrm<>'ACTIVE_RELEASE_REQUIRED' then raise; end if; end;
  begin perform public.propose_room_release(a,stamp-interval '1 second'); raise exception 'FAIL: stale release proposal accepted'; exception when sqlstate 'PT409' then null; end;
  perform public.propose_room_release(a,stamp);
  snap:=public.operations_snapshot();
  if not exists(select 1 from public.reservations where id=a and status='approved' and release_requested_at is not null and released_at is null)
     or jsonb_array_length(snap->'busy')<>2 then raise exception 'FAIL: proposal prematurely freed reservation'; end if;
end $$;

select set_config('request.jwt.claims','{"sub":"33333333-3333-3333-3333-333333333333","session_id":"33333333-3333-3333-3333-333333333333","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$
declare r uuid:=current_setting('test.ops_room')::uuid; t uuid; stamp timestamptz;
begin
  select id,updated_at into t,stamp from public.room_work_queue where room_id=r and release_requested_at is not null;
  if t is null then raise exception 'FAIL: release proposal missing from Security queue'; end if;
  begin perform public.confirm_room_release(t,stamp,3); raise exception 'FAIL: stale release confirmation'; exception when sqlstate 'PT409' then null; end;
  perform public.confirm_room_release(t,stamp,4);
  if not exists(select id from public.room_work_queue where id=t and status='cancelled' and released_at is not null)
     or (select count(room_id) from public.room_busy_slots where room_id=r)<>1
     or not exists(select 1 from public.room_conditions where room_id=r and state='vacant' and version=5) then
    raise exception 'FAIL: release confirmation did not atomically update queue, occupancy and condition';
  end if;
end $$;

select set_config('request.jwt.claims','{"sub":"11111111-1111-1111-1111-111111111111","session_id":"11111111-1111-1111-1111-111111111111","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$
declare a uuid:=current_setting('test.ops_active')::uuid;
begin
  if not exists(select 1 from public.reservations where id=a and status='cancelled' and released_at is not null)
     or public.operations_snapshot()->'conditions'->0->>'state' is distinct from 'vacant' then
    raise exception 'FAIL: confirmed release not visible to reservation owner';
  end if;
end $$;

reset role;
do $$
begin
  if (select count(*) from private.room_action_events)<>6 then raise exception 'FAIL: audit count for vacancy/occupied/flag/clear/propose/confirm'; end if;
  if not exists(select 1 from private.room_action_events where actor_id='33333333-3333-3333-3333-333333333333' and action='confirm_release')
     or not exists(select 1 from private.room_action_events where actor_id='11111111-1111-1111-1111-111111111111' and action='propose_release') then
    raise exception 'FAIL: audit actor attribution';
  end if;
end $$;
rollback;
\echo 'PASS: live operations RPC permissions, safe snapshots, idempotency, vacancy/occupancy, restrictions, stale writes, release lifecycle, revision and audit'
