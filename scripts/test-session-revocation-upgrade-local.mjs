// Disposable upgrade rehearsal only. Do not use this runner against hosted DBs.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { migrationFiles, migrationFingerprint, assertPlan } from "./staging-rollout.mjs";
import { NOTICE_UPGRADE_FILE, sessionSourceFiles, SESSION_UPGRADE_FILE, sessionBaselineFiles, assertSessionSource, assertSessionLedger, sessionCatalogSql, assertSessionCatalog } from "./session-revocation-upgrade.mjs";

const check=(condition,message)=>{if(!condition)throw new Error(message);};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const version=file=>file.split("_")[0];

export function rehearseSessionRevocationUpgrade(statusPath,fixtureMode="populated"){
  check(["populated","empty"].includes(fixtureMode),"Invalid disposable fixture mode");
  check(process.env.AVAILAROOM_DISPOSABLE_E2E==="1","Disposable E2E opt-in required");
  const statusFile=realpathSync(statusPath),work=dirname(statusFile);
  check(basename(statusFile)==="status.json"&&/^tmp\.[A-Za-z0-9]+$/.test(basename(work)),
    "Unexpected disposable CLI workspace");
  const config=JSON.parse(readFileSync(statusFile,"utf8"));
  const output=config.env??config;
  const url=new URL(output.DB_URL);
  check(["postgresql:","postgres:"].includes(url.protocol)&&
    ["127.0.0.1","localhost"].includes(url.hostname)&&url.port==="54322"&&
    url.pathname==="/postgres"&&url.username==="postgres"&&!!url.password&&
    !url.search&&!url.hash,"Refusing non-disposable database endpoint");
  const configPath=join(work,"supabase","config.toml");
  const projectId="availaroom-e2e-"+basename(work).replace(/[^A-Za-z0-9]/g,"");
  check(readFileSync(configPath,"utf8").startsWith('project_id = "'+projectId+'"\n'),
    "Unexpected disposable project identity");
  check(!existsSync(join(work,"supabase",".temp","project-ref")),"Refusing linked CLI project");
  const dir=join(work,"supabase","migrations");
  const files=()=>readdirSync(dir).filter(f=>f.endsWith(".sql")).sort();
  const source=sessionSourceFiles(migrationFiles()),baseline=sessionBaselineFiles(source),expected=baseline.map(version);
  assertSessionSource(source,migrationFingerprint(baseline.slice(0,-1)));
  check(same(files(),baseline),"Disposable source migrations differ from reviewed baseline");
  const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>
    !/^(PG|SUPABASE_|AVAILAROOM_|GITHUB_TOKEN$|GH_TOKEN$)/i.test(key)));
  // Never print child-process output, credentials, raw records or private URLs.
  const run=(bin,args,label)=>{
    const result=spawnSync(bin,args,{cwd:work,env,encoding:"utf8",
      timeout:180000,maxBuffer:8*1024*1024,stdio:["ignore","pipe","pipe"]});
    check(result.status===0&&!result.error,"Disposable "+label+" failed");
    return result.stdout+"\n"+result.stderr;
  };
  const sql=query=>JSON.parse(run("psql",["-X","-w","-qAt","-v","ON_ERROR_STOP=1",
    "--dbname",url.href,"-c",query],"catalog verification").trim());
  const ledger=()=>sql("select coalesce(json_agg(version order by version),'[]'::json) from supabase_migrations.schema_migrations");
  const state=()=>sql(`select json_build_object(
    'users',(select count(*) from auth.users),
    'memberships',(select count(*) from public.memberships),
    'buildings',(select count(*) from public.buildings),
    'rooms',(select count(*) from public.rooms),
    'reservations',(select count(*) from public.reservations),
    'sessions',(select count(*) from auth.sessions),
    'factors',(select count(*) from auth.mfa_factors),
    'policies',(select count(*) from pg_policies where schemaname in ('public','private'))
  )`);
  const before=state();
  check(fixtureMode==="populated"?before.users===7&&before.rooms>0&&before.reservations>0&&before.sessions>0&&before.factors>0:
    [before.users,before.memberships,before.buildings,before.rooms,before.reservations,before.sessions,before.factors].every(n=>n===0),
    "Upgrade rehearsal requires the exact disposable fixture mode");
  assertSessionLedger(ledger(),"before");
  assertSessionCatalog(sql(sessionCatalogSql),"before");
  check(same(ledger(),expected),"Unexpected pre-upgrade migration ledger");
  check(run("supabase",["--version"],"CLI version").trim()==="2.108.0","Unexpected pinned CLI version");
  const help=run("supabase",["db","push","--help"],"migration push command discovery");
  check(help.includes("--local")&&help.includes("--dry-run")&&help.includes("--yes"),
    "Required CLI flags unavailable");
  const migration=fileURLToPath(new URL("../supabase/migrations/"+SESSION_UPGRADE_FILE,import.meta.url));
  copyFileSync(migration,join(dir,SESSION_UPGRADE_FILE));
  check(same(files(),source),"Unexpected disposable migration sequence");
  assertPlan(run("supabase",["db","push","--local","--dry-run"],"session upgrade plan"),[SESSION_UPGRADE_FILE]);
  check(same(ledger(),expected)&&same(state(),before),"Dry run changed the migration ledger or fixture data");
  console.log("PASS disposable session upgrade plan contains exactly one reviewed source migration");
  run("supabase",["db","push","--local","--yes"],"session upgrade apply");
  assertSessionLedger(ledger(),"after");
  assertSessionCatalog(sql(sessionCatalogSql),"after");
  check(same(ledger(),[...expected,version(SESSION_UPGRADE_FILE)]),"Session upgrade did not append exactly one migration");
  check(same(state(),before),"Session upgrade changed fixture row counts or policy count");
  console.log("PASS versioned disposable session upgrade preserved existing migration history and fixture counts");
  console.log("PASS committed session upgrade "+SESSION_UPGRADE_FILE);
  copyFileSync(fileURLToPath(new URL("../supabase/migrations/"+NOTICE_UPGRADE_FILE,import.meta.url)),join(dir,NOTICE_UPGRADE_FILE));
  assertPlan(run("supabase",["db","push","--local","--dry-run"],"notification plan"),[NOTICE_UPGRADE_FILE]);
  run("supabase",["db","push","--local","--yes"],"notification upgrade");
  check(same(ledger(),migrationFiles().slice(0,-1).map(version))&&same(state(),before),"Unexpected notification migration state");
  const workflow=migrationFiles().at(-1);
  copyFileSync(fileURLToPath(new URL("../supabase/migrations/"+workflow,import.meta.url)),join(dir,workflow));
  assertPlan(run("supabase",["db","push","--local","--dry-run"],"workflow plan"),[workflow]);
  run("supabase",["db","push","--local","--yes"],"workflow upgrade");
  check(same(ledger(),migrationFiles().map(version))&&same(state(),before),"Unexpected workflow migration state");
  console.log("PASS committed notification upgrade "+NOTICE_UPGRADE_FILE);
}
