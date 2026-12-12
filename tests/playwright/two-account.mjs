// Real browser + real disposable Supabase. Never point this runner at hosting.
// No screenshots, traces, exported cookies, or logs containing credentials.
import {readFileSync} from "node:fs";
import {createHmac,randomBytes,randomUUID} from "node:crypto";
import {setTimeout as sleep} from "node:timers/promises";
import {createClient} from "@supabase/supabase-js";
import {createServer} from "vite";
import {chromium} from "playwright-core";

const app="http://127.0.0.1:4173";
const api="http://127.0.0.1:54321";
const check=(v,label)=>{if(!v)throw new Error(label);};
const ok=(r,label)=>{check(!r.error,label);return r.data;};
let stage="configuration",browser,server;
const contexts=[],clients=[];
const errors=[];
function totp(secret,now=Date.now()){
  let bits=0,value=0;const bytes=[];
  for(const ch of secret.toUpperCase().replace(/=+$/,"")){
    const digit="ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(ch);
    check(digit>=0,"Invalid fictional TOTP encoding");
    value=(value<<5)|digit;bits+=5;
    if(bits>=8){bytes.push((value>>>(bits-8))&255);bits-=8;}
  }
  const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(Math.floor(now/30000)));
  const hash=createHmac("sha1",Buffer.from(bytes)).update(counter).digest();
  return String((hash.readUInt32BE(hash[19]&15)&0x7fffffff)%1000000).padStart(6,"0");
}
async function waitFor(predicate,label,ms=25000){
  const end=Date.now()+ms;
  while(Date.now()<end){if(await predicate())return;await sleep(150);}
  throw new Error(label);
}
const visible=(p,s)=>p.locator(s).first().isVisible();
const text=(p,s,t)=>p.locator(s).filter({hasText:t}).first().isVisible();
async function see(p,s,t){await waitFor(()=>text(p,s,t),"Expected visible "+t);}
async function ready(p,role){
  await p.locator('.workspace[data-screen="'+role+'"] .ops-workspace').waitFor({state:"visible",timeout:40000});
  await p.locator('.ops-sync[data-status="live"], .ops-sync[data-status="polling"]').waitFor({state:"visible",timeout:40000});
}
async function inbox(p){
  await p.locator(".notif-trigger").click();
  await p.locator(".notif-open-inbox").click();
  await p.locator(".ops-notice-list").first().waitFor();
}
async function nav(p,label){await p.locator("#dashboard-sidebar nav").getByRole("button",{name:label,exact:false}).click();}
async function confirm(p,button){
  await button.click();
  await p.locator("dialog.ops-confirm[open]").getByRole("button",{name:"Confirm action",exact:true}).click();
  await p.locator("dialog.ops-confirm[open]").waitFor({state:"hidden"});
  await p.locator('.ops-status[role="status"]').waitFor({state:"hidden"});
}
// After an auth-gated reload, requestedScreen is "auto". Signing out
// can therefore land on the public home page rather than the login form.
// Exercise the real navigation; never reset browser storage or bypass auth.
async function openSignIn(p){
  const email=".login-page input[type=email]";
  const entry=".hero-actions .btn-glass";
  await waitFor(async()=>await visible(p,email)||await visible(p,entry),"Sign-in entry unavailable");
  if(!await visible(p,email))await p.locator(entry).click();
  await p.locator(email).waitFor({state:"visible"});
}
async function logOut(p){
  if(await visible(p,".workspace")){
    await p.locator(".profile-chip-btn").click();
    await p.locator(".profile-menu-foot .logout-item").click();
  }
  else await p.getByRole("button",{name:"Sign out",exact:true}).click();
  await p.locator(".workspace[data-screen]").waitFor({state:"hidden"});
  await openSignIn(p);
}
async function logIn(p,a,expected){
  if(p.url()==="about:blank")await p.goto(app+"/",{waitUntil:"domcontentloaded"});
  await openSignIn(p);
  await p.locator(".login-page input[type=email]").fill(a.email);
  await p.locator('.login-page input[autocomplete="current-password"]').fill(a.password);
  await p.locator(".login-card button[type=submit]").click();
  if(expected==="suspended"||expected==="pending"){
    await see(p,".login-page h1",expected==="pending"?"Access approval required":"Access is suspended");
    check(await p.locator(".workspace[data-screen]").count()===0,"Unapproved role visible");
    return;
  }
  await p.locator(".staff-mfa").waitFor({state:"visible"});
  check(await p.locator(".workspace[data-screen]").count()===0,"Dashboard visible before TOTP");
  const input=p.locator('.staff-mfa input[autocomplete="one-time-code"]');
  await waitFor(()=>input.isEnabled(),"Authenticator input unavailable");
  // Use a fresh genuine code; do not race the 30-second rollover.
  if(Date.now()%30000>25000)await sleep(6000);
  await input.fill(totp(a.secret));
  await p.getByRole("button",{name:"Verify and continue",exact:true}).click();
  await ready(p,expected);
}
const manila=ms=>new Date(ms+8*3600000).toISOString().slice(0,16);
const record=(p,title)=>p.locator(".ops-record").filter({hasText:title});
async function request(p,title,room,start,end){
  await nav(p,(await p.locator(".workspace").getAttribute("data-screen"))==="instructor"?"Academic booking":"Request a room");
  const f=p.locator(".ops-booking[open] .ops-form");
  await f.getByRole("combobox",{name:"Room",exact:true}).selectOption(room);
  await f.locator('input[type="datetime-local"]').nth(0).fill(start);
  await f.locator('input[type="datetime-local"]').nth(1).fill(end);
  await f.locator('input[maxlength="120"]').fill(title);
  await f.locator("textarea").fill("Fictional private purpose "+title);
  await f.getByRole("button",{name:"Submit"}).click();
  await see(p,".ops-record",title);
  await see(p,".ops-record","Pending");
}
async function main(){
  check(process.env.AVAILAROOM_DISPOSABLE_E2E==="1"&&process.env.AVAILAROOM_DISPOSABLE_BROWSER_E2E==="1"&&process.argv.length===3,"Explicit disposable browser opt-in required");
  const output=JSON.parse(readFileSync(process.argv[2],"utf8"));
  const cfg=output.env??output;
  const url=new URL(cfg.API_URL);
  check(url.origin===api&&url.pathname==="/"&&!url.username&&!url.password&&!url.search&&!url.hash,"Refusing non-disposable API target");
  const pub=cfg.PUBLISHABLE_KEY;
  const service=cfg.SERVICE_ROLE_KEY;
  check(typeof pub==="string"&&/^sb_publishable_[A-Za-z0-9_-]+$/.test(pub)&&typeof service==="string"&&pub!==service,"Missing local modern publishable or service key");
  const make=key=>{
    const c=createClient(api,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch:(input,init)=>fetch(input,{...init,redirect:"error",signal:AbortSignal.any([AbortSignal.timeout(15000),...(init?.signal?[init.signal]:[])])})}});
    clients.push(c);return c;
  };
  const setup=make(service);
  stage="empty-stack guard";
  check(ok(await setup.auth.admin.listUsers({page:1,perPage:1}),"List users").users.length===0,"Nonempty Auth project");
  for(const table of ["memberships","buildings","rooms","reservations"])check(ok(await setup.from(table).select("*").limit(1),"Read empty table").length===0,"Nonempty "+table);
  const accounts=[];
  stage="provision two fictional identities and existing TOTP factors";
  for(const [index,role] of [[0,"student"],[1,"admin"]]){
    const a={email:"browser-"+randomUUID()+"@example.invalid",password:randomBytes(24).toString("base64url")+"Aa1!"};
    const {user}=ok(await setup.auth.admin.createUser({email:a.email,password:a.password,email_confirm:true,user_metadata:{display_name:"Browser fixture "+(index+1)}}),"Create user");
    a.id=user.id;
    ok(await setup.from("memberships").insert({user_id:a.id,role,status:"active"}),"Create membership");
    const c=make(pub);ok(await c.auth.signInWithPassword({email:a.email,password:a.password}),"Fixture initial password");
    const factor=ok(await c.auth.mfa.enroll({factorType:"totp",friendlyName:"Disposable browser authenticator"}),"Enroll TOTP");
    a.secret=factor.totp.secret;
    if(Date.now()%30000>25000)await sleep(6000);
    ok(await c.auth.mfa.challengeAndVerify({factorId:factor.id,code:totp(a.secret)}),"Initial TOTP verification");
    ok(await c.auth.signOut({scope:"local"}),"Close setup session");
    accounts.push(a);
  }
  const [A,B]=accounts;
  check(A.id!==B.id,"Distinct account identities required");
  const rotate=async(a,role,status="active")=>{
    const row=ok(await setup.from("memberships").update({role,status}).eq("user_id",a.id).select("user_id,role,status").single(),"Rotate exact test membership");
    check(row.user_id===a.id&&row.role===role&&row.status===status,"Role rotation mismatch");
  };
  stage="start actual application and isolated browsers";
  // No service key or hosted values enter Vite. Refuse unrelated VITE variables.
  for(const name of Object.keys(process.env))check(!/^VITE_/.test(name),"Unexpected inherited VITE variable");
  process.env.VITE_SUPABASE_URL=api;
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY=pub;
  process.env.VITE_APP_URL=app+"/";
  server=await createServer({envDir:false,server:{host:"127.0.0.1",port:4173,strictPort:true},logLevel:"silent"});
  await server.listen();
  browser=await chromium.launch({executablePath:"/usr/bin/google-chrome",headless:true,args:["--no-sandbox","--disable-dev-shm-usage","--disable-background-networking"]});
  async function page(){
    const context=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:"reduce",timezoneId:"Asia/Manila",serviceWorkers:"block"});
    contexts.push(context);
    await context.route("**/*",route=>{
      const u=new URL(route.request().url());
      return [app,api].includes(u.origin)?route.continue():route.abort();
    });
    await context.routeWebSocket("**/*",ws=>{
      const u=new URL(ws.url());
      if(u.origin==="ws://127.0.0.1:54321"||u.origin==="ws://127.0.0.1:4173")ws.connectToServer();
      else ws.close({code:1000,reason:"Non-local connection blocked"});
    });
    const p=await context.newPage();p.setDefaultTimeout(15000);p.on("pageerror",()=>errors.push(stage));return p;
  }
  const a=await page(),b=await page();
  stage="round 1: student/admin password and TOTP login";
  await logIn(a,A,"student");await logIn(b,B,"admin");
  console.log("PASS R1 independent password/TOTP login and mandatory MFA gates");
  // Students land on the map. Watch the directory before the admin writes
  // so the new rooms must appear without a reload or another navigation.
  stage="round 1: open student directory";
  await nav(a,"Campus Directory");
  await see(a,".ops-panel","No active rooms are registered.");
  stage="round 1: register inventory using admin UI";
  await nav(b,"Room inventory");
  const buildingForm=b.locator(".ops-inventory form").nth(0);
  await buildingForm.getByLabel("Campus name").fill("Fictional Playwright campus");
  await buildingForm.getByLabel("Building code").fill("PW-BLDG");
  await buildingForm.getByLabel("Building name").fill("Playwright Building");
  await buildingForm.getByRole("button",{name:"Register building"}).click();
  await waitFor(async()=>await b.locator(".ops-inventory form").nth(1).locator("select option").count()===2,"Building not available");
  const building=ok(await setup.from("buildings").select("id").eq("code","PW-BLDG").single(),"Read created building");
  for(const [code,capacity] of [["PW-101",30],["PW-102",40]]){
    const form=b.locator(".ops-inventory form").nth(1);
    await form.locator("select").selectOption(building.id);
    await form.getByLabel("Room code").fill(code);
    await form.getByLabel("Room name").fill("Playwright "+code);
    await form.getByLabel("Floor",{exact:true}).fill("1");
    await form.getByLabel("Capacity (optional)").fill(String(capacity));
    await form.getByRole("button",{name:"Register room"}).click();
    await waitFor(async()=>!!ok(await setup.from("rooms").select("id").eq("code",code).maybeSingle(),"Read created room"),"Room not saved");
    await b.locator('.ops-status[role="status"]').waitFor({state:"hidden"});
  }
  const rooms=ok(await setup.from("rooms").select("id,code").order("code"),"Read rooms");
  check(rooms.length===2,"Expected exactly two rooms");
  stage="round 1: verify student directory updates";
  for(const room of rooms)await see(a,`.ops-room[data-room-id="${room.id}"]`,room.code);
  console.log("PASS R1 administrator inventory and student directory");
  stage="round 1: submit, review, approve and overlapping conflict";
  const start=Date.now()+2*3600000,end=start+3600000;
  await request(a,"PW private A",rooms[0].id,manila(start),manila(end));
  await request(a,"PW overlap A",rooms[0].id,manila(start),manila(end));
  await nav(b,"Reservation review");
  await see(b,".ops-record","PW private A");await see(b,".ops-record","PW overlap A");
  await confirm(b,record(b,"PW private A").getByRole("button",{name:"Approve",exact:true}));
  await see(b,'.ops-record:has-text("PW private A")',"Approved");
  await see(a,'.ops-record:has-text("PW private A")',"Approved");
  await waitFor(async()=>await record(b,"PW overlap A").locator("[data-approval-blocked]").isVisible()&&await record(b,"PW overlap A").getByRole("button",{name:"Approve",exact:true}).count()===0,"Overlapping approval not blocked");
  const rows=ok(await setup.from("reservations").select("id,course,status").order("course"),"Read reservation statuses");
  check(rows.length===2&&rows.filter(x=>x.status==="approved").length===1,"Exactly one approved overlap expected");
  // The browser hides overlapping approvals; the independent real API suite
  // separately races competing approvals and verifies SQLSTATE 23P01.
  console.log("PASS R1 actual submit/approval, cross-context update and overlap UI guard");
  stage="round 1: admin reports and targeted notice";
  await nav(b,"Reports and analytics");await b.locator("[data-report-generate]").click();
  await b.locator(".ops-report-kpis").waitFor({state:"visible"});
  await waitFor(()=>b.locator("[data-report-export]").isEnabled(),"Report export not enabled");
  await inbox(b);
  await see(b,".ops-notice","Reservation requested");
  check(await b.locator(".ops-notice").filter({hasText:"Reservation approved"}).count()===0,"Admin received own approval");
  await b.locator("[data-announcement-audience]").selectOption("student");
  await b.locator("[data-announcement-title]").fill("Playwright notice");
  await b.locator("[data-announcement-body]").fill("Fictional student audience");
  await b.locator("[data-announcement-verify]").check();
  await b.getByRole("button",{name:"Publish announcement",exact:true}).click();
  await see(b,".ops-announcement","Playwright notice");
  await inbox(a);
  check(await a.locator(".ops-notice").filter({hasText:"Reservation requested"}).count()===0,"Owner received own submission");
  await see(a,".ops-notice","Reservation approved");
  await see(a,".ops-record","Playwright notice");
  console.log("PASS R1 aggregate report and targeted announcement");
  stage="round 2: rotate B to security and verify redacted queue";
  await logOut(b);await rotate(B,"security");await logIn(b,B,"security");
  await see(b,".ops-record","PW overlap A");
  check(await record(b,"PW private A").count()===0,"Security saw completed review");
  await confirm(b,record(b,"PW overlap A").getByRole("button",{name:"Reject",exact:true}));
  await record(b,"PW overlap A").waitFor({state:"detached"});
  await nav(b,"Room inspections");
  check(await b.locator("#dashboard-sidebar nav").getByRole("button",{name:"Room inventory"}).count()===0,"Security has inventory navigation");
  const queue=b.locator('.ops-room:has-text("PW-101")').first();
  await confirm(b,queue.getByRole("button",{name:"Confirm vacancy",exact:true}));
  await see(b,'.ops-room:has-text("PW-101")',"Verified vacant");
  check(ok(await setup.from("reservations").select("status").eq("course","PW private A").single(),"Check retained booking").status==="approved","Vacancy released booking");
  await confirm(b,queue.getByRole("button",{name:"Confirm occupied",exact:true}));
  await see(b,'.ops-room:has-text("PW-101")',"Verified occupied");
  await queue.getByRole("button",{name:"Flag room",exact:true}).click();
  const flagForm=b.locator(".ops-flag-dialog[open]");
  await flagForm.getByRole("combobox",{name:"Reason",exact:true}).selectOption("Aircon maintenance");
  await flagForm.getByRole("button",{name:"Submit",exact:true}).click();
  await see(b,'.ops-room:has-text("PW-101")',"Safety restricted");
  await nav(a,"Campus Directory");await see(a,'.ops-room:has-text("PW-101")',"Safety restricted");
  await waitFor(async()=>await a.locator('.ops-room:has-text("PW-101") .btn-primary').count()===0,"Restricted room remained bookable");
  console.log("PASS R2 security vacancy/occupancy/restriction, private queue and student safety guard");
  stage="round 3: rotate B to instructor";
  await logOut(b);await rotate(B,"instructor");await logIn(b,B,"instructor");
  await nav(b,"My class schedule");await see(b,".ops-panel h2","My class schedule");
  check(await b.locator("#dashboard-sidebar nav").getByRole("button",{name:"Room inventory"}).count()===0,"Instructor has inventory navigation");
  await request(b,"PW private B",rooms[1].id,manila(start+7200000),manila(end+7200000));
  check(!(await b.locator(".ops-record").allTextContents()).join(" ").includes("PW private A"),"Instructor saw foreign reservation");
  console.log("PASS R3 instructor dashboard, schedule and own academic booking");
  stage="round 4: two students and independent reservation visibility";
  await logOut(b);await rotate(B,"student");await logIn(b,B,"student");
  await nav(b,"My reservations");await see(b,".ops-record","PW private B");
  check(!(await b.locator(".ops-record").allTextContents()).join(" ").includes("PW private A"),"Student B saw student A data");
  await nav(a,"My reservations");await see(a,".ops-record","PW private A");
  check(!(await a.locator(".ops-record").allTextContents()).join(" ").includes("PW private B"),"Student A saw student B data");
  await confirm(b,record(b,"PW private B").getByRole("button",{name:"Cancel reservation",exact:true}));
  await record(b,"PW private B").waitFor({state:"detached"});
  await b.locator(".booking-switch").getByRole("button",{name:/History/}).click();
  await see(b,'.ops-record:has-text("PW private B")',"Cancelled");
  check(ok(await setup.from("reservations").select("status").eq("course","PW private B").single(),"Read cancellation").status==="cancelled","Cancellation not persisted");
  console.log("PASS R4 independent same-role reservation privacy and cancellation");
  stage="round 4: offline guard, reconnect and mobile layout";
  await nav(a,"Campus Directory");
  const requestButtons=a.locator(".ops-room .btn-primary");
  check(await requestButtons.count()>0,"No room actions for offline test");
  await contexts[0].setOffline(true);
  await a.locator('.ops-sync[data-status="offline"]').waitFor({state:"visible"});
  check(await requestButtons.count()===0,"Offline request allowed");
  await contexts[0].setOffline(false);await ready(a,"student");
  await a.setViewportSize({width:390,height:844});
  check(await a.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"Mobile horizontal overflow");
  await a.setViewportSize({width:1440,height:900});
  console.log("PASS R4 offline write gating, reconnect and 390px viewport");
  stage="round 5: suspend an authenticated account and revalidate on reload";
  // Suspension while B is still authenticated must block access. Reload
  // revalidates the actual membership; direct API denial is in the API suite.
  await rotate(B,"student","suspended");await b.reload({waitUntil:"domcontentloaded"});
  await see(b,".login-page h1","Access is suspended");
  check(await b.locator(".workspace[data-screen]").count()===0,"Suspended workspace visible");
  stage="round 5: sign out from suspended screen after reload";
  await logOut(b);
  stage="round 5: suspended password sign-in cannot open a workspace";
  await logIn(b,B,"suspended");
  stage="round 5: sign out from suspended password session";
  await logOut(b);
  stage="round 5: absent membership requires approval";
  ok(await setup.from("memberships").delete().eq("user_id",B.id),"Remove only disposable B membership");
  await logIn(b,B,"pending");
  stage="round 5: sign out from pending approval screen";
  await logOut(b);
  stage="round 5: restore active membership and verify student access";
  ok(await setup.from("memberships").insert({user_id:B.id,role:"student",status:"active"}),"Restore disposable B");
  await logIn(b,B,"student");await ready(a,"student");
  stage="round 5: restore original administrator role and verify independent student session";
  await logOut(b);await rotate(B,"admin");await logIn(b,B,"admin");await ready(a,"student");
  stage="round 5: independent logout";
  await logOut(b);await ready(a,"student");await logOut(a);
  console.log("PASS R5 suspension, pending gate, restoration and independent logout");
  stage="final evidence";
  check(errors.length===0,"Uncaught browser JavaScript error");
  console.log("PASS all five two-account Playwright rounds using real disposable Auth, TOTP, PostgREST and application UI");
}
try{await main();}
catch(error){
  // Do not print Playwright call logs, HTTP bodies, input values or stack traces.
  // Fixed stage names are sufficient to identify the failing workflow.
  console.error("FAIL Playwright two-account rounds at "+stage+" ("+(error?.name==="TimeoutError"?"bounded wait expired":"assertion or operation failed")+")");
  process.exitCode=1;
}finally{
  for(const c of contexts)try{await c.close();}catch{process.exitCode=1;}
  if(browser)try{await browser.close();}catch{process.exitCode=1;}
  if(server)try{await server.close();}catch{process.exitCode=1;}
  for(const c of clients)try{await c.removeAllChannels();await c.auth.stopAutoRefresh();}catch{process.exitCode=1;}
  delete process.env.VITE_SUPABASE_URL;delete process.env.VITE_SUPABASE_PUBLISHABLE_KEY;delete process.env.VITE_APP_URL;
}
