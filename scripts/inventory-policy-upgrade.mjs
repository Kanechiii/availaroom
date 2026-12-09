// Specific, pre-acceptance upgrade only. Refuse a different/partial baseline.
export const BASELINE_VERSIONS=Object.freeze([
  "202612080001","20261209002134","20261209072942","20261209095813",
  "20261209104500","20261209105500","20261209111500","20261209113000",
  "20261209114500","20261209120000","20261209122732"
]);
export const BASELINE_DIGEST="9d1c13e43d9716f1740fb3d6941326a2481cd25c26fc72c9bc9971e580d446b9";
export const INVENTORY_UPGRADE_FILE="20261209172929_consolidate_inventory_read_policies.sql";
export function assertInventorySource(files,baselineDigest){
  const versions=files.map(f=>f.split("_")[0]);
  if(JSON.stringify(versions.slice(0,-1))!==JSON.stringify(BASELINE_VERSIONS)||
    files.at(-1)!==INVENTORY_UPGRADE_FILE||baselineDigest!==BASELINE_DIGEST)
    throw new Error("Inventory upgrade requires the exact reviewed initial source and one new migration.");
  return [INVENTORY_UPGRADE_FILE];
}
export function assertInventoryLedger(recorded,phase){
  if(!["before","after"].includes(phase))throw new Error("Invalid inventory upgrade phase.");
  const expected=phase==="before"?BASELINE_VERSIONS:[...BASELINE_VERSIONS,INVENTORY_UPGRADE_FILE.split("_")[0]];
  if(JSON.stringify(recorded)!==JSON.stringify(expected))
    throw new Error("Inventory upgrade ledger differs from the approved exact phase; do not retry or repair blindly.");
}
const role="( SELECT private.current_app_role() AS current_app_role)";
const totp="( SELECT private.has_verified_totp_session() AS has_verified_totp_session)";
const admin="("+role+" = 'admin'::text)";
const member="("+role+" IS NOT NULL)";
const parent="(EXISTS ( SELECT 1 FROM buildings b WHERE ((b.id = rooms.building_id) AND b.active)))";
const buildingActive="(active AND "+member+")";
const roomActive="(active AND "+member+" AND "+parent+")";
const make=(table,name,kind,cmd,qual,check=null)=>({table,name,kind,cmd,roles:"authenticated",qual,check});
export function inventoryPolicyExpectations(phase){
  if(!["before","after"].includes(phase))throw new Error("Invalid inventory upgrade phase.");
  return ["buildings","rooms"].flatMap(table=>{
    const active=table==="rooms"?roomActive:buildingActive;
    const insert="("+totp+" AND "+admin+" AND active"+(table==="rooms"?" AND "+parent:"")+")";
    return [
      make(table,table+"_admin_create","PERMISSIVE","INSERT",null,insert),
      make(table,table+"_require_totp","RESTRICTIVE","ALL",totp,totp),
      ...(phase==="before"?[
        make(table,table+"_active_members_read","PERMISSIVE","SELECT",active),
        make(table,table+"_admin_inventory_read","PERMISSIVE","SELECT",admin)
      ]:[make(table,table+"_inventory_read","PERMISSIVE","SELECT","("+admin+" OR "+active+")")])
    ];
  });
}
// Query catalogs only; no fixtures or changes to the hosted staging database.
// Qualifier normalization ignores whitespace and optional public qualification,
// not boolean operators, function names, roles, grant options or predicates.
const canonical=s=>s===null?null:s.replace(/\s+/g,"").replace(/public\./g,"");
export const inventoryStateSql=`select json_build_object(
  'db',current_database(),'role',current_user,
  'empty',not exists(select 1 from auth.users)
    and not exists(select 1 from public.profiles)
    and not exists(select 1 from public.memberships)
    and not exists(select 1 from public.buildings)
    and not exists(select 1 from public.rooms)
    and not exists(select 1 from public.reservations)
    and not exists(select 1 from public.room_conditions)
    and not exists(select 1 from public.room_busy_slots)
    and not exists(select 1 from public.room_work_queue)
    and not exists(select 1 from private.notifications)
    and not exists(select 1 from private.notification_receipts)
    and not exists(select 1 from private.reservation_events)
    and not exists(select 1 from private.room_action_events)
    and not exists(select 1 from private.room_relocations)
    and not exists(select 1 from private.inventory_events),
  'rls_missing',(select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private') and c.relkind in ('r','p') and not c.relrowsecurity),
  'anon_access',(select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private') and c.relkind in ('r','p') and (has_any_column_privilege('anon',c.oid,'SELECT,INSERT,UPDATE') or has_table_privilege('anon',c.oid,'DELETE,TRUNCATE,REFERENCES,TRIGGER'))),
  'private_access',(select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='private' and c.relkind in ('r','p') and (has_any_column_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE') or has_table_privilege('authenticated',c.oid,'DELETE,TRUNCATE,REFERENCES,TRIGGER'))),
  'membership_write',has_any_column_privilege('authenticated','public.memberships','INSERT,UPDATE') or has_table_privilege('authenticated','public.memberships','DELETE,TRUNCATE'),
  'inventory_write',exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname in ('buildings','rooms') and (has_any_column_privilege('authenticated',c.oid,'UPDATE') or has_table_privilege('authenticated',c.oid,'DELETE,TRUNCATE'))),
  'policies',(select coalesce(json_agg(json_build_object('table',tablename,'name',policyname,'kind',permissive,'cmd',cmd,'roles',array_to_string(roles,','),'qual',qual,'check',with_check) order by tablename,policyname),'[]'::json) from pg_policies where schemaname='public' and tablename in ('buildings','rooms'))
)`;
export function assertInventoryState(state,phase){
  if(state.db!=="postgres"||state.role!=="postgres"||state.empty!==true||
    state.rls_missing!==0||state.anon_access!==0||state.private_access!==0||
    state.membership_write!==false||state.inventory_write!==false||
    !Array.isArray(state.policies))
    throw new Error("Inventory upgrade requires the empty pre-acceptance staging fixture and protected application grants.");
  const expected=inventoryPolicyExpectations(phase);
  if(state.policies.length!==expected.length)throw new Error("Unexpected inventory policy count.");
  for(const wanted of expected){
    const actual=state.policies.find(p=>p.table===wanted.table&&p.name===wanted.name);
    if(!actual||actual.kind!==wanted.kind||actual.cmd!==wanted.cmd||actual.roles!==wanted.roles||
      canonical(actual.qual)!==canonical(wanted.qual)||canonical(actual.check)!==canonical(wanted.check))
      throw new Error("Inventory policy catalog differs from reviewed "+phase+" definition: "+wanted.name);
  }
}
