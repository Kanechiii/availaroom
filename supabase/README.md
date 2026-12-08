# AvailaRoom authentication database

This directory contains the **login and authorization foundation**. It does not
persist the existing room-booking dashboard data yet.

## Apply to a Supabase project

1. Use a separate staging Supabase project first. Review the existing schema for
   name conflicts if this is not a new project. This migration creates `profiles`,
   `memberships`, a private helper schema, and an Auth trigger in one transaction.
2. Apply **only** `migrations/202612080001_auth_foundation.sql` through the Supabase
   SQL Editor as the trusted migration operator. Alternatively, use the Supabase
   CLI migration workflow after initializing and linking the intended project.
   Keep migration history in sync if you start with the SQL Editor and later
   adopt the CLI.
3. Keep `private` out of the Data API's exposed schemas. Do not add anonymous
   grants or broad policies to make a failing request work.
4. Sign in with a test account. An Auth user and an empty profile should appear.
   The account should remain awaiting approval until a trusted operator adds an
   active membership.

**Never paste `tests/bootstrap.sql` or `tests/security.sql` into a hosted
Supabase SQL Editor.** They are fixtures for a disposable test database, not
application migrations.

## Data and privilege contract

| Table | Browser access | Privileged access |
| --- | --- | --- |
| `profiles` | Read only the caller's row; update only that row's `display_name` | Trusted server/operator can manage rows |
| `memberships` | Read only the caller's row | Trusted server/operator assigns roles and status |

`profiles.id` and `memberships.user_id` reference the immutable Auth user UUID.
Their primary keys also index the ownership lookups. Deleting the Auth user
cascades to these rows. Display names are at most 80 characters and are display
data only. This foundation does not store passwords or duplicate provider
credentials in application tables.

`memberships.role` is one of `student`, `instructor`, `security`, or `admin`.
`status` is `active` or `suspended`, with `suspended` as the database default.
No membership row means approval is pending. A browser cannot insert, update,
or delete memberships, including when its account has the application `admin`
role. There is no role-management API in this change.

An Auth trigger creates an empty profile for new users; the migration also
backfills existing users. It does not copy authorization values from provider
metadata, and it does not automatically admit anyone.

## Approve an account deliberately

Verify the person against your institutional roster, verify the provider/tenant
configuration, then copy their exact UUID from **Authentication → Users**.
An email suffix alone is not sufficient evidence for assigning a staff role.
Replace the placeholder below; run this only from the trusted SQL Editor or a
controlled administrative process:

```sql
insert into public.memberships (user_id, role, status)
values ('REPLACE_WITH_VERIFIED_AUTH_USER_UUID'::uuid, 'student', 'active')
on conflict (user_id) do update
set role = excluded.role, status = excluded.status;
```

For a verified instructor, security officer, or administrator, deliberately
choose the appropriate role. Never accept the role value from a public sign-up
form or a user's editable metadata. Keep an administrative record of who
approved the change; this initial migration does not implement an audit log.

To suspend access:

```sql
update public.memberships
set status = 'suspended'
where user_id = 'REPLACE_WITH_AUTH_USER_UUID'::uuid;
```

Membership-aware database policies see the changed status on subsequent
requests, independently of any previously issued user token. Previously
downloaded data cannot be recalled. A profile remains readable by its owner
after suspension; that limited self-service record does not grant campus access.

## Protect each future campus table

`private.current_app_role()` returns the caller's role only for an active
membership. It returns `null` for an unapproved or suspended user, or a request
without a user ID. It runs as the caller and reads the caller's membership
through RLS; it does not bypass RLS or recursively call itself.

For example, after creating a `bookings` table with a `user_id` column, an own-row
read policy could use this pattern:

```sql
-- Example for a future table; not part of the login migration.
alter table public.bookings enable row level security;
revoke all on public.bookings from public, anon, authenticated;
grant select on public.bookings to authenticated;

create policy bookings_read_own
on public.bookings for select to authenticated
using (
  user_id = (select auth.uid())
  and (select private.current_app_role()) is not null
);
```

Define and test separate policies and grants for every write operation. Staff
access requires explicit rules for institutional scope and allowed operations.
Enabling RLS on `memberships` does not automatically protect other tables.
The browser UI is not an authorization boundary.

## Run the database security suite

Use a fresh disposable PostgreSQL instance with an empty database named
`availaroom_auth_test`, an administrative test connection, and `psql` installed.
The repository's CI database job supplies this environment. From the repository
root:

```bash
# Supply only a throwaway local/CI database connection here.
export AVAILAROOM_TEST_DATABASE_URL='postgresql://postgres:local-test-only@127.0.0.1:5432/availaroom_auth_test'
bash scripts/test-database.sh
```

The script refuses a differently named database or an existing `auth` schema.
To rerun it, recreate the disposable database/instance. The bootstrap also
creates the `anon`, `authenticated`, and `service_role` test roles; use an
isolated instance rather than an existing production PostgreSQL server.

The suite exercises real PostgreSQL grants, RLS, constraints, and triggers:

- Profile creation/backfill without importing user-supplied roles.
- Anonymous reads denied; own reads allowed; cross-user reads/updates denied.
- Profile ownership and timestamps cannot be edited by a browser.
- Membership creation, promotion, reactivation, and deletion denied to clients.
- An application-admin user still cannot assign roles through the Data API.
- Suspended, unapproved, and missing-subject requests have no active role.
- A role suspension takes effect even with unchanged simulated JWT claims.
- SQL-looking text passed as a bound value is stored literally and cannot
  change authorization or execute a statement.
- Invalid roles/statuses and oversized names are rejected; Auth deletion cascades.

The Auth fixture supplies a test `auth.uid()` and simulated request claims.
It does **not** verify Supabase's hosted JWT validation, Google/Microsoft
configuration, Auth rate limits, or a complete HTTP penetration test. The
bound-input test is regression coverage, not proof that future SQL/RPC code
cannot introduce injection.

## Primary documentation

- [Supabase Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security)
- [Supabase user data and Auth triggers](https://supabase.com/docs/guides/auth/managing-user-data)
- [Supabase function privileges and security modes](https://supabase.com/docs/guides/database/functions)
- [Supabase column privileges](https://supabase.com/docs/guides/database/postgres/column-level-security)
