# Multi-account integration tests

This is an additional release gate, not authorization to deploy. Existing
PostgreSQL synthetic-claim tests and browser fixture tests remain required.
The new runner uses a fresh, temporary local Supabase stack and actual
Auth-issued tokens, PostgREST and Realtime WebSockets. No hosted credentials,
real student data, OAuth providers, or production changes are needed.

## Run

Install Node.js 22, locked pnpm dependencies, Docker, PostgreSQL client (psql) and Supabase CLI 2.108.0.
Ensure default local Supabase ports are free. Run only on a machine where a
new disposable stack is authorized:

```sh
pnpm install --frozen-lockfile
AVAILAROOM_DISPOSABLE_E2E=1 bash scripts/run-multi-account-e2e.sh
```

The runner creates a unique temporary project, copies source migrations,
enables TOTP, starts local services, checks the CLI dry-run plan, pushes the source migrations and verifies exact ledger versions, reads CLI status privately and removes
only its own stack and volumes on exit. It refuses non-loopback targets,
nonempty fixture projects and missing opt-in. Do not forward a hosted
project into the local port. A service key is used only for empty-state
checks, fictional account/membership setup, representative-volume fixtures and trusted membership lifecycle testing. Operational clients
use isolated in-memory sessions and the public key. Never commit CLI output.

## Assertions

- Seven identities: two students, instructor, Security, admin, pending and
  suspended. Password sign-in, real TOTP, AAL2, denial at AAL1 or without
  active membership; role metadata cannot assign authorization.
- Same-role owner privacy, direct cross-owner reads, rejected unauthorized
  writes, redacted Security queue, idempotent submission.
- Concurrent overlapping approval: one wins, one receives SQLSTATE 23P01;
  stale decisions fail and active accounts see the authoritative interval.
- Realtime invalidation, physical vacancy distinct from availability,
  stale-condition rejection, safety flag and admin clearance; reconnect
  recovers missed changes from the server snapshot.
- Targeted announcement, independent same-role receipts, withdrawal,
  logout without losing another account's session.
- Representative-volume load: 200 rooms, 2,000 additional pending requests,
  five concurrent real sessions, 50 measured snapshots; check scoped IDs,
  redacted tasks, response size and a broad smoke latency limit. See
  [performance methodology](PERFORMANCE.md).
- Trusted suspension of an already authenticated AAL2 account blocks its
  operational snapshot and direct reservation reads without token replacement;
  self-reactivation is denied, and trusted restoration restores scoped access.
- Two independent sessions on one identity do not share TOTP assurance. Local
  logout revokes the first refresh token while the second session can refresh
  and remains AAL1. This does not assert immediate revocation of previously
  issued access JWTs; they can remain valid until expiry.

The browser suite independently checks dashboards with fictional UI
fixtures. This integration suite exercises real local APIs, not real browser
login interactions. Neither proves hosted configuration, OAuth callbacks,
passkeys, physical authenticator device use, hosted reconnect, performance
or campus acceptance. Run the staging acceptance matrix in RELEASE_READINESS.md
against a separately authorized environment before release. Record actual
CI status and candidate SHA; never infer success from test code alone.
