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
  const [connected, setConnected] = useState(false);
  const [qrFailed, setQrFailed] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);
  const [code, setCode] = useState("");
  const [dismissedError, setDismissedError] = useState<string | null>(null);
  const visibleError = error === dismissedError ? null : error;
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState<"enroll" | "verify" | "copy" | null>(null);
  const requested = useRef(false);
  const mounted = useRef(false);
  const lookupInFlight = useRef(false);
  const [lookupFailed, setLookupFailed] = useState(false);
  const inFlight = useRef(false);
  const blocked = busy || loading || pending !== null;
  const isNew = options && !options.totp.length && !options.otherVerified;
  const step = !setup ? 1 : connected ? 3 : 2;
  const showCode = (!options || !!factorId) && (!setup || connected);
  const showQr = !!setup?.qrCode && !qrFailed;
  useEffect(() => {
    // Do not automatically open a phone keyboard while changing stages.
    if (setup) sectionRef.current?.querySelector<HTMLElement>("[data-mfa-stage-heading]")?.focus({preventScroll:true});
  }, [step, setup]);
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
          setConnected(false);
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
    if (blocked || inFlight.current || !isNew) return;
    inFlight.current = true;
    setPending("enroll");
    setDismissedError(null);
    try {
      const result = await enroll();
      if (!result || !mounted.current) return;
      setConnected(false);
      setQrFailed(false);
      setCopyError(false);
      setSetup(result);
      setFactorId(result.factorId);
      setCode("");
    } finally { inFlight.current = false; if (mounted.current) setPending(null); }
  };
  const advance = () => {
    if (!setup || blocked || inFlight.current) return;
    setCode("");
    setDismissedError(error);
    setConnected(true);
  };
  const copyKey = async () => {
    if (!setup || blocked || inFlight.current) return;
    inFlight.current = true;
    setPending("copy");
    setCopyError(false);
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(setup.setupKey);
      if (!mounted.current) return;
      setCode("");
      setDismissedError(error);
      setConnected(true);
    } catch {
      if (mounted.current) setCopyError(true);
    } finally {
      inFlight.current = false;
      if (mounted.current) setPending(null);
    }
  };
  const confirm = async () => {
    if (blocked || inFlight.current || !showCode || !factorId || !/^\d{6}$/.test(code)) return;
    inFlight.current = true;
    setPending("verify");
    setDismissedError(null);
    const value = code;
    try {
      // Preserve the digits during the request; clear on completion/failure.
      await verify(factorId, value);
    } finally { inFlight.current = false; if (mounted.current) { setCode(""); setPending(null); } }
  };

  return (
    <section ref={sectionRef} className="staff-mfa" data-enrollment-step={isNew?step:undefined} aria-label="Authenticator verification">
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {pending === "verify" ? "Verifying code" : pending === "enroll" ? "Preparing authenticator setup" : pending === "copy" ? "Copying setup key" : loading ? "Checking your authenticator" : ""}
      </span>
      {isNew && (
        <ol className="mfa-steps" aria-label="Authenticator setup progress">
          {["Set up","Connect","Verify"].map((label,index)=><li key={label} data-state={step===index+1?"current":step>index+1?"done":"next"} aria-current={step===index+1?"step":undefined}>{index+1}. {label}</li>)}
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
      {setup && !connected && (
        <div className="mfa-enrollment mfa-stage" key="connect">
          <h2 tabIndex={-1} data-mfa-stage-heading>Connect your authenticator</h2>
          <p className="mfa-instruction">{showQr ? "Scan the QR code or enter the setup key." : "Enter the setup key in your authenticator app."}</p>
          {showQr && <img className="authenticator-qr" draggable={false} src={setup.qrCode} alt="Authenticator setup QR code" onError={()=>setQrFailed(true)} />}
          <div className="mfa-key-block">
            <p className="mfa-key-label">Setup key</p>
            <div className="mfa-key-row">
              <code className="staff-mfa-key">{setup.setupKey}</code>
              <button type="button" className="btn btn-soft mfa-copy-key" disabled={blocked} onClick={()=>void copyKey()} aria-label="Copy setup key" aria-busy={pending==="copy"}>{pending==="copy"?"Copying…":"Copy"}</button>
            </div>
            <p className="mfa-key-note">Keep this key private.</p>
            {copyError&&<p className="mfa-copy-error" role="alert">Could not copy automatically. Select and copy the key, then continue.</p>}
          </div>
          {visibleError&&<InlineAuthError message={visibleError}/>}
          <button type="button" className="btn btn-primary login-submit auth-action" data-mfa-continue disabled={blocked} onClick={advance}>Continue</button>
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
      {showCode && (
        <div className="mfa-verify-stage mfa-stage" key={setup?"verify-new":"verify-existing"}>
          <div className="mfa-return-icon" aria-hidden="true">
            <svg width="27" height="27" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2 3.5 6v5c0 5.6 4 9.1 8.5 11 4.5-1.9 8.5-5.4 8.5-11V6L12 2Z"/><path d="m8.5 12 2.5 2.5 4.5-5"/></svg>
          </div>
          {setup&&<h2 className="mfa-verify-heading" tabIndex={-1} data-mfa-stage-heading>Verify your authenticator</h2>}
          <VerificationCodeInput code={code} onChange={value => { setCode(value); setDismissedError(error); }} disabled={pending !== null || (!!options && busy)} onConfirm={() => void confirm()} error={options ? visibleError : null} />
          <button type="button" className="btn btn-primary login-submit auth-action"
            data-loading={pending === "verify"} aria-busy={pending === "verify"} aria-label="Verify and continue"
            disabled={blocked || !factorId || !/^\d{6}$/.test(code)} onClick={() => void confirm()}>
            <span className="auth-button-label">Verify and continue</span>
            {pending === "verify" && <AuthLoadingDots />}
          </button>
          {setup&&<button type="button" className="text-link mfa-back-key" disabled={blocked} onClick={()=>{setCode("");setDismissedError(error);setConnected(false);}}>Back to setup key</button>}
        </div>
      )}
     </section>
  );
}
