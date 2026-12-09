import { useEffect, useState } from "react";
import gate from "../assets/qcu-campus-gate.jpg";
import mainBuilding from "../assets/qcu-main-building.jpg";
import plaza from "../assets/qcu-campus-plaza.jpg";

const photos = [gate, mainBuilding, plaza];

export function AuthBackdrop({ paused }: { paused: boolean }) {
  const [active, setActive] = useState(0);
  const [loaded, setLoaded] = useState<number[]>([]);
  const [reduced, setReduced] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [hidden, setHidden] = useState(() => document.hidden);
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const motion = () => setReduced(media.matches);
    const visibility = () => setHidden(document.hidden);
    media.addEventListener("change", motion);
    document.addEventListener("visibilitychange", visibility);
    return () => { media.removeEventListener("change", motion); document.removeEventListener("visibilitychange", visibility); };
  }, []);
  const stopped = paused || reduced || hidden;
  useEffect(() => {
    if (stopped || loaded.length < 2) return;
    const interval = window.setInterval(() => {
      setActive(current => loaded[(loaded.indexOf(current) + 1) % loaded.length]);
    }, 9000);
    return () => window.clearInterval(interval);
  }, [stopped, loaded]);
  // Keep the gradient as a usable fallback when a photo cannot load. Do not
  // rotate to an image until its actual bytes have loaded.
  const visible = loaded.includes(active) ? active : loaded[0];
  return (
    <div className="auth-backdrop" data-paused={stopped} aria-hidden="true">
      <div className="auth-gradient" />
      {photos.map((src, index) => (
        <img key={src} src={src} alt="" className="auth-campus-photo"
          data-active={visible === index} decoding="async"
          onLoad={() => setLoaded(old => old.includes(index) ? old : [...old,index].sort((a,b) => a-b))} />
      ))}
      <div className="auth-pointer-glow" />
    </div>
  );
}
