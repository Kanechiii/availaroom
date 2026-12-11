-- Disposable database only. No real incident or account data.
\set ON_ERROR_STOP on
begin;
insert into auth.users(id,email) values
 ('11111111-1111-1111-1111-111111111111','student@example.invalid'),
 ('22222222-2222-2222-2222-222222222222','instructor@example.invalid'),
 ('33333333-3333-3333-3333-333333333333','security@example.invalid'),
 ('44444444-4444-4444-4444-444444444444','admin@example.invalid'),
 ('55555555-5555-5555-5555-555555555555','suspended@example.invalid');
insert into public.memberships(user_id,role,status) values
 ('11111111-1111-1111-1111-111111111111','student','active'),
 ('22222222-2222-2222-2222-222222222222','instructor','active'),
 ('33333333-3333-3333-3333-333333333333','security','active'),
 ('44444444-4444-4444-4444-444444444444','admin','active'),
 ('55555555-5555-5555-5555-555555555555','admin','suspended');
insert into public.buildings(id,campus_name,code,name) values
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','Test campus','REL','Relocation fixture'),
 ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','Other campus','OTH','Other fixture');
insert into public.rooms(id,building_id,code,name,floor,capacity) values
 ('aaaaaaaa-0000-0000-0000-000000000001','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','R1','Source',1,30),
 ('aaaaaaaa-0000-0000-0000-000000000002','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','R2','Destination',1,40),
 ('aaaaaaaa-0000-0000-0000-000000000003','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','R3','Too small',1,20),
 ('aaaaaaaa-0000-0000-0000-000000000004','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','R4','Other campus',1,40),
 ('aaaaaaaa-0000-0000-0000-000000000005','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','R5','Second destination',1,40);
insert into public.reservations(id,room_id,requester_id,request_key,starts_at,ends_at,course,purpose) values
 ('10000000-0000-4000-8000-000000000001','aaaaaaaa-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111','20000000-0000-4000-8000-000000000001',now()+interval '1 day',now()+interval '1 day 1 hour','Course','Booking'),
 ('10000000-0000-4000-8000-000000000002','aaaaaaaa-0000-0000-0000-000000000002','11111111-1111-1111-1111-111111111111','20000000-0000-4000-8000-000000000002',now()+interval '1 day',now()+interval '1 day 1 hour','Course','Competing booking');
do $$ begin
  if has_table_privilege('authenticated','private.room_relocations','SELECT,INSERT,UPDATE,DELETE')
     or has_column_privilege('authenticated','public.reservations','room_id','UPDATE')
     or has_column_privilege('authenticated','public.reservations','original_room_id','INSERT')
     or has_column_privilege('authenticated','public.reservations','room_assigned_from','UPDATE')
     or has_function_privilege('anon','public.propose_room_relocation(uuid,uuid,timestamptz,uuid,boolean)','EXECUTE')
     or has_function_privilege('anon','public.confirm_room_relocation(uuid,integer,integer,boolean,boolean)','EXECUTE')
     or has_function_privilege('anon','public.withdraw_room_relocation(uuid)','EXECUTE') then
    raise exception 'FAIL: relocation grants';
  end if;
end $$;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"44444444-4444-4444-4444-444444444444","session_id":"44444444-4444-4444-4444-444444444444","aal":"aal2","amr":[{"method":"totp"}]}',true);
select public.set_reservation_status(id,'approved',updated_at) from public.reservations where id='10000000-0000-4000-8000-000000000001';
-- Publish a scheduled class while source is still safe. It will start naturally.
select public.publish_academic_series('30000000-0000-4000-8000-000000000001','22222222-2222-2222-2222-222222222222','aaaaaaaa-0000-0000-0000-000000000001',now()+interval '4 seconds',now()+interval '1 hour','Active course','Section',1);
select set_config('request.jwt.claims','{"sub":"33333333-3333-3333-3333-333333333333","session_id":"33333333-3333-3333-3333-333333333333","aal":"aal2","amr":[{"method":"totp"}]}',true);
select public.change_room_condition('aaaaaaaa-0000-0000-0000-000000000001','flag',0,'Water leak');
do $$ begin
  begin perform public.propose_room_relocation(gen_random_uuid(),gen_random_uuid(),now(),gen_random_uuid(),true); raise exception 'FAIL: security proposed'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claims','{"sub":"44444444-4444-4444-4444-444444444444","session_id":"44444444-4444-4444-4444-444444444444","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$
declare r public.reservations%rowtype; p uuid:='40000000-0000-4000-8000-000000000001'; dest uuid:='aaaaaaaa-0000-0000-0000-000000000002';
begin
  select * into r from public.reservations where id='10000000-0000-4000-8000-000000000001';
  begin perform public.propose_room_relocation(p,r.id,r.updated_at,dest,false); raise exception 'FAIL: unverified proposal'; exception when check_violation then null; end;
  begin perform public.propose_room_relocation(p,r.id,r.updated_at,'aaaaaaaa-0000-0000-0000-000000000003',true); raise exception 'FAIL: undersized room'; exception when check_violation then if sqlerrm<>'RELOCATION_DESTINATION_UNSUITABLE' then raise; end if; end;
  begin perform public.propose_room_relocation(p,r.id,r.updated_at,'aaaaaaaa-0000-0000-0000-000000000004',true); raise exception 'FAIL: other campus'; exception when check_violation then null; end;
  begin perform public.propose_room_relocation(p,r.id,r.updated_at-interval '1 second',dest,true); raise exception 'FAIL: stale proposal'; exception when sqlstate 'PT409' then null; end;
  if public.propose_room_relocation(p,r.id,r.updated_at,dest,true)<>p or public.propose_room_relocation(p,r.id,r.updated_at,dest,true)<>p then raise exception 'FAIL: idempotent proposal'; end if;
  begin perform public.propose_room_relocation(gen_random_uuid(),r.id,r.updated_at,dest,true); raise exception 'FAIL: duplicate pending proposal'; exception when check_violation then null; end;
  begin perform public.confirm_room_relocation(p,1,0,true,false); raise exception 'FAIL: admin confirmed'; exception when insufficient_privilege then null; end;
  if not exists(select 1 from public.reservations where id=r.id and room_id=r.room_id and updated_at=r.updated_at) then raise exception 'FAIL: proposal moved booking'; end if;
  perform public.set_reservation_status(id,'approved',updated_at) from public.reservations where id='10000000-0000-4000-8000-000000000002';
end $$;
select set_config('request.jwt.claims','{"sub":"33333333-3333-3333-3333-333333333333","session_id":"33333333-3333-3333-3333-333333333333","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$
declare h jsonb:=public.operations_snapshot()->'relocations';
begin
  if jsonb_array_length(h)<>1 or exists(select 1 from jsonb_array_elements(h) x where x->>'reservation_id' is not null or x ? 'proposed_by' or x ? 'decided_by') then raise exception 'FAIL: Security scope'; end if;
  begin perform public.confirm_room_relocation('40000000-0000-4000-8000-000000000001',1,0,true,false); raise exception 'FAIL: conflicting destination'; exception when exclusion_violation then null; end;
end $$;
select set_config('request.jwt.claims','{"sub":"22222222-2222-2222-2222-222222222222","session_id":"22222222-2222-2222-2222-222222222222","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$ begin
  if jsonb_array_length(public.operations_snapshot()->'relocations')<>0 then raise exception 'FAIL: foreign proposal visible'; end if;
  begin perform public.confirm_room_relocation('40000000-0000-4000-8000-000000000001',1,0,true,true); raise exception 'FAIL: instructor confirmed'; exception when insufficient_privilege then null; end;
  begin perform public.withdraw_room_relocation('40000000-0000-4000-8000-000000000001'); raise exception 'FAIL: instructor withdrew'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claims','{"sub":"11111111-1111-1111-1111-111111111111","session_id":"11111111-1111-1111-1111-111111111111","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$ begin
  if jsonb_array_length(public.operations_snapshot()->'relocations')<>1 then raise exception 'FAIL: owner cannot see pending proposal'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"44444444-4444-4444-4444-444444444444","session_id":"44444444-4444-4444-4444-444444444444","aal":"aal2","amr":[{"method":"totp"}]}',true);
select public.withdraw_room_relocation('40000000-0000-4000-8000-000000000001');
select public.propose_room_relocation('40000000-0000-4000-8000-000000000002',id,updated_at,'aaaaaaaa-0000-0000-0000-000000000005',true) from public.reservations where id='10000000-0000-4000-8000-000000000001';
select public.propose_room_relocation('40000000-0000-4000-8000-000000000003',id,updated_at,'aaaaaaaa-0000-0000-0000-000000000002',true) from public.reservations where academic_series_id='30000000-0000-4000-8000-000000000001';
select pg_sleep(5);
select set_config('request.jwt.claims','{"sub":"33333333-3333-3333-3333-333333333333","session_id":"33333333-3333-3333-3333-333333333333","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$ begin
  begin perform public.confirm_room_relocation('40000000-0000-4000-8000-000000000002',0,0,true,false); raise exception 'FAIL: stale source'; exception when sqlstate 'PT409' then null; end;
  perform public.confirm_room_relocation('40000000-0000-4000-8000-000000000002',1,0,true,false);
  begin perform public.confirm_room_relocation('40000000-0000-4000-8000-000000000003',1,0,true,true); raise exception 'FAIL: active destination unverified'; exception when check_violation then if sqlerrm<>'RELOCATION_ACTIVE_VERIFICATION_REQUIRED' then raise; end if; end;
  perform public.change_room_condition('aaaaaaaa-0000-0000-0000-000000000002','vacant',0);
  begin perform public.confirm_room_relocation('40000000-0000-4000-8000-000000000003',1,1,true,false); raise exception 'FAIL: active source not cleared'; exception when check_violation then null; end;
  perform public.confirm_room_relocation('40000000-0000-4000-8000-000000000003',1,1,true,true);
end $$;
select set_config('request.jwt.claims','{"sub":"11111111-1111-1111-1111-111111111111","session_id":"11111111-1111-1111-1111-111111111111","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$
declare r public.reservations%rowtype;
begin
  select * into r from public.reservations where id='10000000-0000-4000-8000-000000000001';
  if r.room_id<>'aaaaaaaa-0000-0000-0000-000000000005' or r.original_room_id<>'aaaaaaaa-0000-0000-0000-000000000001' or r.room_assigned_from<>r.starts_at or r.status<>'approved' then raise exception 'FAIL: future move'; end if;
  if public.submit_room_request(r.original_room_id,r.request_key,r.starts_at,r.ends_at,r.course,r.purpose)<>r.id then raise exception 'FAIL: original idempotent request'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"22222222-2222-2222-2222-222222222222","session_id":"22222222-2222-2222-2222-222222222222","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$
declare r public.reservations%rowtype;
begin
  select * into r from public.reservations where academic_series_id='30000000-0000-4000-8000-000000000001';
  if r.room_id<>'aaaaaaaa-0000-0000-0000-000000000002' or r.room_assigned_from<=r.starts_at or r.academic_section<>'Section' or r.status<>'approved' then raise exception 'FAIL: active academic move'; end if;
  perform public.confirm_academic_session(r.id,r.updated_at);
end $$;
select set_config('request.jwt.claims','{"sub":"44444444-4444-4444-4444-444444444444","session_id":"44444444-4444-4444-4444-444444444444","aal":"aal2","amr":[{"method":"totp"}]}',true);
select public.publish_academic_series('30000000-0000-4000-8000-000000000001','22222222-2222-2222-2222-222222222222','aaaaaaaa-0000-0000-0000-000000000001',now()+interval '4 seconds',now()+interval '1 hour','Active course','Section',1);
reset role;
do $$ begin
  if (select count(*) from private.room_relocations where status='completed' and decided_by='33333333-3333-3333-3333-333333333333')<>2
    or (select count(*) from private.room_relocations where status='withdrawn')<>1
    or (select count(*) from public.room_busy_slots)<>3
    or exists(select 1 from public.room_busy_slots where room_id='aaaaaaaa-0000-0000-0000-000000000001')
    or exists(select 1 from public.reservations r join public.room_busy_slots b on b.reservation_id=r.id where r.room_id<>b.room_id or coalesce(r.room_assigned_from,r.starts_at)<>b.starts_at)
    or exists(select 1 from public.reservations r join public.room_work_queue q on q.reservation_id=r.id where r.room_id<>q.room_id)
    or not exists(select 1 from public.room_conditions where room_id='aaaaaaaa-0000-0000-0000-000000000001' and state='restricted' and version=1)
    or not exists(select 1 from public.room_conditions where room_id='aaaaaaaa-0000-0000-0000-000000000002' and state='vacant' and version=1) then raise exception 'FAIL: relocation history or projections'; end if;
end $$;
rollback;
\echo 'PASS: relocation authorization, scoped history, conflict rollback, original request replay, active verification and academic identity'
