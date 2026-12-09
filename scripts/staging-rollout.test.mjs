import { test } from "node:test";
import assert from "node:assert/strict";
import { assertEmpty, assertPlan, assertVerified, migrationFiles, validateTarget } from "./staging-rollout.mjs";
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
const files=migrationFiles(), versions=files.map(f=>f.split("_")[0]);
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
