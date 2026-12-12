// Dedicated local UI regression test. Uses ChromeDriver, already available in CI.
// The application and all CSS render normally, with a fictional signed-in UI context.
// No live accounts, OAuth requests, database writes, or auth configuration changes.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createFixtureServer } from "./ui-fixture-server.mjs";
import { setTimeout as delay } from "node:timers/promises";

const app = "http://127.0.0.1:4181";
const driver = "http://127.0.0.1:9517";
const name = "Alexandria Marie Del Rosario Long Test Name";
const sizes = [[1440,900],[1024,768],[820,1180],[768,1024],[390,844],[320,568]];
let server, chrome, session;

// Browser launch can be slow on a busy CI runner. Keep HTTP deadlines longer
// than the corresponding WebDriver page-load/script limits, but always bounded.
const STARTUP_TIMEOUT_MS=90_000;
const COMMAND_TIMEOUT_MS=45_000;
const STATUS_TIMEOUT_MS=2_000;
const CLEANUP_TIMEOUT_MS=10_000;
async function request(path, method="GET", body, timeout=COMMAND_TIMEOUT_MS) {
  const command=method+" "+path.replace(/^\/session\/[^/]+/,"/session/:id");
  try {
    const response=await fetch(driver+path,{
      method,headers:{"Content-Type":"application/json"},
      ...(body===undefined?{}:{body:JSON.stringify(body)}),
      signal:AbortSignal.timeout(timeout),
    });
    const result=await response.json();
    if(!response.ok||result.value?.error) throw new Error("WebDriver: "+(result.value?.message||response.status));
    return result.value;
  } catch(error) {
    if(error?.name==="TimeoutError"||error?.name==="AbortError") {
      throw new Error(command+" exceeded "+timeout+"ms",{cause:error});
    }
    throw new Error(command+" failed: "+(error?.message||String(error)),{cause:error});
  }
}
const wd=(path,method="GET",body,timeout)=>request("/session/"+session+path,method,body,timeout);
const execute=(fn,...args)=>wd("/execute/sync","POST",{script:"return ("+fn.toString()+").apply(null,arguments);",args});
const present=selector=>execute(s=>!!document.querySelector(s),selector);
const visible=selector=>execute(s=>{
  const e=document.querySelector(s);
  return !!e&&e.getClientRects().length>0&&getComputedStyle(e).visibility==="visible";
},selector);
async function waitFor(check,label,timeout=30000){
  const end=Date.now()+timeout;
  let last;
  while(Date.now()<end){
    try{if(await check())return;}catch(error){last=error;}
    await delay(150);
  }
  throw new Error("Timed out: "+label+(last?" ("+last.message+")":""));
}
// Native WebDriver clicks must use a settled, hit-testable target. A visible
// element can still move during entrance, intrinsic-height transitions or
// the dashboard's smooth scroll. Do not use JavaScript click or retry a
// failed click: persistent overlap must fail the audit, and all actual
// interactions remain native.
async function waitForInteractiveTarget(selector){
  let previous=null;
  await waitFor(async()=>{
    const rect=await execute(s=>{
      const element=document.querySelector(s);
      if(!element||element.matches(":disabled"))return null;
      for(let node=element;node&&node.closest(".login-centered");node=node.parentElement){
        if(node.hasAttribute("data-panel-resizing"))return null;
        if(node.matches(".login-help-dialog") && node.querySelector(".login-help-viewport")?.getAnimations().some(animation=>
          (animation.playState==="running"||animation.pending)&&animation.transitionProperty==="height"
        ))return null;
        if(node.getAnimations().some(animation=>
          (animation.playState==="running"||animation.pending)&&
          ["authPanelIn","authHeaderIn","authBackdropIn"].includes(animation.animationName)
        ))return null;
      }
      let r=element.getBoundingClientRect();
      const operations=!!element.closest(".ops-workspace");
      // ChromeDriver may initiate asynchronous smooth scrolling when a
      // room card sits below the viewport. Scroll explicitly and instantly
      // before taking two stable geometry samples, away from the fixed
      // dashboard header. Never bypass actual pointer hit testing.
      const header=operations?document.querySelector(".app-header")?.getBoundingClientRect():null;
      const coveredByHeader=header&&r.top<header.bottom&&!element.closest("dialog[open]");
      if(r.top<0||r.bottom>innerHeight||r.left<0||r.right>innerWidth||coveredByHeader){
        element.scrollIntoView({block:operations?"center":"nearest",inline:"nearest",behavior:"instant"});
        r=element.getBoundingClientRect();
      }
      const left=Math.max(0,r.left),right=Math.min(innerWidth,r.right);
      const top=Math.max(0,r.top),bottom=Math.min(innerHeight,r.bottom);
      if(right<=left||bottom<=top)return null;
      const hit=document.elementFromPoint((left+right)/2,(top+bottom)/2);
      return element.contains(hit)?[r.x,r.y,r.width,r.height]:null;
    },selector);
    const stable=rect&&previous&&rect.every((value,index)=>Math.abs(value-previous[index])<1);
    previous=rect;
    return !!stable;
  },"Stable native hit target: "+selector,5000);
}
async function click(selector){
  await waitFor(()=>visible(selector),selector);
  if(await execute(s=>!!document.querySelector(s)?.closest(".login-centered, .ops-workspace"),selector)){
    await waitForInteractiveTarget(selector);
  }
  const element=await wd("/element","POST",{using:"css selector",value:selector});
  await wd("/element/"+element["element-6066-11e4-a52e-4f735466cecf"]+"/click","POST",{});
}
async function key(value){
  await wd("/actions","POST",{actions:[{type:"key",id:"keyboard",actions:[{type:"keyDown",value},{type:"keyUp",value}]}]});
}
async function escape(){await key("\uE00C");}
async function inspectKeyboardAccountDialogs(){
  // Native keyboard navigation, not JavaScript clicks or simulated DOM key events.
  await click(".profile-chip-btn");
  await waitFor(()=>visible(".profile-menu-panel"),"account disclosure");
  assert.equal(await execute(()=>document.querySelector(".profile-menu-panel").getAttribute("role")),"group");
  await key("\uE004");
  assert(await execute(()=>document.activeElement===document.querySelector(".profile-menu-list button")),"Tab reaches profile action");
  await key("\uE007");
  await waitFor(()=>present("dialog.accessible-profile-dialog[open]"),"keyboard edit profile dialog");
  await inspectPanel("dialog.accessible-profile-dialog");
  assert(await execute(()=>document.activeElement===document.querySelector("dialog.accessible-profile-dialog .modal-close")),"Dialog starts on close control");
  await key("\uE004");
  assert(await execute(()=>document.activeElement===document.querySelector(".profile-photo-input")),"Photo upload reachable by Tab");
  assert(await execute(()=>getComputedStyle(document.querySelector(".profile-upload-btn")).outlineStyle!=="none"),"Upload focus indicator");
  assert(await execute(()=>{
    document.querySelector(".profile-chip-btn").focus();
    return document.querySelector("dialog.accessible-profile-dialog").contains(document.activeElement);
  }),"Native modal prevents background focus");
  await escape();
  await waitFor(async()=>!await present("dialog.accessible-profile-dialog[open]"),"Escape closes profile");
  assert(await execute(()=>document.activeElement===document.querySelector(".profile-chip-btn")),"Profile close restores focus");
  await key("\uE007");
  await waitFor(()=>visible(".profile-menu-panel"),"keyboard account disclosure");
  await key("\uE004");await key("\uE004");
  assert(await execute(()=>document.activeElement===document.querySelectorAll(".profile-menu-list button")[1]),"Settings reachable by Tab");
  await key("\uE007");
  await waitFor(()=>present('dialog.accessible-profile-dialog[open][aria-label="Account settings"]'),"keyboard settings");
  await inspectPanel("dialog.accessible-profile-dialog");
  const format=await wd("/element","POST",{using:"css selector",value:".account-preferences select"});
  for(const [arrow,hour12] of [["\uE015",false],["\uE013",true]]){
    await wd("/element/"+format["element-6066-11e4-a52e-4f735466cecf"]+"/value","POST",{text:arrow,value:[arrow]});
    await waitFor(()=>execute(wanted=>/AM|PM/i.test(document.querySelector(".manila-clock-time b").textContent)===wanted,hour12),"Clock format updates");
  }
  await click(".account-preferences > details:nth-child(2) > summary");
  assert(await visible(".account-preferences details[open] > .account-security"),"Security opens from settings");
  await click(".account-preferences > details:first-child > summary");
  assert.equal(await present(".account-preferences details[open] > .account-security"),false,"Only one section opens at a time");
  assert.equal(await present(".account-editor input[type=email]"),false,"Email is account information");
  assert(await execute(()=>document.querySelector(".account-editor [type=submit]").disabled),"No save for unchanged profile");
  await escape();
  await waitFor(async()=>!await present("dialog.accessible-profile-dialog[open]"),"Escape closes settings");
  assert(await execute(()=>document.activeElement===document.querySelector(".profile-chip-btn")),"Settings close restores focus");
}
// Keep WebDriver responses in memory; never persist browser-supplied bytes to disk.
async function setViewport(width,height){
  await wd("/goog/cdp/execute","POST",{cmd:"Emulation.setDeviceMetricsOverride",params:{width,height,deviceScaleFactor:1,mobile:false}});
  await wd("/goog/cdp/execute","POST",{cmd:"Emulation.setTouchEmulationEnabled",params:{enabled:width<=768,maxTouchPoints:1}});
  await waitFor(()=>execute((w,h)=>innerWidth===w&&innerHeight===h,width,height),"viewport dimensions");
  await execute(()=>{window.scrollTo({top:0,behavior:"instant"});});
  await delay(400);
}
function layout(width,displayName){
  const errors=[];
  const el=s=>document.querySelector(s);
  const rect=e=>e.getBoundingClientRect();
  const shown=e=>e&&e.getClientRects().length&&getComputedStyle(e).visibility==="visible"&&rect(e).width>0;
  const bounds=s=>{
    const e=el(s);
    if(!shown(e)){errors.push(s+" not visible");return;}
    const r=rect(e);
    if(r.left< -1||r.right>width+1)errors.push(s+" outside viewport "+JSON.stringify(r.toJSON()));
  };
  const siblings=s=>{
    const parent=el(s);
    if(!parent)return;
    const children=[...parent.children].filter(shown);
    for(let i=0;i<children.length;i++)for(let j=i+1;j<children.length;j++){
      const a=rect(children[i]),b=rect(children[j]);
      if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>2&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>2)
        errors.push("Overlap: "+children[i].className+" / "+children[j].className);
    }
  };
  if(document.documentElement.scrollWidth>width+1||document.body.scrollWidth>width+1)errors.push("Horizontal page overflow");
  for(const s of [".app-header",".app-header-actions",".workspace",".page-heading",".page-heading h1",".heading-actions",".manila-clock-bar"])bounds(s);
  for(const s of [".app-header",".app-header-actions",".page-heading",".heading-actions",".manila-clock-bar"])siblings(s);
  if(el(".workspace > .login-error-banner"))errors.push("Removed workspace banner still present");
  if(!el(".page-heading h1")?.textContent?.includes(displayName))errors.push("Display name missing");
  if(el(".map-campus-title")){
    for(const s of [".map-topbar",".map-campus-title",".map-topbar-controls",".map-search-box"])bounds(s);
    siblings(".map-topbar");siblings(".map-topbar-controls");
    if(el(".map-campus-title .campus-title")?.textContent!=="Quezon City University"||el(".map-campus-title .campus-subtitle")?.textContent!=="San Bartolome Campus")errors.push("Incorrect map identity");
  }else if(width>768)errors.push("Desktop map title missing");
  if(width<=560)for(const s of [".side-toggle",".app-header .brand",".app-header-actions > .icon-btn",".notif-trigger",".profile-chip-btn"]){
    const e=el(s);
    if(!shown(e)||rect(e).width<43||rect(e).height<43)errors.push("Small or hidden touch target: "+s);
  }
  return errors;
}
async function inspectLayout(width){
  assert.deepEqual(await execute(layout,width,name),[],"Dashboard layout at "+width);
}
async function inspectPanel(selector){
  const info=await execute(s=>{
    const e=document.querySelector(s);
    if(!e)return null;
    const r=e.getBoundingClientRect();
    return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:innerWidth,height:innerHeight,overflow:e.scrollWidth>e.clientWidth+1};
  },selector);
  assert(info&&info.left>=-1&&info.right<=info.width+1&&info.top>=-1&&info.bottom<=info.height+1&&!info.overflow,selector+" must fit: "+JSON.stringify(info));
}
try{
  // Independent Vite configuration, bound only to localhost. The isolated fixture is not
  // referenced by src/ or the real vite.config.ts, and cannot enter normal builds.
  server=await createFixtureServer();
  await server.listen();
  chrome=spawn(process.env.CHROMEDRIVER_PATH||"chromedriver",["--port=9517"],{stdio:["ignore","pipe","pipe"]});
  chrome.stdout.on("data",data=>process.stdout.write(data));
  chrome.stderr.on("data",data=>process.stderr.write(data));
  chrome.on("error",error=>console.error("ChromeDriver:",error.message));
  await waitFor(async()=>(await request("/status","GET",undefined,STATUS_TIMEOUT_MS)).ready,"ChromeDriver");
  const options={args:["--headless","--no-sandbox","--disable-dev-shm-usage","--no-first-run","--no-default-browser-check","--window-size=1440,900"]};
  if(process.env.CHROME_BINARY)options.binary=process.env.CHROME_BINARY;
  console.log("ChromeDriver ready; creating browser session (90s maximum).");
  const created=await request("/session","POST",{capabilities:{alwaysMatch:{
    browserName:"chrome","goog:chromeOptions":options,"goog:loggingPrefs":{browser:"ALL"},timeouts:{pageLoad:30000,script:15000}
  }}},STARTUP_TIMEOUT_MS);
  assert.equal(typeof created?.sessionId,"string","ChromeDriver must return a session ID");
  assert(created.sessionId.length>0,"ChromeDriver returned an empty session ID");
  session=created.sessionId;
  console.log("Browser session created; loading dashboard.");
  await setViewport(1440,900);
  await wd("/url","POST",{url:app+"/"});
  await waitFor(()=>visible('.workspace[data-screen="student"]'),"student dashboard");
  await key("\uE004");
  assert(await execute(()=>document.activeElement===document.querySelector(".dashboard-skip-link")),"Skip link is the first dashboard Tab target");
  await key("\uE007");
  assert(await execute(()=>document.activeElement===document.querySelector("#dashboard-main")),"Skip link focuses dashboard main");
  for(const [width,height] of sizes){
    await setViewport(width,height);
    await waitFor(()=>execute(w=>w>768?!!document.querySelector(".map-campus-title"):!document.querySelector(".map-campus-title"),width),"map/list responsive mode");
    await inspectLayout(width);
    if(width===1440||width===320){
      await inspectKeyboardAccountDialogs();
      console.log("PASS keyboard account disclosure, native dialogs and focus restoration at "+width+"x"+height);
    }
    await click(".profile-chip-btn");
    await waitFor(()=>visible(".profile-menu-panel"),"profile menu");
    await delay(350);
    await inspectPanel(".profile-menu-panel");
    assert.equal(await execute(()=>document.querySelector(".profile-menu-identity b").textContent),name);
    await escape();
    await waitFor(async()=>!await present(".profile-menu-panel"),"profile menu closes with Escape");
    if(width<=1100){
      assert.equal(await visible("#dashboard-sidebar"),false,"Closed navigation must be hidden");
      await click(".side-toggle");
      await waitFor(()=>visible("#dashboard-sidebar.open"),"navigation drawer");
      await delay(350);
      await inspectPanel("#dashboard-sidebar");
    }
    assert.equal(await present(".sidebar-campus"),false,"Redundant campus card removed");
    assert.equal(await present(".sidebar-bottom .prototype-note"),false,"No obsolete status label in sidebar");
    assert.equal(await present(".sidebar-signout"),false,"Account actions stay in the profile menu");
    if(width<=1100){
      await click(".side-toggle");
      await waitFor(async()=>!await visible("#dashboard-sidebar"),"drawer closes");
    }
    if(width<=560){
      await click(".app-header-actions > .icon-btn");
      await waitFor(()=>present(".theme-dark"),"mobile dark mode");
      await inspectLayout(width);
      await click(".app-header-actions > .icon-btn");
      await click(".page-heading .heading-actions .btn-primary");
      await waitFor(()=>visible(".booking-modal"),"room request dialog");
      await delay(350);
      await inspectPanel(".booking-modal");
      assert.equal(await present(".booking-modal .prototype-note"),false,"No obsolete status label in request form");
      assert(await execute(()=>document.querySelector(".booking-modal").textContent.includes("not sent to Campus Security or saved to the database yet")),"Request form accurately explains persistence");
      await click(".booking-modal .modal-close");
      await waitFor(async()=>!await present(".booking-modal"),"request dialog closes");
    }
    console.log("PASS responsive dashboard, profile and navigation: "+width+"x"+height);
  }
  // Exercise role routing and the staff gate using only the isolated UI fixture.
  await setViewport(1440,900);
  for (const role of ["instructor","security","admin"]) {
    await wd("/url","POST",{url:app+"/?fixtureRole="+role});
    await waitFor(()=>visible('.workspace[data-screen="'+role+'"]'),role+" dashboard");
    assert.equal(await execute(()=>document.querySelectorAll(".workspace[data-screen]").length),1);
    await click(".profile-chip-btn");
    await waitFor(()=>visible(".profile-menu-panel"),role+" profile menu");
    assert.equal(await execute(()=>document.querySelector(".profile-menu-identity b").textContent),name);
    await escape();
    await waitFor(async()=>!await present(".profile-menu-panel"),role+" profile menu closes");
    console.log("PASS approved "+role+" dashboard and profile");
  }
  for (const role of ["student","instructor","security","admin"]) {
    await wd("/url","POST",{url:app+"/?fixtureRole="+role+"&fixtureMfa=required"});
    await waitFor(()=>visible(".staff-mfa"),role+" MFA gate");
    assert.equal(await present(".workspace[data-screen]"),false);
    assert.equal(await present(".sso-btn"),false);
    await waitFor(()=>visible('.staff-mfa input[autocomplete="one-time-code"]'),role+" automatic code entry");
    assert.equal(await execute(()=>document.querySelector(".staff-mfa .login-submit").disabled),true);
    await setViewport(390,844);
    assert(await visible('.staff-mfa input[autocomplete="one-time-code"]'));
    assert.equal(await execute(()=>document.documentElement.scrollWidth>innerWidth+1),false,"MFA screen has horizontal overflow");
    await setViewport(1440,900);
    console.log("PASS blocked "+role+" dashboard and authenticator form");
  }
  // New operational pages, using the separate role-scoped fixture gateway.
  // Cross-tab changes below are simulated invalidations, not hosted WebSockets.
  async function openOperations(role,caseId){
    await wd("/url","POST",{url:app+"/?fixtureLive=1&fixtureRole="+role+"&fixtureOpsCase="+caseId});
    await waitFor(()=>visible('.workspace[data-screen="'+role+'"] .ops-workspace'),role+" operational workspace");
    if(caseId==="denied"){
      await waitFor(()=>visible('.ops-sync[data-status="error"]'),"Access denied state");
    }else{
      await waitFor(()=>visible('.ops-sync[data-status="live"]'),role+" initial database snapshot");
    }
  }
  const opsText=selector=>execute(s=>document.querySelector(s)?.textContent??"",selector);
  const hasOpsText=(selector,value)=>execute((s,v)=>document.querySelector(s)?.textContent.includes(v)??false,selector,value);
  async function flagRoom(button){
    await click(button);
    const dialog=".ops-flag-dialog[open]";
    await waitFor(()=>visible(dialog),"Flag room form");
    assert.equal(await execute(()=>document.querySelector(".ops-flag-dialog select").value),"");
    assert(await execute(()=>document.querySelector(".ops-flag-dialog [type=submit]").disabled));
    await chooseFirstOption(dialog+" select");
    await click(dialog+" [type=submit]");
    await waitFor(async()=>!await present(dialog),"Flag submitted");
  }
  async function confirmOps(button){
    await click(button);
    await waitFor(()=>visible("dialog.ops-confirm[open]"),"Operation confirmation");
    await click("dialog.ops-confirm .btn-primary");
    await waitFor(async()=>!await present("dialog.ops-confirm[open]"),"Confirmation closed");
    await waitFor(async()=>!await present(".ops-status[role=status]"),"Operation saved and refreshed");
  }
  async function navOps(index){await click("#dashboard-sidebar nav button:nth-child("+index+")");}
  // A recognized session enters the existing public landing page without signing out.
  await setViewport(1440,900);
  await wd("/url","POST",{url:app+"/?fixtureLive=1&fixtureRole=student&fixtureHome=1"});
  await waitFor(()=>visible(".landing-nav"),"Fresh visit starts at Home even with a verified session");
  assert.equal(await present(".landing-nav .desktop-login,.mobile-nav-login,.hero-actions .btn-glass"),false);
  assert(await execute(()=>{
    const heading=document.querySelector(".hero h1");
    return Math.round(heading.offsetHeight/parseFloat(getComputedStyle(heading).lineHeight))===2 && heading.scrollWidth<=heading.clientWidth+1;
  }),"Hero fits on two lines");
  await click(".landing-nav .profile-chip-btn");
  await click(".profile-menu-list button:nth-child(2)");
  const upload=fileURLToPath(new URL("../src/assets/qcu-admin-building.jpg",import.meta.url));
  const crop='dialog[aria-label="Crop photo"][open]';
  await typeValue(".profile-photo-input",upload);
  await waitFor(()=>visible(crop+" canvas"),"Photo opens in crop preview");
  await escape();
  await waitFor(async()=>!await present(crop),"Escape cancels crop only");
  assert(await execute(()=>document.querySelector(".account-editor [type=submit]").disabled),"Cancelling crop keeps the original photo");
  await typeValue(".profile-photo-input",upload);
  await waitFor(()=>visible(crop+" .btn-primary:enabled"),"Reselecting the same photo works");
  await click(crop+" .btn-primary");
  await waitFor(()=>visible(".profile-avatar.xl img"),"Preview the cropped photo");
  await click(".account-editor [type=submit]");
  const confirmation='dialog[aria-label="Save profile changes?"][open]';
  await waitFor(()=>visible(confirmation),"Confirm a real profile change");
  await click(confirmation+" .btn-ghost");
  await click(".profile-photo-controls button");
  assert(await execute(()=>document.querySelector(".account-editor [type=submit]").disabled),"Undoing a draft change disables save");
  await escape();
  await click(".landing-nav .profile-chip-btn");
  await click(".account-dashboard");
  await waitFor(()=>visible('.workspace[data-screen="student"] .ops-workspace'),"Home resumes verified dashboard");
  await waitFor(()=>visible('.ops-sync[data-status="live"]'),"Resumed dashboard loads");
  await wd("/refresh","POST",{});
  await waitFor(()=>visible('.workspace[data-screen="student"] .ops-workspace'),"Dashboard refresh retains verified view");
  assert.equal(await present(".staff-mfa"),false,"No repeated MFA on same verified session");
  await waitFor(()=>visible('.ops-sync[data-status="live"]'),"Refreshed dashboard loads");
  await navOps(1);
  await waitFor(()=>visible(".ops-room .btn-primary"),"Online request action available");
  // Emulate connection loss; the shared banner remains readable, writes stay blocked,
  // and raw diagnostics are not part of the page.
  await wd("/goog/cdp/execute","POST",{cmd:"Network.emulateNetworkConditions",params:{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1}});
  await waitFor(()=>visible('.ops-sync[data-status="offline"]'),"Offline status");
  assert(await hasOpsText(".ops-status.ops-warning","You are offline"),"Friendly offline message");
  assert.equal(await hasOpsText(".ops-workspace","Connection diagnostics"),false,"No raw diagnostics");
  assert.equal(await present(".ops-room .btn-primary"),false,"Offline room actions are hidden");
  await wd("/goog/cdp/execute","POST",{cmd:"Network.emulateNetworkConditions",params:{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1}});
  await waitFor(()=>visible('.ops-sync[data-status="live"],.ops-sync[data-status="polling"]'),"Reconnect restores automatic updates");
  console.log("PASS landing first, verified session continuity and readable connection status");
  // Delayed, role-scoped fixtures exercise genuine initial snapshot loading,
  // not fabricated content shown after a denial. No screenshots or file writes.
  for(const [role,section,width,height] of [["student","map",1440,900],["instructor","academic",390,844],["security","queue",320,568],["admin","reviews",1440,900]]){
    await setViewport(width,height);
    await wd("/url","POST",{url:app+"/?fixtureLive=1&fixtureRole="+role+"&fixtureOpsCase=loading"});
    await waitFor(()=>visible('.ops-skeleton-panel[data-skeleton-section="'+section+'"]'),role+" loading skeleton");
    assert.equal(await execute(()=>document.querySelectorAll(".ops-skeleton-panel button,.ops-skeleton-panel input,.ops-skeleton-panel select,.ops-skeleton-panel a").length),0,"No interactive fake controls");
    assert.equal(await present(".ops-room[data-room-id],.ops-record[data-record-id]"),false,"No fabricated data");
    assert.equal(await execute(()=>document.documentElement.scrollWidth>innerWidth+1),false,"Skeleton horizontal overflow "+role);
    assert.equal(await execute(()=>getComputedStyle(document.querySelector(".ops-skeleton-block")).animationName),"ops-skeleton-shimmer","Gentle progress shimmer");
    if(role==="student"){
      await click(".notif-trigger");
      await waitFor(()=>visible("[data-inbox-skeleton]"),"Header inbox loads without false empty state");
      assert.equal(await hasOpsText(".notif-panel","No notifications in this view."),false);
      await waitFor(()=>execute(()=>document.activeElement===document.querySelector(".notif-close-btn")),"Notification disclosure receives focus");
      await click(".notif-close-btn");
      await waitFor(()=>execute(()=>document.activeElement===document.querySelector(".notif-trigger")),"Notification close restores focus");
      await wd("/goog/cdp/execute","POST",{cmd:"Emulation.setEmulatedMedia",params:{features:[{name:"prefers-reduced-motion",value:"reduce"}]}});
      assert.equal(await execute(()=>getComputedStyle(document.querySelector(".ops-skeleton-block")).animationName),"none","Reduced motion uses still placeholders");
      await wd("/goog/cdp/execute","POST",{cmd:"Emulation.setEmulatedMedia",params:{features:[]}});
    }
    await waitFor(()=>visible('.ops-sync[data-status="live"]'),role+" data loaded");
    assert.equal(await present(".ops-skeleton-panel"),false,"Skeleton removed after first snapshot");
    if(role==="student"){
      const count=await execute(()=>document.querySelectorAll(".ops-map-building").length);
      assert(count>0,"Actual loaded building data");
      await waitFor(()=>execute(()=>!document.querySelector(".ops-heading-actions button").disabled),"Initial refresh completed");
      await click(".ops-heading-actions button");
      await waitFor(()=>execute(()=>document.querySelector(".ops-heading-actions button").disabled),"Refresh action locked while request is pending");
      assert(await hasOpsText(".ops-sync","Refreshing"),"Refresh progress is explicit");
      assert.equal(await present(".ops-skeleton-panel"),false,"Refresh keeps existing buildings");
      assert.equal(await execute(()=>document.querySelectorAll(".ops-map-building").length),count);
      await waitFor(()=>execute(()=>!document.querySelector(".ops-heading-actions button").disabled),"Refresh action unlocks on completion");
    }
    console.log("PASS "+role+" skeleton, real-data transition and responsive bounds");
  }
  await setViewport(1440,900);
  await openOperations("student","flow");await navOps(1);
  for(const [width,height] of [[1440,900],[390,844],[640,360]]){
    await setViewport(width,height);
    await click(".notif-trigger");
    await waitFor(()=>visible(".notif-panel"),"Notification panel");
    await delay(350);
    await inspectPanel(".notif-panel");
    assert(await execute(()=>document.activeElement===document.querySelector(".notif-close-btn")),"Notification focus at "+width);
    await escape();
    await waitFor(async()=>!await present(".notif-panel"),"Notification closes with Escape");
    assert(await execute(()=>document.activeElement===document.querySelector(".notif-trigger")),"Notification focus restored");
    await click(".profile-chip-btn");
    await waitFor(()=>visible(".profile-menu-panel"),"Account panel");
    await delay(350);
    await inspectPanel(".profile-menu-panel");
    await escape();
    await waitFor(async()=>!await present(".profile-menu-panel"),"Account panel closes");
    assert(await execute(()=>document.activeElement===document.querySelector(".profile-chip-btn")),"Account focus restored");
    console.log("PASS dashboard disclosures at "+width+"x"+height);
  }
  for(const [width,height] of [[1440,900],[820,1180],[390,844],[320,568]]){
    await setViewport(width,height);
    assert.equal(await execute(()=>document.documentElement.scrollWidth>innerWidth+1),false,"Live directory horizontal overflow "+width);
    assert(await visible(".ops-room"));
  }
  await setViewport(1440,900);
  await openOperations("student","directory-large");await navOps(1);
  await waitFor(()=>hasOpsText(".ops-directory-pages","Showing 1–12 of 14 rooms"),"Large inventory first page");
  assert.equal(await execute(()=>document.querySelectorAll(".ops-room").length),12,"Bounded room-card rendering");
  await click("[data-directory-next]");
  await waitFor(()=>hasOpsText(".ops-directory-pages","Showing 13–14 of 14 rooms"),"Next directory page");
  assert.equal(await execute(()=>document.querySelectorAll(".ops-room").length),2);
  await typeValue(".ops-filters input[placeholder=\"Room code, name or building\"]","lab213");
  await waitFor(()=>hasOpsText(".ops-room","LAB 213"),"Compact room-code search");
  assert.equal(await execute(()=>document.querySelectorAll(".ops-room").length),1);
  await click(".ops-filter-footer button");
  await waitFor(()=>hasOpsText(".ops-directory-pages","Showing 1–12 of 14 rooms"),"Clear filters resets page");
  await setViewport(390,844);
  assert.equal(await execute(()=>document.documentElement.scrollWidth>innerWidth+1),false,"Large directory mobile overflow");
  await setViewport(1440,900);
  await execute(()=>window.scrollTo({top:document.documentElement.scrollHeight,behavior:"instant"}));
  await waitFor(()=>execute(()=>window.scrollY>200),"Long directory scrolled");
  await navOps(2);
  await waitFor(()=>visible(".ops-booking[open]"),"Request opens over directory");
  assert(await execute(()=>document.activeElement.closest(".ops-booking")!==null),"Focus moves into request");
  await escape();
  await waitFor(async()=>!await present(".ops-booking"),"Escape closes request");
  assert(await hasOpsText(".ops-heading h1","Campus Directory"),"Underlying section preserved");
  await navOps(3);
  await waitFor(()=>execute(()=>window.scrollY<=1&&document.activeElement===document.querySelector("#dashboard-main")),"Section navigation resets scroll and focuses content");
  await navOps(1);
  await waitFor(()=>hasOpsText(".ops-heading h1","Campus Directory"),"Directory title restored");
  await openOperations("student","ui-refinement");
  await click('[data-map-pin="bbbbbbbb-0000-4000-8000-000000000001"]');
  await waitFor(()=>visible(".ops-plan-switcher"),"Direct academic building plan");
  assert.deepEqual(await execute(()=>[...document.querySelectorAll(".ops-plan-switcher button")].map(b=>b.textContent)),["Floor 3","4F","5F","6F","7F"]);
  await click(".ops-floor-plan .fp-room");
  await click(".ops-plan-switcher button:nth-child(2)");
  assert.deepEqual(await execute(()=>[...document.querySelectorAll(".ops-plan-switcher button")].map(b=>b.textContent)),["3F","Floor 4","5F","6F","7F"]);
  assert(await execute(()=>{
    const title=document.querySelector(".ops-plan-title h3").getBoundingClientRect();
    const back=document.querySelector(".ops-plan-title button").getBoundingClientRect();
    return title.left>back.right&&title.top<back.bottom;
  }),"Campus map and building title share a row");
  assert.equal(await present(".ops-plan-center .fp-legend,.ops-plan-panel > header button"),false);
  await waitFor(()=>hasOpsText(".ops-plan-panel","IL401A"),"New floor room data");
  assert.equal(await present(".ops-plan-room[data-expanded=true]"),false,"Floor switch clears selection");
  await click(".ops-plan-title > button");
  await click('[data-map-pin="bbbbbbbb-0000-4000-8000-000000000003"]');
  await click('.ops-floor-plan .fp-room[aria-label^="LAB 103,"]');
  const selectedLab='.ops-plan-room[data-expanded=true]';
  assert(await hasOpsText(selectedLab,"Available"),"Pending requests do not block the time slot");
  await click(selectedLab+" .ops-plan-reserve");
  await waitFor(()=>visible(".ops-booking[open]"),"Floor plan opens booking dialog");
  for(const [width,height] of [[1024,568],[390,650],[320,568]]){
    await setViewport(width,height);
    assert(await execute(()=>{
      const dialog=document.querySelector(".ops-booking");
      return dialog.scrollHeight<=dialog.clientHeight+1&&dialog.scrollWidth<=dialog.clientWidth+1&&dialog.querySelector("button[type=submit]").getBoundingClientRect().bottom<=innerHeight;
    }),"Request fits without scrolling at "+width);
  }
  await setViewport(1440,900);
  assert(await execute(()=>document.querySelector(".ops-booking select").selectedOptions[0].textContent.includes("LAB 103")),"Correct plan room selected");
  assert.equal(await execute(()=>document.querySelector(".ops-booking [type=submit]").textContent),"Submit");
  await wd("/actions","POST",{actions:[{type:"pointer",id:"mouse",parameters:{pointerType:"mouse"},actions:[
    {type:"pointerMove",duration:0,origin:"viewport",x:4,y:4},{type:"pointerDown",button:0},{type:"pointerUp",button:0}
  ]}]});
  await waitFor(async()=>!await present(".ops-booking"),"Backdrop closes the booking");
  await waitFor(()=>visible(selectedLab+" .ops-plan-reserve"),"Plan selection preserved");
  const planTab=await wd("/window","GET");
  const reviewTab=(await wd("/window/new","POST",{type:"tab"})).handle;
  await wd("/window","POST",{handle:reviewTab});
  await openOperations("admin","ui-refinement");
  assert(await hasOpsText(".ops-review-list","Prof. Alina Marasigan"),"Assigned professor appears in review");
  assert(await hasOpsText(".ops-review-list .ops-faculty","College of Computer Science"));
  assert(await hasOpsText(".ops-review-list","Information Management"),"Additional academic schedule loaded");
  assert(await execute(()=>document.querySelector(".ops-analytics").getBoundingClientRect().top>=document.querySelector(".ops-review-list").getBoundingClientRect().bottom),"Analytics follows reservation review");
  async function checkDisclosure(selector){
    const heights=()=>execute(sel=>[...document.querySelectorAll(sel)].slice(0,2).map(card=>card.offsetHeight),selector);
    const [first,second]=await heights();
    await click(selector+" summary");
    await waitFor(async()=>(await heights())[0]>first,"Details expand");
    await delay(280);
    assert.equal((await heights())[1],second,"Adjacent card keeps its height");
    await click(selector+" summary");
    await waitFor(async()=>(await heights())[0]===first,"Details collapse");
  }
  assert(await visible(".ops-review-card .ops-review-location"),"Location visible before opening details");
  assert(await execute(()=>{
    const card=[...document.querySelectorAll(".ops-review-card")].find(el=>el.querySelector(".ops-room-code")?.textContent==="IL502A");
    return card?.querySelector(".ops-review-location span")?.textContent==="Computer Laboratory · New Academic Building"
      && card.querySelector("details:not([open]) .ops-booking-details dd")?.textContent==="Floor 5 · 36 seats";
  }),"Review keeps floor and capacity inside booking details");
  await checkDisclosure(".ops-review-card");
  await click(".ops-metrics button:nth-child(3)");
  await waitFor(()=>hasOpsText(".ops-record","Chemistry workshop"),"Pending metric opens the review filter");
  assert.equal(await execute(()=>document.querySelector("[data-review-view]").value),"pending");
  await confirmOps(".ops-record .btn-primary");
  await waitFor(()=>hasOpsText(".ops-panel","No pending requests."),"Pending queue updates on approval");
  await click(".ops-metrics button:nth-child(2)");
  await waitFor(()=>execute(()=>document.querySelectorAll(".ops-review-card").length===14),"Active and upcoming approvals only");
  await wd("/window","DELETE");
  await wd("/window","POST",{handle:planTab});
  await waitFor(()=>hasOpsText(selectedLab,"Reserved"),"Approval updates the open room without navigation");
  assert.equal(await present(selectedLab+" .ops-plan-reserve"),false,"Reserved room action removed");
  console.log("PASS direct populated plans, admin metric filters and synchronized approval");
  await openOperations("instructor","ui-refinement");await navOps(1);
  await typeValue('.ops-filters input[placeholder="Room code, name or building"]',"LAB 10");
  await waitFor(()=>hasOpsText(".ops-room","LAB 101"),"Instructor lab directory");
  await checkDisclosure(".ops-room-grid .ops-room");
  await openOperations("admin","reports");
  assert(await hasOpsText(".ops-heading h1","Reservation review"),"Administrator review title");
  await click('.ops-analytics .view-switch button:last-child');
  assert(await hasOpsText('.ops-analytics .admin-pie-legend','Approved1'),"Pie totals use loaded reservations");
  await click('.ops-analytics .view-switch button:first-child');
  assert(await hasOpsText('.ops-analytics .admin-bar-list','Approved1 (100%)'),"Bar view uses the same totals");
  await waitFor(()=>hasOpsText(".ops-panel","No current requests or bookings."),"Historical bookings hidden by default");
  assert.equal(await present(".ops-record"),false,"History absent from current queue");
  const reviewSelect=await wd("/element","POST",{using:"css selector",value:"[data-review-view]"});
  await wd("/element/"+reviewSelect["element-6066-11e4-a52e-4f735466cecf"]+"/value","POST",{text:"\uE015\uE015",value:["\uE015","\uE015"]});
  await waitFor(()=>execute(()=>document.querySelector("[data-review-view]").value==="history"),"History view selected");
  await waitFor(()=>hasOpsText(".ops-record","Private fixture subject"),"Authorized historical reservation accessible");
  await openOperations("student","write-failure");await navOps(1);
  await click(".ops-room .btn-primary");
  await waitFor(()=>visible(".ops-booking[open]"),"Request opens for a free room");
  assert.equal(await present(".ops-request-preview"),false,"No redundant message when clear");
  await typeValue(".ops-form input[maxlength='120']","Recovery fixture");
  await typeValue(".ops-form textarea","Preserve this purpose");
  await click(".ops-form button[type=submit]");
  await waitFor(()=>hasOpsText(".ops-write-feedback","could not be confirmed"),"Persistent sanitized write failure");
  assert.equal(await hasOpsText(".ops-write-feedback","Private fixture gateway detail"),false,"Raw gateway errors remain private");
  assert.equal(await execute(()=>document.querySelector(".ops-form textarea").value),"Preserve this purpose","Failed request retains draft");
  await click(".ops-write-feedback .ops-actions button:first-child");
  await waitFor(()=>visible('.ops-sync[data-status="live"]'),"Recovery refresh completes");
  assert(await visible(".ops-write-feedback"),"Refresh does not dismiss an ambiguous write outcome");
  await click(".ops-write-feedback .ops-actions button:last-child");
  await waitFor(async()=>!await present(".ops-write-feedback"),"Explicit dismissal of write feedback");
  await escape();
  await waitFor(async()=>!await present(".ops-booking"),"Close request after failure");
  await navOps(3);
  await waitFor(()=>hasOpsText(".ops-panel","No current requests or bookings."),"No simulated booking on write failure");
  await openOperations("student","flow");await navOps(1);
  assert(await visible('.ops-room[data-availability="clear"] .btn-primary'),"Free room can be requested");
  assert.equal(await present(".ops-time-filter,.ops-availability-controls"),false,"Booking times are edited only inside the form");
  await typeValue('.ops-filters input[type="number"]',"31");
  await waitFor(()=>hasOpsText(".ops-panel","No rooms match your filters"),"Minimum capacity excludes undersized room");
  await click(".ops-filter-footer button");
  await waitFor(()=>visible(".ops-room"),"Reset availability filters");
  await click(".ops-room .btn-primary");
  await waitFor(()=>visible(".ops-form"),"Room request form");
  assert(await execute(()=>{
    const [start,end]=[...document.querySelectorAll('.ops-booking input[type="datetime-local"]')].map(input=>Date.parse(input.value+"+08:00"));
    return start>Date.now()&&end-start===3600000;
  }),"Request defaults to a future one-hour interval");
  await typeValue(".ops-form input[maxlength='120']","Cross-role booking");
  await typeValue(".ops-form textarea","Fixture reservation request");
  await click(".ops-form button[type=submit]");
  await waitFor(()=>hasOpsText(".ops-record","Pending"),"Submitted reservation shown as pending");
  const studentTab=await wd("/window","GET");
  const adminTab=(await wd("/window/new","POST",{type:"tab"})).handle;
  await wd("/window","POST",{handle:adminTab});
  await openOperations("admin","flow");
  await waitFor(()=>hasOpsText(".ops-record","Cross-role booking"),"Admin sees student request");
  await confirmOps(".ops-record .btn-primary");
  await waitFor(()=>hasOpsText(".ops-record","Approved"),"Approved reservation in review");
  await wd("/window","POST",{handle:studentTab});
  await waitFor(()=>hasOpsText(".ops-record","Approved"),"Student sees decision in the open tab");
  await navOps(1);
  await waitFor(()=>hasOpsText('.ops-room[data-availability="conflict"]',"Reserved"),"Approval immediately changes availability");
  assert.equal(await present(".ops-room .btn-primary"),false,"Cannot request conflicting interval");
  await click(".ops-filter-check input");
  await waitFor(()=>hasOpsText(".ops-panel","No rooms match your filters"),"Conflict-free filter removes booked room");
  await click(".ops-filter-footer button");
  await waitFor(()=>visible(".ops-room"),"Reset conflict filter");
  await wd("/window","POST",{handle:adminTab});await wd("/window","DELETE");await wd("/window","POST",{handle:studentTab});
  await openOperations("security","flow");
  await waitFor(()=>hasOpsText(".ops-record","Approved"),"Security sees approved task");
  assert.equal(await hasOpsText(".ops-record","Fixture reservation request"),false,"Security cannot see booking purpose");
  await confirmOps(".ops-record .ops-actions button:first-child");
  await waitFor(()=>hasOpsText(".ops-record","Verified vacant"),"Vacancy recorded");
  await confirmOps(".ops-record .ops-actions button:nth-child(2)");
  await waitFor(()=>hasOpsText(".ops-record","Verified occupied"),"Occupancy recorded");
  await flagRoom(".ops-record .ops-danger");
  await waitFor(()=>hasOpsText(".ops-record","Safety restricted"),"Safety flag recorded");
  await openOperations("student","flow");await navOps(1);
  await waitFor(()=>hasOpsText(".ops-room","Safety restricted"),"Student sees safety restriction");
  assert.equal(await present(".ops-room .btn-primary"),false,"No request for restricted room");
  await openOperations("admin","flow");await navOps(3);
  await waitFor(()=>hasOpsText(".ops-room","Safety restricted"),"Admin sees safety restriction");
  await confirmOps(".ops-room button");
  await waitFor(()=>hasOpsText(".ops-panel","No active safety restrictions"),"Restriction cleared");
  await openOperations("student","flow");await navOps(1);
  await waitFor(()=>hasOpsText(".ops-room","Not verified"),"Clearance did not fabricate vacancy");
  await openOperations("instructor","release");
  await navOps(3);await waitFor(()=>hasOpsText(".ops-record","Fixture class"),"Instructor sees own active reservation");
  await confirmOps(".ops-record .ops-actions button");
  await waitFor(()=>hasOpsText(".ops-record","Release proposed"),"Owner proposes release");
  await openOperations("security","release");
  await waitFor(()=>hasOpsText(".ops-record","Release proposed"),"Security sees release proposal");
  await confirmOps(".ops-record .btn-primary");
  await waitFor(()=>hasOpsText(".ops-panel","No active verification or release tasks"),"Release confirmed");
  await openOperations("instructor","release");await navOps(3);
  await waitFor(()=>hasOpsText(".ops-panel","No current requests or bookings."),"Released booking removed from Current");
  await click(".booking-switch button:last-child");
  await waitFor(()=>hasOpsText(".ops-record","Released"),"Instructor sees confirmed release");
  await openOperations("student","release");await navOps(3);
  await waitFor(()=>hasOpsText(".ops-panel","No current requests or bookings."),"No other owner's reservation");
  await openOperations("admin","empty");await navOps(4);
  await waitFor(()=>visible(".ops-inventory"),"Inventory registration");
  await typeValue(".ops-inventory form:first-child label:nth-of-type(1) input","Test campus");
  await typeValue(".ops-inventory form:first-child label:nth-of-type(2) input","TEST");
  await typeValue(".ops-inventory form:first-child label:nth-of-type(3) input","New fixture building");
  await click(".ops-inventory form:first-child button");
  await waitFor(()=>hasOpsText(".ops-inventory form:nth-child(2) select","New fixture building"),"Registered building available");
  // Native option elements have no layout box while the select is closed.
  // Send keys to the visible select control, not to a hidden option, and
  // verify the chosen value before submitting the room registration.
  const buildingSelect=".ops-inventory form:nth-child(2) select";
  const expectedBuilding=await execute(s=>{
    const select=document.querySelector(s);
    const option=[...select.options].find(o=>o.textContent.includes("New fixture building"));
    return option?.value??"";
  },buildingSelect);
  assert(expectedBuilding,"Registered building must have a nonempty option value");
  await waitFor(()=>visible(buildingSelect),"Building selector visible");
  const selectElement=await wd("/element","POST",{using:"css selector",value:buildingSelect});
  // WebDriver Element Send Keys focuses the native select and changes the
  // selection through browser input events, including React's onChange.
  await wd("/element/"+selectElement["element-6066-11e4-a52e-4f735466cecf"]+"/value","POST",{text:"\uE015",value:["\uE015"]});
  await waitFor(()=>execute((s,v)=>document.querySelector(s).value===v,buildingSelect,expectedBuilding),"Registered building selected");
  await typeValue(".ops-inventory form:nth-child(2) input[maxlength='40']","101");
  await typeValue(".ops-inventory form:nth-child(2) input[maxlength='120']","New fixture room");
  await typeValue(".ops-inventory form:nth-child(2) input[step='1']","1");
  await click(".ops-inventory form:nth-child(2) button");
  await waitFor(()=>hasOpsText(".ops-panel","1 registered rooms"),"Room registered");
  await waitFor(()=>hasOpsText(".ops-inventory-list","New fixture building"),"Registered inventory visible");
  await click(".ops-inventory-list summary");
  await waitFor(()=>visible(".ops-inventory-list li"),"Inventory building expands");
  assert(await hasOpsText(".ops-inventory-list li","New fixture room"));
  // The selected building is retained after room registration. An identical
  // code is detected before a duplicate write is attempted.
  await typeValue(".ops-inventory form:nth-child(2) input[maxlength='40']","101");
  await typeValue(".ops-inventory form:nth-child(2) input[maxlength='120']","Duplicate fixture");
  await typeValue(".ops-inventory form:nth-child(2) input[step='1']","1");
  await click(".ops-inventory form:nth-child(2) button");
  await waitFor(()=>hasOpsText(".ops-reason","already registered"),"Duplicate room feedback");
  assert(await hasOpsText(".ops-panel","1 registered rooms"));
  await click(".ops-building-actions button");
  await waitFor(()=>visible("dialog.ops-inventory-editor[open]"),"Building editor");
  await typeValue("dialog.ops-inventory-editor [data-inventory-edit-name]"," updated");
  await click("dialog.ops-inventory-editor button[type=submit]");
  await waitFor(async()=>!await present("dialog.ops-inventory-editor[open]"),"Building saved");
  await waitFor(()=>hasOpsText(".ops-inventory-list summary","New fixture building updated"),"Building correction persisted");
  await click(".ops-inventory-record .ops-actions button:first-child");
  await waitFor(()=>visible("dialog.ops-inventory-editor[open]"),"Room editor");
  await typeValue("dialog.ops-inventory-editor [data-inventory-edit-name]"," updated");
  await click("dialog.ops-inventory-editor button[type=submit]");
  await waitFor(async()=>!await present("dialog.ops-inventory-editor[open]"),"Room edit saved");
  await waitFor(()=>hasOpsText(".ops-inventory-list li","New fixture room updated"),"Room correction persisted");
  await confirmOps(".ops-inventory-record .ops-actions button:nth-child(2)");
  await waitFor(async()=>!await present(".ops-inventory-list li"),"Archived room hidden from default active inventory");
  async function chooseInventoryArchive(){
    const el=await wd("/element","POST",{using:"css selector",value:"[data-inventory-view]"});
    await wd("/element/"+el["element-6066-11e4-a52e-4f735466cecf"]+"/value","POST",{text:"\uE015",value:["\uE015"]});
    await waitFor(()=>execute(()=>document.querySelector("[data-inventory-view]").value==="archived"),"Archived inventory selected");
    await waitFor(()=>visible(".ops-inventory-list summary"),"Archived inventory retained");
    // Closed native details may retain descendant layout boxes. Test the
    // disclosure state rather than treating a descendant rectangle as visible.
    if(!await execute(()=>document.querySelector(".ops-inventory-list details")?.open===true))await click(".ops-inventory-list summary");
    await waitFor(()=>execute(()=>document.querySelector(".ops-inventory-list details")?.open===true),"Archived building expanded");
    await waitFor(()=>hasOpsText(".ops-inventory-list li","Inactive"),"Deactivation visible in archive");
  }
  await chooseInventoryArchive();
  await waitFor(()=>hasOpsText(".ops-history-list","Room deactivated"),"Deactivation history visible");
  await openOperations("student","empty");await navOps(1);
  await waitFor(()=>hasOpsText(".ops-panel","No active rooms are registered."),"Inactive room absent from student directory");
  assert.equal(await present(".ops-room"),false);
  assert.equal(await present(".ops-maintenance"),false);
  await openOperations("admin","empty");await navOps(4);
  await chooseInventoryArchive();
  await confirmOps(".ops-inventory-record .ops-actions button:nth-child(2)");
  await waitFor(()=>hasOpsText(".ops-history-list","Room reactivated"),"Reactivation history visible");
  await openOperations("admin","empty");await navOps(4);
  await waitFor(()=>visible(".ops-inventory-list summary"),"Active inventory restored");
  await click(".ops-inventory-list summary");
  await waitFor(()=>hasOpsText(".ops-inventory-list li","Active"),"Active room restored");
  await openOperations("student","empty");await navOps(1);
  await waitFor(()=>hasOpsText(".ops-room","New fixture room"),"New verified inventory visible to student");
  // A server-side inventory rejection remains visible inside the native modal.
  await openOperations("admin","inventory-write-failure");await navOps(4);
  await waitFor(()=>visible(".ops-inventory-list summary"),"Inventory error fixture loaded");
  await click(".ops-inventory-list summary");
  await click(".ops-inventory-record .ops-actions button:first-child");
  await waitFor(()=>visible("dialog.ops-inventory-editor[open]"),"Inventory error editor");
  await typeValue("dialog.ops-inventory-editor [data-inventory-edit-name]"," revised");
  const inventoryDraft=await execute(()=>document.querySelector("[data-inventory-edit-name]").value);
  await click("dialog.ops-inventory-editor button[type=submit]");
  await waitFor(()=>hasOpsText("dialog.ops-inventory-editor[open] [data-inventory-edit-error]","That inventory code already exists"),"Server rejection visible inside modal");
  assert.equal(await execute(()=>document.querySelector("[data-inventory-edit-name]").value),inventoryDraft,"Failed save retains draft");
  assert(await hasOpsText(".ops-inventory-list li","Fixture room"),"Rejected update leaves existing record");
  assert.equal(await hasOpsText(".ops-inventory-list li","revised"),false);
  await click("dialog.ops-inventory-editor button[type=button]");
  await waitFor(async()=>!await present("dialog.ops-inventory-editor[open]"),"Inventory error dialog dismisses");
  console.log("PASS inventory rejection feedback and draft retention inside modal");
  // Real map UI over an isolated fictional inventory. No default pins.
  await openOperations("admin","map");await navOps(5);
  await waitFor(()=>visible(".ops-campus-map"),"Admin campus map");
  await waitFor(()=>hasOpsText(".ops-map-frame","No verified positions yet"),"No default map pins");
  assert.equal(await present(".ops-map-pin"),false);
  await click(".ops-map-building");
  await waitFor(()=>execute(()=>{const b=document.querySelector("[data-map-edit]");return !!b&&!b.disabled;}),"Reference image loaded and map editor available");
  await click("[data-map-edit]");
  await typeValue("[data-map-x]","0");
  await typeValue("[data-map-y]","100");
  assert.equal(await execute(()=>document.querySelector(".ops-map-editor button[type=submit]").disabled),true,"Verification acknowledgement required");
  await click(".ops-map-verify input");
  await confirmOps(".ops-map-editor button[type=submit]");
  await waitFor(()=>visible(".ops-map-pin"),"Verified pin published");
  assert.deepEqual(await execute(()=>{const p=document.querySelector(".ops-map-pin");return [p.style.left,p.style.top]}),["0%","100%"],"Map anchor preserves image percentages");
  await openOperations("student","map");await navOps(4);
  await waitFor(()=>visible(".ops-map-pin"),"Student sees verified pin");
  assert.equal(await present("[data-map-edit]"),false,"Student has no map editing control");
  for(const [width,height] of [[1440,900],[390,844],[320,568]]){
    await setViewport(width,height);
    assert.equal(await execute(()=>document.documentElement.scrollWidth>innerWidth+1),false,"Campus map horizontal overflow "+width);
  }
  await setViewport(1440,900);
  await click(".ops-map-pin");
  await waitFor(()=>hasOpsText(".ops-map-rooms","Second floor fixture"),"Selected building exposes registered floors");
  await click(".ops-map-rooms .ops-room-grid > div:first-child .ops-room .btn-primary");
  await waitFor(()=>visible(".ops-form"),"Map connects to real reservation form");
  assert.equal(await execute(()=>document.querySelector(".ops-form select").value),"aaaaaaaa-0000-0000-0000-000000000001","Map booking preserves room ID");
  await openOperations("security","map");await navOps(3);await waitFor(()=>visible(".ops-map-pin"),"Security map");
  await click(".ops-map-pin");await waitFor(()=>visible(".ops-map-rooms .ops-room"),"Security room on map");
  await flagRoom(".ops-map-rooms .ops-room-grid > div:first-child .ops-room .ops-danger");
  await waitFor(()=>hasOpsText(".ops-map-rooms .ops-room-grid > div:first-child .ops-room","Safety restricted"),"Safety flag updates map room");
  await openOperations("student","map");await navOps(4);await waitFor(()=>visible(".ops-map-pin"),"Student map after flag");
  await click(".ops-map-pin");await waitFor(()=>hasOpsText(".ops-map-rooms .ops-room-grid > div:first-child .ops-room","Safety restricted"),"Student sees map room restriction");
  assert.equal(await present(".ops-map-rooms .ops-room-grid > div:first-child .ops-room .btn-primary"),false,"No map action on restricted room");
  await openOperations("admin","map");await navOps(5);await waitFor(()=>visible(".ops-map-pin"),"Admin map after verification");
  await click(".ops-map-pin");await confirmOps("[data-map-clear]");
  await waitFor(async()=>!await present(".ops-map-pin"),"Removed pin no longer displayed");
  await openOperations("instructor","map");await navOps(4);
  await waitFor(()=>visible(".ops-map-building"),"Unpinned building remains browsable by instructor");
  assert.equal(await present(".ops-map-pin"),false);
  await click(".ops-map-building");await waitFor(()=>visible(".ops-map-rooms .ops-room"),"Unpinned building retains real rooms");
  console.log("PASS verified campus map, role visibility, image-relative pins, map-to-reservation, restrictions and unpinned fallback");
  // Four owner-designated image anchors, using only a separate fixture.
  // Verify the rendered image and pin geometry, not just CSS percentages.
  // Use native pointer hit testing at both narrow and wide viewports.
  const reviewedPins=[
    {id:"bbbbbbbb-0000-4000-8000-000000000001",code:"NAB",display:"IL",name:"New Academic Building",x:35,y:21.5,floors:7},
    {id:"bbbbbbbb-0000-4000-8000-000000000002",code:"IC",display:"BH",name:"Belmonte Hall",x:58.5,y:24.5,floors:6},
    {id:"bbbbbbbb-0000-4000-8000-000000000003",code:"BAT",display:"IL",name:"Bautista Building",x:26.5,y:45.5,floors:9},
    {id:"bbbbbbbb-0000-4000-8000-000000000004",code:"ADM",display:"AB",name:"Administration Building",x:72.5,y:50.5,floors:4},
  ];
  for(const [role,index] of [["student",4],["instructor",4],["security",3],["admin",5]]){
    await setViewport(1440,900);
    await openOperations(role,"map-reference");await navOps(index);
    await waitFor(()=>execute(()=>{const img=document.querySelector(".ops-map-stage > img");return !!img&&img.complete&&img.naturalWidth>0&&document.querySelectorAll(".ops-map-pin").length===4;}),role+" complete campus map");
    if (role === "student") {
      const pin = '[data-map-pin="' + reviewedPins[0].id + '"]';
      const shortcut = '[data-map-shortcut="' + reviewedPins[1].id + '"]';
      await execute(() => document.querySelector(".ops-map-stage").scrollIntoView({block:"center",behavior:"instant"}));
      async function moveOver(selector, x = 0, y = 0) {
        const element = await wd("/element", "POST", {using:"css selector", value:selector});
        await wd("/actions", "POST", {actions:[{type:"pointer", id:"map-mouse", parameters:{pointerType:"mouse"},
          actions:[{type:"pointerMove", origin:element, x, y, duration:100}]}]});
      }
      await moveOver(pin + " .ops-map-pin-label");
      await waitFor(() => execute(s => {
        const card = document.querySelector(s + " .campus-pin-card");
        return card.getBoundingClientRect().width > 0 && getComputedStyle(card).opacity === "1" && card.textContent.includes("New Academic Building");
      }, pin), "Building label opens its photo preview");
      assert.equal(await present('.map-spotlight[data-active="true"]'), true);
      assert.equal(await execute(() => document.querySelectorAll(".ops-map-pin.is-dimmed").length), 3);
      await moveOver(pin + " .campus-pin-cta");
      assert.equal(await present(pin + ".is-hovered"), true, "Preview stays open across the gap");
      await click(pin + " .campus-pin-cta");
      await waitFor(() => hasOpsText(".ops-map-details h3", "New Academic Building"), "Preview opens registered floors");
      await waitFor(() => execute(() => document.activeElement.matches(".ops-map-details")), "Floor control panel receives focus");
      await click(".ops-plan-title > button");
      await execute(() => document.querySelector(".ops-map-stage").scrollIntoView({block:"center",behavior:"instant"}));
      await moveOver(shortcut);
      await waitFor(() => hasOpsText(".ops-map-pin.is-hovered .campus-pin-card", "Belmonte Hall"), "Shortcut previews the matching building");
      await moveOver(".ops-map-stage > img", 0, -Math.floor(await execute(() => document.querySelector(".ops-map-stage").clientHeight * .4)));
      await waitFor(async () => !await present(".ops-map-pin.is-hovered"), "Leaving the map restores all labels");
      await execute(s => document.querySelector(s).focus(), pin);
      await key("\uE004");
      await waitFor(() => present(".ops-map-pin:focus-visible.is-hovered"), "Keyboard focus opens preview");
      await escape();
      assert.equal(await present(".ops-map-pin.is-hovered"), false, "Escape dismisses preview");
    }
    const viewports=role==="student"?sizes:[[1440,900],[320,568]];
    for(const [width,height] of viewports){
      await setViewport(width,height);
      const issues=await execute(expected=>{
        const img=document.querySelector(".ops-map-stage > img"),r=img.getBoundingClientRect(),errors=[];
        if(img.naturalWidth!==1376||img.naturalHeight!==768||!img.currentSrc)errors.push("Wrong aerial image dimensions");
        if(img.draggable||getComputedStyle(img).userSelect!=="none")errors.push("Aerial image can be dragged or highlighted");
        if(Math.abs(r.height-r.width*768/1376)>1.5)errors.push("Aerial image distorted or cropped");
        if(r.left<0||r.right>innerWidth+1||document.documentElement.scrollWidth>innerWidth+1)errors.push("Map overflows");
        if(document.querySelector(".ops-map-image-skeleton")||document.querySelector(".ops-map-stage").getAttribute("aria-busy")!=="false")errors.push("Loading layer remains after image load");
        if(document.querySelectorAll(".ops-map-pin").length!==expected.length)errors.push("Wrong pin count");
        for(const p of expected){
          const pin=[...document.querySelectorAll(".ops-map-pin")].find(e=>e.dataset.mapPin===p.id);
          if(!pin){errors.push("Missing "+p.code);continue;}
          if(getComputedStyle(pin).userSelect!=="none"||getComputedStyle(pin).pointerEvents!=="auto")errors.push("Pin selection or pointer behavior "+p.code);
          const q=pin.getBoundingClientRect(),x=q.left+q.width/2,y=q.top+q.height/2;
          if(Math.abs(x-(r.left+r.width*p.x/100))>1.5||Math.abs(y-(r.top+r.height*p.y/100))>1.5)errors.push("Pin drift "+p.code);
          if(pin.style.left!==p.x+"%"||pin.style.top!==p.y+"%")errors.push("Anchor changed "+p.code);
          if(q.width<32||q.height<32||q.left<0||q.right>innerWidth+1)errors.push("Unusable pin "+p.code);
          if(pin.getAttribute("aria-label")!=="Select mapped building "+p.name||pin.disabled)errors.push("Inaccessible pin "+p.code);
          if(getComputedStyle(pin.querySelector(".ops-map-pin-label")).pointerEvents!=="auto")errors.push("Pin label cannot open preview "+p.code);
        }
        return errors;
      },reviewedPins);
      assert.deepEqual(issues,[],role+" map geometry "+width+"x"+height);
      if(width===1440||width===320){
        assert(await hasOpsText(".ops-map-toolbar h2","Quezon City University - San Bartolome Campus"));
        await click(".ops-map-toolbar .view-switch button:last-child");
        await waitFor(()=>visible(".ops-map-building-list"),"List opens");
        assert.equal(await present(".ops-pin-settings"),role==="admin","Pin settings are admin only");
        await click(".ops-map-toolbar .view-switch button:first-child");
        await waitFor(()=>visible(".ops-map-frame"),"Map opens");
        for(const p of reviewedPins){
          await click('[data-map-pin="'+p.id+'"]');
          await waitFor(()=>hasOpsText(".ops-map-details h3",p.display+" · "+p.name),"Correct selected building "+p.code);
          assert.equal(await execute(id=>document.querySelector('[data-map-building="'+id+'"]').getAttribute("aria-pressed"),p.id),"true","Map and building list selection agree");
          assert.equal(await execute(()=>document.querySelectorAll('.ops-map-pin[aria-pressed="true"]').length),1);
          assert.deepEqual(await execute(()=>[...document.querySelectorAll(".ops-plan-switcher button")].map(b=>b.textContent)),["Floor 1"],"Only the populated floor is selectable");
          assert.equal(await present(".ops-floor-overview"),false,"Building opens directly into the plan");
          assert.equal(await visible(".ops-map-frame"),false,"Floor explorer replaces the aerial map");
          {
            const room = p.code + "-CHECK";
            await waitFor(() => visible(".ops-floor-plan .fp-room"), "Room appears on the live floor plan");
            assert(await hasOpsText(".ops-floor-plan .fp-room",room), "Uses registered room code");
            assert.equal(await present(".ops-floor-plan .fp-controls,.ops-plan-workspace .mini-floor-stack"),false,"Fixed board with one floor selector");
            const bounds = await execute(() => {
              const r = document.querySelector(".ops-floor-plan").getBoundingClientRect();
              return r.left >= 0 && r.right <= innerWidth+1 && r.width > 0;
            });
            assert(bounds, "Plan fits viewport");
            assert(await hasOpsText(".ops-plan-panel", room), "Room list matches the plan");
            const paneLayout = await execute(() => {
              const plan = document.querySelector(".ops-plan-center").getBoundingClientRect();
              const panel = document.querySelector(".ops-plan-panel").getBoundingClientRect();
              return innerWidth < 400 ? panel.top >= plan.bottom : plan.right <= panel.left;
            });
            assert(paneLayout, "Plan and room cards fit the layout");
            await click(".ops-floor-plan .fp-room");
            // The plan transfers focus on the next animation frame after React renders the card.
            await waitFor(() => execute(() => document.activeElement.id.startsWith("map-room-") && document.activeElement.getAttribute("aria-expanded")==="true"), "Plan opens the operational room card", 3000);
            assert(await hasOpsText(".ops-plan-room[data-expanded=true]", "Fixture room for "+p.code),"Expanded card shows live room name");
            await click(".ops-room-close");
            assert.equal(await present(".ops-plan-room[data-expanded=true]"),false,"Collapse keeps plan open");
          }
          assert.equal(await present("[data-map-edit],[data-map-clear]"),false,"Pin settings stay outside the plan");
          await click(".ops-plan-title > button");
          await waitFor(()=>visible(".ops-map-frame"),"Back restores the campus map");
        }
      }
    }
    // Refresh must not replace the photograph, reset selection, or restore a
    // loading overlay when authorized inventory is already present.
    await click('[data-map-pin="'+reviewedPins[3].id+'"]');
    await click(".ops-heading-actions button");
    await waitFor(()=>execute(()=>document.querySelector(".ops-heading-actions button")?.disabled===false&&document.querySelectorAll(".ops-map-pin").length===4),"Map refresh complete");
    assert.equal(await present(".ops-skeleton-panel,.ops-map-image-skeleton"),false);
    assert(await hasOpsText(".ops-map-details h3","AB · Administration Building"),"Refresh retains the selected building");
    console.log("PASS four original map anchors, responsive image, native pin clicks and refresh: "+role);
  }
  await setViewport(1440,900);
  // Academic schedule publication uses the same isolated role fixture.
  await openOperations("admin","academic");await navOps(6);
  await waitFor(()=>visible(".ops-academic-form"),"Academic publishing form");
  async function chooseFirstOption(selector){
    await waitFor(()=>visible(selector),"Academic selector visible");
    const el=await wd("/element","POST",{using:"css selector",value:selector});
    await wd("/element/"+el["element-6066-11e4-a52e-4f735466cecf"]+"/value","POST",{text:"\uE015",value:["\uE015"]});
    await waitFor(()=>execute(s=>!!document.querySelector(s).value,selector),"Academic option selected");
  }
  await chooseFirstOption("[data-academic-instructor]");
  await chooseFirstOption("[data-academic-room]");
  await typeValue("[data-academic-course]","Fixture scheduled course");
  await typeValue("[data-academic-section]","TEST-1");
  // Use the real numeric input with native clear + send keys.
  const weekElement=await wd("/element","POST",{using:"css selector",value:"[data-academic-weeks]"});
  await wd("/element/"+weekElement["element-6066-11e4-a52e-4f735466cecf"]+"/clear","POST",{});
  await typeValue("[data-academic-weeks]","2");
  await waitFor(()=>hasOpsText(".ops-academic-preview","2 planned occurrences"),"Weekly occurrence preview");
  assert.equal(await execute(()=>document.querySelector(".ops-academic-form button[type=submit]").disabled),true,"Explicit schedule verification required");
  await click("[data-academic-verify]");
  await click(".ops-academic-form button[type=submit]");
  await waitFor(()=>hasOpsText(".ops-academic-list","2 of 2 class occurrences"),"Atomic series published in fixture");
  await openOperations("instructor","academic");await navOps(5);
  await waitFor(()=>hasOpsText(".ops-academic-list","2 of 2 class occurrences"),"Instructor sees assigned weekly classes");
  assert.equal(await present(".ops-academic-form"),false,"Instructor cannot publish a schedule");
  await openOperations("student","academic");await navOps(1);
  assert.equal(await present(".ops-academic"),false);
  await waitFor(()=>hasOpsText(".ops-room","Next booking"),"Student sees approved room interval in details");
  assert.equal(await hasOpsText(".ops-room","Fixture scheduled course"),false,"Other user's class details private");
  await openOperations("instructor","academic-active");await navOps(5);
  await waitFor(()=>hasOpsText(".ops-record","Awaiting session confirmation"),"Active class awaiting instructor confirmation");
  assert(await visible(".ops-class-card"),"Instructor uses the restored class card");
  assert(await hasOpsText(".ops-class-observation","Not verified"),"Class card does not infer physical vacancy");
  assert.equal(await hasOpsText(".ops-class-card","Proceed to class"),false,"Obsolete turnover control is not recreated");
  await click(".ops-class-card .ops-actions button:last-child");
  await waitFor(()=>hasOpsText(".ops-map-located","Selected room: FIX-101"),"Locate on map opens the assigned live room and floor");
  assert.equal(await execute(()=>document.querySelector(".ops-map-details select").value),"1","Locate on map preserves assigned floor");
  assert.equal(await present("[data-map-edit]"),false,"Instructor cannot change building anchors");
  await navOps(5);
  await confirmOps(".ops-academic-records .ops-record .btn-primary");
  await waitFor(()=>hasOpsText(".ops-record","Session confirmed"),"Instructor confirmation persisted");
  await navOps(1);await waitFor(()=>hasOpsText(".ops-room","Not verified"),"Session confirmation did not certify occupancy");
  await navOps(5);await confirmOps(".ops-academic-records .ops-record .ops-actions button");
  await waitFor(()=>hasOpsText(".ops-record","Release proposed"),"Class release proposed");
  await openOperations("security","academic-active");
  await waitFor(()=>hasOpsText(".ops-record","Release proposed"),"Security sees class release task");
  assert.equal(await hasOpsText(".ops-record","Active fixture class"),false,"Security task excludes private class details");
  await confirmOps(".ops-record .btn-primary");
  await waitFor(()=>hasOpsText(".ops-panel","No active verification or release tasks"),"Security releases class room");
  console.log("PASS academic series publication, instructor schedule, scoped data, session confirmation and release");
  // Future relocation: proposal must not change the booking or hold the destination.
  await openOperations("admin","relocation");await navOps(7);
  await waitFor(()=>visible(".ops-relocation-form"),"Relocation proposal form");
  await chooseFirstOption("[data-relocation-booking]");
  await chooseFirstOption("[data-relocation-destination]");
  assert.equal(await execute(()=>document.querySelector(".ops-relocation-form button[type=submit]").disabled),true,"Suitability acknowledgement required");
  await click("[data-relocation-verify]");
  await click(".ops-relocation-form button[type=submit]");
  await waitFor(()=>hasOpsText(".ops-relocation-record","Replacement proposed"),"Relocation proposed");
  await openOperations("student","relocation");await navOps(5);
  await waitFor(()=>hasOpsText(".ops-relocation-record","Not yet confirmed"),"Owner sees proposal but not approval");
  assert.equal(await present("[data-relocation-confirm]"),false);
  await navOps(3);await waitFor(()=>hasOpsText(".ops-record","FIX-101"),"Original room still assigned");
  await openOperations("security","relocation");await navOps(4);
  await waitFor(()=>visible("[data-relocation-confirm]"),"Security relocation queue");
  assert.equal(await hasOpsText(".ops-relocation-record","Private affected booking"),false,"Security proposal excludes private course");
  assert.equal(await execute(()=>document.querySelector("[data-relocation-confirm]").disabled),true);
  await click("[data-relocation-attest]");
  await confirmOps("[data-relocation-confirm]");
  await waitFor(()=>hasOpsText(".ops-relocation-record","Relocation confirmed"),"Future relocation confirmed");
  await openOperations("student","relocation");await navOps(3);
  await waitFor(()=>hasOpsText(".ops-record h3","FIX-102"),"Owner sees reassigned room");
  await navOps(5);await waitFor(()=>hasOpsText(".ops-relocation-record","Relocation confirmed"),"Completed owner history");
  for(const [width,height] of [[390,844],[320,568]]){
    await setViewport(width,height);
    assert.equal(await execute(()=>document.documentElement.scrollWidth>innerWidth+1),false,"Relocation history horizontal overflow "+width);
  }
  await setViewport(1440,900);
  // Active academic class: explicit physical vacancy and source-clearance attestation.
  await openOperations("admin","relocation-active");await navOps(7);
  await chooseFirstOption("[data-relocation-booking]");
  await chooseFirstOption("[data-relocation-destination]");
  await click("[data-relocation-verify]");await click(".ops-relocation-form button[type=submit]");
  await waitFor(()=>hasOpsText(".ops-relocation-record","Replacement proposed"),"Active relocation proposed");
  await openOperations("security","relocation-active");await navOps(4);
  await waitFor(()=>visible("[data-relocation-vacancy]"),"Active replacement needs vacancy observation");
  assert.equal(await execute(()=>document.querySelector("[data-relocation-confirm]").disabled),true);
  await confirmOps("[data-relocation-vacancy]");
  await waitFor(()=>hasOpsText(".ops-relocation-verification","Verified vacant"),"Physical vacancy recorded separately");
  await click("[data-relocation-attest]");
  assert.equal(await execute(()=>document.querySelector("[data-relocation-confirm]").disabled),true,"Active source clearance required");
  await click("[data-relocation-cleared]");await confirmOps("[data-relocation-confirm]");
  await waitFor(()=>hasOpsText(".ops-relocation-record","Relocation confirmed"),"Active class relocated");
  await navOps(2);await waitFor(()=>hasOpsText(".ops-room:first-child","Safety restricted"),"Original restriction preserved");
  await openOperations("instructor","relocation-active");await navOps(5);
  await waitFor(()=>hasOpsText(".ops-academic-records .ops-record h3","FIX-102"),"Class occurrence retains assignment and identity");
  assert(await execute(() => [...document.querySelectorAll(".ops-academic-records .ops-class-card")].some(card =>
    card.querySelector("h3")?.textContent.includes("FIX-102") &&
    card.querySelector("h3")?.textContent.includes("TEST-3") &&
    card.querySelector("time")?.textContent.startsWith("Class 1 ·")
  )), "Relocation preserves the section and occurrence on the reassigned class card");
  console.log("PASS emergency relocation proposal, role privacy, active verification, atomic assignment fixture and owner history");
  async function openInbox(){
    assert(!await hasOpsText("#dashboard-sidebar nav","Notifications"),"Inbox is only in the header");
    await click(".notif-trigger");
    await click(".notif-open-inbox");
    await waitFor(()=>hasOpsText(".ops-heading h1","Notifications"),"Full inbox opens from bell");
  }
  // Persistent notification UI, role-targeted announcements and receipts.
  await openOperations("admin","notifications");await openInbox();
  await waitFor(()=>visible(".ops-announcement-form"),"Announcement form");
  await typeValue("[data-announcement-title]","Fixture campus update");
  await typeValue("[data-announcement-body]","Fixture plain text campus notice.");
  assert.equal(await execute(()=>document.querySelector(".ops-announcement-form button[type=submit]").disabled),true,"Verified audience required");
  await click("[data-announcement-verify]");await click(".ops-announcement-form button[type=submit]");
  await waitFor(()=>hasOpsText(".ops-announcement","Fixture campus update"),"Published campus announcement");
  assert.equal(await present(".ops-notice"),false,"Publisher manages announcements without receiving them");
  await typeValue("[data-announcement-title]","Fixture faculty only");
  await typeValue("[data-announcement-body]","Fixture instructor message.");
  const audienceEl=await wd("/element","POST",{using:"css selector",value:"[data-announcement-audience]"});
  await wd("/element/"+audienceEl["element-6066-11e4-a52e-4f735466cecf"]+"/value","POST",{text:"\uE015\uE015",value:["\uE015","\uE015"]});
  await waitFor(()=>execute(()=>document.querySelector("[data-announcement-audience]").value==="instructor"),"Instructor audience selected");
  await click("[data-announcement-verify]");await click(".ops-announcement-form button[type=submit]");
  await waitFor(()=>hasOpsText(".ops-announcement","Fixture faculty only"),"Targeted announcement published");
  await openOperations("student","notifications");await openInbox();
  await waitFor(()=>hasOpsText(".ops-notice","Fixture campus update"),"Student sees campus notice");
  assert.equal(await execute(()=>document.querySelectorAll(".ops-notice").length),1,"Student cannot see faculty announcement");
  assert.equal(await present(".ops-announcement-form"),false,"Student cannot publish");
  await click(".notif-trigger");
  await waitFor(()=>visible(".notif-panel"),"Header notification inbox");
  await click(".notif-panel-tabs button:nth-child(2)");
  await click(".notif-item-toggle");
  await waitFor(()=>hasOpsText(".notif-panel-tabs button:nth-child(2)","Unread (0)"),"Header read receipt saved");
  assert(await hasOpsText(".notif-item-details","Fixture plain text campus notice."),"Expanded unread notice stays visible after receipt");
  await click(".notif-item-toggle");
  await waitFor(()=>hasOpsText(".notif-panel","No notifications in this view."),"Read item leaves unread view on collapse");
  assert(await execute(()=>document.activeElement===document.querySelector(".notif-panel-tabs button:nth-child(2)")),"Collapse restores focus before removing read item");
  await click(".notif-close-btn");
  await waitFor(()=>execute(()=>document.querySelector(".ops-notice").dataset.unread==="false"),"Full inbox reflects saved read receipt");
  await openOperations("student","notifications");await openInbox();
  await waitFor(()=>execute(()=>document.querySelector(".ops-notice")?.dataset.unread==="false"),"Read status survives reload");
  await openOperations("instructor","notifications");await openInbox();
  await waitFor(()=>execute(()=>document.querySelectorAll(".ops-notice[data-unread=true]").length===2),"Instructor has separate unread receipts and targeted notice");
  await click("[data-notice-read-all]");
  await waitFor(()=>execute(()=>document.querySelectorAll(".ops-notice[data-unread=true]").length===0),"Mark loaded inbox read persisted");
  for(const [width,height] of [[390,844],[320,568]]){
    await setViewport(width,height);
    assert.equal(await execute(()=>document.documentElement.scrollWidth>innerWidth+1),false,"Notification page horizontal overflow "+width);
  }
  await setViewport(1440,900);
  await openOperations("admin","notifications");await openInbox();
  await waitFor(()=>hasOpsText(".ops-announcement","Fixture faculty only"),"Announcement management");
  await confirmOps(".ops-announcement [data-announcement-withdraw]");
  await waitFor(()=>hasOpsText(".ops-announcement","Withdrawn"),"Announcement withdrawal");
  await openOperations("instructor","notifications");await openInbox();
  await waitFor(()=>execute(()=>document.querySelectorAll(".ops-notice").length===1),"Withdrawn notice removed from recipient inbox");
  await openOperations("security","notifications");await openInbox();
  await waitFor(()=>hasOpsText(".ops-notice","Fixture campus update"),"Security sees authorized campus announcement");
  assert.equal(await present(".ops-announcement-form"),false);
  console.log("PASS persistent notification inbox, role-targeted announcements, per-role fixture receipts, reload and withdrawal");
  // Admin aggregate report filters, privacy, responsive layout and empty state.
  await openOperations("admin","reports");await navOps(8);
  await waitFor(()=>visible(".ops-report-form"),"Administrative report filters");
  assert.equal(await execute(()=>document.querySelector("[data-report-export]").disabled),true,"Export requires a generated report");
  await click("[data-report-generate]");
  await waitFor(()=>visible("[data-report-skeleton]"),"Report results skeleton");
  assert.equal(await execute(()=>document.querySelector("[data-report-export]").disabled),true,"Loading report cannot export");
  assert.equal(await present("[data-report-kpi]"),false,"Skeleton never displays invented report totals");
  await waitFor(()=>hasOpsText('[data-report-kpi="allocated_seconds"]',"2"),"Report shows recorded allocated hours");
  assert.equal(await present("[data-report-skeleton]"),false,"Report skeleton replaced by authorized results");
  assert.equal(await hasOpsText(".ops-reports","Private fixture subject"),false,"Report excludes private course");
  assert.equal(await execute(()=>document.querySelector("[data-report-export]").disabled),false,"Confirmed report export available");
  await waitFor(()=>hasOpsText(".ops-report-room","FIX-101"),"Ranked room data");
  for(const [width,height] of [[390,844],[320,568]]){
    await setViewport(width,height);
    assert.equal(await execute(()=>document.documentElement.scrollWidth>innerWidth+1),false,"Report horizontal overflow "+width);
  }
  await setViewport(1440,900);
  const reportBuilding=await wd("/element","POST",{using:"css selector",value:"[data-report-building]"});
  await wd("/element/"+reportBuilding["element-6066-11e4-a52e-4f735466cecf"]+"/value","POST",{text:"\uE015\uE015",value:["\uE015","\uE015"]});
  await waitFor(()=>execute(()=>document.querySelector("[data-report-export]").disabled),"Changed filters invalidate export");
  await click("[data-report-generate]");
  await waitFor(()=>hasOpsText(".ops-reports","No allocated room time in this period"),"Empty building report");
  assert(await hasOpsText('[data-report-kpi="allocated_seconds"]',"0"));
  await openOperations("student","reports");
  assert.equal(await present(".ops-reports"),false,"Nonadmin report page not exposed");
  console.log("PASS admin reports, date and building filters, confirmed aggregates, empty state and mobile layout");
  await openOperations("student","denied");
  assert.equal(await present(".ops-room"),false,"No data fallback when access is denied");
  assert.equal(await present(".ops-skeleton-panel"),false,"Authorization failure replaces loading UI");
  console.log("PASS role workflows, cross-tab fixture synchronization, room restrictions, release, inventory lifecycle and maintenance history");
  // Exercise the real signed-out screen using the existing isolated fixture.
  await wd("/url","POST",{url:app+"/"});
  await waitFor(()=>visible('.workspace[data-screen="student"]'),"student dashboard before sign-out");
  await click(".profile-chip-btn");
  await click(".profile-menu-foot .logout-item");
  await waitFor(()=>visible(".login-card .sso-btn"),"signed-out login card");
  for(const [width,height] of [...sizes,[1353,605]]) {
    await setViewport(width,height);
    const footerErrors=await execute(()=>{
      const errors=[];
      const bar=document.querySelector(".login-consent");
      const row=document.querySelector(".login-form-options");
      const help=row?.querySelector(".login-help-trigger");
      const passkey=document.querySelector(".login-passkey");
      if(!bar||!row||!help||!passkey||!row.querySelector(".login-remember input")||!row.querySelector(".login-forgot"))return ["Missing login options"];
      if(bar.querySelectorAll(".login-consent-link").length!==2||!bar.textContent.includes("Terms of Service")||!bar.textContent.includes("Privacy Policy"))errors.push("Missing policy text");
      for(const button of [help,row.querySelector(".login-forgot"),passkey,...bar.querySelectorAll("button")]){
        const b=button.getBoundingClientRect();
        if(b.left< -1||b.right>innerWidth+1)errors.push("Login control outside viewport");
        if(button.scrollWidth>button.clientWidth+1)errors.push("Login control overflow");
        if(!button.classList.contains("login-consent-link")&&b.height<43)errors.push("Undersized touch target");
      }
      const a=help.getBoundingClientRect(),b=row.querySelector(".login-forgot").getBoundingClientRect();
      const remember=row.querySelector(".login-remember"),c=remember.getBoundingClientRect();
      if(remember.textContent.trim()!=="Remember me")errors.push("Remember me copy incorrect");
      if(Math.abs((b.top+b.bottom)-(c.top+c.bottom))>2)errors.push("Remember me and Forgot password are not on one row");
      if(c.right>b.left+1||a.top<Math.max(b.bottom,c.bottom)-1)errors.push("Help or recovery controls overlap");
      const submit=document.querySelector(".login-card > .login-submit");
      const stack=document.querySelector(".sso-stack");
      const providers=[...stack.querySelectorAll(".sso-btn")];
      if(providers.length!==3||stack.getBoundingClientRect().top<submit.getBoundingClientRect().bottom+8)errors.push("Providers must follow the Sign in button");
      if(submit.textContent.trim()!=="LOGIN"||submit.querySelector("svg"))errors.push("LOGIN label/arrow incorrect");
      const sr=submit.getBoundingClientRect();
      for(let i=0;i<providers.length;i++){
        const p=providers[i],r=p.getBoundingClientRect(),span=p.querySelector("span"),t=span.getBoundingClientRect();
        if(Math.abs(r.left-sr.left)>1||Math.abs(r.right-sr.right)>1||r.height<43)errors.push("Provider control not aligned");
        if(t.height>parseFloat(getComputedStyle(span).lineHeight)+1)errors.push("Provider text wraps");
        if(i&&Math.abs(r.top-providers[i-1].getBoundingClientRect().bottom-8)>1)errors.push("Provider spacing inconsistent");
      }
      const card=document.querySelector(".login-card").getBoundingClientRect();
      if(Math.abs((card.left+card.right)/2-innerWidth/2)>2)errors.push("Login card not horizontally centered");
      const header=document.querySelector(".login-top");
      const brand=header?.querySelector(".brand");
      const home=header?.querySelector(".login-home-link");
      const wrap=document.querySelector(".login-form-wrap").getBoundingClientRect();
      if(!brand||document.querySelector(".login-card .brand"))errors.push("Brand must be outside the card");
      if(!home||home.textContent.trim()!=="Home"||home.querySelector("svg"))errors.push("Home arrow or label incorrect");
      const theme=header?.querySelector(".login-nav-controls .icon-btn");
      if(!theme||header.querySelectorAll(".icon-btn").length!==1||header.querySelector(".auth-motion-toggle"))errors.push("Expected only the theme toggle beside Home");
      if(card.width>421||header.getBoundingClientRect().bottom>card.top+1)errors.push("Compact card overlaps header");
      if(theme&&home){
        const h=home.getBoundingClientRect(),b=theme.getBoundingClientRect();
        if(b.width<43||b.height<43||Math.abs(b.top-h.top)>2||Math.abs(b.left-h.right-8)>2)errors.push("Theme toggle is not aligned beside Home");
        if(b.left<0||b.right>innerWidth+1||brand&&brand.getBoundingClientRect().left<b.right+2)errors.push("Header controls overlap or overflow");
      }
      if(innerHeight>=768&&Math.abs((card.top+card.bottom)-(wrap.top+wrap.bottom-8))>3)errors.push("Login card not centered in available area");
      if(innerHeight>=768&&(card.top<0||card.bottom>innerHeight+1))errors.push("Login card does not fit a normal viewport");
      if(bar.scrollWidth>bar.clientWidth+1)errors.push("Consent text overflows");
      for(const link of bar.querySelectorAll("button"))if(getComputedStyle(link).textDecorationLine.includes("underline")&&!link.matches(":focus-visible"))errors.push("Policy link underlined outside keyboard focus");
      if(document.querySelector(".login-visual,.login-quote,.login-mobile-hero"))errors.push("Obsolete split screen present");
      if(document.querySelectorAll(".auth-campus-photo").length!==3)errors.push("Expected three campus photo layers");
      if(document.querySelector(".login-heading p"))errors.push("Redundant sign-in subtitle");
      if(innerWidth>=768&&innerHeight>=605&&(card.bottom>innerHeight+1||header.getBoundingClientRect().top<0||document.documentElement.scrollHeight>innerHeight+1))errors.push("Header and login must fit desktop viewport without scroll");
      if(document.documentElement.scrollWidth>innerWidth+1||document.body.scrollWidth>innerWidth+1)errors.push("Login page horizontal overflow");
      if(document.querySelector(".login-privacy,.login-campus-note"))errors.push("Removed login footer copy still present");
      if(document.querySelector(".login-card").textContent.includes("Your access level is assigned by an administrator after your identity is verified"))errors.push("Removed sign-in statement still present");
      return errors;
    });
    assert.deepEqual(footerErrors,[],"Login footer layout at "+width);
    for(const [selector,label] of [[".login-help-trigger","Sign-in help and account recovery"],[".login-forgot","Sign-in help and account recovery"],[".login-consent-link:first-of-type","Terms of Service"],[".login-consent-link:last-of-type","Privacy Policy"]]){
      // On short screens the footer may be below the fold. Scroll it into view
      // and verify real hit-testing before using WebDriver's native click.
      await execute(s=>document.querySelector(s).scrollIntoView({block:"center",inline:"nearest",behavior:"instant"}),selector);
      await waitFor(()=>execute(s=>{
        const e=document.querySelector(s),r=e.getBoundingClientRect();
        const x=r.left+r.width/2,y=r.top+r.height/2;
        return y>=0&&y<innerHeight&&x>=0&&x<innerWidth&&e.contains(document.elementFromPoint(x,y));
      },selector),label+" reachable after scroll");
      await click(selector);
      await waitFor(()=>visible('.login-dialog[role="dialog"]'),label+" dialog");
      if(selector.includes("login-forgot")||selector.includes("login-help-trigger"))assert.equal(await execute(s=>getComputedStyle(document.querySelector(s)).outlineStyle,selector),"none","Text action has no rectangular outline");
      await delay(250);
      assert.equal(await execute(()=>document.querySelector('.login-dialog[role="dialog"]').getAttribute("aria-label")),label);
      await inspectPanel(".login-dialog");
      if(label==="Terms of Service"||label==="Privacy Policy"){
        assert.equal(await present(".login-dialog .policy-review-note,.login-dialog .modal-submit"),false,"Policy uses only the X close control");
      }
      if(selector===".login-forgot"){
        assert(await visible(".help-reset-form input[type=email]"),"Recovery email input visible");
        // Native WebDriver input and submit; isolated fixture never sends mail.
        const el=await wd("/element","POST",{using:"css selector",value:".help-reset-form input[type=email]"});
        await wd("/element/"+el["element-6066-11e4-a52e-4f735466cecf"]+"/value","POST",{text:"student@example.test",value:Array.from("student@example.test")});
        await click(".help-reset-form button[type=submit]");
        await waitFor(()=>visible(".help-success-box"),"Recovery acknowledgement");
      }
      await escape();
      await waitFor(async()=>!await present(".login-dialog"),label+" closes");
      assert.equal(await execute(s=>document.activeElement===document.querySelector(s),selector),true,"Focus restored to "+label);
    }
    console.log("PASS login options, password recovery and policy dialogs at "+width+"x"+height);
  }
  // Check real help tab transitions at normal and narrow widths, including
  // password recovery. Record actual interpolated heights and constant width.
  for(const [width,height] of [[1440,900],[390,844],[320,568]]){
    await setViewport(width,height);
    await click(".login-help-trigger");
    await waitForInteractiveTarget(".login-dialog-tabs button:first-child");
    const dialogWidth=await execute(()=>document.querySelector(".login-help-dialog").getBoundingClientRect().width);
    for(const [index,topic] of [[3,"support"],[1,"reset"],[2,"access"],[1,"reset"],[3,"support"],[2,"access"]]){
      const selector=".login-dialog-tabs button:nth-child("+index+")";
      // Arm the recorder at the actual native click, not at the start of
      // WebDriver's potentially slow hit-target/animation settling checks.
      // Keep recording until the transition has settled; no fixed pre-click
      // sampling window that can expire before the user action.
      await execute(s=>{
        const button=document.querySelector(s);
        const viewport=document.querySelector(".login-help-viewport");
        const dialog=viewport.closest(".login-help-dialog");
        const record={before:null,frames:[],events:[],frame:0,stop:null};
        window.__helpHeightRecord=record;
        const geometry=()=>({height:viewport.getBoundingClientRect().height,width:dialog.getBoundingClientRect().width});
        const event=e=>{
          if(e.target===viewport&&e.propertyName==="height")record.events.push(e.type);
        };
        for(const type of ["transitionrun","transitionend","transitioncancel"])viewport.addEventListener(type,event);
        function sample(){
          if(!viewport.isConnected)return;
          record.frames.push(geometry());
          record.frame=requestAnimationFrame(sample);
        }
        button.addEventListener("click",()=>{
          if(record.before!==null)return;
          record.before=geometry().height;
          record.frames.push(geometry());
          record.frame=requestAnimationFrame(sample);
        },{capture:true,once:true});
        record.stop=()=>{
          cancelAnimationFrame(record.frame);
          for(const type of ["transitionrun","transitionend","transitioncancel"])viewport.removeEventListener(type,event);
        };
      },selector);
      await click(selector);
      await waitFor(()=>execute(k=>document.querySelector(".login-help-content")?.dataset.topic===k,topic),"Help topic "+topic);
      await waitForInteractiveTarget(selector);
      const result=await execute(()=>{
        const viewport=document.querySelector(".login-help-viewport");
        const record=window.__helpHeightRecord;
        record.stop();
        const result={before:record.before,height:viewport.getBoundingClientRect().height,natural:viewport.firstElementChild.getBoundingClientRect().height,width:viewport.closest(".login-help-dialog").getBoundingClientRect().width,frames:record.frames,events:record.events};
        delete window.__helpHeightRecord;
        return result;
      });
      assert(result.before!==null&&result.frames.length>1,"Native help click and rendered frames recorded");
      assert(Math.abs(result.width-dialogWidth)<=1,"Dialog width changes with topic");
      assert(Math.abs(result.height-result.natural)<=1,"Final help viewport clips content");
      assert(result.frames.every(f=>Math.abs(f.width-dialogWidth)<=1),"Dialog width changes during transition");
      if(Math.abs(result.height-result.before)>8){
        assert(result.events.includes("transitionrun"),"Missing real help height transition "+topic);
        const low=Math.min(result.before,result.height),high=Math.max(result.before,result.height);
        assert(result.frames.some(f=>f.height>low+2&&f.height<high-2),"Missing interpolated help height "+topic+" at "+width);
        assert(result.frames.every(f=>f.height>=low-2&&f.height<=high+2),"Help height overshoots "+topic);
      }
      await inspectPanel(".login-dialog");
      assert(await visible(".login-help-content .help-guide-item"),"Every tab uses the same content surface");
    }
    await click(".login-dialog .modal-close");
    await waitFor(async()=>!await present(".login-dialog"),"Help X closes");
    console.log("PASS consistent help panel width and interpolated tab heights at "+width+"x"+height);
  }
  // Click the whitespace and text with real pointer actions: neither may
  // toggle the checkbox. The native input and Space key must still work.
  await setViewport(1440,900);
  const remember=".login-remember input[type=checkbox]";
  const checked=await execute(s=>document.querySelector(s).checked,remember);
  const clickPoint=async point=>{
    await wd("/actions","POST",{actions:[{type:"pointer",id:"mouse",parameters:{pointerType:"mouse"},actions:[{type:"pointerMove",duration:0,origin:"viewport",x:Math.round(point.x),y:Math.round(point.y)},{type:"pointerDown",button:0},{type:"pointerUp",button:0}]}]});
  };
  const points=await execute(()=>{
    const label=document.querySelector(".login-remember > span:last-child").getBoundingClientRect();
    const forgot=document.querySelector(".login-forgot").getBoundingClientRect();
    return [{x:(label.right+forgot.left)/2,y:(label.top+label.bottom)/2},{x:(label.left+label.right)/2,y:(label.top+label.bottom)/2}];
  });
  for(const point of points){
    await clickPoint(point);
    assert.equal(await execute(s=>document.querySelector(s).checked,remember),checked,"Only checkbox is clickable");
  }
  await click(remember);
  assert.equal(await execute(s=>document.querySelector(s).checked,remember),!checked);
  assert.equal(await execute(s=>getComputedStyle(document.querySelector(s)).borderTopLeftRadius,remember),"5px");
  assert(await execute(s=>getComputedStyle(document.querySelector(s)).transitionDuration.split(",").some(v=>parseFloat(v)>0),remember),"Checkbox animates");
  await wd("/actions","POST",{actions:[{type:"key",id:"keyboard",actions:[{type:"keyDown",value:" "},{type:"keyUp",value:" "}]}]});
  assert.equal(await execute(s=>document.querySelector(s).checked,remember),checked,"Keyboard Space toggles checkbox");
  console.log("PASS precise checkbox hit target, radius, motion and keyboard operation");
  // Transient factor discovery failures never replace code entry with a
  // standalone retry panel, and cannot authorize a session.
  await wd("/url","POST",{url:app+"/?fixtureMfa=required&fixtureLookup=retry"});
  await waitFor(()=>visible(".mfa-code-input"),"Code entry during factor lookup");
  assert.equal(await present(".mfa-signout"),false);
  await waitForInteractiveTarget(".mfa-code-input");
  await typeValue(".mfa-code-input","012345");
  await waitFor(()=>execute(()=>!document.querySelector(".staff-mfa .login-submit").disabled),"Real factor becomes available after retry");
  assert.equal(await present(".workspace[data-screen]"),false);
  await wd("/url","POST",{url:app+"/?fixtureMfa=required&fixtureLookup=fail"});
  await waitFor(()=>visible(".mfa-reconnect"),"Persistent lookup failure is inline");
  assert(await visible(".mfa-code-input"));
  assert.equal(await execute(()=>document.querySelector(".staff-mfa .login-submit").disabled),true);
  assert.equal(await present(".workspace[data-screen]"),false);
  await click(".login-home-link");
  await waitFor(()=>visible(".landing-nav"),"Home safely cancels MFA session");
  console.log("PASS direct MFA entry, automatic factor retry and fail-closed recovery");
  // First-time enrollment uses only fictional QR and setup-key fixtures.
  await wd("/goog/cdp/execute","POST",{cmd:"Browser.grantPermissions",params:{origin:app,permissions:["clipboardReadWrite","clipboardSanitizedWrite"]}});
  for(const [width,height] of sizes){
    await setViewport(width,height);
    await wd("/url","POST",{url:app+"/?fixtureMfa=required&fixtureEnrollment=new"});
    await waitFor(()=>execute(()=>document.querySelector('.staff-mfa[data-enrollment-step="1"] .login-submit')?.textContent.includes("Set up authenticator")),"Enrollment step one");
    await waitForInteractiveTarget(".staff-mfa .login-submit");
    assert.equal(await present(".mfa-code-input"),false,"No code input before enrollment");
    assert.equal(await execute(()=>document.querySelectorAll(".mfa-steps li").length),3);
    await click(".staff-mfa .login-submit");
    await waitFor(()=>execute(()=>{const q=document.querySelector(".authenticator-qr");return q?.complete&&q.naturalWidth>0;}),"QR image loaded");
    await waitForInteractiveTarget("[data-mfa-continue]");
    const issues=await execute(()=>{
      const q=document.querySelector(".authenticator-qr").getBoundingClientRect();
      const section=document.querySelector(".staff-mfa").getBoundingClientRect();
      const key=document.querySelector(".staff-mfa-key").getBoundingClientRect();
      const next=document.querySelector("[data-mfa-continue]").getBoundingClientRect();
      const errors=[];
      if(document.querySelectorAll('.mfa-steps [aria-current="step"]').length!==1||document.querySelector('.mfa-steps [aria-current="step"]').textContent!=="2. Connect")errors.push("Incorrect enrollment progress");
      if(Math.abs((q.left+q.right)-(section.left+section.right))>2)errors.push("QR not centered");
      if(q.width<150||Math.abs(q.width-q.height)>1||q.left<0||q.right>innerWidth+1)errors.push("QR size or bounds");
      if(key.top<q.bottom||next.top<key.bottom||key.right>innerWidth+1)errors.push("Key or continue button overlaps");
      if(document.querySelector(".mfa-code-input,.mfa-manual-key"))errors.push("Obsolete disclosure or premature code input");
      if(getComputedStyle(document.querySelector(".staff-mfa-key")).userSelect!=="all")errors.push("Manual setup key must remain selectable");
      if(document.querySelector(".authenticator-qr").draggable)errors.push("QR image is draggable");
      if(document.documentElement.scrollWidth>innerWidth+1)errors.push("Enrollment overflows");
      return errors;
    });
    assert.deepEqual(issues,[],"Authenticator connection at "+width);
    if(width===1440){
      await click(".mfa-copy-key");
      await waitFor(()=>visible('.staff-mfa[data-enrollment-step="3"] .mfa-code-input'),"Successful clipboard action advances to verification");
    }else{
      await click("[data-mfa-continue]");
      await waitFor(()=>visible('.staff-mfa[data-enrollment-step="3"] .mfa-code-input'),"Continue advances to verification");
    }
    await waitFor(async()=>!await present(".login-card[data-panel-resizing]"),"Verification panel settled");
    await delay(350);
    assert.equal(await present(".authenticator-qr,.staff-mfa-key"),false,"Setup secret is no longer mounted");
    assert.equal(await execute(()=>document.querySelectorAll(".mfa-code-cell").length),6);
    assert.equal(await execute(()=>document.querySelectorAll(".mfa-code-input").length),1);
    assert.equal(await execute(()=>document.querySelector(".staff-mfa .login-submit").disabled),true);
    assert.equal(await present(".workspace[data-screen]"),false);
    assert.equal(await execute(()=>document.documentElement.scrollWidth>innerWidth+1),false);
    await click(".mfa-back-key");
    await waitFor(()=>visible('.staff-mfa[data-enrollment-step="2"] .staff-mfa-key'),"Back reuses the existing key");
    assert.equal(await execute(()=>document.querySelector(".staff-mfa-key").textContent),"FICTIONAL-KEY-FOR-LAYOUT-ONLY");
    console.log("PASS three-step authenticator enrollment at "+width+"x"+height);
  }
  await setViewport(390,844);
  await wd("/url","POST",{url:app+"/?fixtureMfa=required&fixtureEnrollment=new"});
  await waitFor(()=>present('.staff-mfa[data-enrollment-step="1"]'),"Manual fallback setup");
  await click(".staff-mfa .login-submit");
  await waitFor(()=>execute(()=>{const q=document.querySelector(".authenticator-qr");return q?.complete&&q.naturalWidth>0;}),"Initial QR loaded");
  // Simulate an image decoding failure in the isolated fixture. Let the
  // actual image error handler switch to the manual-key fallback; never
  // expose a URL-controlled switch that changes enrollment credentials.
  await execute(()=>{document.querySelector(".authenticator-qr").src="data:image/svg+xml,invalid";});
  await waitFor(async()=>!await present(".authenticator-qr"),"Broken QR removed by actual error handler");
  assert(await visible(".staff-mfa-key"),"Manual key remains available");
  assert.equal(await present(".mfa-code-input"),false,"Verification stays on the next step");
  await click("[data-mfa-continue]");
  await waitFor(()=>visible(".mfa-code-input"),"Manual fallback advances");
  for(const [width,height] of sizes){
    await setViewport(width,height);
    await wd("/url","POST",{url:app+"/?fixtureRecovery=1&fixturePending=1"});
    await waitFor(()=>visible(".login-card-recovery"),"Password recovery form");
    await waitForInteractiveTarget(".login-card-recovery .login-submit");
    assert.equal(await execute(()=>document.querySelectorAll(".login-card-recovery > button").length),1,"Only update password action");
    const bounds=await execute(()=>{const card=document.querySelector(".login-card-recovery").getBoundingClientRect(),button=document.querySelector(".login-card-recovery .login-submit").getBoundingClientRect();return {card:card.toJSON(),button:button.toJSON(),overflow:document.documentElement.scrollWidth>innerWidth+1,headerBottom:document.querySelector(".login-top").getBoundingClientRect().bottom};});
    assert(!bounds.overflow&&bounds.card.left>=0&&bounds.card.right<=width+1&&bounds.card.top>=bounds.headerBottom-1&&bounds.button.bottom<=bounds.card.bottom+1,"Recovery layout at "+width);
    await typeValue('.login-card-recovery .login-password-group input',"fictional-password-123");
    await typeValue('.login-card-recovery > label input[autocomplete="new-password"]',"fictional-password-123");
    await click(".login-card-recovery .login-submit");
    await waitFor(()=>visible('.login-card-recovery .auth-loading-dots'),"Password update three-dot progress");
    assert.equal(await execute(()=>document.querySelectorAll(".login-card-recovery .auth-loading-dots i").length),3);
    assert.equal(await execute(()=>document.querySelector(".login-card-recovery .login-submit").disabled),true);
    await waitFor(()=>visible(".login-card-recovery .login-inline-error"),"Failed password update remains in form");
    assert.equal(await execute(()=>document.querySelector(".login-card-recovery .login-submit").disabled),false);
    assert.equal(await present(".workspace[data-screen]"),false);
    console.log("PASS password recovery layout and progress at "+width+"x"+height);
  }
  await setViewport(1440,900);
  await wd("/url","POST",{url:app+"/?fixtureRecovery=1"});
  await waitFor(()=>visible(".login-card-recovery"),"Recovery session before Home");
  await click(".login-home-link");
  await waitFor(()=>visible(".landing-nav"),"Home safely ends recovery session");
  await wd("/goog/cdp/execute","POST",{cmd:"Browser.resetPermissions",params:{}});
  // A real auth notice is simulated without sending mail or changing a password.
  await setViewport(1440,900);
  await wd("/url","POST",{url:app+"/?fixtureNotice=password"});
  await waitFor(()=>visible(".auth-notice-toast"),"Password notice");
  await delay(550);
  const before=await execute(()=>document.querySelector(".login-card").getBoundingClientRect().toJSON());
  const toast=await execute(()=>{const r=document.querySelector(".auth-notice-toast").getBoundingClientRect();return {center:(r.left+r.right)/2,top:r.top,text:document.querySelector(".auth-notice-toast").textContent};});
  assert(Math.abs(toast.center-720)<2&&toast.top>=0&&toast.top<30&&toast.text.includes("Password updated"),"Top-centered password notification");
  await delay(3000);
  assert(await visible(".auth-notice-toast"),"Notice remains long enough to read");
  await waitFor(async()=>!await present(".auth-notice-toast"),"Notice auto-dismisses",12000);
  const after=await execute(()=>document.querySelector(".login-card").getBoundingClientRect().toJSON());
  for(const k of ["x","y","width","height"])assert(Math.abs(before[k]-after[k])<1,"Notice must not reflow login panel");
  await setViewport(320,568);
  await wd("/url","POST",{url:app+"/?fixtureNotice=password"});
  await waitFor(()=>visible(".auth-notice-toast"),"Mobile password notice");
  await delay(250);
  await inspectPanel(".auth-notice-toast");
  await click(".auth-notice-toast button");
  await waitFor(async()=>!await present(".auth-notice-toast"),"Notice dismisses on demand");
  // Theme state changes synchronously, while the rendered LOGIN button
  // interpolates its background-color over 180ms. Wait for that actual
  // transition to finish before comparing the exact final palette.
  async function assertLoginButtonColor(expected,label){
    const selector=".login-card-signin > .login-submit";
    await waitFor(()=>execute(s=>{
      const button=document.querySelector(s);
      if(!button)return false;
      // Flush the style change so a newly scheduled CSS transition is visible.
      const color=getComputedStyle(button).backgroundColor;
      return !!color&&!button.getAnimations().some(animation=>
        animation.transitionProperty==="background-color" &&
        (animation.playState==="running"||animation.pending)
      );
    },selector),label+" background-color transition settles",5000);
    assert.equal(await execute(s=>getComputedStyle(document.querySelector(s)).backgroundColor,selector),expected,label);
  }
  // Even a dark OS starts with the light theme. Use the real manual
  // toggle, not an injected theme class, and verify the OS cannot override it.
  for(const [width,height] of [[1440,900],[390,844],[320,568]]){
    await setViewport(width,height);
    await wd("/goog/cdp/execute","POST",{cmd:"Emulation.setEmulatedMedia",params:{features:[{name:"prefers-color-scheme",value:"dark"}]}});
    await openSignedOutLogin("");
    const toggle=".login-nav-controls .icon-btn";
    assert.equal(await execute(()=>matchMedia("(prefers-color-scheme: dark)").matches),true,"Dark OS emulated");
    assert.equal(await present(".theme-dark"),false,"Light theme is the default even on a dark OS");
    assert.equal(await execute(()=>getComputedStyle(document.querySelector(".login-card")).backgroundColor),"rgb(255, 255, 255)");
    assert.equal(await execute(s=>document.querySelector(s).getAttribute("aria-label"),toggle),"Switch to dark mode");
    await click(toggle);
    await waitFor(()=>present(".theme-dark"),"Manual dark login");
    assert.equal(await execute(s=>document.querySelector(s).getAttribute("aria-label"),toggle),"Switch to light mode");
    const errors=await execute(()=>{
      const errors=[];
      if(document.documentElement.scrollWidth>innerWidth+1)errors.push("Dark login overflow");
      for(const p of document.querySelectorAll(".login-card .sso-btn")){
        const r=p.getBoundingClientRect();
        if(r.left<0||r.right>innerWidth+1||r.height<43)errors.push("Dark provider outside viewport");
      }
      const controls=document.querySelector(".login-nav-controls").getBoundingClientRect();
      const brand=document.querySelector(".login-top .brand").getBoundingClientRect();
      if(controls.right+2>brand.left||brand.right>innerWidth+1)errors.push("Dark header overlaps");
      return errors;
    });
    assert.deepEqual(errors,[],"Dark login at "+width);
    assert(await execute(()=>getComputedStyle(document.querySelector(".auth-gradient")).backgroundImage.includes("9, 10, 12")),"Dark card has a dark charcoal gradient background");
    await assertLoginButtonColor("rgb(16, 17, 20)","Dark login uses matte black");
    assert.equal(await execute(()=>getComputedStyle(document.querySelector(".auth-gradient")).animationName),"authGradientDrift","Dark gradient remains animated");
    await wd("/goog/cdp/execute","POST",{cmd:"Emulation.setEmulatedMedia",params:{features:[{name:"prefers-color-scheme",value:"light"}]}});
    assert.equal(await present(".theme-dark"),true,"OS change does not override the explicit choice");
    await click(toggle);
    await waitFor(async()=>!await present(".theme-dark"),"Return to light mode");
    await assertLoginButtonColor("rgb(105, 12, 39)","Light login retains burgundy");
  }
  await wd("/goog/cdp/execute","POST",{cmd:"Emulation.setEmulatedMedia",params:{features:[]}});
  console.log("PASS timed password toast, manual dismissal and light-default manual theme toggle");
  // Pending states use delayed, failing test operations. No network auth.
  async function typeValue(selector,value){
    const e=await wd("/element","POST",{using:"css selector",value:selector});
    await wd("/element/"+e["element-6066-11e4-a52e-4f735466cecf"]+"/value","POST",{text:value,value:Array.from(value)});
  }
  async function scrollClick(selector){
    await waitFor(async()=>!await present(".login-card[data-panel-resizing]"),"Login panel settled");
    await execute(s=>document.querySelector(s).scrollIntoView({block:"center",inline:"nearest",behavior:"instant"}),selector);
    await click(selector);
  }
  async function openSignedOutLogin(params){
    await wd("/url","POST",{url:app+"/?fixtureLogin=1&"+params});
    await waitFor(()=>visible(".landing-nav"),"Public landing page");
    const landingSelection=await execute(()=>{
      const failures=[];
      for(const selector of [".hero",".hero-photo",".hero-overlay",".landing-nav a",".poster-art",".campus-visual img",".footer-logo-lockup"]){
        const e=document.querySelector(selector);
        if(!e||getComputedStyle(e).userSelect!=="none")failures.push(selector+" is selectable");
      }
      if([...document.querySelectorAll(".landing img")].some(img=>img.draggable))failures.push("Landing image can be dragged");
      if(getComputedStyle(document.querySelector(".hero-content")).userSelect!=="text")failures.push("Hero information cannot be selected");
      return failures;
    });
    assert.deepEqual(landingSelection,[],"Landing decorative selection policy");
    // The real app opens the public landing page for a signed-out auto route.
    // Navigate using its visible login control rather than changing routing.
    const desktop=await visible(".landing-nav .desktop-login");
    if(!desktop){
      await click(".landing-nav .mobile-menu");
      await waitFor(()=>visible(".landing-nav .mobile-nav-login"),"Mobile navigation opens");
      await delay(250);
    }
    await click(desktop?".landing-nav .desktop-login":".landing-nav .mobile-nav-login");
    await waitFor(()=>visible(".login-card"),"Login opened from public home");
    await delay(350);
    const loginSelection=await execute(()=>{
      const failures=[];
      for(const selector of [".login-page",".auth-backdrop",".auth-campus-photo",".auth-gradient",".auth-pointer-glow",".login-divider",".login-submit",".login-top .brand"]){
        const e=document.querySelector(selector);
        if(!e)failures.push(selector+" missing");
        else if(getComputedStyle(e).userSelect!=="none"&&getComputedStyle(e).userSelect!=="auto")failures.push(selector+" is selectable");
      }
      for(const selector of [".auth-backdrop",".auth-campus-photo",".login-divider",".login-submit"]){
        if(getComputedStyle(document.querySelector(selector)).userSelect!=="none")failures.push(selector+" must explicitly prevent selection");
      }
      if([...document.querySelectorAll(".login-page img")].some(img=>img.draggable))failures.push("Login image can be dragged");
      if(getComputedStyle(document.querySelector(".auth-backdrop")).pointerEvents!=="none")failures.push("Backdrop intercepts input");
      if(getComputedStyle(document.querySelector(".login-card")).userSelect!=="text")failures.push("Login information cannot be selected");
      for(const input of document.querySelectorAll(".login-card input:not([type=checkbox])"))if(getComputedStyle(input).userSelect!=="text")failures.push("Form field cannot be selected");
      return failures;
    });
    assert.deepEqual(loginSelection,[],"Login decorative selection policy");
    // Native pointer drag across a decorative label must not highlight text.
    if(await execute(()=>innerWidth>=1024)){
      const point=await execute(()=>{
        const label=document.querySelector(".login-divider span");
        label.scrollIntoView({block:"center",behavior:"instant"});
        getSelection()?.removeAllRanges();
        const r=label.getBoundingClientRect();
        return {x:Math.round(r.left+2),end:Math.round(r.right-2),y:Math.round(r.top+r.height/2)};
      });
      await wd("/actions","POST",{actions:[{type:"pointer",id:"mouse",parameters:{pointerType:"mouse"},actions:[{type:"pointerMove",duration:0,origin:"viewport",x:point.x,y:point.y},{type:"pointerDown",button:0},{type:"pointerMove",duration:250,origin:"viewport",x:point.end,y:point.y},{type:"pointerUp",button:0}]}]});
      assert.equal(await execute(()=>getSelection()?.toString()??""),"","Decorative login text does not highlight on drag");
    }
  }
  for(const [width,height] of [[1440,900],[390,844],[320,568]]){
    await setViewport(width,height);
    await openSignedOutLogin("fixturePending=1");
    await waitFor(()=>visible(".password-toggle"),"Password toggle");
    await scrollClick('[data-auth-action="password"]');
    await waitFor(()=>visible(".login-email-group .login-inline-error"),"Email error under field");
    assert(await visible(".login-password-group .login-inline-error"),"Password error under field");
    assert.equal(await execute(()=>document.querySelector('.login-email-group input').getAttribute("aria-invalid")),"true");
    assert.equal(await execute(()=>document.querySelector(".password-field input").getAttribute("aria-invalid")),"true");
    await typeValue('.login-card input[autocomplete="username"]',"student@example.test");
    await typeValue(".password-field input","fictional-password");
    assert.equal(await execute(()=>document.querySelector(".password-field input").type),"password");
    await scrollClick(".password-toggle");
    assert.equal(await execute(()=>document.querySelector(".password-field input").type),"text");
    assert.equal(await execute(()=>document.querySelector(".password-toggle").getAttribute("aria-label")),"Hide password");
    await scrollClick(".password-toggle");
    assert.equal(await execute(()=>document.querySelector(".password-field input").type),"password");
    for(const method of ["password","google","azure","passkey"]){
      const selector='[data-auth-action="'+method+'"]';
      // The other buttons retain their labels while only the selected action
      // displays dots. The in-flight button and competing actions are disabled.
      await scrollClick(selector);
      await waitFor(()=>visible(selector+' > .auth-loading-dots'),method+" loading");
      assert.equal(await execute(()=>document.querySelectorAll('.auth-action[data-loading="true"]').length),1);
      assert.equal(await execute(()=>[...document.querySelectorAll('[data-auth-action]')].every(b=>b.disabled)),true);
      assert.equal(await execute(s=>document.querySelector(s).getAttribute("aria-busy"),selector),"true");
      await waitFor(()=>execute(s=>!document.querySelector(s).disabled&&!document.querySelector(s+" > .auth-loading-dots"),selector),method+" settles");
      assert(await visible(method==="password"?".login-password-group .login-inline-error":".sso-stack + .login-inline-error"),"Failed operation reports error beside related control");
      assert.equal(await present(".workspace[data-screen]"),false,"Failure does not grant dashboard access");
    }
    console.log("PASS eye toggle and isolated LOGIN/Google/Microsoft/passkey progress at "+width+"x"+height);
  }
  // OAuth navigation initiation must keep the selected button pending until
  // navigation, Back restoration, or the bounded redirect watchdog.
  await openSignedOutLogin("fixtureRedirect=1");
  await waitFor(()=>visible('[data-auth-action="google"]'),"OAuth redirect test");
  await scrollClick('[data-auth-action="google"]');
  await waitFor(()=>visible('[data-auth-action="google"] .auth-loading-dots'),"OAuth redirect progress");
  await delay(400);
  assert.equal(await execute(()=>document.querySelector('[data-auth-action="google"]').disabled),true,"Redirect remains pending after initiation");
  await execute(()=>window.dispatchEvent(new PageTransitionEvent("pageshow",{persisted:true})));
  await waitFor(()=>execute(()=>!document.querySelector('[data-auth-action="google"]').disabled),"Back restores sign-in buttons");
  console.log("PASS OAuth navigation progress and Back recovery");
  for(const [width,height] of [[1440,900],[390,844],[320,568]]){
    await setViewport(width,height);
    await wd("/url","POST",{url:app+"/?fixtureMfa=required&fixturePending=1"});
    await waitFor(()=>visible(".mfa-code-input"),"Returning authenticator entry");
    const input=".mfa-code-input";
    const button=".staff-mfa .login-submit";
    await waitForInteractiveTarget(input);
    await click(input);
    assert.equal(await execute(()=>[...document.querySelectorAll(".mfa-code-cell")].findIndex(e=>e.dataset.cursor==="true")),0,"Click cannot skip first empty cell");
    assert.equal(await execute(()=>getComputedStyle(document.querySelector(".mfa-code-control")).outlineStyle),"none","No outer focus border");
    assert.equal(await execute(()=>getComputedStyle(document.querySelector(".mfa-code-input")).opacity),"0","Native glyphs cannot overlay visual cells");
    await typeValue(input,"a! ");
    await waitFor(()=>visible('.auth-notice-toast[data-variant="error"]'),"Numbers-only toast");
    assert.equal(await execute(()=>document.querySelector(".mfa-code-input").value),"","Non-digits never enter the code");
    assert.equal(await execute(()=>[...document.querySelectorAll(".mfa-code-cell")].findIndex(e=>e.dataset.cursor==="true")),0);
    await click('.auth-notice-toast[data-variant="error"] button');
    await typeValue(input,"0");
    assert.equal(await execute(()=>[...document.querySelectorAll(".mfa-code-cell")].findIndex(e=>e.dataset.cursor==="true")),1,"First digit advances to second box");
    await typeValue(input,"12345");
    assert.equal(await execute(()=>document.querySelector(".mfa-code-input").value),"012345");
    // Native Ctrl+A selects the actual value; only the visual cells paint selection.
    await wd("/actions","POST",{actions:[{type:"key",id:"keyboard",actions:[{type:"keyDown",value:"\uE009"},{type:"keyDown",value:"a"},{type:"keyUp",value:"a"},{type:"keyUp",value:"\uE009"}]}]});
    await waitFor(()=>execute(()=>document.querySelectorAll('.mfa-code-cell[data-selected="true"]').length===6),"Ctrl+A selects all six visual digits");
    const pasteCode=async value=>execute(v=>{
      const target=document.querySelector(".mfa-code-input");
      const data=new DataTransfer();
      data.setData("text/plain",v);
      target.dispatchEvent(new ClipboardEvent("paste",{clipboardData:data,bubbles:true,cancelable:true}));
    },value);
    await pasteCode("12 345");
    assert.equal(await execute(()=>document.querySelector(".mfa-code-input").value),"012345","Invalid paste rejected intact");
    await waitFor(()=>visible('.auth-notice-toast[data-variant="error"]'),"Invalid paste toast");
    await click('.auth-notice-toast[data-variant="error"] button');
    await pasteCode("654321");
    assert.equal(await execute(()=>document.querySelector(".mfa-code-input").value),"654321","Six-digit paste replaces selection");
    await pasteCode("012345");
    assert.equal(await execute(()=>[...document.querySelectorAll(".mfa-code-cell")].map(e=>e.textContent).join("")),"012345","Visual cells preserve leading zero");
    await scrollClick(button);
    await waitFor(()=>visible(button+" > .auth-loading-dots"),"MFA verification pending");
    assert.equal(await execute(()=>document.querySelector(".mfa-code-input").disabled),true);
    await waitFor(()=>execute(()=>!document.querySelector(".mfa-code-input").disabled),"MFA failure settles");
    assert.equal(await execute(()=>document.querySelector(".mfa-code-input").value),"");
    assert.equal(await present(".workspace[data-screen]"),false);
    assert(await visible(".mfa-code-label .login-inline-error"));
    console.log("PASS six-digit code entry and MFA progress at "+width+"x"+height);
  }
  await wd("/goog/cdp/execute","POST",{cmd:"Emulation.setEmulatedMedia",params:{features:[{name:"prefers-reduced-motion",value:"reduce"}]}});
  await openSignedOutLogin("fixturePending=1");
  await waitFor(()=>visible(".login-passkey"),"Reduced-motion login");
  assert.equal(await execute(()=>getComputedStyle(document.querySelector(".login-card")).animationName),"none");
  assert.equal(await execute(()=>getComputedStyle(document.querySelector(".auth-gradient")).animationName),"none");
  await scrollClick(".login-passkey");
  await waitFor(()=>visible(".login-passkey .auth-loading-dots"),"Reduced-motion loading");
  assert.equal(await execute(()=>getComputedStyle(document.querySelector(".auth-loading-dots i")).animationName),"authDotFade");
  await waitFor(()=>execute(()=>!document.querySelector(".login-passkey").disabled),"Reduced-motion request settles");
  await wd("/goog/cdp/execute","POST",{cmd:"Emulation.setEmulatedMedia",params:{features:[]}});
  console.log("PASS reduced-motion authentication feedback");
  await waitFor(()=>execute(()=>document.querySelectorAll(".auth-campus-photo").length===3&&[...document.querySelectorAll(".auth-campus-photo")].every(i=>i.complete&&i.naturalWidth>0)),"All local campus photos loaded");
  assert.equal(await execute(()=>getComputedStyle(document.querySelector(".auth-gradient")).animationName),"authGradientDrift");
  await waitFor(()=>execute(()=>document.querySelector(".auth-backdrop").dataset.paused==="false"),"Decorative motion resumes");
  const activePhoto=await execute(()=>[...document.querySelectorAll(".auth-campus-photo")].findIndex(i=>i.dataset.active==="true"));
  await waitFor(()=>execute(initial=>[...document.querySelectorAll(".auth-campus-photo")].findIndex(i=>i.dataset.active==="true")!==initial,activePhoto),"Campus images rotate",12000);
  assert.equal(await present(".auth-motion-toggle"),false);
  assert(await visible(".login-nav-controls .icon-btn"),"Theme control remains available");
  console.log("PASS animated campus crossfades and simplified login header");
  const logs=await wd("/log","POST",{type:"browser"});
  assert.deepEqual(logs.filter(log=>log.level==="SEVERE"&&log.source==="javascript"),[],"No uncaught JavaScript errors");
  console.log("Responsive UI audit passed with fictional user context.");
}finally{
  if(session)try{await wd("","DELETE",undefined,CLEANUP_TIMEOUT_MS);}catch(error){console.warn("Browser session cleanup:",error.message);}
  chrome?.kill();
  await server?.close();
}
