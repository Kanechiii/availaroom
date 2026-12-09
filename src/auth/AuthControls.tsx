import { useId, useRef, useState, type ClipboardEvent, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { AuthNoticeToast } from "./AuthNoticeToast";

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

// One accessible native input, six visual cells. Native text/selection is
// never painted over the cells; pointer placement cannot skip empty digits.
export function VerificationCodeInput({ code, onChange, disabled, onConfirm, error }: {
  code: string; onChange(value: string): void; disabled: boolean; onConfirm(): void; error?: string | null;
}) {
  const id = useId();
  const ref = useRef<HTMLInputElement>(null);
  const [selection, setSelection] = useState({ start: 0, end: 0 });
  const [invalidNotice, setInvalidNotice] = useState(0);
  const reject = () => setInvalidNotice(value => value + 1);
  const readSelection = (input: HTMLInputElement) =>
    setSelection({ start: Math.min(input.selectionStart ?? code.length, code.length), end: Math.min(input.selectionEnd ?? code.length, code.length) });
  const placeCaret = (event: MouseEvent<HTMLInputElement>) => {
    if (window.matchMedia("(forced-colors: active)").matches) return;
    const input = event.currentTarget;
    const cells = Array.from(input.parentElement?.querySelectorAll(".mfa-code-cell") ?? []);
    if (!cells.length) return;
    const index = cells.findIndex(cell => event.clientX <= cell.getBoundingClientRect().right);
    const caret = Math.min(index < 0 ? 5 : index, code.length);
    input.setSelectionRange(caret, caret);
    setSelection({start: caret, end: caret});
  };
  const paste = (event: ClipboardEvent<HTMLInputElement>) => {
    event.preventDefault();
    const digits = event.clipboardData.getData("text");
    if (!/^[0-9]+$/.test(digits)) { if (digits) reject(); return; }
    const input = event.currentTarget;
    const start = input.selectionStart ?? code.length;
    const end = input.selectionEnd ?? start;
    const next = digits.length === 6 ? digits : (code.slice(0, start) + digits + code.slice(end)).slice(0,6);
    const caret = Math.min(next.length, digits.length === 6 ? 6 : start + digits.length);
    onChange(next);
    setSelection({start: caret, end: caret});
    requestAnimationFrame(() => ref.current?.setSelectionRange(caret, caret));
  };
  const toastRoot = invalidNotice ? ref.current?.closest(".login-page") : null;
  const firstEmpty = Math.min(code.length,5);
  const cursor = Math.min(selection.start, firstEmpty);
  return (
    <div className="mfa-code-label">
      <label htmlFor={id}>Verification code</label>
      <p id={id+"-hint"} className="mfa-instruction">Enter the 6-digit code from your app.</p>
      <div className="mfa-code-control" data-disabled={disabled}>
        <div className="mfa-code-cells" aria-hidden="true">
          {Array.from({length:6}, (_, index) => (
            <span key={index} className="mfa-code-cell"
              data-filled={!!code[index]}
              data-selected={!!code[index] && selection.start !== selection.end && index >= selection.start && index < selection.end}
              data-cursor={selection.start === selection.end && index === cursor}>
              {code[index] || "–"}
            </span>
          ))}
        </div>
        <input ref={ref} id={id} className="mfa-code-input" type="text" inputMode="numeric"
          autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}
          aria-invalid={!!error} aria-describedby={id+"-hint"+(error ? " "+id+"-error" : "")} value={code} disabled={disabled}
          onChange={event => {
            const input = event.currentTarget;
            if (!/^[0-9]*$/.test(input.value)) {
              reject();
              input.value = code;
              const caret = Math.min(selection.start,code.length);
              input.setSelectionRange(caret,caret);
              setSelection({start:caret,end:caret});
              return;
            }
            const value = input.value.slice(0,6);
            onChange(value);
            setSelection({start:Math.min(input.selectionStart ?? value.length,value.length),end:Math.min(input.selectionEnd ?? value.length,value.length)});
          }}
          onSelect={event => readSelection(event.currentTarget)} onFocus={event => readSelection(event.currentTarget)}
          onClick={placeCaret} onPaste={paste}
          onBeforeInput={event => {
            const data = (event.nativeEvent as InputEvent).data;
            if (typeof data === "string" && /[^0-9]/.test(data)) { event.preventDefault(); reject(); }
          }}
          onKeyDown={event => {
            if (event.key === "Enter") { event.preventDefault(); onConfirm(); return; }
            if (!event.ctrlKey && !event.metaKey && !event.altKey && !event.nativeEvent.isComposing &&
                event.key.length === 1 && !/^[0-9]$/.test(event.key)) { event.preventDefault(); reject(); }
          }} />
      </div>
      {error && <InlineAuthError id={id+"-error"} message={error} />}
      {toastRoot && createPortal(<AuthNoticeToast key={invalidNotice} message="Enter numbers only." variant="error" />,toastRoot)}
    </div>
  );
}


export function InlineAuthError({ message, id }: { message: string; id?: string }) {
  return <span id={id} className="login-inline-error login-error-banner" role="alert">{message}</span>;
}
