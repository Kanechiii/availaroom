# Staff account onboarding and sign-in

The same Google, Microsoft (Azure), and existing email/password sign-in methods work for all four approved roles. The trusted membership row keyed by the Supabase Auth user UUID is the only source of dashboard access. New accounts have no campus access until approved. No email-domain guess, user metadata, URL query, or browser role picker assigns permissions.

| Membership role | Dashboard | Additional requirement |
| --- | --- | --- |
| student | Student | Active membership |
| instructor | Instructor | Active membership |
| security | Campus Security | Active membership and Supabase AAL2 |
| admin | Administrative Personnel (operations admin) | Active membership and Supabase AAL2 |

Do not assign admin to ordinary personnel. A separate least-privilege personnel role would require an explicit permission model. Instructors remain on the existing approved-account flow; no new MFA requirement for them in this stage.

## Approve a real staff member

1. Verify the person's employment, job responsibilities, identity and exact provider account through a trusted QCU channel.
2. Have the staff member sign in once through AvailaRoom. Access approval required is expected.
3. In Supabase Authentication > Users, locate that person's verified account and copy its UUID. Verify the account and its linked identities before assigning privileges.
4. As the trusted database operator (never through the browser), use a parameterized administrative operation or the Table Editor to create/update that exact memberships row with the approved role and active status. Do not authorize by email text alone or promote a student just to test.
5. The staff member selects Check access again. For security/admin, enable TOTP enrollment and verification in Supabase Auth settings if not already enabled. Complete the authenticator challenge before entering the dashboard.

Security/admin users without a verified factor explicitly start TOTP setup, enter the one-time setup key in a private authenticator app, and verify the current six-digit code. Existing verified TOTP factors are offered for challenge. Unfinished unverified TOTP factors can be replaced on an explicit setup restart; existing verified factors are never automatically removed. If a different factor is verified or the device is lost, use a verified institutional recovery procedure with an authorized operator. Do not log or share setup keys or codes.

The UI gate uses the Supabase SDK's assurance level after verified identity and membership. The database remains the authority for real operations; the hosted reservation approval policy already requires admin plus AAL2. Other prototype operational controls are not live writes. Future security/administrative APIs must also enforce the appropriate role, scope and AAL2 server-side; the UI alone is not a security boundary. The same personal Microsoft tenant URL and Google configuration are retained.

## Tests and limitations

Authentication regression tests cover instructor OAuth callback, security/admin challenge, enrollment and failure, role suspension, downgrade and sign-out races. The Chromium audit uses a separate fictional test context to inspect the three role dashboards and MFA gate; query parameters in that fixture are never part of production authentication. Live staff OAuth and authenticator testing requires approved real staff identities and an enabled Supabase MFA configuration. No real memberships are changed by this PR. The hosted reservation schema from the earlier work remains a separate migration synchronization and frontend integration task.
