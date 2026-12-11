import test from "node:test";
import assert from "node:assert/strict";
import {approvedOrigin,baselineHeaders,vercelHeaderFragment,inspectSecurityHeaders,auditFrontendSecurity} from "./frontend-security-headers.mjs";

function html(headers={},status=200){
  return new Response("fixture body must not be reported",{
    status,headers:{"content-type":"text/html; charset=utf-8",...baselineHeaders,"Cache-Control":"no-store",...headers},
  });
}
test("only the two approved origins are accepted",()=>{
  assert.equal(approvedOrigin("primary"),"https://availaroom.vercel.app");
  assert.equal(approvedOrigin("staging"),"https://availaroom-staging.vercel.app");
  for(const value of [undefined,"https://other.example.invalid/","__proto__","constructor","PRIMARY","primary/","staging?code=test"]){
    assert.throws(()=>approvedOrigin(value),/INVALID_AUDIT_TARGET/);
  }
});
test("configuration fragment contains the exact reviewed baseline and callback no-store",()=>{
  const config=vercelHeaderFragment();
  assert.deepEqual(Object.keys(config),["headers"]);
  assert.deepEqual(config.headers[0],{source:"/(.*)",headers:Object.entries(baselineHeaders).map(([key,value])=>({key,value}))});
  assert.deepEqual(config.headers[1],{source:"/auth/callback",headers:[{key:"Cache-Control",value:"no-store"}]});
  assert(!baselineHeaders["Content-Security-Policy"].includes("script-src"));
});
test("baseline verifies both routes and never forwards credentials or follows redirects",async()=>{
  const paths=[];
  const result=await auditFrontendSecurity("primary",async(url,options)=>{
    assert.equal(new URL(url).origin,approvedOrigin("primary"));
    paths.push(new URL(url).pathname);
    assert.equal(options.method,"GET");assert.equal(options.redirect,"manual");
    assert.equal(options.credentials,"omit");assert.equal(options.cache,"no-store");
    assert(!("headers" in options));assert(options.signal);
    return html();
  });
  assert.deepEqual(paths,["/","/auth/callback"]);
  assert.equal(result.ok,true);
  assert(!JSON.stringify(result).includes("fixture body"));
  assert.equal(result.routes[0].checks.length,7);
  assert.equal(result.routes[1].checks.length,8);
});
test("missing each baseline header fails the corresponding control",()=>{
  for(const name of Object.keys(baselineHeaders)){
    const headers=new Headers(baselineHeaders);headers.delete(name);
    assert(inspectSecurityHeaders(headers,"/").some(x=>!x.ok),name);
  }
});
test("weak, ambiguous and duplicate HSTS directives fail",()=>{
  for(const value of ["max-age=0","max-age=100","max-age=31536000, max-age=0","max-age=31536000; max-age=0","max-age=NaN","max-age=1e9","max-age=9999999999999999999999"]){
    const headers=new Headers({...baselineHeaders,"Strict-Transport-Security":value});
    assert.equal(inspectSecurityHeaders(headers,"/").find(x=>x.check==="HTTPS_HSTS").ok,false,value);
  }
  const headers=new Headers({...baselineHeaders,"Strict-Transport-Security":"max-age=63072000; includeSubDomains"});
  assert.equal(inspectSecurityHeaders(headers,"/").find(x=>x.check==="HTTPS_HSTS").ok,true);
});
test("CSP must enforce framing, object and base restrictions; report-only is insufficient",()=>{
  for(const value of ["default-src 'self'","frame-ancestors *; object-src 'none'; base-uri 'self'","frame-ancestors 'none'; object-src *; base-uri 'self'","frame-ancestors 'none'; object-src 'none'; base-uri *","frame-ancestors *; frame-ancestors 'none'; object-src 'none'; base-uri 'self'","frame-ancestors 'none' 'self'; object-src 'none'; base-uri 'self'"]){
    const h=new Headers({...baselineHeaders,"Content-Security-Policy":value});
    assert(inspectSecurityHeaders(h,"/").some(x=>!x.ok),value);
  }
  const h=new Headers(baselineHeaders);h.set("Content-Security-Policy-Report-Only",h.get("Content-Security-Policy"));h.delete("Content-Security-Policy");
  assert.equal(inspectSecurityHeaders(h,"/").filter(x=>!x.ok).length,3);
});
test("callback must explicitly forbid storage, not just revalidation",()=>{
  for(const value of ["public, max-age=600","no-cache","max-age=0","not-no-store"]){
    const headers=new Headers({...baselineHeaders,"Cache-Control":value});
    assert.equal(inspectSecurityHeaders(headers,"/auth/callback").find(x=>x.check==="CALLBACK_NO_STORE").ok,false);
    assert(inspectSecurityHeaders(headers,"/").every(x=>x.ok));
  }
});
test("a protected page is blocked and is not reported as a verified application",async()=>{
  const result=await auditFrontendSecurity("staging",async()=>html({},401));
  assert.equal(result.ok,false);
  assert(result.routes.every(x=>x.code==="ACCESS_PROTECTED"&&!x.checks));
});
test("redirects and incorrect response types cannot pass",async()=>{
  const result=await auditFrontendSecurity("primary",async(url)=>new URL(url).pathname==="/"?new Response(null,{status:302,headers:{location:"https://example.invalid/private"}}):html({"content-type":"application/json"}));
  assert.equal(result.ok,false);
  assert.equal(result.routes[0].code,"UNEXPECTED_REDIRECT");
  assert.equal(result.routes[1].code,"UNEXPECTED_CONTENT_TYPE");
  assert(!JSON.stringify(result).includes("example.invalid"));
});
test("transport errors are redacted and no request is made to invalid targets",async()=>{
  const result=await auditFrontendSecurity("primary",async()=>{throw Error("private fixture URL and secret");});
  assert(result.routes.every(x=>x.code==="NETWORK_OR_TIMEOUT"));
  assert(!JSON.stringify(result).includes("private fixture"));
  let called=false;
  await assert.rejects(()=>auditFrontendSecurity("https://other.example.invalid",async()=>{called=true;}),/INVALID_AUDIT_TARGET/);
  assert.equal(called,false);
});
test("header failures on either route fail the entire audit",async()=>{
  const result=await auditFrontendSecurity("primary",async(url)=>html(new URL(url).pathname==="/auth/callback"?{"Cache-Control":"public"}:{"Referrer-Policy":"unsafe-url"}));
  assert.equal(result.ok,false);
  assert(result.routes.every(x=>!x.ok));
});
