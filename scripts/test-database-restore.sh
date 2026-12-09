#!/usr/bin/env bash
# TEST ONLY: the PostgreSQL 17 service created by the disposable CI job.
# No remote URI, hosted credentials, destructive source operations or artifacts.
set -euo pipefail
umask 077
[[ "$(printenv AVAILAROOM_DISPOSABLE_RESTORE || true)" == 1 ]] || { echo 'Disposable restore opt-in required.' >&2; exit 1; }
container="${AVAILAROOM_RESTORE_CONTAINER_ID:-}"
[[ "$container" =~ ^[a-f0-9]{64}$ ]] || { echo 'Require the exact disposable PostgreSQL service container ID.' >&2; exit 1; }
[[ "$(docker inspect --type container --format '{{.Config.Image}}' "$container")" == postgres:17 ]] || { echo 'Require the disposable postgres:17 service image.' >&2; exit 1; }
repo_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
work=$(mktemp -d)
source_db=availaroom_auth_test
target_db=availaroom_restore_test
created=0
stage=preflight
# Use the matching client tools INSIDE the explicit local service container.
# Unset ambient connection overrides and pin the socket, database and role.
db() {
  local name="$1"; shift
  docker exec -i "$container" env -i PATH=/usr/local/bin:/usr/bin:/bin HOME=/tmp \
    psql -X -w -qAt -h /var/run/postgresql -p 5432 -U postgres -d "$name" -v ON_ERROR_STOP=1 "$@"
}
cleanup() {
  rc=$?
  trap - EXIT
  if [[ "$created" == 1 ]]; then
    if ! db "$source_db" -c "drop database availaroom_restore_test" >"$work/cleanup.log" 2>&1; then
      echo 'Disposable restored database cleanup failed; inspect the CI service.' >&2
      rc=1
    fi
  fi
  rm -rf -- "$work"
  if [[ "$rc" != 0 ]]; then echo "FAIL backup restore rehearsal at $stage (private fixture output discarded)." >&2; fi
  exit "$rc"
}
trap cleanup EXIT
# A populated synthetic Auth schema and committed concurrency fixture must
# exist. Refuse unknown databases and any existing destination.
[[ "$(db "$source_db" -c "select current_database()='availaroom_auth_test' and current_user='postgres' and current_setting('server_version_num')::int/10000=17 and not exists(select 1 from pg_database where datname='availaroom_restore_test')" 2>"$work/error.log")" == t ]]
[[ "$(db "$source_db" -c "select to_regclass('auth.users') is not null and to_regclass('public.operations_revision') is not null and to_regclass('private.notification_receipts') is not null" 2>"$work/error.log")" == t ]]
[[ "$(db "$source_db" -c "select (select count(*) from auth.users)>=5 and not exists(select 1 from auth.users where email is null or email not like '%@example.invalid') and exists(select 1 from public.buildings where code='RACE' and campus_name='Test campus') and exists(select 1 from private.notification_receipts where notification_id='50000000-0000-4000-8000-000000000001')" 2>"$work/error.log")" == t ]]
stage=source-fingerprint
fingerprint() { db "$1" <"$repo_dir/supabase/tests/restore_fingerprint.sql" >"$2" 2>"$work/error.log"; }
fingerprint "$source_db" "$work/source.txt"
[[ -s "$work/source.txt" ]]
stage=backup
start=$SECONDS
docker exec "$container" env -i PATH=/usr/local/bin:/usr/bin:/bin HOME=/tmp \
  pg_dump -w -h /var/run/postgresql -p 5432 -U postgres -d "$source_db" --format=custom >"$work/fixture.dump" 2>"$work/dump.log"
[[ -s "$work/fixture.dump" ]]
bytes=$(wc -c <"$work/fixture.dump")
sha=$(sha256sum "$work/fixture.dump" | cut -d ' ' -f1)
echo "PASS disposable logical archive bytes=$bytes duration_seconds=$((SECONDS-start)) sha256=$sha"
stage=restore
db "$source_db" -c "create database availaroom_restore_test template template0" >"$work/create.log" 2>&1
created=1
[[ "$(db "$target_db" -c "select current_database()='availaroom_restore_test' and not exists(select 1 from pg_namespace where nspname in ('auth','private'))")" == t ]]
start=$SECONDS
# Restore schema, data, ownership, ACLs and sequences. The same disposable
# cluster supplies the fixture roles; this is NOT a managed Supabase restore.
docker exec -i "$container" env -i PATH=/usr/local/bin:/usr/bin:/bin HOME=/tmp \
  pg_restore -w -h /var/run/postgresql -p 5432 -U postgres -d "$target_db" --exit-on-error --single-transaction <"$work/fixture.dump" >"$work/restore.log" 2>&1
echo "PASS separate empty database restored duration_seconds=$((SECONDS-start))"
stage=compare
fingerprint "$target_db" "$work/target.txt"
if ! cmp -s "$work/source.txt" "$work/target.txt"; then
  # Synthetic fixture only: print object categories and differing field numbers,
  # never a data digest, record value, function body, ACL or raw SQL output.
  node --input-type=module - "$work/source.txt" "$work/target.txt" <<'JS'
import {readFileSync} from "node:fs";
const keyLengths={schema:2,relation:3,column:5,constraint:4,index:4,policy:4,function:4,trigger:4,publication:4,extension:2};
const read=path=>new Map(readFileSync(path,"utf8").trim().split("\n").map(line=>{
  const fields=JSON.parse(line);
  const key=JSON.stringify(fields.slice(0,keyLengths[fields[0]]??1));
  return [key,fields];
}));
const a=read(process.argv[2]),b=read(process.argv[3]);
for(const key of new Set([...a.keys(),...b.keys()])){
  const x=a.get(key),y=b.get(key);
  if(!x||!y){console.log("MISMATCH fixture object "+key+" "+(!x?"unexpected":"missing"));continue;}
  const indices=Array.from({length:Math.max(x.length,y.length)},(_,i)=>i).filter(i=>JSON.stringify(x[i])!==JSON.stringify(y[i]));
  if(indices.length)console.log("MISMATCH fixture object "+key+" fields="+indices.join(","));
}
JS
  exit 1
fi
echo 'PASS restored table contents, sequence state and security catalog fingerprints match'
stage=acl-negative-control
# Prove normalization still detects an additional privilege. Change only the
# isolated synthetic target, inside a transaction that is always rolled back.
{
  printf '%s\n' 'begin;' 'grant select on private.notifications to authenticated;'
  cat "$repo_dir/supabase/tests/restore_fingerprint.sql"
  printf '%s\n' 'rollback;'
} | db "$target_db" >"$work/acl-control.txt" 2>"$work/error.log"
if cmp -s "$work/target.txt" "$work/acl-control.txt"; then
  echo 'FAIL fingerprint ignored an actual extra private-table privilege.' >&2
  exit 1
fi
fingerprint "$target_db" "$work/target-after-control.txt"
cmp -s "$work/target.txt" "$work/target-after-control.txt"
echo 'PASS ACL normalization detects an actual grant change; control rolled back'
stage=restored-behavior
db "$target_db" <"$repo_dir/supabase/tests/restore_assertions.sql" >"$work/assertions.log" 2>&1
echo 'PASS restored authorization, overlap, stale condition, notification receipt and new-write assertions'
stage=source-unchanged
fingerprint "$source_db" "$work/source-after.txt"
cmp -s "$work/source.txt" "$work/source-after.txt"
echo 'PASS source fixture unchanged by backup and target recovery'
stage=complete
echo 'PASS disposable backup and disaster recovery rehearsal; no hosted database was contacted'
