// Package only static staging output. No hosted requests or deployment.
import {createHash} from "node:crypto";
import {closeSync,constants,fstatSync,mkdirSync,openSync,readdirSync,readSync,rmSync,writeFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {migrationFiles,migrationFingerprint} from "./staging-rollout.mjs";
import {targetOrigin} from "./check-frontend-health.mjs";
import {outputConfigFile,outputConfigText} from "./vercel-output-config.mjs";
const fail=code=>{throw new Error(code);};
const sha256=data=>createHash("sha256").update(data).digest("hex");
const ref=/^[a-z0-9]{20}$/;
const sha=/^[a-f0-9]{40}$/;
const digest=/^[a-f0-9]{64}$/;
const allowed=/\.(?:js|css|png|jpe?g|webp|avif|gif|svg|ico|woff2?|ttf|otf|mp4|webm)$/i;
const maxFile=32*1024*1024,maxTotal=64*1024*1024;
export function sourceMigrationEvidence(){
  const files=migrationFiles();
  return {migrationVersions:files.map(f=>f.split("_")[0]),migrationDigest:migrationFingerprint(files)};
}
export function buildInputs(env){
  const staging=env.AVAILAROOM_STAGING_PROJECT_REF,existing=env.AVAILAROOM_EXISTING_PROJECT_REF;
  if(!ref.test(staging??"")||!ref.test(existing??"")||staging===existing)fail("DISTINCT_PROJECT_REFS_REQUIRED");
  const app=env.AVAILAROOM_STAGING_APP_URL,api="https://"+staging+".supabase.co";
  targetOrigin(app);
  if(env.VITE_APP_URL!==app||env.VITE_SUPABASE_URL!==api)fail("STAGING_ENDPOINT_MISMATCH");
  const key=env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if(!/^sb_publishable_[A-Za-z0-9_-]+$/.test(key??"")||/replace|placeholder|your_public_key/i.test(key))fail("PUBLISHABLE_KEY_REQUIRED");
  if(Object.keys(env).some(n=>n.startsWith("VITE_")&&!["VITE_APP_URL","VITE_SUPABASE_URL","VITE_SUPABASE_PUBLISHABLE_KEY"].includes(n))||env.FIGMA_PUBLIC_URL)fail("UNEXPECTED_PUBLIC_CONFIG");
  if(!sha.test(env.AVAILAROOM_FRONTEND_APPROVED_SHA??"")||!digest.test(env.AVAILAROOM_APPROVED_MIGRATION_DIGEST??""))fail("REVIEWED_SOURCE_REQUIRED");
  return {staging,existing,app,api,key,commit:env.AVAILAROOM_FRONTEND_APPROVED_SHA,approvedDigest:env.AVAILAROOM_APPROVED_MIGRATION_DIGEST};
}
// The protected workflow runs on Linux. Anchor traversal to open directory
// descriptors so renaming a checked directory or substituting a symlink
// cannot redirect subsequent reads. The caller must use a trusted parent
// directory (the isolated runner checkout / temporary extraction directory).
function withDirectory(path,read){
  if(process.platform!=="linux"||!constants.O_NOFOLLOW||!constants.O_DIRECTORY||!constants.O_NONBLOCK)
    fail("SECURE_LINUX_FILESYSTEM_REQUIRED");
  let fd;
  try{fd=openSync(path,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);}
  catch{fail("UNSAFE_DIRECTORY");}
  try{return read("/proc/self/fd/"+fd);}
  finally{closeSync(fd);}
}
// Open exactly once, with no final-component symlink following and no blocking
// on a substituted FIFO. Validate the same open inode that is read. The
// allocation and read are bounded even if the file grows concurrently.
function readRegular(path,limit,typeError="UNSAFE_ASSET_TYPE"){
  let fd;
  try{fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);}
  catch{fail(typeError);}
  try{
    const before=fstatSync(fd,{bigint:true});
    if(!before.isFile()||before.nlink!==1n)fail(typeError);
    if(before.size<=0n||before.size>BigInt(limit))fail("ASSET_SIZE_LIMIT");
    const size=Number(before.size),data=Buffer.alloc(size+1);
    let offset=0;
    while(offset<data.length){
      const n=readSync(fd,data,offset,data.length-offset,offset);
      if(n===0)break;
      offset+=n;
    }
    const after=fstatSync(fd,{bigint:true});
    if(offset!==size||after.size!==before.size||after.mtimeNs!==before.mtimeNs||
       after.ctimeNs!==before.ctimeNs||after.nlink!==1n)
      fail("FILE_CHANGED_DURING_READ");
    return data.subarray(0,size);
  }finally{closeSync(fd);}
}
function collect(root){
  const files=[];let total=0;
  function walk(path,prefix="",depth=0){
    if(depth>32)fail("ASSET_DEPTH_LIMIT");
    withDirectory(path,dir=>{
      for(const ent of readdirSync(dir,{withFileTypes:true})){
        if(!/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(ent.name))fail("UNSAFE_ASSET_NAME");
        const name=prefix+ent.name,child=join(dir,ent.name);
        if(ent.isDirectory()){walk(child,name+"/",depth+1);continue;}
        if(!ent.isFile()||ent.isSymbolicLink())fail("UNSAFE_ASSET_TYPE");
        if(!["index.html","robots.txt"].includes(name)&&!allowed.test(name))fail("UNEXPECTED_ASSET_TYPE");
        const data=readRegular(child,Math.min(maxFile,maxTotal-total));
        total+=data.length;
        files.push({path:name,bytes:data.length,sha256:sha256(data),data});
      }
    });
  }
  walk(root);
  return files.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
}
const metadata=files=>files.map(({path,bytes,sha256})=>({path,bytes,sha256}));
function inspectSite(files,config){
  const byName=new Map(files.map(f=>[f.path,f.data]));
  const names=new Set(byName.keys());
  if(!names.has("index.html")||!names.has("robots.txt"))fail("STAGING_SHELL_MISSING");
  const html=byName.get("index.html").toString("utf8");
  if(!/<div\b[^>]*\bid=["']root["'][^>]*>/i.test(html)||!/<meta\b[^>]*\bname=["']robots["'][^>]*\bcontent=["']noindex,\s*nofollow["'][^>]*>/i.test(html))fail("STAGING_NOINDEX_OR_ROOT_MISSING");
  if(byName.get("robots.txt").toString("utf8").trim()!=="User-agent: *\nDisallow: /")fail("STAGING_ROBOTS_MISSING");
  const tags=html.match(/<script\b[^>]*>/gi)??[];
  const entry=tags.filter(t=>/\btype=["']module["']/i.test(t)).map(t=>t.match(/\bsrc=["'](\/assets\/[A-Za-z0-9_-]+\.js)["']/i)?.[1]);
  if(entry.length!==1||!entry[0]||!names.has(entry[0].slice(1)))fail("STAGING_MODULE_MISSING");
  for(const match of html.matchAll(/\b(?:src|href)=["'](\/assets\/[^"']+)["']/gi)){
    if(!names.has(match[1].slice(1)))fail("REFERENCED_ASSET_MISSING");
  }
  let apiFound=false,appFound=false,keyFound=false;
  for(const f of files){
    const data=f.data;
    if(data.includes(config.existing))fail("EXISTING_PROJECT_REFERENCE_PRESENT");
    if(!/\.(?:html|js|css|svg|txt)$/i.test(f.path))continue;
    const s=data.toString("utf8");
    if(/sb_secret_[A-Za-z0-9_-]{16,}|postgres(?:ql)?:\/\/[^\s"'<>]+@|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i.test(s))fail("PRIVATE_CREDENTIAL_PATTERN");
    for(const match of s.matchAll(/https:\/\/([a-z0-9]{20})\.supabase\.co\b/g)){
      if(match[1]!==config.staging)fail("UNAPPROVED_SUPABASE_REFERENCE");
    }
    if(/\.js$/i.test(f.path)){
      apiFound||=s.includes(config.api);
      appFound||=s.includes(config.app);
      keyFound||=s.includes(config.key);
    }
  }
  if(!apiFound||!appFound||!keyFound)fail("EXPECTED_PUBLIC_CONFIG_NOT_BUNDLED");
}
export function prepareArtifact(source,destination,config,evidence=sourceMigrationEvidence()){
  if(config.approvedDigest!==evidence.migrationDigest)fail("MIGRATION_SOURCE_NOT_REVIEWED");
  const files=collect(source);
  inspectSite(files,config);
  // Never overwrite an existing destination, and keep the manifest outside site/.
  mkdirSync(destination,{mode:0o700});
  try{
    const site=join(destination,"site");mkdirSync(site,{mode:0o700});
    for(const f of files){
      const parts=f.path.split("/");parts.pop();
      if(parts.length)mkdirSync(join(site,...parts),{recursive:true,mode:0o700});
      // Never re-open a source path after inspection; write its exact snapshot.
      writeFileSync(join(site,f.path),f.data,{flag:"wx",mode:0o600});
    }
    // Keep the deployment configuration outside the publicly served site tree.
    // Bind its exact bytes to the reviewed package alongside static files.
    const routeConfig=Buffer.from(outputConfigText(),"utf8");
    writeFileSync(join(destination,outputConfigFile),routeConfig,{flag:"wx",mode:0o600});
    const manifest={format:2,environment:"staging",commit:config.commit,appUrl:config.app,supabaseUrl:config.api,
      ...evidence,files:metadata(files),
      outputConfig:{path:outputConfigFile,bytes:routeConfig.length,sha256:sha256(routeConfig)}};
    writeFileSync(join(destination,"manifest.json"),JSON.stringify(manifest,null,2)+"\n",{flag:"wx",mode:0o600});
    verifyArtifact(destination,config.commit,evidence);
    return manifest;
  }catch(error){rmSync(destination,{recursive:true,force:true});throw error;}
}
export function verifyArtifact(root,approvedCommit,evidence=sourceMigrationEvidence()){
  return withDirectory(root,dir=>{
    const top=readdirSync(dir).sort();
    if(JSON.stringify(top)!==JSON.stringify(["manifest.json","site",outputConfigFile].sort()))fail("UNEXPECTED_PACKAGE_CONTENT");
    const m=JSON.parse(readRegular(join(dir,"manifest.json"),1024*1024,"UNSAFE_MANIFEST").toString("utf8"));
    if(m.format!==2||m.environment!=="staging"||!sha.test(approvedCommit??"")||m.commit!==approvedCommit||
       m.migrationDigest!==evidence.migrationDigest||JSON.stringify(m.migrationVersions)!==JSON.stringify(evidence.migrationVersions))
      fail("ARTIFACT_SOURCE_MISMATCH");
    targetOrigin(m.appUrl);
    if(!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(m.supabaseUrl??""))fail("INVALID_MANIFEST_ENDPOINT");
    const routes=readRegular(join(dir,outputConfigFile),64*1024,"UNSAFE_OUTPUT_CONFIG");
    const reviewed=Buffer.from(outputConfigText(),"utf8");
    if(!routes.equals(reviewed)||m.outputConfig?.path!==outputConfigFile||
       m.outputConfig?.bytes!==routes.length||m.outputConfig?.sha256!==sha256(routes))
      fail("OUTPUT_CONFIG_INTEGRITY_MISMATCH");
    const actual=metadata(collect(join(dir,"site")));
    if(JSON.stringify(actual)!==JSON.stringify(m.files))fail("ARTIFACT_FILE_INTEGRITY_MISMATCH");
    return m;
  });
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    const [mode,destination,approvedCommit]=process.argv.slice(2);
    if(!destination)fail("PACKAGE_PATH_REQUIRED");
    let m;
    if(mode==="prepare"){
      const config=buildInputs(process.env);
      m=prepareArtifact(resolve("dist-staging"),resolve(destination),config);
    }else if(mode==="verify")m=verifyArtifact(resolve(destination),approvedCommit);
    else fail("USE_PREPARE_OR_VERIFY");
    console.log("PASS staging package commit="+m.commit+" files="+m.files.length+" bytes="+m.files.reduce((n,f)=>n+f.bytes,0)+" migration_digest="+m.migrationDigest);
  }catch(error){
    // Do not echo paths, config values, raw files or credentials.
    const code=error instanceof Error&&/^[A-Z][A-Z_]+$/.test(error.message)?error.message:"PACKAGE_FAILED";
    console.error("BLOCKED: "+code);process.exitCode=1;
  }
}
