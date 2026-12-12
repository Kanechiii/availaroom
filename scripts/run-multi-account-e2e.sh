#!/usr/bin/env bash
set -euo pipefail
# Create an isolated local stack; no link, login, remote reset or hosted credentials.
[[ "$(printenv AVAILAROOM_DISPOSABLE_E2E || true)" == 1 ]] || { echo 'Disposable E2E opt-in required.' >&2; exit 1; }
command -v supabase >/dev/null
command -v docker >/dev/null
repo_dir=$(cd -- "$(dirname -- "$0")/.." && pwd)
work=$(mktemp -d)
chmod 700 "$work"
started=0
cleanup() {
  rc=$?
  trap - EXIT
  if [[ "$started" == 1 ]]; then
    if ! (cd "$work" && supabase stop --no-backup >/dev/null 2>&1); then
      echo 'Disposable Supabase cleanup failed; inspect the isolated project.' >&2
      rc=1
    fi
  fi
  rm -rf -- "$work"
  exit "$rc"
}
trap cleanup EXIT
mkdir -p "$work/supabase/migrations"
project_id="availaroom-e2e-$(basename "$work" | tr -cd 'a-zA-Z0-9')"
cat > "$work/supabase/config.toml" <<EOF
project_id = "$project_id"
[api]
enabled = true
port = 54321
schemas = ["public", "graphql_public"]
extra_search_path = ["public", "extensions"]
[db]
port = 54322
shadow_port = 54320
major_version = 17
[db.seed]
enabled = false
[auth]
enabled = true
site_url = "http://127.0.0.1:4173"
[auth.mfa.totp]
enroll_enabled = true
verify_enabled = true
[realtime]
enabled = true
EOF
# Never log CLI status: it includes disposable API credentials.
started=1
if ! (cd "$work" && supabase start >start.log 2>&1); then
  echo 'Local stack startup/migration replay failed; no hosted services were touched.' >&2
  exit 1
fi
# Exercise the same version-preserving CLI dry-run and push in a disposable stack.
# First replay the exact already-deployed baseline; then exercise the upgrade separately.
for migration in "$repo_dir"/supabase/migrations/*.sql; do
  case "$(basename "$migration")" in
    20261209172929_consolidate_inventory_read_policies.sql|20261211054459_require_live_totp_session.sql|20261212004156_exclude_notification_actor.sql|20261212061933_role_workflows.sql) continue ;;
  esac
  cp "$migration" "$work/supabase/migrations/"
done
if ! (cd "$work" && supabase db push --local --dry-run >plan.log 2>&1); then
  echo 'Disposable migration dry run failed.' >&2
  exit 1
fi
node --input-type=module - "$repo_dir" "$work/plan.log" <<'JS'
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {join} from "node:path";
const {assertPlan,migrationFiles,migrationFingerprint}=await import(pathToFileURL(join(process.argv[2],"scripts/staging-rollout.mjs")));
const {assertInventorySource,INVENTORY_UPGRADE_FILE}=await import(pathToFileURL(join(process.argv[2],"scripts/inventory-policy-upgrade.mjs")));
const { sessionSourceFiles,sessionBaselineFiles}=await import(pathToFileURL(join(process.argv[2],"scripts/session-revocation-upgrade.mjs")));
const files=sessionBaselineFiles(sessionSourceFiles(migrationFiles()));assertInventorySource(files,migrationFingerprint(files.slice(0,-1)));
assertPlan(readFileSync(process.argv[3],"utf8"),files.filter(f=>f!==INVENTORY_UPGRADE_FILE));
console.log("PASS CLI dry-run filenames and ordering.");
JS
if ! (cd "$work" && supabase db push --local --yes >push.log 2>&1); then
  echo 'Disposable migration push failed.' >&2
  exit 1
fi
(cd "$work" && supabase status -o json >status.json 2>status.log)
node "$repo_dir/scripts/test-inventory-upgrade-local.mjs" "$work" "$work/status.json"
# Check exact recorded versions using only the isolated CLI database endpoint.
node --input-type=module - "$repo_dir" "$work/status.json" <<'JS'
import {readFileSync} from "node:fs";
import {spawnSync} from "node:child_process";
import {pathToFileURL} from "node:url";
import {join} from "node:path";
const output=JSON.parse(readFileSync(process.argv[3],"utf8"));
const url=new URL((output.env??output).DB_URL);
if (!["postgresql:","postgres:"].includes(url.protocol)||!["127.0.0.1","localhost"].includes(url.hostname)||url.port!=="54322"||url.pathname!=="/postgres"||url.search||url.hash) throw new Error("Unexpected disposable database endpoint");
const env=Object.fromEntries(Object.entries(process.env).filter(([name])=>!/^PG/i.test(name)));
const r=spawnSync("psql",["-X","-w","-qAt","-v","ON_ERROR_STOP=1","--dbname",url.href,"-c","select coalesce(json_agg(version order by version),'[]'::json) from supabase_migrations.schema_migrations"],{encoding:"utf8",env,timeout:30000});
if(r.status!==0||r.error)throw new Error("Disposable migration ledger query failed");
const {compareHistory,readMigrationVersions}=await import(pathToFileURL(join(process.argv[2],"scripts/check-migration-history.mjs")));
const {assertSessionLedger}=await import(pathToFileURL(join(process.argv[2],"scripts/session-revocation-upgrade.mjs")));
assertSessionLedger(JSON.parse(r.stdout),"before");
if(compareHistory(readMigrationVersions().slice(0,-3),JSON.parse(r.stdout)).status!=="matched")throw new Error("Disposable migration ledger differs from reviewed pre-upgrade source");
console.log("PASS CLI push preserved every reviewed pre-upgrade migration version.");
JS
case "${1:-api}" in
  api) node "$repo_dir/scripts/test-multi-account.mjs" "$work/status.json" ;;
  browser)
    node --input-type=module - "$repo_dir" "$work/status.json" <<'JS'
import {pathToFileURL} from "node:url";
import {join} from "node:path";
const {rehearseSessionRevocationUpgrade}=await import(pathToFileURL(join(process.argv[2],"scripts/test-session-revocation-upgrade-local.mjs")));
rehearseSessionRevocationUpgrade(process.argv[3],"empty");
JS
    node "$repo_dir/tests/playwright/two-account.mjs" "$work/status.json" ;;
  *) echo 'Invalid disposable test suite.' >&2; exit 1 ;;
esac
