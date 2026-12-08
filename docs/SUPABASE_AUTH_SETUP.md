# Connect AvailaRoom to Supabase, Google, and Microsoft

This guide sets up the authentication and authorization foundation in this branch. It replaces the simulated login with Supabase Auth and checks a trusted database membership before opening a dashboard. It also explains the account settings that must be configured outside the repository.

**The repository changes do not create or connect a hosted Supabase project by themselves.** The provider audiences, credentials, and app URL must be configured by the project owner. Complete the staging checks below before treating sign-in as ready for real users.

**For personal-account testing, proceed with the existing login implementation.** Use Google External/Testing and the personal Microsoft configuration in sections 5–6. The application has no hard-coded school email restriction. Keep the existing migration, PKCE flow, RLS, and membership approval; approve only your verified test UUID as `student`. School-only provider restrictions can be configured later for campus deployment.

The existing room reservations, schedules, notifications, and profile preferences still include browser-side prototype data. This change does not turn those features into a persistent campus booking service.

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

For a new staging project, open **SQL Editor** and run the complete contents of:

```text
supabase/migrations/202612080001_auth_foundation.sql
```

Review an existing project's schema before applying it: the migration creates named tables, policies, functions, and an Auth trigger. It is not designed to overwrite an unrelated existing `profiles` or `memberships` table. Run it as the trusted migration operator. If you later adopt the Supabase CLI, reconcile its migration history with migrations already applied through SQL Editor.

If this migration has already been applied successfully, continue to configuration. Changing OAuth audiences or redirect URLs does not require rerunning it or deleting existing users.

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

If `pnpm` is not recognized, you can use npm for this local test instead. From the repository directory, install dependencies with `npm install --package-lock=false`, create/edit `.env.local` as above, then run:

```powershell
npm run dev -- --host localhost --port 8443 --strictPort
```

The extra `--` passes the options to Vite. The repository and CI still use `pnpm-lock.yaml`; npm does not reproduce that lockfile's exact resolution. A permanent package-manager migration should update the lockfile and CI together.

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

Copy the provider callback from your Supabase project's Google/Azure provider settings. For this hosted-project setup, keep that Supabase callback in both provider registrations even though AvailaRoom runs on localhost. The local `/auth/callback` belongs in Supabase's redirect allowlist.

For a hosted staging or production website, replace the local app origin with its real HTTPS origin in `VITE_APP_URL`, Site URL, and both app redirect entries. The provider callback still belongs to the corresponding Supabase project. Use exact production entries, without broad wildcard domains. Supabase documents how `redirectTo`, Site URL, and the redirect allowlist interact in [Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls).

Configure the web host to serve the app's `index.html` when `/auth/callback` is requested. A successful provider login followed by a hosting 404 usually means that the SPA fallback is missing. Verify the callback by navigating directly to it on the deployed host; an app error about an incomplete sign-in is acceptable for this check, a hosting 404 is not.

The code uses PKCE and exchanges the callback code once. It removes authentication parameters from the URL and accepts no arbitrary `next` destination. Complete OAuth and email recovery in the same browser and device where you started the request: PKCE requires that browser's stored verifier. Test Google and Microsoft sequentially; overlapping sign-in flows can overwrite that verifier. Supabase's callback codes are short-lived and single-use. See [PKCE flow](https://supabase.com/docs/guides/auth/sessions/pkce-flow).

## 5. Enable Google sign-in

1. In Google Cloud, select the intended project and open **Google Auth Platform**.
2. Configure branding, support details, and audience. For personal Gmail testers, choose **External** and keep publishing status **Testing**. Add the intended test addresses under Test users where applicable. Google exempts basic name/email/profile sign-in from its test-user-list restriction; adding a test user does not fix a redirect mismatch.
3. Configure only the identity scopes: `openid`, `userinfo.email`, and `userinfo.profile`.
4. Create an OAuth client of type **Web application**.
5. Add `http://localhost:8443` and the intended hosted app origin under **Authorized JavaScript origins**.
6. Add the Supabase callback from the table above under **Authorized redirect URIs**.
7. In Supabase → Authentication → Providers → Google, save the client ID and secret and enable the provider.
8. Try **Continue with Google** using an allowed test account.

Reference: [Supabase Google setup](https://supabase.com/docs/guides/auth/social-sign-in/auth-google).

Use External for this app's future multi-user testing. Google's separate **Personal** audience is limited to the creator's Google account and cannot later be converted to External/Internal. **Internal** is suitable only when a Workspace organization's members are the intended audience; it will exclude a personal Gmail account. See [Google audience settings](https://support.google.com/cloud/answer/15549945).

### Fix Google `Error 400: redirect_uri_mismatch`

1. Open **error details** on Google's error page and find the actual `redirect_uri` and OAuth `client_id` used by that request. Do not share the full authorization URL or any code/token parameters.
2. In Google Auth Platform → **Clients**, open that same Web application's client. Confirm its client ID is the one saved in Supabase's Google provider settings.
3. Under **Authorized redirect URIs**, save the exact Supabase callback from section 4. Scheme, hostname, path, port, case, and trailing slash must match the request. Updating a different client's redirect or only the JavaScript origins will not correct this error.
4. Save the settings, return to AvailaRoom, and start a new Google sign-in. If the request names a different Supabase project, first align `.env.local` and the provider registration with the intended staging project, then restart Vite.

Google documents this exact-match requirement in [OAuth web-server errors](https://developers.google.com/identity/protocols/oauth2/web-server#redirect-uri-mismatch). There is no reason to revert the app or disable PKCE for this error.

The Google `hd` request parameter is only a sign-in hint. Do not use a client-side email-suffix check as proof of current campus membership. The trusted membership approval remains required; the app does not infer privileges from provider profile fields. See [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect).

## 6. Enable Microsoft sign-in

Choose matching settings on both sides:

| Intended users | Entra supported account types | Supabase Azure Tenant URL |
| --- | --- | --- |
| Personal accounts for this test | Personal Microsoft accounts only | `https://login.microsoftonline.com/consumers` |
| Personal plus work/school accounts | Accounts in any organizational directory and personal Microsoft accounts | `https://login.microsoftonline.com/common` |
| School-only deployment, later | Accounts in this organizational directory only | `https://login.microsoftonline.com/YOUR_TENANT_ID` |

1. In Microsoft Entra ID → **App registrations**, select or create the test application with the chosen supported account types. Changing Supabase's tenant URL alone does not change the registration's audience.
2. Register the Supabase callback from section 4 as a **Web** redirect URI.
3. Copy the **Application (client) ID**.
4. Create a client secret. Copy its **Value**, not its Secret ID, and record its expiry for rotation.
5. In Supabase's **Azure** provider, save that client ID and secret, set the matching Azure Tenant URL from the table, and enable the provider. Keep provider secrets out of `.env.local` and all `VITE_*` variables.
6. Retain the recommended optional claims in the Entra application manifest: `email` and `xms_edov` for `idToken`; `xms_edov` for `accessToken`. Back up the manifest first and preserve unrelated entries.
7. Test **Continue with Microsoft** with the intended personal Microsoft account. If Microsoft offers both personal and work/school identities, choose the personal identity for the `consumers` configuration.

For an existing school-only registration, Microsoft documents backing up **App registrations → application → Manifest** and changing `signInAudience` to `PersonalMicrosoftAccount` (personal only) or `AzureADandPersonalMicrosoftAccount` (both). Other registration properties can block that change. If you need to preserve a campus registration or validation fails, create a separate personal-test registration and use its client ID/secret in staging Supabase. See [change supported accounts](https://learn.microsoft.com/en-us/entra/identity-platform/howto-modify-supported-accounts).

The implementation uses provider ID `azure` and requests the required `email` scope. Supabase recommends `xms_edov` to identify verified email domains. Reference: [Supabase Azure/Microsoft setup](https://supabase.com/docs/guides/auth/social-sign-in/auth-azure).

For a later school-only rollout, obtain the actual Directory (tenant) ID and consent requirements from the institution's administrator. Do not derive a tenant ID from an email domain.

### Investigate Microsoft `AADSTS50139`

Microsoft identifies this as `SessionMissingMsaOAuth2RefreshToken`: an invalid session with a missing external refresh token. The screenshot alone does not establish its cause or prove a redirect error. See [Microsoft's error reference](https://learn.microsoft.com/en-us/entra/identity-platform/reference-error-codes).

- **After clicking Microsoft in AvailaRoom:** verify the audience/tenant pairing above. Open a new InPrivate/Incognito window, visit `http://localhost:8443/`, and start a fresh sign-in there. Complete it in that same window; do not reuse an old authorization or callback link. This isolates an existing browser session as a possible cause; it is not a guaranteed fix.
- **While entering the Azure/Entra setup portal:** troubleshoot that portal sign-in separately. Personal end-user support does not grant permission to register applications. You still need access to an Entra tenant and an appropriate application-management role; see [Microsoft registration prerequisites](https://learn.microsoft.com/en-us/entra/identity-platform/quickstart-register-app).
- **If it persists:** record the error code, request/trace ID, correlation ID, timestamp, and which stage failed. Share those diagnostics without passwords, secrets, tokens, or full sign-in URLs.

Keep the existing `email` scope. Adding `offline_access` is not a documented fix for this session error; provider refresh tokens for Microsoft APIs are separate from the Supabase application session. The optional email-verification claims above are a security recommendation, not a remedy for `AADSTS50139`.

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

Sign in once. You should see **Access approval required**: provider authentication has succeeded, but dashboard access still needs approval. In Supabase → Authentication → Users, find your verified test account and copy its UUID. For personal testing, approve only the account you control as `student`. For campus onboarding later, verify the person against the institutional roster and intended provider/tenant before granting access.

Run this in the trusted SQL Editor, replacing the UUID placeholder:

```sql
insert into public.memberships (user_id, role, status)
values ('REPLACE_WITH_VERIFIED_AUTH_USER_UUID'::uuid, 'student', 'active')
on conflict (user_id) do update
set role = excluded.role, status = excluded.status;
```

Return to AvailaRoom and choose **Check access again**. The approved student dashboard should open. Deliberately substitute `instructor`, `security`, or `admin` only for a verified account that requires that access. The role is an application role; it does not make the person a PostgreSQL administrator.

To suspend that account:

```sql
update public.memberships
set status = 'suspended'
where user_id = 'REPLACE_WITH_AUTH_USER_UUID'::uuid;
```

The UI rechecks access during relevant session/focus changes. More importantly, future campus-table policies must call the active-membership helper on each data request. Previously downloaded data cannot be recalled. The owner can still read their limited self-profile record after suspension.

Keep a record of approvals and role changes. This initial foundation does not include a role-management UI, approval workflow, or administrative audit-log table. Never copy authorization values from user-editable `user_metadata`; see [Supabase user management](https://supabase.com/docs/guides/auth/managing-user-data).

## 9. Understand the error and session behavior

The controller catches returned SDK errors and thrown failures, maps codes to safe messages, and blocks repeat submissions. Network requests have a timeout. Raw provider descriptions, database messages, passwords, tokens, and complete callback URLs are not rendered or logged by this integration.

| Situation | Expected behavior |
| --- | --- |
| Missing or invalid public config | Sign-in controls disabled; no dashboard fallback |
| Wrong password, nonexistent account, unconfirmed email | Generic failure, without an account-existence result |
| Cancelled/denied provider consent | Safe retry message |
| Expired/replayed code or missing PKCE verifier | Start sign-in again |
| Network failure or rate limit | Recoverable connection/wait message |
| Identity exists but membership is absent | Approval-pending screen |
| Membership suspended | No dashboard role |
| Membership query fails | Access error; no newly granted access |
| Late response after logout | Cannot restore the logged-out dashboard |

The SDK auth-event callback does not await database work; the controller schedules access checks outside it. Callback initialization is shared so React StrictMode does not exchange the same code twice. Keep this structure when adding features.

Sign-out uses `scope: 'local'`: other browser/device sessions are not intentionally signed out. On a network failure, local access is cleared and the UI reports that server revocation could not be confirmed. Issued access tokens can remain valid until expiry, so suspension must also be enforced in database policies. See [Supabase sign-out semantics](https://supabase.com/docs/guides/auth/signout).

Review and configure Auth rate limits before an open rollout. CAPTCHA integration is a separate task if required; do not enable a mandatory CAPTCHA without implementing its token flow. MFA enrollment/challenge and enforcement for privileged roles are also still required before sensitive production operations. Require a verified Supabase `aal2` session in the relevant RLS/API rules; do not assume a Google/Microsoft MFA prompt automatically establishes Supabase `aal2`. See [Supabase MFA](https://supabase.com/docs/guides/auth/auth-mfa).

## 10. Run automated checks and complete live tests

From the repository root:

```bash
pnpm test
pnpm run typecheck
pnpm run build
```

If using npm locally, the equivalent commands are `npm test`, `npm run typecheck`, and `npm run build`.

The unit suite covers configuration boundaries, approval states, safe errors, callback deduplication, redirect rejection, logout races, and recovery behavior using a controlled Auth gateway. It is regression coverage for the application controller; it does not log in to Google or Microsoft.

For SQL security tests, use an isolated, empty PostgreSQL database named `availaroom_auth_test`, with `psql` installed. Supply only disposable local/CI credentials:

```bash
export AVAILAROOM_TEST_DATABASE_URL='postgresql://postgres:local-test-only@127.0.0.1:5432/availaroom_auth_test'
bash scripts/test-database.sh
```

The runner refuses a different database name or an existing Auth schema. It creates test roles and fixtures; do not point it at a production database server. Recreate the disposable instance/database before rerunning. The [database guide](../supabase/README.md) describes the real PostgreSQL grants/RLS/trigger assertions and their limits.

For the first personal-account test, finish these checkpoints in order:

1. Google returns to AvailaRoom and displays **Access approval required**; verify the new account under Supabase Auth Users.
2. Approve that UUID as `student` using section 8, then choose **Check access again** and confirm the student dashboard opens.
3. Reload, sign out, and sign in with Google again. Confirm the session and access checks behave correctly.
4. Sign out and repeat with Microsoft. Inspect the actual Supabase UUID returned; approve it separately if it is a different user. Do not infer application roles from matching display names or email text.

After configuring a hosted staging project, record actual results for this matrix:

| Test | Required result |
| --- | --- |
| Google and Microsoft allowed account | Identity established; pending until approved |
| Microsoft account outside the configured audience (or school tenant, when selected) | Provider access denied |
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
