import test from "node:test";
import assert from "node:assert/strict";
import {apiOrigin,hostedInputs,stagingFetch,verifyFirstFactor,verifyVerifiedRole} from "./check-hosted-role.mjs";
const env={AVAILAROOM_HOSTED_ROLE_CHECK:"1",AVAILAROOM_STAGING_PUBLISHABLE_KEY:"sb_publishable_fixture_only",AVAILAROOM_TEST_EMAIL:"fixture@example.invalid",AVAILAROOM_TEST_PASSWORD:"fixture-only-password"};
const args=["node","script","student"];
test("explicit interactive opt-in and only modern publishable key",()=>{
  assert.equal(hostedInputs(env,args,true).expected,"student");
  for(const [e,a,tty] of [[env,args,false],[{...env,AVAILAROOM_HOSTED_ROLE_CHECK:"0"},args,true],[env,["node","script","owner"],true],[{...env,AVAILAROOM_STAGING_PUBLISHABLE_KEY:"sb_secret_fixture"},args,true],[{...env,NODE_TLS_REJECT_UNAUTHORIZED:"0"},args,true]]){
    assert.throws(()=>hostedInputs(e,a,tty));
  }
});
test("request guard permits only exact staging read and Auth paths; no redirects",async()=>{
  let calls=0;
  const f=async(_input,init)=>{calls++;assert.equal(init.redirect,"error");assert.equal(init.credentials,"omit");return new Response("{}");};
  await stagingFetch(apiOrigin+"/rest/v1/memberships?select=user_id",{},f);
  await stagingFetch(apiOrigin+"/rest/v1/rpc/operations_snapshot",{method:"POST"},f);
  await stagingFetch(apiOrigin+"/auth/v1/token?grant_type=password",{method:"POST"},f);
  await stagingFetch(apiOrigin+"/auth/v1/logout?scope=local",{method:"POST"},f);
  for(const [url,method] of [
    ["https://weensoyeliqrxsknpuqa.supabase.co/rest/v1/memberships","GET"],
    [apiOrigin+"/rest/v1/memberships","POST"],
    [apiOrigin+"/auth/v1/admin/users","POST"],
    [apiOrigin+"/auth/v1/signup","POST"],
    [apiOrigin+"/auth/v1/logout?scope=global","POST"],
    [apiOrigin+"/rest/v1/rpc/submit_room_request","POST"]
  ])await assert.rejects(stagingFetch(url,{method},f),/UNSAFE_REQUEST/);
  assert.equal(calls,4);
});
const id="11111111-1111-4111-8111-111111111111";
function fake({role="student",status="active",aal="aal1",totp=false,rows,permissionCode="42501",foreign=[],extra={}}={}){
  const allow=aal==="aal2"&&totp&&status==="active"&&role!==null;
  return {
    auth:{getUser:async()=>({data:{user:{id}}}),mfa:{getAuthenticatorAssuranceLevel:async()=>({data:{currentLevel:aal,nextLevel:"aal2",currentAuthenticationMethods:totp?[{method:"totp"}]:["password"]}})}},
    from(table){return {select(){return {limit:async()=>({data:table==="memberships"?(rows??(role?[{user_id:id,role,status}]:[])):[]}),neq(){return {limit:async()=>({data:foreign})};}};}};},
    rpc:async(name)=>name==="operations_snapshot"&&allow?{data:{revision:1,server_time:"2026-12-10T06:00:00Z",rooms:[],buildings:[],reservations:[],tasks:[],announcements:[],academic_instructors:[],inventory_history:[],...extra}}:name==="admin_operations_report"&&allow&&role==="admin"?{data:{totals:{}}}:{error:{code:permissionCode,message:"private fixture detail"}}
  };
}
test("AAL1 requires exact membership and actual privilege denial, not a network error",async()=>{
  assert.equal(await verifyFirstFactor(fake(),"student"),id);
  assert.equal(await verifyFirstFactor(fake({role:null}),"pending"),id);
  await assert.rejects(verifyFirstFactor(fake({role:"admin"}),"student"),/MEMBERSHIP_MISMATCH/);
  await assert.rejects(verifyFirstFactor(fake({permissionCode:"NETWORK"}),"student"),/SNAPSHOT_NOT_DENIED/);
  await assert.rejects(verifyFirstFactor(fake({rows:[{user_id:"other",role:"student",status:"active"}]}),"student"),/MEMBERSHIP_NOT_ISOLATED/);
});
test("verified role requires TOTP, stable identity, scoped records and admin data boundaries",async()=>{
  for(const role of ["student","instructor","security","admin"])await verifyVerifiedRole(fake({role,aal:"aal2",totp:true}),role,id);
  await verifyVerifiedRole(fake({role:null,aal:"aal2",totp:true}),"pending",id);
  await verifyVerifiedRole(fake({role:"admin",status:"suspended",aal:"aal2",totp:true}),"suspended",id);
  await assert.rejects(verifyVerifiedRole(fake({aal:"aal2"}),"student",id),/VERIFIED_TOTP_REQUIRED/);
  await assert.rejects(verifyVerifiedRole(fake({aal:"aal2",totp:true}),"student","other"),/SESSION_IDENTITY_CHANGED/);
  await assert.rejects(verifyVerifiedRole(fake({aal:"aal2",totp:true,foreign:[{id:"other"}]}),"student",id),/FOREIGN_RESERVATIONS_VISIBLE/);
  await assert.rejects(verifyVerifiedRole(fake({aal:"aal2",totp:true,extra:{announcements:[{}]}}),"student",id),/ADMIN_FIELDS_VISIBLE/);
  await assert.rejects(verifyVerifiedRole(fake({role:"security",aal:"aal2",totp:true,extra:{tasks:[{requester_id:id}]}}),"security",id),/QUEUE_NOT_REDACTED/);
});
