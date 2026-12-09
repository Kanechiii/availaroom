import { useState } from "react";
import type { MfaOptions, MfaEnrollment } from "./types";

type Props = {
  busy: boolean;
  getOptions(): Promise<MfaOptions | null>;
  enroll(): Promise<MfaEnrollment | null>;
  verify(factorId: string, code: string): Promise<boolean>;
  signOut(): Promise<void>;
};

// The one-time enrollment key and code live only in this mounted challenge.
// No browser persistence, analytics, logging, raw HTML, or external QR service.
export function StaffMfa({ busy, getOptions, enroll, verify, signOut }: Props) {
  const [options, setOptions] = useState<MfaOptions | null>(null);
  const [factorId, setFactorId] = useState("");
  const [setup, setSetup] = useState<MfaEnrollment | null>(null);
  const [code, setCode] = useState("");
  const load = async () => {
    const result = await getOptions();
    if (!result) return;
    setOptions(result);
    setFactorId(result.totp[0]?.id ?? "");
    setSetup(null);
    setCode("");
  };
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
    <section className="help-guide-list staff-mfa" aria-label="Authenticator verification">
      <div className="help-guide-item">
        <b>Protect your campus account</b>
        <p>All approved accounts must verify a six-digit code from Google Authenticator, Microsoft Authenticator, or another time-based authenticator.</p>
      </div>
      {!options && (
        <button type="button" className="btn btn-primary login-submit" disabled={busy} onClick={() => void load()}>
          {busy ? "Please wait…" : "Continue with authenticator"}
        </button>
      )}
      {options && !factorId && !options.otherVerified && (
        <>
          <p>Set up a time-based authenticator app. Starting setup replaces only an unfinished, unverified authenticator setup.</p>
          <button type="button" className="btn btn-primary login-submit" disabled={busy} onClick={() => void beginSetup()}>
            {busy ? "Please wait…" : "Set up authenticator"}
          </button>
        </>
      )}
      {options && !factorId && options.otherVerified && (
        <p role="status">Your account has a different verified factor. Contact your verified campus administrator for recovery or supported authenticator setup.</p>
      )}
      {setup && (
        <div className="help-guide-item">
          <b>Set up your authenticator app</b>
          {setup.qrCode && <img className="authenticator-qr" src={setup.qrCode} alt="Scan this private setup QR code in your authenticator app" />}
          <p>Scan the QR code if available, or add a time-based account named AvailaRoom using the setup key below. Keep this key private. Enter the current six-digit code.</p>
          <code className="staff-mfa-key">{setup.setupKey}</code>
        </div>
      )}
      {!setup && options && options.totp.length > 1 && (
        <label>Authenticator
          <select value={factorId} disabled={busy} onChange={(event) => { setFactorId(event.target.value); setCode(""); }}>
            {options.totp.map((factor) => <option key={factor.id} value={factor.id}>{factor.name}</option>)}
          </select>
        </label>
      )}
      {factorId && (
        <>
          <label>Authenticator code
            <input type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
              value={code} disabled={busy}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0,6))}
              onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void confirm(); } }}
              placeholder="6-digit code" />
          </label>
          <button type="button" className="btn btn-primary login-submit" disabled={busy || !/^\d{6}$/.test(code)} onClick={() => void confirm()}>
            {busy ? "Verifying…" : "Verify and continue"}
          </button>
        </>
      )}
      <button type="button" className="btn btn-soft" disabled={busy} onClick={() => { setSetup(null); setCode(""); void signOut(); }}>Sign out</button>
    </section>
  );
}
