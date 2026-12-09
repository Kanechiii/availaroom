# AvailaRoom database

Migrations include authentication, reservation foundation (20261209002134),
and live room operations (20261209072942). The last two are already recorded
on the hosted project. This draft is for source review and disposable database
tests only. Do not reapply either migration, deploy, or seed the hosted project
from this branch. Reconcile manually applied auth history before any future
deployment. The former rollout/require_totp.sql is historical: its policies
are included in live_room_operations, and CI must not apply it a second time.

## Security and synchronization

Verified TOTP AAL2 and active database membership are required for operational
data. Students/instructors can submit, read and cancel eligible own requests
or propose early release; admins review bookings and manage verified inventory;
Security can observe conditions, flag restrictions and confirm release using
a privacy-limited queue. Approvals cannot overlap; a physical observation is
not an approval. Clearing restrictions returns the condition to unknown.
Private audit records are not a permanent tamper-proof log.
Never expose service credentials, private schema, unverified inventory or
fictional room statuses in production.

Subscribe to the single public.operations_revision row via Postgres Changes
using the signed-in session. Treat updates as invalidation signals only;
fetch public.operations_snapshot() on connect, change, reconnect and focus.
Compare revisions, discard obsolete responses and cancel subscriptions on
sign-out or role change. Refresh periodically for time-based slot boundaries
and observation expiry. Use server_time when computing freshness (vacancy
must not imply that an approved slot is available). Label stale/offline
snapshots and do not display optimistic success for rejected writes.
A snapshot is role-filtered and never includes private task links.
Frontend integration, verified inventory, real multi-account Realtime delivery
and load/concurrency testing remain outstanding.

## Regression tests

Run bash scripts/test-database.sh with AVAILAROOM_TEST_DATABASE_URL pointing
to an empty disposable PostgreSQL database named availaroom_auth_test.
GitHub Actions provides an isolated PostgreSQL 17 service. The script
replays migrations and runs security.sql, reservations.sql and
live_room_operations.sql. Fixtures are rolled back. The tests cover
grants, RLS, MFA claims, role isolation, overlapping approvals, cancellations,
request-key idempotency, room condition transitions, stale versions, safety
restrictions, release proposal/confirmation, redacted snapshots, revision
publication and audit attribution. Synthetic JWT claims do not test hosted
JWT validation, actual TOTP devices, simultaneous client sessions, or WebSocket
delivery. Never run the fixtures against the hosted project.
