-- Application-level stale versions are permanent for the submitted token.
-- PT409 returns HTTP 409 without PostgREST retrying a serialization failure.
-- Preserve authorization, locking, lifecycle and grants from previous migrations.
begin;

create or replace function private.change_room_condition(p_room_id uuid,p_action text,p_version integer,p_reason text)
returns void language plpgsql security definer set search_path=''
as $$
declare actor_role text; cur public.room_conditions%rowtype; new_state text;
begin
  actor_role:=private.current_app_role();
  if auth.uid() is null or not private.has_verified_totp_session() or actor_role is null
    or actor_role not in ('security','admin')
  then raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN'; end if;
  if p_action is null or p_action not in ('vacant','occupied','flag','clear') then
    raise exception using errcode='23514',message='INVALID_ROOM_ACTION';
  end if;
  if not ((actor_role='security' and p_action in ('vacant','occupied','flag')) or (actor_role='admin' and p_action='clear')) then
    raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN';
  end if;
  perform 1 from public.rooms r join public.buildings b on b.id=r.building_id where r.id=p_room_id and r.active and b.active for update of r;
  if not found then raise exception using errcode='23514',message='ROOM_UNAVAILABLE'; end if;
  select * into cur from public.room_conditions where room_id=p_room_id for update;
  if not found or p_version is distinct from cur.version then raise exception using errcode='PT409',message='STALE_ROOM'; end if;
  if cur.state='restricted' and p_action<>'clear' then raise exception using errcode='23514',message='ROOM_RESTRICTED'; end if;
  if p_action='clear' and cur.state<>'restricted' then raise exception using errcode='23514',message='NOT_RESTRICTED'; end if;
  if p_action='flag' and (p_reason is null or p_reason not in ('Aircon maintenance','Light replacement','Electrical repair','Projector repair','Furniture repair','Door repair','Water leak','Sanitation','Other safety issue')) then raise exception using errcode='23514',message='INVALID_FLAG_REASON'; end if;
  new_state:=case p_action when 'flag' then 'restricted' when 'clear' then 'unknown' else p_action end;
  update public.room_conditions set state=new_state,observed_at=case when p_action='clear' then null else clock_timestamp() end,
    restriction_reason=case when p_action='flag' then p_reason else null end,version=version+1,updated_at=clock_timestamp()
    where room_id=p_room_id;
  insert into private.room_action_events(room_id,actor_id,action,reason) values(p_room_id,auth.uid(),p_action,case when p_action='flag' then p_reason else null end);
end $$;

create or replace function private.propose_room_release(p_reservation_id uuid,p_expected_updated_at timestamptz)
returns void language plpgsql security definer set search_path=''
as $$
declare r public.reservations%rowtype; target_room uuid; checked_at timestamptz;
begin
  if auth.uid() is null or not private.has_verified_totp_session() or coalesce(private.current_app_role(),'') not in ('student','instructor') then
    raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN';
  end if;
  -- Match the room -> reservation lock order used by status decisions and confirmation.
  select room_id into target_room from public.reservations where id=p_reservation_id and requester_id=auth.uid();
  if not found then raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN'; end if;
  perform 1 from public.rooms where id=target_room for update;
  select * into r from public.reservations where id=p_reservation_id and requester_id=auth.uid() for update;
  if not found then raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN'; end if;
  if r.updated_at is distinct from p_expected_updated_at then raise exception using errcode='PT409',message='STALE_RESERVATION'; end if;
  checked_at:=clock_timestamp();
  if r.status<>'approved' or r.starts_at>checked_at or r.ends_at<=checked_at or r.release_requested_at is not null then
    raise exception using errcode='23514',message='RELEASE_NOT_ELIGIBLE';
  end if;
  update public.reservations set release_requested_at=clock_timestamp() where id=r.id;
  insert into private.room_action_events(room_id,actor_id,action) values(r.room_id,auth.uid(),'propose_release');
end $$;

create or replace function private.confirm_room_release(p_task_id uuid,p_expected_updated_at timestamptz,p_room_version integer)
returns void language plpgsql security definer set search_path=''
as $$
declare link public.room_work_queue%rowtype; r public.reservations%rowtype; c public.room_conditions%rowtype; checked_at timestamptz;
begin
  if auth.uid() is null or not private.has_verified_totp_session() or coalesce(private.current_app_role(),'')<>'security' then
    raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN';
  end if;
  select * into link from public.room_work_queue where id=p_task_id;
  if not found then raise exception using errcode='23514',message='TASK_UNAVAILABLE'; end if;
  perform 1 from public.rooms r1 join public.buildings b on b.id=r1.building_id where r1.id=link.room_id and r1.active and b.active for update of r1;
  if not found then raise exception using errcode='23514',message='ROOM_UNAVAILABLE'; end if;
  select * into c from public.room_conditions where room_id=link.room_id for update;
  if not found or c.version is distinct from p_room_version then raise exception using errcode='PT409',message='STALE_ROOM'; end if;
  if c.state='restricted' then raise exception using errcode='23514',message='ROOM_RESTRICTED'; end if;
  select * into r from public.reservations where id=link.reservation_id for update;
  if not found or r.updated_at is distinct from p_expected_updated_at then raise exception using errcode='PT409',message='STALE_RESERVATION'; end if;
  checked_at:=clock_timestamp();
  if r.status<>'approved' or r.release_requested_at is null or r.starts_at>checked_at or r.ends_at<=checked_at then
    raise exception using errcode='23514',message='RELEASE_NOT_ELIGIBLE';
  end if;
  -- The officer's explicit confirmation attests that the room is physically vacant.
  -- Cancelling the approved interval removes it from the occupancy projection.
  update public.reservations set status='cancelled',released_at=clock_timestamp() where id=r.id;
  update public.room_conditions set state='vacant',observed_at=clock_timestamp(),restriction_reason=null,version=version+1,updated_at=clock_timestamp() where room_id=r.room_id;
  insert into private.room_action_events(room_id,actor_id,action) values(r.room_id,auth.uid(),'confirm_release');
end $$;

create or replace function private.set_reservation_status(p_reservation_id uuid,p_status text,p_expected_updated_at timestamptz)
returns timestamptz language plpgsql security definer set search_path=''
as $$
declare actor_role text; target_room uuid; r public.reservations%rowtype; checked_at timestamptz; result_stamp timestamptz;
begin
  actor_role:=private.current_app_role();
  if auth.uid() is null or not private.has_verified_totp_session() or coalesce(actor_role,'') not in ('student','instructor','admin') then
    raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN';
  end if;
  if p_status is null or p_status not in ('approved','rejected','cancelled') then
    raise exception using errcode='23514',message='INVALID_RESERVATION_ACTION';
  end if;
  if actor_role<>'admin' and p_status<>'cancelled' then
    raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN';
  end if;
  -- Read only an authorized target before acquiring locks. Consistent
  -- ordering with release/condition RPCs prevents lock-order inversion.
  select room_id into target_room from public.reservations where id=p_reservation_id
    and (actor_role='admin' or requester_id=auth.uid());
  if not found then raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN'; end if;
  perform 1 from public.rooms where id=target_room for update;
  select * into r from public.reservations where id=p_reservation_id
    and (actor_role='admin' or requester_id=auth.uid()) for update;
  if not found then raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN'; end if;
  if p_expected_updated_at is distinct from r.updated_at then
    raise exception using errcode='PT409',message='STALE_RESERVATION';
  end if;
  checked_at:=clock_timestamp();
  if r.status='approved' and p_status='cancelled' and r.starts_at<=checked_at then
    raise exception using errcode='23514',message='ACTIVE_RELEASE_REQUIRED';
  end if;
  if actor_role<>'admin' and r.starts_at<=checked_at then
    raise exception using errcode='23514',message='RESERVATION_ALREADY_STARTED';
  end if;
  if not ((r.status='pending' and p_status in ('approved','rejected','cancelled'))
      or (r.status='approved' and p_status='cancelled')) then
    raise exception using errcode='23514',message='INVALID_RESERVATION_TRANSITION';
  end if;
  update public.reservations set status=p_status where id=r.id returning updated_at into result_stamp;
  return result_stamp;
exception when exclusion_violation then
  -- Do not return exclusion-constraint details (another booking's interval).
  raise exception using errcode='23P01',message='RESERVATION_CONFLICT';
end $$;

create or replace function private.edit_building_inventory(p_building_id uuid,p_version integer,p_campus_name text,p_code text,p_name text)
returns integer language plpgsql security definer set search_path=''
as $$
declare old_row public.buildings%rowtype; new_row public.buildings%rowtype;
begin
  perform private.require_inventory_admin();
  if p_campus_name is null or char_length(btrim(p_campus_name)) not between 1 and 120
     or p_code is null or char_length(btrim(p_code)) not between 1 and 32
     or p_name is null or char_length(btrim(p_name)) not between 1 and 120 then
    raise exception using errcode='23514',message='INVALID_INVENTORY';
  end if;
  select * into old_row from public.buildings where id=p_building_id for update;
  if not found then raise exception using errcode='23514',message='INVENTORY_UNAVAILABLE'; end if;
  if old_row.inventory_version is distinct from p_version then raise exception using errcode='PT409',message='STALE_INVENTORY'; end if;
  if (old_row.campus_name,old_row.code,old_row.name) is not distinct from (btrim(p_campus_name),btrim(p_code),btrim(p_name)) then return old_row.inventory_version; end if;
  -- Label corrections only. No building deactivation, room moves or deletes.
  update public.buildings set campus_name=btrim(p_campus_name),code=btrim(p_code),name=btrim(p_name)
    where id=p_building_id returning * into new_row;
  insert into private.inventory_events(building_id,actor_id,action,before_data,after_data)
    values(p_building_id,auth.uid(),'building_edit',to_jsonb(old_row),to_jsonb(new_row));
  return new_row.inventory_version;
exception when unique_violation then
  raise exception using errcode='23505',message='INVENTORY_CODE_CONFLICT';
end $$;

create or replace function private.edit_room_inventory(p_room_id uuid,p_version integer,p_code text,p_name text,p_floor integer,p_capacity integer,p_active boolean)
returns integer language plpgsql security definer set search_path=''
as $$
declare old_row public.rooms%rowtype; new_row public.rooms%rowtype; cur public.room_conditions%rowtype; checked_at timestamptz; event_action text;
begin
  perform private.require_inventory_admin();
  if p_code is null or char_length(btrim(p_code)) not between 1 and 40
     or p_name is null or char_length(btrim(p_name)) not between 1 and 120
     or p_floor is null or p_floor not between -32768 and 32767
     or (p_capacity is not null and p_capacity<1) or p_active is null then
    raise exception using errcode='23514',message='INVALID_INVENTORY';
  end if;
  -- Use the existing reservation/observation lock order: room first.
  select * into old_row from public.rooms where id=p_room_id for update;
  if not found then raise exception using errcode='23514',message='INVENTORY_UNAVAILABLE'; end if;
  if old_row.inventory_version is distinct from p_version then raise exception using errcode='PT409',message='STALE_INVENTORY'; end if;
  if (old_row.code,old_row.name,old_row.floor,old_row.capacity,old_row.active) is not distinct from (btrim(p_code),btrim(p_name),p_floor,p_capacity,p_active) then return old_row.inventory_version; end if;
  if p_active and not exists(select 1 from public.buildings where id=old_row.building_id and active) then
    raise exception using errcode='23514',message='ROOM_UNAVAILABLE';
  end if;
  checked_at:=clock_timestamp();
  if exists(select 1 from public.reservations r where r.room_id=p_room_id
    and ((r.status='approved' and r.ends_at>checked_at) or (r.status='pending' and r.starts_at>checked_at))) then
    raise exception using errcode='23514',message='ROOM_HAS_RESERVATIONS';
  end if;
  select * into cur from public.room_conditions where room_id=p_room_id for update;
  if not found then raise exception using errcode='23514',message='ROOM_UNAVAILABLE'; end if;
  if cur.state='occupied' then raise exception using errcode='23514',message='ROOM_PHYSICALLY_OCCUPIED'; end if;
  -- Deactivation is not cancellation, physical clearance or restriction
  -- clearance. Preserve restricted observations, reset every other
  -- observation to unknown and invalidate stale Security actions.
  update public.rooms set code=btrim(p_code),name=btrim(p_name),floor=p_floor,capacity=p_capacity,active=p_active
    where id=p_room_id returning * into new_row;
  update public.room_conditions set
    state=case when cur.state='restricted' then 'restricted' else 'unknown' end,
    observed_at=case when cur.state='restricted' then cur.observed_at else null end,
    restriction_reason=case when cur.state='restricted' then cur.restriction_reason else null end,
    version=version+1,updated_at=clock_timestamp() where room_id=p_room_id;
  event_action:=case when old_row.active and not p_active then 'room_deactivate' when not old_row.active and p_active then 'room_reactivate' else 'room_edit' end;
  insert into private.inventory_events(building_id,room_id,actor_id,action,before_data,after_data)
    values(old_row.building_id,p_room_id,auth.uid(),event_action,to_jsonb(old_row),to_jsonb(new_row));
  return new_row.inventory_version;
exception when unique_violation then
  raise exception using errcode='23505',message='INVENTORY_CODE_CONFLICT';
end $$;

create or replace function private.set_building_map_position(p_building_id uuid,p_version integer,p_x double precision,p_y double precision,p_verified boolean)
returns integer language plpgsql security definer set search_path=''
as $$
declare old_row public.buildings%rowtype; new_row public.buildings%rowtype;
begin
  perform private.require_inventory_admin();
  if (p_x is null)<>(p_y is null) or (p_x is not null and
    (not coalesce(p_verified,false) or not (p_x between 0 and 100 and p_y between 0 and 100))) then
    raise exception using errcode='23514',message='INVALID_MAP_POSITION';
  end if;
  select * into old_row from public.buildings where id=p_building_id for update;
  if not found then raise exception using errcode='23514',message='INVENTORY_UNAVAILABLE'; end if;
  if p_version is distinct from old_row.inventory_version then raise exception using errcode='PT409',message='STALE_INVENTORY'; end if;
  if p_x is not null and (not old_row.active or lower(btrim(old_row.campus_name))<>'san bartolome campus') then
    raise exception using errcode='23514',message='MAP_CAMPUS_MISMATCH';
  end if;
  if p_x is null and old_row.map_x is null then return old_row.inventory_version; end if;
  -- Re-verification is recorded even if the coordinates are unchanged.
  update public.buildings set map_x=p_x,map_y=p_y,
    map_reference=case when p_x is null then null else 'qcu-san-bartolome-aerial-v1' end,
    map_verified_at=case when p_x is null then null else clock_timestamp() end
    where id=p_building_id returning * into new_row;
  insert into private.inventory_events(building_id,actor_id,action,before_data,after_data)
    values(p_building_id,auth.uid(),case when p_x is null then 'building_map_clear' else 'building_map_pin' end,to_jsonb(old_row),to_jsonb(new_row));
  return new_row.inventory_version;
end $$;

create or replace function private.confirm_academic_session(p_reservation_id uuid,p_expected_updated_at timestamptz)
returns timestamptz language plpgsql security definer set search_path=''
as $$
declare target_room uuid; r public.reservations%rowtype; checked_at timestamptz; result_stamp timestamptz;
begin
  if auth.uid() is null or not private.has_verified_totp_session() or coalesce(private.current_app_role(),'')<>'instructor' then
    raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN';
  end if;
  select room_id into target_room from public.reservations where id=p_reservation_id and requester_id=auth.uid() and academic_series_id is not null;
  if not found then raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN'; end if;
  perform 1 from public.rooms a join public.buildings b on b.id=a.building_id where a.id=target_room and a.active and b.active for update of a;
  if not found then raise exception using errcode='23514',message='ROOM_UNAVAILABLE'; end if;
  select * into r from public.reservations where id=p_reservation_id and requester_id=auth.uid() for update;
  if not found then raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN'; end if;
  if r.updated_at is distinct from p_expected_updated_at then raise exception using errcode='PT409',message='STALE_RESERVATION'; end if;
  checked_at:=clock_timestamp();
  if r.status<>'approved' or r.starts_at>checked_at or r.ends_at<=checked_at or r.release_requested_at is not null
    or r.academic_confirmed_at is not null then raise exception using errcode='23514',message='ACADEMIC_SESSION_NOT_ELIGIBLE'; end if;
  if not exists(select 1 from public.room_conditions where room_id=target_room and state<>'restricted') then
    raise exception using errcode='23514',message='ROOM_RESTRICTED';
  end if;
  update public.reservations set academic_confirmed_at=checked_at where id=r.id returning updated_at into result_stamp;
  return result_stamp;
end $$;

create or replace function private.propose_room_relocation(p_proposal_id uuid,p_reservation_id uuid,p_expected_updated_at timestamptz,p_destination_room_id uuid,p_verified boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare r public.reservations%rowtype; existing private.room_relocations%rowtype; source_id uuid; checked_at timestamptz;
begin
  perform private.require_inventory_admin();
  if p_proposal_id is null or not coalesce(p_verified,false) then raise exception using errcode='23514',message='INVALID_RELOCATION'; end if;
  perform pg_advisory_xact_lock(hashtextextended('relocation:'||p_proposal_id::text,0));
  select * into existing from private.room_relocations where id=p_proposal_id;
  if found then
    if (existing.reservation_id,existing.reservation_version,existing.destination_room_id)
      is not distinct from (p_reservation_id,p_expected_updated_at,p_destination_room_id) then return existing.id; end if;
    raise exception using errcode='23505',message='REQUEST_KEY_CONFLICT';
  end if;
  select room_id into source_id from public.reservations where id=p_reservation_id;
  if not found then raise exception using errcode='23514',message='RELOCATION_NOT_ELIGIBLE'; end if;
  perform private.lock_relocation_rooms(source_id,p_destination_room_id);
  select * into r from public.reservations where id=p_reservation_id for update;
  if not found or r.room_id is distinct from source_id or r.updated_at is distinct from p_expected_updated_at then
    raise exception using errcode='PT409',message='STALE_RESERVATION';
  end if;
  checked_at:=clock_timestamp();
  if r.status<>'approved' or r.ends_at<=checked_at or r.release_requested_at is not null then
    raise exception using errcode='23514',message='RELOCATION_NOT_ELIGIBLE';
  end if;
  if exists(select 1 from private.room_relocations where reservation_id=r.id and status='pending') then
    raise exception using errcode='23514',message='RELOCATION_ALREADY_PENDING';
  end if;
  perform private.check_relocation_destination(source_id,p_destination_room_id,greatest(r.starts_at,checked_at),r.ends_at);
  insert into private.room_relocations(id,reservation_id,reservation_version,source_room_id,destination_room_id,source_inventory_version,destination_inventory_version,restriction_reason,starts_at,ends_at,proposed_by)
    select p_proposal_id,r.id,r.updated_at,source_id,p_destination_room_id,s.inventory_version,d.inventory_version,c.restriction_reason,r.starts_at,r.ends_at,auth.uid()
    from public.rooms s join public.room_conditions c on c.room_id=s.id cross join public.rooms d
    where s.id=source_id and d.id=p_destination_room_id;
  return p_proposal_id;
end $$;

create or replace function private.confirm_room_relocation(p_proposal_id uuid,p_source_version integer,p_destination_version integer,p_attested boolean,p_active_source_cleared boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare x private.room_relocations%rowtype; r public.reservations%rowtype; s public.room_conditions%rowtype; d public.room_conditions%rowtype; checked_at timestamptz;
begin
  if auth.uid() is null or not private.has_verified_totp_session() or coalesce(private.current_app_role(),'')<>'security' then
    raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN';
  end if;
  if not coalesce(p_attested,false) then raise exception using errcode='23514',message='INVALID_RELOCATION'; end if;
  select * into x from private.room_relocations where id=p_proposal_id;
  if not found then raise exception using errcode='23514',message='RELOCATION_NOT_ELIGIBLE'; end if;
  perform private.lock_relocation_rooms(x.source_room_id,x.destination_room_id);
  select * into x from private.room_relocations where id=p_proposal_id for update;
  if not found or x.status<>'pending' then raise exception using errcode='23514',message='RELOCATION_NOT_ELIGIBLE'; end if;
  select * into r from public.reservations where id=x.reservation_id for update;
  if not found or r.room_id is distinct from x.source_room_id or r.updated_at is distinct from x.reservation_version then
    raise exception using errcode='PT409',message='STALE_RESERVATION';
  end if;
  if not exists(select 1 from public.rooms where id=x.source_room_id and inventory_version=x.source_inventory_version)
    or not exists(select 1 from public.rooms where id=x.destination_room_id and inventory_version=x.destination_inventory_version) then
    raise exception using errcode='PT409',message='STALE_INVENTORY';
  end if;
  select * into s from public.room_conditions where room_id=x.source_room_id for update;
  select * into d from public.room_conditions where room_id=x.destination_room_id for update;
  if s.version is distinct from p_source_version or d.version is distinct from p_destination_version then
    raise exception using errcode='PT409',message='STALE_ROOM';
  end if;
  checked_at:=clock_timestamp();
  if r.status<>'approved' or r.ends_at<=checked_at or r.release_requested_at is not null then
    raise exception using errcode='23514',message='RELOCATION_NOT_ELIGIBLE';
  end if;
  if s.restriction_reason is distinct from x.restriction_reason then raise exception using errcode='PT409',message='STALE_ROOM'; end if;
  perform private.check_relocation_destination(x.source_room_id,x.destination_room_id,greatest(r.starts_at,checked_at),r.ends_at);
  if r.starts_at<=checked_at and (not coalesce(p_active_source_cleared,false) or d.state<>'vacant'
      or d.observed_at is null or d.observed_at<checked_at-interval '15 minutes' or d.observed_at>checked_at) then
    raise exception using errcode='23514',message='RELOCATION_ACTIVE_VERIFICATION_REQUIRED';
  end if;
  -- Completion and reassignment are one transaction. If any trigger or
  -- exclusion check fails, the proposal remains pending and no slot moves.
  update private.room_relocations set status='completed',decided_by=auth.uid(),decided_at=checked_at where id=x.id;
  update public.reservations set room_id=x.destination_room_id,original_room_id=coalesce(r.original_room_id,r.room_id),
    room_assigned_from=greatest(r.starts_at,checked_at) where id=r.id;
  -- Source stays restricted. Do not claim physical occupancy in destination.
  return x.id;
exception when exclusion_violation then
  raise exception using errcode='23P01',message='RESERVATION_CONFLICT';
end $$;

commit;
