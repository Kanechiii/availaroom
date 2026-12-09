import { useLayoutEffect, useRef, type ReactNode } from "react";

/**
 * A stable-width viewport animates to the intrinsic height of an independent
 * inner element. Layout effects measure new tab content before paint; the
 * observer also covers font loading, form errors, and recovery confirmation.
 * CSS retargets an interrupted height transition from its current value.
 * There is no competing animation on the outer dialog or delayed height reset.
 */
export function HelpPanelMotion({ topic, children }: { topic: string; children: ReactNode }) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const measure = () => {
    const viewport = viewportRef.current;
    const inner = innerRef.current;
    if (!viewport || !inner) return;
    const height = Math.ceil(inner.getBoundingClientRect().height) + "px";
    if (viewport.style.height !== height) viewport.style.height = height;
  };

  // Run synchronously on a tab or content change, before the browser paints.
  useLayoutEffect(measure);
  useLayoutEffect(() => {
    const inner = innerRef.current;
    if (!inner || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(inner, { box: "border-box" });
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={viewportRef} className="login-help-viewport">
      <div ref={innerRef} className="login-help-inner">
        <div className="login-help-content" key={topic} data-topic={topic}>
          {children}
        </div>
      </div>
    </div>
  );
}
