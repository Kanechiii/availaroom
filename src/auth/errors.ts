export function errorCode(error: unknown): string {
  if (!error || typeof error !== "object") return "unknown";
  const value = error as { code?: unknown; name?: unknown };
  return typeof value.code === "string"
    ? value.code
    : typeof value.name === "string"
      ? value.name
      : "unknown";
}

export function publicAuthError(
  error: unknown,
  fallback = "We could not complete that request. Please try again.",
): string {
  const code = errorCode(error);
  const status =
    error && typeof error === "object" ? (error as { status?: unknown }).status : undefined;
  // A project-wide email quota is not an invalid-password attempt or an
  // account lock. Do not invent a reset time: the server owns the quota.
  if (code === "over_email_send_rate_limit") {
    return "The email sending limit has been reached. Wait before requesting another email. If this continues, contact your administrator.";
  }
  if (
    status === 429 ||
    ["over_request_rate_limit", "over_sms_send_rate_limit"].includes(
      code,
    )
  ) {
    return "Too many attempts. Please wait a moment before trying again.";
  }
  if (
    ["invalid_credentials", "user_not_found", "email_not_confirmed", "user_banned"].includes(code)
  ) {
    return "Unable to sign in with those details. Check your credentials and account confirmation, or contact your administrator.";
  }
  if (["access_denied", "user_cancelled"].includes(code))
    return "Sign-in was cancelled or denied. You can try again.";
  if (
    [
      "flow_state_expired",
      "flow_state_not_found",
      "bad_code_verifier",
      "validation_failed",
      "otp_expired",
      "pkce_verifier_missing",
      "pkce_code_verifier_not_found",
      "AuthPKCECodeVerifierMissingError",
      "AuthPKCEGrantCodeExchangeError",
    ].includes(code)
  ) {
    return "This sign-in link has expired or was opened in a different browser. Start sign-in again.";
  }
  if (
    [
      "AuthSessionMissingError",
      "session_not_found",
      "refresh_token_not_found",
      "refresh_token_already_used",
    ].includes(code)
  ) {
    return "Your session has ended. Please sign in again.";
  }
  if (
    [
      "provider_disabled",
      "provider_email_needs_verification",
      "bad_oauth_callback",
      "oauth_provider_not_supported",
    ].includes(code)
  ) {
    return "This sign-in method is unavailable. Try another method or contact your administrator.";
  }
  if (["mfa_invalid_code", "mfa_verification_failed", "mfa_challenge_expired", "mfa_not_verified"].includes(code)) {
    return "Verification failed. Enter the current six-digit authenticator code and try again.";
  }
  if (code === "mfa_existing_factor") return "An authenticator is already configured. Check your existing devices or contact your administrator.";
  if (code === "passkey_disabled") return "Passkey sign-in is not enabled for AvailaRoom yet. Use another sign-in method.";
  if (code === "passkey_unsupported") return "This browser or connection does not support passkeys. Use another sign-in method.";
  if (["NotAllowedError","ERROR_CEREMONY_ABORTED","ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY","webauthn_challenge_expired","webauthn_challenge_not_found","webauthn_verification_failed","webauthn_credential_not_found","webauthn_credential_exists","too_many_passkeys"].includes(code)) {
    return "The passkey request could not be completed. Try again or use another sign-in method.";
  }
  if (["reauthentication_needed","reauthentication_not_valid"].includes(code)) return "Please sign in again or use Forgot password to change your password securely.";
  if (["weak_password", "same_password"].includes(code))
    return "Choose a different password with at least 12 characters that meets the account security policy.";
  if (["TypeError", "AbortError", "TimeoutError", "AuthRetryableFetchError"].includes(code)) {
    return "Unable to connect. Check your connection and try again.";
  }
  // Never show provider error descriptions, SQL details, tokens, or arbitrary exception messages.
  return fallback;
}
