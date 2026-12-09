import { useEffect, useState } from "react";

const NOTICE_DURATION_MS = 9_000;

// Success only. Actionable authentication errors and recovery instructions stay
// visible until resolved. The app mounts one toast per controller notice.
export function AuthNoticeToast({ message }: { message: string }) {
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
    <aside className="auth-notice-toast" onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)} onFocus={() => setFocused(true)}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }}>
      <span className="auth-notice-icon" aria-hidden="true">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 4 4L19 6" /></svg>
      </span>
      <p role="status" aria-live="polite" aria-atomic="true">{message}</p>
      <button type="button" aria-label="Dismiss notification" onClick={() => setVisible(false)}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="m6 6 12 12M18 6 6 18" /></svg>
      </button>
    </aside>
  );
}
