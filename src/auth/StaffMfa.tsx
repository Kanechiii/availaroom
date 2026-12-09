import { useEffect, useRef, useState } from "react";
import type { MfaOptions, MfaEnrollment } from "./types";

type Props = {
  busy: boolean;
  getOptions(): Promise<MfaOptions | null>;
  enroll(): Promise<MfaEnrollment | null>;
  verify(factorId: string, code: string): Promise<boolean>;
  signOut(): Promise<void>;
};

// Enrollment remains an explicit user action. Keys and codes live only in this
// mounted challenge; no persistence, raw HTML, analytics, or external QR service.
export function StaffMfa({ busy, getOptions, enroll, verify, signOut }: Props) {
  const [options, setOptions] = useState<MfaOptions | null>(null);
  const [factorId, setFactorId] = useState("");
  const [setup, setSetup] = useState<MfaEnrollment | null>(null);
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(true);
  const requested = useRef(false);

  const load = async () => {
    setLoading(true);
    try {
      const result = await getOptions();
      if (!result) return;
      setOptions(result);
      setFactorId(result.totp[0]?.id ?? "");
      setSetup(null);
      setCode("");
    } finally {
      setLoading(false);
    }
  };
  // Returning users see the code field directly. Never enroll automatically.
  useEffect(() => {
    if (busy || requested.current) return;
    requested.current = true;
    void load();
  }, [busy, getOptions]);

  const beginSetup = async () => {
    const result = await enroll();
    if (!result) return;
    setSetup(result);
    setFactorId(result.factorId);
    setCode("");
  };
  const confirm = async () => {
    if (busy || !factorId || !/^\d{6}$/.test(code)) return;
    const value = code;
    setCode("");
    await verify(factorId, value);
  };
  return (
    <section className="staff-mfa" aria-label="Authenticator verification" aria-busy={busy || loading}>
      {!options && (
        loading ? <p className="mfa-instruction" role="status">Checking your authenticator…</p> :
          <button type="button" className="btn btn-primary login-submit" disabled={busy} onClick={() => void load()}>Try again</button>
      )}
      {options && !factorId && !options.otherVerified && (
        <>
          <p className="mfa-instruction">Add AvailaRoom to Google Authenticator, Microsoft Authenticator, or another authenticator app.</p>
          <button type="button" className="btn btn-primary login-submit" disabled={busy} onClick={() => void beginSetup()}>
            {busy ? "Please wait…" : "Set up authenticator"}
          </button>
        </>
      )}
      {options && !factorId && options.otherVerified && (
        <p className="mfa-instruction" role="status">Contact your campus administrator to recover access to your existing verification method.</p>
      )}
      {setup && (
        <div className="mfa-enrollment">
          {setup.qrCode && <img className="authenticator-qr" src={setup.qrCode} alt="Authenticator setup QR code" />}
          <p className="mfa-instruction">{setup.qrCode ? "Scan the QR code or enter the setup key manually." : "Enter this setup key in your authenticator app."}</p>
          <details className="mfa-manual-key" open={!setup.qrCode ? true : undefined}>
            <summary>Enter setup key manually</summary>
            <code className="staff-mfa-key">{setup.setupKey}</code>
            <p>Keep your setup key private.</p>
          </details>
        </div>
      )}
      {!setup && options && options.totp.length > 1 && (
        <label className="mfa-factor-label">Authenticator
          <select value={factorId} disabled={busy} onChange={event => { setFactorId(event.target.value); setCode(""); }}>
            {options.totp.map(factor => <option key={factor.id} value={factor.id}>{factor.name}</option>)}
          </select>
        </label>
      )}
      {factorId && (
        <>
          <label className="mfa-code-label">Verification code
            <input className="mfa-code-input" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
              value={code} disabled={busy}
              onChange={event => setCode(event.target.value.replace(/\D/g, "").slice(0,6))}
              onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); void confirm(); } }}
              placeholder="000000" />
          </label>
          <p className="mfa-instruction">Enter the 6-digit code from your app.</p>
          <button type="button" className="btn btn-primary login-submit" disabled={busy || !/^\d{6}$/.test(code)} onClick={() => void confirm()}>
            {busy ? "Verifying…" : "Verify and continue"}
          </button>
        </>
      )}
      <button type="button" className="text-link mfa-signout" disabled={busy} onClick={() => { setSetup(null); setCode(""); void signOut(); }}>Sign out</button>
    </section>
  );
}
