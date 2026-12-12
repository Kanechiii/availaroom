import { useState } from "react";
import type { AuthController } from "./controller";
import type { AuthState } from "./types";

type Props = AuthState & Pick<AuthController, "changeAccountPassword" | "registerPasskey">;

export function AccountSecurity({ auth }: { auth: Props }) {
  const [password,setPassword] = useState("");
  const [confirm,setConfirm] = useState("");
  const [error,setError] = useState<string | null>(null);
  const supported = window.isSecureContext && !!window.PublicKeyCredential;
  const change = async () => {
    setError(null);
    if (password.length < 12 || password.length > 128 || password !== confirm) {
      setError("Enter a matching password of 12 to 128 characters.");
      return;
    }
    const value = password;
    setPassword(""); setConfirm("");
    await auth.changeAccountPassword(value);
  };
  return (
    <section className="account-security help-guide-list" aria-label="Sign-in security">
      <div className="help-guide-item">
        <b>Multi-factor authentication</b>
        <p>Your authenticator code is required after every sign-in.</p>
      </div>
      {(error || auth.error) && <p className="login-error-banner" role="alert">{error || auth.error}</p>}
      <div className="help-guide-item">
        <b>Passkey</b>
        <p>Use a passkey on a trusted device.</p>
        <button className="btn btn-soft" type="button" disabled={auth.busy || !supported} onClick={() => void auth.registerPasskey()}>Add passkey</button>
        {!supported && <p>Passkeys need a supported browser and a secure connection.</p>}
      </div>
      <details className="help-guide-item">
        <summary>Change password</summary>
        <p>This changes only your AvailaRoom password. You’ll sign in again after saving.</p>
        <label>New password<input type="password" value={password} onChange={e=>setPassword(e.target.value)} autoComplete="new-password" minLength={12} maxLength={128} disabled={auth.busy}/></label>
        <label>Confirm new password<input type="password" value={confirm} onChange={e=>setConfirm(e.target.value)} autoComplete="new-password" minLength={12} maxLength={128} disabled={auth.busy}/></label>
        <button className="btn btn-primary" type="button" disabled={auth.busy || !password || !confirm} onClick={() => void change()}>Save password</button>
      </details>
    </section>
  );
}
