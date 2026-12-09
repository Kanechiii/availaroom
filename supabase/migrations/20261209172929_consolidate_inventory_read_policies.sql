-- Consolidate only inventory SELECT policies. The old permissive policies
-- compose with OR; keep exactly that predicate and the separate restrictive
-- TOTP and administrator INSERT policies. No grants, functions or data change.
begin;
set local lock_timeout='5s';
drop policy buildings_active_members_read on public.buildings;
drop policy buildings_admin_inventory_read on public.buildings;
create policy buildings_inventory_read on public.buildings
  as permissive for select to authenticated
  using (
    (select private.current_app_role())='admin'
    or (active and (select private.current_app_role()) is not null)
  );
drop policy rooms_active_members_read on public.rooms;
drop policy rooms_admin_inventory_read on public.rooms;
create policy rooms_inventory_read on public.rooms
  as permissive for select to authenticated
  using (
    (select private.current_app_role())='admin'
    or (active and (select private.current_app_role()) is not null
      and exists(select 1 from public.buildings b where b.id=rooms.building_id and b.active))
  );
commit;
