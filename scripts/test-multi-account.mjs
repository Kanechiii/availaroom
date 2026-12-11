// Real Auth/PostgREST/Realtime integration. Disposable local stack ONLY.
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createHmac, randomUUID, randomBytes } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { createClient } from "@supabase/supabase-js";
import {verifyFirstFactor,verifyVerifiedRole} from "./check-hosted-role.mjs";

const check=(condition,label)=>{if(!condition)throw new Error(label);};
const code=e=>/^[A-Z0-9_]{1,40}$/i.test(String(e?.code??""))?e.code:"unknown";
const ok=(result,label)=>{if(result.error)throw new Error(label+" ["+code(result.error)+"]");return result.data;};
const deny=(result,label,expected="42501")=>check(result.error?.code===expected,label+" (expected "+expected+", received "+code(result.error)+")");
const stale=(result,label,message)=>{
  deny(result,label,"PT409");
  check(result.status===409&&result.error?.message===message,label+" did not return the expected HTTP 409 conflict");
};
const clients=[];
let stage="configuration";
function totp(secret,now=Date.now()){
  let bits=0,value=0;const bytes=[];
  for(const ch of secret.toUpperCase().replace(/=+$/,"")){
    const digit="ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(ch);
    check(digit>=0,"Invalid TOTP encoding");
    value=(value<<5)|digit;bits+=5;
    if(bits>=8){bytes.push((value>>>(bits-8))&255);bits-=8;}
  }
  const counter=Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(now/30000)));
  const hash=createHmac("sha1",Buffer.from(bytes)).update(counter).digest();
  return String((hash.readUInt32BE(hash[19]&15)&0x7fffffff)%1000000).padStart(6,"0");
}
async function eventually(fn,label,timeout=30000){
  const end=Date.now()+timeout;
  while(Date.now()<end){if(await fn())return;await sleep(200);}
  throw new Error(label+" timed out");
}
async function run(){
  check(process.env.AVAILAROOM_DISPOSABLE_E2E==="1","Explicit disposable E2E opt-in required");
  check(process.argv.length===3,"Expected local CLI status JSON path");
  const output=JSON.parse(readFileSync(process.argv[2],"utf8"));
  const config=output.env??output;
  const url=new URL(config.API_URL);
  check(url.protocol==="http:"&&["127.0.0.1","localhost"].includes(url.hostname)&&url.port==="54321"&&url.pathname==="/"&&!url.username&&!url.password&&!url.search&&!url.hash,"Refusing non-loopback or unexpected API target");
  const anon=config.ANON_KEY,service=config.SERVICE_ROLE_KEY;
  check(typeof anon==="string"&&typeof service==="string"&&anon!==service,"Missing distinct local API keys");
  // Status-file URLs are validated above, but never used as destinations.
  // Both normal SDK traffic and saved-token checks use this fixed local API.
  const localOrigin="http://127.0.0.1:54321";
  const localFetch=(input,init)=>{
    const requestUrl=new URL(typeof input==="string"?input:input instanceof URL?input.href:input.url);
    check(requestUrl.origin===localOrigin&&!requestUrl.username&&!requestUrl.password,
      "Refusing non-disposable HTTP request");
    return fetch(input,{...init,redirect:"error",credentials:"omit",
      signal:AbortSignal.any([AbortSignal.timeout(15000),...(init?.signal?[init.signal]:[])])});
  };
  // Negative controls run before any credentials are attached.
  for(const target of ["https://example.invalid/","http://127.0.0.1:54322/","http://localhost:54321/","http://user@127.0.0.1:54321/"]){
    let blocked=false;
    try{await localFetch(target);}catch(error){blocked=error.message==="Refusing non-disposable HTTP request";}
    check(blocked,"Outbound destination guard failed");
  }
  const make=(key,accessToken)=>createClient(localOrigin,key,{
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
    global:{fetch:localFetch},
    ...(accessToken?{accessToken}:{}),
  });
  const setup=make(service),guest=make(anon);
  clients.push(setup,guest);
  stage="empty-stack guard";
  const users=ok(await setup.auth.admin.listUsers({page:1,perPage:1}),"List fixture users");
  check(users.users.length===0,"Refusing non-empty Auth project");
  for(const table of ["memberships","buildings","rooms","reservations"]){
    const records=ok(await setup.from(table).select("*").limit(1),"Check empty "+table);
    check(records.length===0,"Refusing non-empty "+table);
  }
  deny(await guest.rpc("operations_snapshot"),"Anonymous snapshot");
  const specs=[["studentA","student"],["studentB","student"],["instructor","instructor"],["security","security"],["admin","admin"],["pending",null],["suspended","admin"]];
  const accounts={};
  let studentACredentials;
  stage="independent passwords and verified TOTP";
  for(const [name,role] of specs){
    const email=name.toLowerCase()+"-"+randomUUID()+"@example.invalid";
    const password=randomBytes(24).toString("base64url")+"Aa1!";
    if(name==="studentA")studentACredentials={email,password}; // Disposable, in-memory only.
    const {user}=ok(await setup.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{role:"admin"}}),"Create "+name);
    if(role)ok(await setup.from("memberships").insert({user_id:user.id,role,status:name==="suspended"?"suspended":"active"}),"Seed "+name+" membership");
    const client=make(anon);clients.push(client);
    const signed=ok(await client.auth.signInWithPassword({email,password}),"Sign in "+name);
    check(signed.user.id===user.id,"Identity mismatch "+name);
    const membership=ok(await client.from("memberships").select("user_id,role,status"),"Read own membership "+name);
    check(membership.length===(role?1:0)&&(!role||(membership[0].user_id===user.id&&membership[0].role===role)),"Membership not isolated "+name);
    const initialId=await verifyFirstFactor(client,name==="pending"||name==="suspended"?name:role);
    check(initialId===user.id,"Role probe identity mismatch "+name);
    deny(await client.rpc("operations_snapshot"),"AAL1 snapshot "+name);
    const factor=ok(await client.auth.mfa.enroll({factorType:"totp",friendlyName:"Disposable authenticator"}),"Enroll "+name);
    const challenge=ok(await client.auth.mfa.challenge({factorId:factor.id}),"Challenge "+name);
    if(Date.now()%30000>27000)await sleep(3200);
    ok(await client.auth.mfa.verify({factorId:factor.id,challengeId:challenge.id,code:totp(factor.totp.secret)}),"Verify "+name);
    const assurance=ok(await client.auth.mfa.getAuthenticatorAssuranceLevel(),"Assurance "+name);
    check(assurance.currentLevel==="aal2","Missing AAL2 "+name);
    const session=ok(await client.auth.getSession(),"Read verified session "+name).session;
    check(session?.user.id===user.id,"Verified session identity mismatch "+name);
    await client.realtime.setAuth(session.access_token);
    await verifyVerifiedRole(client,name==="pending"||name==="suspended"?name:role,initialId);
    accounts[name]={client,id:user.id,name,factorId:factor.id};
    if(name==="pending"||name==="suspended")deny(await client.rpc("operations_snapshot"),"Unapproved AAL2 snapshot "+name);
    else ok(await client.rpc("operations_snapshot"),"Verified snapshot "+name);
  }
  check(new Set(Object.values(accounts).map(a=>a.id)).size===specs.length,"Duplicate account identities");
  const {studentA:A,studentB:B,instructor:I,security:S,admin:D}=accounts;
  const active=[A,B,I,S,D];
  const rpc=(a,name,args)=>a.client.rpc(name,args);
  const snapshot=async a=>ok(await rpc(a,"operations_snapshot"),"Scoped snapshot");
  const reserve=(a,input)=>rpc(a,"submit_room_request",input);
  const decide=(a,r,status)=>rpc(a,"set_reservation_status",{p_reservation_id:r.id,p_status:status,p_expected_updated_at:r.updated_at});
  const condition=(a,room,action,version,reason)=>rpc(a,"change_room_condition",{p_room_id:room,p_action:action,p_version:version,...(reason?{p_reason:reason}:{})});
  const row=(s,id)=>s.reservations.find(r=>r.id===id);
  const observe=(s,id)=>s.conditions.find(r=>r.room_id===id);
  stage="verified inventory and Realtime subscriptions";
  const building=ok(await D.client.from("buildings").insert({campus_name:"Disposable test campus",code:"E2E",name:"Fixture building"}).select("id").single(),"Admin creates building");
  const room=ok(await D.client.from("rooms").insert({building_id:building.id,code:"E2E-101",name:"Fixture room",floor:1,capacity:30}).select("id").single(),"Admin creates room").id;
  check(observe(await snapshot(S),room)?.state==="unknown","New room condition");
  async function subscribe(account){
    // Check the same RLS-protected row that Realtime must authorize.
    const current=ok(await account.client.from("operations_revision").select("id,version").eq("id",1).single(),"Revision read "+account.name);
    check(current.id===1&&Number.isSafeInteger(Number(current.version)),"Invalid revision row "+account.name);
    account.version=0;
    let connected=false,replicationReady=false,channelStatus="JOINING";
    const channel=account.client.channel("e2e-revision-"+randomUUID())
      .on("system",{},payload=>{
        // SUBSCRIBED confirms the channel join, not the Postgres replication listener.
        if(payload.extension==="postgres_changes")replicationReady=payload.status==="ok";
      })
      .on("postgres_changes",{event:"UPDATE",schema:"public",table:"operations_revision",filter:"id=eq.1"},payload=>{
        if(Number(payload.new?.id)===1)account.version=Math.max(account.version,Number(payload.new.version)||0);
      });
    account.channel=channel;
    channel.subscribe(status=>{
      channelStatus=status;
      connected=status==="SUBSCRIBED";
      if(!connected)replicationReady=false;
    });
    try{
      await eventually(()=>connected&&replicationReady,"Postgres Changes readiness "+account.name,60000);
    }catch(error){
      throw new Error(error.message+" (channel="+channelStatus+", replication="+replicationReady+")");
    }
  }
  await Promise.all(active.map(subscribe));
  const receive=async(label)=>{
    const revision=Number((await snapshot(D)).revision);
    check(Number.isSafeInteger(revision)&&revision>0,"Invalid authoritative revision");
    try{
      await eventually(()=>active.every(a=>a.version>=revision),label+" actual WebSocket invalidation");
    }catch(error){
      const missing=active.filter(a=>a.version<revision).map(a=>a.name+":"+a.version).join(",");
      throw new Error(error.message+" (expected="+revision+", missing="+missing+")");
    }
  };
  console.log("PASS shared hosted role verifier exercised with seven real disposable Auth sessions");
  stage="same-role privacy and competing bookings";
  const start=new Date(Date.now()+86400000).toISOString();
  const end=new Date(Date.parse(start)+3600000).toISOString();
  const input=tag=>({p_room_id:room,p_request_key:randomUUID(),p_starts_at:start,p_ends_at:end,p_course:"Private "+tag,p_purpose:"Fictional "+tag});
  const inputA=input("E2E-A"),inputB=input("E2E-B");
  const [idA,idB]=await Promise.all([reserve(A,inputA),reserve(B,inputB)]).then(rs=>rs.map((r,i)=>ok(r,"Student request "+i)));
  check(idA!==idB,"Independent request IDs");
  check(ok(await reserve(A,inputA),"Idempotent request")===idA,"Duplicate request key");
  await receive("Both requests");
  const sa=await snapshot(A),sb=await snapshot(B),si=await snapshot(I),ss=await snapshot(S),sd=await snapshot(D);
  check(sa.reservations.length===1&&row(sa,idA)&&!row(sa,idB),"Student A ownership");
  check(sb.reservations.length===1&&row(sb,idB)&&!row(sb,idA),"Student B ownership");
  check(si.reservations.length===0&&ss.reservations.length===0&&ss.tasks.length===2,"Instructor/Security role scope");
  check(!JSON.stringify(ss).includes("Private E2E")&&ss.tasks.every(t=>!Object.hasOwn(t,"reservation_id")&&!Object.hasOwn(t,"requester_id")),"Security task privacy");
  check(sd.reservations.length===2&&sd.busy.length===0,"Admin pending review");
  check(ok(await B.client.from("reservations").select("id").eq("id",idA),"Direct cross-owner read").length===0,"Direct cross-owner read leaked");
  deny(await decide(A,row(sd,idA),"approved"),"Student self-approval");
  deny(await decide(B,row(sd,idA),"cancelled"),"Foreign cancellation");
  deny(await reserve(S,input("Guard")),"Security reservation");
  deny(await A.client.from("reservations").update({status:"approved"}).eq("id",idA),"Direct reservation status write");
  const outcomes=await Promise.all([decide(D,row(sd,idA),"approved"),decide(D,row(sd,idB),"approved")]);
  check(outcomes.filter(r=>!r.error).length===1&&outcomes.filter(r=>r.error?.code==="23P01").length===1,"Exactly one overlapping approval wins");
  await receive("Approval");
  const approved=await snapshot(D),winner=approved.reservations.find(r=>r.status==="approved"),loser=approved.reservations.find(r=>r.status==="pending");
  check(winner&&loser&&approved.busy.length===1,"Authoritative approved interval");
  for(const a of active)check((await snapshot(a)).busy.length===1,"Approved interval not synchronized");
  stale(await decide(D,row(sd,winner.id),"cancelled"),"Stale reservation version","STALE_RESERVATION");
  stage="physical state and reconnect";
  deny(await condition(A,room,"vacant",0),"Unauthorized physical observation");
  ok(await condition(S,room,"vacant",0),"Security observes vacancy");
  await receive("Vacancy");
  const vacant=await snapshot(A);
  check(observe(vacant,room)?.state==="vacant"&&vacant.busy.length===1,"Vacancy must not release approved interval");
  stale(await condition(S,room,"occupied",0),"Stale condition","STALE_ROOM");
  await B.client.removeChannel(B.channel);
  ok(await condition(S,room,"flag",1,"Water leak"),"Security safety flag");
  await eventually(()=>A.version>vacant.revision,"Other client receives safety flag");
  await subscribe(B);
  check(observe(await snapshot(B),room)?.state==="restricted","Reconnect snapshot recovers missed update");
  deny(await condition(S,room,"clear",2),"Security cannot clear restriction");
  ok(await condition(D,room,"clear",2),"Admin clears restriction");
  await receive("Clearance");
  check(observe(await snapshot(I),room)?.state==="unknown","Clearance must not fabricate vacancy");
  stage="targeted announcements and independent receipts";
  const noticeId=randomUUID();
  const announcement={p_id:noticeId,p_audience:"student",p_title:"Fixture announcement",p_body:"Disposable account scope",p_important:false,p_days:1};
  deny(await rpc(A,"publish_announcement",announcement),"Student cannot publish");
  check(ok(await rpc(D,"publish_announcement",announcement),"Admin publishes")===noticeId,"Announcement ID");
  await receive("Announcement");
  const notice=s=>s.notifications.find(n=>n.id===noticeId);
  check(notice(await snapshot(A))?.read_at===null&&notice(await snapshot(B))?.read_at===null&&!notice(await snapshot(I))&&!notice(await snapshot(S)),"Announcement audience");
  check(ok(await rpc(A,"read_notifications",{p_ids:[noticeId]}),"First receipt")===1,"Receipt count");
  check(ok(await rpc(A,"read_notifications",{p_ids:[noticeId]}),"Repeated receipt")===0,"Receipt retry");
  check(!!notice(await snapshot(A))?.read_at&&notice(await snapshot(B))?.read_at===null,"Receipt isolation between same-role accounts");
  deny(await rpc(I,"read_notifications",{p_ids:[noticeId]}),"Foreign announcement receipt","23514");
  ok(await rpc(D,"withdraw_announcement",{p_id:noticeId}),"Withdraw announcement");
  await receive("Withdrawal");
  check(!notice(await snapshot(A))&&!notice(await snapshot(B)),"Withdrawn announcement remains visible");
  stage="representative-volume concurrent API reads";
  // The disposable-only guard was checked before any fixtures. Bulk seed using
  // trusted setup, but all measured requests use actual isolated public-key sessions.
  const beforeScale=new Map(await Promise.all(active.map(async a=>[a.name,await snapshot(a)])));
  const extraRooms=Array.from({length:199},(_,i)=>({id:randomUUID(),building_id:building.id,code:"LOAD-"+(i+1),name:"Fixture load room "+(i+1),floor:1,capacity:30}));
  ok(await setup.from("rooms").insert(extraRooms),"Seed disposable volume rooms");
  const owners=[A,B,I];
  const records=Array.from({length:2000},(_,i)=>{
    const starts=Date.now()+86400000*(2+Math.floor(i/extraRooms.length));
    return {id:randomUUID(),room_id:extraRooms[i%extraRooms.length].id,requester_id:owners[i%owners.length].id,request_key:randomUUID(),starts_at:new Date(starts).toISOString(),ends_at:new Date(starts+3600000).toISOString(),purpose:"Fictional load fixture",course:"Fixture course"};
  });
  for(let offset=0;offset<records.length;offset+=250){
    ok(await setup.from("reservations").insert(records.slice(offset,offset+250)),"Seed disposable volume requests");
  }
  const expected=new Map(active.map(a=>{
    const previous=beforeScale.get(a.name);
    const own=a===D?records:a===S?[]:records.filter(r=>r.requester_id===a.id);
    return [a.name,{rooms:previous.rooms.length+extraRooms.length,conditions:previous.conditions.length+extraRooms.length,reservations:new Set([...previous.reservations.map(r=>r.id),...own.map(r=>r.id)]),tasks:previous.tasks.length+((a===D||a===S)?records.length:0)}];
  }));
  const metrics=[];
  const benchmark=async a=>{
    const start=performance.now();
    const data=await snapshot(a);
    const ms=performance.now()-start;
    const bytes=Buffer.byteLength(JSON.stringify(data),"utf8");
    const wanted=expected.get(a.name);
    check(data.rooms.length===wanted.rooms&&data.conditions.length===wanted.conditions,"Inventory count at volume "+a.name);
    check(data.reservations.length===wanted.reservations.size&&new Set(data.reservations.map(r=>r.id)).size===wanted.reservations.size&&data.reservations.every(r=>wanted.reservations.has(r.id)),"Reservation scope at volume "+a.name);
    check(data.tasks.length===wanted.tasks,"Task scope at volume "+a.name);
    check(data.tasks.every(t=>!["course","purpose","requester_id","reservation_id"].some(k=>k in t)),"Redacted task projection at volume "+a.name);
    check(data.notifications.length<=100,"Notification response limit");
    check(bytes<=5*1024*1024,"Snapshot response exceeded 5 MiB smoke budget");
    metrics.push({role:a.name,ms,bytes});
  };
  // Warm every role before measuring. Ten bounded rounds, five concurrent
  // independent sessions, no parallel writers during the read-only benchmark.
  await Promise.all(active.map(benchmark));metrics.length=0;
  const wall=performance.now();
  for(let round=0;round<10;round++)await Promise.all(active.map(benchmark));
  const seconds=(performance.now()-wall)/1000;
  const sorted=metrics.map(x=>x.ms).sort((a,b)=>a-b);
  const percentile=p=>sorted[Math.ceil(sorted.length*p)-1];
  const p95=percentile(.95);
  check(metrics.length===50&&p95<=10000,"Snapshot load smoke latency budget exceeded");
  for(const a of active){
    const rows=metrics.filter(x=>x.role===a.name);
    console.log("LOAD role="+a.name+" requests="+rows.length+" max_bytes="+Math.max(...rows.map(x=>x.bytes))+" max_ms="+Math.round(Math.max(...rows.map(x=>x.ms))));
  }
  console.log("PASS volume snapshot load requests=50 concurrency=5 rooms=200 added_requests=2000 p50_ms="+Math.round(percentile(.5))+" p95_ms="+Math.round(p95)+" max_ms="+Math.round(sorted.at(-1))+" requests_per_second="+(50/seconds).toFixed(1));
  stage="live membership revocation with an existing verified session";
  const sessionBefore=ok(await B.client.auth.getSession(),"Student B verified session").session;
  check(sessionBefore?.user.id===B.id,"Student B session missing");
  const suspended=ok(await setup.from("memberships").update({status:"suspended"}).eq("user_id",B.id).select("user_id,status").single(),"Trusted suspension");
  check(suspended.user_id===B.id&&suspended.status==="suspended","Suspension did not take effect");
  const suspendedSession=ok(await B.client.auth.getSession(),"Existing suspended session").session;
  check(suspendedSession?.access_token===sessionBefore.access_token,"Test must retain the original verified token");
  check(ok(await B.client.auth.getUser(),"Suspended identity still authenticated").user?.id===B.id,"Suspension test lost identity");
  deny(await rpc(B,"operations_snapshot"),"Suspended existing AAL2 snapshot");
  check(ok(await B.client.from("reservations").select("id"),"Suspended direct reservation read").length===0,"Suspended account retained reservation access");
  deny(await B.client.from("memberships").update({status:"active"}).eq("user_id",B.id),"Suspended account cannot reactivate itself");
  check(row(await snapshot(A),idA),"Suspension affected another student");
  const restored=ok(await setup.from("memberships").update({status:"active"}).eq("user_id",B.id).select("user_id,status").single(),"Trusted restoration");
  check(restored.user_id===B.id&&restored.status==="active","Restoration did not take effect");
  check(row(await snapshot(B),idB),"Restored membership did not regain scoped access");
  console.log("PASS live membership suspension and restoration without token replacement.");
  stage="same-account session isolation and refresh-token revocation";
  check(!!studentACredentials,"Missing disposable credentials");
  const second=make(anon);clients.push(second);
  const secondSignIn=ok(await second.auth.signInWithPassword(studentACredentials),"Second Student A session");
  studentACredentials=undefined;
  check(secondSignIn.user.id===A.id,"Second session identity mismatch");
  const firstSession=ok(await A.client.auth.getSession(),"First Student A session").session;
  check(firstSession?.refresh_token&&secondSignIn.session?.refresh_token&&firstSession.refresh_token!==secondSignIn.session.refresh_token,"Expected independent refresh tokens");
  deny(await second.rpc("operations_snapshot"),"Second session must independently complete TOTP");
  await A.client.removeChannel(A.channel);
  ok(await A.client.auth.signOut({scope:"local"}),"First Student A logout");
  check(ok(await A.client.auth.getSession(),"Logged out session").session===null,"Logout retained session");
  deny(await rpc(A,"operations_snapshot"),"Logged out snapshot");
  const replay=make(anon);clients.push(replay);
  const revoked=await replay.auth.refreshSession({refresh_token:firstSession.refresh_token});
  check(!!revoked.error&&!revoked.data?.session,"Revoked refresh token issued a session");
  check(ok(await replay.auth.getSession(),"Revoked-token client session").session===null,"Revoked-token client retained a session");
  const stillActive=ok(await second.auth.refreshSession(),"Refresh independent same-account session").session;
  check(stillActive?.user.id===A.id,"Local logout revoked the other session");
  deny(await second.rpc("operations_snapshot"),"Refreshed AAL1 session cannot inherit another session's MFA");
  check(row(await snapshot(B),idB),"Independent Student B session lost");
  console.log("PASS scoped logout, revoked refresh token and independent same-account AAL1 session.");

  // The normal migration and application tests above remain unchanged. Only
  // this isolated stack receives the proposed SQL, after all baseline tests.
  // The candidate is not copied into the migration directory or hosted ledger.
  stage="disposable live-session revocation candidate";
  const dbUrl=new URL(config.DB_URL);
  check(process.env.AVAILAROOM_DISPOSABLE_E2E==="1"&&
    ["postgresql:","postgres:"].includes(dbUrl.protocol)&&
    ["127.0.0.1","localhost"].includes(dbUrl.hostname)&&
    dbUrl.port==="54322"&&dbUrl.pathname==="/postgres"&&
    !dbUrl.search&&!dbUrl.hash&&dbUrl.username==="postgres",
    "Refusing non-disposable database target");
  const candidatePath=fileURLToPath(new URL("../supabase/tests/session_revocation_candidate.sql",import.meta.url));
  const dbEnv=Object.fromEntries(Object.entries(process.env).filter(([name])=>!/^PG/i.test(name)));
  // Reuse the guarded SDK transport, not a raw request constructed from
  // status-file credentials. A token-only client sends exactly the captured
  // JWT without signing in again, refreshing it, or reading auth storage.
  const withToken=async(accessToken)=>{
    check(typeof accessToken==="string"&&accessToken.length>0,"Missing disposable access token");
    const tokenClient=make(anon,async()=>accessToken);
    try{
      const result=await tokenClient.rpc("operations_snapshot");
      return result.status;
    }finally{
      await tokenClient.removeAllChannels();
    }
  };
  const oldStatus=await withToken(firstSession.access_token);
  check([200,401,403].includes(oldStatus),"Unexpected pre-candidate replay response");
  console.log("BASELINE signed-out access token "+(oldStatus===200?"remains usable":"already denied")+" in disposable stack");
  const apply=spawnSync("psql",["-X","-w","-q","-v","ON_ERROR_STOP=1","--dbname",dbUrl.href,"--file",candidatePath],
    {encoding:"utf8",env:dbEnv,timeout:30000});
  check(apply.status===0&&!apply.error,"Disposable revocation candidate install failed");
  // Positive controls must pass; a broken predicate that denies everyone is
  // not a valid fix. Existing signed-in users need no token replacement.
  for(const account of [B,I,S,D]){
    await snapshot(account);
  }
  deny(await second.rpc("operations_snapshot"),"Independent AAL1 session after candidate");
  check([401,403].includes(await withToken(firstSession.access_token)),"Signed-out AAL2 access token retained operations access");
  const factorSession=ok(await B.client.auth.getSession(),"Session before factor removal").session;
  check(factorSession?.user.id===B.id,"Missing factor test session");
  check(await withToken(factorSession.access_token)===200,"Verified token did not pass positive control");
  ok(await B.client.auth.mfa.unenroll({factorId:B.factorId}),"Remove disposable verified TOTP factor");
  check([401,403].includes(await withToken(factorSession.access_token)),"Removed TOTP factor retained operations access");
  await snapshot(I);await snapshot(S);await snapshot(D);
  ok(await second.auth.signOut({scope:"local"}),"Second Student A logout");
  console.log("PASS disposable candidate rejects signed-out and removed-factor access tokens while retaining independent verified sessions and AAL1 denial");
  console.log("PASS real password/TOTP, seven isolated identities, RLS, concurrency, revision WebSockets, reconnect, notifications and logout");
}
try{await run();}
catch(error){console.error("FAIL multi-account E2E at "+stage+": "+(error instanceof Error?error.message:"unexpected error"));process.exitCode=1;}
finally{
  for(const client of clients){
    try{await client.removeAllChannels();}catch{process.exitCode=1;}
    try{await client.auth.stopAutoRefresh();}catch{process.exitCode=1;}
  }
}
