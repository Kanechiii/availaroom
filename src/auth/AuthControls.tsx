import { useId, useRef, useState, type ClipboardEvent } from "react";

// Used only during an actual pending operation; the accessible button name
// and layout remain stable even when its label is visually replaced by dots.
export function AuthLoadingDots() {
  return <span className="auth-loading-dots" aria-hidden="true"><i /><i /><i /></span>;
}

export function PasswordEye({ visible }: { visible: boolean }) {
  return (
    <svg className="password-eye" data-visible={visible} width="22" height="22"
      viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
      <circle className="password-eye-pupil" cx="12" cy="12" r="3" />
      <path className="password-eye-slash" d="M3 3l18 18" pathLength="1" />
    </svg>
  );
}

// One semantic input, not six independent fields. The six cells are visual
// only. Native keyboard entry, selection, leading zeroes and autofill work.
export function VerificationCodeInput({ code, onChange, disabled, onConfirm, error }: {
  code: string; onChange(value: string): void; disabled: boolean; onConfirm(): void; error?: string | null;
}) {
  const id = useId();
  const ref = useRef<HTMLInputElement>(null);
  const [selection, setSelection] = useState({ start: 0, end: 0 });
  const readSelection = (input: HTMLInputElement) =>
    setSelection({ start: input.selectionStart ?? code.length, end: input.selectionEnd ?? code.length });
  const paste = (event: ClipboardEvent<HTMLInputElement>) => {
    event.preventDefault();
    const digits = event.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
    if (!digits) return;
    const input = event.currentTarget;
    const start = input.selectionStart ?? code.length;
    const end = input.selectionEnd ?? start;
    const next = digits.length === 6 ? digits : (code.slice(0, start) + digits + code.slice(end)).slice(0,6);
    const caret = Math.min(next.length, digits.length === 6 ? 6 : start + digits.length);
    onChange(next);
    setSelection({start: caret, end: caret});
    requestAnimationFrame(() => ref.current?.setSelectionRange(caret, caret));
  };
  return (
    <div className="mfa-code-label">
      <label htmlFor={id}>Verification code</label>
      <p id={id+"-hint"} className="mfa-instruction">Enter the 6-digit code from your app.</p>
      <div className="mfa-code-control" data-disabled={disabled}>
        <div className="mfa-code-cells" aria-hidden="true">
          {Array.from({length:6}, (_, index) => (
            <span key={index} className="mfa-code-cell"
              data-filled={!!code[index]}
              data-selected={selection.start !== selection.end && index >= selection.start && index < selection.end}
              data-cursor={selection.start === selection.end && index === Math.min(selection.start,5)}>
              {code[index] || "–"}
            </span>
          ))}
        </div>
        <input ref={ref} id={id} className="mfa-code-input" type="text" inputMode="numeric"
          autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}
          aria-invalid={!!error} aria-describedby={id+"-hint"+(error ? " "+id+"-error" : "")} value={code} disabled={disabled}
          onChange={event => { const value=event.target.value.replace(/\D/g, "").slice(0,6); onChange(value); readSelection(event.currentTarget); }}
          onSelect={event => readSelection(event.currentTarget)} onFocus={event => readSelection(event.currentTarget)}
          onPaste={paste}
          onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); onConfirm(); } }} />
      </div>
      {error && <InlineAuthError id={id+"-error"} message={error} />}
    </div>
  );
}


export function InlineAuthError({ message, id }: { message: string; id?: string }) {
  return <span id={id} className="login-inline-error login-error-banner" role="alert">{message}</span>;
}
