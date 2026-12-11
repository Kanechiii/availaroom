import test from "node:test";
import assert from "node:assert/strict";
import fs, {mkdtempSync,mkdirSync,writeFileSync,rmSync,symlinkSync,readFileSync,renameSync,linkSync,existsSync} from "node:fs";
import {syncBuiltinESMExports} from "node:module";
import {execFileSync} from "node:child_process";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {buildInputs,prepareArtifact,verifyArtifact} from "./staging-artifact.mjs";
import {buildOutputConfig,outputConfigFile,outputConfigText} from "./vercel-output-config.mjs";
import {baselineHeaders,inspectSecurityHeaders} from "./frontend-security-headers.mjs";
import {createHash} from "node:crypto";
const commit="a".repeat(40),staging="s".repeat(20),existing="e".repeat(20),api="https://"+staging+".supabase.co",app="https://staging.example.invalid/",key="sb_publishable_fixture";
const evidence={migrationVersions:["202612080001"],migrationDigest:"b".repeat(64)};
const env={AVAILAROOM_STAGING_PROJECT_REF:staging,AVAILAROOM_EXISTING_PROJECT_REF:existing,AVAILAROOM_STAGING_APP_URL:app,VITE_APP_URL:app,VITE_SUPABASE_URL:api,VITE_SUPABASE_PUBLISHABLE_KEY:key,AVAILAROOM_FRONTEND_APPROVED_SHA:commit,AVAILAROOM_APPROVED_MIGRATION_DIGEST:evidence.migrationDigest};
const config=buildInputs(env);
function fixture(t){
  const dir=mkdtempSync(join(tmpdir(),"availaroom-package-test-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const source=join(dir,"dist"),dest=join(dir,"package");mkdirSync(source);mkdirSync(join(source,"assets"));
  writeFileSync(join(source,"index.html"),'<meta name="robots" content="noindex, nofollow"><div id="root"></div><script type="module" src="/assets/index-test.js"></script><link href="/assets/index-test.css" rel="stylesheet">');
  writeFileSync(join(source,"robots.txt"),"User-agent: *\nDisallow: /\n");
  writeFileSync(join(source,"assets/index-test.js"),JSON.stringify({api,app,key}));
  writeFileSync(join(source,"assets/index-test.css"),"body{margin:0}");
  return {source,dest};
}
test("only approved exact public staging configuration",()=>{
  assert.equal(config.api,api);
  for(const change of [
    {AVAILAROOM_EXISTING_PROJECT_REF:staging},{VITE_SUPABASE_URL:"https://"+existing+".supabase.co"},
    {VITE_APP_URL:"https://other.example.invalid/"},{AVAILAROOM_STAGING_APP_URL:"http://localhost/"},
    {VITE_SUPABASE_PUBLISHABLE_KEY:"sb_secret_fixture"},{VITE_OTHER:"fixture"},{FIGMA_PUBLIC_URL:"/subpath"},
    {AVAILAROOM_FRONTEND_APPROVED_SHA:"main"},{AVAILAROOM_APPROVED_MIGRATION_DIGEST:"missing"}])
    assert.throws(()=>buildInputs({...env,...change}));
});
test("packages only site files with independent manifest and exact hashes",t=>{
  const f=fixture(t),m=prepareArtifact(f.source,f.dest,config,evidence);
  assert.equal(m.files.length,4);assert.equal(m.commit,commit);assert.equal(m.environment,"staging");assert.equal(m.format,2);
  assert.deepEqual(m.outputConfig,{path:outputConfigFile,bytes:Buffer.byteLength(outputConfigText()),sha256:createHash("sha256").update(outputConfigText()).digest("hex")});
  assert.equal(readFileSync(join(f.dest,outputConfigFile),"utf8"),outputConfigText());
  assert(!existsSync(join(f.dest,"site",outputConfigFile)));
  assert(!readFileSync(join(f.dest,"manifest.json"),"utf8").includes(key));
  assert.deepEqual(verifyArtifact(f.dest,commit,evidence),m);
  assert.throws(()=>prepareArtifact(f.source,f.dest,config,evidence));
  assert.throws(()=>verifyArtifact(f.dest,"c".repeat(40),evidence),/ARTIFACT_SOURCE_MISMATCH/);
  assert.throws(()=>verifyArtifact(f.dest,commit,{...evidence,migrationDigest:"c".repeat(64)}),/ARTIFACT_SOURCE_MISMATCH/);
});
test("rejects incorrect migration evidence",t=>{
  const f=fixture(t);
  assert.throws(()=>prepareArtifact(f.source,f.dest,{...config,approvedDigest:"c".repeat(64)},evidence),/MIGRATION_SOURCE_NOT_REVIEWED/);
});
test("rejects missing module, referenced CSS, noindex and robots",t=>{
  const f=fixture(t),index=join(f.source,"index.html"),original=readFileSync(index,"utf8");
  for(const [text,code] of [[original.replace("noindex, nofollow","index, follow"),/STAGING_NOINDEX/],[original.replace("index-test.js","absent.js"),/STAGING_MODULE/],[original.replace("index-test.css","absent.css"),/REFERENCED_ASSET/]]){
    writeFileSync(index,text);assert.throws(()=>prepareArtifact(f.source,f.dest,config,evidence),code);
  }
  writeFileSync(index,original);writeFileSync(join(f.source,"robots.txt"),"User-agent: *\nAllow: /");
  assert.throws(()=>prepareArtifact(f.source,f.dest,config,evidence),/STAGING_ROBOTS/);
});
test("refuses unreviewed endpoints, credential patterns and missing public config",t=>{
  const f=fixture(t),js=join(f.source,"assets/index-test.js"),original=readFileSync(js,"utf8");
  for(const [text,code] of [
    [original+existing,/EXISTING_PROJECT_REFERENCE/],
    [original+"https://"+"x".repeat(20)+".supabase.co",/UNAPPROVED_SUPABASE_REFERENCE/],
    [original+"sb_"+"secret_"+"x".repeat(24),/PRIVATE_CREDENTIAL_PATTERN/],
    [original.replace(key,"not-configured"),/EXPECTED_PUBLIC_CONFIG/]]){
    writeFileSync(js,text);assert.throws(()=>prepareArtifact(f.source,f.dest,config,evidence),code);
  }
});
test("rejects source maps, hidden files, symlinks and unexpected output",t=>{
  const f=fixture(t);
  for(const name of ["index.js.map",".env","config.json"]){
    const path=join(f.source,name);writeFileSync(path,"fixture");
    assert.throws(()=>prepareArtifact(f.source,f.dest,config,evidence));rmSync(path);
  }
  symlinkSync(join(f.source,"index.html"),join(f.source,"linked.js"));
  assert.throws(()=>prepareArtifact(f.source,f.dest,config,evidence),/UNSAFE_ASSET_TYPE/);
});
test("detects modified, removed or extra site files",t=>{
  const f=fixture(t);prepareArtifact(f.source,f.dest,config,evidence);
  const css=join(f.dest,"site/assets/index-test.css");
  writeFileSync(css,"body{margin:1px}");assert.throws(()=>verifyArtifact(f.dest,commit,evidence),/ARTIFACT_FILE_INTEGRITY/);
  writeFileSync(css,"body{margin:0}");rmSync(css);assert.throws(()=>verifyArtifact(f.dest,commit,evidence),/ARTIFACT_FILE_INTEGRITY/);
  writeFileSync(css,"body{margin:0}");writeFileSync(join(f.dest,"site/assets/extra.js"),"fixture");
  assert.throws(()=>verifyArtifact(f.dest,commit,evidence),/ARTIFACT_FILE_INTEGRITY/);
});

test("refuses linked directories, hard-linked assets and unsafe manifest objects",t=>{
  const f=fixture(t),outside=join(f.source,"../outside"),link=join(f.source,"../linked-source");
  mkdirSync(outside);symlinkSync(f.source,link,"dir");
  assert.throws(()=>prepareArtifact(link,f.dest,config,evidence),/UNSAFE_DIRECTORY/);
  symlinkSync(outside,join(f.source,"linked-dir"),"dir");
  assert.throws(()=>prepareArtifact(f.source,f.dest,config,evidence),/UNSAFE_ASSET_TYPE/);
  rmSync(join(f.source,"linked-dir"));
  const js=join(f.source,"assets/index-test.js"),hard=join(f.source,"assets/hard.js");
  linkSync(js,hard);assert.throws(()=>prepareArtifact(f.source,f.dest,config,evidence),/UNSAFE_ASSET_TYPE/);rmSync(hard);
  prepareArtifact(f.source,f.dest,config,evidence);
  const manifest=join(f.dest,"manifest.json"),saved=join(outside,"manifest.json");
  renameSync(manifest,saved);symlinkSync(saved,manifest);
  assert.throws(()=>verifyArtifact(f.dest,commit,evidence),/UNSAFE_MANIFEST/);
  rmSync(manifest);linkSync(saved,manifest);
  assert.throws(()=>verifyArtifact(f.dest,commit,evidence),/UNSAFE_MANIFEST/);
  rmSync(manifest);renameSync(saved,manifest);
  const site=join(f.dest,"site"),moved=join(outside,"site");
  renameSync(site,moved);symlinkSync(moved,site,"dir");
  assert.throws(()=>verifyArtifact(f.dest,commit,evidence),/UNSAFE_DIRECTORY/);
});
test("rejects oversized or nonregular inputs without unbounded reads",t=>{
  const f=fixture(t),huge=join(f.source,"assets/large.js");
  fs.closeSync(fs.openSync(huge,"wx"));fs.truncateSync(huge,32*1024*1024+1);
  assert.throws(()=>prepareArtifact(f.source,f.dest,config,evidence),/ASSET_SIZE_LIMIT/);
  rmSync(huge);
  execFileSync("mkfifo",[join(f.source,"assets/pipe.js")]);
  assert.throws(()=>prepareArtifact(f.source,f.dest,config,evidence),/UNSAFE_ASSET_TYPE/);
  assert.equal(existsSync(f.dest),false);
});
test("detects same-length in-place mutation during descriptor read",t=>{
  const f=fixture(t);
  prepareArtifact(f.source,f.dest,config,evidence);
  const manifest=join(f.dest,"manifest.json"),original=readFileSync(manifest);
  const read=fs.readSync;let changed=false;
  const mocked=t.mock.method(fs,"readSync",(...args)=>{
    const n=read(...args);
    if(!changed){
      changed=true;
      const replacement=Buffer.from(original);replacement[0]=32;
      writeFileSync(manifest,replacement);
      // Guarantee a distinct mtime even on filesystems with coarse timestamps.
      fs.utimesSync(manifest,new Date("2000-01-01T00:00:00Z"),new Date("2000-01-01T00:00:00Z"));
    }
    return n;
  });
  syncBuiltinESMExports();
  try{assert.throws(()=>verifyArtifact(f.dest,commit,evidence),/FILE_CHANGED_DURING_READ/);assert.equal(changed,true);}
  finally{mocked.mock.restore();syncBuiltinESMExports();}
});
test("a pathname swapped during reading cannot redirect the open descriptor",t=>{
  const f=fixture(t);prepareArtifact(f.source,f.dest,config,evidence);
  const manifest=join(f.dest,"manifest.json"),saved=join(f.dest,"../saved-manifest.json"),replacement=join(f.dest,"../replacement.json");
  writeFileSync(replacement,"{}");
  const read=fs.readSync;let swapped=false;
  const mocked=t.mock.method(fs,"readSync",(...args)=>{
    if(!swapped){
      swapped=true;renameSync(manifest,saved);symlinkSync(replacement,manifest);
    }
    return read(...args);
  });
  syncBuiltinESMExports();
  try{
    // A rename changes inode ctime on Linux; reject the altered snapshot.
    // If unchanged on a filesystem, the original open descriptor is still
    // used, never the replacement pathname.
    try{assert.equal(verifyArtifact(f.dest,commit,evidence).commit,commit);}
    catch(error){assert.match(error.message,/FILE_CHANGED_DURING_READ/);}
    assert.equal(swapped,true);
  }finally{mocked.mock.restore();syncBuiltinESMExports();}
  assert.throws(()=>verifyArtifact(f.dest,commit,evidence),/UNSAFE_MANIFEST/);
});

test("prebuilt routing has the reviewed baseline, exact callback, and filesystem precedence",()=>{
  const config=buildOutputConfig();
  assert.deepEqual(config,{version:3,routes:[
    {src:"^/.*$",headers:{...baselineHeaders},continue:true},
    {src:"^/auth/callback$",headers:{"Cache-Control":"no-store"},continue:true},
    {handle:"filesystem"},
    {src:"^/(?:auth/callback)?$",dest:"/index.html"},
  ]});
  assert.deepEqual(JSON.parse(outputConfigText()),config);
  // Local model of the documented routing phases, not a hosted Vercel test.
  const files=new Set(["/index.html","/robots.txt","/assets/index-test.js","/assets/index-test.css"]);
  const route=value=>{
    const path=new URL(value,"https://fixture.invalid").pathname;
    const headers=new Headers();
    for(const rule of config.routes){
      if(rule.handle==="filesystem"){
        if(files.has(path))return {status:200,path,headers};
        continue;
      }
      if(!new RegExp(rule.src).test(path))continue;
      for(const [name,val] of Object.entries(rule.headers??{}))headers.set(name,val);
      if(rule.dest)return {status:200,path:rule.dest,headers};
    }
    return {status:404,path,headers};
  };
  for(const path of ["/","/auth/callback","/auth/callback?flow=recovery","/auth/callback?code=fixture"]){
    const response=route(path);
    assert.equal(response.status,200);assert.equal(response.path,"/index.html");
    assert(inspectSecurityHeaders(response.headers,new URL(path,"https://fixture.invalid").pathname).every(c=>c.ok));
  }
  for(const path of ["/robots.txt","/assets/index-test.js","/assets/index-test.css"]){
    const response=route(path);
    assert.equal(response.status,200);assert.equal(response.path,path);
    assert(inspectSecurityHeaders(response.headers,path).every(c=>c.ok));
    assert.equal(response.headers.get("cache-control"),null);
  }
  for(const path of ["/assets/missing.js","/missing","/auth/callback-other","/auth/callback/","/manifest.json","/"+outputConfigFile]){
    assert.equal(route(path).status,404,path);
  }
});
test("output configuration mutation is rejected even with a recomputed manifest digest",t=>{
  const f=fixture(t);prepareArtifact(f.source,f.dest,config,evidence);
  const path=join(f.dest,outputConfigFile),manifestPath=join(f.dest,"manifest.json");
  const altered=JSON.stringify({version:3,routes:[{src:"/.*",dest:"/index.html"}]})+"\n";
  writeFileSync(path,altered);
  const m=JSON.parse(readFileSync(manifestPath,"utf8"));
  m.outputConfig={path:outputConfigFile,bytes:Buffer.byteLength(altered),sha256:createHash("sha256").update(altered).digest("hex")};
  writeFileSync(manifestPath,JSON.stringify(m));
  assert.throws(()=>verifyArtifact(f.dest,commit,evidence),/OUTPUT_CONFIG_INTEGRITY_MISMATCH/);
});
test("refuses missing, symlinked and hard-linked output configuration",t=>{
  const f=fixture(t);prepareArtifact(f.source,f.dest,config,evidence);
  const path=join(f.dest,outputConfigFile),outside=join(f.dest,"../saved-config.json");
  renameSync(path,outside);
  assert.throws(()=>verifyArtifact(f.dest,commit,evidence),/UNEXPECTED_PACKAGE_CONTENT/);
  symlinkSync(outside,path);
  assert.throws(()=>verifyArtifact(f.dest,commit,evidence),/UNSAFE_OUTPUT_CONFIG/);
  rmSync(path);linkSync(outside,path);
  assert.throws(()=>verifyArtifact(f.dest,commit,evidence),/UNSAFE_OUTPUT_CONFIG/);
  rmSync(path);renameSync(outside,path);
  assert.equal(verifyArtifact(f.dest,commit,evidence).format,2);
});
test("fails closed on missing routing evidence or obsolete package format",t=>{
  const f=fixture(t);prepareArtifact(f.source,f.dest,config,evidence);
  const path=join(f.dest,"manifest.json"),m=JSON.parse(readFileSync(path,"utf8"));
  const {outputConfig,...without}=m;
  writeFileSync(path,JSON.stringify(without));
  assert.throws(()=>verifyArtifact(f.dest,commit,evidence),/OUTPUT_CONFIG_INTEGRITY_MISMATCH/);
  writeFileSync(path,JSON.stringify({...m,format:1}));
  assert.throws(()=>verifyArtifact(f.dest,commit,evidence),/ARTIFACT_SOURCE_MISMATCH/);
});
