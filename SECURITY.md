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

The manual Frontend security headers workflow runs the same audit on the default branch. It checks the landing page and callback route without following redirects or reading response bodies. An access-protected response is blocked, not evidence of a passing application. The `--vercel-config` output is a project configuration fragment, not a complete Build Output API configuration. The offline staging frontend package now includes a reviewed `vercel-output-config.json` alongside `site/` and `manifest.json`. Package format 2 binds the exact configuration bytes and SHA-256 to the source revision. Verification also compares the configuration against the reviewed generator, so recomputing a modified manifest cannot authorize weaker rules. For prebuilt release preparation, copy only the verified contents of `site/` to `.vercel/output/static/` and the exact verified `vercel-output-config.json` to `.vercel/output/config.json`; keep the manifest outside public static files. Do not replace the configuration with the fragment or reuse a previous package format. The routing serves the root and exact authentication callback, retains filesystem assets, and does not rewrite missing assets to HTML.

**Release approval:** Package creation and verification are offline preparation only. Do not run Vercel deployment, promotion, database apply or change deployment protection until explicitly authorized for the reviewed revision and target. Confirm the intended Vercel project and rollback deployment, preserve Standard Protection for the primary domain, and test the deployed candidate's actual headers and callback behavior before promotion.

The baseline covers framing, object and base restrictions, MIME sniffing, referrer privacy, HSTS and non-cacheable callback responses. It is not a complete script-source CSP or penetration test. Stage and verify header changes on a reviewed candidate, including authentication, passkeys, TOTP, Realtime, animations and mobile layouts, before production promotion. Retain compatible rollback and existing stricter protections. Do not disable deployment protection to make the probe pass.

## Session-revocation upgrade

The reviewed session migration is `20261211054459_require_live_totp_session.sql`. It changes the existing authorization gate to require the caller-owned Auth session and verified TOTP factor, without changing application tables or granting access to Auth tables. The pinned disposable CLI upgrade verifies the exact source migration and tests both populated and fresh browser fixtures. SQL-only fixtures explicitly model session IDs and factor state.

For an existing staged database, run **Staging migration rollout** on the exact reviewed main SHA with mode `plan` and scope `session-revocation-plan`. It requires the exact prior ledger and security catalog, and it must report only the session migration as pending. Apply is intentionally blocked for that scope pending a reviewed staging recovery procedure. Do not run the historical test-only candidate against a hosted database. Do not repair a divergent ledger or replay earlier migrations blindly. Before any apply, reconcile schema and history, verify a restorable backup, and agree on a maintenance window and forward recovery migration. After staged application, verify provider sign-in, password recovery, passkeys, TOTP, all four role boundaries, active session continuity, revoked-session denial and live advisors. Realtime and Auth provider acceptance need separate verification. CAPTCHA and leaked-password screening are deferred controls, not a claim that they are enabled.

## Dependency integrity and vulnerability review

The required **Dependency audit** job verifies that both application and Playwright manifests match their committed lockfiles using a frozen pnpm installation in lockfile-only mode and a clean npm installation. Lifecycle scripts are disabled for these checks, and any change to the reviewed dependency manifests or lockfiles fails the job. It then audits both complete locked dependency sets, including development dependencies, at moderate severity and above. Newly introduced known vulnerabilities at that threshold therefore fail the same mandatory check as existing ones. No advisory allowlist, warning-only mode, or failure suppression is used.

GitHub's separate PR dependency-graph comparison is not yet available: the reviewed action returned HTTP 403 from the dependency-review API. The independent lockfile gate does not rely on that API and is not a substitute for GitHub's dependency graph, change visualization, license review, or complete alert inventory. Enable and verify the dependency graph and security settings in the repository dashboard before reintroducing a separate graph-based review. Major dependency upgrades still require compatibility and full integration tests. Neither audit proves every dependency is safe.
