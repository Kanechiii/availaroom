# Connect AvailaRoom to Supabase, Google, and Microsoft

This guide sets up the authentication and authorization foundation in this branch. It replaces the simulated login with Supabase Auth and checks a trusted database membership before opening a dashboard. It also explains the account settings that must be configured outside the repository.

**The repository changes do not create or connect a hosted Supabase project by themselves.** The school email domains, Microsoft tenant, provider credentials, and deployment URL must be confirmed by the project owner. Complete the staging checks below before treating sign-in as ready for real users.

Room operations now have versioned database migrations and disposable integration coverage. Hosted acceptance is still required; follow [release readiness](RELEASE_READINESS.md) and the [staging rollout runbook](STAGING_DEPLOYMENT.md).

## What each part does

| Part | Responsibility |
| --- | --- |
| Google or Microsoft | Authenticate the account with the identity provider |
| Supabase Auth | Complete provider sign-in, verify email/password accounts, issue and refresh the application session |
| `public.memberships` | Store the account's approved application role and access status |
| PostgreSQL grants and Row Level Security (RLS) | Enforce which database operations and rows the caller may access |
| React | Show the appropriate sign-in, approval, error, recovery, or dashboard screen |

The browser cannot assign an application role. An authenticated account with no membership remains pending. A membership with `status = 'suspended'` has no campus access. An application `admin` account also cannot change membership records through the browser.

The relevant source is in [src/auth](../src/auth), the [migration](../supabase/migrations/202612080001_auth_foundation.sql), and the [database guide](../supabase/README.md). Supabase distinguishes table grants from row policies; both must be configured for every exposed table. See [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security).

## 1. Create a staging Supabase project

1. Create or select a Supabase organization controlled by the project owner. Protect administrator accounts with MFA and grant project access only to maintainers who need it.
2. Create a separate project for staging. Choose a region appropriate for your users and the institution's data requirements. Use fictional records while building and testing.
3. Save the database password in your password manager. The React app does not need that password.
4. Copy the project's API URL and its **publishable key** from the project's Connect/API Keys settings.
5. Record the project reference so that the provider callback below points to this staging project.

The browser uses a key starting with `sb_publishable_`. Supabase secret keys and legacy `service_role` keys bypass RLS and belong only in trusted server environments. They must never enter this app's public configuration. See [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys).

Keep staging and production configuration separate. A Google/Microsoft application configured for one Supabase project will not automatically configure another project.

## 2. Apply the authentication migration

For a new staging project, follow the [reviewed migration replay procedure](STAGING_DEPLOYMENT.md#2-replay-and-verify-migrations), including the authentication foundation:

```text
supabase/migrations/202612080001_auth_foundation.sql
```

Do not manually apply the foundation first when replaying the complete migration history. Review an existing project's schema before applying it: the migration creates named tables, policies, functions, and an Auth trigger. It is not designed to overwrite an unrelated existing `profiles` or `memberships` table. Run it as the trusted migration operator. If you later adopt the Supabase CLI, reconcile its migration history with migrations already applied through SQL Editor.

**Do not run anything from `supabase/tests/` in a hosted Supabase project.** Those files create a disposable Auth fixture and test users. They are not application migrations.

The resulting contract is:

| Table or helper | Result |
| --- | --- |
| `public.profiles` | One row per Auth UUID; owner may read their row and update only `display_name` |
| `public.memberships` | Owner may read their own assigned role/status; client writes are denied |
| Auth trigger | Creates an empty profile for a new user, without copying role claims from metadata |
| `private.current_app_role()` | Returns the caller's role only while their membership is active |

No membership is automatically created. A new membership defaults to suspended unless the trusted operator explicitly supplies an active status. The migration also creates empty profiles for existing Auth users.

Keep `private` out of the Data API's exposed schemas. Do not fix a permission error by granting anonymous access or disabling RLS. Details of the schema, grants, trigger, and test coverage are in [supabase/README.md](../supabase/README.md).

## 3. Configure and run the local React application

Use Node.js 22 and pnpm 10.34.3, matching the repository toolchain. If pnpm is not already pinned:

```bash
npm install --global pnpm@10.34.3
```

From the repository directory:

```bash
pnpm install --frozen-lockfile
cp .env.example .env.local
```

On Windows, copy `.env.example` to `.env.local` in your editor or file manager. Edit the new file with the staging project's public values:

```dotenv
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_REPLACE_WITH_YOUR_PUBLIC_KEY
VITE_APP_URL=http://localhost:8443/
```

These are the only three values needed by the browser. Google/Microsoft client secrets, SMTP credentials, database passwords, Supabase secret keys, and management tokens stay in their respective provider or server settings. Do not commit `.env.local` or add secrets to any `VITE_*` variable. Vite replaces public environment values in the built JavaScript; an ignored local file does not make a value private after bundling. See [Vite environment variables](https://vite.dev/guide/env-and-mode).

Start the app on a fixed address:

```bash
pnpm run dev --host localhost --port 8443 --strictPort
```

Open **http://localhost:8443/**. Restart Vite whenever you edit `.env.local`.

`VITE_APP_URL` must have the same origin as the page you open. `localhost` and `127.0.0.1` are different origins; ports also matter. A mismatched origin, absent configuration, or unsupported key format makes sign-in unavailable. Production origins require HTTPS. If you deploy under a subpath, include that path and a trailing slash, for example `https://your-domain.example/availaroom/`, and use the corresponding callback path below.

## 4. Configure the two kinds of redirect URL

The provider sends the user back to **Supabase**. Supabase then sends the user back to **AvailaRoom**. Configure each URL in the correct place.

| Setting | Local app using hosted staging Supabase |
| --- | --- |
| Google authorized redirect URI | `https://YOUR_PROJECT_REF.supabase.co/auth/v1/callback` |
| Microsoft Web redirect URI | `https://YOUR_PROJECT_REF.supabase.co/auth/v1/callback` |
| Supabase Authentication → URL Configuration → Site URL | `http://localhost:8443/` |
| Supabase additional Redirect URL for OAuth | `http://localhost:8443/auth/callback` |
| Supabase additional Redirect URL for recovery | `http://localhost:8443/auth/callback?flow=recovery` |

For a hosted staging or production website, replace the local app origin with its real HTTPS origin in `VITE_APP_URL`, Site URL, and both app redirect entries. The provider callback still belongs to the corresponding Supabase project. Use exact production entries, without broad wildcard domains. Supabase documents how `redirectTo`, Site URL, and the redirect allowlist interact in [Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls).

Configure the web host to serve the app's `index.html` when `/auth/callback` is requested. A successful provider login followed by a hosting 404 usually means that the SPA fallback is missing. Verify the callback by navigating directly to it on the deployed host; an app error about an incomplete sign-in is acceptable for this check, a hosting 404 is not.

The code uses PKCE and exchanges the callback code once. It removes authentication parameters from the URL and accepts no arbitrary `next` destination. Complete OAuth and email recovery in the same browser and device where you started the request: PKCE requires that browser's stored verifier. Supabase's callback codes are short-lived and single-use. See [PKCE flow](https://supabase.com/docs/guides/auth/sessions/pkce-flow).

### Read-only hosted Auth configuration preflight

After setting the exact staging URLs, use the dashboard to configure the
providers, email confirmation, password minimum (12), TOTP enrollment and
verification, refresh-token rotation, and independent sessions. Use a JWT
expiry of 300–3600 seconds for this readiness gate. Do not enable mandatory
CAPTCHA without its reviewed client flow; if it is required, stop and
implement the flow instead of weakening the control.

For the existing protected staging project, `scripts/check-staging-auth.mjs`
reads the official [Auth Management API](https://supabase.com/docs/reference/api/v1-get-auth-service-config)
using one GET request to the fixed staging ref. It requires a Management API
access token authorized to read Auth configuration (prefer a scoped
`auth:read` credential); a publishable key cannot read this endpoint.
Run only from a reviewed checkout on a trusted operator machine with Node
22 or later. Never use a management credential in GitHub Actions, Vite,
a deployment package, shell history, an issue or chat. The API can return
provider/SMTP secrets; the script processes the response only in memory,
with a bounded read, no redirects, and fixed allowlisted result labels.

On PowerShell, enter the credential at the masked prompt and clear the
environment variable after the command:

```powershell
$token = Read-Host "Supabase management access token (not API key)" -AsSecureString
try {
  $env:SUPABASE_ACCESS_TOKEN = [System.Net.NetworkCredential]::new("", $token).Password
  node scripts/check-staging-auth.mjs
} finally {
  Remove-Item Env:SUPABASE_ACCESS_TOKEN -ErrorAction SilentlyContinue
  Remove-Variable token -ErrorAction SilentlyContinue
}
```

If a temporary personal access token is needed, create it in the official
Supabase account token page and revoke it after verification; do not share
its value. A BLOCKED result means the setting is unsafe, missing, or not
compatible with this preflight's reviewed contract. Resolve in staging
settings or independently review any API shape change. The exact redirect
allowlist is limited to the hosted OAuth and recovery callbacks, with no
wildcards or extra origins. The permanent staging passkey RP ID is
`availaroom-staging.vercel.app` and the only origin is
`https://availaroom-staging.vercel.app` (no path or trailing slash).
Passkeys remain experimental; enrollment and subsequent sign-in still
require a real device and TOTP as required by the application.

A PASS confirms configuration predicates, not valid OAuth secrets,
institutional tenant identity, audience restrictions, SMTP delivery,
WebAuthn success, or session behavior. REVIEW lines are outstanding manual
gates. Choose the signup policy explicitly (first-time OAuth depends on
it); keep the membership approval gate. Do not send the raw API response
to anyone. CI exercises only fictional configurations, never the hosted API.
No configuration updates, account creation, mail, or sign-in attempts are
performed by the preflight.

## 5. Enable Google sign-in

1. In Google Cloud, select the intended project and open **Google Auth Platform**.
2. Configure branding, support details, and audience. Use an internal audience if the project belongs to the school's Workspace organization and campus-only access is intended. Otherwise use an external test audience while developing.
3. Configure only the identity scopes: `openid`, `userinfo.email`, and `userinfo.profile`.
4. Create an OAuth client of type **Web application**.
5. Add `http://localhost:8443` and the intended hosted app origin under **Authorized JavaScript origins**.
6. Add the Supabase callback from the table above under **Authorized redirect URIs**.
7. In Supabase → Authentication → Providers → Google, save the client ID and secret and enable the provider.
8. Try **Continue with Google** using an allowed test account.

Reference: [Supabase Google setup](https://supabase.com/docs/guides/auth/social-sign-in/auth-google).

The Google `hd` request parameter is only a sign-in hint. Do not use a client-side email-suffix check as proof of current campus membership. The trusted membership approval remains required; the app does not infer privileges from provider profile fields. See [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect).

## 6. Enable Microsoft sign-in

1. Obtain the school's actual **Directory (tenant) ID** from its administrator.
2. In Microsoft Entra ID → App registrations, create an application for accounts in that organization's directory only.
3. Register the Supabase callback as a **Web** redirect URI.
4. Copy the **Application (client) ID**.
5. Create a client secret. Copy its **Value**, not its Secret ID, and record its expiry for rotation.
6. In Supabase's **Azure** provider, save the client ID and secret. Set Azure Tenant URL to `https://login.microsoftonline.com/YOUR_TENANT_ID` and enable the provider.
7. Add optional claims in the Entra application manifest: `email` and `xms_edov` for `idToken`; `xms_edov` for `accessToken`. Back up the manifest first and preserve unrelated entries.
8. Test **Continue with Microsoft** with an allowed account and with an account outside the tenant.

The implementation uses provider ID `azure` and requests the required `email` scope. Supabase recommends `xms_edov` to identify verified email domains. Reference: [Supabase Azure/Microsoft setup](https://supabase.com/docs/guides/auth/social-sign-in/auth-azure).

Do not guess the school's tenant ID from its email domain. This guide does not assume that the developer controls the institutional tenant or can approve its application consent requirements.

## 7. Configure email/password and recovery

There is no public registration form in this change. For email/password testing, a trusted operator must provision a dedicated staging account using the Supabase Dashboard or an approved server-side administrative process. For real users, design and test the invitation/onboarding process separately; do not send passwords through chat, email, source control, or support tickets.

In Supabase's email provider settings, configure email confirmation and a minimum password length of at least 12 characters. The app's password-update action accepts 12–128 characters; the server's policy is authoritative. Consider leaked-password protection where the project's plan supports it. Do not weaken server password requirements to make a failing test pass. See [Supabase password security](https://supabase.com/docs/guides/auth/password-security) and [password authentication](https://supabase.com/docs/guides/auth/passwords).

Configure custom SMTP before testing recovery with real campus recipients. Verify your sending domain and sender identity with the mail provider, save SMTP credentials only in Supabase, and test delivery and spam handling. The built-in mail service is intended for limited testing and restricts recipients; it should not be assumed to deliver production recovery email. See [custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp).

Keep the recovery email's Supabase verification URL intact so it can verify the request and return to the configured recovery callback. Test any custom email-template changes end to end. The flow is:

1. Choose **Forgot password?**, enter an address, and request recovery.
2. The UI gives a generic response whether or not the address belongs to a recoverable account.
3. Open the email link in the initiating browser.
4. Enter and confirm a new password.
5. The app updates the password, signs out the current session, and asks you to sign in again.

Recovery here changes an AvailaRoom email/password credential. It does not reset the user's Google or Microsoft password.

An absent registration form is not an Auth-level signup restriction. Depending on project settings, first-time OAuth sign-in or a direct Auth request can create an Auth user. That user still has no campus membership. If you need to prevent unwanted Auth accounts as well, configure provider audience/tenant restrictions and a reviewed [Before User Created hook](https://supabase.com/docs/guides/auth/auth-hooks/before-user-created-hook). A creation hook does not replace continuing membership checks. Disabling all new Auth signups also affects first-time OAuth users, so test the intended onboarding policy deliberately.

## 8. Approve the first test account

Sign in once. You should see **Access approval required**. In Supabase → Authentication → Users, find the account and copy its UUID. Verify the person against the institutional roster and the intended provider/tenant before granting access.

Run this in the trusted SQL Editor, replacing the UUID placeholder:

```sql
insert into public.memberships (user_id, role, status)
values ('REPLACE_WITH_VERIFIED_AUTH_USER_UUID'::uuid, 'student', 'active')
on conflict (user_id) do update
set role = excluded.role, status = excluded.status;
```

Return to AvailaRoom and choose **Check access again**. The account must enroll or verify TOTP before its approved student dashboard opens. Deliberately substitute `instructor`, `security`, or `admin` only for a verified account that requires that access. The role is an application role; it does not make the person a PostgreSQL administrator.

To suspend that account:

```sql
update public.memberships
set status = 'suspended'
where user_id = 'REPLACE_WITH_AUTH_USER_UUID'::uuid;
```

The UI rechecks access during relevant session/focus changes. More importantly, operational campus-table policies call the active-membership helper on each data request. Previously downloaded data cannot be recalled. The owner can still read their limited self-profile record after suspension.

Keep a record of approvals and role changes. This initial foundation does not include a role-management UI, approval workflow, or administrative audit-log table. Never copy authorization values from user-editable `user_metadata`; see [Supabase user management](https://supabase.com/docs/guides/auth/managing-user-data).

## 9. Understand the error and session behavior

The controller catches returned SDK errors and thrown failures, maps codes to safe messages, and blocks repeat submissions. Network requests have a timeout. Raw provider descriptions, database messages, passwords, tokens, and complete callback URLs are not rendered or logged by this integration.

| Situation | Expected behavior |
| --- | --- |
| Missing or invalid public config | Sign-in controls disabled; no dashboard fallback |
| Wrong password, nonexistent account, unconfirmed email | Generic failure, without an account-existence result |
| Cancelled/denied provider consent | Safe retry message |
| Expired/replayed code or missing PKCE verifier | Start sign-in again |
| Network failure or request rate limit | Recoverable connection/wait message |
| Project email sending rate limit | Distinct email-quota message, no account-lock claim, no automatic retry or guessed reset time; inspect Auth rate limits and SMTP |
| Identity exists but membership is absent | Approval-pending screen |
| Membership suspended | No dashboard role |
| Membership query fails | Access error; no newly granted access |
| Late response after logout | Cannot restore the logged-out dashboard |

The SDK auth-event callback does not await database work; the controller schedules access checks outside it. Callback initialization is shared so React StrictMode does not exchange the same code twice. Keep this structure when adding features.

Sign-out uses `scope: 'local'`: other browser/device sessions are not intentionally signed out. On a network failure, local access is cleared and the UI reports that server revocation could not be confirmed. Issued access tokens can remain valid until expiry, so suspension must also be enforced in database policies. See [Supabase sign-out semantics](https://supabase.com/docs/guides/auth/signout).

Review and configure Auth rate limits before an open rollout. CAPTCHA integration is a separate task if required; do not enable a mandatory CAPTCHA without implementing its token flow. MFA enrollment/challenge and verified TOTP AAL2 are implemented for all approved roles in the application and operational database policies. Hosted enrollment and enforcement still require verification. Do not assume a Google/Microsoft MFA prompt or a passkey establishes the required Supabase TOTP assurance. See [Supabase MFA](https://supabase.com/docs/guides/auth/auth-mfa).

## 10. Run automated checks and complete live tests

From the repository root:

```bash
pnpm test
pnpm run typecheck
pnpm run build
```

The unit suite covers configuration boundaries, approval states, safe errors, callback deduplication, redirect rejection, logout races, and recovery behavior using a controlled Auth gateway. It is regression coverage for the application controller; it does not log in to Google or Microsoft. The separate [disposable integration suite](MULTI_ACCOUNT_E2E.md) exercises actual local password/TOTP sessions, live membership suspension/restoration, scoped logout and refresh-token revocation. It does not validate the hosted provider, recovery email or passkey configuration.

For SQL security tests, use an isolated, empty PostgreSQL database named `availaroom_auth_test`, with `psql` installed. Supply only disposable local/CI credentials:

```bash
export AVAILAROOM_TEST_DATABASE_URL='postgresql://postgres:local-test-only@127.0.0.1:5432/availaroom_auth_test'
bash scripts/test-database.sh
```

The runner refuses a different database name or an existing Auth schema. It creates test roles and fixtures; do not point it at a production database server. Recreate the disposable instance/database before rerunning. The [database guide](../supabase/README.md) describes the real PostgreSQL grants/RLS/trigger assertions and their limits.

After configuring a hosted staging project, record actual results for this matrix:

| Test | Required result |
| --- | --- |
| Google and Microsoft allowed account | Identity established; pending until approved |
| Microsoft account outside the configured tenant | Provider access denied |
| Cancel provider consent | Safe message; no dashboard |
| Invalid email/password | Generic failure; no access |
| Recovery for an unknown address | Generic response; no account enumeration |
| Recovery for a provisioned email account | Delivery, callback, password update, then sign-in all work |
| Expired/replayed callback or different browser | Safe restart; no session created from the invalid exchange |
| Refresh after sign-in | Session and membership revalidated; only assigned dashboard opens |
| Sign out, then browser Back/reload | Protected screen stays inaccessible |
| Missing membership | Pending approval |
| Suspended membership with an existing session | No active role; protected future data requests denied |
| User metadata claims `role: 'admin'` | No promotion or new access |
| Direct API update to membership | Denied, including from an application-admin account |
| User A requests/updates user B's profile | No access to B's row |
| SQL-looking profile text in a permitted update | Stored as text; no statement execution or role change |
| Network interrupted during login/recovery/logout | Safe error or local logout; no false success claim |

Use test accounts and authorized staging endpoints. Do not paste access tokens into issues, screenshots, or shared logs. A green build or mocked Auth test does not establish that hosted OAuth, SMTP, tenant restrictions, or database settings are correct.

## 11. SQL injection review and ongoing rules

The implemented membership lookup fixes the table and columns and passes the UUID through a structured filter:

```ts
client.from('memberships')
  .select('user_id, role, status')
  .eq('user_id', userId)
  .maybeSingle()
```

It does not build a SQL string from email, password, role, or URL input. Password verification goes to Supabase Auth, not a custom password table. The migration's functions contain fixed SQL, use an explicit search path, and do not use dynamic `EXECUTE`. The profile trigger has only the narrowly defined insertion task.

PostgREST uses parameterized generated queries. RLS independently decides which rows an authenticated request may reach; preventing SQL injection does not grant authorization. See [PostgREST prepared statements](https://docs.postgrest.org/en/stable/references/configuration.html#db-prepared-statements) and [OWASP SQL injection prevention](https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html).

Keep those properties as you expand the app:

- Pass values using structured `.eq()`, `.insert()`, `.update()`, or typed RPC arguments. Never concatenate user input into SQL.
- Keep table, column, sort, and operation choices fixed or allowlisted. Parameters protect values, not arbitrary SQL identifiers or keywords.
- Avoid interpolating untrusted input into raw PostgREST `.or()`/filter grammar. Filter manipulation and SQL injection are different risks, and both can undermine assumptions.
- Prefer security-invoker functions. Review any elevated function for its callers, ownership checks, privileges, and search path.
- Run cross-user and role-escalation tests for each new table, operation, and RPC.

The SQL fixture checks that a bound SQL-looking string remains data. It does not scan a live hosted service, verify provider token validation, or prove that future query code cannot introduce a vulnerability.

## 12. Grow into a persistent, scalable campus system

The login foundation provides an indexed, UUID-based membership lookup. Scalability of the complete booking product still requires persistent data modeling, concurrency control, and workload testing.

| Next data model | Controls to design and test |
| --- | --- |
| Campuses, buildings, rooms | Stable UUIDs, foreign keys, unique room identifiers within their campus/building |
| Reservations and class occurrences | Owner/room foreign keys, validated time ranges, explicit statuses, indexed lookup paths |
| Staff assignments | Building/campus scope independent of the broad application role |
| Approval and audit events | Trusted writes, actor UUID, timestamp, action, target, and controlled retention |

Use `timestamptz` for concrete reservation instants, keep database/application exchange consistent in UTC, and render schedules with `Asia/Manila`. Store a separate institutional timezone when it is part of the scheduling rules; `timestamptz` does not preserve the original zone name. See [PostgreSQL date/time types](https://www.postgresql.org/docs/current/datatype-datetime.html).

Enforce booking conflicts in the database. A client-side “room is free” check followed by an insert is vulnerable to two people booking simultaneously. For fixed slots, a suitable unique constraint may be sufficient. For variable intervals, design a room-specific exclusion constraint over a timestamp range, usually with `btree_gist`, and a transaction that respects the intended booking statuses. Handle conflicts as a normal “room just became unavailable” outcome. Test concurrent attempts and adjacent bookings. See [PostgreSQL range constraints](https://www.postgresql.org/docs/current/rangetypes.html#RANGETYPES-CONSTRAINT).

Every new campus table needs explicit grants and RLS policies for each operation, using ownership, active membership, assigned scope, and allowed transitions. Reuse `private.current_app_role()` where appropriate; do not copy the browser's current role into an unchecked request. Public availability can expose a limited view without exposing student identities or reservation details.

Page large lists, select only required columns, index actual filter/join/RLS paths, and measure query plans against representative data. Use connection pooling for future server workloads that make direct database connections. Increase compute or introduce replicas only after measuring a specific bottleneck. Browser Data API requests do not need a database password or a new direct database connection string in the frontend.

Before production, choose backup/recovery coverage appropriate to the institution, test a restore into an isolated project, monitor Auth/database failures without recording credentials, and load-test login and peak booking traffic. Backup and point-in-time recovery availability depend on the chosen service/plan; verify the project's configuration. See [Supabase backups](https://supabase.com/docs/guides/platform/backups).

This SPA persists its session in browser storage. JavaScript running on the origin can access those bearer credentials, so retain React's escaping, avoid untrusted HTML, review dependencies, and configure an appropriate Content Security Policy and security headers at the host. If future requirements demand sessions hidden from frontend JavaScript, evaluate a backend-for-frontend with HttpOnly secure cookies, explicit CSRF protection, and server-side authorization. That is an architectural change, not an environment-variable switch.

Complete institutional privacy/support documentation, staff MFA, persistent business rules, restore testing, and the hosted test matrix before releasing the app for real campus operations.
