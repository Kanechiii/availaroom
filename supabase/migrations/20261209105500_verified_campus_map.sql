-- Verified locations on the existing San Bartolome aerial reference image.
-- Percent coordinates are image anchors, not geographic coordinates.
begin;
alter table public.buildings
  add column map_x double precision,
  add column map_y double precision,
  add column map_reference text,
  add column map_verified_at timestamptz,
  add constraint building_map_position_valid check (
    (map_x is null and map_y is null and map_reference is null and map_verified_at is null)
    or (map_x is not null and map_y is not null and map_reference is not null and map_verified_at is not null
      and map_x between 0 and 100 and map_y between 0 and 100
      and map_reference='qcu-san-bartolome-aerial-v1'
      and lower(btrim(campus_name))='san bartolome campus' and active)
  );

-- Remove a pin if inventory is moved out of the reference campus or made
-- inactive; retain ordinary building metadata and all booking records.
create function private.reset_incompatible_map_pin() returns trigger language plpgsql security invoker set search_path=''
as $$
begin
  if not new.active or lower(btrim(new.campus_name))<>'san bartolome campus' then
    new.map_x:=null; new.map_y:=null; new.map_reference:=null; new.map_verified_at:=null;
  end if;
  return new;
end $$;
revoke all on function private.reset_incompatible_map_pin() from public,anon,authenticated,service_role;
create trigger building_map_compatibility before update on public.buildings for each row execute function private.reset_incompatible_map_pin();

alter table private.inventory_events drop constraint inventory_events_action_check;
alter table private.inventory_events add constraint inventory_events_action_check check(action in
  ('building_edit','room_edit','room_deactivate','room_reactivate','building_map_pin','building_map_clear'));

create function private.set_building_map_position(p_building_id uuid,p_version integer,p_x double precision,p_y double precision,p_verified boolean)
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
  if p_version is distinct from old_row.inventory_version then raise exception using errcode='40001',message='STALE_INVENTORY'; end if;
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
revoke all on function private.set_building_map_position(uuid,integer,double precision,double precision,boolean) from public,anon,authenticated,service_role;
grant execute on function private.set_building_map_position(uuid,integer,double precision,double precision,boolean) to authenticated;
create function public.set_building_map_position(p_building_id uuid,p_version integer,p_x double precision,p_y double precision,p_verified boolean)
returns integer language sql security invoker set search_path=''
as $$ select private.set_building_map_position(p_building_id,p_version,p_x,p_y,p_verified) $$;
revoke all on function public.set_building_map_position(uuid,integer,double precision,double precision,boolean) from public,anon,authenticated,service_role;
grant execute on function public.set_building_map_position(uuid,integer,double precision,double precision,boolean) to authenticated;

-- Existing snapshot uses to_jsonb(buildings); existing building trigger
-- invalidates snapshots. No new public tables, public actor IDs or raw audit.
comment on column public.buildings.map_reference is 'Versioned aerial image reference. Changing the image requires pin re-verification; not latitude/longitude.';
commit;
