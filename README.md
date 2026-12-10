# AvailaRoom

Campus room availability, reservations, academic schedules, room inspections, relocations, notifications and administration for Quezon City University.

## Development and verification

Use Node.js 22, pnpm 10.34.3, and the committed lockfile. Pull Git LFS assets before building.

```sh
pnpm install --frozen-lockfile
pnpm run typecheck
pnpm test
pnpm run build
pnpm run test:responsive
```

The responsive suite uses an isolated loopback Vite server and Chrome/ChromeDriver. The application uses its configured Supabase gateway; a missing gateway must not substitute fixture records. The two-account integration workflow starts a disposable local Supabase stack and validates real Auth, TOTP, scoped database operations and Realtime. Never point disposable test runners or seeds at hosted data.

## Access and campus records

Account access requires a confirmed identity, active assigned membership and verified TOTP. Google, Microsoft, password and passkey sign-in all retain the authenticator requirement. Administrators retain room and building registration, editing and archival controls. Reservation approval and safety restrictions remain server-enforced. Do not change role permissions, membership or recovery settings to bypass authentication.

The owner-designated physical building and room reference is in [reference/campus-reference.json](reference/campus-reference.json). It is not a live availability source. Verify physical room inventory and capacities with the campus data owner before official operation. Unknown capacities remain null. Campus map positions must use verified anchors.

## Deployment and recovery

- Use the dedicated protected staging project. Keep the existing hosted project separate. Do not change applied migrations or repair the migration ledger without reconciliation and separate authorization.
- Require successful CI on the exact reviewed main commit. Run the protected [staging frontend package workflow](.github/workflows/staging-frontend-package.yml) using that commit and the approved migration digest from the successful migration rollout. The reviewed migration set is unchanged by frontend-only changes.
- Keep environment secrets in the protected environment, never in source or logs. The frontend receives only the staging publishable key. Validate the actual configured site/callback origins, OAuth providers, SMTP, passkey origin, session settings and MFA.
- Verify the downloaded artifact digest and file manifest; run `node scripts/staging-artifact.mjs verify <extracted-package> <approved-sha>`. Publish only the verified site files to the protected staging project. Preserve the current working deployment until routing, assets and protection have been verified on the new candidate.
- Validate the authenticated workflows and independent sessions on the actual candidate. The guarded hosted browser runner must be updated to the candidate's reviewed commit and asset before use. Do not run remote reset or seed operations.
- Keep sanitized evidence and verified rollback artifacts. A frontend rollback must remain schema-compatible. Hosted backup restoration, database changes and production promotion require separate authorization. Keep real user data out of test fixtures.

Detailed operating procedures and prior verification evidence are retained in the repository's reviewed history, not in the working tree: [deployment](https://github.com/Kanechiii/availaroom/blob/b4c566fe61cfb82c8cc24cc8957250c7ac9fe7d4/docs/STAGING_DEPLOYMENT.md), [Auth configuration](https://github.com/Kanechiii/availaroom/blob/b4c566fe61cfb82c8cc24cc8957250c7ac9fe7d4/docs/SUPABASE_AUTH_SETUP.md), [hosted acceptance](https://github.com/Kanechiii/availaroom/blob/b4c566fe61cfb82c8cc24cc8957250c7ac9fe7d4/docs/HOSTED_ACCEPTANCE.md), [disposable integration](https://github.com/Kanechiii/availaroom/blob/b4c566fe61cfb82c8cc24cc8957250c7ac9fe7d4/docs/MULTI_ACCOUNT_E2E.md), [recovery](https://github.com/Kanechiii/availaroom/blob/b4c566fe61cfb82c8cc24cc8957250c7ac9fe7d4/docs/BACKUP_RECOVERY.md), [monitoring](https://github.com/Kanechiii/availaroom/blob/b4c566fe61cfb82c8cc24cc8957250c7ac9fe7d4/docs/OPERATIONS_MONITORING.md). Historical commit IDs and recorded results in these procedures must be reconciled with the current candidate; they do not authorize production release.
