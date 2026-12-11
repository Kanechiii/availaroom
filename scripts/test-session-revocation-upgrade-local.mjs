// Disposable upgrade rehearsal only. Do not use this runner against hosted DBs.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { migrationFiles, assertPlan } from "./staging-rollout.mjs";

const check=(condition,message)=>{if(!condition)throw new Error(message);};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const version=file=>file.split("_")[0];

export function rehearseSessionRevocationUpgrade(statusPath){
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
  const baseline=migrationFiles(),expected=baseline.map(version);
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
  check(before.users===7&&before.rooms>0&&before.reservations>0&&before.sessions>0&&before.factors>0,
    "Upgrade rehearsal requires the populated disposable integration fixture");
  check(same(ledger(),expected),"Unexpected pre-upgrade migration ledger");
  check(run("supabase",["--version"],"CLI version").trim()==="2.108.0","Unexpected pinned CLI version");
  run("supabase",["migration","new","--help"],"migration creation command discovery");
  const help=run("supabase",["db","push","--help"],"migration push command discovery");
  check(help.includes("--local")&&help.includes("--dry-run")&&help.includes("--yes"),
    "Required CLI flags unavailable");
  run("supabase",["migration","new","require_live_totp_session"],"migration creation");
  const generated=files().filter(f=>!baseline.includes(f));
  check(generated.length===1&&/^\d{14}_require_live_totp_session\.sql$/.test(generated[0])&&
    same(files(),[...baseline,generated[0]]),"Unexpected CLI-generated migration filename or ordering");
  const candidate=fileURLToPath(new URL("../supabase/tests/session_revocation_candidate.sql",import.meta.url));
  copyFileSync(candidate,join(dir,generated[0]));
  assertPlan(run("supabase",["db","push","--local","--dry-run"],"session upgrade plan"),generated);
  check(same(ledger(),expected)&&same(state(),before),"Dry run changed the migration ledger or fixture data");
  console.log("PASS disposable session upgrade plan contains exactly one new CLI-generated migration");
  run("supabase",["db","push","--local","--yes"],"session upgrade apply");
  check(same(ledger(),[...expected,version(generated[0])]),"Session upgrade did not append exactly one migration");
  check(same(state(),before),"Session upgrade changed fixture row counts or policy count");
  console.log("PASS versioned disposable session upgrade preserved existing migration history and fixture counts");
  console.log("GENERATED_DISPOSABLE_MIGRATION "+generated[0]);
}
