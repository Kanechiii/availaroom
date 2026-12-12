import { test } from "node:test";
import assert from "node:assert/strict";
import { assertEmpty, assertPlan, assertVerified, migrationFiles, migrationFingerprint, validateTarget } from "./staging-rollout.mjs";
const staging = "s".repeat(20), existing = "e".repeat(20);
const direct = "postgresql://postgres:fixture@db." + staging + ".supabase.co:5432/postgres";
const pooled = "postgresql://postgres." + staging + ":fixture@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres";
const validate = raw => new URL(validateTarget(raw,staging,existing,"/tmp/db-ca.pem"));
test("accept only direct and session-pooler staging endpoints with verified TLS",()=>{
  for(const raw of [direct,pooled,direct+"?sslmode=verify-full"]){
    const url=validate(raw);
    assert.equal(url.searchParams.get("sslmode"),"verify-full");
    assert.equal(url.searchParams.get("sslrootcert"),"/tmp/db-ca.pem");
  }
});
test("reject unrelated project, transaction pooler, URL overrides and incomplete credentials",()=>{
  for(const raw of [direct.replace(staging,existing),pooled.replace(staging,existing),direct.replace(":5432",":6543"),direct.replace("supabase.co","supabase.co.example.invalid"),pooled.replace("ap-southeast-1","us-east-1"),direct+"?host=evil",direct+"?sslmode=require",direct+"#hash",direct.replace(":fixture@",":@"),direct.replace("/postgres","/other"),"not a URL","http://localhost:5432/postgres"]){
    assert.throws(()=>validate(raw));
  }
  assert.throws(()=>validateTarget(direct,staging,staging,"/tmp/cert"));
  assert.throws(()=>validateTarget(direct,staging,"bad","/tmp/cert"));
});
import { sessionSourceFiles, SESSION_UPGRADE_FILE, sessionBaselineFiles, assertSessionSource, assertSessionLedger, assertSessionCatalog } from "./session-revocation-upgrade.mjs";
const source=sessionSourceFiles(migrationFiles()),files=sessionBaselineFiles(source), versions=files.map(f=>f.split("_")[0]);
test("require exact dry-run filenames and order",()=>{
  const output="Would push these migrations:\n"+files.map(f=>" • "+f).join("\n");
  assert.doesNotThrow(()=>assertPlan(output,files));
  for(const bad of ["up to date",files.slice(1).join("\n"),[...files].reverse().join("\n"),output+"\n20261210101010_unexpected.sql"]){
    assert.throws(()=>assertPlan(bad,files));
  }
});
const empty={db:"postgres",role:"postgres",relations:0,functions:0,users:0,auth_trigger:false};
test("block nonempty, partially migrated or divergent staging state",()=>{
  assert.doesNotThrow(()=>assertEmpty(empty,[],versions));
  for(const change of [{db:"other"},{role:"anon"},{relations:1},{functions:1},{users:1},{auth_trigger:true}]){
    assert.throws(()=>assertEmpty({...empty,...change},[],versions));
  }
  for(const ledger of [[versions[0]],versions,["20261210101010"],null]){
    assert.throws(()=>assertEmpty(empty,ledger,versions));
  }
});
const verified={rls_missing:0,users:0,anon_snapshot:false,member_snapshot:true,realtime_revision:true,auth_trigger:true,public_definers:0,membership_write:false};
test("postflight requires exact ledger and fail-closed security assertions",()=>{
  assert.doesNotThrow(()=>assertVerified(verified,versions,versions));
  assert.throws(()=>assertVerified(verified,versions.slice(1),versions));
  for(const change of [{rls_missing:1},{users:1},{anon_snapshot:true},{member_snapshot:false},{realtime_revision:false},{auth_trigger:false},{public_definers:1},{membership_write:true}]){
    assert.throws(()=>assertVerified({...verified,...change},versions,versions));
  }
});

import { BASELINE_VERSIONS, BASELINE_DIGEST, INVENTORY_UPGRADE_FILE, assertInventorySource, assertInventoryLedger, assertInventoryState, inventoryPolicyExpectations } from "./inventory-policy-upgrade.mjs";
test("inventory upgrade requires exact prior source digest and one CLI-generated pending migration",()=>{
  assert.deepEqual(assertInventorySource(files,migrationFingerprint(files.slice(0,-1))),[INVENTORY_UPGRADE_FILE]);
  assert.equal(migrationFingerprint(files.slice(0,-1)),BASELINE_DIGEST);
  for(const f of [files.slice(1),files.slice(0,-1),[...files,"20261210101010_unexpected.sql"],[...files.slice(0,-1),"20261210101010_other.sql"]])
    assert.throws(()=>assertInventorySource(f,BASELINE_DIGEST));
  assert.throws(()=>assertInventorySource(files,"changed"));
});
test("inventory upgrade cannot replay a partial, initial, already-applied or unknown ledger",()=>{
  assert.doesNotThrow(()=>assertInventoryLedger(BASELINE_VERSIONS,"before"));
  assert.doesNotThrow(()=>assertInventoryLedger(versions,"after"));
  for(const ledger of [[],BASELINE_VERSIONS.slice(1),versions,[...BASELINE_VERSIONS,"20261210101010"]])assert.throws(()=>assertInventoryLedger(ledger,"before"));
  assert.throws(()=>assertInventoryLedger(BASELINE_VERSIONS,"after"));
});
test("inventory catalog rejects grant drift, broadened predicates and missing restrictive policies",()=>{
  const state={db:"postgres",role:"postgres",empty:true,rls_missing:0,anon_access:0,private_access:0,membership_write:false,inventory_write:false,policies:inventoryPolicyExpectations("before")};
  assert.doesNotThrow(()=>assertInventoryState(state,"before"));
  assert.doesNotThrow(()=>assertInventoryState({...state,policies:inventoryPolicyExpectations("after")},"after"));
  for(const change of [{db:"other"},{role:"anon"},{empty:false},{rls_missing:1},{anon_access:1},{private_access:1},{membership_write:true},{inventory_write:true},{policies:[]}])assert.throws(()=>assertInventoryState({...state,...change},"before"));
  for(const field of ["qual","check","roles","kind","cmd"]){
    const changed=state.policies.map((p,i)=>i===0?{...p,[field]:"unexpected"}:p);
    assert.throws(()=>assertInventoryState({...state,policies:changed},"before"));
  }
  assert.throws(()=>assertInventoryState(state,"after"));
});

test("session upgrade requires exact baseline and one new source migration",()=>{
  assert.deepEqual(assertSessionSource(source,migrationFingerprint(files.slice(0,-1))),[SESSION_UPGRADE_FILE]);
  for(const invalid of [files,source.slice(1),[...source,"20261212000000_extra.sql"],[...files,"20261211054459_other.sql"]])
    assert.throws(()=>sessionBaselineFiles(invalid));
  assert.throws(()=>assertSessionSource(source,"invalid-digest"));
  assert.doesNotThrow(()=>assertSessionLedger(versions,"before"));
  assert.doesNotThrow(()=>assertSessionLedger(source.map(f=>f.split("_")[0]),"after"));
  for(const invalid of [[],versions.slice(1),versions.slice(0,-1),source.map(f=>f.split("_")[0])])
    assert.throws(()=>assertSessionLedger(invalid,"before"));
});
test("session planning requires a secure baseline and rejects already-applied or drifted catalog",()=>{
  const state={db:"postgres",role:"postgres",helper_exists:false,totp_gate:true,can_read_auth:true,client_auth_read:false,
    anon_auth_read:false,required_auth_columns:9,rls_missing:0,public_definers:0,membership_write:false,helper_secure:false};
  assert.doesNotThrow(()=>assertSessionCatalog(state,"before"));
  assert.doesNotThrow(()=>assertSessionCatalog({...state,helper_exists:true,helper_secure:true},"after"));
  for(const change of [{db:"other"},{role:"anon"},{helper_exists:true},{totp_gate:false},{can_read_auth:false},
    {client_auth_read:true},{anon_auth_read:true},{required_auth_columns:8},{rls_missing:1},{public_definers:1},{membership_write:true}])
    assert.throws(()=>assertSessionCatalog({...state,...change},"before"));
  assert.throws(()=>assertSessionCatalog({...state,helper_exists:true},"after"));
});

import { dashboardPlan, assertDashboardAuthorization, assertDashboardCatalog, assertDashboardResult, assertDashboardCounts } from "./dashboard-upgrade.mjs";
import { SESSION_BASELINE_VERSIONS, NOTICE_UPGRADE_FILE } from "./session-revocation-upgrade.mjs";
test("dashboard scope plans only exact reviewed pending migrations, with safe partial-state recovery",()=>{
  const all=migrationFiles().slice(0,-1),digest=migrationFingerprint(files.slice(0,-1));
  assert.deepEqual(dashboardPlan(all,SESSION_BASELINE_VERSIONS,digest),{phase:"before",pending:[SESSION_UPGRADE_FILE,NOTICE_UPGRADE_FILE]});
  const partial=[...SESSION_BASELINE_VERSIONS,SESSION_UPGRADE_FILE.split("_")[0]];
  assert.deepEqual(dashboardPlan(all,partial,digest),{phase:"session-applied",pending:[NOTICE_UPGRADE_FILE]});
  for(const invalid of [[],SESSION_BASELINE_VERSIONS.slice(1),[...partial,NOTICE_UPGRADE_FILE.split("_")[0]],[...SESSION_BASELINE_VERSIONS,"20261212123456"]])
    assert.throws(()=>dashboardPlan(all,invalid,digest));
  assert.throws(()=>dashboardPlan(all.slice(0,-1),SESSION_BASELINE_VERSIONS,digest));
  assert.throws(()=>dashboardPlan(all,SESSION_BASELINE_VERSIONS,"wrong"));
});
test("dashboard apply requires exact source digest, recovery attestation, and reviewed target",()=>{
  const digest="a".repeat(64),target="rtljrgqwszfaoooawtld";
  assert.doesNotThrow(()=>assertDashboardAuthorization("plan",digest,undefined,undefined,target));
  assert.doesNotThrow(()=>assertDashboardAuthorization("apply",digest,digest,"yes",target));
  for(const args of [["apply",digest,"","yes",target],["apply",digest,"b".repeat(64),"yes",target],
    ["apply",digest,digest,"no",target],["apply",digest,digest,"yes",existing],["plan",digest,undefined,undefined,existing]])
    assert.throws(()=>assertDashboardAuthorization(...args));
});
test("dashboard checks require phase-appropriate session and private notification security and preserve existing counts",()=>{
  const session={db:"postgres",role:"postgres",helper_exists:false,totp_gate:true,can_read_auth:true,client_auth_read:false,
    anon_auth_read:false,required_auth_columns:9,rls_missing:0,public_definers:0,membership_write:false,helper_secure:false};
  const counts={users:7,memberships:7,buildings:5,rooms:88,reservations:18,notifications:40,receipts:4};
  const notice={session_bound:false,notification_rls:true,notification_direct_access:false,predicate_secure:true,
    actor_exists:false,actor_correct:false,actor_excluded:false,counts};
  const access={...verified,users:7};
  assert.deepEqual(assertDashboardCatalog(session,notice,access,"before"),counts);
  const upgraded={...session,helper_exists:true,helper_secure:true};
  assert.deepEqual(assertDashboardCatalog(upgraded,{...notice,session_bound:true},access,"session-applied"),counts);
  const final={...notice,session_bound:true,actor_exists:true,actor_correct:true,actor_excluded:true};
  assert.deepEqual(assertDashboardCatalog(upgraded,final,access,"after"),counts);
  for(const change of [{session_bound:false},{notification_rls:false},{notification_direct_access:true},{predicate_secure:false},
    {actor_exists:false},{actor_correct:false},{actor_excluded:false}])
    assert.throws(()=>assertDashboardCatalog(upgraded,{...final,...change},access,"after"));
  for(const change of [{anon_snapshot:true},{member_snapshot:false},{auth_trigger:false},{realtime_revision:false},{membership_write:true}])
    assert.throws(()=>assertDashboardCatalog(upgraded,final,{...access,...change},"after"));
  const ledger=migrationFiles().slice(0,-1).map(f=>f.split("_")[0]);
  assert.doesNotThrow(()=>assertDashboardResult(ledger,counts,{...counts}));
  assert.throws(()=>assertDashboardResult(ledger.slice(0,-1),counts,counts));
  assert.throws(()=>assertDashboardCounts(counts,{...counts,notifications:39}));
});
