# Approved account sign-in and authenticator setup

Every active membership (student, instructor, security, admin) now requires a verified TOTP authenticator before its dashboard opens, after any first-factor method. Google and Microsoft use the existing OAuth configuration. A passkey is a first factor, not a substitute for the required authenticator. Approval is still determined by the existing membership UUID; no users or roles are created or changed by this release.

See [ACCOUNT_SECURITY.md](ACCOUNT_SECURITY.md) for configuration, password setup, recovery, passkeys and rollout limitations. To approve staff, verify their identity and role via the institution, have them sign in once, then use the trusted Table Editor to assign their exact Auth user UUID an appropriate active membership. Do not grant admin to ordinary staff. All real operations must enforce roles and MFA on the backend, not just the UI.
