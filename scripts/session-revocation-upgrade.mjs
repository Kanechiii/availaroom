import { BASELINE_VERSIONS, INVENTORY_UPGRADE_FILE, assertInventorySource } from "./inventory-policy-upgrade.mjs";
export const SESSION_UPGRADE_FILE="20261211054459_require_live_totp_session.sql";
export const SESSION_BASELINE_VERSIONS=Object.freeze([...BASELINE_VERSIONS,INVENTORY_UPGRADE_FILE.split("_")[0]]);
export const NOTICE_UPGRADE_FILE="20261212004156_exclude_notification_actor.sql";
export function sessionSourceFiles(files){
  if(files.at(-1)==="20261212060600_role_workflows.sql")files=files.slice(0,-1);
  if(files.at(-1)!==NOTICE_UPGRADE_FILE)throw new Error("Expected reviewed notification migration.");
  const source=files.slice(0,-1);
  sessionBaselineFiles(source);
  return source;
}
export function sessionBaselineFiles(files){
  const expected=[...SESSION_BASELINE_VERSIONS,SESSION_UPGRADE_FILE.split("_")[0]];
  if(!Array.isArray(files)||files.at(-1)!==SESSION_UPGRADE_FILE||
    files.at(-2)!==INVENTORY_UPGRADE_FILE||
    JSON.stringify(files.map(f=>f.split("_")[0]))!==JSON.stringify(expected))
    throw new Error("Session rollout requires the exact reviewed migration sequence.");
  return files.slice(0,-1);
}
export function assertSessionSource(files,originalDigest){
  const baseline=sessionBaselineFiles(files);
  assertInventorySource(baseline,originalDigest);
  return [SESSION_UPGRADE_FILE];
}
export function assertSessionLedger(recorded,phase){
  if(!["before","after"].includes(phase))throw new Error("Invalid session upgrade phase.");
  const expected=phase==="before"?SESSION_BASELINE_VERSIONS:[...SESSION_BASELINE_VERSIONS,SESSION_UPGRADE_FILE.split("_")[0]];
  if(JSON.stringify(recorded)!==JSON.stringify(expected))
    throw new Error("Session upgrade ledger differs from the reviewed exact phase; do not replay blindly.");
}
export const sessionCatalogSql=`select json_build_object(
  'db',current_database(),'role',current_user,
  'helper_exists',to_regprocedure('private.has_current_totp_binding()') is not null,
  'totp_gate',exists(select 1 from pg_proc where oid=to_regprocedure('private.has_verified_totp_session()')
     and not prosecdef and provolatile='s' and prorettype='boolean'::regtype and proconfig=array['search_path=""']),
  'can_read_auth',has_table_privilege(current_user,'auth.sessions','SELECT') and has_table_privilege(current_user,'auth.mfa_factors','SELECT'),
  'client_auth_read',has_any_column_privilege('authenticated','auth.sessions','SELECT') or has_any_column_privilege('authenticated','auth.mfa_factors','SELECT'),
  'anon_auth_read',has_any_column_privilege('anon','auth.sessions','SELECT') or has_any_column_privilege('anon','auth.mfa_factors','SELECT'),
  'required_auth_columns',(select count(*) from information_schema.columns where table_schema='auth' and
    ((table_name='sessions' and column_name in ('id','user_id','factor_id','aal','not_after')) or
     (table_name='mfa_factors' and column_name in ('id','user_id','factor_type','status')))),
  'rls_missing',(select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private') and c.relkind in ('r','p') and not c.relrowsecurity),
  'public_definers',(select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prosecdef),
  'membership_write',has_any_column_privilege('authenticated','public.memberships','INSERT,UPDATE') or has_table_privilege('authenticated','public.memberships','DELETE,TRUNCATE'),
  'helper_secure',coalesce((select prosecdef and provolatile='s' and prorettype='boolean'::regtype and proconfig=array['search_path=""']
    and not has_function_privilege('anon',oid,'EXECUTE') and not has_function_privilege('service_role',oid,'EXECUTE')
    and has_function_privilege('authenticated',oid,'EXECUTE')
    from pg_proc where oid=to_regprocedure('private.has_current_totp_binding()')),false)
)`;
export function assertSessionCatalog(state,phase){
  if(!["before","after"].includes(phase)||!state||state.db!=="postgres"||state.role!=="postgres"||
    state.totp_gate!==true||state.can_read_auth!==true||state.client_auth_read!==false||
    state.anon_auth_read!==false||state.required_auth_columns!==9||state.rls_missing!==0||
    state.public_definers!==0||state.membership_write!==false||
    state.helper_exists!==(phase==="after")||state.helper_secure!==(phase==="after"))
    throw new Error("Session upgrade catalog differs from reviewed security prerequisites.");
}
