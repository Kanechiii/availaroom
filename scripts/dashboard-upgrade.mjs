// Guard the two reviewed migrations for the backend already serving the primary site.
// The existing session-revocation-plan scope remains read-only.
import { SESSION_BASELINE_VERSIONS, SESSION_UPGRADE_FILE, NOTICE_UPGRADE_FILE,
  sessionSourceFiles, assertSessionSource, assertSessionCatalog } from "./session-revocation-upgrade.mjs";

const sessionVersion=SESSION_UPGRADE_FILE.split("_")[0];
const noticeVersion=NOTICE_UPGRADE_FILE.split("_")[0];
const expected=[...SESSION_BASELINE_VERSIONS,sessionVersion,noticeVersion];
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const fail=message=>{throw new Error(message);};

export function dashboardPlan(files,recorded,baselineDigest){
  const sessionFiles=sessionSourceFiles(files);
  assertSessionSource(sessionFiles,baselineDigest);
  if(!same(files.map(f=>f.split("_")[0]),expected))
    fail("Unexpected dashboard migration source.");
  if(same(recorded,expected.slice(0,-2)))
    return {phase:"before",pending:[SESSION_UPGRADE_FILE,NOTICE_UPGRADE_FILE]};
  if(same(recorded,expected.slice(0,-1)))
    return {phase:"session-applied",pending:[NOTICE_UPGRADE_FILE]};
  fail("Dashboard rollout requires an exact reviewed pending ledger; inspect divergent or completed history.");
}

export function assertDashboardAuthorization(mode,digest,approved,recovery,target){
  if(target!=="rtljrgqwszfaoooawtld")
    fail("Dashboard rollout must target the currently reviewed primary-site backend.");
  if(!["plan","apply"].includes(mode))fail("Invalid dashboard rollout mode.");
  if(mode==="apply"&&(!/^[a-f0-9]{64}$/.test(digest)||approved!==digest||recovery!=="yes"))
    fail("Dashboard apply requires the reviewed migration digest and explicit recovery verification.");
}

export const dashboardCatalogSql=`select json_build_object(
 'session_bound',coalesce((select position('private.has_current_totp_binding()' in pg_get_functiondef(oid))>0
    from pg_proc where oid=to_regprocedure('private.has_verified_totp_session()')),false),
 'notification_rls',coalesce((select relrowsecurity from pg_class where oid=to_regclass('private.notifications')),false),
 'notification_direct_access',(
    has_any_column_privilege('anon','private.notifications','SELECT,INSERT,UPDATE,REFERENCES')
    or has_table_privilege('anon','private.notifications','DELETE,TRUNCATE,TRIGGER')
    or has_any_column_privilege('authenticated','private.notifications','SELECT,INSERT,UPDATE,REFERENCES')
    or has_table_privilege('authenticated','private.notifications','DELETE,TRUNCATE,TRIGGER')),
 'actor_exists',exists(select 1 from pg_attribute where attrelid=to_regclass('private.notifications')
    and attname='actor_id' and not attisdropped),
 'actor_correct',exists(select 1 from pg_attribute a join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum
    where a.attrelid=to_regclass('private.notifications') and a.attname='actor_id' and not a.attisdropped
      and a.atttypid='uuid'::regtype and not a.attnotnull and pg_get_expr(d.adbin,d.adrelid)='auth.uid()'),
 'predicate_secure',coalesce((select not prosecdef and provolatile='s' and proconfig=array['search_path=""']
    and not has_function_privilege('anon',oid,'EXECUTE') and not has_function_privilege('authenticated',oid,'EXECUTE')
    and not has_function_privilege('service_role',oid,'EXECUTE')
    from pg_proc where oid=to_regprocedure('private.notification_visible(private.notifications,text,uuid)')),false),
 'actor_excluded',coalesce((select position('n.actor_id is distinct from p_user' in lower(pg_get_functiondef(oid)))>0
    from pg_proc where oid=to_regprocedure('private.notification_visible(private.notifications,text,uuid)')),false),
 'counts',json_build_object('users',(select count(*) from auth.users),
    'memberships',(select count(*) from public.memberships),'buildings',(select count(*) from public.buildings),
    'rooms',(select count(*) from public.rooms),'reservations',(select count(*) from public.reservations),
    'notifications',(select count(*) from private.notifications),'receipts',(select count(*) from private.notification_receipts))
)`;

export function assertDashboardCatalog(session,notification,access,phase){
  if(!["before","session-applied","after"].includes(phase))fail("Invalid dashboard catalog phase.");
  const sessionApplied=phase!=="before",noticeApplied=phase==="after";
  assertSessionCatalog(session,sessionApplied?"after":"before");
  if(!notification||notification.session_bound!==sessionApplied||
     notification.notification_rls!==true||notification.notification_direct_access!==false||
     notification.predicate_secure!==true||notification.actor_exists!==noticeApplied||
     notification.actor_correct!==noticeApplied||notification.actor_excluded!==noticeApplied||
     !access||access.rls_missing!==0||access.public_definers!==0||access.membership_write!==false||
     access.anon_snapshot!==false||access.member_snapshot!==true||access.auth_trigger!==true||access.realtime_revision!==true)
    fail("Dashboard migration security prerequisites or postconditions differ from the reviewed phase.");
  const counts=notification.counts;
  if(!counts||!["users","memberships","buildings","rooms","reservations","notifications","receipts"]
    .every(k=>Number.isSafeInteger(counts[k])&&counts[k]>=0)||counts.users!==access.users)
    fail("Unable to establish populated-database preservation counts.");
  return counts;
}

export function assertDashboardResult(recorded,before,after){
  if(!same(recorded,expected))fail("Dashboard postflight ledger does not exactly match source.");
  assertDashboardCounts(before,after);
}

export function assertDashboardCounts(before,after){
  if(!same(before,after))fail("Dashboard record counts changed; investigate concurrent writes or migration effects before packaging or retrying.");
}
