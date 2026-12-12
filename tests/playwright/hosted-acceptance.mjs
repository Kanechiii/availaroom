// Operator-run hosted browser acceptance. No privileged keys, exported
// cookies, stored credentials, screenshots, traces or hosted reset/seed.
// The exact reviewed staging candidate is intentionally pinned.
import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {createInterface} from "node:readline/promises";
import {setTimeout as sleep} from "node:timers/promises";
import {pathToFileURL} from "node:url";

export const origin="https://availaroom-staging.vercel.app";
export const api="https://rtljrgqwszfaoooawtld.supabase.co";
export const build="dc278ad83202ada7a0d41b5cabe80bfaf8b2303a";
export const asset="/assets/index-Bm1CSgHX.js";
const roles=new Set(["admin","student","security","instructor"]);
function check(value){if(!value)throw new Error("CHECK_FAILED");}
export function options(args,env,tty){
  check(tty&&env.AVAILAROOM_HOSTED_ACCEPTANCE==="1"&&env.CI!=="true"&&env.CI!=="1"&&!env.DEBUG&&!env.PWDEBUG&&env.NODE_TLS_REJECT_UNAUTHORIZED!=="0");
  check(Array.isArray(args)&&new Set(args).size===args.length);
  check(args.every(a=>["--fixtures","--chrome","--security","--instructor"].includes(a)));
  check(!(args.includes("--security")&&args.includes("--instructor")));
  check(!args.includes("--fixtures")||(!args.includes("--security")&&!args.includes("--instructor")));
  return {fixtures:args.includes("--fixtures"),channel:args.includes("--chrome")?"chrome":"msedge",single:args.includes("--security")?"security":args.includes("--instructor")?"instructor":null};
}
export function targetAllowed(url){
  let u;
  try{u=new URL(url);}catch{return false;}
  if(u.protocol!=="https:"&&u.protocol!=="wss:")return ["about:","blob:","data:"].includes(u.protocol);
  if(u.hostname.endsWith(".supabase.co"))return u.hostname===new URL(api).hostname&&u.port===""&&!u.username&&!u.password;
  if(u.hostname.endsWith(".vercel.app"))return u.origin===origin;
  // External identity providers may be visited by the operator. The runner
  // never enters credentials or performs actions on external origins.
  return !u.username&&!u.password;
}
export function reviewedPage(url,scriptPaths){
  try{const u=new URL(url);return u.origin===origin&&!u.username&&!u.password&&scriptPaths.includes(asset);}catch{return false;}
}
export function fixture(tag){
  check(/^HAT-[A-F0-9]{12}$/.test(tag));
  const campus="Fictional hosted acceptance campus";
  const buildingName="Fictional "+tag;
  return {tag,campus,buildingName,rooms:[101,102].map((n,i)=>({code:tag+"-"+n,name:"Fictional "+tag+" room "+n,capacity:30+10*i})),titles:[tag+" booking A",tag+" booking B"]};
}
export const manila=ms=>new Date(ms+8*3600000).toISOString().slice(0,16);
async function until(test,ms=45000){
  const end=Date.now()+ms;
  do{if(await test())return;await sleep(200);}while(Date.now()<end);
  throw new Error("BOUNDED_WAIT");
}
async function app(p){
  check(new URL(p.url()).origin===origin);
  check(reviewedPage(p.url(),await p.locator("script[src]").evaluateAll(es=>es.map(e=>e.getAttribute("src")))));
}
async function ready(p,role,ms=60000){
  check(roles.has(role));
  await until(async()=>new URL(p.url()).origin===origin&&await p.locator('.workspace[data-screen="'+role+'"] .ops-workspace').isVisible(),ms);
  await app(p);
  await p.locator('.ops-sync[data-status="live"], .ops-sync[data-status="polling"]').waitFor({state:"visible",timeout:60000});
  await p.locator(".ops-updated").waitFor({state:"visible",timeout:60000});
}
async function nav(p,label){
  await app(p);
  await p.locator("#dashboard-sidebar nav").getByRole("button",{name:label,exact:false}).click();
}
function record(p,title){
  return p.locator(".ops-record").filter({has:p.getByText(title,{exact:true})});
}
async function state(p,title,expected){
  await until(async()=>await record(p,title).count()===1&&await record(p,title).locator(".ops-pill").filter({hasText:new RegExp("^"+expected+"$")}).isVisible());
}
async function confirm(p,button){
  await app(p);
  check(await button.count()===1);
  await button.click();
  await p.locator("dialog.ops-confirm[open]").getByRole("button",{name:"Confirm action",exact:true}).click();
  await p.locator("dialog.ops-confirm[open]").waitFor({state:"hidden"});
  await p.locator('.ops-status[role="status"]').waitFor({state:"hidden"});
}
async function observeSignIn(p,role){
  // The operator performs Vercel SSO, password and existing authenticator
  // steps in the browser, not in the terminal or a chat. No secret capture.
  let mfa=false,wrong=false;
  await until(async()=>{
    if(new URL(p.url()).origin!==origin)return false;
    // Observe only fixed DOM conditions. Navigation between identity providers
    // can detach the document; retry that transient state, not failed assertions.
    let observed;
    try{observed=await p.evaluate(role=>({mfa:!!document.querySelector(".staff-mfa"),workspace:!!document.querySelector(".workspace[data-screen]"),expected:!!document.querySelector('.workspace[data-screen="'+role+'"] .ops-workspace'),wrong:document.body.innerText.includes("Unable to sign in with those details. Check your credentials and account confirmation, or contact your administrator.")}),role);}catch(error){if(/execution context was destroyed|cannot find context|navigation/i.test(error?.message??""))return false;throw error;}
    if(observed.mfa){check(!observed.workspace);mfa=true;}
    if(observed.wrong)wrong=true;
    return observed.expected;
  },8*60000);
  await ready(p,role);
  console.log("PASS-SUBCHECK "+role.toUpperCase()+"_DASHBOARD_AFTER_INTERACTIVE_SIGN_IN");
  console.log((mfa?"PASS-SUBCHECK ":"PENDING ")+role.toUpperCase()+"_MFA_SCREEN_GATE");
  console.log((wrong?"PASS-SUBCHECK ":"PENDING ")+role.toUpperCase()+"_GENERIC_INVALID_CREDENTIALS");
}
async function openPage(browser,role,contexts,errors){
  const ctx=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:"reduce",timezoneId:"Asia/Manila",serviceWorkers:"block",acceptDownloads:false});
  contexts.push(ctx);
  await ctx.route("**/*",r=>targetAllowed(r.request().url())?r.continue():r.abort());
  await ctx.routeWebSocket("**/*",ws=>{if(ws.url().startsWith("wss://"+new URL(api).hostname+"/"))ws.connectToServer();else ws.close({code:1000,reason:"Non-staging WebSocket blocked"});});
  const p=await ctx.newPage();
  p.setDefaultTimeout(20000);
  p.on("pageerror",()=>{if(p.url().startsWith(origin+"/"))errors.push(role);});
  console.log("ACTION Open "+role+" window; complete Vercel Authentication, then use the authorized "+role+" test account and existing TOTP. Do not share credentials.");
  // SSO redirects are expected. Never automate a provider or a password form.
  await p.goto(origin+"/",{waitUntil:"domcontentloaded",timeout:60000});
  await observeSignIn(p,role);
  return {p,ctx};
}
async function request(p,f,room,title,start,end){
  await nav(p,"Request a room");
  const form=p.locator(".ops-booking[open] .ops-form");
  await form.getByRole("combobox",{name:"Room",exact:true}).selectOption({label:room.code+" · "+room.name+" · "+f.buildingName});
  await form.locator('input[type="datetime-local"]').nth(0).fill(start);
  await form.locator('input[type="datetime-local"]').nth(1).fill(end);
  await form.getByLabel("Course (optional)").fill(title);
  await form.getByLabel("Purpose",{exact:true}).fill("Fictional hosted acceptance only: "+title);
  await form.getByRole("button",{name:"Submit",exact:true}).click();
  await state(p,title,"Pending");
}
async function fixtures(admin,student,f){
  const a=admin.p,s=student.p;
  console.log("FIXTURE "+f.tag+" (synthetic inventory and audit history will be retained)");
  console.log("STEP create fictional inventory");
  await nav(a,"Room inventory");
  const forms=a.locator(".ops-inventory form");
  const buildingForm=forms.nth(0);
  const roomForm=forms.nth(1);
  await buildingForm.getByLabel("Campus name").fill(f.campus);
  await buildingForm.getByLabel("Building code").fill(f.tag);
  await buildingForm.getByLabel("Building name").fill(f.buildingName);
  await buildingForm.getByRole("button",{name:"Register building",exact:true}).click();
  await roomForm.getByLabel("Building",{exact:true}).selectOption({label:f.buildingName+" · "+f.campus});
  for(const room of f.rooms){
    await roomForm.getByLabel("Building",{exact:true}).selectOption({label:f.buildingName+" · "+f.campus});
    await roomForm.getByLabel("Room code").fill(room.code);
    await roomForm.getByLabel("Room name").fill(room.name);
    await roomForm.getByLabel("Floor",{exact:true}).fill("1");
    await roomForm.getByLabel("Capacity (optional)").fill(String(room.capacity));
    await roomForm.getByRole("button",{name:"Register room",exact:true}).click();
    await a.locator(".ops-inventory-list details").filter({has:a.getByText(f.tag+" · "+f.buildingName,{exact:true})}).getByText(room.code+" · "+room.name,{exact:true}).waitFor({state:"attached"});
    await a.locator('.ops-status[role="status"]').waitFor({state:"hidden"});
  }
  await nav(s,"Campus Directory");
  await s.getByLabel("Search rooms",{exact:true}).fill(f.tag);
  for(const room of f.rooms)await s.locator(".ops-room").filter({hasText:room.code}).waitFor({state:"visible",timeout:60000});
  console.log("PASS-SUBCHECK R06_FICTIONAL_ADMIN_INVENTORY_STUDENT_DIRECTORY");
  console.log("STEP submit and review fictional requests");
  await nav(a,"Reservation review");
  const start=Math.ceil((Date.now()+3*3600000)/60000)*60000;
  for(const title of f.titles){
    await request(s,f,f.rooms[0],title,manila(start),manila(start+3600000));
    await state(a,title,"Pending");
  }
  await confirm(a,record(a,f.titles[0]).getByRole("button",{name:"Approve",exact:true}));
  await state(a,f.titles[0],"Approved");
  await state(s,f.titles[0],"Approved");
  await until(async()=>await record(a,f.titles[1]).locator("[data-approval-blocked]").isVisible()&&await record(a,f.titles[1]).getByRole("button",{name:"Approve",exact:true}).count()===0);
  console.log("PASS-SUBCHECK R01_SUBMIT_APPROVE_OVERLAP_UI_GUARD");
  console.log("PASS-SUBCHECK R04_CROSS_CONTEXT_UPDATE_WITHOUT_MANUAL_REFRESH");
  // A hidden approval button is not evidence of a concurrent RPC race.
  console.log("STEP cancel fictional requests");
  // Current review intentionally excludes cancelled history in newer builds.
  const reviewView=a.locator("[data-review-view]");
  if(await reviewView.count()===1)await reviewView.selectOption("all");
  for(const title of f.titles){
    await confirm(s,record(s,title).getByRole("button",{name:"Cancel reservation",exact:true}));
    await state(s,title,"Cancelled");
    await state(a,title,"Cancelled");
  }
  console.log("PASS-SUBCHECK R01_CANCEL_OWN_FICTIONAL_REQUESTS");
  console.log("STEP deactivate fictional rooms");
  await nav(a,"Room inventory");
  // New builds hide archived records by default. Keep this fixture visible for verification.
  const inventoryView=a.locator("[data-inventory-view]");
  if(await inventoryView.count()===1)await inventoryView.selectOption("all");
  const building=a.locator(".ops-inventory-list details").filter({has:a.getByText(f.tag+" · "+f.buildingName,{exact:true})});
  check(await building.count()===1);
  if(await building.getAttribute("open")===null)await building.locator("summary").click();
  for(const room of f.rooms){
    const row=building.locator("li[data-inventory-room]").filter({has:a.getByText(room.code+" · "+room.name,{exact:true})});
    await confirm(a,row.getByRole("button",{name:"Deactivate room",exact:true}));
    await row.getByText("Inactive",{exact:true}).waitFor({state:"visible"});
  }
  await nav(s,"Campus Directory");
  await s.getByLabel("Search rooms",{exact:true}).fill(f.tag);
  await until(async()=>{for(const room of f.rooms)if(await s.locator(".ops-room").filter({hasText:room.code}).count()!==0)return false;return true;});
  console.log("PASS-SUBCHECK R06_DEACTIVATE_OWN_FIXTURES_AND_HIDE_FROM_STUDENT");
  console.log("FIXTURE_CLEANUP reservations cancelled and rooms deactivated; building and audit history retained");
}
async function readOnly(admin,student){
  const a=admin.p,s=student.p;
  for(const [p,role] of [[a,"admin"],[s,"student"]]){
    await app(p);
    await p.reload({waitUntil:"domcontentloaded"});
    await ready(p,role);
  }
  console.log("PASS-SUBCHECK A07_RELOAD_TWO_INDEPENDENT_SESSIONS");
  check(await s.locator("#dashboard-sidebar nav").getByRole("button",{name:"Room inventory",exact:false}).count()===0);
  check(await s.locator("#dashboard-sidebar nav").getByRole("button",{name:"Reservation review",exact:false}).count()===0);
  console.log("PASS-SUBCHECK A08_STUDENT_ADMIN_NAVIGATION_BOUNDARY");
  await nav(a,"Reports and analytics");
  await a.locator("[data-report-generate]").click();
  await a.locator(".ops-report-kpis").waitFor({state:"visible"});
  await until(()=>a.locator("[data-report-export]").isEnabled());
  console.log("PASS-SUBCHECK R05_ADMIN_REPORT_UI_WITHOUT_EXPORTING_DATA");
  await nav(s,"Campus Directory");
  const buttons=s.locator(".ops-room .btn-primary");
  check(await buttons.count()>0);
  try{
    await student.ctx.setOffline(true);
    await s.locator('.ops-sync[data-status="offline"]').waitFor({state:"visible",timeout:60000});
    check(await buttons.count()===0);
    console.log("PASS-SUBCHECK R04_OFFLINE_ROOM_ACTIONS_DISABLED");
  }finally{await student.ctx.setOffline(false);}
  await ready(s,"student");
  console.log("PASS-SUBCHECK R04_RECONNECT");
  for(const width of [390,768,1440]){
    await s.setViewportSize({width,height:900});
    await until(()=>s.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),5000);
  }
  console.log("PASS-SUBCHECK Q01_STUDENT_VIEWPORT_NO_HORIZONTAL_OVERFLOW");
}
async function roleOnly(p,role){
  check(await p.locator("#dashboard-sidebar nav").getByRole("button",{name:"Room inventory",exact:false}).count()===0);
  check(await p.locator("#dashboard-sidebar nav").getByRole("button",{name:"Reservation review",exact:false}).count()===0);
  if(role==="instructor"){
    await nav(p,"My class schedule");
    await p.locator(".ops-panel h2").filter({hasText:/^My class schedule$/}).waitFor({state:"visible"});
    console.log("PASS-SUBCHECK R03_INSTRUCTOR_SCHEDULE_UI");
  }else{
    check(await p.locator(".ops-record .ops-course").count()===0);
    console.log("PASS-SUBCHECK A08_SECURITY_NO_PRIVATE_COURSE_LABELS_ON_INITIAL_VIEW");
  }
  console.log("PASS-SUBCHECK A08_"+role.toUpperCase()+"_NAVIGATION_BOUNDARY");
}
async function signOut(p){
  await app(p);
  await p.locator(".profile-chip-btn").click();
  await p.locator(".profile-menu-foot .logout-item").click();
  await p.locator(".workspace[data-screen]").waitFor({state:"hidden"});
}
export function selfTest(){
  const e={AVAILAROOM_HOSTED_ACCEPTANCE:"1"};
  assert.deepEqual(options([],e,true),{fixtures:false,channel:"msedge",single:null});
  assert.deepEqual(options(["--fixtures","--chrome"],e,true),{fixtures:true,channel:"chrome",single:null});
  assert.equal(options(["--security"],e,true).single,"security");
  for(const [a,v,t] of [[[],{},true],[[],e,false],[[],{...e,CI:"true"},true],[[],{...e,DEBUG:"pw:protocol"},true],[[],{...e,NODE_TLS_REJECT_UNAUTHORIZED:"0"},true],[["--url"],e,true],[["--fixtures","--security"],e,true],[["--security","--instructor"],e,true]])assert.throws(()=>options(a,v,t));
  assert.equal(reviewedPage(origin+"/",[asset]),true);
  assert.equal(reviewedPage(origin+"/",["/assets/old.js"]),false);
  assert.equal(reviewedPage("https://example.invalid/",[asset]),false);
  assert.equal(targetAllowed(api+"/auth/v1/user"),true);
  assert.equal(targetAllowed("https://weensoyeliqrxsknpuqa.supabase.co/rest/v1/rooms"),false);
  assert.equal(targetAllowed("https://other.vercel.app/"),false);
  assert.equal(targetAllowed("http://localhost:1234/"),false);
  assert.equal(targetAllowed("file:///tmp/credential"),false);
  assert.equal(targetAllowed("https://vercel.com/sso-api"),true);
  assert.equal(targetAllowed("wss://"+new URL(api).hostname+"/realtime/v1/websocket"),true);
  assert.equal(fixture("HAT-ABCDEF012345").rooms.length,2);
  assert.throws(()=>fixture("existing-room"));
  assert.equal(manila(Date.UTC(2026,11,10,1,2)),"2026-12-10T09:02");
  console.log("PASS hosted acceptance input, origin, candidate, fixture and PHT guards (no hosted requests)");
}
async function main(){
  if(process.argv.length===3&&process.argv[2]==="--self-test"){selfTest();return;}
  const opt=options(process.argv.slice(2),process.env,process.stdin.isTTY);
  const rl=createInterface({input:process.stdin,output:process.stdout});
  let answer;
  try{
    console.log("Staging only: "+origin+" | "+build);
    console.log("Use dedicated owner-authorized test identities only. No credentials are requested in this terminal.");
    console.log(opt.fixtures?"Creates uniquely labeled fictional building, two rooms and two reservations; cancels requests and deactivates rooms if all tests succeed. Audit history and building retained.":"Read-only application checks; login/logout and report generation only.");
    answer=await rl.question(opt.fixtures?"Type RUN STAGING FIXTURES to authorize: ":"Type RUN STAGING CHECKS to authorize: ");
  }finally{rl.close();}
  check(answer===(opt.fixtures?"RUN STAGING FIXTURES":"RUN STAGING CHECKS"));
  const {chromium}=await import("playwright-core");
  let browser,stage="launch",f;
  const contexts=[],errors=[];
  try{
    browser=await chromium.launch({channel:opt.channel,headless:false});
    if(opt.single){
      stage="interactive role sign-in";
      const one=await openPage(browser,opt.single,contexts,errors);
      stage="role UI";
      await roleOnly(one.p,opt.single);
      stage="role sign-out";
      await signOut(one.p);
    }else{
      stage="interactive admin sign-in";
      const admin=await openPage(browser,"admin",contexts,errors);
      stage="interactive student sign-in";
      const student=await openPage(browser,"student",contexts,errors);
      stage="read-only checks";
      await readOnly(admin,student);
      if(opt.fixtures){
        stage="fictional fixtures";
        f=fixture("HAT-"+randomBytes(6).toString("hex").toUpperCase());
        await fixtures(admin,student,f);
      }
      stage="independent logout";
      await signOut(admin.p);
      await ready(student.p,"student");
      await signOut(student.p);
      console.log("PASS-SUBCHECK A07_ADMIN_LOGOUT_DOES_NOT_END_STUDENT_SESSION");
    }
    stage="browser error audit";
    check(errors.length===0);
    console.log("PASS-SUBCHECK Q01_NO_UNCAUGHT_APP_JAVASCRIPT_ERRORS");
    console.log("COMPLETE runner subchecks only; no full acceptance scenario is automatically certified");
  }catch{
    console.error("BLOCKED_OR_FAIL "+stage);
    if(f)console.error("REVIEW_FIXTURE "+f.tag+"; inspect only this fixture in UI, cancel its outstanding requests and deactivate its rooms when safe. Do not retry uncertain writes.");
    process.exitCode=1;
  }finally{
    for(const c of contexts)try{await c.close();}catch{process.exitCode=1;}
    if(browser)try{await browser.close();}catch{process.exitCode=1;}
  }
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{await main();}catch{console.error("BLOCKED hosted runner configuration or setup");process.exitCode=1;}
}
