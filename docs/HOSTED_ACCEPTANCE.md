# Hosted integration and stabilization — Phase 3

This runbook is a release gate, not a deployment or data-change authorization.
Use the existing access-controlled AvailaRoom staging website and isolated
Supabase staging project only. Never run the disposable integration runner,
test-database script, migration reset or bulk seed against a hosted project.

## Evidence baseline, 2026-12-10

Read-only audit of the staging project and main commit
`e44472206c8da9fb4959c5f40f5850b18a191fbf`:

- All 12 source migration versions are recorded; no application table lacks
  RLS, and anonymous execution of public/private application functions is
  absent. Ledger and these catalog checks do not prove complete schema parity.
- Two confirmed Auth users, two active student memberships, two Google
  identities, one Microsoft identity and two verified TOTP factors. An
  identity record is not proof of the entire sign-in or callback flow. No
  stored sessions were observed at the time of the query; no claim about
  revocation or browser state follows.
- No buildings, rooms or reservations; no active instructor, security or
  administrator membership. This blocks meaningful hosted operational tests.
- Six informational private-table RLS notices are intentional. One warning:
  disabled leaked-password protection. Review plan availability and an
  explicit policy/compensating control with the owner; do not expose private
  tables to eliminate informational notices. Unused-index observations on
  empty operational data do not justify dropping indexes.
- Earlier Auth logs contained project-wide recovery email throttling.
  The operator subsequently reported Forgot Password working. Full recovery
  (email delivery, PKCE callback, existing MFA, password change, sign-out,
  subsequent sign-in and old-password rejection) still needs recorded evidence.
- Main pre-release CI run [48483520537](https://github.com/Kanechiii/availaroom/actions/runs/48483520537)
  passed all seven jobs. Prior PR multi-account integration run
  [48480787087](https://github.com/Kanechiii/availaroom/actions/runs/48480787087)
  passed in disposable infrastructure. Neither validates hosted accounts.

## Preparation — block until the prerequisites are available

1. Use the permanent staging origin after Vercel Authentication. Verify an
   unauthenticated request cannot retrieve application content or assets,
   including deployment aliases. Confirm any temporary automation bypass
   credential has been removed or is separately authorized and controlled.
2. Record the actual deployed build SHA and its package digest privately.
   The source main SHA may differ from the deployed build. Review the
   current CI jobs and stage a new reviewed package for any runtime fix.
3. Run the read-only Auth preflight in SUPABASE_AUTH_SETUP.md with a temporary
   appropriately scoped credential on a trusted machine. On supported
   Windows Node releases, `node --use-system-ca scripts/check-staging-auth.mjs`
   uses system CA trust; never disable certificate verification. Revoke the
   temporary token when finished. Record only result labels; confirm signup,
   institutional tenant, Google testing audience, sender and security policy.
4. With operator authorization, provision dedicated fictional identities:
   two students, one instructor, one security, one admin, one pending
   (no membership) and one suspended. Use independent browser profiles
   and separate authenticators. Do not reassign existing active accounts
   to privileged roles merely to avoid setting up test identities. Never
   commit passwords, MFA secrets, session state, callback codes or user IDs.
5. Using the intended admin UI and authorized synthetic inputs only, create
   two fictional buildings and rooms sufficient to exercise scheduling,
   inventory lifecycle, relocation, room conditions and overlapping requests.
   Record only fixture labels and expected outcomes. Do not invent verified
   campus coordinates, import real records, grant extra database access or
   bypass the existing membership and TOTP checks.

## Operator-run hosted role boundary smoke test

Use a dedicated password-based staging fixture that already has exactly
one verified TOTP factor. Test the expected role (student, instructor,
security, admin, pending or suspended); do not use a real personal account
or change an existing person's permissions for this test. This script signs
in, checks AAL1 denial and the membership boundary, prompts for the current
TOTP code, checks AAL2 and the role-specific snapshot/report boundary, and
signs out only its own session. It never enrolls or removes factors, sends
mail, creates accounts or writes operational data. It uses the pinned
Supabase SDK and staging publishable key; no management, service-role or
secret key. A fixed origin/path/method guard refuses redirects and
unrelated requests. The shared assertions are exercised against seven
real disposable accounts in CI; CI does not contact hosted staging.

From a reviewed local checkout with locked dependencies installed, use
PowerShell (Node 24 supports system CA trust; use normal Node 22 TLS
trust when available). Set the intended role explicitly:

```powershell
$expected = "student"
$env:AVAILAROOM_HOSTED_ROLE_CHECK = "1"
$env:AVAILAROOM_STAGING_PUBLISHABLE_KEY = Read-Host "Staging publishable key"
$env:AVAILAROOM_TEST_EMAIL = Read-Host "Dedicated staging test email"
$password = Read-Host "Dedicated staging test password" -AsSecureString
try {
  $env:AVAILAROOM_TEST_PASSWORD = [System.Net.NetworkCredential]::new("", $password).Password
  node --use-system-ca scripts/check-hosted-role.mjs $expected
} finally {
  Remove-Item Env:AVAILAROOM_TEST_PASSWORD,Env:AVAILAROOM_TEST_EMAIL,Env:AVAILAROOM_STAGING_PUBLISHABLE_KEY,Env:AVAILAROOM_HOSTED_ROLE_CHECK -ErrorAction SilentlyContinue
  Remove-Variable password -ErrorAction SilentlyContinue
}
```

Enter the authenticator code only at the local hidden-input prompt. Use
the verified staging publishable key, never a secret. Do not record the
terminal session or share credentials. Repeat separately for each
authorized fixture. Stop on BLOCKED and inspect sanitized output; no
automatic retries. For pending/suspended TOTP fixtures, a trusted operator
must first enroll through the approved active-account workflow, then remove
or suspend membership as appropriate, before this check. Never bypass
TOTP enrollment or edit Auth internals. A failed local sign-out requires
operator follow-up; a cleared local session does not prove previously issued
access JWTs are revoked. Empty inventory is sufficient for basic admission
checks, but cannot demonstrate cross-owner row filtering or operations
behavior on nonempty records. The script is only partial evidence for
A04/A08; browser workflows, separate identity comparisons, negative writes,
reservation conflicts and hosted Realtime remain mandatory.

## Two-account browser exploration

When only two owner-authorized staging test identities are available, one
may remain a student while the other is temporarily rotated through admin,
security, instructor and student. Sign out before each planned privileged
role change, verify the exact UID and current membership, and restore both
original memberships after testing. Never rotate real campus identities or
grant privileges to an account without authorization. Suspension testing
may intentionally occur during an active test session. Use fictional
inventory, retain audit history, and record the rotation and observations.

The automated alternative is the **Playwright two-account browser rounds**
job in the Multi-account integration workflow. It uses the real frontend,
two distinct fictional users, genuine local password and TOTP sessions,
and an empty temporary Supabase stack, with no hosted access or fixtures.
It exercises five rounds: student/admin inventory and overlapping booking
UI, security conditions, instructor booking, two-student privacy and
cancellation, suspension/pending/restoration. The existing independent
seven-account API suite remains necessary for actual concurrent overlap
rejection and full authorization/WebSocket assertions. Browser snapshots
may arrive over Realtime or polling; do not infer hosted WebSocket results
from this smoke test.

On an authorized disposable machine with the existing pinned toolchain and
Chrome, install the separate locked test dependency with
`npm ci --prefix tests/playwright --ignore-scripts`, then run
`AVAILAROOM_DISPOSABLE_E2E=1 AVAILAROOM_DISPOSABLE_BROWSER_E2E=1 bash scripts/run-multi-account-e2e.sh browser`.
Never use the hosted project URL or any real account credentials. The
script emits only fixed test labels; do not export browser storage state
or record login/TOTP interactions. Local and CI browser passes do not
replace real Vercel SSO, OAuth, SMTP, passkey or hosted acceptance. Two
rotating hosted accounts cannot establish simultaneous multi-role coverage.


## Guided hosted browser runner (reviewed candidate 8b76e55)

Keep Vercel Authentication enabled. This operator-run runner launches two
independent Microsoft Edge browser contexts (Chrome is optional) and waits
for the operator to perform genuine Vercel and AvailaRoom sign-in with the
existing authenticators. It automates observable browser subchecks after
login. It is intentionally pinned to the permanent staging origin, staging
Supabase project and JavaScript bundle of reviewed commit
`8b76e55eae480b2fb27d538ac3bc92a0aef5b678`. If staging is
updated, review and update the candidate pin before use. The runner does not
receive the Supabase service role, management credentials, passwords, TOTP
secrets or codes. It never exports cookies or session storage, enables
tracing, captures screenshots, resets the database or changes memberships.
Do not run it against real user accounts, in CI, or with debug/protocol logs.

From a reviewed checkout of this runner, using Node 22 or later and the
locked Playwright dependency:

```powershell
npm ci --prefix tests/playwright --ignore-scripts --no-audit
node tests/playwright/hosted-acceptance.mjs --self-test
$env:AVAILAROOM_HOSTED_ACCEPTANCE = "1"
node tests/playwright/hosted-acceptance.mjs
Remove-Item Env:AVAILAROOM_HOSTED_ACCEPTANCE
```

Use the two existing, owner-authorized **dedicated test identities** with
active admin and student memberships. Follow the prompts and sign in
locally once for each context. For the read-only run enter
`RUN STAGING CHECKS`. If desired, make one incorrect password
attempt before successful login so the runner can observe the generic
message. Never retry rate-limited login or recovery attempts. MFA screen
and generic invalid-credential observations are reported separately;
absence of an observation is PENDING. Use `--chrome` for an
installed Google Chrome instead of Edge. Browser binaries are not downloaded
by the runner.

To also exercise real application writes, run instead:

```powershell
$env:AVAILAROOM_HOSTED_ACCEPTANCE = "1"
node tests/playwright/hosted-acceptance.mjs --fixtures
Remove-Item Env:AVAILAROOM_HOSTED_ACCEPTANCE
```

Type `RUN STAGING FIXTURES` only when authorized to create
synthetic records in isolated staging. The runner creates a uniquely
labeled fictional building, two rooms with different capacities, and
two requests for the same future slot. It checks cross-context visibility,
approval, disabled overlapping approval, cancellation, then deactivates
its two rooms and verifies that they disappear from the student directory.
It retains the fictional building and audit history. No pre-existing
inventory or reservation is edited. If interrupted or blocked, inspect the
printed HAT fixture label, resolve only that fixture's outstanding
requests and deactivate only its rooms when safe. Do not blindly rerun or
retry ambiguous writes. An overlap UI guard is not the same as a hosted
concurrent API race test. Updates may arrive by WebSocket or polling.

For additional read-only role UI probes, an authorized operator can use
`--security` or `--instructor` after the existing test account
has been signed out and appropriately rotated under the two-account
procedure above. Restore the exact original membership afterward. Do not
rotate actual campus accounts; the runner does not perform role changes.

Subchecks cover dashboard admission and observed MFA/invalid-credential
UI, independent reload and logout, restricted navigation, report UI,
offline/reconnect guards, three viewport widths, uncaught application
JavaScript errors, and optional fictional inventory and reservation
lifecycle. They are not full acceptance certificates. Real Google and
Microsoft success/denial (A03), real WebAuthn enrollment/cancellation
(A05), recovery delivery and password change (A06), same-user independent
sessions and suspension (A07), direct AAL1 and role-scope checks and
cross-owner privacy (A04/A08), idempotency/concurrent approval and stale
version (R01), security early release (R02), academic series and atomic
relocation (R03), actual hosted WebSocket delivery (R04), notification
receipt isolation/report reconciliation (R05), verified map evidence
(R06), and keyboard/touch/error-state acceptance (Q01) still need separate
evidence. The existing operator role probe can supplement A04/A08. A
`PASS-SUBCHECK` line must never be promoted to a whole-case PASS
without all required observations. No test has been run on hosted user
sessions merely by adding this script.

### Free-plan security limitation

Supabase documents breached-password rejection as available on Pro and
higher. The owner has identified this as a subscription limitation; do not
upgrade the plan or disable other protections to close the advisory.
Record the risk as REVIEW, not resolved. Verify the existing minimum
password length policy, unique passwords/password-manager guidance,
mandatory verified TOTP, email confirmation and rate limiting as
compensating controls. These are not equivalent to breached-password
rejection; obtain explicit risk acceptance or enable the feature before
production if campus policy requires it. See
[Supabase password security](https://supabase.com/docs/guides/auth/password-security).

## Ordered acceptance scenarios

All cases initially PENDING. Run against the exact candidate deployment.
Stop on critical failure, investigate safely, and repeat the affected case
after the fix. An unavailable provider/device is BLOCKED, not PASS.

| ID | Priority | Scenario | Required observation |
| --- | --- | --- | --- |
| A01 | Critical | Hosted Auth preflight and access protection | Exact site/callback and relying-party origins; safe provider/session settings; protection on all routes |
| A02 | Critical | Password login and wrong credentials | Authorized test user signs in; generic invalid-credential result; no false role |
| A03 | Critical | Google and Microsoft | Each allowed provider completes callback; denied consent and outside-tenant sign-in fail safely |
| A04 | Critical | TOTP and access approval | AAL1, pending and suspended identities cannot access operational data; verified active membership and TOTP open only assigned dashboard |
| A05 | Critical | Passkey enrollment and sign-in | Correct origin, supported device, cancelled challenge handled; required TOTP and membership remain enforced |
| A06 | Critical | Password recovery | One email request, delivery, same-browser recovery exchange, existing TOTP, new password, sign-out, new credential succeeds and old fails |
| A07 | Critical | Session lifecycle | Reload and focus revalidate access; local logout, independent same-user sessions and suspended access behave as documented |
| A08 | Critical | Data isolation | Both students cannot read/write each other's private operational records; instructor/security/admin follow scoped grants; forged metadata cannot elevate |
| R01 | Critical | Reservation lifecycle | Submit, approve, cancel, overlap race and stale-version conflict; duplicate requests are idempotent |
| R02 | High | Room condition and early release | Authorized security action, current condition separate from reservation availability; stale condition rejected |
| R03 | High | Academic schedules and relocation | Conflicting instructor/room series rejected; atomic relocation and retained history |
| R04 | High | Realtime and connectivity | Separate authorized browsers receive changes; reconnect obtains current state; offline writes fail safely |
| R05 | High | Notification and reporting scope | Intended recipients, independent receipts, redaction and accurate aggregates/export |
| R06 | High | Inventory and map | Admin-only lifecycle, inactive room filtering, no unverified map anchors represented as authoritative |
| Q01 | High | UI and failure behavior | Keyboard, touch, narrow viewport, loading/empty/error states and retry without duplicate operations |

For recovery throttling, first distinguish project email send quota from
per-recipient resend cooldown. Do not deliberately exhaust hosted mail
quotas, repeatedly submit requests, delete accounts or change Auth database
tokens. Use the existing test suite for simulated error responses and
the local Supabase/Mailpit stack for repeated recovery tests. Inspect
sanitized Auth and mail-provider delivery evidence for real failures.

## Record evidence locally

Maintain an operator-owned record outside source control; do not upload
screenshots or network traces containing credentials or personal details.
Example fictional row:

```text
Case: A06
Status: BLOCKED
Build SHA: <verified full SHA>
Environment: isolated protected staging
Observed UTC: <ISO timestamp>
Fixture: student A
Expected: recovery email and successful password change
Observed: project email quota exceeded
Evidence: sanitized error code / private evidence reference
Retest: required
```

Allowed statuses: PENDING, PASS, FAIL, BLOCKED. A report of success without
the case's required observations is partial evidence, not PASS. Keep
sanitized aggregate results and remediation links; retain private evidence
only in the authorized operator environment.

## Exit criteria and next phases

Require all critical scenarios to pass on a reviewed staging build.
Log and triage high-priority issues with an owner and explicit retest.
Then perform a feature freeze and focused Phase 4 branches: shared design
system, authentication UX, role dashboards, reservations, system-wide error
handling, responsive/accessibility polish, performance. Fix critical bugs
as discovered rather than delaying them until a visual redesign.
Re-run CI, affected hosted workflows and real-device visual verification
for each branch. Hosted backup/restore, campus approvals, original-project
schema reconciliation and release authorization remain separate release
gates. No production migration, public launch, new paid service, or beta
invitation is approved by this document.
