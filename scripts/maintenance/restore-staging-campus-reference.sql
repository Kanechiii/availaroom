-- One-time, owner-authorized staging inventory restoration.
-- Target: rtljrgqwszfaoooawtld ONLY. Never execute in production or automatically.
-- Source: reference/campus-reference.json. A changed baseline must abort, not overwrite.
-- No Auth impersonation, credential changes, schema changes, or hard deletes.
-- Privileged maintenance connection has no auth.uid(); audit actor is deliberately NULL.
do $campus_reference$
declare
  b record;
  r record;
  old_building public.buildings%rowtype;
  new_building public.buildings%rowtype;
  old_room public.rooms%rowtype;
  new_room public.rooms%rowtype;
  target_building uuid;
  changed integer;
begin
  perform set_config('lock_timeout','5000',true);
  if current_user<>'postgres' or auth.uid() is not null then
    raise exception 'Use only the reviewed staging database maintenance connection';
  end if;
  lock table public.buildings,public.rooms,public.reservations in share row exclusive mode;
  if (select count(*) from public.buildings)<>2
    or (select count(*) from public.rooms)<>2
    or (select count(*) from public.reservations)<>1
    or not exists(select 1 from public.buildings where id='9cbd9006-dd47-4bf0-ba61-736f139797fb' and code='IK' and name='Bautista Building' and campus_name='San Bartolome Campus' and active and inventory_version=0 and map_verified_at is null)
    or not exists(select 1 from public.rooms where id='ab68a208-b434-4eb0-8a91-2ae7fd5ebe1f' and building_id='9cbd9006-dd47-4bf0-ba61-736f139797fb' and code='IK604' and name='Digital Laboratory' and floor=6 and capacity=50 and active and inventory_version=0)
    or not exists(select 1 from public.buildings where id='2598c7b3-dd92-46ac-a768-b780f9851e3a' and code='TEST-A' and campus_name='Fictional Staging Campus' and name='Staging Building A' and active and inventory_version=0)
    or not exists(select 1 from public.rooms where id='d501da0e-8b7f-4863-94cb-8b6a5521feeb' and building_id='2598c7b3-dd92-46ac-a768-b780f9851e3a' and code='TEST-102' and name='Fictional Test Classroom' and floor=1 and active and inventory_version=0)
    or not exists(select 1 from public.room_conditions where room_id='d501da0e-8b7f-4863-94cb-8b6a5521feeb' and state='unknown' and version=0)
    or not exists(select 1 from public.reservations where id='7add05e8-82d2-498e-9226-f5fab58f98b0' and room_id='d501da0e-8b7f-4863-94cb-8b6a5521feeb' and purpose='Round 1 staging test — initial reservation' and course='' and status='approved' and starts_at>clock_timestamp() and academic_series_id is null and release_requested_at is null and updated_at='2026-12-10 08:09:20.259103+00'::timestamptz)
  then raise exception 'Staging inventory or test reservation baseline changed; review before proceeding'; end if;
  -- Preserve test reservation and audit history; normal triggers free its slot.
  update public.reservations set status='cancelled' where id='7add05e8-82d2-498e-9226-f5fab58f98b0' and status='approved' and starts_at>clock_timestamp();
  get diagnostics changed=row_count;
  if changed<>1 then raise exception 'Expected exactly one future synthetic booking cancellation'; end if;
  select * into strict old_room from public.rooms where id='d501da0e-8b7f-4863-94cb-8b6a5521feeb';
  update public.rooms set active=false where id=old_room.id returning * into strict new_room;
  insert into private.inventory_events(building_id,room_id,actor_id,action,before_data,after_data)
    values(old_room.building_id,old_room.id,null,'room_deactivate',to_jsonb(old_room),to_jsonb(new_room)||jsonb_build_object('maintenance_source','Owner-authorized retirement of synthetic staging fixture'));
  select * into strict old_building from public.buildings where id='2598c7b3-dd92-46ac-a768-b780f9851e3a';
  update public.buildings set active=false where id=old_building.id returning * into strict new_building;
  insert into private.inventory_events(building_id,actor_id,action,before_data,after_data)
    values(old_building.id,null,'building_edit',to_jsonb(old_building),to_jsonb(new_building)||jsonb_build_object('maintenance_source','Owner-authorized retirement of synthetic staging fixture'));
  -- Retire the superseded digital laboratory. Preserve its identity and history.
  if exists(select 1 from public.reservations where room_id='ab68a208-b434-4eb0-8a91-2ae7fd5ebe1f')
    or not exists(select 1 from public.room_conditions where room_id='ab68a208-b434-4eb0-8a91-2ae7fd5ebe1f' and state='unknown' and version=0)
    then raise exception 'IK604 baseline changed; review before retiring'; end if;
  select * into strict old_room from public.rooms where id='ab68a208-b434-4eb0-8a91-2ae7fd5ebe1f';
  update public.rooms set active=false where id=old_room.id returning * into strict new_room;
  insert into private.inventory_events(building_id,room_id,actor_id,action,before_data,after_data)
    values(old_room.building_id,old_room.id,null,'room_deactivate',to_jsonb(old_room),to_jsonb(new_room)||jsonb_build_object('maintenance_source','Owner-directed replacement with legacy LAB 604'));
  -- Use exactly the aerial reference and original roof anchors supplied by the owner.
  for b in select * from (values
      ('NAB','New Academic Building',35::double precision,21.5::double precision),
      ('IC','Belmonte Hall',58.5::double precision,24.5::double precision),
      ('BAT','Bautista Building',26.5::double precision,45.5::double precision),
      ('ADM','Administration Building',72.5::double precision,50.5::double precision)
  ) as v(code,name,x,y)
  loop
    if b.code='BAT' then
      select * into strict old_building from public.buildings where id='9cbd9006-dd47-4bf0-ba61-736f139797fb';
      update public.buildings set code=b.code where id=old_building.id returning * into strict new_building;
      insert into private.inventory_events(building_id,actor_id,action,before_data,after_data)
        values(old_building.id,null,'building_edit',to_jsonb(old_building),to_jsonb(new_building)||jsonb_build_object('maintenance_source','Reconcile legacy campus building code; preserve room identity'));
    else
      insert into public.buildings(campus_name,code,name) values('San Bartolome Campus',b.code,b.name) returning * into strict new_building;
    end if;
    old_building:=new_building;
    update public.buildings set map_x=b.x,map_y=b.y,map_reference='qcu-san-bartolome-aerial-v1',map_verified_at=clock_timestamp() where id=old_building.id returning * into strict new_building;
    insert into private.inventory_events(building_id,actor_id,action,before_data,after_data)
      values(new_building.id,null,'building_map_pin',to_jsonb(old_building),to_jsonb(new_building)||jsonb_build_object('maintenance_source','Owner-designated AvailaRoom ZIP aerial asset d9b8c2132aa2c89739ae20cbf09dad4410b486eea831e7f9031105f222241b0e'));
  end loop;
  -- Codes, names and floor numbers come from the designated ZIP, not simulated occupancy or reservations.
  -- Unknown and synthetic seating capacities stay NULL. Retired IK604 is not bookable.
  for r in select * from (values
      ('NAB','IL301A','Lecture Room',3::smallint),
      ('NAB','IL302A','Computer Laboratory',3::smallint),
      ('NAB','IL303A','Lecture Room',3::smallint),
      ('NAB','IL304A','Lecture Room',3::smallint),
      ('NAB','IL305A','Computer Laboratory',3::smallint),
      ('NAB','IL306A','Lecture Room',3::smallint),
      ('NAB','IL401A','Lecture Room',4::smallint),
      ('NAB','IL402A','Computer Lab',4::smallint),
      ('NAB','IL403A','Lecture Room',4::smallint),
      ('NAB','IL404A','Lecture Room',4::smallint),
      ('NAB','IL405A','Computer Lab',4::smallint),
      ('NAB','IL406A','Lecture Room',4::smallint),
      ('NAB','IL501A','Lecture Room',5::smallint),
      ('NAB','IL502A','Computer Laboratory',5::smallint),
      ('NAB','IL503A','Lecture Room',5::smallint),
      ('NAB','IL504A','Lecture Room',5::smallint),
      ('NAB','IL505A','Computer Laboratory',5::smallint),
      ('NAB','IL506A','Lecture Room',5::smallint),
      ('NAB','IL507A','Lecture Room',5::smallint),
      ('NAB','IL601A','Lecture Room',6::smallint),
      ('NAB','IL602A','Computer Laboratory',6::smallint),
      ('NAB','IL603A','Lecture Room',6::smallint),
      ('NAB','IL604A','Lecture Room',6::smallint),
      ('NAB','IL605A','Computer Laboratory',6::smallint),
      ('NAB','IL606A','Lecture Room',6::smallint),
      ('NAB','IL607A','Lecture Room',6::smallint),
      ('NAB','IL701A','Lecture Room',7::smallint),
      ('NAB','IL702A','Computer Laboratory',7::smallint),
      ('NAB','IL703A','Lecture Room',7::smallint),
      ('NAB','IL704A','Lecture Room',7::smallint),
      ('IC','IC 102','Lecture Room',1::smallint),
      ('IC','IC 103','Computer Laboratory',1::smallint),
      ('IC','IC 201','Lecture Room',2::smallint),
      ('IC','IC 202','Computer Laboratory',2::smallint),
      ('IC','IC 203','Lecture Room',2::smallint),
      ('IC','IC 204','Computer Laboratory',2::smallint),
      ('IC','IC 301','Room',3::smallint),
      ('IC','IC 302','Computer Laboratory',3::smallint),
      ('IC','IC 303','Lecture Room',3::smallint),
      ('IC','IC 304','Computer Laboratory',3::smallint),
      ('IC','IC 401','Lecture Room',4::smallint),
      ('IC','IC 402','Computer Laboratory',4::smallint),
      ('IC','IC 403','Lecture Room',4::smallint),
      ('IC','IC 404','Computer Laboratory',4::smallint),
      ('IC','IC 501','Lecture Room',5::smallint),
      ('IC','IC 502','Computer Laboratory',5::smallint),
      ('IC','IC 503','Lecture Room',5::smallint),
      ('IC','IC 504','Computer Laboratory',5::smallint),
      ('IC','IC 601','Lecture Room',6::smallint),
      ('IC','IC 602','Computer Laboratory',6::smallint),
      ('IC','IC 603','Lecture Room',6::smallint),
      ('IC','IC 604','Computer Laboratory',6::smallint),
      ('BAT','LAB 101','Science Laboratory',1::smallint),
      ('BAT','LAB 102','Computer Laboratory',1::smallint),
      ('BAT','LAB 103','Science Laboratory',1::smallint),
      ('BAT','LAB 104','Computer Laboratory',1::smallint),
      ('BAT','LAB 201','Science Laboratory',2::smallint),
      ('BAT','LAB 202','Computer Laboratory',2::smallint),
      ('BAT','LAB 203','Science Laboratory',2::smallint),
      ('BAT','LAB 204','Computer Laboratory',2::smallint),
      ('BAT','LAB 301','Science Laboratory',3::smallint),
      ('BAT','LAB 302','Computer Laboratory',3::smallint),
      ('BAT','LAB 303','Science Laboratory',3::smallint),
      ('BAT','LAB 304','Computer Laboratory',3::smallint),
      ('BAT','LAB 401','Science Laboratory',4::smallint),
      ('BAT','LAB 402','Computer Laboratory',4::smallint),
      ('BAT','LAB 403','Science Laboratory',4::smallint),
      ('BAT','LAB 404','Computer Laboratory',4::smallint),
      ('BAT','LAB 501','Science Laboratory',5::smallint),
      ('BAT','LAB 502','Computer Laboratory',5::smallint),
      ('BAT','LAB 503','Science Laboratory',5::smallint),
      ('BAT','LAB 504','Computer Laboratory',5::smallint),
      ('BAT','LAB 601','Science Laboratory',6::smallint),
      ('BAT','LAB 602','Computer Laboratory',6::smallint),
      ('BAT','LAB 603','Science Laboratory',6::smallint),
      ('BAT','LAB 604','Computer Laboratory',6::smallint),
      ('BAT','Main Auditorium','Main Auditorium',7::smallint),
      ('ADM','ADM 201','Lecture Room',2::smallint),
      ('ADM','ADM 202','Lecture Room',2::smallint),
      ('ADM','ADM 203','Lecture Room',2::smallint),
      ('ADM','ADM 301','Lecture Room',3::smallint),
      ('ADM','ADM 302','Lecture Room',3::smallint),
      ('ADM','ADM 303','Lecture Room',3::smallint),
      ('ADM','ADM 401','Lecture Room',4::smallint),
      ('ADM','ADM 402','Lecture Room',4::smallint),
      ('ADM','ADM 403','Lecture Room',4::smallint)
  ) as v(building_code,code,name,floor)
  loop
    select id into strict target_building from public.buildings where campus_name='San Bartolome Campus' and code=r.building_code and active;
    insert into public.rooms(building_id,code,name,floor,capacity) values(target_building,r.code,r.name,r.floor,null);
  end loop;
  if (select count(*) from public.buildings where active)<>4
    or (select count(*) from public.rooms where active)<>86
    or exists(select 1 from public.rooms where id='ab68a208-b434-4eb0-8a91-2ae7fd5ebe1f' and active)
    or not exists(select 1 from public.rooms where building_id='9cbd9006-dd47-4bf0-ba61-736f139797fb' and code='LAB 604' and floor=6 and active)
    or (select count(*) from public.buildings where active and map_reference='qcu-san-bartolome-aerial-v1' and map_verified_at is not null)<>4
    or (select count(*) from public.rooms rr join public.room_conditions c on c.room_id=rr.id where rr.active and c.state='unknown')<>86
    or exists(select 1 from public.room_busy_slots where reservation_id='7add05e8-82d2-498e-9226-f5fab58f98b0')
    or exists(select 1 from public.reservations where id='7add05e8-82d2-498e-9226-f5fab58f98b0' and status<>'cancelled')
  then raise exception 'Post-import verification failed; roll back entire restoration'; end if;
end
$campus_reference$;
