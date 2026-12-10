# Release readiness and migration reconciliation

This is a **release hold**, not permission to deploy. GitHub CI verifies the
source and disposable PostgreSQL fixtures; it does not establish hosted
schema compatibility or real account behavior. Keep staging separate from
the existing hosted project. Do not apply migrations, repair the migration
ledger, seed inventory, or publish the frontend merely because CI is green.

## Observed baseline (2026-12-09)

The hosted migration ledger recorded reservation foundation
(`20261209002134`) and live room operations (`20261209072942`).
The earlier repository auth foundation (`202612080001`) was not recorded;
the auth setup guide describes its manual installation. This is a ledger
gap, not proof that the schema is absent. Seven later source migrations
(hardening, inventory, map, academic schedules, relocation, notifications,
reports) were not recorded at this observation. The ledger alone cannot
prove which SQL or policies are present. Recheck it at rollout time.

The subsequent non-retryable stale-conflicts migration is also not recorded.
A read-only catalog observation confirmed that the auth tables, auth trigger,
and Realtime revision publication exist. This is not a complete schema diff.

At the original observation, no dedicated staging project existed. The
separate Singapore staging project now has all 12 migration versions, and
initial hosted catalog/advisor checks passed on 2026-12-10. Full schema parity
and hosted user acceptance remain unverified for release. Hosted security advisors reported two intentionally private RLS
tables without client policies (informational) and disabled leaked-password
protection (warning). Do not add client access to private audit tables
to silence the notices. Review the Auth warning and plan availability
with the project owner.

## Offline, fail-closed ledger check

From the exact release-candidate checkout, collect only the migration
version strings from the **intended** project's migration history.
Use the trusted project dashboard or a read-only query of the migration
ledger by an authorized operator. Verify the environment identity,
record the observation time privately, and do not commit the export.
For example, the following fictional shape illustrates the JSON format:

```json
["202612080001", "20261209002134"]
```

Save it outside the repository, then run:

```sh
node scripts/check-migration-history.mjs /path/to/history.json
node --test scripts/check-migration-history.test.mjs
```

The checker opens only local files and never connects to Supabase. It
recognizes the existing 12-digit legacy version as well as 14-digit
versions. A nonzero status blocks the ledger gate:

- Exit 0: exact version match only; the schema and release are **not**
  certified.
- Exit 1: later versions pending, earlier recorded-history gaps, or
  unknown remote versions.
- Exit 2: invalid input, duplicate versions, missing files, or invalid
  source migration names.

A blank but explicitly exported new-project ledger (`[]`) is pending,
not current. Never substitute an empty export for an inaccessible project.
The checker cannot authenticate the export, validate SQL contents, detect
manual schema drift, confirm the project identity, or approve a deployment.

## Required order of work

1. Keep the current hosted project unchanged. Verify the candidate commit
   and its actual CI jobs. Review all source SQL, grants, RLS and functions.
2. Follow the [staging rollout runbook](STAGING_DEPLOYMENT.md). Provision a new dedicated staging project with approved access and
   fictional records only. Configure the pinned toolchain, public browser
   values, provider redirects, TOTP, and SMTP following
   [Auth setup](SUPABASE_AUTH_SETUP.md). Do not reuse production credentials.
3. Inspect the existing hosted schema and migration ledger separately;
   compare the manually applied auth objects, grants, policies, triggers,
   and functions to source. Document differences. Do not blindly replay
   the legacy migration or mark it applied. Any repair needs an authorized,
   reviewed reconciliation after a verified backup.
4. Replay all migrations on clean staging using the reviewed Supabase
   migration workflow. Verify migration versions and actual schema,
   generated TypeScript types, RLS, function grants, exposed schemas,
   Realtime publication and security/performance advisors. Never use
   disposable database fixtures on staging or production.
5. Prepare the protected staging frontend package and publish only its verified
   site directory to an approved access-controlled HTTPS host; follow the
   [staging handoff runbook](STAGING_DEPLOYMENT.md#protected-ci-build-and-artifact-handoff).
   Run the live acceptance matrix below on staging with independent
   fictional accounts and actual sessions. Collect sanitized evidence,
   exact commit, environment, UTC/PHT time and pass/fail results.
6. Confirm campus policy and authoritative inventory before importing
   data. Review notification and audit retention, booking limits,
   observation freshness, relocation policy, report definitions, image
   permission and user access/approval procedures.
7. Obtain documented release authorization, confirm a tested backup and
   restoration path, plan compatible schema/frontend order, monitoring,
   and rollback/forward-fix procedures. Never assume reverting frontend
   code rolls back database changes. Stop on failed checks or uncertain
   schema state. No production migration or release is authorized here.

## Hosted integration stabilization gate

Follow [Hosted acceptance and stabilization](HOSTED_ACCEPTANCE.md) for the
ordered operator scenarios, minimum fictional role coverage, evidence format
and stop conditions. The protected staging frontend has been deployed, and
initial hosted identities and TOTP enrollments exist. These observations are
not acceptance results. Keep the release hold until critical hosted scenarios
pass on the exact reviewed build; repeat affected scenarios after fixes.
Do not use disposable fixtures, real campus records or production credentials
on hosted staging. A new visual refinement phase is not authorization to
publish or weaken access controls.

## Staging acceptance matrix (unverified until exercised)

| Test | Required result |
| --- | --- |
| Hosted Auth configuration preflight | Exact staging origin and callbacks, security/session/provider settings and passkey RP; manual read-only Management API check per [Auth setup](SUPABASE_AUTH_SETUP.md) |
| Email/password, Google, Microsoft, recovery and passkey | Real configured sign-in/callback and safe errors; no role from client input |
| TOTP and membership | Enrolled AAL2 session; pending/suspended and AAL1 denied operational data; suspension of an active session immediately blocks operational requests |
| Independent student/instructor/admin/security accounts | Own and scoped data only; direct cross-role writes denied |
| Reservations and competing approvals | Overlap rejected, retry idempotency, stale version blocked |
| Physical room condition and early release | Correct authorization; vacancy distinct from scheduled availability |
| Inventory and verified map | Version checks, no fabricated rooms or map anchors |
| Academic schedule and relocation | Atomic series, instructor conflicts, Security confirmation and retained booking history |
| Notifications and reports | Private reads, role targeting, expiry, safe aggregate totals/export |
| Session lifecycle | Separate same-account sessions require independent TOTP; local logout revokes that refresh token without revoking other sessions; verify expired/revoked refresh handling and document access JWT lifetime |
| Realtime and connectivity | Real multi-account updates, reconnection/polling, stale/offline write gating, logout cleanup |
| Inventory policy optimization | Exact role/assurance visibility before and after consolidated policies; one versioned staging upgrade and refreshed advisors |
| Capacity and reliability | Representative hosted load, revision contention and snapshot latency; bounded error behavior; review [performance methodology](PERFORMANCE.md) and the latest disposable measurements |
| Responsive and accessibility | Desktop, tablet, phone, keyboard, contrast, reduced motion, real-device review; skip link, accessible account disclosure, modal focus isolation and restoration, photo upload keyboard access |
| Release recovery | Tested restoration/forward-fix, monitored health, approved change window; follow [operational monitoring](OPERATIONS_MONITORING.md) and [backup/recovery](BACKUP_RECOVERY.md). Disposable logical restore is not managed-service recovery acceptance. |

Refer to [Supabase environment management](https://supabase.com/docs/guides/deployment/managing-environments)
and [password security](https://supabase.com/docs/guides/auth/password-security).
No real-provider, hosted Realtime, performance, or campus acceptance
results are asserted by this checklist.
