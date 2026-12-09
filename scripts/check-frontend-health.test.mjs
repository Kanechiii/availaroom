import test from "node:test";
import assert from "node:assert/strict";
import { probeFrontend,targetOrigin } from "./check-frontend-health.mjs";
const origin="https://staging.example.invalid",target=origin+"/",entry="/assets/index-test_123.js";
const shell='<html><head><meta name="robots" content="noindex, nofollow"><script type="module" crossorigin src="'+entry+'"></script></head><body><div id="root"></div></body></html>';
const text=(body,type="text/html",status=200)=>new Response(body,{status,headers:{"content-type":type}});
function fixture(overrides={}){
  const calls=[];
  const fetcher=async(url,options)=>{
    assert.equal(new URL(url).origin,origin);
    assert.equal(options.redirect,"error");assert.equal(options.credentials,"omit");
    assert.equal(options.method,"GET");assert(options.signal);assert(!("headers" in options));
    const path=new URL(url).pathname;calls.push(path);
    if(path in overrides)return overrides[path]();
    if(path==="/robots.txt")return text("User-agent: *\nDisallow: /\n","text/plain");
    if(path===entry)return text("console.log('fixture')","application/javascript");
    return text(shell);
  };
  return {calls,fetcher};
}
test("only canonical HTTPS roots without credentials, IPs, ports, query or fragment",()=>{
  assert.equal(targetOrigin(target),origin);
  for(const value of ["http://staging.example.invalid/","https://user:pass@staging.example.invalid/","https://127.0.0.1/","https://[::1]/","https://local.example.local/","https://staging.example.invalid:8443/","https://staging.example.invalid/path","https://staging.example.invalid/?token=x","https://staging.example.invalid/#x","https://staging.example.invalid","not a url"]){
    assert.throws(()=>targetOrigin(value),/INVALID_TARGET/);
  }
});
test("verifies root, callback fallback, robots and same-origin module",async()=>{
  const f=fixture(),result=await probeFrontend(target,f.fetcher);
  assert.equal(result.ok,true);assert.deepEqual(f.calls,["/","/auth/callback","/robots.txt",entry]);
  assert(result.checks.every(c=>c.ms>=0&&c.bytes>0));
});
test("detects access gate without exposing response text",async()=>{
  const f=fixture({"/":()=>text("private credential payload","text/html",401)});
  const r=await probeFrontend(target,f.fetcher);
  assert.equal(r.ok,false);assert.equal(r.checks[0].code,"HTTP_NOT_OK");
  assert(!JSON.stringify(r).includes("private credential payload"));assert(!f.calls.includes(entry));
});
test("detects missing noindex, mismatched callback and external entry",async()=>{
  for(const [overrides,check,code] of [
    [{"/":()=>text(shell.replace("noindex, nofollow","index, follow"))},"home","STAGING_NOINDEX_MISSING"],
    [{"/auth/callback":()=>text(shell.replace(entry,"/assets/other.js"))},"callback","CALLBACK_BUILD_MISMATCH"],
    [{"/":()=>text(shell.replace(entry,"https://other.example.invalid/a.js"))},"home","APP_MODULE_MISSING"],
  ]){
    const r=await probeFrontend(target,fixture(overrides).fetcher);
    assert.equal(r.ok,false);assert.equal(r.checks.find(c=>c.check===check).code,code);
  }
});
test("detects incorrect robots and module MIME",async()=>{
  const r=await probeFrontend(target,fixture({"/robots.txt":()=>text("User-agent: *\nAllow: /\n","text/plain"),[entry]:()=>text(shell)}).fetcher);
  assert.equal(r.ok,false);assert.equal(r.checks[2].code,"STAGING_ROBOTS_MISSING");assert.equal(r.checks[3].code,"UNEXPECTED_CONTENT_TYPE");
});
test("bounds response size and redacts network failures",async()=>{
  const r=await probeFrontend(target,fixture({"/":()=>text("x".repeat(1024*1024+1))}).fetcher);
  assert.equal(r.checks[0].code,"RESPONSE_TOO_LARGE");
  const n=await probeFrontend(target,fixture({"/":()=>{throw Error("secret URL and token");}}).fetcher);
  assert.equal(n.checks[0].code,"NETWORK_OR_REDIRECT");assert(!JSON.stringify(n).includes("secret"));
});
