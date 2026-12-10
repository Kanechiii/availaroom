import { useEffect, useRef, useState } from "react";
import gate from "../assets/qcu-campus-gate.jpg";
import mainBuilding from "../assets/qcu-main-building.jpg";
import plaza from "../assets/qcu-campus-plaza.jpg";

const photos = [mainBuilding, gate, plaza];

export function AuthBackdrop() {
  const root = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const [loaded, setLoaded] = useState<number[]>([]);
  const [reduced, setReduced] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [hidden, setHidden] = useState(() => document.hidden);
  const stopped = reduced || hidden;
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const motion = () => setReduced(media.matches);
    const visibility = () => setHidden(document.hidden);
    media.addEventListener("change", motion);
    document.addEventListener("visibilitychange", visibility);
    return () => { media.removeEventListener("change", motion); document.removeEventListener("visibilitychange", visibility); };
  }, []);
  useEffect(() => {
    if (stopped || loaded.length < 2) return;
    const interval = window.setInterval(() => {
      setActive(current => loaded[(loaded.indexOf(current) + 1) % loaded.length]);
    }, 9000);
    return () => window.clearInterval(interval);
  }, [stopped, loaded]);
  useEffect(() => {
    if (stopped) return;
    let frame = 0;
    const move = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      if (frame) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        root.current?.style.setProperty("--auth-pointer-x", (100 * event.clientX / Math.max(1,window.innerWidth)).toFixed(1)+"%");
        root.current?.style.setProperty("--auth-pointer-y", (100 * event.clientY / Math.max(1,window.innerHeight)).toFixed(1)+"%");
      });
    };
    window.addEventListener("pointermove", move, {passive:true});
    return () => { window.removeEventListener("pointermove", move); if (frame) cancelAnimationFrame(frame); };
  }, [stopped]);
  const visible = loaded.includes(active) ? active : loaded[0];
  return (
    <div ref={root} className="auth-backdrop" data-paused={stopped} aria-hidden="true">
      {photos.map((src,index) => <img key={src} src={src} alt="" draggable={false} className="auth-campus-photo"
        data-active={visible === index} decoding="async"
        onLoad={() => setLoaded(old => old.includes(index) ? old : [...old,index].sort((a,b) => a-b))} />)}
      <div className="auth-gradient" />
      <div className="auth-pointer-glow" />
    </div>
  );
}
