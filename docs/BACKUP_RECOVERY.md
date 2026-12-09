# Backup and disaster recovery

**Scope:** a disposable PostgreSQL logical-restore rehearsal and a hosted
recovery decision checklist, not a hosted backup, production restore,
retention approval or recovery guarantee.

## Automated disposable rehearsal

The Database access policies job first runs the full existing migration and
security/concurrency tests, leaving committed fictional fixtures. The next
step calls scripts/test-database-restore.sh with explicit opt-in and the
exact ID of that job's postgres:17 service container. Matching PostgreSQL
tools run inside that container using the local Unix socket. The script
refuses an unexpected database, non-fixture data or a preexisting restore
target. It creates a custom-format pg_dump, records its size/digest and
duration, restores into a separate empty database with exit-on-error and
one transaction, then compares deterministic contents of all fixture
tables and sequence state. It also compares selected catalog definitions,
RLS, ACLs, function definitions/ownership, triggers, indexes, extensions
and publication membership. Relation ACL comparison expands implicit default
privileges using PostgreSQL's own acldefault and preserves grant options;
a transactional negative control proves an extra private-table grant still
changes the fingerprint and is rolled back.

Restored behavior is tested using synthetic Auth claims: AAL1 denied,
student ownership and receipt isolation, staff redaction, overlap rejection,
stale condition rejection and a new request with an advanced audit ID.
The source fixture fingerprint is rechecked. No source schema/data is
modified by the restore. The target and private temporary archive are
removed on exit; no dump is uploaded or retained as a GitHub artifact.
A failed restore or verification fails CI.

This is a same-cluster fixture with shared PostgreSQL roles and synthetic
Auth schema, not an independent managed Supabase project or proof of
real Auth credentials/session recovery. It does not exercise provider
backup/PITR, encrypted offsite storage, object storage, network restrictions,
DNS, external auth settings or service configuration. Timing and archive
size describe the small disposable fixture only. A digest detects a mismatch
in this exercise; it is not a substitute for an authenticated backup
manifest or encrypted storage.

## Hosted recovery preparation (operator approval required)

1. Identify the intended source project, region, plan, database version,
   actual backup availability, last successful backup timestamp and retention.
   Review [Supabase database backups](https://supabase.com/docs/guides/platform/backups).
   Free projects require an independently maintained export strategy; paid
   backup/PITR/clone availability and costs depend on the actual plan.
   Do not enable a paid add-on without separate approval.
2. Campus owner approves data classifications, acceptable recovery point
   objective (RPO: data-loss window) and recovery time objective (RTO:
   time to restore verified service), retention, encryption, authorized
   custodians and incident roles. No targets or retention periods are
   assumed approved here. Use separate protected storage and authenticated
   checksum manifests; restrict access and test retrieval. Never store
   hosted dumps in Git, ChatGPT, CI artifacts or a public bucket.
3. With an authorized operator, choose provider-native restore-to-new-project
   if supported, or the provider-supported logical dump/restore process.
   See [restore to new project](https://supabase.com/docs/guides/platform/clone-project)
   and [platform export/restore guidance](https://supabase.com/docs/guides/self-hosting/restore-from-platform).
   Confirm current pinned CLI help before using any dump commands. Raw
   pg_dump of the fixture is not a hosted Supabase export recipe. Review
   managed schema exclusions, role/password requirements, Auth data and
   migration history separately; never assume a partial dump is complete.
4. Restore first into a separately approved isolated recovery target, not
   the existing hosted or active staging project. Use fictional data for
   staging drills. Verify project identity, no production integrations,
   configuration, database and extension compatibility, migration versions
   and schema drift. Stop on missing/incompatible objects or unclear ledger.
   Disable external-effect jobs in the recovery target before permitting
   activity. Treat any real-data recovery copy as equally sensitive.
5. Record recovery-point timestamp, start/end of backup/restore, time to
   *verified service*, checksum verification, counts and sanitized evidence.
   Verify RLS, grants, reservations and overlaps, audit events, notifications,
   Realtime, independent login and MFA, access revocation and real acceptance.
   Reconfigure and verify OAuth, SMTP, API keys, Auth sessions, storage
   files and policies, DNS, frontend and other external configuration.
   Supabase database backups do not restore deleted Storage object bytes.
6. Only after verified recovery and explicit cutover approval, quiesce
   affected writes, reconcile post-recovery-point changes with campus
   operations, rotate/revoke credentials and sessions as appropriate,
   review service routing and validate the intended target. Never replay
   unknown or ambiguous reservations automatically. A provider in-place
   restore can cause downtime and data loss after the selected recovery point;
   do not run it just because a frontend regression occurred.
7. Frontend-only rollback is allowed only to a reviewed schema-compatible
   artifact. Database rollback, destructive restore, migration history
   repair and production cutover require a separate authorized plan.
   Record incident closure, measured RPO/RTO, remaining data gaps, and
   tested forward-fix/recovery steps.

## Release gate

No production release until the approved backup policy and actual hosted
restore drill are evidenced. Record candidate SHA, source/target identity,
backup timestamp, recovery-point selection, actual recovery duration,
security/functional results, operator and owner sign-off without credentials
or private student details. Rehearse again after material schema changes.
