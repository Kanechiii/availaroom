import { useState, type ReactNode } from "react";

type Props = {
  name: string;
  category: string;
  summary?: string;
  photo?: string;
  floors: string;
  available: number | null;
  rooms: number;
  arrow: ReactNode;
};

export function BuildingPhoto({ src }: { src?: string }) {
  const [failed, setFailed] = useState<string>();
  return src && src !== failed
    ? <img src={src} alt="" draggable={false} onError={() => setFailed(src)} />
    : null;
}

export function CampusPinCard({ name, category, summary, photo, floors, available, rooms, arrow }: Props) {
  return (
    <span className="campus-pin-card" aria-hidden="true">
      <span className="campus-pin-media">
        <BuildingPhoto src={photo} />
        <span className="campus-pin-floors">{floors}</span>
      </span>
      <span className="campus-pin-body">
        <small>{category}</small>
        <b>{name}</b>
        {summary && <span className="campus-pin-summary">{summary}</span>}
        <span className="campus-pin-stats">
          <span>{available === null ? "Availability unconfirmed" : <><i /> {available} available</>}</span>
          <span>{rooms} {rooms === 1 ? "room" : "rooms"}</span>
        </span>
        <span className="campus-pin-cta">Explore floors {arrow}</span>
      </span>
    </span>
  );
}
