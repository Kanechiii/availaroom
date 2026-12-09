import { useEffect, useState } from "react";

const NOTICE_DURATION_MS = 9_000;

// Controller notices and transient input validation share the same treatment.
// Server verification failures remain inline until resolved.
export function AuthNoticeToast({ message, variant = "success" }: { message: string; variant?: "success" | "error" }) {
  const [visible, setVisible] = useState(true);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!visible || hovered || focused) return;
    const timer = window.setTimeout(() => setVisible(false), NOTICE_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [visible, hovered, focused]);

  if (!visible) return null;
  return (
    <aside className="auth-notice-toast" data-variant={variant} onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)} onFocus={() => setFocused(true)}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}>
      <span className="auth-notice-icon" aria-hidden="true">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round">{variant === "error" ? <><circle cx="12" cy="12" r="9"/><path d="M12 7v6m0 3h.01"/></> : <path d="m5 12 4 4L19 6" />}</svg>
      </span>
      <p role={variant === "error" ? "alert" : "status"} aria-live={variant === "error" ? "assertive" : "polite"} aria-atomic="true">{message}</p>
      <button type="button" aria-label="Dismiss notification" onClick={() => setVisible(false)}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="m6 6 12 12M18 6 6 18" /></svg>
      </button>
    </aside>
  );
}
