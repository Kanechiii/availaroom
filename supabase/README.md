# AvailaRoom database

The migrations contain the authentication foundation and the exact recorded
hosted reservation foundation (20261209002134): buildings, rooms,
reservations, approved occupancy and private lifecycle history.
The frontend operational forms still require integration and verified inventory.

## Deployment sequence

- New isolated staging database: replay the migrations in order using the
  Supabase migration workflow. Keep private out of exposed Data API schemas.
- Existing hosted project: the auth foundation was applied manually; reconcile
  schema and migration history before using CLI migration deployment.
  The reservation foundation is already recorded at version 20261209002134.
  Do not rerun either CREATE TABLE migration blindly.
- After the MFA-enabled frontend is deployed and actual account owners have
  tested TOTP enrollment, recovery and sign-in, apply the reviewed SQL in
  `rollout/require_totp.sql` as a new recorded migration with a generated
  version. Do not apply it twice. Commit that exact versioned migration and
  remove the separate rollout application from CI at the same time.

The staged rollout adds restrictive TOTP policies to the four operational
tables. Active membership remains mandatory. Own membership and limited
profile access are retained during onboarding; no browser assigns roles.
No existing grants are expanded. At inspection neither approved account
had a verified TOTP factor. Do not enforce this rollout live before testing.

## Security boundaries

- Signed top-level AAL2 and TOTP AMR are required, not editable metadata.
  JWT signatures are validated by the gateway. Assurance can remain valid
  until expiry; revoke sessions after lost factors or account compromise.
- Students/instructors read and cancel their own eligible requests;
  admins review only with verified MFA. Security reads approved occupancy,
  not private request details. Trusted service role bypass is server-only.
- Approved reservations cannot overlap for the same room. Pending requests
  do not occupy rooms. Private lifecycle history is not a permanent
  tamper-proof log. Never import unverified room inventory.
- See docs/STAFF_LOGIN.md for role provisioning and docs/ACCOUNT_SECURITY.md
  for live authentication configuration.

## Regression tests

Use an isolated disposable PostgreSQL database named availaroom_auth_test.
Run `bash scripts/test-database.sh` with AVAILAROOM_TEST_DATABASE_URL set to
that database. CI supplies it. The script replays the migrations, runs the
existing auth tests, applies staged MFA policies and tests operational
RLS, AAL1/non-TOTP rejection, role scope, bound input, overlap constraints,
back-to-back bookings, cancellation, privacy and lifecycle history.
Fixtures simulate JWT claims; they do not test hosted JWT signature
verification, actual TOTP devices, or simultaneous database connections.
Never run test fixtures against a hosted project.
