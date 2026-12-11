#!/usr/bin/env bash
set -euo pipefail

# Connect only to an empty disposable test DB. Never use a Supabase project URL.
: "${AVAILAROOM_TEST_DATABASE_URL:?Set a disposable PostgreSQL URL for database availaroom_auth_test}"
repo_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
node "$repo_dir/scripts/assert-disposable-db.mjs"
node --test "$repo_dir/scripts/check-migration-history.test.mjs"

safe_target=$(psql -X "$AVAILAROOM_TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -Atc \
  "select current_database() = 'availaroom_auth_test' and not exists (select 1 from pg_namespace where nspname = 'auth');")
if [[ "$safe_target" != t ]]; then
  echo 'Refusing to bootstrap: requires an empty disposable database named availaroom_auth_test.' >&2
  exit 1
fi

psql -X "$AVAILAROOM_TEST_DATABASE_URL" -v ON_ERROR_STOP=1 \
  -f "$repo_dir/supabase/tests/bootstrap.sql"
for migration in "$repo_dir"/supabase/migrations/*.sql; do
  if [[ "$(basename "$migration")" == "20261209172929_consolidate_inventory_read_policies.sql" ]]; then
    echo 'Verify inventory scope on the original baseline before consolidation'
    psql -X "$AVAILAROOM_TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f "$repo_dir/supabase/tests/inventory_read_scope.sql"
  fi
  psql -X "$AVAILAROOM_TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f "$migration"
done
psql -X "$AVAILAROOM_TEST_DATABASE_URL" -v ON_ERROR_STOP=1 \
  -f "$repo_dir/supabase/tests/security.sql"
psql -X "$AVAILAROOM_TEST_DATABASE_URL" -v ON_ERROR_STOP=1 \
  -f "$repo_dir/supabase/tests/session_revocation.sql"

# Operational TOTP policies are now recorded in the live operations migration.
psql -X "$AVAILAROOM_TEST_DATABASE_URL" -v ON_ERROR_STOP=1 \
  -f "$repo_dir/supabase/tests/reservations.sql"
psql -X "$AVAILAROOM_TEST_DATABASE_URL" -v ON_ERROR_STOP=1 \
  -f "$repo_dir/supabase/tests/live_room_operations.sql"
psql -X "$AVAILAROOM_TEST_DATABASE_URL" -v ON_ERROR_STOP=1 \
  -f "$repo_dir/supabase/tests/operations_snapshot_scale.sql"
psql -X "$AVAILAROOM_TEST_DATABASE_URL" -v ON_ERROR_STOP=1 \
  -f "$repo_dir/supabase/tests/inventory_lifecycle.sql"
psql -X "$AVAILAROOM_TEST_DATABASE_URL" -v ON_ERROR_STOP=1 \
  -f "$repo_dir/supabase/tests/inventory_read_scope.sql"
psql -X "$AVAILAROOM_TEST_DATABASE_URL" -v ON_ERROR_STOP=1 \
  -f "$repo_dir/supabase/tests/campus_map.sql"
psql -X "$AVAILAROOM_TEST_DATABASE_URL" -v ON_ERROR_STOP=1 \
  -f "$repo_dir/supabase/tests/academic_schedules.sql"
psql -X "$AVAILAROOM_TEST_DATABASE_URL" -v ON_ERROR_STOP=1 \
  -f "$repo_dir/supabase/tests/room_relocation.sql"
psql -X "$AVAILAROOM_TEST_DATABASE_URL" -v ON_ERROR_STOP=1 \
  -f "$repo_dir/supabase/tests/notifications.sql"
psql -X "$AVAILAROOM_TEST_DATABASE_URL" -v ON_ERROR_STOP=1 \
  -f "$repo_dir/supabase/tests/admin_reports.sql"
bash "$repo_dir/scripts/test-database-concurrency.sh"
