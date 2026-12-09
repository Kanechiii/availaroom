import { useEffect, useRef, useState } from "react";
import type { MfaOptions, MfaEnrollment } from "./types";
import { AuthLoadingDots, VerificationCodeInput, InlineAuthError } from "./AuthControls";

type Props = {
  busy: boolean;
  error: string | null;
  getOptions(): Promise<MfaOptions | null>;
  enroll(): Promise<MfaEnrollment | null>;
  verify(factorId: string, code: string): Promise<boolean>;
 };

// Only supported TOTP is offered. No SMS/email fallback is simulated.
// Enrollment keys and code stay in this mounted screen, never in storage.
export function StaffMfa({ busy, getOptions, enroll, verify, error }: Props) {
  const [options, setOptions] = useState<MfaOptions | null>(null);
  const [factorId, setFactorId] = useState("");
  const [setup, setSetup] = useState<MfaEnrollment | null>(null);
  const [code, setCode] = useState("");
  const [dismissedError, setDismissedError] = useState<string | null>(null);
  const visibleError = error === dismissedError ? null : error;
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState<"enroll" | "verify" | null>(null);
  const requested = useRef(false);
  const mounted = useRef(false);
  const lookupInFlight = useRef(false);
  const [lookupFailed, setLookupFailed] = useState(false);
  const inFlight = useRef(false);
  const blocked = busy || loading || pending !== null;
  const isNew = options && !options.totp.length && !options.otherVerified;
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const load = async () => {
    if (lookupInFlight.current) return;
    lookupInFlight.current = true;
    setLoading(true);
    setLookupFailed(false);
    try {
      // A session can still be settling immediately after the first factor.
      // Retry factor discovery only (never enrollment or code verification).
      for (let attempt = 0; attempt < 3; attempt++) {
        if (!mounted.current) return;
        const result = await getOptions().catch(() => null);
        if (!mounted.current) return;
        if (result) {
          setOptions(result);
          setFactorId(result.totp[0]?.id ?? "");
          if (!result.totp.length) setCode("");
          setSetup(null);
          return;
        }
        if (attempt < 2) await new Promise<void>(resolve => window.setTimeout(resolve, 600 * (attempt + 1)));
      }
      if (mounted.current) setLookupFailed(true);
    } finally {
      lookupInFlight.current = false;
      if (mounted.current) setLoading(false);
    }
  };
  // The code UI is present immediately; a real factor is still required.
  // Enrollment is shown only after confirming that no verified factor exists.
  useEffect(() => {
    if (busy || requested.current) return;
    requested.current = true;
    void load();
  }, [busy, getOptions]);

  const beginSetup = async () => {
    if (blocked || inFlight.current) return;
    inFlight.current = true;
    setPending("enroll");
    setDismissedError(null);
    try {
      const result = await enroll();
      if (!result) return;
      setSetup(result);
      setFactorId(result.factorId);
      setCode("");
    } finally { inFlight.current = false; setPending(null); }
  };
  const confirm = async () => {
    if (blocked || inFlight.current || !factorId || !/^\d{6}$/.test(code)) return;
    inFlight.current = true;
    setPending("verify");
    setDismissedError(null);
    const value = code;
    try {
      // Preserve the digits during the request; clear on completion/failure.
      await verify(factorId, value);
    } finally { setCode(""); inFlight.current = false; setPending(null); }
  };

  return (
    <section className="staff-mfa" aria-label="Authenticator verification">
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {pending === "verify" ? "Verifying code" : pending === "enroll" ? "Preparing authenticator setup" : loading ? "Checking your authenticator" : ""}
      </span>
      {isNew && (
        <ol className="mfa-steps" aria-label="Authenticator setup progress">
          <li data-state={setup ? "done" : "current"} aria-current={!setup ? "step" : undefined}>1. Set up</li>
          <li data-state={setup ? "current" : "next"} aria-current={setup ? "step" : undefined}>2. Verify</li>
        </ol>
      )}
      {lookupFailed && !options && (
        <div className="mfa-lookup-error">
          <p role="alert">Could not connect to your authenticator. Check your connection.</p>
          <button type="button" className="text-link mfa-reconnect" disabled={busy || loading} onClick={() => void load()}>Retry connection</button>
        </div>
      )}
      {isNew && !factorId && (
        <>
          <div className="mfa-method">
            <span className="mfa-method-icon" aria-hidden="true">
              <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="6" y="2.5" width="12" height="19" rx="2.5" /><path d="M10 18.5h4m-5-7 2 2 4-4" /></svg>
            </span>
            <span><b>Authenticator app</b><small>Google Authenticator, Microsoft Authenticator or another authenticator app.</small></span>
            <svg className="mfa-method-check" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m5 12 4 4L19 6" /></svg>
          </div>
          <button type="button" className="btn btn-primary login-submit auth-action"
            data-loading={pending === "enroll"} aria-busy={pending === "enroll"} aria-label="Set up authenticator"
            disabled={blocked} onClick={() => void beginSetup()}>
            <span className="auth-button-label">Set up authenticator</span>
            {pending === "enroll" && <AuthLoadingDots />}
          </button>
        </>
      )}
      {options && !factorId && options.otherVerified && (
        <p className="mfa-instruction" role="status">Contact your campus administrator to recover access to your existing verification method.</p>
      )}
      {setup && (
        <div className="mfa-enrollment">
          <h2>Set up your authenticator app</h2>
          {setup.qrCode && <img className="authenticator-qr" src={setup.qrCode} alt="Authenticator setup QR code" />}
          <p className="mfa-instruction">{setup.qrCode ? "Scan this code in your authenticator app." : "Enter the setup key in your authenticator app."}</p>
          <details className="mfa-manual-key" open={!setup.qrCode ? true : undefined}>
            <summary>Enter setup key manually</summary>
            <code className="staff-mfa-key">{setup.setupKey}</code>
            <p>Keep this key private.</p>
          </details>
        </div>
      )}
      {!setup && options && options.totp.length > 1 && (
        <label className="mfa-factor-label">Authenticator
          <select value={factorId} disabled={blocked} onChange={event => { setFactorId(event.target.value); setCode(""); }}>
            {options.totp.map(factor => <option key={factor.id} value={factor.id}>{factor.name}</option>)}
          </select>
        </label>
      )}
      {options && !factorId && visibleError && <InlineAuthError message={visibleError} />}
      {(!options || factorId) && (
        <>
          {!setup && <div className="mfa-return-icon" aria-hidden="true">
            <svg width="27" height="27" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2 3.5 6v5c0 5.6 4 9.1 8.5 11 4.5-1.9 8.5-5.4 8.5-11V6L12 2Z"/><path d="m8.5 12 2.5 2.5 4.5-5"/></svg>
          </div>}
          <VerificationCodeInput code={code} onChange={value => { setCode(value); setDismissedError(error); }} disabled={pending !== null || (!!options && busy)} onConfirm={() => void confirm()} error={options ? visibleError : null} />
          <button type="button" className="btn btn-primary login-submit auth-action"
            data-loading={pending === "verify"} aria-busy={pending === "verify"} aria-label="Verify and continue"
            disabled={blocked || !factorId || !/^\d{6}$/.test(code)} onClick={() => void confirm()}>
            <span className="auth-button-label">Verify and continue</span>
            {pending === "verify" && <AuthLoadingDots />}
          </button>
        </>
      )}
     </section>
  );
}
