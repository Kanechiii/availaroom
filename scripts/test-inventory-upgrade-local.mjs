// Called only by the guarded disposable Supabase runner after baseline push.
import {readFileSync,copyFileSync,realpathSync} from "node:fs";
import {spawnSync} from "node:child_process";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {assertPlan,migrationFiles,migrationFingerprint} from "./staging-rollout.mjs";
import {assertInventorySource,assertInventoryLedger,assertInventoryState,inventoryStateSql,INVENTORY_UPGRADE_FILE} from "./inventory-policy-upgrade.mjs";
if(process.env.AVAILAROOM_DISPOSABLE_E2E!=="1")throw new Error("Disposable E2E opt-in required.");
const work=realpathSync(process.argv[2]),status=JSON.parse(readFileSync(process.argv[3],"utf8"));
const url=new URL((status.env??status).DB_URL);
if(!["postgresql:","postgres:"].includes(url.protocol)||!["127.0.0.1","localhost"].includes(url.hostname)||url.port!=="54322"||url.pathname!=="/postgres"||url.search||url.hash)throw new Error("Unexpected disposable database endpoint");
const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>! /^(PG|SUPABASE_|AVAILAROOM_|GH_TOKEN$|GITHUB_TOKEN$)/i.test(key)));
const run=(bin,args,label)=>{
  const r=spawnSync(bin,args,{cwd:work,env,encoding:"utf8",timeout:180000,maxBuffer:8*1024*1024});
  if(r.status!==0||r.error)throw new Error("Disposable "+label+" failed.");
  return r.stdout+"\n"+r.stderr;
};
const sql=query=>JSON.parse(run("psql",["-X","-w","-qAt","-v","ON_ERROR_STOP=1","--dbname",url.href,"-c",query],"catalog query"));
const ledger=()=>sql("select coalesce(json_agg(version order by version),'[]'::json) from supabase_migrations.schema_migrations");
const verify=phase=>{assertInventoryLedger(ledger(),phase);assertInventoryState(sql(inventoryStateSql),phase);};
const files=migrationFiles(),pending=assertInventorySource(files,migrationFingerprint(files.slice(0,-1)));
verify("before");
copyFileSync(fileURLToPath(new URL("../supabase/migrations/"+INVENTORY_UPGRADE_FILE,import.meta.url)),join(work,"supabase","migrations",INVENTORY_UPGRADE_FILE));
assertPlan(run("supabase",["db","push","--local","--dry-run"],"inventory dry run"),pending);
verify("before");
console.log("PASS incremental CLI plan contains exactly one pending inventory migration.");
run("supabase",["db","push","--local","--yes"],"inventory push");
verify("after");
console.log("PASS incremental CLI push preserved baseline ledger and exact protected inventory policy definitions.");
