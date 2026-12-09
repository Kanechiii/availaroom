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
cp "$repo_dir"/supabase/migrations/*.sql "$work/supabase/migrations/"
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
(cd "$work" && supabase status -o json >status.json 2>status.log)
node "$repo_dir/scripts/test-multi-account.mjs" "$work/status.json"
