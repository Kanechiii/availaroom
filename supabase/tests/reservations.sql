-- DISPOSABLE TEST FIXTURE ONLY. Never run on a hosted project.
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
 ('55555555-5555-5555-5555-555555555555','student','suspended');
insert into public.buildings(id,campus_name,code,name,active) values
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','Fixture campus','A','Test building',true),
 ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','Fixture campus','B','Closed building',false);
insert into public.rooms(id,building_id,code,name,floor,active) values
 ('aaaaaaaa-0000-0000-0000-000000000001','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','A1','Test room',1,true),
 ('aaaaaaaa-0000-0000-0000-000000000002','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','A2','Inactive room',1,false),
 ('bbbbbbbb-0000-0000-0000-000000000001','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','B1','Closed building room',1,true);

set local role authenticated;
do $$
declare member_id uuid;
begin
  foreach member_id in array array[
    '11111111-1111-1111-1111-111111111111'::uuid,
    '22222222-2222-2222-2222-222222222222'::uuid,
    '33333333-3333-3333-3333-333333333333'::uuid,
    '44444444-4444-4444-4444-444444444444'::uuid
  ] loop
    perform set_config('request.jwt.claims',jsonb_build_object('sub',member_id,'session_id',member_id,'aal','aal1','amr',jsonb_build_array(jsonb_build_object('method','oauth')))::text,true);
    if (select count(*) from public.memberships)<>1 then raise exception 'FAIL: own membership unavailable for onboarding'; end if;
    if private.has_verified_totp_session() or exists(select 1 from public.buildings) or exists(select 1 from public.rooms)
       or exists(select 1 from public.reservations) or exists(select room_id from public.room_busy_slots) then
      raise exception 'FAIL: role has campus access at AAL1';
    end if;
    begin
      insert into public.reservations(room_id,starts_at,ends_at,purpose)
      values ('aaaaaaaa-0000-0000-0000-000000000001',now()+interval '1 day',now()+interval '1 day 1 hour','MFA bypass');
      raise exception 'FAIL: created request without MFA';
    exception when insufficient_privilege or check_violation then null;
    end;
  end loop;
end $$;

-- Reject non-TOTP AAL2, nested user metadata, malformed and missing AMR.
do $$
declare claims jsonb;
begin
  foreach claims in array array[
    '{"aal":"aal2","amr":[{"method":"webauthn"}]}'::jsonb,
    '{"aal":"aal2","user_metadata":{"amr":[{"method":"totp"}],"aal":"aal2"}}'::jsonb,
    '{"aal":"aal2","amr":{"method":"totp"}}'::jsonb,
    '{"aal":"aal2"}'::jsonb,
    '{"aal":"aal1","amr":[{"method":"totp"}]}'::jsonb
  ] loop
    perform set_config('request.jwt.claims',(claims||'{"sub":"44444444-4444-4444-4444-444444444444","session_id":"44444444-4444-4444-4444-444444444444"}'::jsonb)::text,true);
    if private.has_verified_totp_session() or exists(select 1 from public.rooms) then
      raise exception 'FAIL: malformed or non-TOTP assurance admitted';
    end if;
  end loop;
end $$;

select set_config('request.jwt.claims','{"sub":"11111111-1111-1111-1111-111111111111","session_id":"11111111-1111-1111-1111-111111111111","aal":"aal2","amr":[{"method":"totp","timestamp":1},{"method":"oauth","timestamp":1}]}',true);
do $$ begin
  if not private.has_verified_totp_session() then raise exception 'FAIL: verified student denied'; end if;
  if (select count(*) from public.buildings)<>1 or (select count(*) from public.rooms)<>1 then raise exception 'FAIL: inactive inventory visibility'; end if;
end $$;
prepare submit_request(uuid,uuid,timestamptz,timestamptz,text) as
  insert into public.reservations(room_id,request_key,starts_at,ends_at,purpose) values($1,$2,$3,$4,$5);
execute submit_request('aaaaaaaa-0000-0000-0000-000000000001','10000000-0000-4000-8000-000000000001',now()+interval '1 day',now()+interval '1 day 2 hours',$literal$'; DROP TABLE public.memberships; --$literal$);
execute submit_request('aaaaaaaa-0000-0000-0000-000000000001','10000000-0000-4000-8000-000000000002',now()+interval '1 day 2 hours',now()+interval '1 day 3 hours','Back-to-back request');
deallocate submit_request;
do $$ begin
  if (select count(*) from public.reservations)<>2 then raise exception 'FAIL: student own requests missing'; end if;
  if (select purpose from public.reservations where request_key='10000000-0000-4000-8000-000000000001') is distinct from $literal$'; DROP TABLE public.memberships; --$literal$ then raise exception 'FAIL: bound input changed'; end if;
  begin
    update public.reservations set status='approved';
    raise exception 'FAIL: student self-approved';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.reservations set purpose='changed';
    raise exception 'FAIL: immutable request changed';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.reservations(room_id,request_key,starts_at,ends_at,purpose)
    values('aaaaaaaa-0000-0000-0000-000000000001','10000000-0000-4000-8000-000000000001',now()+interval '1 day',now()+interval '1 day 1 hour','Duplicate');
    raise exception 'FAIL: duplicate request key';
  exception when unique_violation then null;
  end;
  begin
    insert into public.reservations(room_id,starts_at,ends_at,purpose)
    values('aaaaaaaa-0000-0000-0000-000000000002',now()+interval '1 day',now()+interval '1 day 1 hour','Inactive room');
    raise exception 'FAIL: request for inactive room accepted';
  exception when insufficient_privilege or check_violation then null;
  end;
  begin
    insert into public.reservations(room_id,starts_at,ends_at,purpose)
    values('aaaaaaaa-0000-0000-0000-000000000001',now()+interval '1 day 1 hour',now()+interval '1 day','Invalid interval');
    raise exception 'FAIL: reversed interval accepted';
  exception when check_violation then null;
  end;
end $$;

select set_config('request.jwt.claims','{"sub":"22222222-2222-2222-2222-222222222222","session_id":"22222222-2222-2222-2222-222222222222","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$ begin
  if exists(select 1 from public.reservations) then raise exception 'FAIL: instructor read student requests'; end if;
end $$;
insert into public.reservations(room_id,request_key,starts_at,ends_at,purpose)
values('aaaaaaaa-0000-0000-0000-000000000001','20000000-0000-4000-8000-000000000001',now()+interval '1 day 1 hour',now()+interval '1 day 2 hours','Overlapping pending request');

select set_config('request.jwt.claims','{"sub":"44444444-4444-4444-4444-444444444444","session_id":"44444444-4444-4444-4444-444444444444","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$
declare affected integer;
begin
  if (select count(*) from public.reservations)<>3 then raise exception 'FAIL: verified administrator cannot review'; end if;
  perform public.set_reservation_status(id,'approved',updated_at) from public.reservations where request_key='10000000-0000-4000-8000-000000000001';
  get diagnostics affected=row_count;
  if affected<>1 then raise exception 'FAIL: administrator approval did not update'; end if;
  begin
    perform public.set_reservation_status(id,'approved',updated_at) from public.reservations where request_key='20000000-0000-4000-8000-000000000001';
    raise exception 'FAIL: overlapping approval accepted';
  exception when exclusion_violation then null;
  end;
  perform public.set_reservation_status(id,'approved',updated_at) from public.reservations where request_key='10000000-0000-4000-8000-000000000002';
  if (select count(room_id) from public.room_busy_slots)<>2 then raise exception 'FAIL: approved slots missing/back-to-back denied'; end if;
end $$;

select set_config('request.jwt.claims','{"sub":"33333333-3333-3333-3333-333333333333","session_id":"33333333-3333-3333-3333-333333333333","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$ begin
  if (select count(room_id) from public.room_busy_slots)<>2 or exists(select 1 from public.reservations) then raise exception 'FAIL: security scope incorrect'; end if;
  begin
    perform reservation_id from public.room_busy_slots;
    raise exception 'FAIL: internal reservation ID exposed';
  exception when insufficient_privilege then null;
  end;
  begin
    perform * from private.reservation_events;
    raise exception 'FAIL: private event history exposed';
  exception when insufficient_privilege then null;
  end;
end $$;
select set_config('request.jwt.claims','{"sub":"33333333-3333-3333-3333-333333333333","session_id":"33333333-3333-3333-3333-333333333333","aal":"aal1","amr":[{"method":"oauth"}]}',true);
do $$ begin
  if exists(select room_id from public.room_busy_slots) then raise exception 'FAIL: AAL1 reads existing occupancy'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"44444444-4444-4444-4444-444444444444","session_id":"44444444-4444-4444-4444-444444444444","aal":"aal2","amr":[{"method":"webauthn"}]}',true);
do $$
declare affected integer;
begin
  begin
    update public.reservations set status='cancelled';
    raise exception 'FAIL: unversioned status write';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.set_reservation_status('00000000-0000-0000-0000-000000000001','cancelled',now());
    raise exception 'FAIL: unauthorized status RPC';
  exception when insufficient_privilege then null;
  end;
  if exists(select 1 from public.reservations) then raise exception 'FAIL: non-TOTP administrator reviewed bookings'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"11111111-1111-1111-1111-111111111111","session_id":"11111111-1111-1111-1111-111111111111","aal":"aal1","amr":[{"method":"password"}]}',true);
do $$
declare affected integer;
begin
  begin
    update public.reservations set status='cancelled';
    raise exception 'FAIL: unversioned status write';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.set_reservation_status('00000000-0000-0000-0000-000000000001','cancelled',now());
    raise exception 'FAIL: unauthorized status RPC';
  exception when insufficient_privilege then null;
  end;
  if exists(select 1 from public.reservations) then raise exception 'FAIL: AAL1 owner accessed existing bookings'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"11111111-1111-1111-1111-111111111111","session_id":"11111111-1111-1111-1111-111111111111","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$
declare affected integer;
begin
  perform public.set_reservation_status(id,'cancelled',updated_at) from public.reservations where request_key='10000000-0000-4000-8000-000000000001';
  get diagnostics affected=row_count;
  if affected<>1 or (select count(room_id) from public.room_busy_slots)<>1 then raise exception 'FAIL: owner cancellation did not free slot'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"44444444-4444-4444-4444-444444444444","session_id":"44444444-4444-4444-4444-444444444444","aal":"aal2","amr":[{"method":"totp"}]}',true);
select public.set_reservation_status(id,'approved',updated_at) from public.reservations where request_key='20000000-0000-4000-8000-000000000001';
do $$ begin
  if (select count(room_id) from public.room_busy_slots)<>2 then raise exception 'FAIL: released interval not reusable'; end if;
end $$;

do $$
declare member_id uuid;
begin
  foreach member_id in array array['55555555-5555-5555-5555-555555555555'::uuid,'66666666-6666-6666-6666-666666666666'::uuid] loop
    perform set_config('request.jwt.claims',jsonb_build_object('sub',member_id,'session_id',member_id,'aal','aal2','amr',jsonb_build_array(jsonb_build_object('method','totp')))::text,true);
    if exists(select 1 from public.rooms) or exists(select 1 from public.reservations) or exists(select room_id from public.room_busy_slots) then raise exception 'FAIL: MFA alone bypassed membership'; end if;
  end loop;
end $$;
reset role;
set local role anon;
select set_config('request.jwt.claims','{}',true);
do $$ begin
  begin
    perform * from public.rooms;
    raise exception 'FAIL: anonymous room access';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
do $$ begin
  if (select count(*) from private.reservation_events)<>7 then raise exception 'FAIL: lifecycle history inconsistent'; end if;
  if (select count(*) from public.room_busy_slots)<>2 then raise exception 'FAIL: occupancy projection inconsistent'; end if;
end $$;
rollback;
\echo 'PASS: operational MFA, role isolation, booking conflicts, request integrity, availability and lifecycle tests'
