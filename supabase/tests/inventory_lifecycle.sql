-- DISPOSABLE FIXTURE ONLY: lifecycle, roles, historical reservations, audit.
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
insert into public.buildings(id,campus_name,code,name)
values('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','Test campus','INV','Inventory fixture');
insert into public.rooms(id,building_id,code,name,floor,capacity) values
 ('aaaaaaaa-0000-0000-0000-000000000001','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','R1','Room One',1,30),
 ('aaaaaaaa-0000-0000-0000-000000000002','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','R2','Room Two',2,20);
insert into public.reservations(id,room_id,requester_id,starts_at,ends_at,purpose) values
 ('10000000-0000-4000-8000-000000000001','aaaaaaaa-0000-0000-0000-000000000002','11111111-1111-1111-1111-111111111111',now()+interval '1 day',now()+interval '1 day 1 hour','Existing request');

do $$ begin
  if has_table_privilege('authenticated','private.inventory_events','SELECT,INSERT,UPDATE,DELETE')
    or has_table_privilege('authenticated','public.rooms','UPDATE,DELETE')
    or has_column_privilege('authenticated','public.rooms','active','UPDATE')
    or has_column_privilege('authenticated','public.buildings','inventory_version','UPDATE')
    or has_function_privilege('anon','public.edit_room_inventory(uuid,integer,text,text,integer,integer,boolean)','EXECUTE')
    or has_function_privilege('anon','public.edit_building_inventory(uuid,integer,text,text,text)','EXECUTE')
    or has_function_privilege('anon','private.admin_inventory_history()','EXECUTE') then
    raise exception 'FAIL: inventory privileges';
  end if;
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
    begin perform public.edit_room_inventory('aaaaaaaa-0000-0000-0000-000000000001',0,'R1','Unauthorized',1,30,false); raise exception 'FAIL: unauthorized room update'; exception when insufficient_privilege then null; end;
    begin perform public.edit_building_inventory('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',0,'Test','INV','Unauthorized'); raise exception 'FAIL: unauthorized building update'; exception when insufficient_privilege then null; end;
    begin perform private.admin_inventory_history(); raise exception 'FAIL: unauthorized audit read'; exception when insufficient_privilege then null; end;
  end loop;
end $$;

select set_config('request.jwt.claims','{"sub":"44444444-4444-4444-4444-444444444444","session_id":"44444444-4444-4444-4444-444444444444","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$
declare r uuid:='aaaaaaaa-0000-0000-0000-000000000001'; b uuid:='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'; occupied_room uuid:='aaaaaaaa-0000-0000-0000-000000000002'; old_revision bigint:=(public.operations_snapshot()->>'revision')::bigint;
begin
  if public.edit_building_inventory(b,0,' Test campus ','INV','Corrected building')<>1 then raise exception 'FAIL: building version'; end if;
  begin perform public.edit_building_inventory(b,0,'Test campus','INV','Stale edit'); raise exception 'FAIL: stale building edit'; exception when sqlstate 'PT409' then null; end;
  begin perform public.edit_room_inventory(r,0,'R2','Duplicate',1,30,true); raise exception 'FAIL: duplicate room code'; exception when unique_violation then if sqlerrm<>'INVENTORY_CODE_CONFLICT' then raise; end if; end;
  begin perform public.edit_room_inventory(r,0,'R1','Invalid',1,0,true); raise exception 'FAIL: invalid capacity'; exception when check_violation then null; end;
  begin perform public.edit_room_inventory(occupied_room,0,'R2','Room Two',2,20,false); raise exception 'FAIL: deactivated pending room'; exception when check_violation then if sqlerrm<>'ROOM_HAS_RESERVATIONS' then raise; end if; end;
  perform public.set_reservation_status(id,'approved',updated_at) from public.reservations where room_id=occupied_room;
  begin perform public.edit_room_inventory(occupied_room,0,'R2','Room Two',2,20,false); raise exception 'FAIL: deactivated approved room'; exception when check_violation then if sqlerrm<>'ROOM_HAS_RESERVATIONS' then raise; end if; end;
  if public.edit_room_inventory(r,0,'R1A','Corrected room',1,35,true)<>1 then raise exception 'FAIL: room metadata update'; end if;
  if not exists(select 1 from public.rooms where id=r and code='R1A' and capacity=35 and inventory_version=1) then raise exception 'FAIL: metadata missing'; end if;
  begin perform public.edit_room_inventory(r,0,'R1','Stale',1,35,true); raise exception 'FAIL: stale room edit'; exception when sqlstate 'PT409' then null; end;
  if (public.operations_snapshot()->>'revision')::bigint<=old_revision then raise exception 'FAIL: no inventory invalidation'; end if;
end $$;

select set_config('request.jwt.claims','{"sub":"33333333-3333-3333-3333-333333333333","session_id":"33333333-3333-3333-3333-333333333333","aal":"aal2","amr":[{"method":"totp"}]}',true);
select public.change_room_condition('aaaaaaaa-0000-0000-0000-000000000001','occupied',1);
select set_config('request.jwt.claims','{"sub":"44444444-4444-4444-4444-444444444444","session_id":"44444444-4444-4444-4444-444444444444","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$ begin
  begin perform public.edit_room_inventory('aaaaaaaa-0000-0000-0000-000000000001',1,'R1A','Corrected room',1,35,false); raise exception 'FAIL: deactivated occupied room'; exception when check_violation then if sqlerrm<>'ROOM_PHYSICALLY_OCCUPIED' then raise; end if; end;
end $$;
select set_config('request.jwt.claims','{"sub":"33333333-3333-3333-3333-333333333333","session_id":"33333333-3333-3333-3333-333333333333","aal":"aal2","amr":[{"method":"totp"}]}',true);
select public.change_room_condition('aaaaaaaa-0000-0000-0000-000000000001','flag',2,'Water leak');
select set_config('request.jwt.claims','{"sub":"44444444-4444-4444-4444-444444444444","session_id":"44444444-4444-4444-4444-444444444444","aal":"aal2","amr":[{"method":"totp"}]}',true);
select public.edit_room_inventory('aaaaaaaa-0000-0000-0000-000000000001',1,'R1A','Corrected room',1,35,false);
do $$ begin
  if not exists(select 1 from public.rooms where id='aaaaaaaa-0000-0000-0000-000000000001' and not active and inventory_version=2) then raise exception 'FAIL: admin cannot inspect inactive room'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"11111111-1111-1111-1111-111111111111","session_id":"11111111-1111-1111-1111-111111111111","aal":"aal2","amr":[{"method":"totp"}]}',true);
do $$
declare snap jsonb:=public.operations_snapshot();
begin
  if jsonb_array_length(snap->'rooms')<>1 or jsonb_array_length(snap->'conditions')<>1 or jsonb_array_length(snap->'inventory_history')<>0 then raise exception 'FAIL: owner sees inactive records or admin history'; end if;
  begin perform public.submit_room_request('aaaaaaaa-0000-0000-0000-000000000001',gen_random_uuid(),now()+interval '2 days',now()+interval '2 days 1 hour','Course','Inactive room'); raise exception 'FAIL: submitted inactive room'; exception when check_violation or insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claims','{"sub":"44444444-4444-4444-4444-444444444444","session_id":"44444444-4444-4444-4444-444444444444","aal":"aal2","amr":[{"method":"totp"}]}',true);
select public.edit_room_inventory('aaaaaaaa-0000-0000-0000-000000000001',2,'R1A','Corrected room',1,35,true);
do $$ begin
  if not exists(select 1 from public.room_conditions where room_id='aaaaaaaa-0000-0000-0000-000000000001' and state='restricted' and version=5 and restriction_reason='Water leak') then raise exception 'FAIL: reactivation cleared restriction'; end if;
end $$;
select public.change_room_condition('aaaaaaaa-0000-0000-0000-000000000001','clear',5);
do $$
declare h jsonb:=public.operations_snapshot()->'inventory_history';
begin
  if jsonb_array_length(h)<>6 or not exists(select 1 from jsonb_array_elements(h) e where e->>'action'='flag' and e->>'reason'='Water leak')
    or not exists(select 1 from jsonb_array_elements(h) e where e->>'action'='room_reactivate')
    or exists(select 1 from jsonb_array_elements(h) e where e ? 'actor_id' or e ? 'before_data' or e ? 'after_data') then raise exception 'FAIL: admin maintenance history scope'; end if;
  if not exists(select 1 from public.room_conditions where room_id='aaaaaaaa-0000-0000-0000-000000000001' and state='unknown' and version=6 and observed_at is null) then raise exception 'FAIL: clearance did not reset observation'; end if;
end $$;
reset role;
do $$ begin
  if (select count(*) from private.inventory_events)<>4
    or not exists(select 1 from private.inventory_events where action='room_edit' and actor_id='44444444-4444-4444-4444-444444444444' and before_data->>'code'='R1' and after_data->>'code'='R1A')
    or (select count(*) from public.room_busy_slots)<>1 then raise exception 'FAIL: private audit attribution or existing reservation preservation'; end if;
end $$;
rollback;
\echo 'PASS: inventory roles, versions, booking protection, deactivation, reactivation, safety and redacted maintenance history'
