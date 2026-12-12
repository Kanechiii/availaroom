// Initial hosted staging rollout or the exact reviewed pre-acceptance inventory upgrade. All child output is captured and redacted.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { compareHistory, readMigrationVersions } from "./check-migration-history.mjs";
import { BASELINE_VERSIONS, assertInventorySource, assertInventoryLedger, assertInventoryState, inventoryStateSql } from "./inventory-policy-upgrade.mjs";

import { sessionSourceFiles, sessionBaselineFiles, assertSessionSource, assertSessionLedger, assertSessionCatalog, sessionCatalogSql } from "./session-revocation-upgrade.mjs";

import { dashboardPlan, assertDashboardAuthorization, dashboardCatalogSql, assertDashboardCatalog, assertDashboardResult, assertDashboardCounts } from "./dashboard-upgrade.mjs";

const fail = message => { throw new Error(message); };
const sourceDir = fileURLToPath(new URL("../supabase/migrations/", import.meta.url));
const refPattern = /^[a-z0-9]{20}$/;
const cliVersion = "2.108.0";

export function validateTarget(raw, staging, existing, certificatePath) {
  if (!refPattern.test(staging ?? "") || !refPattern.test(existing ?? "") || staging === existing)
    fail("Distinct approved staging and existing project references are required.");
  let url;
  try { url = new URL(raw); } catch { return fail("Invalid staging database URL."); }
  if (!["postgresql:", "postgres:"].includes(url.protocol) || url.port !== "5432" ||
      url.pathname !== "/postgres" || !url.password || url.hash ||
      /[\r\n\t ]/.test(raw) || /[\r\n\t]/.test(decodeURIComponent(url.password)))
    fail("Use the dashboard's password-authenticated staging session/direct connection on port 5432.");
  const direct = url.hostname === "db." + staging + ".supabase.co" && url.username === "postgres";
  const pooled = /^aws-\d+-ap-southeast-1\.pooler\.supabase\.com$/.test(url.hostname) &&
    url.username === "postgres." + staging;
  if (!direct && !pooled) fail("Database endpoint or username is not the approved Singapore staging target.");
  if (url.search && url.search !== "?sslmode=verify-full")
    fail("Connection URL must not override connection or TLS settings.");
  url.search = "";
  url.searchParams.set("sslmode", "verify-full");
  url.searchParams.set("sslrootcert", certificatePath);
  url.searchParams.set("connect_timeout", "15");
  return url.href;
}

export function migrationFiles() {
  const versions = readMigrationVersions();
  const files = readdirSync(sourceDir).filter(f => f.endsWith(".sql")).sort();
  if (files.length !== versions.length) fail("Invalid migration directory.");
  return files;
}

export function assertPlan(output, files) {
  const names = [...new Set(output.match(/\b(?:\d{12}|\d{14})_[a-z0-9_]+\.sql\b/g) ?? [])];
  if (JSON.stringify(names) !== JSON.stringify(files)) fail("Dry-run migration filenames or order differ from source.");
}

export function assertEmpty(state, recorded, versions) {
  if (state.db !== "postgres" || state.role !== "postgres" || state.relations !== 0 ||
      state.functions !== 0 || state.users !== 0 || state.auth_trigger !== false)
    fail("Initial rollout requires an empty application schema and no Auth users.");
  if (compareHistory(versions, recorded).status !== "pending" || recorded.length !== 0)
    fail("Initial rollout requires an empty migration ledger; inspect partial or existing state manually.");
}

export function assertVerified(state, recorded, versions) {
  if (compareHistory(versions, recorded).status !== "matched") fail("Applied migration ledger does not exactly match source.");
  if (state.rls_missing !== 0 || state.users !== 0 || state.anon_snapshot !== false ||
      state.member_snapshot !== true || state.realtime_revision !== true || state.auth_trigger !== true ||
      state.public_definers !== 0 || state.membership_write !== false)
    fail("Post-migration catalog assertions failed. Stop and investigate.");
}

function childEnv() {
  // Avoid hidden libpq/CLI overrides, and never pass the original credentials to children.
  return Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !/^(PG|SUPABASE_|AVAILAROOM_|GITHUB_TOKEN$|GH_TOKEN$)/i.test(key)));
}

function command(bin, args, cwd, label) {
  const result = spawnSync(bin, args, { cwd, env: childEnv(), encoding: "utf8", timeout: 180000, maxBuffer: 8 * 1024 * 1024, stdio: ["ignore","pipe","pipe"] });
  if (result.status !== 0 || result.error) fail(label + " failed; inspect the target and credentials privately before retrying.");
  return { out: result.stdout, err: result.stderr };
}

const preflightSql = "select json_build_object('db',current_database(),'role',current_user," +
  "'relations',(select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private') and c.relkind in ('r','p','v','m','S','f'))," +
  "'functions',(select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private'))," +
  "'users',(select count(*) from auth.users)," +
  "'auth_trigger',exists(select 1 from pg_trigger where tgrelid='auth.users'::regclass and tgname='on_auth_user_created' and not tgisinternal))";
const verifiedSql = "select json_build_object('rls_missing',(select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private') and c.relkind in ('r','p') and not c.relrowsecurity)," +
  "'users',(select count(*) from auth.users),'anon_snapshot',has_function_privilege('anon','public.operations_snapshot()','EXECUTE')," +
  "'member_snapshot',has_function_privilege('authenticated','public.operations_snapshot()','EXECUTE')," +
  "'realtime_revision',exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='operations_revision')," +
  "'auth_trigger',exists(select 1 from pg_trigger where tgrelid='auth.users'::regclass and tgname='on_auth_user_created' and not tgisinternal and tgenabled<>'D')," +
  "'public_definers',(select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prosecdef)," +
  "'membership_write',has_table_privilege('authenticated','public.memberships','INSERT,UPDATE,DELETE'))";

export function migrationFingerprint(files) {
  const digest = createHash("sha256");
  for (const file of files) digest.update(file + "\n").update(readFileSync(join(sourceDir,file))).update("\n");
  return digest.digest("hex");
}

function main(mode) {
  const scope=process.env.AVAILAROOM_STAGING_SCOPE??"initial";
  if (!["initial","inventory-policy-upgrade","session-revocation-plan","primary-dashboard-upgrade"].includes(scope)) fail("Invalid staging rollout scope.");
  const upgrade=scope==="inventory-policy-upgrade",sessionPlan=scope==="session-revocation-plan",dashboard=scope==="primary-dashboard-upgrade";
  if(sessionPlan&&mode!=="plan")fail("Session revocation is plan-only until staged rollout and recovery are approved.");
  if (!["plan","apply"].includes(mode)) fail("Usage: node scripts/staging-rollout.mjs plan|apply");
  if (mode === "apply" && process.env.AVAILAROOM_STAGING_APPLY !== "approved") fail("Explicit staging apply approval is required.");
  const work = mkdtempSync(join(tmpdir(),"availaroom-staging-"));
  try {
    const ca = process.env.AVAILAROOM_STAGING_DB_CA ?? "";
    if (!/^-----BEGIN CERTIFICATE-----\r?\n[\s\S]+-----END CERTIFICATE-----\s*$/.test(ca))
      fail("Provide the downloaded staging database CA certificate (PEM).");
    const caPath = join(work,"db-ca.pem");
    writeFileSync(caPath, ca, { mode: 0o600 });
    const url = validateTarget(process.env.AVAILAROOM_STAGING_DB_URL, process.env.AVAILAROOM_STAGING_PROJECT_REF, process.env.AVAILAROOM_EXISTING_PROJECT_REF, caPath);
    const cli = command("supabase", ["--version"], work, "CLI version check").out.trim();
    if (cli !== cliVersion) fail("Use pinned Supabase CLI " + cliVersion + ".");
    const help = command("supabase", ["db","push","--help"], work, "CLI flag discovery").out;
    if (!help.includes("--db-url") || !help.includes("--dry-run")) fail("Required pinned CLI flags unavailable.");
    const sql = query => command("psql", ["-X","-w","-qAt","-v","ON_ERROR_STOP=1","--dbname",url,"-c",query], work, "Read-only database verification").out.trim();
    const ledger = () => {
      const exists = sql("select to_regclass('supabase_migrations.schema_migrations') is not null");
      if (exists === "f") return [];
      if (exists !== "t") fail("Could not determine migration ledger state.");
      return JSON.parse(sql("select coalesce(json_agg(version order by version),'[]'::json) from supabase_migrations.schema_migrations"));
    };
    const source=sessionSourceFiles(migrationFiles()),baseline=sessionBaselineFiles(source);
    // Legacy inventory rollout remains limited to its original reviewed version set.
    const files=upgrade?baseline:sessionPlan?source:migrationFiles(), versions=files.map(f=>f.split("_")[0]);
    const digest=migrationFingerprint(files);
    if(dashboard)assertDashboardAuthorization(mode,digest,process.env.AVAILAROOM_DASHBOARD_APPROVED_DIGEST,
      process.env.AVAILAROOM_DASHBOARD_RECOVERY_VERIFIED,process.env.AVAILAROOM_STAGING_PROJECT_REF);
    const initialLedger=dashboard?ledger():null;
    const dashboardUpgrade=dashboard?dashboardPlan(files,initialLedger,migrationFingerprint(baseline.slice(0,-1))):null;
    const pending=dashboard?dashboardUpgrade.pending:sessionPlan?assertSessionSource(source,migrationFingerprint(baseline.slice(0,-1))):
      upgrade?assertInventorySource(files,migrationFingerprint(files.slice(0,-1))):files;
    const inspectDashboard=phase=>assertDashboardCatalog(JSON.parse(sql(sessionCatalogSql)),
      JSON.parse(sql(dashboardCatalogSql)),JSON.parse(sql(verifiedSql)),phase);
    const verifyBefore=()=>{
      const recorded=ledger();
      if(dashboard){
        if(JSON.stringify(recorded)!==JSON.stringify(initialLedger))fail("Dashboard ledger changed after planning; stop and review.");
        return inspectDashboard(dashboardUpgrade.phase);
      }else if(sessionPlan){
        assertSessionLedger(recorded,"before");
        assertSessionCatalog(JSON.parse(sql(sessionCatalogSql)),"before");
      }else if(upgrade){
        assertInventoryLedger(recorded,"before");
        assertVerified(JSON.parse(sql(verifiedSql)),recorded,BASELINE_VERSIONS);
        assertInventoryState(JSON.parse(sql(inventoryStateSql)),"before");
      }else assertEmpty(JSON.parse(sql(preflightSql)),recorded,versions);
    };
    const before=verifyBefore();
    command("supabase", ["init"], work, "Isolated CLI initialization");
    mkdirSync(join(work,"supabase","migrations"),{recursive:true});
    for (const file of files) copyFileSync(join(sourceDir,file),join(work,"supabase","migrations",file));
    const plan = command("supabase", ["db","push","--db-url",url,"--dry-run"], work, "Migration dry run");
    assertPlan(plan.out + "\n" + plan.err, pending);
    const afterPlan=verifyBefore();
    if(dashboard)assertDashboardCounts(before,afterPlan);
    console.log("Reviewed migration plan: " + files.length + " source files; SHA-256 " + digest);
    console.log("Scope: "+scope+"; pending migrations: "+pending.length);
    for (const file of pending) console.log(file);
    if (mode === "plan") {
      console.log("PASS dry run: no application schema or migration entries applied.");
      return;
    }
    command("supabase", ["db","push","--db-url",url,"--yes"], work, dashboard?"Dashboard migration push (may partially apply; inspect the ledger before any retry)":"Staging migration push");
    const recorded=ledger();
    if(dashboard){
      assertDashboardResult(recorded,before,inspectDashboard("after"));
      console.log("PASS exact dashboard migration ledger, security catalog and record counts.");
      console.log("Migration digest: "+digest);
      console.log("Hosted Auth/provider, advisors and authenticated browser acceptance remain required.");
      return;
    }
    assertVerified(JSON.parse(sql(verifiedSql)), recorded, versions);
    if(upgrade){
      assertInventoryLedger(recorded,"after");
      assertInventoryState(JSON.parse(sql(inventoryStateSql)),"after");
      console.log("PASS exact inventory policy upgrade; restrictive TOTP and protected grants retained.");
    }
    console.log("PASS exact migration ledger and initial security catalog assertions.");
    console.log("Hosted Auth/provider, full schema, advisor and browser acceptance remain required.");
  } finally {
    rmSync(work,{recursive:true,force:true});
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    if (process.argv.length !== 3) fail("Expected exactly one rollout mode.");
    main(process.argv[2]);
  } catch (error) {
    // Parser/system errors can contain URLs, paths or credentials; never print arbitrary errors.
    const safe = error instanceof Error && !("code" in error) && !["URIError","SyntaxError","TypeError"].includes(error.name) ? error.message : "Invalid or inaccessible staging rollout input.";
    console.error("BLOCKED: " + safe);
    process.exitCode = 1;
  }
}
