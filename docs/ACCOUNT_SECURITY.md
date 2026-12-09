# AvailaRoom account security and release setup

## Existing accounts
The current hosted project has two confirmed OAuth users; neither has a configured password or enrolled MFA factor at the time of inspection. Keep their existing Auth UUIDs and membership rows. Do not create duplicate users, edit password hashes, set shared passwords, or store credentials in GitHub.

1. Sign in using the same Google or Microsoft identity and complete the required authenticator enrollment (scan QR or enter the setup key).
2. In the dashboard profile menu, open Settings > AvailaRoom password and set a unique password for the same email account. The app rechecks approved membership and TOTP, uses Auth.updateUser, then signs out locally. If the server requires reauthentication, sign in again or use the recovery flow.
3. Sign in manually using the confirmed email and new password, then enter the authenticator code.
4. To recover a forgotten password, open Forgot password, submit the same email, open the recovery link in the same browser and complete any already-enrolled authenticator challenge. A URL query alone cannot grant recovery mode. After password update, sign in again. Recovery screen reload requires a new recovery link. Unknown emails receive a generic acknowledgement.

Verify Email provider, confirmation settings, password policy (12+ characters, leaked-password protection if available), SMTP delivery, recovery email template and the existing exact callback URL allowlist. Default hosted SMTP may restrict recipients; configure custom SMTP for production. Do not share tokens, passwords or codes. Remember me means remember the email only, not the password; Supabase's existing session persistence is unchanged.

## Mandatory authenticator
All approved roles must have a verified TOTP session (AAL2, current TOTP authentication method and enrolled factor) before accessing the dashboard. This also applies to Google, Microsoft, password and passkey sign-in. Existing verified factors are not removed automatically. First enrollment replaces only abandoned unverified TOTP factors. Lost-device recovery requires a verified administrator procedure. QR data is rendered only as an image; setup keys remain in mounted UI state. Enable Authenticator/TOTP enrollment and verification in Supabase Auth settings.

## Experimental passkeys
The pinned SDK supports native WebAuthn and is explicitly opted in. In Supabase Dashboard > Authentication > Passkeys, enable passkeys. For local development set RP display name AvailaRoom, RP ID localhost, and allowed origin http://localhost:8443 (no path). Keep the production RP ID stable and use HTTPS; changing RP ID invalidates registered passkeys. Use a separate staging project for a different RP ID. After completing TOTP, open dashboard Settings > Passkey > Add passkey. Sign out and choose Continue with a passkey; the device's WebAuthn prompt is handled by the SDK. TOTP is still required. Feature availability and credentials must be validated against the actual hosted project; no API keys or admin secrets belong in the client.

## Release boundaries
The Supabase connector does not expose Auth management configuration, so passkey enablement, SMTP, provider flags and TOTP settings have not been modified. Browser/UI and controller tests use isolated fictional identities, not real account owners or real authenticator secrets. The backend booking policies currently require AAL2 for administrator review only; the mandatory all-role dashboard gate must be complemented by restrictive RLS/verified JWT assurance for operational data before production. Do not tighten live policies before deploying and testing this enrollment flow. Existing role ownership and grants are unchanged. Terms and privacy dialogs contain interim factual notices, not institution-approved legal documents; have QCU approve final wording before release.

## Staged operational database enforcement

The exact hosted reservation migration is now versioned in the repository. `supabase/rollout/require_totp.sql` adds restrictive signed AAL2/TOTP AMR policies on buildings, rooms, reservations and room_busy_slots, retains own membership/profile lookup for onboarding, and consolidates permissive reservation update policies without expanding privileges. CI verifies it on a disposable database. Neither approved account had verified TOTP at inspection; do not deploy these policies to the live project before actual enrollment and recovery testing. Once ready, record a generated migration version and synchronize it to GitHub. This token-based enforcement does not instantly detect factor revocation.
