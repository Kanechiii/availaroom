// Dedicated local UI regression test. Uses ChromeDriver, already available in CI.
// The application and all CSS render normally, with a fictional signed-in UI context.
// No live accounts, OAuth requests, database writes, or auth configuration changes.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { resolve } from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

const app = "http://127.0.0.1:4181";
const driver = "http://127.0.0.1:9517";
const name = "Alexandria Marie Del Rosario Long Test Name";
const sizes = [[1440,900],[1024,768],[820,1180],[768,1024],[390,844],[320,568]];
let server, chrome, session;
const screenshots = process.env.RESPONSIVE_SCREENSHOTS_DIR;

async function request(path, method="GET", body) {
  const response=await fetch(driver+path,{
    method,headers:{"Content-Type":"application/json"},
    ...(body===undefined?{}:{body:JSON.stringify(body)}),
    signal:AbortSignal.timeout(15000),
  });
  const result=await response.json();
  if(!response.ok||result.value?.error) throw new Error("WebDriver: "+(result.value?.message||response.status));
  return result.value;
}
const wd=(path,method="GET",body)=>request("/session/"+session+path,method,body);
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
async function click(selector){
  await waitFor(()=>visible(selector),selector);
  const element=await wd("/element","POST",{using:"css selector",value:selector});
  await wd("/element/"+element["element-6066-11e4-a52e-4f735466cecf"]+"/click","POST",{});
}
async function escape(){
  await wd("/actions","POST",{actions:[{type:"key",id:"keyboard",actions:[{type:"keyDown",value:"\uE00C"},{type:"keyUp",value:"\uE00C"}]}]});
}
async function shot(label){
  if(!screenshots)return;
  await mkdir(screenshots,{recursive:true});
  await writeFile(resolve(screenshots,label+".png"),Buffer.from(await wd("/screenshot"),"base64"));
}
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
  // Independent Vite configuration, bound only to localhost. The mock is not
  // referenced by src/ or the real vite.config.ts, and cannot enter normal builds.
  server=await createServer({
    configFile:false,envFile:false,
    plugins:[react(),tailwindcss()],
    resolve:{alias:[{find:"./auth/AuthProvider",replacement:resolve("tests/browser/auth-fixture.tsx")},{find:"@",replacement:resolve("src")}]},
    server:{host:"127.0.0.1",port:4181,strictPort:true},
  });
  await server.listen();
  chrome=spawn(process.env.CHROMEDRIVER_PATH||"chromedriver",["--port=9517"],{stdio:["ignore","pipe","pipe"]});
  chrome.stdout.on("data",data=>process.stdout.write(data));
  chrome.stderr.on("data",data=>process.stderr.write(data));
  chrome.on("error",error=>console.error("ChromeDriver:",error.message));
  await waitFor(async()=>(await request("/status")).ready,"ChromeDriver");
  const options={args:["--headless","--no-sandbox","--disable-dev-shm-usage","--window-size=1440,900"]};
  if(process.env.CHROME_BINARY)options.binary=process.env.CHROME_BINARY;
  session=(await request("/session","POST",{capabilities:{alwaysMatch:{
    browserName:"chrome","goog:chromeOptions":options,"goog:loggingPrefs":{browser:"ALL"},timeouts:{pageLoad:30000,script:15000}
  }}})).sessionId;
  await setViewport(1440,900);
  await wd("/url","POST",{url:app+"/"});
  await waitFor(()=>visible('.workspace[data-screen="student"]'),"student dashboard");
  for(const [width,height] of sizes){
    await setViewport(width,height);
    await waitFor(()=>execute(w=>w>768?!!document.querySelector(".map-campus-title"):!document.querySelector(".map-campus-title"),width),"map/list responsive mode");
    await inspectLayout(width);
    await shot("dashboard-"+width);
    await click(".profile-chip-btn");
    await waitFor(()=>visible(".profile-menu-panel"),"profile menu");
    await delay(350);
    await inspectPanel(".profile-menu-panel");
    assert.equal(await execute(()=>document.querySelector(".profile-menu-identity b").textContent),name);
    await shot("profile-"+width);
    await escape();
    await waitFor(async()=>!await present(".profile-menu-panel"),"profile menu closes with Escape");
    if(width<=1100){
      assert.equal(await visible("#dashboard-sidebar"),false,"Closed navigation must be hidden");
      await click(".side-toggle");
      await waitFor(()=>visible("#dashboard-sidebar.open"),"navigation drawer");
      await delay(350);
      await inspectPanel("#dashboard-sidebar");
    }
    assert.equal(await execute(()=>document.querySelector(".sidebar-campus .campus-title").textContent),"Quezon City University");
    assert.equal(await execute(()=>document.querySelector(".sidebar-campus .campus-subtitle").textContent),"San Bartolome Campus");
    await shot("navigation-"+width);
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
      assert(await visible(".booking-modal .prototype-note"),"Demo disclosure remains on request form");
      await shot("request-"+width);
      await click(".booking-modal .modal-close");
      await waitFor(async()=>!await present(".booking-modal"),"request dialog closes");
    }
    console.log("PASS responsive dashboard, profile and navigation: "+width+"x"+height);
  }
  const logs=await wd("/log","POST",{type:"browser"});
  assert.deepEqual(logs.filter(log=>log.level==="SEVERE"&&log.source==="javascript"),[],"No uncaught JavaScript errors");
  console.log("Responsive UI audit passed with fictional user context.");
}catch(error){
  try{if(session)await shot("failure");}catch{}
  throw error;
}finally{
  if(session)try{await wd("","DELETE");}catch{}
  chrome?.kill();
  await server?.close();
}
