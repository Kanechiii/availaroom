import { useLayoutEffect, type RefObject } from "react";

/**
 * Animate changes to the panel's intrinsic height without remounting controls.
 * The observer ignores animation-generated size changes. A viewport resize or
 * reduced-motion preference cancels the effect and restores natural layout.
 */
export function usePanelResize(ref: RefObject<HTMLElement | null>, enabled: boolean) {
  useLayoutEffect(() => {
    const panel = ref.current;
    if (!enabled || !panel || typeof ResizeObserver === "undefined" || typeof panel.animate !== "function") return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    let height = panel.offsetHeight;
    let width = panel.offsetWidth;
    let viewportWidth = window.innerWidth;
    let viewportHeight = window.innerHeight;
    let motion: Animation | null = null;
    let frame = 0;

    const stop = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      if (motion) {
        motion.onfinish = null;
        motion.cancel();
        motion = null;
      }
      delete panel.dataset.panelResizing;
    };
    const reset = () => {
      stop();
      height = panel.offsetHeight;
      width = panel.offsetWidth;
      viewportWidth = window.innerWidth;
      viewportHeight = window.innerHeight;
    };
    const measure = () => {
      frame = 0;
      if (media.matches || viewportWidth !== window.innerWidth || viewportHeight !== window.innerHeight || width !== panel.offsetWidth) {
        reset();
        return;
      }
      if (motion) return;
      // Initial async content (for example, loading the MFA options) should
      // take its natural size during the entrance instead of starting a
      // second, competing geometry animation. Subsequent panel changes
      // still animate, including QR enrollment and help tab switches.
      const entering = panel.getAnimations().some(animation =>
        (animation.playState === "running" || animation.pending) &&
        "animationName" in animation && animation.animationName === "authPanelIn",
      );
      if (entering) {
        height = panel.offsetHeight;
        return;
      }
      const next = panel.offsetHeight;
      if (Math.abs(next - height) < 2) { height = next; return; }
      const previous = height;
      height = next;
      panel.dataset.panelResizing = "true";
      motion = panel.animate(
        [{ height: previous + "px" }, { height: next + "px" }],
        { duration: 240, easing: "cubic-bezier(.22,.8,.25,1)" },
      );
      motion.onfinish = () => {
        motion = null;
        delete panel.dataset.panelResizing;
        // No inline height is retained; later content can grow naturally.
      };
    };
    const observer = new ResizeObserver(() => {
      // Schedule layout writes outside ResizeObserver delivery to avoid loops.
      if (!frame) frame = requestAnimationFrame(measure);
    });
    observer.observe(panel, { box: "border-box" });
    media.addEventListener("change", reset);
    window.addEventListener("resize", reset);
    return () => {
      observer.disconnect();
      media.removeEventListener("change", reset);
      window.removeEventListener("resize", reset);
      stop();
    };
  }, [ref, enabled]);
}
