# Staging deployment gate

**Status: isolated staging provisioned and 12-version migration rollout verified on 2026-12-10. Frontend hosting and acceptance remain pending.** Green CI is not hosted acceptance. Keep the existing hosted database unchanged.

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
Use the manually dispatched [Staging migration rollout](../.github/workflows/staging-migration-rollout.yml)
workflow on main, after all checks pass on the selected commit. Configure the
GitHub environment named staging with required reviewer protection and a
main-only deployment branch policy. Store the two independently verified
project refs as environment variables AVAILAROOM_STAGING_PROJECT_REF and
AVAILAROOM_EXISTING_PROJECT_REF. In that environment's secrets, set
AVAILAROOM_STAGING_DB_URL to the staging project's direct or session pooler
connection string copied from Connect (port 5432, URL-encoded password).
Set AVAILAROOM_STAGING_DB_CA to the downloaded staging database CA certificate
in PEM format. Do not paste credentials into chat, source, PRs or dispatch inputs.
Use a staging-only credential; no production credential is needed.

Run the workflow in plan mode with the exact approved main SHA. Review the
ordered filenames and source digest. Then run apply mode for the same SHA
only after the environment's approval gate. The pinned CLI 2.108.0 uses an
isolated checkout and explicit database URL, checks TLS with verify-full,
requires an empty application schema, Auth users and ledger, compares the
dry-run list, rechecks the preflight, pushes migrations without seeds,
and verifies exact recorded versions plus initial catalog assertions.
It never links a project, repairs a ledger, or resets a database. Plan mode
can initialize empty CLI history infrastructure but does not apply migration
entries or application objects. This initial rollout intentionally refuses
partial or previously migrated databases; investigate failures before
retrying. Local execution is also possible with Node 22, psql and the pinned
CLI, the same four environment settings, and
`node scripts/staging-rollout.mjs plan`. For authorized apply, set
AVAILAROOM_STAGING_APPLY=approved and use apply instead of plan.
Keep the local credentials outside Git and review the same commit and plan.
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

### Specific inventory-policy upgrade after the initial staging rollout

The initial staging gate still refuses a nonempty ledger. Once the initial
11-version rollout is verified, this one pre-acceptance update can be
dispatched with scope `inventory-policy-upgrade`, mode `plan`, and the
exact reviewed main SHA. The original source digest and 11 versions must
match the approved baseline; only `20261209172929_consolidate_inventory_read_policies.sql`
may be pending. It requires empty campus/application records and no Auth
users, matches the existing inventory policy expressions and restrictive
TOTP/INSERT policies, and checks protected grants. Do not use this narrow
scope after creating acceptance accounts or seeding records. No reset,
history repair or remote fixtures are permitted. Review the new source
digest and single pending filename, then separately authorize `apply`
with the identical scope and SHA. Verify the 12-version ledger and policy
catalog, advisor results and real-session acceptance. The local disposable
runner rehearses the same baseline-to-one-pending CLI upgrade.

This change consolidates the existing permissive SELECT predicates using
their original OR semantics. Verified administrators retain inactive
inventory; other verified active members see active rooms in active
buildings. Restrictive TOTP, administrator INSERT, all grants, tables and
indexes remain unchanged. Keep the six intentional private-table RLS
notices; unused indexes on an empty staging database are not grounds for
removal. Measure actual hosted performance after representative testing.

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

### Protected CI build and artifact handoff

A manually dispatched [Staging frontend package](../.github/workflows/staging-frontend-package.yml)
workflow provides a host-neutral, reviewed artifact, not automatic publication.
First approve an isolated HTTPS root origin and confirm that the selected
host can restrict access to invited testers on **every** route and asset,
including default deployment aliases. Check the hosting plan and costs;
do not use a public host or disable access control to pass a probe.

Create a separate GitHub environment named `staging-frontend`, restricted
to main and protected by required reviewers. Add environment variables
`AVAILAROOM_STAGING_PROJECT_REF`, `AVAILAROOM_EXISTING_PROJECT_REF`, and
`AVAILAROOM_STAGING_APP_URL`. Add environment secret
`AVAILAROOM_STAGING_PUBLISHABLE_KEY` containing only the modern staging
publishable key copied from that project's API Keys settings. The secret
setting masks incidental CI logs; the key is deliberately public in the
browser bundle. No database URL, password, service-role key, provider secret
or host credential belongs in this environment. Independently verify project
refs, publishable-key association, exact approved origin and migration ledger.

Dispatch from main with the exact approved SHA and the SHA-256 of the
source migrations recorded in the **successful hosted apply** log. The
validation job queries GitHub for successful push CI at that SHA. The
protected package job requires the same source migration digest, runs
the build guard, builds with pinned Node/pnpm and locked dependencies,
rejects unapproved project references, known private-credential patterns,
unexpected files and missing static assets (the staging build excludes the
known source-only public/.gitattributes file without relaxing hidden-file
rejection), and verifies a manifest of
every packaged file's size and SHA-256. The Linux runner anchors traversal
to open directory descriptors, rejects symlink/hardlink and nonregular
objects, bounds reads on the open file descriptor, and packages the exact
inspected byte snapshot rather than reopening the source path. Use a trusted
parent directory (isolated checkout or private extraction directory). These
checks do not substitute for
review of actual hosted schema or proof of API key association.

Download the approved run's uniquely named ZIP from GitHub Actions within
three days. Extract into a clean directory; it contains `site/` and
`manifest.json`. With the exact reviewed source checkout and Node 22 on Linux (or WSL on
Windows) run
`node scripts/staging-artifact.mjs verify /path/to/extracted-package <approved-sha>`.
Compare the artifact digest to trusted workflow evidence and record SHA,
migration digest, artifact ID, file manifest and host deployment ID.
This is an integrity check against the manifest, not an independent
signature or authentication of a tampered manifest. Trust only the
reviewed workflow artifact. Publish **only site/** to the approved protected
origin. Never publish the manifest, checkout, or CI logs. The artifact may
be downloadable by authenticated GitHub users with repository read access;
do not place secrets or private data in it. No automatic host API calls,
public deployment, domain purchase or recurring monitor is configured.

Verify SPA fallback on /auth/callback and /auth/callback?flow=recovery;
do not rewrite missing JS/CSS assets to HTML. Ensure HTTPS, protected
direct/default aliases, noindex, robots.txt, correct MIME types and no
source maps. Check anonymous access is blocked and an invited tester can
reach the app; preserve access protection when testing. Use immutable caching
only for hashed assets and no-cache for HTML. Verify auth URLs/provider
settings, account and browser acceptance before exposing any real data.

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
Follow [backup and disaster recovery](BACKUP_RECOVERY.md) for the separate
hosted recovery gate; never upload a hosted database dump to CI.

## CI scope

CI exercises the guard with fictional refs and a nonworking publishable
key, rejects a mismatched endpoint, builds the separate staging artifact,
and verifies noindex and endpoint isolation. Existing database, browser,
security and real local multi-account checks remain required. CodeQL still
uploads the complete security-extended analysis; CI additionally reports
SARIF rule counts and fails on any filesystem-race or staging package
finding. A successful scan upload alone is not a security acceptance result.
None of these
checks provisions or certifies a hosted staging environment.
