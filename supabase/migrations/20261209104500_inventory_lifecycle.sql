-- Versioned inventory lifecycle. Additive migration; no data seeding.
-- Review and disposable DB CI only; not applied to hosted Supabase.
begin;
alter table public.buildings add column inventory_version integer not null default 0 check (inventory_version>=0);
alter table public.rooms add column inventory_version integer not null default 0 check (inventory_version>=0);

-- Existing restrictive TOTP policies still apply. Only admins can inspect
-- inactive records. Ordinary directory/booking scope remains active-only.
create policy buildings_admin_inventory_read on public.buildings for select to authenticated
  using ((select private.current_app_role())='admin');
create policy rooms_admin_inventory_read on public.rooms for select to authenticated
  using ((select private.current_app_role())='admin');

create table private.inventory_events (
  id bigint generated always as identity primary key,
  building_id uuid references public.buildings(id) on delete set null,
  room_id uuid references public.rooms(id) on delete set null,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null check(action in ('building_edit','room_edit','room_deactivate','room_reactivate')),
  before_data jsonb not null,
  after_data jsonb not null,
  occurred_at timestamptz not null default clock_timestamp()
);
alter table private.inventory_events enable row level security;
revoke all on private.inventory_events from public,anon,authenticated,service_role;
revoke all on sequence private.inventory_events_id_seq from public,anon,authenticated,service_role;
create index inventory_events_latest_idx on private.inventory_events(occurred_at desc,id desc);
create index inventory_events_building_idx on private.inventory_events(building_id);
create index inventory_events_room_idx on private.inventory_events(room_id);
create index inventory_events_actor_idx on private.inventory_events(actor_id);
create index room_action_events_maintenance_latest_idx on private.room_action_events(occurred_at desc,id desc) where action in ('flag','clear');

-- Any trusted update increments the version, not just RPC updates.
create function private.bump_inventory_version() returns trigger language plpgsql security invoker set search_path=''
as $$
begin
  new.inventory_version:=old.inventory_version+1;
  return new;
end $$;
revoke all on function private.bump_inventory_version() from public,anon,authenticated,service_role;
create trigger building_inventory_version before update on public.buildings for each row execute function private.bump_inventory_version();
create trigger room_inventory_version before update on public.rooms for each row execute function private.bump_inventory_version();

create function private.require_inventory_admin() returns void language plpgsql stable security invoker set search_path=''
as $$
begin
  if auth.uid() is null or not private.has_verified_totp_session() or coalesce(private.current_app_role(),'')<>'admin' then
    raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN';
  end if;
end $$;
revoke all on function private.require_inventory_admin() from public,anon,authenticated,service_role;
grant execute on function private.require_inventory_admin() to authenticated;

create function private.edit_building_inventory(p_building_id uuid,p_version integer,p_campus_name text,p_code text,p_name text)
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
  if old_row.inventory_version is distinct from p_version then raise exception using errcode='40001',message='STALE_INVENTORY'; end if;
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
revoke all on function private.edit_building_inventory(uuid,integer,text,text,text) from public,anon,authenticated,service_role;
grant execute on function private.edit_building_inventory(uuid,integer,text,text,text) to authenticated;
create function public.edit_building_inventory(p_building_id uuid,p_version integer,p_campus_name text,p_code text,p_name text)
returns integer language sql security invoker set search_path=''
as $$ select private.edit_building_inventory(p_building_id,p_version,p_campus_name,p_code,p_name) $$;
revoke all on function public.edit_building_inventory(uuid,integer,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.edit_building_inventory(uuid,integer,text,text,text) to authenticated;

create function private.edit_room_inventory(p_room_id uuid,p_version integer,p_code text,p_name text,p_floor integer,p_capacity integer,p_active boolean)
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
  if old_row.inventory_version is distinct from p_version then raise exception using errcode='40001',message='STALE_INVENTORY'; end if;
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
revoke all on function private.edit_room_inventory(uuid,integer,text,text,integer,integer,boolean) from public,anon,authenticated,service_role;
grant execute on function private.edit_room_inventory(uuid,integer,text,text,integer,integer,boolean) to authenticated;
create function public.edit_room_inventory(p_room_id uuid,p_version integer,p_code text,p_name text,p_floor integer,p_capacity integer,p_active boolean)
returns integer language sql security invoker set search_path=''
as $$ select private.edit_room_inventory(p_room_id,p_version,p_code,p_name,p_floor,p_capacity,p_active) $$;
revoke all on function public.edit_room_inventory(uuid,integer,text,text,integer,integer,boolean) from public,anon,authenticated,service_role;
grant execute on function public.edit_room_inventory(uuid,integer,text,text,integer,integer,boolean) to authenticated;

-- Bounded admin-only projection. No actor UUIDs or before/after JSON leave
-- the private schema. Include historical flag/clear events from the existing
-- audit stream without copying them into a second mutable table.
create function private.admin_inventory_history() returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare result jsonb;
begin
  perform private.require_inventory_admin();
  select coalesce(jsonb_agg(to_jsonb(h) order by h.occurred_at desc,h.id desc),'[]'::jsonb) into result
  from (
    select * from (
      (select 'inventory:'||e.id::text as id,e.building_id,e.room_id,e.action,null::text as reason,e.occurred_at
        from private.inventory_events e order by e.occurred_at desc,e.id desc limit 100)
      union all
      (select 'condition:'||e.id::text as id,r.building_id,e.room_id,e.action,e.reason,e.occurred_at
        from private.room_action_events e left join public.rooms r on r.id=e.room_id
        where e.action in ('flag','clear') order by e.occurred_at desc,e.id desc limit 100)
    ) events order by occurred_at desc,id desc limit 100
  ) h;
  return result;
end $$;
revoke all on function private.admin_inventory_history() from public,anon,authenticated,service_role;
grant execute on function private.admin_inventory_history() to authenticated;

create or replace function public.operations_snapshot() returns jsonb language plpgsql stable security invoker set search_path=''
as $$
begin
  if auth.uid() is null or not private.has_verified_totp_session() or private.current_app_role() is null then
    raise exception using errcode='42501',message='OPERATIONS_FORBIDDEN';
  end if;
  return jsonb_build_object(
    'server_time',statement_timestamp(),
    'revision',(select version from public.operations_revision where id=1),
    'buildings',coalesce((select jsonb_agg(to_jsonb(b) order by b.name) from public.buildings b),'[]'::jsonb),
    'rooms',coalesce((select jsonb_agg(to_jsonb(r) order by r.code) from public.rooms r),'[]'::jsonb),
    'conditions',coalesce((select jsonb_agg(to_jsonb(c)) from public.room_conditions c),'[]'::jsonb),
    'reservations',coalesce((select jsonb_agg(to_jsonb(r) order by r.starts_at desc) from (
      select id,room_id,starts_at,ends_at,course,purpose,status,updated_at,release_requested_at,released_at
      from public.reservations where ends_at>=statement_timestamp()-interval '30 days') r),'[]'::jsonb),
    'busy',coalesce((select jsonb_agg(to_jsonb(s) order by s.starts_at) from (
      select room_id,starts_at,ends_at from public.room_busy_slots where ends_at>statement_timestamp()) s),'[]'::jsonb),
    'inventory_history',case when private.current_app_role()='admin' then private.admin_inventory_history() else '[]'::jsonb end,
    'tasks',coalesce((select jsonb_agg(to_jsonb(q) order by q.starts_at) from (
      select id,room_id,starts_at,ends_at,status,release_requested_at,released_at,updated_at
      from public.room_work_queue where ends_at>=statement_timestamp()-interval '30 days') q),'[]'::jsonb)
  );
end $$;
-- Existing revision triggers cover building/room/condition writes. The
-- history insert is in that same transaction and visible on the next refresh.
commit;
