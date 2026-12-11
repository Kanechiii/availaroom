// Credential-free audit of the two reviewed AvailaRoom frontend origins.
import {pathToFileURL} from "node:url";

export const baselineHeaders=Object.freeze({
  "X-Content-Type-Options":"nosniff",
  "X-Frame-Options":"DENY",
  "Referrer-Policy":"no-referrer",
  "Strict-Transport-Security":"max-age=31536000",
  "Content-Security-Policy":"frame-ancestors 'none'; object-src 'none'; base-uri 'self'",
});

// This deliberately leaves script/connect/style restrictions for a separately
// reviewed CSP rollout. It is a Vercel project-config fragment, not a full
// Build Output API configuration or a replacement for the existing rewrites.
export function vercelHeaderFragment(){
  return {headers:[
    {source:"/(.*)",headers:Object.entries(baselineHeaders).map(([key,value])=>({key,value}))},
    {source:"/auth/callback",headers:[{key:"Cache-Control",value:"no-store"}]},
  ]};
}
export function approvedOrigin(target){
  switch(target){
    case "primary":return "https://availaroom.vercel.app";
    case "staging":return "https://availaroom-staging.vercel.app";
    default:throw new Error("INVALID_AUDIT_TARGET");
  }
}
function directives(value){
  const out=new Map();
  // Multiple policies are valid in browsers; conservatively require manual
  // review for combined or duplicate directives instead of guessing semantics.
  if(!value||value.includes(","))return out;
  for(const item of value.split(";")){
    const [name,...tokens]=item.trim().split(/\s+/);
    if(!name)continue;
    const key=name.toLowerCase();
    if(out.has(key))return new Map();
    out.set(key,tokens.join(" ").toLowerCase());
  }
  return out;
}
function strongHsts(value){
  if(!value||value.includes(","))return false;
  const matches=value.split(";").map(x=>x.trim()).filter(x=>/^max-age\s*=/i.test(x));
  if(matches.length!==1)return false;
  const match=matches[0].match(/^max-age\s*=\s*(\d+)$/i);
  if(!match)return false;
  const seconds=Number(match[1]);
  return Number.isSafeInteger(seconds)&&seconds>=31536000;
}
export function inspectSecurityHeaders(headers,path){
  const csp=directives(headers.get("content-security-policy"));
  const same=(name,value)=>(headers.get(name)??"").trim().toLowerCase()===value;
  const checks=[
    {check:"MIME_SNIFFING",ok:same("x-content-type-options","nosniff")},
    {check:"FRAME_OPTIONS",ok:same("x-frame-options","deny")},
    {check:"REFERRER_PRIVACY",ok:same("referrer-policy","no-referrer")},
    {check:"HTTPS_HSTS",ok:strongHsts(headers.get("strict-transport-security"))},
    {check:"CSP_FRAME_ANCESTORS",ok:csp.get("frame-ancestors")==="'none'"},
    {check:"CSP_OBJECT_SRC",ok:csp.get("object-src")==="'none'"},
    {check:"CSP_BASE_URI",ok:["'self'","'none'"].includes(csp.get("base-uri"))},
  ];
  if(path==="/auth/callback"){
    const cache=(headers.get("cache-control")??"").split(",").map(x=>x.trim().toLowerCase());
    checks.push({check:"CALLBACK_NO_STORE",ok:cache.includes("no-store")});
  }
  return checks;
}
export async function auditFrontendSecurity(target,fetcher=fetch){
  const origin=approvedOrigin(target),routes=[];
  for(const path of ["/","/auth/callback"]){
    try{
      const response=await fetcher(origin+path,{
        method:"GET",redirect:"manual",credentials:"omit",cache:"no-store",
        signal:AbortSignal.timeout(10000),
      });
      // Never read, store or log response bodies, callback codes, or cookies.
      await response.body?.cancel();
      if(response.status!==200){
        const code=response.status===401||response.status===403?"ACCESS_PROTECTED":
          response.status>=300&&response.status<400?"UNEXPECTED_REDIRECT":"HTTP_NOT_OK";
        routes.push({path,ok:false,code});continue;
      }
      if(!/^text\/html(?:\s*;|$)/i.test(response.headers.get("content-type")??"")){
        routes.push({path,ok:false,code:"UNEXPECTED_CONTENT_TYPE"});continue;
      }
      const checks=inspectSecurityHeaders(response.headers,path);
      routes.push({path,ok:checks.every(x=>x.ok),checks});
    }catch{
      // Errors may contain private URLs or transport details; emit codes only.
      routes.push({path,ok:false,code:"NETWORK_OR_TIMEOUT"});
    }
  }
  return {target,ok:routes.every(x=>x.ok),routes};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    const args=process.argv.slice(2);
    if(args.length===1&&args[0]==="--vercel-config"){
      console.log(JSON.stringify(vercelHeaderFragment(),null,2));
    }else{
      if(args.length!==1)throw new Error("INVALID_AUDIT_TARGET");
      const result=await auditFrontendSecurity(args[0]);
      console.log(JSON.stringify(result,null,2));
      if(!result.ok)process.exitCode=1;
    }
  }catch{
    console.error("BLOCKED: use primary, staging or --vercel-config");
    process.exitCode=1;
  }
}
