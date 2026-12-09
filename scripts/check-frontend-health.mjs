// Manual read-only staging frontend probe; no credentials or redirects.
import { isIP } from "node:net";
import { pathToFileURL } from "node:url";
class HealthError extends Error {}
const fail=code=>{throw new HealthError(code);};
const htmlLimit=1024*1024, assetLimit=10*1024*1024;
export function targetOrigin(value){
  let url;
  try{url=new URL(value);}catch{fail("INVALID_TARGET");}
  const host=url.hostname;
  if(url.protocol!=="https:"||url.username||url.password||url.port||url.pathname!=="/"||url.search||url.hash||
    value!==url.origin+"/"||!host.includes(".")||host.endsWith(".")||isIP(host)||host.startsWith("[")||
    /(?:^|\.)(?:localhost|local|internal|home|lan)$/.test(host))fail("INVALID_TARGET");
  return url.origin;
}
function moduleAsset(html){
  if(!/<div\b[^>]*\bid=["']root["'][^>]*>/i.test(html))fail("APP_ROOT_MISSING");
  if(!/<meta\b[^>]*\bname=["']robots["'][^>]*\bcontent=["']noindex,\s*nofollow["'][^>]*>/i.test(html))fail("STAGING_NOINDEX_MISSING");
  for(const tag of html.match(/<script\b[^>]*>/gi)??[]){
    if(!/\btype=["']module["']/i.test(tag))continue;
    const src=tag.match(/\bsrc=["'](\/assets\/[A-Za-z0-9_-]+\.js)["']/i)?.[1];
    if(src)return src;
  }
  fail("APP_MODULE_MISSING");
}
async function request(origin,path,fetcher,limit,mime){
  const started=performance.now(),controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),10000);
  try{
    const response=await fetcher(origin+path,{method:"GET",redirect:"error",cache:"no-store",credentials:"omit",signal:controller.signal});
    if(response.status!==200)fail("HTTP_NOT_OK");
    if(!mime.test(response.headers.get("content-type")??""))fail("UNEXPECTED_CONTENT_TYPE");
    if(Number(response.headers.get("content-length"))>limit)fail("RESPONSE_TOO_LARGE");
    if(!response.body)fail("EMPTY_RESPONSE");
    const reader=response.body.getReader(),chunks=[];
    let bytes=0;
    try{
      while(true){
        const {done,value}=await reader.read();
        if(done)break;
        bytes+=value.byteLength;
        if(bytes>limit)fail("RESPONSE_TOO_LARGE");
        chunks.push(value);
      }
    }finally{reader.releaseLock();}
    if(!bytes)fail("EMPTY_RESPONSE");
    return {bytes,ms:Math.round(performance.now()-started),body:Buffer.concat(chunks).toString("utf8")};
  }catch(error){
    if(error instanceof HealthError)throw error;
    fail(controller.signal.aborted?"TIMEOUT":"NETWORK_OR_REDIRECT");
  }finally{clearTimeout(timer);controller.abort();}
}
export async function probeFrontend(value,fetcher=fetch){
  const origin=targetOrigin(value),checks=[];
  const run=async(check,path,limit,mime,inspect)=>{
    try{
      const response=await request(origin,path,fetcher,limit,mime);
      const result=inspect(response.body);
      checks.push({check,ok:true,ms:response.ms,bytes:response.bytes});
      return result;
    }catch(error){
      checks.push({check,ok:false,code:error instanceof HealthError?error.message:"PROBE_FAILED"});
      return null;
    }
  };
  const html=/^text\/html(?:\s*;|$)/i;
  const entry=await run("home","/",htmlLimit,html,moduleAsset);
  await run("callback","/auth/callback",htmlLimit,html,body=>{
    if(!entry||moduleAsset(body)!==entry)fail("CALLBACK_BUILD_MISMATCH");
    return true;
  });
  await run("robots","/robots.txt",htmlLimit,/^text\/plain(?:\s*;|$)/i,body=>{
    if(!/^User-agent:\s*\*\s*\r?\nDisallow:\s*\/\s*$/im.test(body))fail("STAGING_ROBOTS_MISSING");
    return true;
  });
  if(entry)await run("module",entry,assetLimit,/^(?:application|text)\/(?:javascript|x-javascript|ecmascript)(?:\s*;|$)/i,()=>true);
  else checks.push({check:"module",ok:false,code:"HOME_REQUIRED"});
  return {ok:checks.every(x=>x.ok),checks};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    if(process.env.AVAILAROOM_MONITOR_APPROVED!=="staging")fail("EXPLICIT_STAGING_APPROVAL_REQUIRED");
    const result=await probeFrontend(process.env.AVAILAROOM_MONITOR_APP_URL);
    console.log(JSON.stringify(result,null,2));
    if(!result.ok)process.exitCode=1;
  }catch(error){
    console.error("BLOCKED: "+(error instanceof HealthError?error.message:"PROBE_FAILED"));
    process.exitCode=1;
  }
}
