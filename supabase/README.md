# AvailaRoom database

Migrations include authentication, reservation foundation (20261209002134),
live room operations (20261209072942), and a follow-up hardening migration
(20261209095813) for review. The reservation foundation and live operations
migration are already recorded on the hosted project. The hardening migration
is NOT applied to the hosted project. This draft is for source review and disposable database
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
and sustained production-load testing remain outstanding.

## Regression tests

Run bash scripts/test-database.sh with AVAILAROOM_TEST_DATABASE_URL pointing
to an empty disposable PostgreSQL database named availaroom_auth_test.
Use an explicit postgresql:// URI with 127.0.0.1 or [::1] and no query
parameters or libpq host/service overrides. The guard runs before connecting;
Docker's forwarded port is supported. Node.js is required.
GitHub Actions provides an isolated PostgreSQL 17 service. The script
replays migrations and runs security.sql, reservations.sql and
live_room_operations.sql, operations_snapshot_scale.sql and a separate
multi-connection concurrency test. SQL fixtures are rolled back; the final
concurrency fixture commits only to the disposable local database. The tests cover
grants, RLS, MFA claims, role isolation, overlapping approvals, cancellations,
request-key idempotency, room condition transitions, stale versions, safety
restrictions, release proposal/confirmation, redacted snapshots, revision
publication and audit attribution. Synthetic JWT claims do not test hosted
JWT validation, actual TOTP devices or WebSocket delivery. Never run the fixtures against the hosted project.

## Hardened decision API and error contract

Use set_reservation_status(reservation UUID, desired status, expected updated_at)
for approval, rejection or cancellation. Authenticated direct status writes
are revoked; the private implementation validates subject, TOTP, active role,
ownership, exact version and valid lifecycle, and locks room then reservation.
Keep the exact timestamp string from the server (do not round through a JS Date).
Admins may reject pending requests or cancel future approved requests, but neither
admins nor owners can cancel an approved reservation once it starts. No emergency
release override is exposed: Security confirms a proposed active release in the
same transaction as the vacancy observation. An expired reservation remains
historical; its busy interval ends naturally. Safety restrictions still block
new requests and approvals, and clearing a restriction does not certify vacancy.

Use the shared src/operations/errors.ts mapper when wiring RPCs. SQLSTATE 23P01
means overlap, PT409 (HTTP 409) means stale version, 40001/40P01/55P03 require refreshing and
re-evaluating, 42501 means denied access, 23514 means a validation or lifecycle
violation, 23505 means a duplicate/key conflict. Preserve specific stable
message codes for constraint errors. Never expose raw SQL or constraint details.
On a network/timeout ambiguity check the server snapshot before repeating an
action. Only retry a submission with the same request UUID and identical payload;
serialize request-key retries and never automatically retry approval or release.

Tests exercise real overlapping transactions (two psql connections plus an
observer) for overlap, flag-versus-approval, stale condition version and
idempotency. Snapshot smoke tests use 200 rooms/2000 requests with a 10-second
per-statement timeout and real role filtering. This is not a sustained load
benchmark. Additional time-filter indexes support the existing snapshot queries;
the single revision row serializes changes across rooms and remains a possible
throughput bottleneck. Keep API writes to one action per transaction; do not
bundle multi-room mutations without a reviewed global lock order. Re-evaluate
snapshot pagination, payload limits, revision contention and refresh frequency
with representative campus usage before rollout.

Hosted security advisor findings at review: private audit tables deliberately
have RLS enabled without client policies; do not expose these tables to remove
an informational finding. Leaked-password protection is disabled (separate
Auth setting; requires review). Unused-index notices on the low-usage database
are not evidence that integrity or query indexes should be dropped. These
hosted observations do not validate the unapplied hardening migration.


## Dashboard integration branch
The production workspace now uses the shared authenticated client, role-filtered
snapshot RPC and revision subscription. The frontend does not fall back to
fictional data. Stale/offline/error states disable writes; polling and focus
refresh recover missed invalidations. The last confirmed snapshot is displayed
with its database timestamp. Room observations older than 15 minutes are marked
outdated (proposed operational threshold; confirm with the campus). Date/time
input is explicitly Philippine time, and timestamps used for version checks are
preserved as exact server strings. All writes use the existing approved RPCs or
restricted inventory inserts. Submission retries within the open session retain
the exact request key; check the reservation history before retrying after reload.
Notifications are transient session-scoped snapshot differences, not durable
inbox or campus broadcasts. Legacy map, class imports, relocation, broadcasts,
patrol assignments and reporting are not connected by this PR; no simulated
success is offered to real accounts. Browser-only fictional fixtures are isolated
from the production AuthProvider. The hardening migration must be applied to a
separate staging environment and verified before using this frontend; no hosted
changes were made here. Database types are a narrow hand-maintained contract,
not generated from a deployed schema; regenerate and compare after staging.

## Time-specific directory and inventory review
The campus directory derives interval conflicts from the same role-filtered
approved-slot projection. Users select an explicit future interval in PHT,
filter by campus building, floor and known minimum capacity, and optionally
show only rooms with no approved conflict. That label is not an assertion of
physical vacancy or a reservation guarantee; pending requests do not hold a
slot, and the server revalidates every submission/approval. Offline or stale
snapshots and invalid intervals cannot establish availability. The requested
interval is copied directly into the reservation form. The inventory page lists
registered rooms per building and checks duplicate exact scoped codes before
submitting; the existing server uniqueness constraints remain authoritative
including concurrent registrations. This phase has no schema changes. Editing,
deactivation and georeferenced campus map locations still require approved
backend workflows and verified source data. Fixtures are local and do not
establish real hosted WebSocket delivery.

## Inventory lifecycle (proposed migration, not deployed)
Admins with active membership and TOTP AAL2 may correct building labels and
edit, deactivate or reactivate rooms using version-checked RPCs. Room IDs and
building associations remain immutable via these APIs. No deletion or building
batch deactivation is exposed. Room changes require no active/upcoming approved
reservations, no future pending requests and no occupied observation; the
backend serializes against submission, approval and inspection on the room lock.
Resolve bookings first using existing authorized lifecycle actions. Do not use
deactivation as an emergency override. An inactive room remains visible to admins
but not the ordinary directory. Reactivation preserves restrictions and resets
other observations to unknown. Restricted inactive rooms must be reactivated
before an authorized admin clears a restriction; while restricted they cannot
be booked. The private inventory audit stores before/after records and actor IDs;
admins see a redacted latest-100-event projection including safety flags/clearance.
This is not a work-order system or tamper-proof audit log. Old reservation labels
may reflect current inventory metadata; the private audit retains old labels.
The new migration is staged in Git only and must be replayed on disposable/staging
DBs before any production application. The prior hardening migration is also
pending on hosted Supabase. No official room inventory is fabricated.

Dashboard integration: inventory edit/activation controls use exact inventory
versions, separate from observation versions, and are disabled when the new
migration's version/history fields are absent. Existing snapshots remain
readable during the staged schema transition. Active directory, room-picker
and approval controls exclude inactive inventory even for admins. Changes
are confirmed by RPC response and a refreshed snapshot. The browser fixture
simulates admin edits, deactivation, reactivation and redacted history; it
is not evidence of hosted WebSocket delivery.

## Verified campus aerial map (not deployed)
The existing repository aerial reference is identified as qcu-san-bartolome-aerial-v1.
Only an active building registered under the canonical campus label "San Bartolome
Campus" (case-insensitive, trimmed) may be pinned to this image. The image anchor
is a percent position, not geographic or indoor routing data. No default pins,
building matches, room shapes or fake floor plans are seeded. Administrators
must compare the image to authorized campus records before saving or re-verifying
a position. Building inventory version checks serialize edits, and a change to
an incompatible campus or inactive status clears the position. The existing
snapshot/revision mechanism distributes the verified position; private audit
events record the administrator and before/after values. The admin projection
includes pin/clear events without identities. Changing the reference asset
requires re-verifying positions and using a new reference version. The image's
currency and usage permission must be confirmed before production publication.
Other campuses and unpinned buildings remain accessible by list.

Dashboard: all four roles have Campus map navigation. The map uses the same
snapshot, interval filters and room action components as the directory.
Image positions are rendered against an uncropped aspect-preserving image,
with full-size keyboard-focusable markers and a searchable list. If image
loading fails or a building is unpinned, list navigation remains functional.
Admins can choose a position by clicking the image or entering percentages;
explicit verification and a version-checked confirmation are required.
The image is not a navigation or evacuation map; no floor plan geometry is
invented. Browser fixtures contain fictional records and positions only.

## Academic schedules (proposed migration, not deployed)
A verified admin publishes an explicit course, section, active instructor,
registered room, first future interval and one to sixteen weekly occurrences.
The entire series is atomic; each occurrence follows the existing pending to
approved lifecycle in the same transaction and uses existing occupancy/queue
projections. Half-open intervals preserve back-to-back bookings. The existing
room exclusion protects all approved bookings; a second exclusion prevents
overlapping approved **scheduled classes** for one instructor across rooms
(not arbitrary non-class requests). Fixed 168-hour increments preserve PHT
weekly times. Proposed bounds: up to 16 occurrences, 24 hours per occurrence,
and last end within 365 days. Review these limits with academic operations.
Exact series UUID replays do not recreate cancelled occurrences. Changed
payloads using a previously used series UUID fail. Retention is inherited from
reservations (including existing account deletion/cascade policy); no promise of
idempotency after the entire series is deleted. Future individual occurrences
can be cancelled via existing authorization; active classes use the existing
early-release and Security confirmation flow. Instructor session confirmation
requires an owned, active approved class and current version, does not mark
physical occupancy, and does not release its room. Admin roster includes the
active instructor account display name and email solely for assignment.
Other users receive no roster or others' class metadata. Security sees only
the existing redacted task projection. Students see busy intervals, not a
personal class timetable (verified section membership is not implemented).
No external timetable import, bulk cancellation, student enrollment, holiday
exception engine or relocation is included. No hosted changes were made.

The academic schedule UI adds a dedicated admin publishing form and instructor
class list. It previews all generated intervals and flags known conflicts, then
uses the versioned backend actions. An unconfirmed form retains its exact UUID
within the open page; check the schedule before retrying after reload. The
database remains authoritative. Browser fixtures simulate isolated role
workflows; actual university timetable data and real authenticated multi-user
WebSocket delivery still require staging. No prototype class records enter
production.

## Emergency room relocation (proposed, not deployed)
An active verified admin can propose an alternative for an approved,
unexpired booking in a restricted room. Same-campus active destination
must have no safety restriction or approved overlap and must not have
lower known capacity (unknown original capacity requires human review).
A proposal is NOT a destination reservation. Security rechecks versions,
capacity, restriction, actual booking state and conflicts in a single
transaction. For active sessions, Security explicitly attests that the
affected group has left the source and records a destination vacancy
observation within the previous 15 minutes. Both future and active
relocations require suitability and affected-user communication
attestation. No change is made to either room's physical state. The
source remains restricted until the normal clearance workflow.
The original booking ID, owner, course, academic occurrence, time interval
and request key remain intact. The current assigned room changes; active
destination busy interval begins at confirmation. Private proposal records
retain source/destination, booking version, actors and decision timestamps.
The old room occupancy segment is retained through that audit, not a second
approved reservation. Request and academic-series retries compare the
original room. Existing task identity and reservation projections update in
the same transaction. Both rooms are locked in UUID order before writes.
Withdraw stale or no-longer-needed proposals; expired/changed bookings
cannot be confirmed. Staff see role-scoped relocation history; owners
see only their own records; Security receives no requester/academic
details or reservation ID. No automatic dispatch, physical evacuation
guidance, acknowledgement tracking, cross-campus relocation, or external
notifications. This is an administrative scheduling workflow, not a
life-safety response system; follow official campus emergency procedures.
Proposed policies (same campus, capacity, 15-minute vacancy freshness)
require institutional approval. No hosted changes were made.

Dashboard: all four roles have a dedicated relocation view. Admin proposal
forms list only approved, unexpired affected bookings and compatible active
rooms, and require an explicit suitability acknowledgement. Security can
record physical vacancy through the existing condition action, then attest
communication and active-session source clearance before confirming. Owners
see pending and completed relocation records and current reservation room.
Initial snapshots show history; snapshot differences produce transient
relocation alerts. The history is durable, but delivery/read acknowledgement
is not implemented. Browser tests use isolated fictional records.

## Persistent in-app notifications (proposed, not deployed)
Database triggers create notices only for meaningful reservation, release,
academic, relocation and safety transitions in the source transaction.
Owner notices are limited to the owning student/instructor, staff notices
to current authorized staff. Staff text excludes names, courses and purposes.
Safety notices reach staff and owners of approved unexpired bookings in the
affected room. Administrators can publish plain-text announcements to all
active verified accounts or a single role, optionally important, for 1–30 days.
Role targeting is evaluated at read time (not a frozen recipient list).
Publishing is idempotent by UUID and exact payload; withdrawal hides the
notice immediately on refresh and retries cannot restore it. Publisher and
withdrawal actor IDs are private. No direct access to event or receipt tables;
RPCs require current membership and TOTP. Read receipts are per user, and
explicit selected IDs (up to 100) prevent marking concurrently arriving items.
All writes use the existing revision invalidation; notification contents
never enter the Realtime publication. Inbox is the latest 100 unexpired,
unwithdrawn visible records; read counts describe that window. Operational
notices expire after 30 days. Admin management is latest 100 announcements
created within 30 days. No historical backfill, external push/email/SMS,
guaranteed delivery, or proof of comprehension. No automatic deletion job:
review retention and growth before deployment (expired records stay private).
Do not use this inbox as an emergency dispatch system.

All live roles now have a Notifications page and the existing header drawer
reads the same database-confirmed inbox. Read actions are non-optimistic and
refresh the shared snapshot. Admin publication uses the existing authenticated
gateway, explicit audience confirmation and a same-payload idempotency key
within the open form. Older schemas show an unavailable state rather than
fabricated persisted alerts. Browser role fixtures approximate account
isolation; actual per-user isolation is tested in PostgreSQL.

## Administrative reports (proposed, not deployed)
The separate read-only admin_operations_report RPC requires current active
administrator membership and TOTP. Inclusive Asia/Manila dates cover at most
90 days within the last 365 days, ending no later than today; today stops at
the query time. Optional building filter uses current registered building
labels (including inactive inventory). Requests/class occurrence counts are
creation cohorts attributed to the original room; status counts are their
current statuses, not historical decision counts. Restrictions, clearances,
confirmed releases and completed relocations are recorded action counts;
relocations belong to their source building. Allocated seconds reconstruct
retained approved or released booking segments with completed relocation
timestamps, clipping to the range, elapsed time and actual early release.
Future moves have zero source duration. Cancelled records without confirmed
release are excluded from allocation. Deleted records/cascading account
deletion and incomplete pre-migration history limit coverage. Allocation is
not physical occupancy, attendance, opening-hour utilization or capacity
efficiency. Current condition counts use the 15-minute observation window
and are independent of the selected historical dates. Top 20 rooms ranked
by allocated seconds; overall totals include all rooms. No student names,
emails, course, purpose or actor identities in the aggregate response.
Report is explicitly generated on demand, not on every revision poll.
No hosted changes.

The admin-only Reports and analytics page generates on demand with date and
building filters, summary figures, a labeled daily activity bar list,
current-status creation cohort, current observation counts and ranked rooms.
Aggregate CSV includes date range, generation time, revision and scope;
formula-like inventory text is escaped. Changed filters, stale data or a
newer revision disable export until regeneration. No chart dependency,
browser local cache or personal-data export is added. Report access and
numeric reconciliation are tested independently of the browser fixture.
