// Operator-only hosted smoke check. Uses normal password/TOTP sessions, never
// privileged credentials or fabricated claims. Application data is read-only.
import {createClient} from "@supabase/supabase-js";
import {pathToFileURL} from "node:url";
import {createInterface} from "node:readline/promises";
import {Writable} from "node:stream";

export const apiOrigin="https://rtljrgqwszfaoooawtld.supabase.co";
const roles=new Set(["student","instructor","security","admin"]);
const expectations=new Set([...roles,"pending","suspended"]);
class RoleCheckError extends Error {}
function requireCheck(condition,code){if(!condition)throw new RoleCheckError(code);}
function data(result,code){requireCheck(result&&!result.error,code);return result.data;}
function denied(result,code){requireCheck(result?.error?.code==="42501",code);}
function empty(result,code){const rows=data(result,code);requireCheck(Array.isArray(rows)&&rows.length===0,code);}
export function hostedInputs(env,argv,interactive){
  requireCheck(interactive&&env.AVAILAROOM_HOSTED_ROLE_CHECK==="1"&&argv.length===3&&env.NODE_TLS_REJECT_UNAUTHORIZED!=="0","EXPLICIT_INTERACTIVE_STAGING_OPT_IN_REQUIRED");
  const expected=argv[2],key=env.AVAILAROOM_STAGING_PUBLISHABLE_KEY,email=env.AVAILAROOM_TEST_EMAIL,password=env.AVAILAROOM_TEST_PASSWORD;
  requireCheck(expectations.has(expected),"INVALID_EXPECTED_ROLE");
  requireCheck(typeof key==="string"&&/^sb_publishable_[A-Za-z0-9_-]{10,200}$/.test(key),"STAGING_PUBLISHABLE_KEY_REQUIRED");
  requireCheck(typeof email==="string"&&email.length<=254&&/^[^\s@]+@[^\s@]+$/.test(email),"TEST_EMAIL_REQUIRED");
  requireCheck(typeof password==="string"&&password.length>=12&&password.length<=128,"TEST_PASSWORD_REQUIRED");
  return {expected,key,email,password};
}
export async function stagingFetch(input,init={},fetcher=fetch){
  let url;
  try{url=new URL(typeof input==="string"||input instanceof URL?input:input.url);}
  catch{throw new RoleCheckError("UNSAFE_REQUEST_TARGET");}
  requireCheck(url.origin===apiOrigin&&!url.username&&!url.password&&!url.hash,"UNSAFE_REQUEST_TARGET");
  // Explicit paths/methods only. No generic database writes, admin calls,
  // new account creation, factor enrollment, password changes or webhooks.
  const method=(init.method??(input instanceof Request?input.method:"GET")).toUpperCase();
  const authPath=(
    (method==="POST"&&url.pathname==="/auth/v1/token"&&url.search==="?grant_type=password")||
    (method==="GET"&&["/auth/v1/user","/auth/v1/.well-known/jwks.json"].includes(url.pathname))||
    (method==="POST"&&/^\/auth\/v1\/factors\/[0-9a-f-]{36}\/(?:challenge|verify)$/i.test(url.pathname))||
    (method==="POST"&&url.pathname==="/auth/v1/logout"&&url.searchParams.get("scope")==="local")
  );
  const readPath=method==="GET"&&["/rest/v1/memberships","/rest/v1/buildings","/rest/v1/rooms","/rest/v1/reservations"].includes(url.pathname);
  const readRpc=method==="POST"&&["/rest/v1/rpc/operations_snapshot","/rest/v1/rpc/admin_operations_report"].includes(url.pathname);
  requireCheck(authPath||readPath||readRpc,"UNSAFE_REQUEST_PATH");
  try{
    return await fetcher(input,{...init,redirect:"error",credentials:"omit",cache:"no-store",signal:AbortSignal.any([AbortSignal.timeout(15000),...(init.signal?[init.signal]:[])])});
  }catch{throw new RoleCheckError("STAGING_NETWORK_OR_REDIRECT");}
}
async function identityAndMembership(client,expected){
  requireCheck(expectations.has(expected),"INVALID_EXPECTED_ROLE");
  const u=data(await client.auth.getUser(),"IDENTITY_UNVERIFIED")?.user;
  requireCheck(typeof u?.id==="string"&&/^[0-9a-f-]{36}$/i.test(u.id),"IDENTITY_UNVERIFIED");
  const rows=data(await client.from("memberships").select("user_id,role,status").limit(2),"MEMBERSHIP_QUERY_FAILED");
  requireCheck(Array.isArray(rows),"MEMBERSHIP_RESPONSE_INVALID");
  if(expected==="pending")requireCheck(rows.length===0,"MEMBERSHIP_MISMATCH");
  else{
    requireCheck(rows.length===1&&rows[0].user_id===u.id&&roles.has(rows[0].role),"MEMBERSHIP_NOT_ISOLATED");
    requireCheck(expected==="suspended"?rows[0].status==="suspended":rows[0].status==="active"&&rows[0].role===expected,"MEMBERSHIP_MISMATCH");
  }
  return u.id;
}
async function denyOperationalReads(client){
  denied(await client.rpc("operations_snapshot"),"SNAPSHOT_NOT_DENIED");
  for(const table of ["buildings","rooms","reservations"]){
    empty(await client.from(table).select("id").limit(1),"PROTECTED_ROWS_VISIBLE");
  }
}
export async function verifyFirstFactor(client,expected){
  const id=await identityAndMembership(client,expected);
  const assurance=data(await client.auth.mfa.getAuthenticatorAssuranceLevel(),"ASSURANCE_QUERY_FAILED");
  requireCheck(assurance?.currentLevel==="aal1","EXPECTED_FRESH_AAL1");
  await denyOperationalReads(client);
  return id;
}
export async function verifyVerifiedRole(client,expected,previousId){
  const id=await identityAndMembership(client,expected);
  requireCheck(id===previousId,"SESSION_IDENTITY_CHANGED");
  const a=data(await client.auth.mfa.getAuthenticatorAssuranceLevel(),"ASSURANCE_QUERY_FAILED");
  requireCheck(a?.currentLevel==="aal2"&&a.nextLevel==="aal2"&&Array.isArray(a.currentAuthenticationMethods)&&a.currentAuthenticationMethods.some(m=>m==="totp"||m?.method==="totp"),"VERIFIED_TOTP_REQUIRED");
  if(expected==="pending"||expected==="suspended"){await denyOperationalReads(client);return;}
  const s=data(await client.rpc("operations_snapshot"),"ACTIVE_SNAPSHOT_FAILED");
  requireCheck(s&&Number.isSafeInteger(Number(s.revision))&&typeof s.server_time==="string","SNAPSHOT_RESPONSE_INVALID");
  for(const key of ["rooms","buildings","reservations","tasks","announcements","academic_instructors","inventory_history"]){
    requireCheck(Array.isArray(s[key]),"SNAPSHOT_RESPONSE_INVALID");
  }
  if(expected!=="admin"){
    requireCheck(["announcements","academic_instructors","inventory_history"].every(k=>s[k].length===0),"ADMIN_FIELDS_VISIBLE");
  }
  if(expected==="student"||expected==="instructor"){
    empty(await client.from("reservations").select("id").neq("requester_id",id).limit(1),"FOREIGN_RESERVATIONS_VISIBLE");
  }
  if(expected==="security"){
    requireCheck(s.reservations.length===0,"SECURITY_RESERVATIONS_VISIBLE");
    empty(await client.from("reservations").select("id").limit(1),"SECURITY_RESERVATIONS_VISIBLE");
  }
  requireCheck(s.tasks.every(t=>t&&typeof t==="object"&&!["reservation_id","requester_id","course","purpose"].some(k=>Object.hasOwn(t,k))),"QUEUE_NOT_REDACTED");
  const stamp=new Date(s.server_time);
  requireCheck(Number.isFinite(stamp.getTime()),"SNAPSHOT_TIME_INVALID");
  const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Manila",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(stamp);
  const part=type=>parts.find(p=>p.type===type)?.value;
  const day=part("year")+"-"+part("month")+"-"+part("day");
  const report=await client.rpc("admin_operations_report",{p_start:day,p_end:day,p_building_id:null});
  if(expected==="admin"){
    const value=data(report,"ADMIN_REPORT_FAILED");
    requireCheck(value&&typeof value==="object"&&!Array.isArray(value),"ADMIN_REPORT_RESPONSE_INVALID");
  }else denied(report,"ADMIN_REPORT_NOT_DENIED");
}
async function promptTotp(){
  const output=new Writable({write(_chunk,_encoding,done){done();}});
  const reader=createInterface({input:process.stdin,output,terminal:true,historySize:0});
  const abort=new AbortController();
  const interrupt=()=>abort.abort();
  reader.on("SIGINT",interrupt);
  const timer=setTimeout(interrupt,90000);
  process.stderr.write("Enter a current six-digit authenticator code (input hidden): ");
  try{return (await reader.question("",{signal:abort.signal})).trim();}
  catch{throw new RoleCheckError("TOTP_INPUT_CANCELLED_OR_EXPIRED");}
  finally{clearTimeout(timer);reader.close();output.end();process.stderr.write("\n");}
}
async function main(){
  let client=null,signedIn=false,failed=false;
  try{
    const input=hostedInputs(process.env,process.argv,Boolean(process.stdin.isTTY&&process.stderr.isTTY));
    delete process.env.AVAILAROOM_TEST_PASSWORD;
    delete process.env.AVAILAROOM_TEST_EMAIL;
    client=createClient(apiOrigin,input.key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:stagingFetch}});
    const signed=await client.auth.signInWithPassword({email:input.email,password:input.password});
    input.password="";
    input.email="";
    data(signed,"PASSWORD_SIGN_IN_FAILED");
    signedIn=true;
    const id=await verifyFirstFactor(client,input.expected);
    console.log("PASS FRESH_AAL1_AND_MEMBERSHIP_BOUNDARY");
    const factors=data(await client.auth.mfa.listFactors(),"TOTP_FACTOR_QUERY_FAILED");
    const verified=factors.totp?.filter(f=>f.status==="verified");
    requireCheck(Array.isArray(verified)&&verified.length===1,"ONE_EXISTING_VERIFIED_TOTP_FACTOR_REQUIRED");
    const code=await promptTotp();
    requireCheck(/^\d{6}$/.test(code),"INVALID_TOTP_INPUT");
    data(await client.auth.mfa.challengeAndVerify({factorId:verified[0].id,code}),"TOTP_VERIFICATION_FAILED");
    await verifyVerifiedRole(client,input.expected,id);
    console.log("PASS VERIFIED_TOTP_ROLE_BOUNDARY "+input.expected);
  }catch(error){
    failed=true;
    console.error("BLOCKED "+(error instanceof RoleCheckError?error.message:"ROLE_PROBE_FAILED"));
  }finally{
    delete process.env.AVAILAROOM_TEST_PASSWORD;
    delete process.env.AVAILAROOM_TEST_EMAIL;
    if(signedIn){
      try{
        data(await client.auth.signOut({scope:"local"}),"LOCAL_SIGNOUT_FAILED");
        requireCheck(data(await client.auth.getSession(),"LOCAL_SESSION_CHECK_FAILED")?.session===null,"LOCAL_SESSION_REMAINS");
        console.log("PASS LOCAL_SESSION_CLEARED");
      }catch{failed=true;console.error("BLOCKED LOCAL_SIGNOUT_UNCONFIRMED");}
    }
  }
  if(!failed)console.log("PASS hosted role smoke check; cross-account fixture and browser acceptance still required.");
  process.exitCode=failed?1:0;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)await main();
