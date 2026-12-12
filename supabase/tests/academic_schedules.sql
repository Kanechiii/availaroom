-- Disposable fixture only.
\set ON_ERROR_STOP on
begin;
insert into auth.users(id,email) values
 ('11111111-1111-1111-1111-111111111111','student@example.invalid'),
 ('22222222-2222-2222-2222-222222222222','instructor@example.invalid'),
 ('33333333-3333-3333-3333-333333333333','security@example.invalid'),
 ('44444444-4444-4444-4444-444444444444','admin@example.invalid'),
 ('55555555-5555-5555-5555-555555555555','suspended@example.invalid'),
 ('66666666-6666-6666-6666-666666666666','other-instructor@example.invalid');
insert into public.memberships(user_id,role,status) values
 ('11111111-1111-1111-1111-111111111111','student','active'),
 ('22222222-2222-2222-2222-222222222222','instructor','active'),
 ('33333333-3333-3333-3333-333333333333','security','active'),
 ('44444444-4444-4444-4444-444444444444','admin','active'),
 ('55555555-5555-5555-5555-555555555555','instructor','suspended'),
 ('66666666-6666-6666-6666-666666666666','instructor','active');
insert into public.buildings(id,campus_name,code,name) values('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','Test campus','ACA','Academic fixture');
insert into public.rooms(id,building_id,code,name,floor) values
 ('aaaaaaaa-0000-0000-0000-000000000001','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','R1','Room One',1),
 ('aaaaaaaa-0000-0000-0000-000000000002','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','R2','Room Two',2);
insert into public.reservations(id,room_id,requester_id,starts_at,ends_at,purpose) values
 ('10000000-0000-4000-8000-000000000001','aaaaaaaa-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111',now()+interval '8 days',now()+interval '8 days 1 hour','Existing booking');
do $$ begin
  if has_column_privilege('authenticated','public.reservations','academic_series_id','INSERT')
    or has_column_privilege('authenticated','public.reservations','academic_confirmed_at','UPDATE')
    or has_function_privilege('anon','public.publish_academic_series(uuid,uuid,uuid,timestamptz,timestamptz,text,text,integer)','EXECUTE')
    or has_function_privilege('anon','public.confirm_academic_session(uuid,timestamptz)','EXECUTE') then raise exception 'FAIL: academic grants'; end if;
end $$;
set local role authenticated;
do $$
declare claims jsonb;
begin
  foreach claims in array array[
    '{"sub":"11111111-1111-1111-1111-111111111111","session_id":"11111111-1111-1111-1111-111111111111","aal":"aal2","amr":[{"method":"totp"}]}'::jsonb,
    '{"sub":"22222222-2222-2222-2222-222222222222","session_id":"22222222-2222-2222-2222-222222222222","aal":"aal2","amr":[{"method":"totp"}]}'::jsonb,
    '{"sub":"33333333-3333-3333-3333-333333333333","session_id":"33333333-3333-3333-3333-333333333333","aal":"aal2","amr":[{"method":"totp"}]}'::jsonb,
    '{"sub":"44444444-4444-4444-4444-444444444444","session_id":"44444444-4444-4444-4444-444444444444","aal":"aal1","amr":[{"method":"password"}]}'::jsonb,
    '{"sub":"55555555-5555-5555-5555-555555555555","session_id":"55555555-5555-5555-5555-555555555555","aal":"aal2","amr":[{"method":"totp"}]}'::jsonb
  ] loop
    perform set_config('request.jwt.claims',claims::text,true);
    begin perform public.publish_academic_series(gen_random_uuid(),'22222222-2222-2222-2222-222222222222','aaaaaaaa-0000-0000-0000-000000000001',now()+interval '1 day',now()+interval '1 day 1 hour','Course','Section',2); raise exception 'FAIL: unauthorized schedule'; exception when insufficient_privilege then null; end;
    begin perform private.academic_instructor_roster(); raise exception 'FAIL: roster disclosure'; exception when insufficient_privilege then null; end;
  end loop;
end $$;
select set_config('request.jwt.claims','{"sub":"44444444-4444-4444-4444-444444444444","session_id":"44444444-4444-4444-4444-444444444444","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$
declare i uuid:='22222222-2222-2222-2222-222222222222'; r1 uuid:='aaaaaaaa-0000-0000-0000-000000000001'; r2 uuid:='aaaaaaaa-0000-0000-0000-000000000002';
  series uuid:='20000000-0000-4000-8000-000000000001'; t timestamptz:=now()+interval '1 day'; old_rev bigint:=(public.operations_snapshot()->>'revision')::bigint;
begin
  if jsonb_array_length(public.operations_snapshot()->'academic_instructors')<>2 then raise exception 'FAIL: active instructor roster'; end if;
  perform public.set_reservation_status(id,'approved',updated_at) from public.reservations where id='10000000-0000-4000-8000-000000000001';
  -- Second occurrence conflicts with a normal booking: first must roll back.
  begin perform public.publish_academic_series(series,i,r1,t,t+interval '1 hour','Course','Section',2); raise exception 'FAIL: room overlap'; exception when exclusion_violation then if sqlerrm<>'RESERVATION_CONFLICT' then raise; end if; end;
  if exists(select 1 from public.reservations where academic_series_id=series) then raise exception 'FAIL: partial series'; end if;
  begin perform public.publish_academic_series(series,'55555555-5555-5555-5555-555555555555',r2,t,t+interval '1 hour','Course','Section',2); raise exception 'FAIL: suspended instructor'; exception when check_violation then if sqlerrm<>'INSTRUCTOR_UNAVAILABLE' then raise; end if; end;
  begin perform public.publish_academic_series(series,i,r2,t,t+interval '1 hour','Course','Section',17); raise exception 'FAIL: unbounded recurrence'; exception when check_violation then null; end;
  if public.publish_academic_series(series,i,r2,t,t+interval '1 hour',' Course ',' Section ',2)<>series then raise exception 'FAIL: series ID'; end if;
  if public.publish_academic_series(series,i,r2,t,t+interval '1 hour','Course','Section',2)<>series then raise exception 'FAIL: idempotent replay'; end if;
  begin perform public.publish_academic_series(series,i,r2,t,t+interval '1 hour','Different','Section',2); raise exception 'FAIL: changed replay'; exception when unique_violation then if sqlerrm<>'REQUEST_KEY_CONFLICT' then raise; end if; end;
  begin perform public.publish_academic_series(gen_random_uuid(),i,r1,t,t+interval '1 hour','Course','Section',1); raise exception 'FAIL: instructor overlap across rooms'; exception when exclusion_violation then if sqlerrm<>'INSTRUCTOR_SCHEDULE_CONFLICT' then raise; end if; end;
  -- Adjacent intervals remain valid, and an existing class consumes a normal busy slot.
  perform public.publish_academic_series(gen_random_uuid(),i,r1,t+interval '1 hour',t+interval '2 hours','Adjacent','Section',1);
  if (select count(*) from public.reservations where academic_series_id=series and status='approved')<>2
    or (select count(*) from public.room_busy_slots)<>4
    or (public.operations_snapshot()->>'revision')::bigint<=old_rev then raise exception 'FAIL: schedule projections'; end if;
  if not exists(select 1 from public.reservations where academic_series_id=series and academic_occurrence_no=2 and starts_at=t+interval '168 hours') then raise exception 'FAIL: exact recurrence'; end if;
  -- A future occurrence can be cancelled without deleting its series history.
  perform public.set_reservation_status(id,'cancelled',updated_at) from public.reservations where academic_series_id=series and academic_occurrence_no=2;
  perform public.publish_academic_series(series,i,r2,t,t+interval '1 hour','Course','Section',2);
  if not exists(select 1 from public.reservations where academic_series_id=series and academic_occurrence_no=2 and status='cancelled') then raise exception 'FAIL: replay recreated cancelled class'; end if;
  perform public.publish_academic_series('20000000-0000-4000-8000-000000000002',i,r2,clock_timestamp()+interval '3 seconds',clock_timestamp()+interval '1 hour','Active class','Section',1);
end $$;
select pg_sleep(4);
select set_config('request.jwt.claims','{"sub":"66666666-6666-6666-6666-666666666666","session_id":"66666666-6666-6666-6666-666666666666","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$ begin
  if jsonb_array_length(public.operations_snapshot()->'reservations')<>0 or jsonb_array_length(public.operations_snapshot()->'academic_instructors')<>0 then raise exception 'FAIL: foreign class scope'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"22222222-2222-2222-2222-222222222222","session_id":"22222222-2222-2222-2222-222222222222","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$
declare r public.reservations%rowtype; old_version integer;
begin
  select * into r from public.reservations where academic_series_id='20000000-0000-4000-8000-000000000002';
  select version into old_version from public.room_conditions where room_id=r.room_id;
  if r.id is null or jsonb_array_length(public.operations_snapshot()->'academic_instructors')<>0 then raise exception 'FAIL: instructor scope'; end if;
  begin perform public.confirm_academic_session(r.id,r.updated_at-interval '1 second'); raise exception 'FAIL: stale confirmation'; exception when sqlstate 'PT409' then null; end;
  perform public.confirm_academic_session(r.id,r.updated_at);
  if not exists(select 1 from public.reservations where id=r.id and academic_confirmed_at is not null and status='approved')
    or not exists(select 1 from public.room_conditions where room_id=r.room_id and version=old_version and state='unknown') then raise exception 'FAIL: confirmation changed physical state'; end if;
  select updated_at into r.updated_at from public.reservations where id=r.id;
  begin perform public.confirm_academic_session(r.id,r.updated_at); raise exception 'FAIL: repeated confirmation'; exception when check_violation then null; end;
  begin perform public.propose_room_release(r.id,r.updated_at); raise exception 'FAIL: release before acknowledgment'; exception when check_violation then null; end;
end $$;
select set_config('request.jwt.claims','{"sub":"33333333-3333-3333-3333-333333333333","session_id":"33333333-3333-3333-3333-333333333333","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$
declare t jsonb;
begin
  select item into t from jsonb_array_elements(public.dashboard_snapshot()->'tasks') item where item->>'workflow'='acknowledge';
  if t is null or t ? 'reservation_id' or t ? 'requester_id' then raise exception 'FAIL: acknowledgment task'; end if;
  perform public.acknowledge_class((t->>'id')::uuid,(t->>'updated_at')::timestamptz,
    (select version from public.room_conditions where room_id=(t->>'room_id')::uuid));
  if not exists(select 1 from public.room_conditions where room_id=(t->>'room_id')::uuid and state='occupied')
    or exists(select 1 from jsonb_array_elements(public.dashboard_snapshot()->'tasks') x where x->>'id'=t->>'id') then raise exception 'FAIL: acknowledgment result'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"22222222-2222-2222-2222-222222222222","session_id":"22222222-2222-2222-2222-222222222222","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$
declare r public.reservations%rowtype;
begin
  select * into r from public.reservations where academic_series_id='20000000-0000-4000-8000-000000000002';
  if r.acknowledged_at is null then raise exception 'FAIL: missing acknowledgment'; end if;
  perform public.propose_room_release(r.id,r.updated_at);
  perform set_config('test.class_room',r.room_id::text,true);
end $$;
select set_config('request.jwt.claims','{"sub":"33333333-3333-3333-3333-333333333333","session_id":"33333333-3333-3333-3333-333333333333","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$
declare q record; snap jsonb:=public.operations_snapshot();
begin
  if jsonb_array_length(snap->'reservations')<>0 or jsonb_array_length(snap->'academic_instructors')<>0
    or exists(select 1 from jsonb_array_elements(snap->'tasks') t where t ? 'academic_section' or t ? 'requester_id') then raise exception 'FAIL: Security academic privacy'; end if;
  select id,room_id,updated_at into q from public.room_work_queue where release_requested_at is not null;
  perform public.confirm_room_release(q.id,q.updated_at,(select version from public.room_conditions where room_id=q.room_id));
end $$;
select set_config('request.jwt.claims','{"sub":"11111111-1111-1111-1111-111111111111","session_id":"11111111-1111-1111-1111-111111111111","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$ begin
  if jsonb_array_length(public.operations_snapshot()->'academic_instructors')<>0
    or exists(select 1 from jsonb_array_elements(public.operations_snapshot()->'reservations') r where r->>'academic_series_id' is not null) then raise exception 'FAIL: student schedule privacy'; end if;
end $$;
reset role;
do $$ begin
  if not exists(select 1 from public.reservations where academic_series_id='20000000-0000-4000-8000-000000000002' and status='cancelled' and released_at is not null and academic_confirmed_at is not null)
    or (select count(*) from public.room_busy_slots)<>3 then raise exception 'FAIL: class release lifecycle'; end if;
end $$;
rollback;
\echo 'PASS: academic series permissions, atomic recurrence, conflicts, idempotency, scoped roster, confirmation and release'
