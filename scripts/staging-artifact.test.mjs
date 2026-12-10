import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,symlinkSync,readFileSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {buildInputs,prepareArtifact,verifyArtifact} from "./staging-artifact.mjs";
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
  assert.equal(m.files.length,4);assert.equal(m.commit,commit);assert.equal(m.environment,"staging");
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
