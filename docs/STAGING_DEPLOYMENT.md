# Staging deployment gate

**Status: preparation only.** No hosted project is provisioned, linked, migrated,
seeded or deployed by this change. Green CI is not hosted acceptance.

## 1. Approve an isolated environment

Use a new dedicated Supabase project named `availaroom-staging` in the
owner-approved organization and region (Singapore is a proposed region,
not a data-residency determination). Confirm any billing before creation.
Never reuse the existing hosted AvailaRoom project or another application's
database. Record both references and the distinct HTTPS staging origin in
the operator's private environment record. Require authenticated hosting
access for invited testers; noindex is not access control. Use fictional
accounts and inventory only. Confirm provider tenant/domain permissions and
use separate Google/Microsoft clients and SMTP settings.

## 2. Replay and verify migrations

Only an authorized operator may run the hosted rollout. Require the exact
candidate SHA and its successful CI, a new healthy project, an empty
application schema and an explicitly exported empty ledger. Check the
target project reference in the dashboard immediately before connecting.
Use the reviewed Supabase CLI workflow with pinned CLI 2.108.0. In an
isolated checkout, initialize the CLI configuration if missing and inspect
the installed CLI's help for link, migration list and db push flags. Link
**only** to the approved staging project; check the linked ref, remote
migration list and schema. Review `supabase db push --linked --dry-run`
before approving an actual migration push. The dry run must list precisely
the expected repository migrations, including the legacy auth foundation.
Do not run seed or test fixtures, reset a remote database, repair migration
history, or push to the existing hosted project. Keep CLI credentials and
temporary link state outside version control.

After the authorized push, export versions only to a local JSON file and
run `node scripts/check-migration-history.mjs /path/to/staging-history.json`.
Require an exact match. Verify actual objects against source: table
columns/constraints, RLS, function signatures and grants, private schema
not exposed, revision publication, auth trigger, generated TypeScript
types, and security/performance advisors. Document any differences; a
ledger match alone does not establish compatibility. Do not resolve private
audit-table notices by granting clients access. Confirm leaked-password
protection and the plan's available security controls.

The current hosted project is a separate reconciliation exercise: its
legacy auth objects are present despite the absent foundation ledger entry,
and subsequent migrations are pending. Do not automatically replay,
repair, or infer complete schema parity. Require a reviewed reconciliation
and verified backup before any future rollout there.

## 3. Build the isolated frontend

Use Node 22 and pnpm 10.34.3 with the locked dependencies. From a clean
checkout, set the following variables privately in the shell or an ignored
local environment file (values are schematic, not working credentials):

```dotenv
AVAILAROOM_EXISTING_PROJECT_REF=<verified existing hosted ref>
AVAILAROOM_STAGING_PROJECT_REF=<verified new staging ref>
AVAILAROOM_STAGING_APP_URL=https://<approved-staging-domain>/
VITE_SUPABASE_URL=https://<verified new staging ref>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<staging publishable key>
VITE_APP_URL=https://<approved-staging-domain>/
```

Run `pnpm install --frozen-lockfile` then `pnpm run build:staging`.
The staging mode rejects missing/equal project refs, a mismatched Supabase
URL, non-HTTPS or nonmatching app URL, placeholders and private key families,
extra VITE settings, and a Figma deployment base. It emits a separate
ignored `dist-staging/` directory with noindex metadata and robots.txt.
Only the three public VITE values are intended for bundling. This is a
build-time guard, not proof that the refs are correctly classified or that
the publishable key belongs to staging. Verify both against the dashboard;
never use a real key for CI fixtures. No actual hosting provider or
deployment URL is selected here.

Publish only the reviewed staging output to the approved HTTPS
root-path host, behind an access gate. Configure the SPA fallback so direct
`/auth/callback` and recovery URLs return index.html. Confirm OAuth callback
and recovery allowlists in the intended Supabase project (see
[Auth setup](SUPABASE_AUTH_SETUP.md)). Confirm TOTP, SMTP and provider
settings using the real staging origin; do not copy production secrets.
Use the correct HTTPS origin for WebAuthn/passkeys.

## 4. Acceptance, evidence and rollback

Run the entire [release acceptance matrix](RELEASE_READINESS.md#staging-acceptance-matrix-unverified-until-exercised)
with invited fictional accounts on actual browsers. Record environment
identity, candidate SHA, time, outcome and sanitized evidence. Require
direct callback routing, account isolation, competing approvals, stale
HTTP 409 handling, Realtime reconnect, report and notification privacy,
responsiveness and accessibility. Never run the disposable local runner
or SQL fixtures against a hosted project. Keep staging logs free of tokens,
passwords, authenticator secrets and private student data.

On failure, halt rollout; keep staging access restricted. For frontend-only
regressions restore the last verified staging artifact only when its schema
contract remains compatible. For migration failures inspect the transaction
and ledger before deciding on an authorized forward fix or staging restore.
Never assume a frontend rollback undoes a database migration. Record the
incident and re-run the full checks after a repair. Production remains on
hold until acceptance, backup/restore rehearsal and release authorization.

## CI scope

CI exercises the guard with fictional refs and a nonworking publishable
key, rejects a mismatched endpoint, builds the separate staging artifact,
and verifies noindex and endpoint isolation. Existing database, browser,
security and real local multi-account checks remain required. None of these
checks provisions or certifies a hosted staging environment.
