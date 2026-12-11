# Security policy

## Supported source and scope

Security fixes are reviewed against the current `main` branch of AvailaRoom. A historical commit or a successful CI run does not by itself establish that a hosted deployment is current or safe.

## Reporting a vulnerability

Please report suspected vulnerabilities privately. Use [Report a vulnerability](https://github.com/Kanechiii/availaroom/security/advisories/new) if private vulnerability reporting is available. If that option is unavailable, contact the repository owner through an established private channel and request a confidential reporting method. Do not publish vulnerability details in public issues or pull requests.

Include the affected component or version, a description of the issue and its impact, and minimal reproduction information using an isolated environment and fictional records. Remove credentials, tokens, private URLs and personal or institutional data from all evidence. Do not attempt to access other users' accounts or records, bypass deployment protection, disrupt services, or test against a hosted environment without permission.

## Handling and verification

Reported issues should be triaged privately. Changes require review and successful automated checks on the exact revision. Test authentication and authorization changes in disposable or explicitly authorized test environments before any hosted rollout. Keep credentials in protected settings and verify rollback compatibility before release.

If a credential is exposed, revoke or rotate it promptly; removing it from the current working tree is not sufficient. Notify the repository owner through a private channel.

## Frontend response security

Use Node.js 22 to run the credential-free header audit against an approved public origin:

```sh
node scripts/frontend-security-headers.mjs primary
node scripts/frontend-security-headers.mjs staging
node scripts/frontend-security-headers.mjs --vercel-config
```

The manual Frontend security headers workflow runs the same audit on the default branch. It checks the landing page and callback route without following redirects or reading response bodies. An access-protected response is blocked, not evidence of a passing application. The configuration output is a proposed Vercel project configuration header fragment, not a complete deployment configuration; for prebuilt deployments incorporate the equivalent headers into the reviewed Build Output API routing configuration while retaining all existing routes. Do not replace the existing routing rules with this fragment.

The baseline covers framing, object and base restrictions, MIME sniffing, referrer privacy, HSTS and non-cacheable callback responses. It is not a complete script-source CSP or penetration test. Stage and verify header changes on a reviewed candidate, including authentication, passkeys, TOTP, Realtime, animations and mobile layouts, before production promotion. Retain compatible rollback and existing stricter protections. Do not disable deployment protection to make the probe pass.

## Session-revocation upgrade

The reviewed session migration is `20261211054459_require_live_totp_session.sql`. It changes the existing authorization gate to require the caller-owned Auth session and verified TOTP factor, without changing application tables or granting access to Auth tables. The pinned disposable CLI upgrade verifies the exact source migration and tests both populated and fresh browser fixtures. SQL-only fixtures explicitly model session IDs and factor state.

For an existing staged database, run **Staging migration rollout** on the exact reviewed main SHA with mode `plan` and scope `session-revocation-plan`. It requires the exact prior ledger and security catalog, and it must report only the session migration as pending. Apply is intentionally blocked for that scope pending a reviewed staging recovery procedure. Do not run the historical test-only candidate against a hosted database. Do not repair a divergent ledger or replay earlier migrations blindly. Before any apply, reconcile schema and history, verify a restorable backup, and agree on a maintenance window and forward recovery migration. After staged application, verify provider sign-in, password recovery, passkeys, TOTP, all four role boundaries, active session continuity, revoked-session denial and live advisors. Realtime and Auth provider acceptance need separate verification. CAPTCHA and leaked-password screening are deferred controls, not a claim that they are enabled.
