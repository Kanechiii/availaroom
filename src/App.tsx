import type { BuildingViewProps } from "./operations/CampusMap";
import { campusBuildings, type CampusBuilding } from "./campusBuildings";
import { BuildingPhoto, CampusPinCard } from "./CampusPinCard";
import {
  Component,
  ErrorInfo,
  FormEvent,
  ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import gsap from "gsap";
import { useAuth } from "./auth/AuthProvider";
import type { AuthUser } from "./auth/types";
import { cleanDisplayName, profileDisplayName } from "./auth/displayName";
import { initialAuthScreen, resolveAuthScreen, type RequestedScreen } from "./auth/screen";
import { StaffMfa } from "./auth/StaffMfa";
import { AccountSecurity } from "./auth/AccountSecurity";
import { AuthNoticeToast } from "./auth/AuthNoticeToast";
import { AuthLoadingDots, PasswordEye, InlineAuthError } from "./auth/AuthControls";
import { AuthBackdrop } from "./auth/AuthBackdrop";
import { usePanelResize } from "./auth/usePanelResize";
import { HelpPanelMotion } from "./auth/HelpPanelMotion";
import { OperationsContent } from "./operations/OperationsContent";
import { InboxSkeleton } from "./operations/Skeletons";
import { useOperations } from "./operations/useOperations";
import { formatCampusTime } from "./operations/model";
import { NOTICE_CATEGORIES, noticeDestination, unreadIds, visibleNotices } from "./operations/notifications";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import qcuMainBuilding from "./assets/qcu-main-building.jpg";
import qcuAdminBuilding from "./assets/qcu-admin-building.jpg";
import qcuCampusGate from "./assets/qcu-campus-gate.jpg";
import qcuCampusPlaza from "./assets/qcu-campus-plaza.jpg";
import qcuBelmonteHall from "./assets/qcu-belmonte-hall.jpg";
import qcuIcBuilding from "./assets/qcu-ic-building.jpg";
import qcuTiltedMap from "./assets/qcu-campus-drone-map.jpg";
import googleLogo from "./assets/google-logo.svg";
import microsoftLogo from "./assets/microsoft-logo.svg";
import libraryImage from "./assets/map-detail/library.jpg";
import digitalLibraryImage from "./assets/map-detail/digital-library.jpg";
import nabExterior from "./assets/map-detail/new-academic-building.jpg";
import bautistaExterior from "./assets/map-detail/bautista-building.jpg";
import auditoriumImage from "./assets/map-detail/auditorium.jpg";

gsap.registerPlugin(ScrollTrigger);

class AppErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message || "Unexpected application error." };
  }
  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Handled gracefully by fallback UI.
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="modal-backdrop">
          <div className="booking-modal" role="alert">
            <h2>Something went wrong</h2>
            <p>The page could not be displayed. Please reload and try again.</p>
            <button
              type="button"
              className="btn btn-primary modal-submit"
              onClick={() => window.location.reload()}
            >
              Reload AvailaRoom
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

type RoleId = "student" | "instructor" | "security" | "admin";
type Screen = "landing" | "login" | RoleId;
type IconName =
  | "arrow"
  | "bell"
  | "building"
  | "calendar"
  | "chart"
  | "check"
  | "chevron"
  | "clock"
  | "close"
  | "door"
  | "filter"
  | "grid"
  | "help"
  | "home"
  | "list"
  | "lock"
  | "logout"
  | "map"
  | "menu"
  | "moon"
  | "people"
  | "pin"
  | "plus"
  | "release"
  | "search"
  | "settings"
  | "shield"
  | "sun"
  | "swap"
  | "user"
  | "warning";

const paths: Record<IconName, ReactNode> = {
  arrow: (
    <>
      <path d="M5 12h14" />
      <path d="m13 6 6 6-6 6" />
    </>
  ),
  bell: (
    <>
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
      <path d="M10 21h4" />
    </>
  ),
  building: (
    <>
      <path d="M3 21h18" />
      <path d="M6 21V7l6-4 6 4v14" />
      <path d="M9 9h1M14 9h1M9 13h1M14 13h1M9 17h1M14 17h1" />
    </>
  ),
  calendar: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M16 3v4M8 3v4M3 10h18" />
    </>
  ),
  chart: (
    <>
      <path d="M4 19V9M10 19V5M16 19v-7M22 19H2" />
    </>
  ),
  check: <path d="m5 12 4 4L19 6" />,
  chevron: <path d="m9 18 6-6-6-6" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  close: (
    <>
      <path d="m6 6 12 12M18 6 6 18" />
    </>
  ),
  door: (
    <>
      <path d="M5 21h14M7 21V4h10v17M13 12h.01" />
    </>
  ),
  filter: <path d="M4 5h16l-6 7v5l-4 2v-7L4 5Z" />,
  grid: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
      <rect x="14" y="14" width="7" height="7" rx="1" />
    </>
  ),
  help: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9a2.7 2.7 0 0 1 5.2 1c0 2-2.7 2.2-2.7 4M12 18h.01" />
    </>
  ),
  home: (
    <>
      <path d="m3 11 9-8 9 8" />
      <path d="M5 10v11h14V10M9 21v-7h6v7" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="10" width="14" height="11" rx="2" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3" />
    </>
  ),
  list: (
    <>
      <path d="M8 6h13M8 12h13M8 18h13" />
      <path d="M3 6h.01M3 12h.01M3 18h.01" />
    </>
  ),
  logout: (
    <>
      <path d="M13 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h7" />
      <path d="M9 12h11" />
      <path d="m16 8 4 4-4 4" />
    </>
  ),
  map: (
    <>
      <path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Z" />
      <path d="M9 3v15M15 6v15" />
    </>
  ),
  menu: (
    <>
      <path d="M4 7h16M4 12h16M4 17h16" />
    </>
  ),
  moon: <path d="M20 15.2A8.5 8.5 0 0 1 8.8 4 8.5 8.5 0 1 0 20 15.2Z" />,
  people: (
    <>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8" />
    </>
  ),
  pin: (
    <>
      <path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z" />
      <circle cx="12" cy="10" r="2.5" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  release: (
    <>
      <path d="M12 14V3" />
      <path d="m8 7 4-4 4 4" />
      <path d="M8.5 9.5H7a2.5 2.5 0 0 0-2.5 2.5v6.5A2.5 2.5 0 0 0 7 21h10a2.5 2.5 0 0 0 2.5-2.5V12A2.5 2.5 0 0 0 17 9.5h-1.5" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-4-4" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2h-4V21a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 3 14H2.8v-4H3a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1a1.7 1.7 0 0 0 1.9.3 1.7 1.7 0 0 0 1-1.6v-.2h4V3a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2v4H21a1.7 1.7 0 0 0-1.6 1Z" />
    </>
  ),
  shield: (
    <>
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </>
  ),
  swap: (
    <>
      <circle cx="12" cy="10" r="2.1" />
      <path d="M8.8 16.2a3.6 3.6 0 0 1 6.4 0Z" />
      <path d="M7.6 4.8A8.5 8.5 0 0 1 20 14.2" />
      <path d="M17.2 12.2 20 14.8 22.3 11.8" />
      <path d="M16.4 19.2A8.5 8.5 0 0 1 4 9.8" />
      <path d="M1.7 12.2 4 9.2 6.8 11.8" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21a8 8 0 0 1 16 0" />
    </>
  ),
  warning: (
    <>
      <path d="M10.3 3.7 2.4 18a2 2 0 0 0 1.8 3h15.6a2 2 0 0 0 1.8-3L13.7 3.7a2 2 0 0 0-3.4 0Z" />
      <path d="M12 9v4M12 17h.01" />
    </>
  ),
};

function Icon({
  name,
  size = 20,
  className = "",
}: {
  name: IconName;
  size?: number;
  className?: string;
}) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}

type ActionMotion = "check" | "swap" | "door" | "flag" | "plus" | "arrow";

function ActionButton({
  className,
  icon,
  motion = "check",
  onClick,
  children,
}: {
  className: string;
  icon: IconName;
  motion?: ActionMotion;
  onClick: () => void;
  children: ReactNode;
}) {
  const [acting, setActing] = useState(false);
  const handleClick = () => {
    if (acting) return;
    setActing(true);
    window.setTimeout(() => {
      onClick();
      setActing(false);
    }, 260);
  };
  return (
    <button
      type="button"
      className={`${className} action-btn motion-${motion} ${acting ? "is-acting" : ""}`}
      onClick={handleClick}
    >
      <span className="action-btn-icon" aria-hidden="true">
        <Icon name={icon} size={15} />
      </span>
      <span>{children}</span>
    </button>
  );
}

type LogoVariant = "auto" | "light" | "dark" | "bare-white" | "bare-brand";

function AvailaRoomMark({
  variant = "auto",
  size = 40,
  className = "",
}: {
  variant?: LogoVariant;
  size?: number;
  className?: string;
}) {
  const uid = useId().replace(/:/g, "");
  const gradId = `ar-brand-${uid}`;
  const lightBgId = `ar-light-${uid}`;
  const maskId = `ar-mask-${uid}`;
  const hasTile = variant === "auto" || variant === "light" || variant === "dark";
  const frontRows = [0, 1, 2, 3, 4, 5];
  const wingRows = [0, 1, 2];
  const leftSlats = [0, 1, 2, 3, 4, 5, 6];

  return (
    <svg
      className={`ar-logo-mark ar-logo-${variant} ${className}`}
      width={size}
      height={size}
      viewBox={hasTile ? "0 0 120 120" : "10 20 100 76"}
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="12%" y1="10%" x2="90%" y2="92%">
          <stop offset="0%" stopColor="#0B0B2C" />
          <stop offset="52%" stopColor="#2C1748" />
          <stop offset="100%" stopColor="#690C27" />
        </linearGradient>
        <linearGradient id={lightBgId} x1="8%" y1="4%" x2="92%" y2="96%">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="55%" stopColor="#F5F4F2" />
          <stop offset="100%" stopColor="#DFDDDA" />
        </linearGradient>
        <mask id={maskId}>
          <rect x="0" y="0" width="120" height="120" fill="black" />
          {/* Base plinth */}
          <rect x="13" y="88.5" width="94" height="4.4" rx="1.4" fill="white" />
          {/* Left sloped perspective wing of main tower */}
          <polygon points="18,85.5 41.5,24.5 47.2,24.5 47.2,85.5" fill="white" />
          {/* Main front facade of main tower */}
          <polygon points="49.8,24.5 67.5,31.2 78.2,85.5 49.8,85.5" fill="white" />
          {/* Connected right architectural wing */}
          <polygon points="73.2,47.5 96,55.8 101.6,85.5 80.6,85.5" fill="white" />

          {/* Clean structural gap separating main tower and right wing */}
          <polygon points="67.8,34 70.6,35 81.2,86 78.4,86" fill="black" />

          {/* Left sloped facade louver cutouts */}
          {leftSlats.map((row) => {
            const y = 32 + row * 7.4;
            const xLeft = 39.2 - row * 2.85;
            return (
              <polygon
                key={row}
                points={`${xLeft},${y} ${xLeft + 5.6},${y - 1.3} ${xLeft + 4.7},${y + 2.3} ${xLeft - 1.1},${y + 3.6}`}
                fill="black"
              />
            );
          })}
          {/* Thin vertical shadow flute on left wall */}
          <polygon points="36.2,85.5 43.2,30 44.8,30 38.4,85.5" fill="black" />

          {/* Main tower top skylight header cutout */}
          <polygon points="52.6,30.2 64.5,34.4 65.4,38.8 52.6,34.8" fill="black" />

          {/* Main tower 3x6 perspective window grid */}
          {frontRows.map((row) => {
            const y0 = 39.2 + row * 7.4;
            const widthGrow = row * 1.45;
            const colW = (13.6 + widthGrow) / 3;
            return [0, 1, 2].map((col) => {
              const x = 52.4 + col * (colW + 1.45);
              const slope = col * 0.85;
              return (
                <polygon
                  key={`f-${row}-${col}`}
                  points={`${x},${y0 + slope} ${x + colW - 0.5},${y0 + slope + 0.7} ${x + colW + 0.1},${y0 + slope + 4.7} ${x + 0.4},${y0 + slope + 4.1}`}
                  fill="black"
                />
              );
            });
          })}

          {/* Right wing signature diamond lattice cutouts */}
          {[
            [79.2, 55.2],
            [85.8, 57.6],
            [92.4, 60.0],
            [82.8, 61.2],
            [89.4, 63.6],
          ].map(([cx, cy], idx) => (
            <rect
              key={`d-${idx}`}
              x={cx - 2.2}
              y={cy - 2.2}
              width={4.4}
              height={4.4}
              transform={`rotate(45 ${cx} ${cy})`}
              fill="black"
            />
          ))}

          {/* Right wing lower 3x3 window grid */}
          {wingRows.map((row) => {
            const y0 = 67.6 + row * 5.6;
            return [0, 1, 2].map((col) => {
              const x = 80.2 + row * 0.75 + col * 5.6;
              const slope = col * 0.7;
              return (
                <polygon
                  key={`w-${row}-${col}`}
                  points={`${x},${y0 + slope} ${x + 3.6},${y0 + slope + 0.5} ${x + 4.1},${y0 + slope + 3.6} ${x + 0.5},${y0 + slope + 3.1}`}
                  fill="black"
                />
              );
            });
          })}
        </mask>
      </defs>

      {hasTile && (
        <>
          <rect
            className="ar-tile-light"
            x="2"
            y="2"
            width="116"
            height="116"
            rx="28"
            fill={`url(#${lightBgId})`}
            stroke="rgba(11, 11, 44, 0.08)"
            strokeWidth="1.5"
          />
          <rect
            className="ar-tile-dark"
            x="2"
            y="2"
            width="116"
            height="116"
            rx="28"
            fill={`url(#${gradId})`}
          />
        </>
      )}
      <rect
        className="ar-glyph-brand"
        x="0"
        y="0"
        width="120"
        height="120"
        fill={`url(#${gradId})`}
        mask={`url(#${maskId})`}
      />
      <rect
        className="ar-glyph-white"
        x="0"
        y="0"
        width="120"
        height="120"
        fill="#FFFFFF"
        mask={`url(#${maskId})`}
      />
    </svg>
  );
}

function Brand({ inverse = false, onClick }: { inverse?: boolean; onClick?: () => void }) {
  return (
    <button
      type="button"
      className={`brand ${inverse ? "brand-inverse" : ""}`}
      onClick={onClick}
      aria-label="AvailaRoom home"
    >
      <span className={`brand-mark ${inverse ? "bare" : ""}`}>
        <AvailaRoomMark variant={inverse ? "bare-white" : "auto"} size={40} />
      </span>
      <span>
        <b>
          AVAILA<span>ROOM</span>
        </b>
        <small>QUEZON CITY UNIVERSITY</small>
      </span>
    </button>
  );
}

function ThemeButton({ dark, toggle }: { dark: boolean; toggle: () => void }) {
  return (
    <button
      type="button"
      className="icon-btn"
      onClick={toggle}
      aria-label={`Switch to ${dark ? "light" : "dark"} mode`}
    >
      <Icon name={dark ? "sun" : "moon"} size={18} />
    </button>
  );
}

const landingSteps = [
  {
    icon: "map" as IconName,
    title: "Pick a building",
    text: "Start from the San Bartolome campus map and open any academic or laboratory building.",
  },
  {
    icon: "building" as IconName,
    title: "Explore each floor",
    text: "Inspect the interactive floor stack and jump straight into the architectural room layout.",
  },
  {
    icon: "calendar" as IconName,
    title: "Reserve a room",
    text: "View room details, check upcoming schedules, and submit your reservation in seconds.",
  },
];

const corePersonalityPillars: {
  id: string;
  index: string;
  icon: IconName;
  title: string;
  lead: string;
  body: string;
  proof: string;
}[] = [
  {
    id: "innovative",
    index: "01",
    icon: "map",
    title: "Innovative",
    lead: "A smarter way to navigate campus",
    body: "Centralized discovery replaces scattered room checks.",
    proof: "3D floor stacks, live room search & instant building navigation",
  },
  {
    id: "reliable",
    index: "02",
    icon: "shield",
    title: "Reliable",
    lead: "Confidence in every room decision",
    body: "Official schedules and verified occupancy guide availability.",
    proof: "Protected class occurrences & Campus Security verification",
  },
  {
    id: "informative",
    index: "03",
    icon: "grid",
    title: "Informative",
    lead: "Useful information, clearly presented",
    body: "Building, floor and room details stay easy to identify.",
    proof: "4 QCU San Bartolome buildings mapped floor by floor",
  },
];

type SocialPoster = {
  id: string;
  tag: string;
  title: string;
  handle: string;
  caption: string;
  hashtags: string;
  likes: number;
  variant: "launch" | "benefits" | "campus" | "protection" | "discovery";
  photo?: string;
};

const sampleSocialPosts: SocialPoster[] = [
  {
    id: "post-launch",
    tag: "Product Website Launch",
    title: "Website Launch Coming soon!",
    handle: "@availaroom",
    caption:
      "AvailaRoom is bringing real-time classroom visibility and floor-by-floor navigation to Quezon City University San Bartolome.",
    hashtags: "#AvailaRoom #QCUSanBartolome #SmartCampus",
    likes: 184,
    variant: "launch",
  },
  {
    id: "post-benefits",
    tag: "Brand Benefits Awareness",
    title: "No more zoom, Just find your Room!",
    handle: "@availaroom",
    caption:
      "Greater transparency, smarter facility use, stronger communication, easier navigation, and less wasted time across campus.",
    hashtags: "#NoMoreZoomFindYourRoom #QCU #CampusTech",
    likes: 242,
    variant: "benefits",
  },
  {
    id: "post-campus",
    tag: "Campus Directory",
    title: "4 Buildings. 1 Unified Directory.",
    handle: "@availaroom",
    caption:
      "Explore New Academic Building, Bautista Building, Belmonte Hall, and Main Administration Building from one interactive map.",
    hashtags: "#QCUCampus #SanBartolome #AvailaRoom",
    likes: 156,
    variant: "campus",
    photo: qcuMainBuilding,
  },
  {
    id: "post-protection",
    tag: "Faculty Safeguards",
    title: "Official Schedules Stay Protected",
    handle: "@availaroom",
    caption:
      "15-minute guard arrival follow-ups and live turnover sync protect College of Computer Studies classes without accidental cancellations.",
    hashtags: "#QCUFaculty #CCS #SmartScheduling",
    likes: 129,
    variant: "protection",
  },
  {
    id: "post-discovery",
    tag: "Student Guide",
    title: "Find Open Classrooms in Seconds",
    handle: "@availaroom",
    caption:
      "Check live classroom and auditorium availability, inspect 2D floor plans, and submit P4 room requests verified by Campus Security.",
    hashtags: "#QCUStudents #CampusNavigation #AvailaRoom",
    likes: 208,
    variant: "discovery",
    photo: nabExterior,
  },
];

const campusShowcase = [
  {
    id: "campus-overview",
    name: "San Bartolome Campus",
    subtitle: "Aerial overview of all four campus buildings",
    image: qcuTiltedMap,
    alt: "Aerial view of the Quezon City University San Bartolome campus",
  },
  {
    id: "nab",
    name: "New Academic Building",
    subtitle: "Classrooms, Main Library, Digital Library & Student Services",
    image: nabExterior,
    alt: "New Academic Building at Quezon City University",
  },
  {
    id: "bautista",
    name: "Bautista Building",
    subtitle: "Computer & Science Laboratories, Canteen & Auditorium",
    image: bautistaExterior,
    alt: "Bautista Building at Quezon City University",
  },
  {
    id: "ic",
    name: "Belmonte Hall",
    subtitle: "IT Training Center & Academic Spaces",
    image: qcuBelmonteHall,
    alt: "Belmonte Hall at Quezon City University San Bartolome",
  },
  {
    id: "admin",
    name: "Administration Building",
    subtitle: "Registrar, Faculty & Student Offices",
    image: qcuAdminBuilding,
    alt: "Quezon City University Administration Building facade",
  },
];

function Landing({
  go,
  dark,
  toggleTheme,
}: {
  go: (s: Screen) => void;
  dark: boolean;
  toggleTheme: () => void;
}) {
  const auth = useAuth();
  const signedIn = auth.status === "active" && !!auth.user && !!auth.role;
  const openDashboard = () => go(signedIn ? auth.role! : "login");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [activeShowcase, setActiveShowcase] = useState(0);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [scrolled, setScrolled] = useState(false);
  const [heroOffset, setHeroOffset] = useState(0);
  const [carouselHovered, setCarouselHovered] = useState(false);
  const [activePoster, setActivePoster] = useState<SocialPoster | null>(null);
  const [activeMv, setActiveMv] = useState<"mission" | "vision" | null>(null);
  const landingRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!mobileOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [mobileOpen]);

  // Smooth scroll progress bar, sticky nav elevation, and subtle hero parallax.
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const onScroll = () => {
      const y = window.scrollY;
      const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      setScrollProgress(Math.min(1, Math.max(0, y / max)));
      setScrolled(y > 24);
      if (!reduced) {
        setHeroOffset(Math.min(120, y * 0.22));
      }
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Storytelling scroll-triggered reveals that settle once and stay visible.
  useEffect(() => {
    const root = landingRef.current;
    if (!root) return;
    const targets = Array.from(root.querySelectorAll<HTMLElement>("[data-reveal]"));
    if (
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      typeof IntersectionObserver === "undefined"
    ) {
      targets.forEach((el) => el.classList.add("is-visible"));
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.14, rootMargin: "0px 0px -40px 0px" },
    );
    targets.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  // GSAP + ScrollTrigger enhanced staggered reveals for editorial sections.
  useEffect(() => {
    const root = landingRef.current;
    if (!root || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = gsap.context(() => {
      gsap.utils.toArray<HTMLElement>(".gsap-section").forEach((section) => {
        const items = section.querySelectorAll<HTMLElement>(".gsap-stagger");
        if (items.length === 0) return;
        gsap.fromTo(
          items,
          { opacity: 0, y: 42, scale: 0.96 },
          {
            opacity: 1,
            y: 0,
            scale: 1,
            duration: 0.82,
            stagger: 0.14,
            ease: "power3.out",
            clearProps: "transform",
            scrollTrigger: {
              trigger: section,
              start: "top 82%",
              once: true,
            },
          },
        );
      });
      const mvLeft = root.querySelector<HTMLElement>(".mv-card.is-mission");
      const mvRight = root.querySelector<HTMLElement>(".mv-card.is-vision");
      if (mvLeft && mvRight) {
        gsap.fromTo(
          mvLeft,
          { opacity: 0, x: -36, y: 24 },
          {
            opacity: 1,
            x: 0,
            y: 0,
            duration: 0.85,
            ease: "power3.out",
            clearProps: "transform",
            scrollTrigger: { trigger: "#mission", start: "top 82%", once: true },
          },
        );
        gsap.fromTo(
          mvRight,
          { opacity: 0, x: 36, y: 24 },
          {
            opacity: 1,
            x: 0,
            y: 0,
            duration: 0.85,
            delay: 0.1,
            ease: "power3.out",
            clearProps: "transform",
            scrollTrigger: { trigger: "#mission", start: "top 82%", once: true },
          },
        );
      }
    }, root);
    return () => ctx.revert();
  }, []);

  const carouselStopped = carouselHovered || activePoster !== null;

  const renderPosterArtwork = (post: SocialPoster) => {
    if (post.variant === "launch") {
      return (
        <div className="poster-art poster-launch">
          <div className="poster-logo-mini">
            <AvailaRoomMark variant="bare-white" size={28} />
            <span>AVAILAROOM</span>
          </div>
          <div className="poster-launch-headline">
            <strong>Website Launch</strong>
            <em>Coming soon!</em>
          </div>
          <div className="poster-url-bar">github.availaroom.io</div>
          <div className="poster-footer-handles">
            <span>@availaroom</span>
            <span>@qcu.edu.ph</span>
          </div>
        </div>
      );
    }
    if (post.variant === "benefits") {
      return (
        <div className="poster-art poster-benefits">
          <div className="poster-logo-mini dark">
            <AvailaRoomMark variant="bare-brand" size={24} />
            <span>AVAILAROOM</span>
          </div>
          <strong className="poster-benefits-title">
            No more zoom,
            <br />
            Just find your
            <br />
            Room!
          </strong>
          <div className="poster-benefits-pills">
            <span>+ Greater Transparency</span>
            <span className="solid-plum">Smarter Facility Use</span>
            <span>+ Stronger Communication</span>
            <span className="solid-burgundy">Easier Navigation</span>
            <span>+ Less Wasted Time</span>
          </div>
          <div className="poster-footer-handles dark">
            <span>@availaroom</span>
            <span>@qcu.edu.ph</span>
          </div>
        </div>
      );
    }
    if (post.variant === "protection") {
      return (
        <div className="poster-art poster-protection">
          <div className="poster-logo-mini">
            <AvailaRoomMark variant="bare-white" size={26} />
            <span>AVAILAROOM</span>
          </div>
          <span className="poster-gold-chip">QCU Faculty Safeguards</span>
          <strong>Official Schedules Stay Protected</strong>
          <p>15-min guard arrival checks & live room turnover sync for QCU classrooms.</p>
          <div className="poster-footer-handles">
            <span>College of Computer Studies</span>
            <span>@qcu.edu.ph</span>
          </div>
        </div>
      );
    }
    return (
      <div className="poster-art poster-photo">
        <img draggable={false} src={post.photo} alt={post.title} />
        <div className="poster-photo-scrim" />
        <div className="poster-photo-top">
          <AvailaRoomMark variant="bare-white" size={24} />
          <span>{post.tag}</span>
        </div>
        <div className="poster-photo-bottom">
          <strong>{post.title}</strong>
          <small>QCU San Bartolome · @availaroom</small>
        </div>
      </div>
    );
  };

  const handleCardSpotlight = (event: React.MouseEvent<HTMLElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    event.currentTarget.style.setProperty("--mx", `${event.clientX - rect.left}px`);
    event.currentTarget.style.setProperty("--my", `${event.clientY - rect.top}px`);
  };

  const currentVisual = campusShowcase[activeShowcase];

  return (
    <div className="landing" ref={landingRef}>
      <div
        className="scroll-progress"
        style={{ transform: `scaleX(${scrollProgress})` }}
        aria-hidden="true"
      />
      <header className={`landing-nav ${scrolled ? "is-scrolled" : ""}`}>
        <Brand onClick={() => go("landing")} />
        <nav id="landing-menu" className={mobileOpen ? "open" : ""} aria-label="Main">
          <a href="#how-it-works" onClick={() => setMobileOpen(false)}>
            How it works
          </a>
          <a href="#mission" onClick={() => setMobileOpen(false)}>
            Mission
          </a>
          <a href="#campus" onClick={() => setMobileOpen(false)}>
            Campus
          </a>
          <a href="#community" onClick={() => setMobileOpen(false)}>
            Community
          </a>
          <button className="mobile-nav-login" onClick={() => go("login")}>
            {signedIn ? "Switch account" : "Log in"}
          </button>
        </nav>
        <div className="nav-actions">
          <ThemeButton dark={dark} toggle={toggleTheme} />
          <button className="btn btn-ghost desktop-login" onClick={() => go("login")}>
            {signedIn ? "Switch account" : "Log in"}
          </button>
          <button className="btn btn-primary" onClick={openDashboard}>
            {signedIn ? "Open dashboard" : "Find a room"} <Icon name="arrow" size={17} />
          </button>
          <button
            className="icon-btn mobile-menu"
            onClick={() => setMobileOpen(!mobileOpen)}
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileOpen}
            aria-controls="landing-menu"
          >
            <Icon name={mobileOpen ? "close" : "menu"} />
          </button>
        </div>
      </header>

      <main>
        <section className="hero">
          <img draggable={false}
            className="hero-photo"
            src={qcuMainBuilding}
            alt="Quezon City University Main Building at San Bartolome Campus"
            style={{
              transform: `translate3d(0, ${heroOffset}px, 0) scale(${1.04 + heroOffset * 0.0005})`,
            }}
          />
          <div className="hero-overlay" />
          <div className="hero-content">
            <div className="eyebrow light hero-enter">
              <span /> QCU San Bartolome
            </div>
            <h1 className="hero-enter">
              No more Zoom,
              <br />
              just find your <em>Room.</em>
            </h1>
            <p className="hero-enter">
              Navigate Quezon City University buildings, view interactive floor layouts, and reserve
              the right space without the hallway guesswork.
            </p>
            <div className="hero-actions hero-enter">
              <button className="btn btn-white" onClick={openDashboard}>
                {signedIn ? "Open dashboard" : "Find a room"} <Icon name="arrow" size={18} />
              </button>
              <button className="btn btn-glass" onClick={() => go("login")}>
                {signedIn ? "Switch account" : "Log in"}
              </button>
            </div>
            <p className="hero-status hero-enter">
              <Icon name="pin" size={14} />
              <span>San Bartolome Main Campus · Quezon City University</span>
            </p>
          </div>
          <a className="hero-scroll-cue" href="#how-it-works">
            <span>Scroll to explore</span>
            <i aria-hidden="true" />
          </a>
        </section>

        <section className="steps-section" id="how-it-works" aria-labelledby="steps-title">
          <div className="story-header" data-reveal="">
            <h2 id="steps-title">Find an open room in three steps</h2>
            <p>
              Move smoothly from the aerial campus overview down to an individual classroom door.
            </p>
          </div>
          <ol className="steps-grid">
            {landingSteps.map((step, index) => (
              <li
                className="step-card"
                key={step.title}
                data-reveal=""
                style={{ "--reveal-delay": `${index * 110}ms` } as React.CSSProperties}
                onMouseMove={handleCardSpotlight}
              >
                <div className="step-top">
                  <span className="step-icon">
                    <Icon name={step.icon} size={22} />
                  </span>
                  <span className="step-number">0{index + 1}</span>
                </div>
                <h3>{step.title}</h3>
                <p>{step.text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section
          className="mission-vision-section gsap-section"
          id="mission"
          aria-labelledby="mission-heading"
        >
          <div className={`mv-grid ${activeMv ? `focus-${activeMv}` : ""}`}>
            <article
              className={`mv-card is-mission ${activeMv === "mission" ? "is-active" : ""}`}
              onMouseMove={handleCardSpotlight}
              onMouseEnter={() => setActiveMv("mission")}
              onMouseLeave={() => setActiveMv(null)}
              onClick={() => setActiveMv((prev) => (prev === "mission" ? null : "mission"))}
            >
              <h2 id="mission-heading">
                MISSION
                <span className="mv-underline" aria-hidden="true" />
              </h2>
              <p>
                To simplify campus room navigation and management through an accessible, reliable,
                and innovative digital platform that empowers the community with accurate room
                information, efficient coordination, and smarter facility utilization.
              </p>
            </article>
            <article
              className={`mv-card is-vision ${activeMv === "vision" ? "is-active" : ""}`}
              onMouseMove={handleCardSpotlight}
              onMouseEnter={() => setActiveMv("vision")}
              onMouseLeave={() => setActiveMv(null)}
              onClick={() => setActiveMv((prev) => (prev === "vision" ? null : "vision"))}
            >
              <h2>
                OUR VISION
                <span className="mv-underline" aria-hidden="true" />
              </h2>
              <p>
                To create a smarter, more connected university environment where every student,
                instructor, and campus personnel can locate, access, and manage learning spaces with
                ease, confidence, and efficiency.
              </p>
            </article>
          </div>
        </section>

        <section
          className="personality-section gsap-section"
          id="personality"
          aria-label="AvailaRoom pillars"
        >
          <div className="personality-grid">
            {corePersonalityPillars.map((pillar) => (
              <article
                className="personality-card gsap-stagger"
                key={pillar.id}
                onMouseMove={handleCardSpotlight}
              >
                <span className="personality-top-bar" aria-hidden="true" />
                <h3>{pillar.title}</h3>
                <b>{pillar.lead}</b>
                <p>{pillar.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="campus-preview" id="campus" aria-labelledby="campus-title">
          <div className="campus-copy" data-reveal="">
            <h2 id="campus-title">Know where to go before you get there</h2>
            <p>Preview each building across QCU San Bartolome before opening the directory.</p>
            <ul className="campus-buildings" role="list">
              {campusShowcase.slice(1).map((item, index) => {
                const showcaseIndex = index + 1;
                const isSelected = activeShowcase === showcaseIndex;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      className={`campus-building-btn ${isSelected ? "active" : ""}`}
                      onMouseEnter={() => setActiveShowcase(showcaseIndex)}
                      onFocus={() => setActiveShowcase(showcaseIndex)}
                      onClick={() => setActiveShowcase(showcaseIndex)}
                      aria-pressed={isSelected}
                    >
                      <div>
                        <b>{item.name}</b>
                        <span>{item.subtitle}</span>
                      </div>
                      <Icon name="chevron" size={16} />
                    </button>
                  </li>
                );
              })}
            </ul>
            <button className="btn btn-primary" onClick={openDashboard}>
              Open room directory <Icon name="arrow" size={17} />
            </button>
          </div>
          <figure className="campus-visual" data-reveal="">
            {campusShowcase.map((item, idx) => (
              <img draggable={false}
                key={item.id}
                src={item.image}
                alt={item.alt}
                className={idx === activeShowcase ? "active" : ""}
              />
            ))}
            <div className="campus-visual-scrim" aria-hidden="true" />
            <figcaption>
              <b>{currentVisual.name}</b>
              <span>{currentVisual.subtitle}</span>
            </figcaption>
          </figure>
        </section>

        <section
          className="social-showcase-section gsap-section"
          id="community"
          aria-labelledby="social-heading"
        >
          <div className="social-showcase-head gsap-stagger">
            <div>
              <h2 id="social-heading">AvailaRoom in the community</h2>
              <p>
                Explore sample campus posters and launch campaigns. Hover or tap any post to pause
                and view details.
              </p>
            </div>
          </div>

          <div
            className={`social-marquee-viewport ${carouselStopped ? "is-paused" : ""}`}
            onMouseEnter={() => setCarouselHovered(true)}
            onMouseLeave={() => setCarouselHovered(false)}
          >
            <div className="social-marquee-track">
              {[...sampleSocialPosts, ...sampleSocialPosts].map((post, idx) => (
                <article
                  key={`${post.id}-${idx}`}
                  className="social-post-card"
                  onClick={() => setActivePoster(post)}
                >
                  <button
                    type="button"
                    className="social-poster-trigger"
                    onClick={(e) => {
                      e.stopPropagation();
                      setActivePoster(post);
                    }}
                    aria-label={`Inspect ${post.tag} poster`}
                  >
                    {renderPosterArtwork(post)}
                  </button>
                  <div className="social-post-meta">
                    <div className="social-post-title-row">
                      <b>{post.tag}</b>
                      <small>{post.handle}</small>
                    </div>
                    <p>{post.caption}</p>
                    <div className="social-post-actions">
                      <button
                        type="button"
                        className="social-chip-btn preview"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActivePoster(post);
                        }}
                      >
                        <span>View post</span>
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="landing-cta-band" data-reveal="">
          <div className="landing-cta-inner">
            <div>
              <h2>Ready to explore the campus?</h2>
              <p>Jump straight into the interactive QCU room directory or sign in to book.</p>
            </div>
            <div className="landing-cta-actions">
              <button className="btn btn-white" onClick={openDashboard}>
                {signedIn ? "Open dashboard" : "Find a room"} <Icon name="arrow" size={17} />
              </button>
              <button className="btn btn-glass" onClick={() => go("login")}>
                {signedIn ? "Switch account" : "Log in"}
              </button>
            </div>
          </div>
        </section>
      </main>

      <footer id="footer">
        <div className="footer-brand">
          <div className="footer-logo-lockup">
            <AvailaRoomMark variant="bare-white" size={44} />
            <span>
              <b>
                AVAILA<span>ROOM</span>
              </b>
              <small>QUEZON CITY UNIVERSITY</small>
            </span>
          </div>
          <p>Making every room on campus easier to find and smarter to use.</p>
        </div>
        <nav aria-label="Footer">
          <b>AvailaRoom</b>
          <button onClick={openDashboard}>{signedIn ? "Open dashboard" : "Find a room"}</button>
          <a href="#how-it-works">How it works</a>
          <a href="#campus">Campus</a>
          <button onClick={() => go("login")}>{signedIn ? "Switch account" : "Log in"}</button>
        </nav>
        <div>
          <b>Quezon City University</b>
          <span>San Bartolome Campus</span>
          <span>Quirino Highway, Quezon City</span>
        </div>
        <small>© {new Date().getFullYear()} AvailaRoom · Quezon City University</small>
      </footer>

      {activePoster && (
        <div className="modal-backdrop" onMouseDown={() => setActivePoster(null)}>
          <div
            className="booking-modal social-poster-modal"
            role="dialog"
            aria-modal="true"
            aria-label={activePoster.tag}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="modal-close"
              onClick={() => setActivePoster(null)}
              aria-label="Close post preview"
            >
              <Icon name="close" />
            </button>
            <span className="modal-priority-chip">{activePoster.tag}</span>
            <div className="social-modal-poster">{renderPosterArtwork(activePoster)}</div>
            <p className="social-modal-caption">{activePoster.caption}</p>
            <p className="social-modal-tags">{activePoster.hashtags}</p>
          </div>
        </div>
      )}
    </div>
  );
}

function Login({ go, dark, toggleTheme }: {
  go: (s: Screen) => void;
  dark: boolean;
  toggleTheme: () => void;
}) {
  const auth = useAuth();
  const [email, setEmail] = useState(() => {
    try { return window.localStorage.getItem("availaroom-remembered-email-v1") || ""; } catch { return ""; }
  });
  const [rememberEmail, setRememberEmail] = useState(() => !!email);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const passwordId = useId();
  const emailId = useId();
  const confirmId = useId();
  const resetId = useId();
  const [fieldErrors, setFieldErrors] = useState<{email?: string; password?: string; confirm?: string}>({});
  const [lastAction, setLastAction] = useState<"password" | "google" | "azure" | "passkey" | "recovery" | null>(null);
  const [dismissedError, setDismissedError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<"password" | "google" | "azure" | "passkey" | "recovery" | null>(null);
  const pendingRef = useRef(false);
  const redirectTimer = useRef<number | null>(null);
  const mountedRef = useRef(false);
  const [capsLock, setCapsLock] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [helpDialog, setHelpDialog] = useState<"help" | "terms" | "privacy" | null>(null);
  const [helpTab, setHelpTab] = useState<"reset" | "access" | "support">("reset");
  const [resetEmail, setResetEmail] = useState("");
  const [resetSent, setResetSent] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLFormElement>(null);
  usePanelResize(cardRef, true);
  // HelpPanelMotion owns help content height. Do not animate the dialog
  // itself at the same time, which would cause a second geometry change.
  usePanelResize(dialogRef, helpDialog === "terms" || helpDialog === "privacy");

  const isRecovery = auth.status === "recovery";
  const checking = auth.status === "loading" || auth.status === "checking-access";
  const needsAccess =
    auth.status === "pending" ||
    auth.status === "suspended" ||
    (auth.status === "error" && auth.user !== null);
  const needsMfa = auth.status === "mfa-required";
  const showSignIn = !isRecovery && !checking && !needsAccess && !needsMfa && auth.status !== "active";
  const disabled = auth.busy || pendingAction !== null || checking || auth.status === "unconfigured";
  const displayedError = formError ?? (auth.error === dismissedError ? null : auth.error);
  const credentialError = (showSignIn && lastAction === "password") || (isRecovery && lastAction === "recovery") ? displayedError : null;
  const providerError = showSignIn && !credentialError ? displayedError : null;
  const emailError = fieldErrors.email;
  const passwordError = fieldErrors.password || credentialError;
  const confirmError = fieldErrors.confirm;
  const clearInputError = (field: "email" | "password" | "confirm") => {
    setFieldErrors(old => ({...old, [field]: undefined}));
    setFormError(null);
    setDismissedError(auth.error);
  };

  useEffect(() => {
    setPassword("");
    setConfirmPassword("");
    setShowPass(false);
    setCapsLock(false);
    setFormError(null);
    setFieldErrors({});
    setDismissedError(null);
  }, [auth.status]);

  useEffect(() => {
    if (!helpDialog) return;
    const previousFocus = document.activeElement;
    const dialog = dialogRef.current;
    dialog?.querySelector<HTMLButtonElement>("button")?.focus();
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setHelpDialog(null);
        return;
      }
      if (event.key !== "Tab" || !dialog) return;
      const controls = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), a[href], [tabindex="0"]',
        ),
      ).filter((element) => element.offsetParent !== null);
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (!first || !last) {
        event.preventDefault();
        dialog.focus();
      } else if (
        event.shiftKey &&
        (document.activeElement === first || !dialog.contains(document.activeElement))
      ) {
        event.preventDefault();
        last.focus();
      } else if (
        !event.shiftKey &&
        (document.activeElement === last || !dialog.contains(document.activeElement))
      ) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("keydown", handleKey);
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus({ preventScroll: true });
      }
    };
  }, [helpDialog]);

  const releasePending = () => {
    if (redirectTimer.current !== null) window.clearTimeout(redirectTimer.current);
    redirectTimer.current = null;
    pendingRef.current = false;
    setPendingAction(null);
  };

  useEffect(() => {
    mountedRef.current = true;
    // If the user returns with the browser Back button, restore the controls.
    const resume = (event: PageTransitionEvent) => {
      if (event.persisted && redirectTimer.current !== null) releasePending();
    };
    window.addEventListener("pageshow", resume);
    return () => {
      mountedRef.current = false;
      window.removeEventListener("pageshow", resume);
      if (redirectTimer.current !== null) window.clearTimeout(redirectTimer.current);
      redirectTimer.current = null;
    };
  }, []);

  const runLoginAction = async (action: NonNullable<typeof pendingAction>, work: () => Promise<unknown>) => {
    if (disabled || pendingRef.current) return;
    pendingRef.current = true;
    setPendingAction(action);
    setLastAction(action);
    setDismissedError(null);
    setShowPass(false);
    let redirecting = false;
    try {
      const result = await work();
      // OAuth resolves as soon as location.assign is invoked. Do not flicker
      // back to idle while the external provider is still loading.
      if (mountedRef.current && (action === "google" || action === "azure") && result === true) {
        redirecting = true;
        redirectTimer.current = window.setTimeout(() => {
          releasePending();
          setFormError("The sign-in page is taking longer than expected. Please try again.");
        }, 20_000);
      }
    } finally {
      if (!redirecting && mountedRef.current) releasePending();
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (disabled) return;
    setFormError(null);
    setDismissedError(auth.error);
    const focusField = (id: string) => document.getElementById(id)?.focus();
    if (isRecovery) {
      const errors: typeof fieldErrors = {};
      if (password.length < 12) errors.password = "Use at least 12 characters.";
      if (password !== confirmPassword || !confirmPassword) errors.confirm = "Enter the same password again.";
      setFieldErrors(errors);
      if (errors.password || errors.confirm) {
        focusField(errors.password ? passwordId : confirmId);
        return;
      }
      await runLoginAction("recovery", async () => {
        if (await auth.updatePassword(password)) {
          setPassword("");
          setConfirmPassword("");
        }
      });
      return;
    }
    if (!showSignIn) return;
    const emailInput = event.currentTarget.querySelector<HTMLInputElement>('input[type="email"]');
    const errors: typeof fieldErrors = {};
    if (!email.trim() || !emailInput?.validity.valid) errors.email = "Enter a valid email address.";
    if (!password) errors.password = "Enter your password.";
    setFieldErrors(errors);
    if (errors.email || errors.password) {
      focusField(errors.email ? emailId : passwordId);
      return;
    }
    try {
      if (rememberEmail) window.localStorage.setItem("availaroom-remembered-email-v1", email.trim());
      else window.localStorage.removeItem("availaroom-remembered-email-v1");
    } catch { /* Storage can be unavailable; never block authentication. */ }
    await runLoginAction("password", () => auth.signInWithPassword(email.trim(), password));
  };

  const handleSsoConnect = (provider: "google" | "azure") => {
    if (disabled) return;
    setFormError(null);
    setFieldErrors({});
    void runLoginAction(provider, () => auth.signInWithOAuth(provider));
  };

  const handlePasskey = () => {
    if (disabled) return;
    setFormError(null);
    setFieldErrors({});
    void runLoginAction("passkey", () => auth.signInWithPasskey());
  };
  const primaryLoading = pendingAction === (isRecovery ? "recovery" : "password");
  const pendingMessage = pendingAction === "google" ? "Connecting to Google"
    : pendingAction === "azure" ? "Connecting to Microsoft"
    : pendingAction === "passkey" ? "Waiting for passkey verification"
    : pendingAction === "recovery" ? "Updating password"
    : pendingAction === "password" ? "Signing in" : "";

  const openHelp = (tab: "reset" | "access" | "support") => {
    setHelpTab(tab);
    setResetSent(false);
    setResetError(null);
    setResetEmail(email.trim());
    setHelpDialog("help");
  };

  const submitReset = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (disabled) return;
    if (!resetEmail.trim() || !event.currentTarget.checkValidity()) {
      setResetError("Enter a valid email address.");
      return;
    }
    setResetError(null);
    setResetSent(await auth.requestPasswordReset(resetEmail.trim()));
  };

  const heading = needsMfa
    ? "Two-step verification"
    : isRecovery
    ? "Choose a new password"
    : checking
      ? "Checking your access"
      : auth.status === "pending"
        ? "Access approval required"
        : auth.status === "suspended"
          ? "Access is suspended"
          : needsAccess
            ? "Unable to verify access"
            : auth.status === "active"
              ? "You are signed in"
              : "Sign in to AvailaRoom";

  const returnHome = async () => {
    if (disabled) return;
    // Leaving an unfinished authentication screen cancels its session.
    // Do not expose a protected view or strand the user on a failed challenge.
    if (needsMfa || isRecovery) await auth.signOut();
    go("landing");
  };

  return (
    <div className="login-page login-centered">
      <AuthBackdrop />
      <header className="login-top">
        <div className="login-nav-controls">
          <button type="button" className="login-home-link" disabled={disabled} onClick={() => void returnHome()}>Home</button>
          <ThemeButton dark={dark} toggle={toggleTheme} />
        </div>
        <Brand inverse onClick={() => void returnHome()} />
      </header>
      <div className="login-form-wrap">
        <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">{pendingMessage}</span>
        <form ref={cardRef} className={`login-card${needsMfa ? " login-card-mfa" : isRecovery ? " login-card-recovery" : showSignIn ? " login-card-signin" : ""}`} onSubmit={submit} noValidate aria-busy={auth.busy || checking || pendingAction !== null}>
          <div className="login-heading" key={heading}>
            <h1>{heading}</h1>
            {isRecovery && <p>Choose a password with at least 12 characters.</p>}
          </div>

          {displayedError && !showSignIn && !isRecovery && !needsMfa && (
            <InlineAuthError message={displayedError} />
          )}
          {isRecovery && displayedError && !credentialError && <InlineAuthError message={displayedError} />}
          {auth.status === "unconfigured" && (
            <div className="login-error-banner" role="status">
              <Icon name="warning" size={16} />
              <span>
                Sign-in is not available yet. Please contact the AvailaRoom administrator.
              </span>
            </div>
          )}
          {checking && (
            <p role="status">Verifying your session and assigned access. Please wait.</p>
          )}

          {needsAccess && (
            <div className="help-guide-list">
              <div className="help-guide-item">
                <b>{auth.user?.email || "Signed-in account"}</b>
                <p>
                  {auth.status === "pending"
                    ? "An administrator must approve your campus access before you can continue. Contact the AvailaRoom administrator through your institution's verified support channel."
                    : auth.status === "suspended"
                      ? "Your account cannot access campus dashboards. Contact the AvailaRoom administrator if you believe this is a mistake."
                      : "We could not confirm your assigned access. Try again when your connection is available."}
                </p>
              </div>
              <button
                type="button"
                className="btn btn-primary login-submit"
                disabled={auth.busy}
                onClick={() => void auth.refreshAccess()}
              >
                {auth.busy ? "Checking…" : "Check access again"}
              </button>
              <button
                type="button"
                className="btn btn-soft"
                disabled={auth.busy}
                onClick={() => void auth.signOut()}
              >
                Sign out
              </button>
            </div>
          )}

          {needsMfa && (
            <StaffMfa key={auth.user?.id} busy={auth.busy} getOptions={auth.getMfaOptions}
              enroll={auth.enrollMfa} verify={auth.verifyMfa} error={auth.error} />
          )}

          {auth.status === "active" && (
            <div className="help-guide-list">
              <p>Your account has been approved. Continue to your assigned dashboard.</p>
              <button
                type="button"
                className="btn btn-primary login-submit"
                disabled={auth.busy || !auth.role}
                onClick={() => auth.role && go(auth.role)}
              >
                Continue <Icon name="arrow" size={18} />
              </button>
              <button
                type="button"
                className="btn btn-soft"
                disabled={auth.busy}
                onClick={() => void auth.signOut()}
              >
                Sign out
              </button>
            </div>
          )}

          {showSignIn && (
            <>
              <label className="login-email-group" htmlFor={emailId}>
                Email address
                <input
                  id={emailId}
                  aria-invalid={!!emailError}
                  aria-describedby={emailError ? emailId + "-error" : undefined}
                  type="email"
                  value={email}
                  disabled={disabled}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    clearInputError("email");
                  }}
                  placeholder="Enter your email address"
                  autoComplete="username"
                  inputMode="email"
                  required
                />
                {emailError && <InlineAuthError id={emailId + "-error"} message={emailError} />}
              </label>
            </>
          )}

          {(showSignIn || isRecovery) && (
            <>
              <div className="login-password-group">
                <label htmlFor={passwordId}>{isRecovery ? "New password" : "Password"}</label>
                <div className="password-field">
                  <input
                    id={passwordId}
                    aria-invalid={!!passwordError}
                    aria-describedby={passwordError ? passwordId + "-error" : undefined}
                    type={showPass ? "text" : "password"}
                    value={password}
                    disabled={disabled}
                    onChange={(event) => {
                      setPassword(event.target.value);
                      clearInputError("password");
                    }}
                    onKeyUp={(event) => setCapsLock(event.getModifierState("CapsLock"))}
                    onKeyDown={(event) => setCapsLock(event.getModifierState("CapsLock"))}
                    placeholder={isRecovery ? "At least 12 characters" : "Enter your password"}
                    autoComplete={isRecovery ? "new-password" : "current-password"}
                    minLength={isRecovery ? 12 : undefined}
                    required
                  />
                  <button
                    type="button"
                    className="password-toggle"
                    disabled={disabled}
                    onClick={() => setShowPass(value => !value)}
                    aria-controls={passwordId}
                    aria-label={showPass ? "Hide password" : "Show password"}
                    title={showPass ? "Hide password" : "Show password"}
                  >
                    <PasswordEye visible={showPass} />
                  </button>
                </div>
                {passwordError && <InlineAuthError id={passwordId + "-error"} message={passwordError} />}
                {capsLock && (
                  <span className="caps-warning">
                    <Icon name="warning" size={13} /> Caps Lock is on
                  </span>
                )}
              </div>
              {isRecovery && (
                <label htmlFor={confirmId}>
                  Confirm new password
                  <input
                    id={confirmId}
                    aria-invalid={!!confirmError}
                    aria-describedby={confirmError ? confirmId + "-error" : undefined}
                    type="password"
                    value={confirmPassword}
                    disabled={disabled}
                    onChange={(event) => {
                      setConfirmPassword(event.target.value);
                      clearInputError("confirm");
                    }}
                    autoComplete="new-password"
                    minLength={12}
                    required
                  />
                  {confirmError && <InlineAuthError id={confirmId + "-error"} message={confirmError} />}
                </label>
              )}
              {showSignIn && (
                <div className="form-row login-form-options">
                  <div className="checkbox login-remember" title="Remember your email only, never your password">
                    <span className="remember-control">
                      <input type="checkbox" aria-label="Remember me" checked={rememberEmail} disabled={disabled}
                        onChange={(event) => {
                          setRememberEmail(event.target.checked);
                          if (!event.target.checked) {
                            try { window.localStorage.removeItem("availaroom-remembered-email-v1"); } catch { /* optional preference */ }
                          }
                        }} />
                      <svg className="remember-check" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                        <path d="m3.5 8 3 3 6-6" pathLength="1" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </span>
                    <span>Remember me</span>
                  </div>
                  <button type="button" className="text-link login-forgot" disabled={disabled} onClick={() => openHelp("reset")}>Forgot password?</button>
                  <button type="button" className="text-link login-help-trigger" disabled={disabled} onClick={() => openHelp("access")}>Need help signing in?</button>
                </div>
              )}
              <button type="submit" className="btn btn-primary login-submit auth-action"
                data-auth-action={isRecovery ? "recovery" : "password"} data-loading={primaryLoading}
                aria-busy={primaryLoading} aria-label={isRecovery ? "Update password" : "LOGIN"}
                disabled={disabled}>
                <span className="auth-button-label">{isRecovery ? "Update password" : "LOGIN"}</span>
                {primaryLoading && <AuthLoadingDots />}
              </button>
            </>
          )}

          {showSignIn && (
            <>
              <div className="login-divider" aria-hidden="true"><span>or continue with</span></div>
              <div className="sso-stack" role="group" aria-label="Other sign-in methods">
                <button type="button" className="sso-btn auth-action" data-auth-action="google"
                  data-loading={pendingAction === "google"} aria-busy={pendingAction === "google"} aria-label="Continue with Google"
                  disabled={disabled} onClick={() => handleSsoConnect("google")}>
                  <img draggable={false} src={googleLogo} alt="" width={20} height={20} />
                  <span className="auth-button-label">Continue with Google</span>
                  {pendingAction === "google" && <AuthLoadingDots />}
                </button>
                <button type="button" className="sso-btn auth-action" data-auth-action="azure"
                  data-loading={pendingAction === "azure"} aria-busy={pendingAction === "azure"} aria-label="Continue with Microsoft"
                  disabled={disabled} onClick={() => handleSsoConnect("azure")}>
                  <img draggable={false} src={microsoftLogo} alt="" width={20} height={20} />
                  <span className="auth-button-label">Continue with Microsoft</span>
                  {pendingAction === "azure" && <AuthLoadingDots />}
                </button>
                <button type="button" className="sso-btn login-passkey auth-action" data-auth-action="passkey"
                  data-loading={pendingAction === "passkey"} aria-busy={pendingAction === "passkey"} aria-label="Continue with a passkey"
                  disabled={disabled} onClick={handlePasskey}>
                  <Icon name="lock" size={20} />
                  <span className="auth-button-label">Continue with a passkey</span>
                  {pendingAction === "passkey" && <AuthLoadingDots />}
                </button>
              </div>
              {providerError && <InlineAuthError message={providerError} />}
              <p className="login-consent">
              By continuing, you agree to the{" "}
              <button type="button" className="login-consent-link" onClick={() => setHelpDialog("terms")}>Terms of Service</button>
              {" and "}
                <button type="button" className="login-consent-link" onClick={() => setHelpDialog("privacy")}>Privacy Policy</button>.
              </p>
            </>
          )}
        </form>
      </div>

      {helpDialog === "help" && (
        <div className="modal-backdrop" onMouseDown={() => setHelpDialog(null)}>
          <div
            ref={dialogRef}
            tabIndex={-1}
            className="booking-modal login-dialog login-help-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="Sign-in help and account recovery"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <button
              className="modal-close"
              type="button"
              onClick={() => setHelpDialog(null)}
              aria-label="Close help dialog"
            >
              <Icon name="close" />
            </button>
            <h2>Need help signing in?</h2>
            <p>Recover your password or get help with your account.</p>
            <div className="login-dialog-tabs" role="group" aria-label="Sign-in help topics">
              <button
                type="button"
                aria-pressed={helpTab === "reset"}
                className={helpTab === "reset" ? "active" : ""}
                onClick={() => setHelpTab("reset")}
              >
                Reset password
              </button>
              <button
                type="button"
                aria-pressed={helpTab === "access"}
                className={helpTab === "access" ? "active" : ""}
                onClick={() => setHelpTab("access")}
              >
                Account guide
              </button>
              <button
                type="button"
                aria-pressed={helpTab === "support"}
                className={helpTab === "support" ? "active" : ""}
                onClick={() => setHelpTab("support")}
              >
                Contact support
              </button>
            </div>

            <HelpPanelMotion topic={helpTab}>
            {helpTab === "reset" && (
              <div className="help-guide-item help-reset-card">
                <p>
                  Enter your email to reset your AvailaRoom password.
                </p>
                {resetSent ? (
                  <div className="help-success-box" role="status">
                    <Icon name="check" size={20} />
                    <div>
                      <b>Check your inbox</b>
                      <p>
                        If recovery is available, check your inbox and spam folder. Open the link in this browser.
                      </p>
                    </div>
                  </div>
                ) : (
                  <form
                    className="help-reset-form"
                    onSubmit={submitReset}
                    noValidate
                    aria-busy={auth.busy}
                  >
                    <label htmlFor={resetId}>
                      Email address
                      <input
                        id={resetId}
                        aria-invalid={!!resetError}
                        aria-describedby={resetError || auth.error ? resetId + "-error" : undefined}
                        type="email"
                        value={resetEmail}
                        disabled={disabled}
                        onChange={(event) => {
                          setResetEmail(event.target.value);
                          setResetError(null);
                        }}
                        placeholder="Enter your email address"
                        autoComplete="email"
                        required
                      />
                      {(resetError || auth.error) && <InlineAuthError id={resetId + "-error"} message={resetError || auth.error || ""} />}
                    </label>
                    <button
                      type="submit"
                      className="btn btn-primary modal-submit"
                      disabled={disabled}
                    >
                      {auth.busy ? "Please wait…" : "Send recovery link"}
                    </button>
                  </form>
                )}
              </div>
            )}
            {helpTab === "access" && (
              <div className="help-guide-list">
                <div className="help-guide-item">
                  <b>Sign in with your account</b>
                  <p>
                    Use Google, Microsoft, a registered passkey, or your AvailaRoom password.
                    Set a separate AvailaRoom password in Settings or use password recovery.
                  </p>
                </div>
                <div className="help-guide-item">
                  <b>Roles are assigned</b>
                  <p>
                    Your assigned role controls access. Changing your profile or sign-in method does not change your role.
                  </p>
                </div>
                <div className="help-guide-item">
                  <b>Waiting for approval?</b>
                  <p>
                    Contact your campus administrator. Once access is granted, choose “Check access again.”
                  </p>
                </div>
              </div>
            )}
            {helpTab === "support" && (
              <div className="help-guide-item help-support-card">
                <div>
                  <b>Contact the AvailaRoom administrator</b>
                  <p>
                    Use your campus support channel. Include the issue and your sign-in method.
                  </p>
                  <p>Never send your password, recovery link, or verification code to support.</p>
                </div>
              </div>
            )}
            </HelpPanelMotion>
          </div>
        </div>
      )}
      {(helpDialog === "terms" || helpDialog === "privacy") && (
        <div className="modal-backdrop" onMouseDown={() => setHelpDialog(null)}>
          <div ref={dialogRef} tabIndex={-1} className="booking-modal login-dialog"
            role="dialog" aria-modal="true"
            aria-label={helpDialog === "terms" ? "Terms of Service" : "Privacy Policy"}
            onMouseDown={event => event.stopPropagation()}>
            <button type="button" className="modal-close" onClick={() => setHelpDialog(null)} aria-label="Close dialog"><Icon name="close" /></button>
            <h2>{helpDialog === "terms" ? "Terms of Service" : "Privacy Policy"}</h2>
            <div className="help-guide-list">
              {helpDialog === "terms" ? (
                <>
                  <div className="help-guide-item"><b>Campus access</b><p>Use your own approved account and assigned role. Do not impersonate other users, bypass access controls, or interfere with the service.</p></div>
                  <div className="help-guide-item"><b>Account security</b><p>Keep passwords, passkeys and authenticator codes private. Sign out on shared devices and contact the campus administrator if your account is compromised.</p></div>
                  <div className="help-guide-item"><b>Room requests</b><p>Follow campus reservation rules and verify that a request is actually confirmed before using a room. Current operational requests are not yet sent or saved by the application.</p></div>
                </>
              ) : (
                <>
                  <div className="help-guide-item"><b>Account information</b><p>AvailaRoom uses your account identifier, email, display name, role and authentication state for sign-in and access. Supabase provides authentication; Google or Microsoft process sign-in when selected.</p></div>
                  <div className="help-guide-item"><b>Device preferences</b><p>The app stores session and profile preferences in browser storage. Remember me optionally stores your email only. Authenticator setup keys and passwords are not stored as browser preferences.</p></div>
                  <div className="help-guide-item"><b>Privacy questions</b><p>Contact the campus administrator through a verified institutional channel for questions about account access, data handling, retention or deletion.</p></div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function useIsMobile(maxWidth = 768) {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia(`(max-width: ${maxWidth}px)`).matches : false,
  );
  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia(`(max-width: ${maxWidth}px)`);
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, [maxWidth]);
  return isMobile;
}

const roomData = [
  {
    room: "IL401A",
    building: "New Academic Building",
    floor: "4th Floor",
    type: "Lecture Room",
    capacity: 45,
    status: "Occupied",
    until: "Free at 12:00 PM",
  },
  {
    room: "IL402A",
    building: "New Academic Building",
    floor: "4th Floor",
    type: "Computer Lab",
    capacity: 40,
    status: "Available",
    until: "Until 1:00 PM",
  },
  {
    room: "IL403A",
    building: "New Academic Building",
    floor: "4th Floor",
    type: "Lecture Room",
    capacity: 50,
    status: "Available",
    until: "Until 2:30 PM",
  },
  {
    room: "LAB 102",
    building: "Bautista Building",
    floor: "1st Floor",
    type: "Computer Lab",
    capacity: 36,
    status: "Available",
    until: "Until 3:30 PM",
  },
  {
    room: "LAB 202",
    building: "Bautista Building",
    floor: "2nd Floor",
    type: "Computer Lab",
    capacity: 36,
    status: "Occupied",
    until: "Free at 3:00 PM",
  },
  {
    room: "Main Auditorium",
    building: "Bautista Building",
    floor: "7th Floor",
    type: "Auditorium",
    capacity: 420,
    status: "Available",
    until: "Until 4:00 PM",
  },
  {
    room: "IC 201",
    building: "Belmonte Hall",
    floor: "2nd Floor",
    type: "Lecture Room",
    capacity: 40,
    status: "Available",
    until: "Until 2:00 PM",
  },
  {
    room: "IC 301",
    building: "Belmonte Hall",
    floor: "3rd Floor",
    type: "Computer Lab",
    capacity: 36,
    status: "Reserved",
    until: "From 1:30 PM",
  },
  {
    room: "ADM 201",
    building: "Administration Building",
    floor: "2nd Floor",
    type: "Lecture Room",
    capacity: 38,
    status: "Available",
    until: "Until 5:00 PM",
  },
];

const stakeholderProfiles: Record<
  RoleId,
  {
    label: string;
    initials: string;
    name: string;
    subtitle: string;
  }
> = {
  student: {
    label: "Student",
    initials: "JD",
    name: "Juan Dela Cruz",
    subtitle: "BSIT 3A · Student",
  },
  instructor: {
    label: "Instructor",
    initials: "ES",
    name: "Prof. Elena Santos",
    subtitle: "College of Computer Studies",
  },
  security: {
    label: "Security",
    initials: "MV",
    name: "Officer Marco Villanueva",
    subtitle: "Campus Security",
  },
  admin: {
    label: "Admin",
    initials: "MA",
    name: "Maria Alonzo",
    subtitle: "Operations Admin",
  },
};

const SYSTEM_COURSES = [
  "Technopreneurship",
  "Information Management",
  "Discrete Mathematics",
  "Object-Oriented Programming",
  "IS Project Management",
  "Networking 1",
  "Data Structures and Algorithms",
] as const;

const INSTRUCTOR_DEPARTMENT = "College of Computer Studies";
const STUDENT_SECTION = "BSIT 3A";

const CCS_SECTIONS = ["BSIT 3A", "BSIT 3B", "BSIT 4A", "BSCS 2A", "BSCS 2B", "BSIS 3A"] as const;
const QCU_DEPARTMENTS = [
  "College of Computer Studies",
  "College of Engineering",
  "College of Business Administration and Accountancy",
  "College of Education",
] as const;

const FLAG_REASONS = [
  "Aircon maintenance",
  "Light replacement",
  "Electrical repair",
  "Projector repair",
  "Furniture repair",
  "Door repair",
  "Water leak",
  "Sanitation",
  "Other",
] as const;

type SafetyRestriction = {
  id: string;
  roomCode: string;
  room: string;
  reason: string;
  active: boolean;
};

type NoticeRecipientGroup =
  | "All Security"
  | "All Instructors"
  | "Affected Student Sections"
  | "All Users";

type CampusNoticePayload = {
  group: NoticeRecipientGroup;
  departmentScope: "all" | "selected";
  selectedDepartments: string[];
  studentDepartment: string;
  sectionScope: "all" | "selected";
  selectedSections: string[];
  message: string;
};

type StudentRoomRequest = {
  id: string;
  room: string;
  time: string;
  course: string;
  purpose: string;
  priority: string;
  status: string;
};

type InstructorAcademicBooking = {
  id: string;
  room: string;
  time: string;
  course: string;
  department: string;
  purpose: string;
  status: string;
};

type PriorityQueueItem = {
  id: string;
  priority: string;
  room: string;
  requester: string;
  window: string;
  status: string;
};

type SecurityNotification = {
  id: string;
  title: string;
  category: "Turnover" | "Release" | "Room Request" | "Session" | "Arrival" | "Security" | "Notice";
  room: string;
  building: string;
  requester: string;
  course?: string;
  summary: string;
  details: string;
  timestamp: string;
  read: boolean;
  linkedTaskId?: string;
};

type GuidelineItem = {
  title: string;
  body: string;
};

const ROLE_GUIDELINES: Record<RoleId, { heading: string; badge: string; items: GuidelineItem[] }> =
  {
    student: {
      heading: "Student room & schedule guidelines",
      badge: "Student Policy",
      items: [
        {
          title: "Classroom & auditorium scope",
          body: "Only classrooms (lecture rooms, computer and science labs) and the Main Auditorium can be reserved. Canteen, clinic, guidance, library, and offices are non-reservable facilities.",
        },
        {
          title: "P4 student priority queue",
          body: "Student requests are queued at P4 priority and verified physically by Campus Security. Official published classes remain protected and cannot be displaced.",
        },
        {
          title: "Scheduled vs. verified in progress",
          body: "Scheduled classes reflect the official Asia/Manila timetable; Verified in progress indicates the instructor or campus guard has confirmed active room occupancy.",
        },
      ],
    },
    instructor: {
      heading: "Faculty & class protection guidelines",
      badge: "Faculty Safeguards",
      items: [
        {
          title: "Protected official classes (15-min follow-up)",
          body: "Official published classes remain protected. Unconfirmed arrivals after 15 minutes trigger a guard follow-up rather than automatic cancellation.",
        },
        {
          title: "Proceed to class · Guard turnover",
          body: "If a classroom is still occupied at start time, requesting turnover dispatches Campus Security immediately and opens a 10-minute check-in window once cleared.",
        },
        {
          title: "Proposing a room release",
          body: "Class release proposals are synced directly to Campus Security and require an undisputed guard-confirmed vacancy before the room is reopened.",
        },
        {
          title: "P2 academic room booking",
          body: "Make-up classes, exams, and consultations are queued at P2 Academic priority for classrooms and auditorium spaces only.",
        },
      ],
    },
    security: {
      heading: "Campus security verification guidelines",
      badge: "Guard Protocol",
      items: [
        {
          title: "Vacancy validity (< 10 minutes)",
          body: "Digital vacancy confirmations remain valid for under 10 minutes and expire automatically if a conflicting room event or check-in occurs.",
        },
        {
          title: "Verification authority (never cancel classes)",
          body: "Guards verify physical room occupancy, clear turnovers, and flag safety restrictions. Guards never cancel official scheduled classes.",
        },
        {
          title: "Live instructor & student dispatches",
          body: "Turnover requests, class release proposals, and student or academic room bookings appear immediately in both the Verification Queue and the Notification Center.",
        },
        {
          title: "Atomic relocations & safety restrictions",
          body: "Emergency room handovers keep the official Occurrence ID single-counted while flagging affected rooms until cleared by Operations Admin.",
        },
      ],
    },
    admin: {
      heading: "Operations governance guidelines",
      badge: "Admin Policy",
      items: [
        {
          title: "Priority hierarchy (P1 to P4)",
          body: "Reservations follow strict institutional precedence: P1 Emergency, P2 Academic, P3 Administration, and P4 Student.",
        },
        {
          title: "Safety restriction clearance",
          body: "Rooms flagged by Campus Security remain blocked from booking until cleared by an Operations Administrator.",
        },
      ],
    },
  };

function GuidelinesButton({ role }: { role: RoleId }) {
  const [open, setOpen] = useState(false);
  const content = ROLE_GUIDELINES[role];
  return (
    <>
      <button type="button" className="btn btn-soft guidelines-btn" onClick={() => setOpen(true)}>
        <Icon name="shield" size={16} /> Guidelines
      </button>
      {open && (
        <div className="modal-backdrop" onMouseDown={() => setOpen(false)}>
          <div
            className="booking-modal login-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={content.heading}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <button
              className="modal-close"
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close guidelines"
            >
              <Icon name="close" />
            </button>
            <span className="modal-priority-chip">{content.badge}</span>
            <h2>{content.heading}</h2>
            <div className="help-guide-list">
              {content.items.map((item) => (
                <div className="help-guide-item" key={item.title}>
                  <b>{item.title}</b>
                  <p>{item.body}</p>
                </div>
              ))}
            </div>
            <button
              type="button"
              className="btn btn-primary modal-submit"
              onClick={() => setOpen(false)}
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}

function parseRoomOption(roomLabel: string): { room: string; building: string; floor: string } {
  const [rawRoom = roomLabel, rawBuilding = "New Academic Building"] = roomLabel
    .split("·")
    .map((part) => part.trim());
  const floorDigit = rawRoom.match(/\d/)?.[0];
  const floor =
    floorDigit === "1"
      ? "1st Floor"
      : floorDigit === "2"
        ? "2nd Floor"
        : floorDigit === "3"
          ? "3rd Floor"
          : floorDigit
            ? `${floorDigit}th Floor`
            : "Main Level";
  return { room: rawRoom, building: rawBuilding, floor };
}

type NavItem = { id: string; icon: IconName; label: string; badge?: number };

function ManilaClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const dateLabel = useMemo(
    () =>
      new Intl.DateTimeFormat("en-PH", {
        timeZone: "Asia/Manila",
        weekday: "long",
        month: "short",
        day: "numeric",
        year: "numeric",
      }).format(now),
    [now],
  );

  const timeLabel = useMemo(
    () =>
      new Intl.DateTimeFormat("en-PH", {
        timeZone: "Asia/Manila",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: true,
      }).format(now),
    [now],
  );

  return (
    <div className="manila-clock-bar" aria-live="off">
      <span className="manila-clock-date">
        <Icon name="calendar" size={14} />
        <span>{dateLabel}</span>
      </span>
      <span className="manila-clock-time">
        <Icon name="clock" size={14} />
        <b>{timeLabel}</b>
        <small>Asia/Manila · PHT</small>
      </span>
    </div>
  );
}

type UserProfileOverride = {
  name: string;
  subtitle: string;
  email: string;
  photo: string | null;
  prefA: boolean;
  prefB: boolean;
};

const ROLE_DEFAULT_EMAILS: Record<RoleId, string> = {
  student: "juan.delacruz@qcu.edu.ph",
  instructor: "elena.santos@qcu.edu.ph",
  security: "marco.villanueva@qcu.edu.ph",
  admin: "maria.alonzo@qcu.edu.ph",
};

const ROLE_SETTINGS_COPY: Record<
  RoleId,
  { prefA: string; prefB: string; fieldLabel: string; options?: string[] }
> = {
  student: {
    prefA: "Class start & room release alerts",
    prefB: "Room request status updates",
    fieldLabel: "Section",
    options: ["BSIT 3A", "BSIT 3B", "BSIT 4A", "BSCS 2A", "BSCS 2B", "BSIS 3A"],
  },
  instructor: {
    prefA: "Security turnover & vacancy alerts",
    prefB: "Minimize class card after action",
    fieldLabel: "Department",
    options: [
      "College of Computer Studies",
      "College of Engineering",
      "College of Business Administration and Accountancy",
      "College of Education",
    ],
  },
  security: {
    prefA: "Priority alert badge on new dispatches",
    prefB: "Move completed tiles to Recent actions",
    fieldLabel: "Patrol shift",
    options: [
      "Campus Security · Morning Shift",
      "Campus Security · Afternoon Shift",
      "Campus Security · Night Shift",
    ],
  },
  admin: {
    prefA: "Priority P1–P4 queue alerts",
    prefB: "Keep sent notices in activity log",
    fieldLabel: "Office",
    options: ["Operations Admin", "Academic Scheduling Office", "Campus Facilities Office"],
  },
};

function loadStoredProfile(role: RoleId, user: AuthUser | null, preview = true): UserProfileOverride {
  const base = stakeholderProfiles[role];
  const fallback: UserProfileOverride = {
    name: profileDisplayName(user, undefined, preview ? base.name : "Campus account"),
    subtitle: preview ? (role === "student" ? STUDENT_SECTION : base.subtitle) : base.label,
    email: user ? user.email || "" : ROLE_DEFAULT_EMAILS[role],
    photo: null,
    prefA: true,
    prefB: true,
  };
  try {
    if (!user) return fallback;
    const raw = window.localStorage.getItem(`availaroom_profile_${user.id}_${role}`);
    if (!raw) return fallback;
    const saved = JSON.parse(raw);
    const parsed = {
      ...fallback,
      ...saved,
      name: profileDisplayName(user, saved?.name, preview ? base.name : "Campus account"),
      subtitle: preview ? saved?.subtitle ?? fallback.subtitle : fallback.subtitle,
      email: fallback.email,
    };
    if (role === "student" && typeof parsed.subtitle === "string") {
      parsed.subtitle = parsed.subtitle.replace(/\s*·\s*Student$/i, "");
    }
    return parsed;
  } catch {
    return fallback;
  }
}

function useRoleProfile(role: RoleId): UserProfileOverride {
  const auth = useAuth();
  const user = auth.role === role ? auth.user : null;
  const [prof, setProf] = useState<UserProfileOverride>(() => loadStoredProfile(role, user));
  useEffect(() => {
    const sync = () => setProf(loadStoredProfile(role, user));
    sync();
    window.addEventListener("availaroom-profile-updated", sync);
    return () => window.removeEventListener("availaroom-profile-updated", sync);
  }, [role, user?.id, user?.email, user?.displayName]);
  return prof;
}

function AppShell({
  role,
  activeNav,
  onNav,
  navItems,
  go,
  dark,
  toggleTheme,
  notifications,
  notificationTitle = "Notifications",
  notificationState = "ready",
  notificationActionLabel = "Open details",
  resetOnNavigation = false,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onOpenNotificationQueue,
  children,
}: {
  role: RoleId;
  activeNav: string;
  onNav: (id: string) => void;
  navItems: NavItem[];
  go: (s: Screen) => void;
  dark: boolean;
  toggleTheme: () => void;
  notifications?: SecurityNotification[];
  notificationTitle?: string;
  notificationState?: "loading" | "unavailable" | "ready";
  notificationActionLabel?: string;
  resetOnNavigation?: boolean;
  onMarkNotificationRead?: (id: string) => void;
  onMarkAllNotificationsRead?: () => void;
  onOpenNotificationQueue?: (item: SecurityNotification) => void;
  children: ReactNode;
}) {
  const auth = useAuth();
  const [sideOpen, setSideOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifFilter, setNotifFilter] = useState<"all" | "unread">("all");
  const [expandedNotifId, setExpandedNotifId] = useState<string | null>(null);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [profileModal, setProfileModal] = useState<"edit" | "settings" | null>(null);
  const notificationTrigger = useRef<HTMLButtonElement>(null);
  const notificationPanel = useRef<HTMLDivElement>(null);
  const profileTrigger = useRef<HTMLButtonElement>(null);
  const profileDialog = useRef<HTMLDialogElement>(null);
  const navigationTrigger = useRef<HTMLButtonElement>(null);
  const mainContent = useRef<HTMLElement>(null);
  const focusMain = () => mainContent.current?.focus({ preventScroll: true });
  const closeNotifications = () => {
    setNotifOpen(false);
    notificationTrigger.current?.focus({ preventScroll: true });
  };
  useEffect(() => {
    if (notifOpen) notificationPanel.current?.querySelector<HTMLButtonElement>(".notif-close-btn")?.focus({ preventScroll: true });
    else setExpandedNotifId(null);
  }, [notifOpen]);
  useEffect(() => {
    if (!notifOpen && !profileMenuOpen) return;
    const outside = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      const target = event.target;
      if (notifOpen && !notificationPanel.current?.contains(target) && !notificationTrigger.current?.contains(target) && !(target instanceof Element && target.closest(".notif-mobile-scrim"))) setNotifOpen(false);
      if (profileMenuOpen && !profileTrigger.current?.closest(".profile-menu-wrap")?.contains(target)) setProfileMenuOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [notifOpen, profileMenuOpen]);
  const lastSection = useRef(activeNav);
  useEffect(() => {
    if (lastSection.current === activeNav) return;
    lastSection.current = activeNav;
    if (!resetOnNavigation) return;
    // Direct links from cards and notifications use the same navigation path as the sidebar.
    mainContent.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [activeNav, resetOnNavigation]);
  const closeProfileBackdrop = (event: React.MouseEvent<HTMLDialogElement>) => {
    if (event.target !== event.currentTarget) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) setProfileModal(null);
  };
  const [userProfile, setUserProfile] = useState<UserProfileOverride>(() =>
    loadStoredProfile(role, auth.user, auth.prototypePreview),
  );
  const [draftName, setDraftName] = useState(userProfile.name);
  const [draftSubtitle, setDraftSubtitle] = useState(userProfile.subtitle);
  const [draftPhoto, setDraftPhoto] = useState<string | null>(userProfile.photo);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSavedMsg, setProfileSavedMsg] = useState<string | null>(null);
  const profile = stakeholderProfiles[role];
  const allRoles: RoleId[] = [role];
  const unreadCount = (notifications ?? []).filter((n) => !n.read).length;
  const visibleNotifs = (notifications ?? []).filter((n) =>
    notifFilter === "unread" ? !n.read || n.id === expandedNotifId : true,
  );
  const settingsCopy = ROLE_SETTINGS_COPY[role];
  const initials =
    userProfile.name
      .split(/\s+/)
      .filter((part) => part && !part.endsWith("."))
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("") || profile.initials;

  useEffect(() => {
    const loaded = loadStoredProfile(role, auth.user, auth.prototypePreview);
    setUserProfile(loaded);
    setProfileMenuOpen(false);
    setProfileModal(null);
  }, [role, auth.user?.id, auth.user?.email, auth.user?.displayName]);

  const persistProfile = (next: UserProfileOverride) => {
    setUserProfile(next);
    try {
      if (!auth.user) return;
      window.localStorage.setItem(`availaroom_profile_${auth.user.id}_${role}`, JSON.stringify(next));
      window.dispatchEvent(new Event("availaroom-profile-updated"));
    } catch {
      // Ignore storage quota errors cleanly.
    }
  };

  const openEditProfile = () => {
    setDraftName(userProfile.name);
    setDraftSubtitle(userProfile.subtitle);
    setDraftPhoto(userProfile.photo);
    setProfileError(null);
    setProfileMenuOpen(false);
    setProfileModal("edit");
  };

  const handlePhotoUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setProfileError("Please select a valid image file (PNG, JPG, or WebP).");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setProfileError("Image is too large. Please choose a photo under 2 MB.");
      return;
    }
    setProfileError(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setDraftPhoto(reader.result);
    };
    reader.onerror = () => {
      setProfileError("Could not read that image file. Please try another photo.");
    };
    reader.readAsDataURL(file);
  };

  // A native modal makes the background inert, including keyboard and assistive
  // technology interaction. Return focus to the persistent disclosure trigger,
  // not the menu button that is removed when the dialog opens.
  useEffect(() => {
    if (!profileModal) return;
    const dialog = profileDialog.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    dialog.querySelector<HTMLButtonElement>(".modal-close")?.focus();
    return () => {
      if (dialog.open) dialog.close();
      profileTrigger.current?.focus({ preventScroll: true });
    };
  }, [profileModal]);

  useEffect(() => {
    if (!sideOpen && !notifOpen && !profileMenuOpen && !profileModal) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !profileModal && !event.defaultPrevented) {
        if (profileMenuOpen) profileTrigger.current?.focus({ preventScroll: true });
        else if (sideOpen) navigationTrigger.current?.focus({ preventScroll: true });
        else if (notifOpen) notificationTrigger.current?.focus({ preventScroll: true });
        setSideOpen(false);
        setNotifOpen(false);
        setProfileMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sideOpen, notifOpen, profileMenuOpen, profileModal]);

  return (
    <div className="app-shell">
      <a className="dashboard-skip-link" href="#dashboard-main" onClick={event => { event.preventDefault(); focusMain(); }}>Skip to dashboard content</a>
      <header className="app-header">
        <button
          className="icon-btn side-toggle"
          ref={navigationTrigger}
          type="button"
          onClick={() => {
            setSideOpen(!sideOpen);
            setNotifOpen(false);
            setProfileMenuOpen(false);
          }}
          aria-label={sideOpen ? "Close navigation" : "Open navigation"}
          aria-controls="dashboard-sidebar"
          aria-expanded={sideOpen}
        >
          <Icon name={sideOpen ? "close" : "menu"} />
        </button>
        <Brand onClick={() => go("landing")} />
        <nav className="role-switcher" aria-label="Assigned account role">
          {allRoles.map((roleKey) => (
            <button
              key={roleKey}
              type="button"
              className={role === roleKey ? "active" : ""}
              onClick={() => go(roleKey)}
              aria-pressed={role === roleKey}
            >
              {stakeholderProfiles[roleKey].label}
            </button>
          ))}
        </nav>
        <div className="app-header-actions">
          <ThemeButton dark={dark} toggle={toggleTheme} />
          {notifications && (
            <div className="notif-wrap">
              <button
                type="button"
                className={`icon-btn notif-trigger ${notifOpen ? "active" : ""}`}
                ref={notificationTrigger}
                aria-controls={notifOpen ? "dashboard-notifications" : undefined}
                onClick={() => {
                  setNotifOpen(!notifOpen);
                  setProfileMenuOpen(false);
                  setSideOpen(false);
                }}
                aria-label={notificationState==="ready"?`${notificationTitle} (${unreadCount} unread)`:notificationTitle}
                aria-expanded={notifOpen}
              >
                <Icon name="bell" size={18} />
                {unreadCount > 0 && <span className="notif-badge">{unreadCount}</span>}
              </button>
            </div>
          )}
          <div className="profile-menu-wrap">
            <button
              type="button"
              ref={profileTrigger}
              className={`profile-chip profile-chip-btn ${profileMenuOpen ? "open" : ""}`}
              onClick={() => {
                setProfileMenuOpen(!profileMenuOpen);
                setNotifOpen(false);
                setSideOpen(false);
              }}
              aria-expanded={profileMenuOpen}
              aria-label="Account options"
              aria-controls={profileMenuOpen ? "dashboard-account-options" : undefined}
              title={userProfile.name}
            >
              <span className="profile-avatar">
                {userProfile.photo ? (
                  <img draggable={false} src={userProfile.photo} alt={userProfile.name} />
                ) : (
                  initials
                )}
              </span>
              <div>
                <b>{userProfile.name}</b>
                <small>{userProfile.subtitle}</small>
              </div>
              <Icon name="chevron" size={14} className="profile-chip-caret" />
            </button>
            {profileMenuOpen && (
              <div id="dashboard-account-options" className="profile-menu-panel" role="group" aria-label="Account options">
                <div className="profile-menu-head">
                  <span className="profile-avatar large">
                    {userProfile.photo ? (
                      <img draggable={false} src={userProfile.photo} alt={userProfile.name} />
                    ) : (
                      initials
                    )}
                  </span>
                  <div className="profile-menu-identity">
                    <b>{userProfile.name}</b>
                    <small>{userProfile.subtitle}</small>
                    <span>{userProfile.email}</span>
                  </div>
                </div>
                <div className="profile-menu-list">
                  <button type="button" onClick={openEditProfile}>
                    <Icon name="user" size={16} />
                    <span>Profile</span>
                  </button>
                  <button
                    type="button"
                   
                    onClick={() => {
                      setProfileMenuOpen(false);
                      setProfileModal("settings");
                    }}
                  >
                    <Icon name="settings" size={16} />
                    <span>Settings</span>
                  </button>
                </div>
                <div className="profile-menu-foot">
                  <button
                    type="button"
                   
                    className="logout-item"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      go("login");
                    }}
                  >
                    <Icon name="logout" size={16} />
                    <span>Log out</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>
      <aside id="dashboard-sidebar" className={`sidebar ${sideOpen ? "open" : ""}`} aria-label="Dashboard navigation">
        <div className="sidebar-mobile-roles">
          {allRoles.map((roleKey) => (
            <button
              key={roleKey}
              type="button"
              className={role === roleKey ? "active" : ""}
              onClick={() => {
                setSideOpen(false);
                go(roleKey);
              }}
            >
              {stakeholderProfiles[roleKey].label}
            </button>
          ))}
        </div>
        <nav aria-label="Dashboard sections">
          {navItems.map((link) => (
            <button
              className={activeNav === link.id ? "active" : ""}
              key={link.id}
              onClick={() => {
                setSideOpen(false);
                setNotifOpen(false);
                setProfileMenuOpen(false);
                onNav(link.id);
                focusMain();
              }}
              aria-current={activeNav === link.id ? "page" : undefined}
            >
              <Icon name={link.icon} size={18} />
              <span>{link.label}</span>
              {typeof link.badge === "number" && link.badge > 0 && (
                <span className="nav-count">{link.badge}</span>
              )}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <button type="button" className="sidebar-signout" onClick={() => go("login")}>
            <Icon name="user" size={17} /> Switch account
          </button>
        </div>
      </aside>
      <main id="dashboard-main" ref={mainContent} tabIndex={-1} className="workspace" data-screen={role}>
        <ManilaClock />
        {children}
      </main>
      {sideOpen && (
        <button
          className="sidebar-scrim"
          onClick={() => { setSideOpen(false); navigationTrigger.current?.focus({ preventScroll: true }); }}
          aria-label="Close navigation"
        />
      )}

      {notifOpen && notifications && (
        <>
          <div
            className="notif-mobile-scrim"
            onClick={closeNotifications}
            aria-hidden="true"
          />
          <div ref={notificationPanel} id="dashboard-notifications" className="notif-panel" role="dialog" aria-label={notificationTitle}
            onBlur={event=>{const next=event.relatedTarget;if(next instanceof Node&&!event.currentTarget.contains(next)&&next!==notificationTrigger.current)setNotifOpen(false);}}>
            <div className="notif-sheet-handle" aria-hidden="true" />
            <div className="notif-panel-head">
              <div>
                <b>{notificationTitle}</b>
                <small>{notificationState==="loading"?"Loading updates…":notificationState==="unavailable"?"Updates unavailable":unreadCount+" unread updates"}</small>
              </div>
              <div className="notif-head-right">
                {unreadCount > 0 && onMarkAllNotificationsRead && (
                  <button type="button" className="text-link" onClick={onMarkAllNotificationsRead}>
                    Mark all read
                  </button>
                )}
                <button
                  type="button"
                  className="icon-btn notif-close-btn"
                  onClick={closeNotifications}
                  aria-label="Close notifications"
                >
                  <Icon name="close" size={16} />
                </button>
              </div>
            </div>
            <div className="notif-panel-tabs">
              <button
                type="button"
                className={notifFilter === "all" ? "active" : ""}
                aria-pressed={notifFilter === "all"}
                onClick={() => { setNotifFilter("all"); setExpandedNotifId(null); }}
              >
                {notificationState==="ready"?"All ("+notifications.length+")":"All"}
              </button>
              <button
                type="button"
                className={notifFilter === "unread" ? "active" : ""}
                aria-pressed={notifFilter === "unread"}
                onClick={() => { setNotifFilter("unread"); setExpandedNotifId(null); }}
              >
                {notificationState==="ready"?"Unread ("+unreadCount+")":"Unread"}
              </button>
            </div>
            <div className="notif-panel-list">
              {notificationState==="loading"?<InboxSkeleton/>:notificationState==="unavailable"?<div className="notif-empty">Notifications are unavailable. Refresh campus records.</div>:visibleNotifs.length === 0 ? (
                <div className="notif-empty">No notifications in this view.</div>
              ) : (
                visibleNotifs.map((item) => {
                  const expanded = expandedNotifId === item.id;
                  return (
                    <article
                      key={item.id}
                      className={`notif-item ${item.read ? "read" : "unread"} ${expanded ? "expanded" : ""}`}
                    >
                      <button
                        type="button"
                        className="notif-item-toggle"
                        onClick={() => {
                          // Keep the expanded notification visible when its
                          // read receipt arrives. On collapse, restore focus
                          // before the now-read item leaves the unread view.
                          if (expanded && notifFilter === "unread" && item.read) {
                            notificationPanel.current?.querySelector<HTMLButtonElement>('.notif-panel-tabs button[aria-pressed="true"]')?.focus({preventScroll:true});
                          }
                          setExpandedNotifId(expanded ? null : item.id);
                          if (!expanded && !item.read) onMarkNotificationRead?.(item.id);
                        }}
                        aria-expanded={expanded}
                      >
                        <span className="notif-item-top">
                          <span className="notif-cat-chip">{item.category}</span>
                          <small>{item.timestamp}</small>
                        </span>
                        <b>{item.title}</b>
                        <p>{item.summary}</p>
                      </button>
                      {expanded && (
                        <div className="notif-item-details">
                          <dl>
                            {(item.room||item.building)&&<div>
                              <dt>Location</dt>
                              <dd>{[item.room,item.building].filter(Boolean).join(" · ")}</dd>
                            </div>}
                            <div>
                              <dt>From</dt>
                              <dd>{item.requester}</dd>
                            </div>
                            {item.course && (
                              <div>
                                <dt>Subject</dt>
                                <dd>{item.course}</dd>
                              </div>
                            )}
                          </dl>
                          <p>{item.details}</p>
                          <div className="notif-item-actions">
                            <button
                              type="button"
                              className="btn-mini primary"
                              onClick={() => {
                                setNotifOpen(false);
                                onOpenNotificationQueue?.(item);
                                focusMain();
                              }}
                            >
                              {notificationActionLabel}
                            </button>
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })
              )}
            </div>
          </div>
        </>
      )}

      {profileModal === "edit" && (
        <dialog ref={profileDialog} className="booking-modal profile-modal accessible-profile-dialog"
          aria-label="Edit profile"
          onCancel={event => { event.preventDefault(); setProfileModal(null); }}
          onClick={closeProfileBackdrop}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const cleaned = cleanDisplayName(draftName);
              if (!cleaned) {
                setProfileError("Enter a display name instead of an email address.");
                return;
              }
              persistProfile({
                ...userProfile,
                name: cleaned,
                subtitle: draftSubtitle,
                photo: draftPhoto,
              });
              setProfileModal(null);
              setProfileSavedMsg("Profile updated");
              window.setTimeout(() => setProfileSavedMsg(null), 2600);
            }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="modal-close"
              onClick={() => setProfileModal(null)}
              aria-label="Close edit profile"
            >
              <Icon name="close" />
            </button>
            <h2>Profile</h2>
            {profileError && (
              <div className="login-error-banner" role="alert">
                <Icon name="warning" size={16} />
                <span>{profileError}</span>
              </div>
            )}
            <div className="profile-photo-editor">
              <span className="profile-avatar xl">
                {draftPhoto ? <img draggable={false} src={draftPhoto} alt={draftName} /> : initials}
              </span>
              <div className="profile-photo-controls">
                <label className="btn btn-soft profile-upload-btn">
                  <Icon name="plus" size={15} />
                  <span>{draftPhoto ? "Change photo" : "Add photo"}</span>
                  <input className="profile-photo-input" type="file" accept="image/*" onChange={handlePhotoUpload} />
                </label>
                {draftPhoto && (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => setDraftPhoto(null)}
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>
            <label>
              Full name
              <input
                type="text"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                maxLength={120}
                required
              />
            </label>
            {auth.prototypePreview && <label>
              {settingsCopy.fieldLabel}
              {settingsCopy.options ? (
                <select value={draftSubtitle} onChange={(e) => setDraftSubtitle(e.target.value)}>
                  {settingsCopy.options.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={draftSubtitle}
                  onChange={(e) => setDraftSubtitle(e.target.value)}
                />
              )}
            </label>}
            <label>
              Institutional email
              <input type="email" value={userProfile.email} readOnly />
            </label>
            <button type="submit" className="btn btn-primary modal-submit">
              Save changes
            </button>
          </form>
        </dialog>
      )}

      {profileModal === "settings" && (
        <dialog ref={profileDialog} className="booking-modal profile-modal accessible-profile-dialog"
          aria-label="Account settings"
          onCancel={event => { event.preventDefault(); setProfileModal(null); }}
          onClick={closeProfileBackdrop}
        >
            <button
              type="button"
              className="modal-close"
              onClick={() => setProfileModal(null)}
              aria-label="Close settings"
            >
              <Icon name="close" />
            </button>
            <h2>Settings</h2>
            <AccountSecurity auth={auth} />
            <div className="settings-toggle-list">
              <label className="settings-toggle-row">
                <span>Dark mode</span>
                <input type="checkbox" checked={dark} onChange={toggleTheme} />
              </label>
              {auth.prototypePreview && <><label className="settings-toggle-row">
                <span>{settingsCopy.prefA}</span>
                <input
                  type="checkbox"
                  checked={userProfile.prefA}
                  onChange={(e) => persistProfile({ ...userProfile, prefA: e.target.checked })}
                />
              </label>
              <label className="settings-toggle-row">
                <span>{settingsCopy.prefB}</span>
                <input
                  type="checkbox"
                  checked={userProfile.prefB}
                  onChange={(e) => persistProfile({ ...userProfile, prefB: e.target.checked })}
                />
              </label></>}
            </div>
            <button
              type="button"
              className="btn btn-primary modal-submit"
              onClick={() => setProfileModal(null)}
            >
              Done
            </button>
        </dialog>
      )}

      {profileSavedMsg && (
        <div className="toast" role="status">
          <span>
            <Icon name="check" size={17} />
          </span>
          <div>
            <b>{profileSavedMsg}</b>
          </div>
        </div>
      )}
    </div>
  );
}

function StatusPill({ status }: { status: string }) {
  return (
    <span className={`status-pill ${status.toLowerCase()}`}>
      <i />
      {status}
    </span>
  );
}

function getFloorLabel(building: CampusBuilding, floor: number) {
  if (building.id === "bautista" && floor === 0) return "Underground Canteen";
  if (building.id === "nab" && floor === 1) return "Open Space";
  if (building.id === "nab" && floor === 2) return "Library";
  if (building.id === "bautista" && floor === 7) return "Auditorium · Main Level";
  if (building.id === "bautista" && floor === 8) return "Auditorium · Balcony";
  if (building.id === "admin" && floor === 1) return "Student Services";
  return `Floor ${floor}`;
}

function floorName(floor: number) {
  if (floor === 0) return "Underground";
  const mod100 = floor % 100;
  const suffix =
    mod100 >= 11 && mod100 <= 13
      ? "th"
      : floor % 10 === 1
        ? "st"
        : floor % 10 === 2
          ? "nd"
          : floor % 10 === 3
            ? "rd"
            : "th";
  return `${floor}${suffix} Floor`;
}

type FloorRoom = {
  name: string;
  type: string;
  status: string;
  seats: number | null;
  currentClass?: string;
  nextAvailable?: string;
};

// Sample live data for the redesigned floor plan: New Academic Building, Floor 4.
const nabFloorFourRooms: FloorRoom[] = [
  {
    name: "IL401A",
    type: "Lecture Room",
    status: "Occupied",
    seats: 45,
    currentClass: "Object-Oriented Programming (Prof. Elena Santos · College of Computer Studies)",
    nextAvailable: "Free at 12:00 PM",
  },
  {
    name: "IL402A",
    type: "Computer Lab",
    status: "Available",
    seats: 40,
    currentClass: "No class in session",
    nextAvailable: "Free until 1:00 PM",
  },
  {
    name: "IL403A",
    type: "Lecture Room",
    status: "Available",
    seats: 50,
    currentClass: "No class in session",
    nextAvailable: "Free until 2:30 PM",
  },
  {
    name: "IL404A",
    type: "Lecture Room",
    status: "Reserved",
    seats: 35,
    currentClass: "None · reserved from 11:00 AM (Student Council)",
    nextAvailable: "Free after 12:30 PM",
  },
  {
    name: "IL405A",
    type: "Computer Lab",
    status: "Occupied",
    seats: 36,
    currentClass:
      "Data Structures and Algorithms (Prof. Ramon Reyes · College of Computer Studies)",
    nextAvailable: "Free at 1:30 PM",
  },
  {
    name: "IL406A",
    type: "Lecture Room",
    status: "Available",
    seats: 24,
    currentClass: "No class in session",
    nextAvailable: "Free until 3:00 PM",
  },
];

function isReservableRoom(room: FloorRoom): boolean {
  const typeLower = room.type.toLowerCase();
  const nameLower = room.name.toLowerCase();
  if (
    nameLower.includes("canteen") ||
    nameLower.includes("clinic") ||
    nameLower.includes("guidance") ||
    nameLower.includes("office") ||
    nameLower.includes("library") ||
    nameLower.includes("café") ||
    nameLower.includes("cafe") ||
    nameLower.includes("elevator") ||
    nameLower.includes("stage") ||
    nameLower.includes("control")
  ) {
    return false;
  }
  return (
    typeLower.includes("lecture room") ||
    typeLower.includes("classroom") ||
    typeLower.includes("computer lab") ||
    typeLower.includes("science lab") ||
    typeLower.includes("auditorium")
  );
}

function getRoomDetails(room: FloorRoom) {
  if (room.currentClass && room.nextAvailable) {
    return { currentClass: room.currentClass, nextAvailable: room.nextAvailable };
  }
  if (room.status === "Occupied") {
    return { currentClass: "Class in session", nextAvailable: "Free at 12:30 PM" };
  }
  if (room.status === "Reserved") {
    return { currentClass: "None · reserved from 11:00 AM", nextAvailable: "Free after 12:30 PM" };
  }
  return { currentClass: "No class in session", nextAvailable: "Free until 1:00 PM" };
}

function getFloorRooms(building: CampusBuilding, floor: number): FloorRoom[] {
  if (building.id === "nab" && floor === 1) {
    return [
      { name: "University Clinic", type: "Student Service", status: "Available", seats: 12 },
      { name: "Guidance Office", type: "Student Service", status: "Occupied", seats: 8 },
    ];
  }
  if (building.id === "nab" && floor === 2) {
    return [
      { name: "Main Library", type: "Books & Reading Hall", status: "Available", seats: 84 },
      { name: "Digital Computer Library", type: "Computer Area", status: "Occupied", seats: 42 },
      { name: "Library Meeting Room", type: "Meeting Room", status: "Reserved", seats: 18 },
      { name: "Library Café", type: "Café · Rear Wing", status: "Available", seats: 28 },
    ];
  }
  if (building.id === "nab" && floor === 4) return nabFloorFourRooms;
  if (building.id === "nab" && floor >= 3) {
    const counts: Record<number, number> = { 3: 6, 4: 6, 5: 7, 6: 7, 7: 4 };
    const statuses = ["Available", "Occupied", "Available", "Reserved"];
    return Array.from({ length: counts[floor] }, (_, index) => ({
      name: `IL${floor}0${index + 1}A`,
      type: index % 3 === 1 ? "Computer Laboratory" : "Lecture Room",
      status: statuses[(floor + index) % statuses.length],
      seats: index % 3 === 1 ? 36 : 40,
    }));
  }
  if (building.id === "bautista" && floor === 0) {
    return [
      { name: "Campus Canteen", type: "Dining Hall", status: "Available", seats: 160 },
      { name: "Elevator A", type: "Vertical Access", status: "Available", seats: 12 },
      { name: "Elevator B", type: "Vertical Access", status: "Available", seats: 12 },
    ];
  }
  if (building.id === "bautista" && floor === 7) {
    return [
      { name: "Main Auditorium", type: "Auditorium · Lower Level", status: "Occupied", seats: 420 },
      { name: "Stage & Backstage", type: "Performance Support", status: "Available", seats: 24 },
      { name: "Control Booth", type: "Technical Room", status: "Occupied", seats: 8 },
    ];
  }
  if (building.id === "bautista" && floor === 8) {
    return [
      {
        name: "Auditorium Balcony",
        type: "Auditorium · Upper Level",
        status: "Available",
        seats: 180,
      },
      { name: "Upper Control Room", type: "Technical Room", status: "Available", seats: 6 },
    ];
  }
  if (building.id === "bautista") {
    const statuses = ["Available", "Occupied", "Reserved", "Available"];
    return [
      ...Array.from({ length: 4 }, (_, index) => ({
        name: `LAB ${floor}0${index + 1}`,
        type: index % 2 ? "Computer Laboratory" : "Science Laboratory",
        status: statuses[(floor + index) % statuses.length],
        seats: 36,
      })),
      {
        name: `Faculty Office ${floor}F`,
        type: "Faculty Office",
        status: floor % 2 ? "Occupied" : "Available",
        seats: 12,
      },
    ];
  }
  const prefix = building.short;
  const statuses = ["Available", "Occupied", "Reserved", "Available"];
  if (building.id === "ic") {
    const icTypes =
      floor === 1
        ? ["Student Services", "Lecture Room", "Computer Laboratory", "Faculty Office"]
        : ["Lecture Room", "Computer Laboratory", "Lecture Room", "Computer Laboratory"];
    return Array.from({ length: 4 }, (_, index) => ({
      name: `${prefix} ${floor}0${index + 1}`,
      type: icTypes[index],
      status: statuses[(floor + index) % statuses.length],
      seats: icTypes[index].includes("Laboratory") ? 36 : 40,
    }));
  }
  const adminTypes =
    floor === 1
      ? ["Registrar", "Faculty Office", "Student Services", "Faculty Office"]
      : ["Lecture Room", "Lecture Room", "Lecture Room", "Faculty Office"];
  return Array.from({ length: 4 }, (_, index) => ({
    name: `${prefix} ${floor}0${index + 1}`,
    type: adminTypes[index],
    status: statuses[(floor + index) % statuses.length],
    seats: adminTypes[index] === "Lecture Room" ? 38 : 16,
  }));
}

function getFloorReferenceImages(building: CampusBuilding, floor: number) {
  if (building.id === "nab" && floor === 2) {
    return [
      { src: libraryImage, label: "Main Library" },
      { src: digitalLibraryImage, label: "Digital Library" },
    ];
  }
  if (building.id === "bautista" && (floor === 7 || floor === 8)) {
    return [
      { src: auditoriumImage, label: floor === 7 ? "Main Auditorium" : "Auditorium Balcony" },
    ];
  }
  if (building.id === "ic") {
    return [
      { src: qcuBelmonteHall, label: "Belmonte Hall" },
      { src: qcuIcBuilding, label: "KorPhil IT Center" },
    ];
  }
  return [
    {
      src:
        building.id === "nab"
          ? nabExterior
          : building.id === "bautista"
            ? bautistaExterior
            : qcuMainBuilding,
      label: building.name,
    },
  ];
}

function HologramStair({ side }: { side: "left" | "right" }) {
  const startX = side === "left" ? 82 : 342;
  const direction = side === "left" ? 1 : -1;
  const landingX = side === "left" ? 142 : 296;
  return (
    <g className={`holo-stair holo-stair-${side}`}>
      <polygon
        className="holo-stair-landing"
        points={`${landingX},34 ${landingX + 58},34 ${landingX + 65},41 ${landingX + 7},41`}
      />
      {Array.from({ length: 8 }, (_, index) => {
        const x = startX + direction * index * 8;
        const y = 91 - index * 7;
        return (
          <g key={index}>
            <polygon
              className="holo-step-top"
              points={`${x},${y} ${x + 45},${y} ${x + 51},${y - 4} ${x + 6},${y - 4}`}
            />
            <path
              className="holo-step-riser"
              d={`M ${x} ${y} L ${x} ${y + 4} L ${x + 45} ${y + 4}`}
            />
          </g>
        );
      })}
      <path
        className="holo-handrail"
        d={
          side === "left"
            ? "M 78 82 L 143 25 L 202 25 M 124 82 L 189 25"
            : "M 390 82 L 325 25 L 296 25 M 344 82 L 279 25"
        }
      />
      {Array.from({ length: 5 }, (_, index) => {
        const x = side === "left" ? 88 + index * 15 : 380 - index * 15;
        const y = 74 - index * 13;
        return <path className="holo-rail-post" d={`M ${x} ${y} L ${x} ${y + 15}`} key={index} />;
      })}
      <path
        className="holo-stair-support"
        d={
          side === "left"
            ? "M 82 96 L 148 39 L 197 39 M 126 96 L 192 39"
            : "M 390 96 L 324 39 L 297 39 M 346 96 L 280 39"
        }
      />
    </g>
  );
}

function HologramLabFloor() {
  const tables = [
    [178, 66],
    [215, 70],
    [292, 69],
    [329, 73],
    [190, 83],
    [306, 86],
  ];
  return (
    <svg className="hologram-level" viewBox="0 0 520 145" aria-hidden="true">
      <polygon className="holo-back-glass" points="68,16 404,16 404,92 68,92" />
      <polygon className="holo-side-glass" points="404,16 470,41 470,116 404,92" />
      <polygon className="holo-left-glass" points="68,16 122,39 122,116 68,92" />

      <path className="holo-beam" d="M 68 17 H 404 L 470 41 M 68 92 H 404 L 470 116" />
      {[68, 122, 174, 232, 288, 346, 404].map((x) => (
        <path className="holo-column" d={`M ${x} 16 V 96`} key={x} />
      ))}
      <path className="holo-column side" d="M 470 41 V 116" />

      <polygon className="holo-hallway" points="224,92 286,92 337,110 275,110" />
      <path className="holo-hall-edge" d="M 224 31 V 94 M 286 31 V 94" />
      <path className="holo-partition" d="M 164 31 V 92 M 205 31 V 58 M 205 74 V 92" />
      <path className="holo-partition" d="M 305 31 V 92 M 346 31 V 58 M 346 74 V 92" />
      <path className="holo-door-head" d="M 195 58 H 215 M 336 58 H 356" />

      {tables.map(([x, y], index) => (
        <g className="holo-table" transform={`translate(${x} ${y})`} key={index}>
          <polygon points="0,0 28,0 34,5 6,5" />
          <path d="M 6 5 V 13 M 31 5 V 13" />
          <rect className="holo-chair" x={10} y={9} width={11} height={7} rx={1} />
        </g>
      ))}

      <HologramStair side="left" />
      <HologramStair side="right" />

      <polygon className="holo-slab-top" points="42,92 404,92 472,116 110,116" />
      <polygon className="holo-slab-front" points="110,116 472,116 472,130 110,130" />
      <polygon className="holo-slab-side" points="42,92 110,116 110,130 42,106" />
    </svg>
  );
}

function AcademicStair({ side }: { side: "left" | "right" }) {
  const baseX = side === "left" ? 55 : 420;
  return (
    <g className={`academic-stair academic-stair-${side}`}>
      <polygon
        className="academic-stair-landing"
        points={`${baseX},20 ${baseX + 42},20 ${baseX + 47},25 ${baseX + 5},25`}
      />
      {Array.from({ length: 7 }, (_, index) => {
        const y = 57 - index * 5;
        return (
          <g key={index}>
            <polygon
              className="academic-step"
              points={`${baseX},${y} ${baseX + 38},${y} ${baseX + 43},${y - 3} ${baseX + 5},${y - 3}`}
            />
            <path className="academic-riser" d={`M ${baseX} ${y} V ${y + 3} H ${baseX + 38}`} />
          </g>
        );
      })}
      <path
        className="academic-rail"
        d={`M ${baseX - 2} 55 L ${baseX + 7} 17 H ${baseX + 48} M ${baseX + 38} 55 L ${baseX + 47} 17`}
      />
    </g>
  );
}

function AcademicDeskGroup({ x, y, count = 3 }: { x: number; y: number; count?: number }) {
  return (
    <g className="academic-desk-group">
      {Array.from({ length: count }, (_, index) => (
        <g className="academic-desk" transform={`translate(${x + index * 22} ${y})`} key={index}>
          <polygon points="0,0 15,0 19,3 4,3" />
          <path d="M 4 3 V 8 M 17 3 V 8" />
          <rect x={6} y={6} width={7} height={5} rx={1} />
        </g>
      ))}
    </g>
  );
}

function HologramAcademicFloor({ rooms }: { rooms: FloorRoom[] }) {
  const names = Array.from({ length: 6 }, (_, index) => rooms[index]?.name ?? `IL30${index + 1}A`);
  return (
    <svg className="academic-hologram-level" viewBox="0 0 520 145" aria-hidden="true">
      <polygon className="academic-rear-glass" points="48,13 424,13 473,31 473,69 48,69" />
      <polygon className="academic-front-glass" points="48,82 423,82 473,100 473,114 48,114" />

      <AcademicStair side="left" />
      <AcademicStair side="right" />
      <text className="academic-stair-label" x={74} y={18}>
        STAIR A
      </text>
      <text className="academic-stair-label" x={439} y={18}>
        STAIR B
      </text>

      <g className="academic-rear-rooms">
        <rect x={103} y={20} width={99} height={42} />
        <rect x={205} y={20} width={99} height={42} />
        <rect x={307} y={20} width={99} height={42} />
        <path d="M 202 20 V 62 M 304 20 V 62" />
        <text x={152} y={36}>
          {names[0]}
        </text>
        <text x={254} y={36}>
          {names[1]}
        </text>
        <text x={356} y={36}>
          {names[2]}
        </text>
        <AcademicDeskGroup x={116} y={43} />
        <AcademicDeskGroup x={218} y={43} />
        <AcademicDeskGroup x={320} y={43} />
      </g>

      <polygon className="academic-corridor" points="48,64 423,64 473,81 98,81" />
      <text className="academic-corridor-label" x={258} y={75}>
        CENTRAL CORRIDOR
      </text>

      <g className="academic-front-rooms">
        <rect className="service" x={49} y={82} width={54} height={29} />
        <path className="service-dividers" d="M 67 82 V 111 M 84 82 V 111 M 49 98 H 103" />
        <text className="academic-service-label" x={75} y={91}>
          WC
        </text>
        <text className="academic-service-label" x={75} y={107}>
          JAN
        </text>
        <rect x={104} y={82} width={73} height={29} />
        <rect x={179} y={82} width={66} height={29} />
        <rect className="core" x={247} y={82} width={60} height={29} />
        <path d="M 267 82 V 111 M 287 82 V 111 M 247 96 H 307" />
        <text className="academic-service-label" x={277} y={91}>
          EL1 · EL2
        </text>
        <text className="academic-service-label" x={277} y={106}>
          RISER
        </text>
        <rect x={309} y={82} width={116} height={29} />
        <rect className="service" x={427} y={82} width={45} height={29} />
        <text className="academic-service-label" x={449} y={98}>
          STORAGE
        </text>
        <text x={140} y={94}>
          {names[3]}
        </text>
        <text x={212} y={94}>
          {names[4]}
        </text>
        <text x={367} y={94}>
          {names[5]}
        </text>
        <AcademicDeskGroup x={111} y={99} count={2} />
        <AcademicDeskGroup x={184} y={99} count={2} />
        <AcademicDeskGroup x={324} y={99} count={4} />
      </g>

      {[48, 103, 202, 304, 406, 473].map((x) => (
        <path className="academic-column" d={`M ${x} 13 V 114`} key={x} />
      ))}
      <path className="academic-beam" d="M 48 13 H 424 L 473 31 M 48 64 H 423 L 473 81" />

      <polygon className="academic-slab-top" points="38,108 421,108 480,128 97,128" />
      <polygon className="academic-slab-front" points="97,128 480,128 480,139 97,139" />
      <polygon className="academic-slab-side" points="38,108 97,128 97,139 38,119" />
    </svg>
  );
}

function HologramWingFloor({ variant, rooms }: { variant: "ic" | "admin"; rooms: FloorRoom[] }) {
  const names = Array.from(
    { length: 4 },
    (_, i) => rooms[i]?.name ?? `${variant.toUpperCase()} ${i + 1}`,
  );
  return (
    <svg
      className="academic-hologram-level wing-hologram-level"
      viewBox="0 0 520 145"
      aria-hidden="true"
    >
      <polygon className="academic-rear-glass" points="48,14 424,14 473,32 473,68 48,68" />
      <polygon className="academic-front-glass" points="48,82 423,82 473,100 473,114 48,114" />

      <AcademicStair side="left" />
      <AcademicStair side="right" />

      <g className="academic-rear-rooms">
        <rect x={104} y={20} width={148} height={42} />
        <rect x={256} y={20} width={150} height={42} />
        <text x={178} y={36}>
          {names[0]}
        </text>
        <text x={331} y={36}>
          {names[1]}
        </text>
        <AcademicDeskGroup x={122} y={43} count={4} />
        <AcademicDeskGroup x={274} y={43} count={4} />
      </g>

      <polygon className="academic-corridor" points="48,64 423,64 473,81 98,81" />
      <text className="academic-corridor-label" x={258} y={75}>
        {variant === "ic" ? "IT LAB CORRIDOR" : "MAIN ATRIUM HALLWAY"}
      </text>

      <g className="academic-front-rooms">
        <rect className="service" x={49} y={82} width={54} height={29} />
        <text className="academic-service-label" x={76} y={99}>
          {variant === "ic" ? "SERVER" : "LOBBY"}
        </text>
        <rect x={105} y={82} width={146} height={29} />
        <rect x={255} y={82} width={168} height={29} />
        <rect className="service" x={426} y={82} width={46} height={29} />
        <text className="academic-service-label" x={449} y={99}>
          WC
        </text>
        <text x={178} y={94}>
          {names[2]}
        </text>
        <text x={339} y={94}>
          {names[3]}
        </text>
        <AcademicDeskGroup x={126} y={99} count={4} />
        <AcademicDeskGroup x={280} y={99} count={5} />
      </g>

      {[48, 104, 254, 406, 473].map((x) => (
        <path className="academic-column" d={`M ${x} 14 V 114`} key={x} />
      ))}
      <path className="academic-beam" d="M 48 14 H 424 L 473 32 M 48 64 H 423 L 473 81" />

      <polygon className="academic-slab-top" points="38,108 421,108 480,128 97,128" />
      <polygon className="academic-slab-front" points="97,128 480,128 480,139 97,139" />
      <polygon className="academic-slab-side" points="38,108 97,128 97,139 38,119" />
    </svg>
  );
}

function getStackMetrics(floorCount: number) {
  if (floorCount <= 4) return { step: 82, floorHeight: 130, stackHeight: 410 };
  if (floorCount <= 6) return { step: 64, floorHeight: 122, stackHeight: 468 };
  if (floorCount <= 7) return { step: 56, floorHeight: 118, stackHeight: 492 };
  return { step: 47, floorHeight: 112, stackHeight: 526 };
}

function IsometricBuilding({
  building,
  active,
  selectedFloor,
  hoveredFloor,
  isFloorDimmed,
  onActivate,
  onFloor,
  onFloorHover,
}: {
  building: CampusBuilding;
  active: boolean;
  selectedFloor: number | null;
  hoveredFloor: number | null;
  isFloorDimmed?: (floor: number) => boolean;
  onActivate: () => void;
  onFloor: (floor: number) => void;
  onFloorHover: (floor: number | null) => void;
}) {
  const floors = building.floors;
  const metrics = getStackMetrics(floors.length);
  return (
    <div
      className={`iso-building iso-${building.id} ${active ? "expanded" : ""}`}
      style={
        {
          "--floor-step": `${metrics.step}px`,
          "--floor-h": `${metrics.floorHeight}px`,
          "--stack-h": `${metrics.stackHeight}px`,
        } as React.CSSProperties
      }
    >
      <div className="iso-stack">
        {floors.map((floor) => (
          <button
            key={floor}
            className={`iso-floor ${selectedFloor === floor ? "selected" : ""} ${hoveredFloor === floor ? "hovered" : ""} ${active && isFloorDimmed?.(floor) ? "filter-dimmed" : ""}`}
            style={
              {
                "--floor": floors.indexOf(floor),
                "--floor-reverse": floors.length - floors.indexOf(floor) - 1,
              } as React.CSSProperties
            }
            onClick={(event) => {
              event.stopPropagation();
              if (active) onFloor(floor);
              else onActivate();
            }}
            aria-label={`${building.name}, ${getFloorLabel(building, floor)}`}
          >
            {active ? (
              <span
                className="cutaway-floor"
                onPointerEnter={() => onFloorHover(floor)}
                onPointerLeave={() => onFloorHover(null)}
                onClick={(event) => {
                  event.stopPropagation();
                  onFloor(floor);
                }}
              >
                {building.id === "bautista" ? (
                  <HologramLabFloor />
                ) : building.id === "nab" ? (
                  <HologramAcademicFloor rooms={getFloorRooms(building, floor)} />
                ) : (
                  <HologramWingFloor variant={building.id} rooms={getFloorRooms(building, floor)} />
                )}
              </span>
            ) : (
              <>
                <span className={`slab-top ${building.tone}`} />
                <span className="slab-front" />
                <span className="slab-side" />
              </>
            )}
          </button>
        ))}
        <button
          className="building-hitbox"
          onClick={onActivate}
          aria-label={`Open ${building.name}`}
        />
      </div>
    </div>
  );
}

// Roof anchor of each building on the QCU San Bartolome tilted aerial image (1376×768).
const campusPinPoints: Record<
  CampusBuilding["id"],
  { x: number; y: number; place: "above" | "below"; align: "left" | "center" | "right" }
> = {
  nab: { x: 35, y: 21.5, place: "below", align: "center" },
  ic: { x: 58.5, y: 24.5, place: "below", align: "center" },
  bautista: { x: 26.5, y: 45.5, place: "above", align: "left" },
  admin: { x: 72.5, y: 50.5, place: "above", align: "right" },
};

function getCampusBuildingStats() {
  return Object.fromEntries(
    campusBuildings.map((building) => {
      const all = building.floors.flatMap((floor) => getFloorRooms(building, floor));
      return [
        building.id,
        { rooms: all.length, available: all.filter((room) => room.status === "Available").length },
      ];
    }),
  ) as Record<CampusBuilding["id"], { rooms: number; available: number }>;
}

const PLAN_DOOR = 28;

function floorCode(floor: number) {
  return floor === 0 ? "UG" : `${floor}F`;
}

type DoorEdge = "top" | "bottom";
type PlanShape = { x: number; y: number; w: number; h: number };
type PlanRoomShape = PlanShape & { room: FloorRoom; edge: DoorEdge; doors: number[] };
type PlanZone = PlanShape & {
  kind: "stair" | "elevator" | "restroom" | "service" | "open";
  label: string;
  sub?: string;
  edge?: DoorEdge;
  door?: number;
};

// Shared building core: stairs, restrooms, elevators, and service rooms around the corridor.
const planCoreZones: PlanZone[] = [
  {
    kind: "stair",
    label: "Stair A",
    sub: "Common",
    x: 30,
    y: 40,
    w: 100,
    h: 230,
    edge: "bottom",
    door: 0.36,
  },
  {
    kind: "restroom",
    label: "WC",
    sub: "Men",
    x: 30,
    y: 330,
    w: 50,
    h: 140,
    edge: "top",
    door: 0.22,
  },
  {
    kind: "restroom",
    label: "WC",
    sub: "Women",
    x: 80,
    y: 330,
    w: 50,
    h: 140,
    edge: "top",
    door: 0.22,
  },
  { kind: "service", label: "Janitor", x: 30, y: 470, w: 100, h: 90 },
  { kind: "elevator", label: "EL 1", x: 430, y: 330, w: 70, h: 78, edge: "top", door: 0.3 },
  { kind: "elevator", label: "EL 2", x: 500, y: 330, w: 70, h: 78, edge: "top", door: 0.3 },
  { kind: "service", label: "Electrical", sub: "Riser", x: 430, y: 408, w: 140, h: 152 },
  {
    kind: "stair",
    label: "Stair B",
    sub: "Fire exit",
    x: 870,
    y: 40,
    w: 100,
    h: 230,
    edge: "bottom",
    door: 0.36,
  },
  { kind: "service", label: "Storage", x: 870, y: 330, w: 100, h: 230, edge: "top", door: 0.36 },
];

const nabFloorFourPlan: {
  rooms: Record<string, PlanShape & { edge: DoorEdge; doors: number[] }>;
  zones: PlanZone[];
} = {
  rooms: {
    IL401A: { x: 130, y: 40, w: 250, h: 230, edge: "bottom", doors: [0.1, 0.74] },
    IL402A: { x: 380, y: 96, w: 200, h: 174, edge: "bottom", doors: [0.4] },
    IL403A: { x: 580, y: 40, w: 290, h: 230, edge: "bottom", doors: [0.1, 0.78] },
    IL404A: { x: 130, y: 330, w: 300, h: 176, edge: "top", doors: [0.1, 0.78] },
    IL405A: { x: 570, y: 330, w: 170, h: 230, edge: "top", doors: [0.56] },
    IL406A: { x: 740, y: 330, w: 130, h: 160, edge: "top", doors: [0.3] },
  },
  zones: [
    { kind: "service", label: "Lab prep", x: 380, y: 40, w: 200, h: 56 },
    { kind: "open", label: "Student lounge", x: 130, y: 506, w: 300, h: 54 },
    { kind: "service", label: "AV storage", x: 740, y: 490, w: 130, h: 70 },
  ],
};

function layoutBand(
  rooms: FloorRoom[],
  start: number,
  end: number,
  y: number,
  h: number,
  edge: DoorEdge,
): { rooms: PlanRoomShape[]; zones: PlanZone[] } {
  const span = end - start;
  if (!rooms.length) {
    return { rooms: [], zones: [{ kind: "open", label: "Open area", x: start, y, w: span, h }] };
  }
  const usable = span > rooms.length * 320 ? rooms.length * 290 : span;
  const weights = rooms.map((room) => Math.sqrt(Math.max(room.seats ?? 16, 16)));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let x = start;
  const shaped = rooms.map((room, index) => {
    const w =
      index === rooms.length - 1
        ? start + usable - x
        : Math.round((usable * weights[index]) / total);
    const shape = { room, x, y, w, h, edge, doors: w > 220 ? [0.12, 0.74] : [0.34] };
    x += w;
    return shape;
  });
  const zones: PlanZone[] =
    usable < span
      ? [{ kind: "open", label: "Open area", x: start + usable, y, w: span - usable, h }]
      : [];
  return { rooms: shaped, zones };
}

function buildFloorPlan(building: CampusBuilding, floor: number, rooms: FloorRoom[]) {
  if (building.id === "nab" && floor === 4 && rooms.every(room => Object.prototype.hasOwnProperty.call(nabFloorFourPlan.rooms, room.name))) {
    return {
      rooms: rooms
        .filter((room) => nabFloorFourPlan.rooms[room.name])
        .map((room) => ({ room, ...nabFloorFourPlan.rooms[room.name] })),
      zones: [...planCoreZones, ...nabFloorFourPlan.zones],
    };
  }
  const northCount = Math.ceil(rooms.length / 2);
  const south = rooms.slice(northCount);
  const southLeftCount = Math.ceil(south.length / 2);
  const bands = [
    layoutBand(rooms.slice(0, northCount), 130, 870, 40, 230, "bottom"),
    layoutBand(south.slice(0, southLeftCount), 130, 430, 330, 230, "top"),
    layoutBand(south.slice(southLeftCount), 570, 870, 330, 230, "top"),
  ];
  return {
    rooms: bands.flatMap((band) => band.rooms),
    zones: [...planCoreZones, ...bands.flatMap((band) => band.zones)],
  };
}

function PlanDoor({
  x,
  y,
  edge,
  swing = true,
}: {
  x: number;
  y: number;
  edge: DoorEdge;
  swing?: boolean;
}) {
  const leafEnd = edge === "bottom" ? y - PLAN_DOOR : y + PLAN_DOOR;
  return (
    <g className="fp-door" aria-hidden="true">
      <line className="fp-door-gap" x1={x} y1={y} x2={x + PLAN_DOOR} y2={y} />
      {swing && (
        <>
          <line className="fp-door-leaf" x1={x} y1={y} x2={x} y2={leafEnd} />
          <path
            className="fp-door-swing"
            d={`M ${x} ${leafEnd} A ${PLAN_DOOR} ${PLAN_DOOR} 0 0 ${edge === "bottom" ? 1 : 0} ${x + PLAN_DOOR} ${y}`}
          />
        </>
      )}
    </g>
  );
}

function PlanZoneShape({ zone }: { zone: PlanZone }) {
  const cx = zone.x + zone.w / 2;
  const cy = zone.y + zone.h / 2;
  const stepCount = zone.kind === "stair" ? Math.floor((zone.h - 90) / 13) : 0;
  const labelY =
    zone.kind === "stair"
      ? zone.y + zone.h - 58
      : zone.kind === "elevator"
        ? zone.y + zone.h - 12
        : cy;
  return (
    <g className={`fp-zone ${zone.kind}`} aria-hidden="true">
      <rect x={zone.x} y={zone.y} width={zone.w} height={zone.h} />
      {Array.from({ length: stepCount }, (_, index) => (
        <line
          className="fp-stair-step"
          key={index}
          x1={zone.x + 14}
          x2={zone.x + zone.w - 14}
          y1={zone.y + 18 + index * 13}
          y2={zone.y + 18 + index * 13}
        />
      ))}
      {zone.kind === "elevator" && (
        <path
          className="fp-elevator-x"
          d={`M ${zone.x + 14} ${zone.y + 10} L ${zone.x + zone.w - 14} ${zone.y + zone.h - 30} M ${zone.x + zone.w - 14} ${zone.y + 10} L ${zone.x + 14} ${zone.y + zone.h - 30}`}
        />
      )}
      <text
        className="fp-zone-label"
        x={cx}
        y={zone.sub ? labelY - 4 : labelY + 4}
        textAnchor="middle"
      >
        {zone.label}
      </text>
      {zone.sub && (
        <text className="fp-zone-sub" x={cx} y={labelY + 11} textAnchor="middle">
          {zone.sub}
        </text>
      )}
      {zone.edge && (
        <PlanDoor
          x={zone.x + zone.w * (zone.door ?? 0.3)}
          y={zone.edge === "bottom" ? zone.y + zone.h : zone.y}
          edge={zone.edge}
          swing={zone.kind !== "elevator"}
        />
      )}
    </g>
  );
}

function FloorPlan({
  building,
  floor,
  rooms,
  selectedName,
  isMatch,
  onSelect,
  operational = false,
}: {
  building: CampusBuilding;
  floor: number;
  operational?: boolean;
  rooms: FloorRoom[];
  selectedName: string | null;
  isMatch: (room: FloorRoom) => boolean;
  onSelect: (name: string) => void;
}) {
  const plan = buildFloorPlan(building, floor, rooms);
  const canvasRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const suppressClick = useRef(false);
  const [dragging, setDragging] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [hover, setHover] = useState<{
    room: FloorRoom;
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);
  const available = rooms.filter((room) => room.status === "Available").length;
  const changeZoom = (delta: number) =>
    setZoom((value) => Math.min(2.4, Math.max(0.8, Math.round((value + delta) * 100) / 100)));
  const nudge = (dx: number, dy: number) =>
    setPan((value) => ({ x: value.x + dx, y: value.y + dy }));
  const resetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };
  const trackHover = (event: React.PointerEvent, room: FloorRoom) => {
    if (suppressClick.current && drag.current) return;
    const bounds = canvasRef.current?.getBoundingClientRect();
    if (!bounds) return;
    setHover({
      room,
      x: event.clientX - bounds.left,
      y: event.clientY - bounds.top,
      w: bounds.width,
      h: bounds.height,
    });
  };
  const hoverDetails = hover && !operational ? getRoomDetails(hover.room) : null;

  return (
    <div
      ref={canvasRef}
      className={`fp-canvas ${dragging ? "dragging" : ""}`}
      tabIndex={0}
      aria-label={`${building.name} ${getFloorLabel(building, floor)} floor plan. Drag or use arrow keys to pan.`}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        suppressClick.current = false;
        drag.current = { x: event.clientX, y: event.clientY, px: pan.x, py: pan.y };
      }}
      onPointerMove={(event) => {
        const start = drag.current;
        if (!start) return;
        const dx = event.clientX - start.x;
        const dy = event.clientY - start.y;
        if (!suppressClick.current && Math.hypot(dx, dy) > 5) {
          suppressClick.current = true;
          setDragging(true);
          setHover(null);
        }
        if (suppressClick.current) setPan({ x: start.px + dx, y: start.py + dy });
      }}
      onPointerUp={() => {
        drag.current = null;
        setDragging(false);
      }}
      onPointerLeave={() => {
        drag.current = null;
        setDragging(false);
        setHover(null);
      }}
      onKeyDown={(event) => {
        const moves: Record<string, [number, number]> = {
          ArrowUp: [0, 40],
          ArrowDown: [0, -40],
          ArrowLeft: [40, 0],
          ArrowRight: [-40, 0],
        };
        if (moves[event.key]) {
          event.preventDefault();
          nudge(...moves[event.key]);
        } else if (event.key === "+" || event.key === "=") changeZoom(0.2);
        else if (event.key === "-") changeZoom(-0.2);
      }}
    >
      <div
        className="fp-viewport"
        style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
      >
        <svg viewBox="0 0 1000 600" role="group" aria-label={operational ? "Schematic floor plan" : "Architectural floor plan"}>
          <rect className="fp-base" x={30} y={40} width={940} height={520} />
          <rect className="fp-corridor" x={30} y={270} width={940} height={60} />
          <line className="fp-corridor-line" x1={60} x2={940} y1={300} y2={300} />
          <text className="fp-corridor-label" x={500} y={304} textAnchor="middle">
            CENTRAL CORRIDOR
          </text>
          {plan.zones.map((zone) => (
            <PlanZoneShape key={`${zone.label}-${zone.x}-${zone.y}`} zone={zone} />
          ))}
          {plan.rooms.map((shape) => {
            const { room } = shape;
            const cx = shape.x + shape.w / 2;
            const cy = shape.y + shape.h / 2;
            const codeSize = Math.min(18, (shape.w - 16) / (room.name.length * 0.62));
            const showType = shape.w - 20 >= room.type.length * 6.2;
            const doorY = shape.edge === "bottom" ? shape.y + shape.h : shape.y;
            return (
              <g
                key={room.name}
                className={`fp-room ${room.status.toLowerCase()} ${selectedName === room.name ? "selected" : ""} ${isMatch(room) ? "" : "dimmed"}`}
                role="button"
                tabIndex={0}
                aria-label={`${room.name}, ${room.type}, ${room.status}`}
                aria-pressed={selectedName === room.name}
                onPointerEnter={(event) => trackHover(event, room)}
                onPointerMove={(event) => trackHover(event, room)}
                onPointerLeave={() => setHover(null)}
                onClick={() => {
                  if (!suppressClick.current) onSelect(room.name);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onSelect(room.name);
                  }
                }}
              >
                <rect
                  className="fp-room-shape"
                  x={shape.x}
                  y={shape.y}
                  width={shape.w}
                  height={shape.h}
                />
                <rect
                  className="fp-room-tint"
                  x={shape.x + 6}
                  y={shape.y + 6}
                  width={shape.w - 12}
                  height={shape.h - 12}
                  rx={4}
                />
                {shape.doors.map((door) => (
                  <PlanDoor key={door} x={shape.x + shape.w * door} y={doorY} edge={shape.edge} />
                ))}
                <text
                  className="fp-room-code"
                  x={cx}
                  y={cy - (showType ? 6 : -4)}
                  textAnchor="middle"
                  style={{ fontSize: `${codeSize}px` }}
                >
                  {room.name}
                </text>
                {showType && (
                  <text className="fp-room-type" x={cx} y={cy + 13} textAnchor="middle">
                    {room.type}
                  </text>
                )}
                {showType && room.seats !== null && (
                  <text className="fp-room-seats" x={cx} y={cy + 28} textAnchor="middle">
                    {room.seats} seats
                  </text>
                )}
              </g>
            );
          })}
          <rect className="fp-outer" x={30} y={40} width={940} height={520} />
          {Array.from({ length: 12 }, (_, index) => (
            <g key={index} aria-hidden="true">
              <line
                className="fp-window"
                x1={150 + index * 60}
                x2={184 + index * 60}
                y1={40}
                y2={40}
              />
              <line
                className="fp-window"
                x1={150 + index * 60}
                x2={184 + index * 60}
                y1={560}
                y2={560}
              />
            </g>
          ))}
          <g className="fp-compass" aria-hidden="true">
            <circle cx={952} cy={18} r={12} />
            <text x={952} y={22} textAnchor="middle">
              N
            </text>
          </g>
          <g style={operational ? {display:"none"} : undefined} className="fp-scale" aria-hidden="true">
            <line x1={30} x2={130} y1={584} y2={584} />
            <text x={140} y={588}>
              10 m
            </text>
          </g>
        </svg>
      </div>

      <div className="fp-legend">
        <span>
          <i className="available" /> Available
        </span>
        <span>
          <i className="occupied" /> {operational ? "Restricted" : "Occupied"}
        </span>
        <span>
          <i className="reserved" /> {operational ? "Reserved" : "Reserved soon"}
        </span>
        <span className="fp-count">
          <b>{available}</b> of {rooms.length} rooms available
        </span>
      </div>

      <div className="fp-controls" onPointerDown={(event) => event.stopPropagation()}>
        <div className="fp-pan" aria-label="Pan floor plan">
          <button className="up" onClick={() => nudge(0, 60)} aria-label="Pan up">
            ↑
          </button>
          <button className="left" onClick={() => nudge(60, 0)} aria-label="Pan left">
            ←
          </button>
          <button className="center" onClick={resetView} aria-label="Reset view">
            <Icon name="grid" size={13} />
          </button>
          <button className="right" onClick={() => nudge(-60, 0)} aria-label="Pan right">
            →
          </button>
          <button className="down" onClick={() => nudge(0, -60)} aria-label="Pan down">
            ↓
          </button>
        </div>
        <div className="fp-zoom" aria-label="Zoom floor plan">
          <button onClick={() => changeZoom(0.2)} aria-label="Zoom in">
            <Icon name="plus" size={15} />
          </button>
          <span>{Math.round(zoom * 100)}%</span>
          <button onClick={() => changeZoom(-0.2)} aria-label="Zoom out">
            −
          </button>
        </div>
      </div>

      {hover && (
        <div
          className="fp-tooltip"
          style={{
            left: Math.max(8, hover.x + 16 > hover.w - 250 ? hover.x - 252 : hover.x + 16),
            top: Math.max(8, hover.y + 16 > hover.h - 176 ? hover.y - 176 : hover.y + 16),
          }}
        >
          <header>
            <b>{hover.room.name}</b>
            <span className={`fp-tip-status ${hover.room.status.toLowerCase()}`}>
              {!operational && hover.room.status === "Reserved" ? "Reserved soon" : hover.room.status}
            </span>
          </header>
          <p>
            {hover.room.type} · {hover.room.seats === null ? "Capacity unlisted" : hover.room.seats + " seats"}
          </p>
          {hoverDetails && <dl>
            <dt>Now</dt>
            <dd>{hoverDetails.currentClass}</dd>
            <dt>Next</dt>
            <dd>{hoverDetails.nextAvailable}</dd>
          </dl>}
        </div>
      )}
    </div>
  );
}

function LiveBuildingView({ building, levels, rooms, floor, setFloor, availability, renderRoom, reserve, back }: BuildingViewProps) {
  const [picked, setPicked] = useState<number>(levels[0]);
  const level = floor !== "" ? Number(floor) : levels.includes(picked) ? picked : levels[0];
  const planOpen = floor !== "" && levels.includes(level);
  const registered = rooms.filter(room => room.floor === level);
  const labels = { clear: "Available", conflict: "Reserved", restricted: "Restricted", unconfirmed: "Unconfirmed" };
  const planRooms = registered.map(room => ({
    name: room.code, type: room.name, seats: room.capacity, status: labels[availability(room)],
  }));
  const [selected, setSelected] = useState<string | null>(null);
  const switchLevel = (n: number) => {
    setPicked(n);
    setSelected(null);
    setFloor(String(n));
  };
  return <section className="ops-floor-explorer" aria-label={building.name + " floor explorer"}>
    <button className="btn btn-ghost" onClick={() => planOpen ? setFloor("") : back()}>
      ← {planOpen ? "Building overview" : "Campus map"}
    </button>
    {planOpen ? <div className="ops-plan-workspace">
      <MiniFloorStack building={{ ...building, floors: levels }} selectedFloor={level}
        onSelect={switchLevel} onExit={back} />
      <section className="ops-plan-center">
        <header className="fp-stage-head"><h3>{building.short} · {floorName(level)}</h3>
          <nav className="fp-floor-switcher ops-plan-switcher" aria-label="Switch floor">
            {levels.map(n => <button key={n} aria-pressed={n === level} className={n === level ? "active" : ""}
              onClick={() => switchLevel(n)}>{floorCode(n)}</button>)}
          </nav>
        </header>
        {registered.length ? <div className="floor-plan-stage ops-floor-plan" aria-label="Schematic floor layout">
          <FloorPlan key={level} operational building={building} floor={level} rooms={planRooms}
            selectedName={selected} isMatch={() => true} onSelect={code => {
              const room = registered.find(item => item.code === code);
              if (room) {
                setSelected(code);
                document.getElementById("map-room-" + room.id)?.focus();
              }
            }} />
        </div> : <p className="ops-empty">No rooms are registered on this floor.</p>}
      </section>
      <aside className="ops-plan-panel" aria-label={"Rooms on " + floorCode(level)}>
        <header><h3>Rooms on {floorCode(level)}</h3>
          <button type="button" className="icon-btn" aria-label="Back to building" onClick={() => setFloor("")}>×</button>
        </header>
        <figure><BuildingPhoto src={building.photo} /><figcaption>{building.name}</figcaption></figure>
        <div className="ops-plan-rooms">{registered.map(room => {
          const status = availability(room);
          const expanded = selected === room.code;
          return <div key={room.id} className="ops-plan-room" data-status={status}>
            <div className="ops-plan-room-head">
              <button type="button" id={"map-room-" + room.id} aria-expanded={expanded}
                onClick={() => setSelected(expanded ? null : room.code)}>{room.code}</button>
              <div><span className="ops-plan-badge">{labels[status]}</span>
                {reserve && status === "clear" && !expanded && <button type="button" className="ops-plan-reserve"
                  aria-label={"Reserve " + room.code} onClick={() => reserve(room.id)}>Reserve</button>}
              </div>
            </div>
            {expanded && renderRoom(room)}
          </div>;
        })}</div>
      </aside>
    </div> : <>
      <div className="ops-floor-overview" style={{ backgroundImage: `linear-gradient(#0b0b2caa,#0b0b2cdd),url(${building.photo})` }}>
        <div className="ops-floor-stack" aria-label="Building floors">
          {[...levels].reverse().map(n => <button key={n} aria-pressed={n === level}
            onClick={() => n === level ? setFloor(String(n)) : setPicked(n)}>
            <span className="ops-floor-cutaway" aria-hidden="true">
              {building.id === "bautista" ? <HologramLabFloor /> : building.id === "nab"
                ? <HologramAcademicFloor rooms={[]} /> : <HologramWingFloor variant={building.id} rooms={[]} />}
            </span><b>{floorCode(n)}</b>
          </button>)}
        </div>
        <div className="ops-floor-inspector"><small>{building.buildingType}</small><h3>{building.name}</h3>
          <p>{floorName(level)} · {registered.length} registered rooms</p>
          <button className="btn btn-primary" onClick={() => setFloor(String(level))}>Open {floorName(level)} plan</button>
        </div>
      </div>
    </>}
  </section>;
}

function MiniFloorStack({
  building,
  selectedFloor,
  onSelect,
  onExit,
}: {
  building: CampusBuilding;
  selectedFloor: number;
  onSelect: (floor: number) => void;
  onExit: () => void;
}) {
  return (
    <nav className="mini-floor-stack" aria-label={`${building.name} floors`}>
      <div className="mini-stack-list">
        {[...building.floors].reverse().map((floor) => (
          <button
            key={floor}
            className={`mini-floor tone-${building.tone} ${floor === selectedFloor ? "selected" : ""}`}
            onClick={() => onSelect(floor)}
            aria-label={getFloorLabel(building, floor)}
            aria-pressed={floor === selectedFloor}
            title={getFloorLabel(building, floor)}
          >
            <span className="mini-slab" />
            <b>{floorCode(floor)}</b>
          </button>
        ))}
      </div>
      <button className="mini-stack-exit" onClick={onExit}>
        <Icon name="map" size={14} /> Campus
      </button>
    </nav>
  );
}

type InstructorMapControls = {
  assignedRooms: string[];
  assignedRoomStates?: Record<string, ClassOccurrence["state"]>;
  onConfirmSession: (roomName: string) => void;
  onRequestTurnover: (roomName: string) => void;
  onProposeRelease: (roomName: string) => void;
  onRequestAcademicRoom: (roomName: string) => void;
};

function IsometricCampusMap({
  onListView,
  onReserve,
  initialBuildingId,
  role = "student",
  instructorControls,
  restrictedRooms = {},
}: {
  onListView: () => void;
  onReserve: () => void;
  initialBuildingId?: CampusBuilding["id"] | null;
  role?: RoleId;
  instructorControls?: InstructorMapControls;
  restrictedRooms?: Record<string, string>;
}) {
  const [activeBuilding, setActiveBuilding] = useState<CampusBuilding | null>(() =>
    initialBuildingId ? (campusBuildings.find((b) => b.id === initialBuildingId) ?? null) : null,
  );
  const [selectedFloor, setSelectedFloor] = useState<number | null>(null);
  const [stackSelectedFloor, setStackSelectedFloor] = useState<number | null>(() => {
    const b = initialBuildingId
      ? campusBuildings.find((item) => item.id === initialBuildingId)
      : null;
    return b ? b.floors[Math.min(1, b.floors.length - 1)] : null;
  });
  const [hoveredFloor, setHoveredFloor] = useState<number | null>(null);
  const [selectedRoomName, setSelectedRoomName] = useState<string | null>(null);
  const [mapQuery, setMapQuery] = useState("");
  const [availableOnly, setAvailableOnly] = useState(false);
  const [myClassesOnly, setMyClassesOnly] = useState(false);
  const [hoveredPin, setHoveredPin] = useState<CampusBuilding["id"] | null>(null);
  const [lastFocusId, setLastFocusId] = useState<CampusBuilding["id"]>(activeBuilding?.id ?? "nab");
  const buildingStats = useMemo(() => getCampusBuildingStats(), []);
  const allCampusRooms = useMemo(
    () =>
      campusBuildings.flatMap((building) =>
        building.floors.flatMap((floor) =>
          getFloorRooms(building, floor).map((room) => ({
            building,
            floor,
            room,
            details: getRoomDetails(room),
          })),
        ),
      ),
    [],
  );
  const listRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Record<string, HTMLElement | null>>({});
  const planMode = activeBuilding !== null && selectedFloor !== null;
  const stackFloor =
    activeBuilding && !planMode
      ? (stackSelectedFloor ?? activeBuilding.floors[Math.min(1, activeBuilding.floors.length - 1)])
      : null;
  const rooms = useMemo(() => {
    if (!activeBuilding || selectedFloor === null) return [];
    return getFloorRooms(activeBuilding, selectedFloor).map((room) =>
      restrictedRooms[room.name]
        ? {
            ...room,
            status: "Restricted",
            currentClass: `Restricted · ${restrictedRooms[room.name]}`,
            nextAvailable: "Awaiting admin clearance",
          }
        : room,
    );
  }, [activeBuilding, selectedFloor, restrictedRooms]);
  const assignedSet = useMemo(
    () => new Set(instructorControls?.assignedRooms ?? []),
    [instructorControls],
  );
  const query = mapQuery.trim().toLowerCase();
  const hasActiveFilter = Boolean(query || availableOnly || myClassesOnly);
  const isMatch = (room: FloorRoom) =>
    (!availableOnly || room.status === "Available") &&
    (!myClassesOnly || assignedSet.has(room.name)) &&
    (!query ||
      `${room.name} ${room.type} ${getRoomDetails(room).currentClass}`
        .toLowerCase()
        .includes(query));
  const visibleRooms = rooms.filter(isMatch);
  const reservableRooms = rooms.filter(isReservableRoom);
  const getFloorMatches = (building: CampusBuilding, floor: number) =>
    getFloorRooms(building, floor).filter(isMatch);
  const isFloorDimmed = (building: CampusBuilding, floor: number) =>
    hasActiveFilter && getFloorMatches(building, floor).length === 0;
  const globalSearchMatches = useMemo(() => {
    if (!query) return [];
    return allCampusRooms.filter(({ building, floor, room, details }) => {
      if (availableOnly && room.status !== "Available") return false;
      if (myClassesOnly && !assignedSet.has(room.name)) return false;
      const haystack =
        `${room.name} ${room.type} ${room.status} ${building.name} ${building.short} ${floorName(floor)} ${floorCode(floor)} ${details.currentClass}`.toLowerCase();
      return haystack.includes(query);
    });
  }, [allCampusRooms, assignedSet, availableOnly, myClassesOnly, query]);
  const focusPoint = campusPinPoints[activeBuilding?.id ?? lastFocusId];
  const spotPoint = hoveredPin ? campusPinPoints[hoveredPin] : focusPoint;
  const clearHover = (id: CampusBuilding["id"]) =>
    setHoveredPin((current) => (current === id ? null : current));

  const openFloor = (floor: number) => {
    setSelectedFloor(floor);
    setSelectedRoomName(null);
  };
  const jumpToRoom = (building: CampusBuilding, floor: number, roomName: string) => {
    setHoveredPin(null);
    setLastFocusId(building.id);
    setActiveBuilding(building);
    setStackSelectedFloor(floor);
    setSelectedFloor(floor);
    setSelectedRoomName(roomName);
    setMapQuery("");
  };
  const closeBuilding = () => {
    setActiveBuilding(null);
    setSelectedFloor(null);
    setStackSelectedFloor(null);
    setHoveredFloor(null);
    setSelectedRoomName(null);
  };
  const activateBuilding = (building: CampusBuilding) => {
    setHoveredPin(null);
    if (activeBuilding?.id === building.id) closeBuilding();
    else {
      setLastFocusId(building.id);
      setActiveBuilding(building);
      setSelectedFloor(null);
      setStackSelectedFloor(building.floors[Math.min(1, building.floors.length - 1)]);
      setHoveredFloor(null);
      setSelectedRoomName(null);
    }
  };
  const selectRoom = (name: string, source: "map" | "list") => {
    const matched = rooms.find((room) => room.name === name);
    if (matched && !isReservableRoom(matched)) return;
    setSelectedRoomName(name);
    if (source !== "map") return;
    // Keep the synchronized list item in view without scrolling the whole page.
    requestAnimationFrame(() => {
      const list = listRef.current;
      const item = itemRefs.current[name];
      if (!list || !item) return;
      list.scrollTo({
        top: item.offsetTop - list.clientHeight / 2 + item.offsetHeight / 2,
        behavior: "smooth",
      });
    });
  };
  const referenceImages =
    activeBuilding && selectedFloor !== null
      ? getFloorReferenceImages(activeBuilding, selectedFloor)
      : [];
  const reserveLabel = (room: FloorRoom) =>
    room.status === "Available"
      ? "Reserve"
      : room.status === "Occupied"
        ? "Reserve next free slot"
        : "Reserve a later slot";

  return (
    <div
      className={`isometric-map refined-map ${activeBuilding ? "has-active-building" : ""} ${planMode ? "is-plan-mode" : activeBuilding ? "stack-mode" : ""}`}
    >
      <div className="map-topbar">
        <div className="map-topbar-left">
          {activeBuilding ? (
            <button
              key={planMode ? "to-building" : "to-campus"}
              type="button"
              className="map-back-btn icon-only"
              aria-label={planMode ? "Back to building" : "Back to campus map"}
              title={planMode ? "Back to building" : "Back to campus map"}
              onClick={() => {
                if (planMode) {
                  setSelectedFloor(null);
                  setSelectedRoomName(null);
                } else closeBuilding();
              }}
            >
              <Icon name="arrow" size={18} className="icon-flip-x" />
            </button>
          ) : (
            <div className="campus-title-wrap map-campus-title">
              <span className="campus-title">Quezon City University</span>
              <small className="campus-subtitle">San Bartolome Campus</small>
            </div>
          )}
        </div>
        <div className="map-topbar-controls">
          <label className="map-search-box">
            <Icon name="search" size={17} />
            <input
              value={mapQuery}
              onChange={(event) => setMapQuery(event.target.value)}
              placeholder="Search room, building, or subject..."
            />
            {mapQuery && (
              <button
                type="button"
                className="map-search-clear"
                onClick={() => setMapQuery("")}
                aria-label="Clear search"
              >
                <Icon name="close" size={14} />
              </button>
            )}
          </label>
          {role === "instructor" && instructorControls && (
            <button
              type="button"
              className={`map-filter-btn ${myClassesOnly ? "active" : ""}`}
              onClick={() => setMyClassesOnly(!myClassesOnly)}
              aria-pressed={myClassesOnly}
            >
              <Icon name="calendar" size={15} /> My classes
            </button>
          )}
          <button
            type="button"
            className={`map-filter-btn ${availableOnly ? "active" : ""}`}
            onClick={() => setAvailableOnly(!availableOnly)}
            aria-pressed={availableOnly}
          >
            <span className="live-dot" /> Available
          </button>
          <button type="button" className="map-filter-btn" onClick={onListView}>
            <Icon name="list" size={16} /> List
          </button>
        </div>
      </div>

      {query && (
        <div className="map-search-results" role="region" aria-label="Room search results">
          <div className="map-search-results-head">
            <span>
              {globalSearchMatches.length === 0
                ? `No rooms match "${mapQuery.trim()}"`
                : `${globalSearchMatches.length} matching ${globalSearchMatches.length === 1 ? "room" : "rooms"}`}
            </span>
            <button type="button" className="text-link" onClick={() => setMapQuery("")}>
              Clear
            </button>
          </div>
          {globalSearchMatches.length > 0 && (
            <div className="map-search-results-list">
              {globalSearchMatches.slice(0, 8).map(({ building, floor, room, details }) => (
                <button
                  type="button"
                  key={`${building.id}-${floor}-${room.name}`}
                  className="map-search-result-item"
                  onClick={() => jumpToRoom(building, floor, room.name)}
                >
                  <span className="map-search-result-main">
                    <b>{room.name}</b>
                    <small>
                      {building.name} · {floorName(floor)} · {room.type}
                    </small>
                    {room.status === "Occupied" && details.currentClass !== "Class in session" && (
                      <em>{details.currentClass}</em>
                    )}
                  </span>
                  <span className="map-search-result-right">
                    <StatusPill status={room.status} />
                    <Icon name="arrow" size={14} />
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="map-stage-body">
        {!planMode && (
          <div
            className={`isometric-map-world ${activeBuilding ? `focus-${activeBuilding.id}` : ""}`}
          >
            <div
              className={`map-backdrop ${hoveredPin && !activeBuilding ? "is-spotlit" : ""}`}
              style={
                {
                  "--focus-x": `${focusPoint.x}%`,
                  "--focus-y": `${focusPoint.y}%`,
                  "--spot-x": `${spotPoint.x}%`,
                  "--spot-y": `${spotPoint.y}%`,
                } as React.CSSProperties
              }
            >
              <img
                className="map-backdrop-img"
                src={qcuTiltedMap}
                alt="Tilted aerial view of the QCU San Bartolome campus"
                draggable={false}
              />
              <span className="map-spotlight" aria-hidden="true" />
              <div className="campus-pins">
                {campusBuildings.map((b, index) => {
                  const point = campusPinPoints[b.id];
                  const stats = buildingStats[b.id];
                  return (
                    <button
                      key={b.id}
                      type="button"
                      className={`campus-pin place-${point.place} pin-${point.align} ${hoveredPin === b.id ? "is-hovered" : ""} ${hoveredPin && hoveredPin !== b.id ? "is-dimmed" : ""}`}
                      style={
                        {
                          "--x": `${point.x}%`,
                          "--y": `${point.y}%`,
                          "--i": index,
                        } as React.CSSProperties
                      }
                      tabIndex={activeBuilding ? -1 : 0}
                      aria-label={`Open ${b.name}, ${b.meta}, ${stats.available} rooms available`}
                      onPointerEnter={(event) => {
                        if (event.pointerType === "mouse") setHoveredPin(b.id);
                      }}
                      onPointerLeave={() => clearHover(b.id)}
                      onFocus={() => setHoveredPin(b.id)}
                      onBlur={() => clearHover(b.id)}
                      onClick={() => activateBuilding(b)}
                    >
                      <span className="campus-pin-beacon">
                        <span className="campus-pin-pulse" aria-hidden="true" />
                        <Icon name="building" size={18} />
                        <em>{b.short}</em>
                      </span>
                      <span className="campus-pin-label">
                        <b>{b.mapName ?? b.name}</b>
                        <small>{b.meta}</small>
                      </span>
                      <CampusPinCard
                        name={b.name}
                        category={b.buildingType}
                        summary={b.summary}
                        photo={b.photo}
                        floors={b.meta}
                        available={stats.available}
                        rooms={stats.rooms}
                        arrow={<Icon name="arrow" size={14} />}
                      />
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="campus-ground real-satellite-ground">
              {campusBuildings.map((building) => (
                <IsometricBuilding
                  key={building.id}
                  building={building}
                  active={activeBuilding?.id === building.id}
                  selectedFloor={
                    activeBuilding?.id === building.id
                      ? planMode
                        ? selectedFloor
                        : stackFloor
                      : null
                  }
                  hoveredFloor={
                    activeBuilding?.id === building.id && !planMode ? hoveredFloor : null
                  }
                  isFloorDimmed={(floor) => isFloorDimmed(building, floor)}
                  onActivate={() => activateBuilding(building)}
                  onFloor={(floor) => {
                    if (planMode) openFloor(floor);
                    else if (stackFloor === floor) openFloor(floor);
                    else setStackSelectedFloor(floor);
                  }}
                  onFloorHover={setHoveredFloor}
                />
              ))}
            </div>
          </div>
        )}

        {!activeBuilding && (
          <>
            <div className="map-building-dock" role="navigation" aria-label="Campus buildings">
              {campusBuildings.map((b, index) => (
                <button
                  key={b.id}
                  type="button"
                  className={hoveredPin === b.id ? "is-hovered" : ""}
                  style={{ "--i": index } as React.CSSProperties}
                  onPointerEnter={(event) => {
                    if (event.pointerType === "mouse") setHoveredPin(b.id);
                  }}
                  onPointerLeave={() => clearHover(b.id)}
                  onClick={() => activateBuilding(b)}
                >
                  <img draggable={false} src={b.photo} alt="" />
                  <span>
                    <b>{b.short}</b>
                    <small>{b.floors.length}F</small>
                  </span>
                </button>
              ))}
            </div>
          </>
        )}

        {activeBuilding && !planMode && (
          <>
            <nav className="stack-floor-rail" aria-label={`${activeBuilding.name} floor selector`}>
              <span className="rail-line" aria-hidden="true" />
              {[...activeBuilding.floors].reverse().map((floor) => {
                const dimmed = isFloorDimmed(activeBuilding, floor);
                return (
                  <button
                    key={floor}
                    className={`${floor === stackFloor ? "active" : ""} ${dimmed ? "filter-dimmed" : ""}`}
                    onClick={() => setStackSelectedFloor(floor)}
                    aria-pressed={floor === stackFloor}
                  >
                    <i />
                    {floorName(floor)}
                  </button>
                );
              })}
            </nav>
            {stackFloor !== null && (
              <aside className="building-inspector">
                <div className="inspector-photo-banner">
                  <img draggable={false} src={activeBuilding.photo} alt={activeBuilding.name} />
                  <div className="inspector-photo-overlay" />
                  <div className="inspector-photo-title">
                    <h3>{activeBuilding.name}</h3>
                    <p>{activeBuilding.buildingType}</p>
                  </div>
                </div>
                <section>
                  <div className="inspector-floor-list">
                    {[...activeBuilding.floors].reverse().map((floor) => {
                      const floorRooms = getFloorRooms(activeBuilding, floor);
                      const matched = getFloorMatches(activeBuilding, floor).length;
                      const dimmed = isFloorDimmed(activeBuilding, floor);
                      const available = floorRooms.filter(
                        (room) => room.status === "Available",
                      ).length;
                      return (
                        <button
                          key={floor}
                          className={`${floor === stackFloor ? "active" : ""} ${dimmed ? "filter-dimmed" : ""}`}
                          onClick={() => setStackSelectedFloor(floor)}
                          aria-pressed={floor === stackFloor}
                        >
                          <i />
                          <b>{floorName(floor)}</b>
                          <span>
                            {hasActiveFilter
                              ? `${matched} matching`
                              : `${available} / ${floorRooms.length} open`}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
                <button className="view-floor-plan" onClick={() => openFloor(stackFloor)}>
                  <Icon name="map" size={16} /> Open {floorName(stackFloor)} plan{" "}
                  <Icon name="arrow" size={16} />
                </button>
              </aside>
            )}
          </>
        )}

        {planMode && activeBuilding && selectedFloor !== null && (
          <div className="plan-layout-grid">
            <MiniFloorStack
              building={activeBuilding}
              selectedFloor={selectedFloor}
              onSelect={openFloor}
              onExit={closeBuilding}
            />
            <section className="floor-plan-stage" aria-label="Floor plan">
              <header className="fp-stage-head">
                <div>
                  <h3>
                    {activeBuilding.short} · {getFloorLabel(activeBuilding, selectedFloor)}
                  </h3>
                </div>
                <div className="fp-floor-switcher" role="group" aria-label="Switch floor">
                  {activeBuilding.floors.map((floor) => (
                    <button
                      key={floor}
                      className={floor === selectedFloor ? "active" : ""}
                      onClick={() => openFloor(floor)}
                      aria-pressed={floor === selectedFloor}
                    >
                      {floorCode(floor)}
                    </button>
                  ))}
                </div>
              </header>
              <FloorPlan
                key={`${activeBuilding.id}-${selectedFloor}`}
                building={activeBuilding}
                floor={selectedFloor}
                rooms={rooms}
                selectedName={selectedRoomName}
                isMatch={isMatch}
                onSelect={(name) => selectRoom(name, "map")}
              />
            </section>

            <aside className="floor-room-panel">
              <div className="floor-panel-head">
                <div>
                  <h3>Rooms on {floorCode(selectedFloor)}</h3>
                </div>
                <button
                  onClick={() => {
                    setSelectedFloor(null);
                    setSelectedRoomName(null);
                  }}
                  aria-label="Back to building"
                >
                  <Icon name="close" size={17} />
                </button>
              </div>
              <div className="floor-reference-gallery">
                {referenceImages.map((image, index) => (
                  <figure className={index === 0 ? "primary" : ""} key={image.label}>
                    <img draggable={false} src={image.src} alt={image.label} />
                    <figcaption>{image.label}</figcaption>
                  </figure>
                ))}
              </div>
              <div className="floor-room-list" ref={listRef}>
                {reservableRooms.length === 0 ? (
                  <div className="no-map-results">
                    No reservable classrooms on this floor. Campus facilities remain labeled on the
                    floor plan.
                  </div>
                ) : (
                  reservableRooms.map((room) => {
                    const isExpanded = selectedRoomName === room.name;
                    const roomDetails = getRoomDetails(room);
                    const syncedState = instructorControls?.assignedRoomStates?.[room.name];
                    const actionBadge =
                      syncedState === "Verified in progress"
                        ? { label: "Session confirmed", tone: "active" }
                        : syncedState === "Awaiting turnover"
                          ? { label: "Turnover requested", tone: "warning" }
                          : syncedState === "Release proposed"
                            ? { label: "Release proposed", tone: "muted" }
                            : null;

                    if (isExpanded) {
                      return (
                        <div
                          key={room.name}
                          ref={(element) => {
                            itemRefs.current[room.name] = element;
                          }}
                          className={`selected-room-detail inline-room-detail ${isMatch(room) ? "" : "dimmed"}`}
                        >
                          <div className="detail-head-row">
                            <div className="detail-title-row">
                              <h4>{room.name}</h4>
                              {assignedSet.has(room.name) && (
                                <span className="assigned-room-badge">My class</span>
                              )}
                            </div>
                            <div className="detail-actions">
                              <StatusPill status={room.status} />
                              <button
                                type="button"
                                className="detail-close"
                                onClick={() => setSelectedRoomName(null)}
                                aria-label="Collapse room details"
                              >
                                <Icon name="close" size={14} />
                              </button>
                            </div>
                          </div>
                          <p className="detail-subtitle">
                            {room.type} · {room.seats} seats
                          </p>
                          <div className="room-detail-grid">
                            <div className="wide">
                              <span>Schedule</span>
                              <b>{roomDetails.currentClass}</b>
                            </div>
                            <div>
                              <span>Next window</span>
                              <b>{roomDetails.nextAvailable}</b>
                            </div>
                            <div>
                              <span>Location</span>
                              <b>
                                {activeBuilding.short} · {floorCode(selectedFloor)}
                              </b>
                            </div>
                          </div>
                          <div className="detail-icon-actions">
                            {role === "instructor" && instructorControls ? (
                              assignedSet.has(room.name) ? (
                                <>
                                  <button
                                    type="button"
                                    className="icon-expand-btn detail-green detail-btn"
                                    aria-label="Confirm session"
                                    onClick={() => {
                                      instructorControls.onConfirmSession(room.name);
                                      setSelectedRoomName(null);
                                    }}
                                  >
                                    <Icon name="check" size={16} />
                                    <span>Confirm session</span>
                                  </button>
                                  <button
                                    type="button"
                                    className="icon-expand-btn detail-gold detail-btn"
                                    aria-label="Request turnover"
                                    onClick={() => {
                                      instructorControls.onRequestTurnover(room.name);
                                      setSelectedRoomName(null);
                                    }}
                                  >
                                    <Icon name="swap" size={16} />
                                    <span>Request turnover</span>
                                  </button>
                                  <button
                                    type="button"
                                    className="icon-expand-btn detail-blue detail-btn"
                                    aria-label="Propose release"
                                    onClick={() => {
                                      instructorControls.onProposeRelease(room.name);
                                      setSelectedRoomName(null);
                                    }}
                                  >
                                    <Icon name="release" size={16} />
                                    <span>Propose release</span>
                                  </button>
                                </>
                              ) : room.status === "Available" ? (
                                <button
                                  type="button"
                                  className="icon-expand-btn approve detail-btn"
                                  aria-label="Reserve room"
                                  onClick={() => {
                                    instructorControls.onRequestAcademicRoom(room.name);
                                    setSelectedRoomName(null);
                                  }}
                                >
                                  <Icon name="plus" size={16} />
                                  <span>Reserve</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className="icon-expand-btn approve detail-btn"
                                  aria-label="Request guard turnover"
                                  onClick={() => {
                                    instructorControls.onRequestTurnover(room.name);
                                    setSelectedRoomName(null);
                                  }}
                                >
                                  <Icon name="swap" size={16} />
                                  <span>Request turnover</span>
                                </button>
                              )
                            ) : room.status === "Restricted" ? (
                              <div className="non-reservable-note">
                                <Icon name="warning" size={15} />
                                <span>Restricted · {restrictedRooms[room.name]}</span>
                              </div>
                            ) : (
                              <button
                                type="button"
                                className="icon-expand-btn approve detail-btn"
                                aria-label={reserveLabel(room)}
                                onClick={() => {
                                  onReserve();
                                  setSelectedRoomName(null);
                                }}
                              >
                                <Icon name="plus" size={16} />
                                <span>{reserveLabel(room)}</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    }
                    return (
                      <article
                        key={room.name}
                        ref={(element) => {
                          itemRefs.current[room.name] = element;
                        }}
                        className={`compact-room-row ${isMatch(room) ? "" : "dimmed"}`}
                        tabIndex={0}
                        aria-label={`Expand details for ${room.name}`}
                        onClick={() => selectRoom(room.name, "list")}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            selectRoom(room.name, "list");
                          }
                        }}
                      >
                        <span className={`room-status-bar ${room.status.toLowerCase()}`} />
                        <div className="compact-room-title">
                          <b>
                            {room.name}
                            {assignedSet.has(room.name) && (
                              <em className="inline-assigned-tag">My class</em>
                            )}
                          </b>
                          {actionBadge && (
                            <span className={`state-chip compact-action-chip ${actionBadge.tone}`}>
                              {actionBadge.label}
                            </span>
                          )}
                        </div>
                        <div className="compact-room-actions">
                          <StatusPill status={room.status} />
                          {room.status === "Available" && (
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                if (role === "instructor" && instructorControls) {
                                  instructorControls.onRequestAcademicRoom(room.name);
                                } else {
                                  onReserve();
                                }
                              }}
                            >
                              Reserve
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })
                )}
                {rooms.length > 0 && visibleRooms.length === 0 && (
                  <div className="no-map-results">No spaces match the active filter.</div>
                )}
              </div>
            </aside>
          </div>
        )}
      </div>
    </div>
  );
}

type ReservationModalProps = {
  open: boolean;
  priorityLabel: string;
  department?: string;
  restrictedRooms?: Record<string, string>;
  onClose: () => void;
  onSubmit: (room: string, time: string, course: string, purpose: string) => string | null | void;
};

function ReservationModal({
  open,
  priorityLabel,
  department,
  restrictedRooms = {},
  onClose,
  onSubmit,
}: ReservationModalProps) {
  const [room, setRoom] = useState("IL402A · New Academic Building");
  const [time, setTime] = useState("13:00");
  const [course, setCourse] = useState<string>(SYSTEM_COURSES[0]);
  const [purpose, setPurpose] = useState("");
  const [submitError, setSubmitError] = useState<string | null>(null);
  if (!open) return null;
  const roomCode = parseRoomOption(room).room;
  const restrictionReason = restrictedRooms[roomCode];
  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <form
        className="booking-modal"
        onSubmit={(event) => {
          event.preventDefault();
          if (restrictionReason) {
            setSubmitError(`Cannot reserve ${roomCode}: restricted for ${restrictionReason}.`);
            return;
          }
          if (!purpose.trim()) {
            setSubmitError("Please enter a short purpose for this reservation.");
            return;
          }
          const error = onSubmit(room, time, course, purpose.trim());
          if (typeof error === "string" && error) {
            setSubmitError(error);
            return;
          }
          setSubmitError(null);
          setPurpose("");
        }}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <button className="modal-close" type="button" onClick={onClose} aria-label="Close dialog">
          <Icon name="close" />
        </button>
        <span className="modal-priority-chip">{priorityLabel}</span>
        <h2>{department ? "Request academic room" : "Request a room"}</h2>
        <p>
          Only classrooms and the auditorium may be reserved (canteen, clinic, guidance, and offices
          are excluded). Requests entered here are not sent to Campus Security or saved to the database yet.
        </p>
        {(submitError || restrictionReason) && (
          <div className="login-error-banner" role="alert">
            <Icon name="warning" size={16} />
            <span>
              {submitError ?? `${roomCode} is currently restricted (${restrictionReason}).`}
            </span>
          </div>
        )}
        <div className="modal-grid">
          <label>
            Classroom or Auditorium
            <select
              value={room}
              onChange={(e) => {
                setRoom(e.target.value);
                setSubmitError(null);
              }}
            >
              <option>IL402A · New Academic Building</option>
              <option>IL403A · New Academic Building</option>
              <option>IL501A · New Academic Building</option>
              <option>LAB 102 · Bautista Building</option>
              <option>LAB 204 · Bautista Building</option>
              <option>Main Auditorium · Bautista Building</option>
              <option>IC 201 · Belmonte Hall</option>
              <option>IC 301 · Belmonte Hall</option>
              <option>ADM 201 · Administration Building</option>
            </select>
          </label>
          <label>
            Subject / Course
            <select value={course} onChange={(e) => setCourse(e.target.value)}>
              {SYSTEM_COURSES.map((subject) => (
                <option key={subject} value={subject}>
                  {subject}
                </option>
              ))}
            </select>
          </label>
          {department && (
            <label>
              Department
              <input type="text" value={department} readOnly />
            </label>
          )}
          <label>
            Date (Asia/Manila)
            <input type="date" defaultValue="2026-11-13" />
          </label>
          <label>
            Start time
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </label>
          <label>
            Duration
            <select>
              <option>1 hour</option>
              <option>2 hours</option>
              <option>3 hours</option>
            </select>
          </label>
        </div>
        <label>
          Purpose
          <input
            value={purpose}
            onChange={(e) => setPurpose(e.target.value)}
            placeholder="Describe the session or activity"
            required
          />
        </label>
        <button className="btn btn-primary modal-submit" disabled={Boolean(restrictionReason)}>
          Submit request <Icon name="arrow" size={17} />
        </button>
      </form>
    </div>
  );
}

function StudentDashboard({
  go,
  dark,
  toggleTheme,
  requests,
  onSubmitRequest,
  onWithdrawRequest,
  notifications,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  restrictedRooms,
}: {
  go: (s: Screen) => void;
  dark: boolean;
  toggleTheme: () => void;
  requests: StudentRoomRequest[];
  onSubmitRequest: (room: string, time: string, course: string, purpose: string) => string | null;
  onWithdrawRequest: (id: string) => void;
  notifications: SecurityNotification[];
  onMarkNotificationRead: (id: string) => void;
  onMarkAllNotificationsRead: () => void;
  restrictedRooms: Record<string, string>;
}) {
  const isMobile = useIsMobile();
  const studentProfile = useRoleProfile("student");
  const studentDisplayName = studentProfile.name;
  const [nav, setNav] = useState("directory");
  const [view, setView] = useState<"list" | "map">("map");
  const effectiveView = isMobile ? "list" : view;
  const [focusBuilding, setFocusBuilding] = useState<CampusBuilding["id"] | null>(null);
  const [mapKey, setMapKey] = useState(0);
  const [query, setQuery] = useState("");
  const [buildingFilter, setBuildingFilter] = useState("All buildings");
  const [floorFilter, setFloorFilter] = useState("All floors");
  const [typeFilter, setTypeFilter] = useState("Room type");
  const [modal, setModal] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [withdrawingIds, setWithdrawingIds] = useState<Record<string, boolean>>({});

  const studentSchedule = [
    {
      id: "OCC-2038",
      time: "08:00 AM – 10:00 AM",
      course: "Information Management",
      room: "LAB 201",
      building: "Bautista Building",
      buildingId: "bautista" as const,
      instructor: "Prof. Clarissa Bautista",
      state: "Verified in progress",
    },
    {
      id: "OCC-2041",
      time: "10:30 AM – 12:00 PM",
      course: "Object-Oriented Programming",
      room: "IL401A",
      building: "New Academic Building",
      buildingId: "nab" as const,
      instructor: "Prof. Elena Santos",
      state: "Scheduled",
    },
    {
      id: "OCC-2049",
      time: "01:30 PM – 03:30 PM",
      course: "Networking 1",
      room: "IC 301",
      building: "Belmonte Hall",
      buildingId: "ic" as const,
      instructor: "Prof. Miguel Mendoza",
      state: "Scheduled",
    },
    {
      id: "OCC-2055",
      time: "03:30 PM – 05:00 PM",
      course: "Discrete Mathematics",
      room: "IL406A",
      building: "New Academic Building",
      buildingId: "nab" as const,
      instructor: "Prof. Lorna Cruz",
      state: "Scheduled",
    },
  ];

  const rooms = useMemo(
    () =>
      roomData
        .map((r) =>
          restrictedRooms[r.room]
            ? { ...r, status: "Restricted", until: restrictedRooms[r.room] }
            : r,
        )
        .filter((r) => {
          const matchesQuery =
            !query.trim() ||
            `${r.room} ${r.building} ${r.floor} ${r.type} ${r.status}`
              .toLowerCase()
              .includes(query.trim().toLowerCase());
          const matchesBuilding =
            buildingFilter === "All buildings" || r.building === buildingFilter;
          const matchesFloor = floorFilter === "All floors" || r.floor === floorFilter;
          const matchesType = typeFilter === "Room type" || r.type === typeFilter;
          return matchesQuery && matchesBuilding && matchesFloor && matchesType;
        }),
    [query, buildingFilter, floorFilter, typeFilter, restrictedRooms],
  );

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 3400);
  };

  const locateBuilding = (id: CampusBuilding["id"]) => {
    setFocusBuilding(id);
    setMapKey((k) => k + 1);
    if (isMobile) {
      const buildingNameMap: Record<CampusBuilding["id"], string> = {
        nab: "New Academic Building",
        bautista: "Bautista Building",
        ic: "Belmonte Hall",
        admin: "Administration Building",
      };
      setBuildingFilter(buildingNameMap[id]);
      setView("list");
    } else {
      setView("map");
    }
    setNav("directory");
  };

  const navItems: NavItem[] = [
    { id: "directory", icon: "map", label: "Room directory" },
    { id: "schedule", icon: "calendar", label: "My schedule" },
    { id: "reservations", icon: "plus", label: "Reservations", badge: requests.length },
  ];

  return (
    <AppShell
      role="student"
      activeNav={nav}
      onNav={setNav}
      navItems={navItems}
      go={go}
      dark={dark}
      toggleTheme={toggleTheme}
      notifications={notifications}
      notificationTitle="Class & campus alerts"
      notificationActionLabel="Open schedule"
      onMarkNotificationRead={onMarkNotificationRead}
      onMarkAllNotificationsRead={onMarkAllNotificationsRead}
      onOpenNotificationQueue={(item) => {
        setNav(item.category === "Room Request" ? "reservations" : "schedule");
        window.scrollTo({ top: 0, behavior: "smooth" });
      }}
    >
      {nav === "directory" && (
        <>
          <div className="page-heading">
            <div>
              <h1>Good morning, {studentDisplayName}</h1>
              <p>{studentProfile.subtitle} · San Bartolome Campus (Asia/Manila)</p>
            </div>
            <div className="heading-actions">
              <GuidelinesButton role="student" />
              <button className="btn btn-primary" onClick={() => setModal(true)}>
                <Icon name="plus" size={18} /> Request a room
              </button>
            </div>
          </div>

          <div className="student-overview">
            <section className="next-class card">
              <div className="card-top">
                <span className="state-chip scheduled">Scheduled</span>
                <span>10:30 AM – 12:00 PM</span>
              </div>
              <div className="class-content">
                <div className="time-block">
                  <b>10:30</b>
                  <span>AM</span>
                </div>
                <div>
                  <span className="course-code">BSIT 3A</span>
                  <h3>Object-Oriented Programming</h3>
                  <p>
                    <Icon name="pin" size={15} /> IL401A · New Academic Building
                  </p>
                </div>
                <button className="btn btn-soft" onClick={() => locateBuilding("nab")}>
                  <Icon name="map" size={17} /> Locate
                </button>
              </div>
            </section>
            <section className="live-class card">
              <div className="card-top">
                <span className="state-chip active">Verified in progress</span>
                <span>Ends 10:00 AM</span>
              </div>
              <h3>Information Management</h3>
              <p>LAB 201 · Bautista Building · Prof. Clarissa Bautista</p>
              <div className="session-meta">
                <span>
                  <Icon name="check" size={15} /> Confirmed by instructor
                </span>
                <button className="text-link" onClick={() => locateBuilding("bautista")}>
                  Open building <Icon name="arrow" size={14} />
                </button>
              </div>
            </section>
          </div>

          <section className="directory card">
            <div className="directory-head">
              <div>
                <h2>Campus directory</h2>
                <p className="sub-copy">
                  {isMobile
                    ? "Search and reserve available classrooms and auditorium spaces across QCU buildings."
                    : "Select a building to inspect floors and open its room layout."}
                </p>
              </div>
              {!isMobile && (
                <div className="view-switch">
                  <button className={view === "map" ? "active" : ""} onClick={() => setView("map")}>
                    <Icon name="map" size={16} /> Map
                  </button>
                  <button
                    className={view === "list" ? "active" : ""}
                    onClick={() => setView("list")}
                  >
                    <Icon name="list" size={16} /> List
                  </button>
                </div>
              )}
            </div>
            {effectiveView === "list" ? (
              <>
                <div className="filters">
                  <label className="search-field">
                    <Icon name="search" size={18} />
                    <input
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Search room, building, or type..."
                    />
                  </label>
                  <select
                    aria-label="Building"
                    value={buildingFilter}
                    onChange={(e) => setBuildingFilter(e.target.value)}
                  >
                    <option>All buildings</option>
                    <option>New Academic Building</option>
                    <option>Bautista Building</option>
                    <option>Belmonte Hall</option>
                    <option>Administration Building</option>
                  </select>
                  <select
                    aria-label="Floor"
                    value={floorFilter}
                    onChange={(e) => setFloorFilter(e.target.value)}
                  >
                    <option>All floors</option>
                    <option>1st Floor</option>
                    <option>2nd Floor</option>
                    <option>3rd Floor</option>
                    <option>4th Floor</option>
                  </select>
                  <select
                    aria-label="Room type"
                    value={typeFilter}
                    onChange={(e) => setTypeFilter(e.target.value)}
                  >
                    <option>Room type</option>
                    <option>Lecture Room</option>
                    <option>Computer Lab</option>
                    <option>Auditorium</option>
                  </select>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="Reset filters"
                    title="Reset filters"
                    onClick={() => {
                      setQuery("");
                      setBuildingFilter("All buildings");
                      setFloorFilter("All floors");
                      setTypeFilter("Room type");
                    }}
                  >
                    <Icon name="close" size={16} />
                  </button>
                </div>
                <div className="room-table">
                  <div className="table-row table-head">
                    <span>Room</span>
                    <span>Location</span>
                    <span>Type / Capacity</span>
                    <span>Status</span>
                    <span />
                  </div>
                  {rooms.length === 0 && (
                    <div className="table-empty-state">
                      No rooms match your current search or filters.
                    </div>
                  )}
                  {rooms.map((room) => (
                    <div className="table-row" key={room.room}>
                      <span className="room-name">
                        <Icon name="door" size={18} />
                        <b>{room.room}</b>
                      </span>
                      <span>
                        <b>{room.building}</b>
                        <small>{room.floor}</small>
                      </span>
                      <span>
                        <b>{room.type}</b>
                        <small>{room.capacity} seats</small>
                      </span>
                      <span>
                        <StatusPill status={room.status} />
                        <small>{room.until}</small>
                      </span>
                      <span>
                        {room.status === "Available" ? (
                          <button className="reserve-link" onClick={() => setModal(true)}>
                            Reserve <Icon name="arrow" size={14} />
                          </button>
                        ) : (
                          <span className="muted-dash">—</span>
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <IsometricCampusMap
                key={mapKey}
                initialBuildingId={focusBuilding}
                restrictedRooms={restrictedRooms}
                onListView={() => setView("list")}
                onReserve={() => setModal(true)}
              />
            )}
          </section>
        </>
      )}

      {nav === "schedule" && (
        <>
          <div className="page-heading">
            <div>
              <h1>My schedule</h1>
              <p>
                Published section classes for BSIT 3A · Scheduled and in-progress states are tracked
                separately.
              </p>
            </div>
            <button className="btn btn-soft" onClick={() => setNav("directory")}>
              <Icon name="map" size={17} /> Open campus map
            </button>
          </div>
          <div className="role-list-grid">
            {studentSchedule.map((item) => (
              <article className="card workflow-card" key={item.id}>
                <div className="workflow-card-top">
                  <span
                    className={`state-chip ${item.state === "Verified in progress" ? "active" : "scheduled"}`}
                  >
                    {item.state}
                  </span>
                  <span className="meta-code">{item.time}</span>
                </div>
                <h3>{item.course}</h3>
                <p>
                  {item.room} · {item.building} · {item.instructor}
                </p>
                <div className="workflow-card-actions">
                  <span className="meta-note">Occurrence {item.id}</span>
                  <button className="btn btn-soft" onClick={() => locateBuilding(item.buildingId)}>
                    <Icon name="pin" size={15} /> Locate building
                  </button>
                </div>
              </article>
            ))}
          </div>
        </>
      )}

      {nav === "reservations" && (
        <>
          <div className="page-heading">
            <div>
              <h1>Room requests</h1>
              <p>
                Student requests are queued at P4 priority and reviewed against confirmed classes.
              </p>
            </div>
            <button className="btn btn-primary" onClick={() => setModal(true)}>
              <Icon name="plus" size={18} /> New request
            </button>
          </div>
          <div className="role-list-grid">
            {requests.map((req) => (
              <article
                className={`card workflow-card ${withdrawingIds[req.id] ? "is-exiting" : ""}`}
                key={req.id}
              >
                <div className="workflow-card-top">
                  <span
                    className={`state-chip ${
                      req.status.includes("verified") || req.status.includes("Ready")
                        ? "active"
                        : req.status.includes("restricted")
                          ? "danger"
                          : "pending"
                    }`}
                  >
                    {req.status}
                  </span>
                  <span className="meta-code">{req.priority}</span>
                </div>
                <h3>{req.room}</h3>
                <p>
                  {req.course} · {req.time} · {req.purpose}
                </p>
                <div className="workflow-card-actions">
                  <span className="meta-note">Reference {req.id}</span>
                  <button
                    className="btn btn-ghost"
                    disabled={Boolean(withdrawingIds[req.id])}
                    onClick={() => {
                      setWithdrawingIds((prev) => ({ ...prev, [req.id]: true }));
                      window.setTimeout(() => {
                        onWithdrawRequest(req.id);
                        setWithdrawingIds((prev) => {
                          const next = { ...prev };
                          delete next[req.id];
                          return next;
                        });
                        showToast(`Withdrew request ${req.id}`);
                      }, 480);
                    }}
                  >
                    {withdrawingIds[req.id] ? "Withdrawing..." : "Withdraw"}
                  </button>
                </div>
              </article>
            ))}
          </div>
        </>
      )}

      <ReservationModal
        open={modal}
        priorityLabel="P4 · Student Request"
        restrictedRooms={restrictedRooms}
        onClose={() => setModal(false)}
        onSubmit={(room, time, course, purpose) => {
          const err = onSubmitRequest(room, time, course, purpose);
          if (err) return err;
          setModal(false);
          showToast("Room request submitted and sent to Campus Security");
          return null;
        }}
      />
      {toast && (
        <div className="toast" role="status">
          <span>
            <Icon name="check" size={17} />
          </span>
          <div>
            <b>{toast}</b>
          </div>
        </div>
      )}
    </AppShell>
  );
}

type ClassOccurrence = {
  id: string;
  course: string;
  section: string;
  room: string;
  building: string;
  buildingId: CampusBuilding["id"];
  window: string;
  state: "Scheduled" | "Verified in progress" | "Awaiting turnover" | "Release proposed";
  guardVacancy: string;
  note: string;
};

function InstructorDashboard({
  go,
  dark,
  toggleTheme,
  classes,
  onClassAction,
  bookings,
  onSubmitAcademicBooking,
  notifications,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  restrictedRooms,
}: {
  go: (s: Screen) => void;
  dark: boolean;
  toggleTheme: () => void;
  classes: ClassOccurrence[];
  onClassAction: (
    classId: string,
    action: "confirm" | "turnover" | "release",
    fallbackRoomName?: string,
  ) => void;
  bookings: InstructorAcademicBooking[];
  onSubmitAcademicBooking: (
    room: string,
    time: string,
    course: string,
    purpose: string,
  ) => string | null;
  notifications: SecurityNotification[];
  onMarkNotificationRead: (id: string) => void;
  onMarkAllNotificationsRead: () => void;
  restrictedRooms: Record<string, string>;
}) {
  const isMobile = useIsMobile();
  const [nav, setNav] = useState("classes");
  const [view, setView] = useState<"map" | "list">("map");
  const effectiveView = isMobile ? "list" : view;
  const [listQuery, setListQuery] = useState("");
  const [listBuilding, setListBuilding] = useState("All buildings");
  const [focusBuilding, setFocusBuilding] = useState<CampusBuilding["id"] | null>(null);
  const [mapKey, setMapKey] = useState(0);
  const [modal, setModal] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [minimizedClasses, setMinimizedClasses] = useState<Record<string, boolean>>({});
  const directoryRef = useRef<HTMLElement>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 3500);
  };

  const triggerClassAction = (
    id: string,
    action: "confirm" | "turnover" | "release",
    msg: string,
    fallbackRoomName?: string,
  ) => {
    onClassAction(id, action, fallbackRoomName);
    if (id) {
      setMinimizedClasses((prev) => ({ ...prev, [id]: true }));
    }
    showToast(msg);
  };

  const locateBuilding = (buildingId: CampusBuilding["id"]) => {
    setFocusBuilding(buildingId);
    setMapKey((k) => k + 1);
    if (isMobile) {
      const buildingNameMap: Record<CampusBuilding["id"], string> = {
        nab: "New Academic Building",
        bautista: "Bautista Building",
        ic: "Belmonte Hall",
        admin: "Administration Building",
      };
      setListBuilding(buildingNameMap[buildingId]);
      setView("list");
    } else {
      setView("map");
    }
    if (nav === "classes") {
      window.setTimeout(() => {
        directoryRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 60);
    } else {
      setNav("directory");
    }
  };

  const filteredInstructorRooms = useMemo(
    () =>
      roomData
        .map((r) =>
          restrictedRooms[r.room]
            ? { ...r, status: "Restricted", until: restrictedRooms[r.room] }
            : r,
        )
        .filter((r) => {
          const matchesQuery =
            !listQuery.trim() ||
            `${r.room} ${r.building} ${r.floor} ${r.type} ${r.status}`
              .toLowerCase()
              .includes(listQuery.trim().toLowerCase());
          const matchesBuilding = listBuilding === "All buildings" || r.building === listBuilding;
          return matchesQuery && matchesBuilding;
        }),
    [listQuery, listBuilding, restrictedRooms],
  );

  const instructorMapControls: InstructorMapControls = {
    assignedRooms: classes.map((c) => c.room),
    assignedRoomStates: Object.fromEntries(classes.map((c) => [c.room, c.state])),
    onConfirmSession: (roomName) => {
      const match = classes.find((c) => c.room === roomName);
      triggerClassAction(
        match?.id ?? "",
        "confirm",
        `Confirmed session start in ${roomName} · Security notified`,
        roomName,
      );
    },
    onRequestTurnover: (roomName) => {
      const match = classes.find((c) => c.room === roomName);
      triggerClassAction(
        match?.id ?? "",
        "turnover",
        `Guard turnover dispatched for ${roomName} · Synced to Security`,
        roomName,
      );
    },
    onProposeRelease: (roomName) => {
      const match = classes.find((c) => c.room === roomName);
      triggerClassAction(
        match?.id ?? "",
        "release",
        `Release proposed for ${roomName} · Sent to Security for vacancy check`,
        roomName,
      );
    },
    onRequestAcademicRoom: () => {
      setModal(true);
    },
  };

  const navItems: NavItem[] = [
    { id: "classes", icon: "calendar", label: "My classes", badge: classes.length },
    { id: "directory", icon: "map", label: "Room directory" },
    { id: "booking", icon: "plus", label: "Academic booking", badge: bookings.length },
  ];

  const instructorDirectorySection = (
    <section className="directory card instructor-directory-section" ref={directoryRef}>
      <div className="directory-head">
        <div>
          <h2>Campus directory</h2>
          <p className="sub-copy">
            {isMobile
              ? "Search classrooms and auditorium spaces or request a P2 academic booking."
              : "Explore QCU buildings, check assigned classrooms, or request a P2 academic space."}
          </p>
        </div>
        {!isMobile && (
          <div className="view-switch">
            <button className={view === "map" ? "active" : ""} onClick={() => setView("map")}>
              <Icon name="map" size={16} /> Map
            </button>
            <button className={view === "list" ? "active" : ""} onClick={() => setView("list")}>
              <Icon name="list" size={16} /> List
            </button>
          </div>
        )}
      </div>
      {effectiveView === "list" ? (
        <>
          <div className="filters">
            <label className="search-field">
              <Icon name="search" size={18} />
              <input
                value={listQuery}
                onChange={(e) => setListQuery(e.target.value)}
                placeholder="Search classroom, auditorium, or building..."
              />
            </label>
            <select
              aria-label="Building"
              value={listBuilding}
              onChange={(e) => setListBuilding(e.target.value)}
            >
              <option>All buildings</option>
              <option>New Academic Building</option>
              <option>Bautista Building</option>
              <option>Belmonte Hall</option>
              <option>Administration Building</option>
            </select>
          </div>
          <div className="room-table">
            <div className="table-row table-head">
              <span>Room</span>
              <span>Location</span>
              <span>Type / Capacity</span>
              <span>Status</span>
              <span />
            </div>
            {filteredInstructorRooms.length === 0 && (
              <div className="table-empty-state">
                No classrooms match your current search or filter.
              </div>
            )}
            {filteredInstructorRooms.map((room) => (
              <div className="table-row" key={room.room}>
                <span className="room-name">
                  <Icon name="door" size={18} />
                  <b>{room.room}</b>
                </span>
                <span>
                  <b>{room.building}</b>
                  <small>{room.floor}</small>
                </span>
                <span>
                  <b>{room.type}</b>
                  <small>{room.capacity} seats</small>
                </span>
                <span>
                  <StatusPill status={room.status} />
                  <small>{room.until}</small>
                </span>
                <span>
                  <button className="reserve-link" onClick={() => setModal(true)}>
                    Reserve <Icon name="arrow" size={14} />
                  </button>
                </span>
              </div>
            ))}
          </div>
        </>
      ) : (
        <IsometricCampusMap
          key={mapKey}
          role="instructor"
          initialBuildingId={focusBuilding}
          instructorControls={instructorMapControls}
          restrictedRooms={restrictedRooms}
          onListView={() => setView("list")}
          onReserve={() => setModal(true)}
        />
      )}
    </section>
  );

  return (
    <AppShell
      role="instructor"
      activeNav={nav}
      onNav={setNav}
      navItems={navItems}
      go={go}
      dark={dark}
      toggleTheme={toggleTheme}
      notifications={notifications}
      notificationTitle="Security & campus alerts"
      notificationActionLabel="Open my classes"
      onMarkNotificationRead={onMarkNotificationRead}
      onMarkAllNotificationsRead={onMarkAllNotificationsRead}
      onOpenNotificationQueue={(item) => {
        setNav("classes");
        const matchedClass = classes.find((c) => c.room === item.room);
        if (matchedClass) {
          setMinimizedClasses((prev) => ({ ...prev, [matchedClass.id]: false }));
        }
        window.scrollTo({ top: 0, behavior: "smooth" });
      }}
    >
      {nav === "classes" && (
        <>
          <div className="page-heading">
            <div>
              <h1>Assigned classes</h1>
              <p>
                Prof. Elena Santos · {INSTRUCTOR_DEPARTMENT} · Official protected occurrences
                (Asia/Manila)
              </p>
            </div>
            <div className="heading-actions">
              <GuidelinesButton role="instructor" />
              <button className="btn btn-primary" onClick={() => setModal(true)}>
                <Icon name="plus" size={18} /> Request academic room
              </button>
            </div>
          </div>

          <div className="role-list-grid">
            {classes.map((cls) => {
              const isMinimized = Boolean(minimizedClasses[cls.id]) && cls.state !== "Scheduled";
              const actionTakenLabel =
                cls.state === "Verified in progress"
                  ? "Session confirmed"
                  : cls.state === "Awaiting turnover"
                    ? "Turnover requested"
                    : cls.state === "Release proposed"
                      ? "Release proposed"
                      : cls.state;
              return (
                <article
                  className={`card workflow-card class-workflow-card ${isMinimized ? "is-minimized" : ""}`}
                  key={cls.id}
                >
                  <div className="workflow-card-top">
                    <div className="class-top-badges">
                      <span
                        className={`state-chip state-chip-anim ${
                          cls.state === "Verified in progress"
                            ? "active"
                            : cls.state === "Awaiting turnover"
                              ? "warning"
                              : cls.state === "Release proposed"
                                ? "muted"
                                : "scheduled"
                        }`}
                      >
                        {actionTakenLabel}
                      </span>
                      {isMinimized && (
                        <span className="minimized-sync-note">
                          <Icon name="check" size={13} /> {cls.guardVacancy}
                        </span>
                      )}
                    </div>
                    <div className="class-top-right">
                      <span className="meta-code">
                        {cls.id} · {cls.window}
                      </span>
                      {cls.state !== "Scheduled" && (
                        <button
                          type="button"
                          className="card-collapse-toggle"
                          onClick={() =>
                            setMinimizedClasses((prev) => ({ ...prev, [cls.id]: !isMinimized }))
                          }
                          aria-expanded={!isMinimized}
                        >
                          {isMinimized ? "Expand" : "Minimize"}
                        </button>
                      )}
                    </div>
                  </div>
                  <h3>{cls.course}</h3>
                  <p>
                    {cls.room} · {cls.building} · {cls.section}
                  </p>
                  <div className={`card-collapsible ${isMinimized ? "collapsed" : ""}`}>
                    <div className="card-collapsible-inner">
                      <div className="workflow-meta-row">
                        <span>
                          <Icon name="check" size={14} /> {cls.guardVacancy}
                        </span>
                        <small>{cls.note}</small>
                      </div>
                      <div className="workflow-card-actions">
                        {cls.state !== "Verified in progress" && (
                          <ActionButton
                            className="btn btn-action-green"
                            icon="check"
                            motion="check"
                            onClick={() =>
                              triggerClassAction(
                                cls.id,
                                "confirm",
                                `Confirmed session start for ${cls.room} · Security notified`,
                              )
                            }
                          >
                            Confirm session
                          </ActionButton>
                        )}
                        {cls.state === "Scheduled" && (
                          <ActionButton
                            className="btn btn-action-gold"
                            icon="swap"
                            motion="swap"
                            onClick={() =>
                              triggerClassAction(
                                cls.id,
                                "turnover",
                                `Guard turnover dispatched for ${cls.room} · Synced to Security`,
                              )
                            }
                          >
                            Proceed to class
                          </ActionButton>
                        )}
                        {cls.state !== "Release proposed" && (
                          <ActionButton
                            className="btn btn-action-blue"
                            icon="release"
                            motion="door"
                            onClick={() =>
                              triggerClassAction(
                                cls.id,
                                "release",
                                `Release proposed for ${cls.id} · Sent to Security`,
                              )
                            }
                          >
                            Propose release
                          </ActionButton>
                        )}
                        <button
                          className="btn btn-ghost"
                          onClick={() => locateBuilding(cls.buildingId)}
                        >
                          <Icon name="map" size={15} /> Locate on map
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
          {instructorDirectorySection}
        </>
      )}

      {nav === "directory" && instructorDirectorySection}

      {nav === "booking" && (
        <>
          <div className="page-heading">
            <div>
              <h1>Academic room booking</h1>
              <p>
                {INSTRUCTOR_DEPARTMENT} · P2 Academic priority requests for make-up classes, exams,
                and consultations.
              </p>
            </div>
            <button className="btn btn-primary" onClick={() => setModal(true)}>
              <Icon name="plus" size={17} /> New P2 request
            </button>
          </div>
          <div className="role-list-grid">
            {bookings.map((b) => (
              <article className="card workflow-card" key={b.id}>
                <div className="workflow-card-top">
                  <span
                    className={`state-chip ${
                      b.status.includes("verified") || b.status.includes("Ready")
                        ? "active"
                        : b.status.includes("restricted")
                          ? "danger"
                          : "pending"
                    }`}
                  >
                    {b.status}
                  </span>
                  <span className="meta-code">{b.id}</span>
                </div>
                <h3>{b.room}</h3>
                <p>
                  {b.course} · {b.department} · {b.time} · {b.purpose}
                </p>
              </article>
            ))}
          </div>
        </>
      )}

      <ReservationModal
        open={modal}
        priorityLabel="P2 · Academic Priority"
        department={INSTRUCTOR_DEPARTMENT}
        restrictedRooms={restrictedRooms}
        onClose={() => setModal(false)}
        onSubmit={(room, time, course, purpose) => {
          const err = onSubmitAcademicBooking(room, time, course, purpose);
          if (err) return err;
          setModal(false);
          showToast("P2 academic room request sent to Campus Security");
          return null;
        }}
      />
      {toast && (
        <div className="toast" role="status">
          <span>
            <Icon name="check" size={17} />
          </span>
          <div>
            <b>{toast}</b>
          </div>
        </div>
      )}
    </AppShell>
  );
}

type GuardTask = {
  id: string;
  room: string;
  building: string;
  floor: string;
  category: "Arrival" | "Turnover" | "Release" | "Session" | "Room Request";
  taskType:
    | "15-min arrival follow-up"
    | "Turnover dispatch"
    | "Vacancy check"
    | "Session check-in"
    | "Student room request"
    | "Academic room request";
  requester?: string;
  course?: string;
  linkedRequestId?: string;
  linkedRole?: "student" | "instructor";
  linkedClassId?: string;
  detail: string;
  status:
    | "Pending verification"
    | "Confirmed vacant (<10m)"
    | "Confirmed occupied"
    | "Turnover completed"
    | "Check-in acknowledged"
    | "Safety restricted";
  completedAt?: string;
};

type AvatarStyle = {
  bg: string;
  shirt: string;
  skin: string;
  hair: string;
  glasses?: boolean;
  longHair?: boolean;
};

const AVATAR_STYLES: Record<string, AvatarStyle> = {
  "Prof. Lorna Cruz": {
    bg: "#ede9fe",
    shirt: "#690c27",
    skin: "#f1c29b",
    hair: "#231b2e",
    glasses: true,
    longHair: true,
  },
  "Prof. Ramon Reyes": {
    bg: "#dbeafe",
    shirt: "#1e3a8a",
    skin: "#e0ac84",
    hair: "#1f2430",
    glasses: true,
  },
  "Prof. Arnel Villanueva": {
    bg: "#fef3c7",
    shirt: "#b8861c",
    skin: "#d9a074",
    hair: "#1c1917",
  },
  "Prof. Elena Santos": {
    bg: "#fce7f3",
    shirt: "#2c1748",
    skin: "#f3c7a2",
    hair: "#2d1e2f",
    longHair: true,
  },
  "Juan Dela Cruz": {
    bg: "#dcfce7",
    shirt: "#15803d",
    skin: "#e5b28a",
    hair: "#18181b",
  },
};

function ProfessorAvatar2D({ name, photo }: { name: string; photo?: string | null }) {
  if (photo) {
    return (
      <span className="prof-avatar-2d has-photo">
        <img draggable={false} src={photo} alt={name} />
      </span>
    );
  }
  const matchKey = Object.keys(AVATAR_STYLES).find((k) => name.includes(k)) ?? "Prof. Elena Santos";
  const st = AVATAR_STYLES[matchKey];
  return (
    <span className="prof-avatar-2d" aria-hidden="true">
      <svg viewBox="0 0 64 64" width="46" height="46">
        <circle cx="32" cy="32" r="32" fill={st.bg} />
        <path d="M12 62c2-13 10-20 20-20s18 7 20 20" fill={st.shirt} />
        <g className="avatar-head-bob">
          {st.longHair && <ellipse cx="32" cy="30" rx="16" ry="18" fill={st.hair} />}
          <rect x="27" y="36" width="10" height="8" rx="4" fill={st.skin} />
          <circle cx="32" cy="27" r="12.5" fill={st.skin} />
          <path
            d={
              st.longHair
                ? "M19 26c0-9 6-14 13-14s13 5 13 14c-3-4-7-6-13-6s-10 2-13 6Z"
                : "M20 24c1-8 6-12 12-12s11 4 12 12c-3-3-7-4-12-4s-9 1-12 4Z"
            }
            fill={st.hair}
          />
          <g className="avatar-eyes">
            <circle cx="27.5" cy="27.5" r="1.7" fill="#18181b" />
            <circle cx="36.5" cy="27.5" r="1.7" fill="#18181b" />
          </g>
          {st.glasses && (
            <g stroke="#1e293b" strokeWidth="1.4" fill="none">
              <rect x="23.5" y="24.5" width="7.5" height="5.5" rx="2" />
              <rect x="33" y="24.5" width="7.5" height="5.5" rx="2" />
              <path d="M31 27.2h2" />
            </g>
          )}
          <path
            d="M28.5 33.5q3.5 2.6 7 0"
            stroke="#7c2d12"
            strokeWidth="1.6"
            strokeLinecap="round"
            fill="none"
          />
        </g>
      </svg>
    </span>
  );
}

function SecurityDashboard({
  go,
  dark,
  toggleTheme,
  tasks,
  onUpdateTask,
  notifications,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  restrictedRooms,
}: {
  go: (s: Screen) => void;
  dark: boolean;
  toggleTheme: () => void;
  tasks: GuardTask[];
  onUpdateTask: (id: string, status: GuardTask["status"], reason?: string) => void;
  notifications: SecurityNotification[];
  onMarkNotificationRead: (id: string) => void;
  onMarkAllNotificationsRead: () => void;
  restrictedRooms: Record<string, string>;
}) {
  const isMobile = useIsMobile();
  const liveInstructorProfile = useRoleProfile("instructor");
  const liveStudentProfile = useRoleProfile("student");
  const [nav, setNav] = useState("queue");
  const [patrolQuery, setPatrolQuery] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  const [completingTasks, setCompletingTasks] = useState<
    Record<string, { label: string; phase: "confirming" | "minimizing" }>
  >({});
  const [flagTarget, setFlagTarget] = useState<GuardTask | null>(null);
  const [flagReason, setFlagReason] = useState<string>("");
  const [flagCustomReason, setFlagCustomReason] = useState("");
  const [handovers, setHandovers] = useState([
    {
      id: "REL-304",
      from: "LAB 204 · Bautista 2F",
      to: "IL402A · New Academic 4F",
      reason: "Air-conditioning unit fault",
      occurrence: "OCC-2045 · Networking 1",
      completed: false,
    },
  ]);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 3500);
  };

  const pendingTasks = tasks.filter((t) => t.status === "Pending verification");
  const recentActions = tasks.filter((t) => t.status !== "Pending verification");
  const pendingCount = pendingTasks.length;

  const updateTask = (id: string, status: GuardTask["status"], msg: string, reason?: string) => {
    if (completingTasks[id]) return;
    setCompletingTasks((prev) => ({
      ...prev,
      [id]: { label: reason ? `${status} · ${reason}` : status, phase: "confirming" },
    }));
    showToast(msg);
    window.setTimeout(() => {
      setCompletingTasks((prev) =>
        prev[id] ? { ...prev, [id]: { ...prev[id], phase: "minimizing" } } : prev,
      );
    }, 680);
    window.setTimeout(() => {
      onUpdateTask(id, status, reason);
      setCompletingTasks((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }, 1240);
  };

  const navItems: NavItem[] = [
    { id: "queue", icon: "check", label: "Verification queue", badge: pendingCount },
    { id: "patrol", icon: "map", label: "Room directory" },
    { id: "relocations", icon: "swap", label: "Relocations & restrictions" },
  ];

  return (
    <AppShell
      role="security"
      activeNav={nav}
      onNav={setNav}
      navItems={navItems}
      go={go}
      dark={dark}
      toggleTheme={toggleTheme}
      notifications={notifications}
      notificationTitle="Security alerts"
      notificationActionLabel="Open in queue"
      onMarkNotificationRead={onMarkNotificationRead}
      onMarkAllNotificationsRead={onMarkAllNotificationsRead}
      onOpenNotificationQueue={() => {
        setNav("queue");
        window.scrollTo({ top: 0, behavior: "smooth" });
      }}
    >
      {nav === "queue" && (
        <>
          <div className="page-heading">
            <div>
              <h1>Security verification</h1>
              <p>Officer Marco Villanueva · Assigned scope: New Academic & Bautista Buildings</p>
            </div>
            <div className="heading-actions">
              <GuidelinesButton role="security" />
            </div>
          </div>

          {pendingTasks.length === 0 ? (
            <div className="card security-empty-card">
              <Icon name="check" size={22} />
              <div>
                <h3>No pending verifications</h3>
                <p>
                  All active requests are completed. New instructor or student actions will appear
                  here automatically.
                </p>
              </div>
            </div>
          ) : (
            <div className="security-tile-grid">
              {pendingTasks.map((task) => {
                const completion = completingTasks[task.id];
                return (
                  <article
                    className={`card security-tile ${completion ? `is-${completion.phase}` : ""}`}
                    key={task.id}
                  >
                    <div className="security-tile-top">
                      <span
                        className={`security-cat-badge cat-${task.category.toLowerCase().replace(/\s+/g, "-")}`}
                      >
                        {task.category}
                      </span>
                      <span className="meta-code">{task.id}</span>
                    </div>
                    <h3>{task.room}</h3>
                    <span className="security-tile-loc">
                      {task.building} · {task.floor}
                    </span>
                    {completion ? (
                      <div className="security-tile-completed-banner" role="status">
                        <Icon name="check" size={18} />
                        <div>
                          <b>{completion.label}</b>
                          <small>Moving to Recent actions...</small>
                        </div>
                      </div>
                    ) : (
                      <>
                        {(task.requester || task.course) &&
                          (() => {
                            const isLiveInstructor =
                              task.linkedRole === "instructor" ||
                              task.requester?.includes("Prof. Elena Santos");
                            const isLiveStudent =
                              task.linkedRole === "student" ||
                              task.requester?.includes("Juan Dela Cruz");
                            const rawParts = (task.requester ?? "").split("·").map((s) => s.trim());
                            const displayName = isLiveInstructor
                              ? liveInstructorProfile.name
                              : isLiveStudent
                                ? liveStudentProfile.name
                                : rawParts[0] || "Faculty Member";
                            const displayDept = isLiveInstructor
                              ? liveInstructorProfile.subtitle
                              : isLiveStudent
                                ? `${liveStudentProfile.subtitle} · Student`
                                : rawParts[1] || INSTRUCTOR_DEPARTMENT;
                            const displayPhoto = isLiveInstructor
                              ? liveInstructorProfile.photo
                              : isLiveStudent
                                ? liveStudentProfile.photo
                                : null;
                            return (
                              <div className="security-prof-box">
                                <div className="security-prof-trigger">
                                  <ProfessorAvatar2D name={displayName} photo={displayPhoto} />
                                  <div className="security-prof-pills">
                                    <span className="prof-pill prof-name-pill">{displayName}</span>
                                    <div className="prof-sub-pills">
                                      <span className="prof-pill prof-dept-pill">
                                        {displayDept}
                                      </span>
                                      {task.course && (
                                        <span className="prof-pill prof-subject-pill">
                                          {task.course}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              </div>
                            );
                          })()}
                        <p>{task.detail}</p>
                        <div className="security-tile-actions">
                          {task.category === "Session" ? (
                            <ActionButton
                              className="btn btn-action-green"
                              icon="check"
                              motion="check"
                              onClick={() =>
                                updateTask(
                                  task.id,
                                  "Check-in acknowledged",
                                  `Acknowledged session check-in for ${task.room}`,
                                )
                              }
                            >
                              Acknowledge
                            </ActionButton>
                          ) : (
                            <>
                              <ActionButton
                                className="btn btn-action-green"
                                icon="check"
                                motion="check"
                                onClick={() =>
                                  updateTask(
                                    task.id,
                                    "Confirmed vacant (<10m)",
                                    `${task.room} confirmed vacant · valid for 10 min`,
                                  )
                                }
                              >
                                Confirm vacant
                              </ActionButton>
                              <ActionButton
                                className={
                                  task.taskType === "Turnover dispatch"
                                    ? "btn btn-action-gold"
                                    : "btn btn-soft"
                                }
                                icon={task.taskType === "Turnover dispatch" ? "swap" : "building"}
                                motion={task.taskType === "Turnover dispatch" ? "swap" : "door"}
                                onClick={() =>
                                  updateTask(
                                    task.id,
                                    task.taskType === "Turnover dispatch"
                                      ? "Turnover completed"
                                      : "Confirmed occupied",
                                    task.taskType === "Turnover dispatch"
                                      ? `${task.room} turnover verified · 10-min window started`
                                      : `${task.room} confirmed occupied`,
                                  )
                                }
                              >
                                {task.taskType === "Turnover dispatch"
                                  ? "Complete turnover"
                                  : "Confirm occupied"}
                              </ActionButton>
                            </>
                          )}
                          <ActionButton
                            className="btn btn-action-red"
                            icon="warning"
                            motion="flag"
                            onClick={() => {
                              setFlagReason("");
                              setFlagCustomReason("");
                              setFlagTarget(task);
                            }}
                          >
                            Flag
                          </ActionButton>
                        </div>
                      </>
                    )}
                  </article>
                );
              })}
            </div>
          )}

          <section className="card security-recent-card">
            <div className="security-recent-head">
              <div>
                <h2>Recent actions</h2>
                <p className="sub-copy">Completed verifications and logged guard responses.</p>
              </div>
              <span className="meta-code">{recentActions.length} logged</span>
            </div>
            {recentActions.length === 0 ? (
              <div className="security-recent-empty">
                No completed actions yet. Verified requests will move here once acted on.
              </div>
            ) : (
              <div className="security-recent-list">
                {recentActions.map((item) => (
                  <div className="security-recent-row" key={item.id}>
                    <div className="security-recent-main">
                      <div className="security-recent-tags">
                        <span
                          className={`security-cat-badge cat-${item.category.toLowerCase().replace(/\s+/g, "-")}`}
                        >
                          {item.category}
                        </span>
                        <b>
                          {item.room} · {item.building}
                        </b>
                      </div>
                      <small>
                        {item.course ? `${item.course} · ` : ""}
                        {item.requester ?? item.taskType}
                      </small>
                    </div>
                    <div className="security-recent-status">
                      <span
                        className={`state-chip ${
                          item.status === "Safety restricted" ? "danger" : "active"
                        }`}
                      >
                        {item.status}
                      </span>
                      <small>{item.completedAt ?? "Just now"}</small>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {nav === "patrol" && (
        <section className="directory card">
          <div className="directory-head">
            <div>
              <h2>Room directory</h2>
              <p className="sub-copy">
                {isMobile
                  ? "Search classrooms and auditorium spaces across QCU buildings."
                  : "Inspect floors and verify physical room status across campus."}
              </p>
            </div>
          </div>
          {isMobile ? (
            <>
              <div className="filters">
                <label className="search-field">
                  <Icon name="search" size={18} />
                  <input
                    value={patrolQuery}
                    onChange={(e) => setPatrolQuery(e.target.value)}
                    placeholder="Search classroom or building..."
                  />
                </label>
              </div>
              <div className="room-table">
                <div className="table-row table-head">
                  <span>Room</span>
                  <span>Location</span>
                  <span>Type / Capacity</span>
                  <span>Status</span>
                  <span />
                </div>
                {roomData
                  .filter((r) =>
                    `${r.room} ${r.building} ${r.type}`
                      .toLowerCase()
                      .includes(patrolQuery.trim().toLowerCase()),
                  )
                  .map((room) => (
                    <div className="table-row" key={room.room}>
                      <span className="room-name">
                        <Icon name="door" size={18} />
                        <b>{room.room}</b>
                      </span>
                      <span>
                        <b>{room.building}</b>
                        <small>{room.floor}</small>
                      </span>
                      <span>
                        <b>{room.type}</b>
                        <small>{room.capacity} seats</small>
                      </span>
                      <span>
                        <StatusPill status={room.status} />
                        <small>{room.until}</small>
                      </span>
                      <span>
                        <button className="reserve-link" onClick={() => setNav("queue")}>
                          Queue <Icon name="arrow" size={14} />
                        </button>
                      </span>
                    </div>
                  ))}
              </div>
            </>
          ) : (
            <IsometricCampusMap
              restrictedRooms={restrictedRooms}
              onListView={() => setNav("queue")}
              onReserve={() =>
                showToast("Select a verification task in the queue to log room state")
              }
            />
          )}
        </section>
      )}

      {nav === "relocations" && (
        <>
          <div className="page-heading">
            <div>
              <h1>Emergency handovers & restrictions</h1>
              <p>Guard-verified atomic handovers between source and destination rooms.</p>
            </div>
          </div>
          <div className="role-list-grid">
            {handovers.map((item) => (
              <article className="card workflow-card" key={item.id}>
                <div className="workflow-card-top">
                  <span className={`state-chip ${item.completed ? "active" : "warning"}`}>
                    {item.completed ? "Handover verified" : "Awaiting guard handover"}
                  </span>
                  <span className="meta-code">{item.id}</span>
                </div>
                <h3>{item.occurrence}</h3>
                <p>
                  Move from <b>{item.from}</b> to <b>{item.to}</b> · Reason: {item.reason}
                </p>
                <div className="workflow-card-actions">
                  <span className="meta-note">Occurrence ID stays single-counted</span>
                  {!item.completed && (
                    <ActionButton
                      className="btn btn-action-gold"
                      icon="swap"
                      motion="swap"
                      onClick={() => {
                        setHandovers((prev) =>
                          prev.map((h) => (h.id === item.id ? { ...h, completed: true } : h)),
                        );
                        showToast(`Atomic handover confirmed for ${item.id}`);
                      }}
                    >
                      Confirm handover
                    </ActionButton>
                  )}
                </div>
              </article>
            ))}
          </div>
        </>
      )}

      {toast && (
        <div className="toast" role="status">
          <span>
            <Icon name="check" size={17} />
          </span>
          <div>
            <b>{toast}</b>
          </div>
        </div>
      )}

      {flagTarget && (
        <div className="modal-backdrop" onMouseDown={() => setFlagTarget(null)}>
          <form
            className="booking-modal flag-modal"
            onSubmit={(e) => {
              e.preventDefault();
              const resolvedReason = flagReason === "Other" ? flagCustomReason.trim() : flagReason;
              if (!resolvedReason) return;
              const task = flagTarget;
              setFlagTarget(null);
              updateTask(
                task.id,
                "Safety restricted",
                `${task.room} flagged (${resolvedReason}) · synced across campus`,
                resolvedReason,
              );
            }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="modal-close"
              onClick={() => setFlagTarget(null)}
              aria-label="Close flag dialog"
            >
              <Icon name="close" />
            </button>
            <h2>Flag {flagTarget.room}</h2>
            <p>
              {flagTarget.building} · {flagTarget.floor}
            </p>
            <label>
              Reason
              <select value={flagReason} onChange={(e) => setFlagReason(e.target.value)} required>
                <option value="" disabled>
                  Select a Reason
                </option>
                {FLAG_REASONS.map((reason) => (
                  <option key={reason} value={reason}>
                    {reason}
                  </option>
                ))}
              </select>
            </label>
            {flagReason === "Other" && (
              <label className="flag-other-input">
                Specify reason
                <input
                  type="text"
                  value={flagCustomReason}
                  onChange={(e) => setFlagCustomReason(e.target.value)}
                  placeholder="Enter specific maintenance or safety issue..."
                  required
                  autoFocus
                />
              </label>
            )}
            <button
              type="submit"
              className="btn btn-action-red modal-submit"
              disabled={!flagReason || (flagReason === "Other" && !flagCustomReason.trim())}
            >
              <Icon name="warning" size={15} /> Confirm flag
            </button>
          </form>
        </div>
      )}
    </AppShell>
  );
}

function AdminDashboard({
  go,
  dark,
  toggleTheme,
  priorityQueue,
  onUpdatePriorityQueue,
  onSendCampusNotice,
  restrictions,
  onClearRestriction,
  onConfirmRelocation,
  restrictedRooms,
}: {
  go: (s: Screen) => void;
  dark: boolean;
  toggleTheme: () => void;
  priorityQueue: PriorityQueueItem[];
  onUpdatePriorityQueue: (id: string, status: string) => void;
  onSendCampusNotice: (payload: CampusNoticePayload) => string;
  restrictions: SafetyRestriction[];
  onClearRestriction: (id: string) => void;
  onConfirmRelocation: (fromRoom: string, toRoom: string) => void;
  restrictedRooms: Record<string, string>;
}) {
  const isMobile = useIsMobile();
  const [nav, setNav] = useState("operations");
  const [adminRoomQuery, setAdminRoomQuery] = useState("");
  const [broadcast, setBroadcast] = useState(false);
  const [noticeGroup, setNoticeGroup] = useState<NoticeRecipientGroup>("All Security");
  const [departmentScope, setDepartmentScope] = useState<"all" | "selected">("all");
  const [selectedDepartments, setSelectedDepartments] = useState<string[]>([INSTRUCTOR_DEPARTMENT]);
  const [studentDepartment, setStudentDepartment] = useState<string>(INSTRUCTOR_DEPARTMENT);
  const [sectionScope, setSectionScope] = useState<"all" | "selected">("all");
  const [selectedSections, setSelectedSections] = useState<string[]>([STUDENT_SECTION]);
  const [noticeMessage, setNoticeMessage] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  const [chartView, setChartView] = useState<"bar" | "pie">("bar");
  const [showProcessed, setShowProcessed] = useState(false);
  const [resolvingRows, setResolvingRows] = useState<
    Record<string, { nextStatus: "Approved" | "Held"; phase: "confirming" | "closing" }>
  >({});
  const queueRef = useRef<HTMLElement>(null);

  const toggleItem = (list: string[], value: string, setter: (next: string[]) => void) => {
    setter(list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);
  };

  const canSendNotice =
    Boolean(noticeMessage.trim()) &&
    !(
      noticeGroup === "All Instructors" &&
      departmentScope === "selected" &&
      selectedDepartments.length === 0
    ) &&
    !(
      noticeGroup === "Affected Student Sections" &&
      sectionScope === "selected" &&
      selectedSections.length === 0
    );
  const [fromRoom, setFromRoom] = useState("");
  const [toRoom, setToRoom] = useState("");
  const [clearingIds, setClearingIds] = useState<Record<string, "confirming" | "closing">>({});
  const [relocationDone, setRelocationDone] = useState<string | null>(null);

  const activeRestrictionList = restrictions.filter((r) => r.active);
  const clearedRestrictionList = restrictions.filter((r) => !r.active);

  const relocationSourceOptions = useMemo(() => {
    const fromRestricted = activeRestrictionList.map((r) => ({
      value: r.room,
      roomCode: r.roomCode,
      status: "Restricted",
      title: r.reason,
      meta: `Restriction ${r.id}`,
    }));
    const restrictedCodes = new Set(activeRestrictionList.map((r) => r.roomCode));
    const fromOccupied = roomData
      .filter((r) => r.status === "Occupied" && !restrictedCodes.has(r.room))
      .map((r) => ({
        value: `${r.room} · ${r.building} (${r.floor})`,
        roomCode: r.room,
        status: "Occupied",
        title: `${r.type} · ${r.capacity} seats`,
        meta: r.until,
      }));
    return [...fromRestricted, ...fromOccupied];
  }, [activeRestrictionList]);

  const relocationTargetOptions = useMemo(
    () =>
      roomData
        .filter((r) => r.status === "Available" && !restrictedRooms[r.room])
        .map((r) => ({
          value: `${r.room} · ${r.building} (${r.floor})`,
          roomCode: r.room,
          type: r.type,
          capacity: r.capacity,
          until: r.until,
        }))
        .filter((opt) => opt.value !== fromRoom),
    [restrictedRooms, fromRoom],
  );

  const selectedSource = relocationSourceOptions.find((opt) => opt.value === fromRoom) ?? null;
  const selectedTarget = relocationTargetOptions.find((opt) => opt.value === toRoom) ?? null;

  const handleAnimatedClearRestriction = (rst: SafetyRestriction) => {
    if (clearingIds[rst.id]) return;
    setClearingIds((prev) => ({ ...prev, [rst.id]: "confirming" }));
    showToast(`Cleared restriction on ${rst.roomCode} · Room reopened across campus`);
    window.setTimeout(() => {
      setClearingIds((prev) => (prev[rst.id] ? { ...prev, [rst.id]: "closing" } : prev));
    }, 520);
    window.setTimeout(() => {
      onClearRestriction(rst.id);
      setClearingIds((prev) => {
        const next = { ...prev };
        delete next[rst.id];
        return next;
      });
    }, 1000);
  };

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 3500);
  };

  const pendingRows = priorityQueue.filter((r) => r.status === "Pending");
  const processedRows = priorityQueue.filter((r) => r.status !== "Pending");
  const pendingReqs = pendingRows.length;
  const approvedCount = priorityQueue.filter((r) => r.status === "Approved").length;
  const heldCount = priorityQueue.filter((r) => r.status === "Held").length;
  const totalReqs = Math.max(1, priorityQueue.length);
  const activeRestrictions = restrictions.filter((r) => r.active).length;

  const priorityBuckets = [
    {
      key: "P1",
      label: "P1 Emergency",
      count: priorityQueue.filter((r) => r.priority.startsWith("P1")).length,
      color: "#dc2626",
    },
    {
      key: "P2",
      label: "P2 Academic",
      count: priorityQueue.filter((r) => r.priority.startsWith("P2")).length,
      color: "#690c27",
    },
    {
      key: "P3",
      label: "P3 Administration",
      count: priorityQueue.filter((r) => r.priority.startsWith("P3")).length,
      color: "#2563eb",
    },
    {
      key: "P4",
      label: "P4 Student",
      count: priorityQueue.filter((r) => r.priority.startsWith("P4")).length,
      color: "#0f766e",
    },
  ];

  const statusBuckets = [
    { key: "Pending", label: "Pending", count: pendingReqs, color: "#c9972c" },
    { key: "Approved", label: "Approved", count: approvedCount, color: "#15803d" },
    { key: "Held", label: "Held", count: heldCount, color: "#64748b" },
  ];

  const handleQueueDecision = (row: PriorityQueueItem, nextStatus: "Approved" | "Held") => {
    if (resolvingRows[row.id]) return;
    setResolvingRows((prev) => ({ ...prev, [row.id]: { nextStatus, phase: "confirming" } }));
    showToast(
      nextStatus === "Approved" ? `Approved ${row.id} for ${row.room}` : `Placed ${row.id} on hold`,
    );
    window.setTimeout(() => {
      setResolvingRows((prev) =>
        prev[row.id] ? { ...prev, [row.id]: { ...prev[row.id], phase: "closing" } } : prev,
      );
    }, 520);
    window.setTimeout(() => {
      onUpdatePriorityQueue(row.id, nextStatus);
      setResolvingRows((prev) => {
        const next = { ...prev };
        delete next[row.id];
        return next;
      });
    }, 1020);
  };

  const renderDonut = (
    items: { key: string; label: string; count: number; color: string }[],
    centerValue: number,
    centerLabel: string,
  ) => {
    const sum = items.reduce((acc, item) => acc + item.count, 0);
    const r = 46;
    const circ = 2 * Math.PI * r;
    let offset = 0;
    return (
      <div className="admin-donut-wrap">
        <svg className="admin-donut-svg" viewBox="0 0 120 120" aria-hidden="true">
          <circle className="admin-donut-track" cx="60" cy="60" r={r} />
          {sum > 0 &&
            items.map((item) => {
              if (item.count === 0) return null;
              const seg = (item.count / sum) * circ;
              const dashOffset = -offset;
              offset += seg;
              return (
                <circle
                  key={item.key}
                  className="admin-donut-seg"
                  cx="60"
                  cy="60"
                  r={r}
                  stroke={item.color}
                  strokeDasharray={`${seg} ${circ}`}
                  strokeDashoffset={dashOffset}
                />
              );
            })}
        </svg>
        <div className="admin-donut-center">
          <b key={centerValue} className="metric-val-pop">
            {centerValue}
          </b>
          <small>{centerLabel}</small>
        </div>
      </div>
    );
  };

  const navItems: NavItem[] = [
    { id: "operations", icon: "grid", label: "Operations", badge: pendingReqs },
    { id: "relocation", icon: "swap", label: "Relocation & clearance", badge: activeRestrictions },
    { id: "governance", icon: "people", label: "Timetable & accounts" },
    { id: "map", icon: "map", label: "Campus map" },
  ];

  return (
    <AppShell
      role="admin"
      activeNav={nav}
      onNav={setNav}
      navItems={navItems}
      go={go}
      dark={dark}
      toggleTheme={toggleTheme}
    >
      {nav === "operations" && (
        <>
          <div className="page-heading admin-heading">
            <div>
              <h1>Campus operations</h1>
              <p>Maria Alonzo · QCU San Bartolome (Asia/Manila authoritative workflow)</p>
            </div>
            <button className="btn btn-primary" onClick={() => setBroadcast(true)}>
              <Icon name="bell" size={17} /> Send notice
            </button>
          </div>

          <div className="metrics admin-kpi-grid">
            {[
              {
                icon: "door" as IconName,
                value: "60",
                label: "Pilot spaces",
                note: "NAB & Bautista directory",
                tone: "navy",
                onClick: () => setNav("map"),
              },
              {
                icon: "calendar" as IconName,
                value: `${approvedCount} / ${heldCount}`,
                label: "Approved / Held",
                note: "Live reservation decisions",
                tone: "burgundy",
                onClick: () => {
                  setShowProcessed(true);
                  queueRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                },
              },
              {
                icon: "check" as IconName,
                value: String(pendingReqs),
                label: "Priority requests",
                note: "Pending P1 to P4 review",
                tone: "amber",
                onClick: () =>
                  queueRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
              },
              {
                icon: "warning" as IconName,
                value: String(activeRestrictions),
                label: "Safety restrictions",
                note: "Require admin clearance",
                tone: "red",
                onClick: () => setNav("relocation"),
              },
            ].map((metric) => (
              <button
                type="button"
                className="metric-card admin-kpi-card"
                key={metric.label}
                onClick={metric.onClick}
              >
                <div className={`metric-icon ${metric.tone}`}>
                  <Icon name={metric.icon} size={22} />
                </div>
                <div className="admin-kpi-body">
                  <b key={metric.value} className="metric-val-pop">
                    {metric.value}
                  </b>
                  <span>{metric.label}</span>
                  <small>{metric.note}</small>
                </div>
              </button>
            ))}
          </div>

          <section className="card admin-analytics-card">
            <div className="panel-head admin-analytics-head">
              <div>
                <h2>Live queue analytics</h2>
                <p className="sub-copy">
                  Updates automatically as requests are submitted, approved, or placed on hold.
                </p>
              </div>
              <div className="view-switch" role="tablist" aria-label="Chart view">
                <button
                  type="button"
                  role="tab"
                  aria-selected={chartView === "bar"}
                  className={chartView === "bar" ? "active" : ""}
                  onClick={() => setChartView("bar")}
                >
                  <Icon name="chart" size={15} /> Bar graph
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={chartView === "pie"}
                  className={chartView === "pie" ? "active" : ""}
                  onClick={() => setChartView("pie")}
                >
                  <Icon name="grid" size={15} /> Pie chart
                </button>
              </div>
            </div>

            {chartView === "bar" ? (
              <div className="admin-charts-grid">
                <div className="admin-chart-box">
                  <h3>Queue status</h3>
                  <div className="admin-bar-list">
                    {statusBuckets.map((item) => {
                      const pct = Math.round((item.count / totalReqs) * 100);
                      return (
                        <div className="admin-bar-row" key={item.key}>
                          <div className="admin-bar-meta">
                            <span>{item.label}</span>
                            <b key={item.count} className="metric-val-pop">
                              {item.count} <small>({pct}%)</small>
                            </b>
                          </div>
                          <div className="admin-bar-track">
                            <span
                              className="admin-bar-fill"
                              style={{ width: `${pct}%`, background: item.color }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
                <div className="admin-chart-box">
                  <h3>Priority tier distribution</h3>
                  <div className="admin-bar-list">
                    {priorityBuckets.map((item) => {
                      const pct = Math.round((item.count / totalReqs) * 100);
                      return (
                        <div className="admin-bar-row" key={item.key}>
                          <div className="admin-bar-meta">
                            <span>{item.label}</span>
                            <b key={item.count} className="metric-val-pop">
                              {item.count} <small>({pct}%)</small>
                            </b>
                          </div>
                          <div className="admin-bar-track">
                            <span
                              className="admin-bar-fill"
                              style={{ width: `${pct}%`, background: item.color }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : (
              <div className="admin-charts-grid">
                <div className="admin-chart-box pie-box">
                  <h3>Queue status breakdown</h3>
                  <div className="admin-pie-layout">
                    {renderDonut(statusBuckets, priorityQueue.length, "Total")}
                    <ul className="admin-pie-legend">
                      {statusBuckets.map((item) => (
                        <li key={item.key}>
                          <span className="legend-swatch" style={{ background: item.color }} />
                          <span>{item.label}</span>
                          <b>{item.count}</b>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
                <div className="admin-chart-box pie-box">
                  <h3>Priority tiers</h3>
                  <div className="admin-pie-layout">
                    {renderDonut(priorityBuckets, pendingReqs, "Pending")}
                    <ul className="admin-pie-legend">
                      {priorityBuckets.map((item) => (
                        <li key={item.key}>
                          <span className="legend-swatch" style={{ background: item.color }} />
                          <span>{item.label}</span>
                          <b>{item.count}</b>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            )}
          </section>

          <section className="card occupancy-panel" ref={queueRef}>
            <div className="panel-head">
              <div>
                <h2>Reservation priority queue</h2>
                <p className="sub-copy">
                  Ordered P1 → P4. Protected official classes are never displaced silently.
                </p>
              </div>
              {processedRows.length > 0 && (
                <button
                  type="button"
                  className="btn btn-soft"
                  onClick={() => setShowProcessed((prev) => !prev)}
                >
                  {showProcessed ? "Hide processed" : `Processed (${processedRows.length})`}
                </button>
              )}
            </div>
            <div className="admin-table">
              <div className="admin-row admin-row-head">
                <span>Priority / Request</span>
                <span>Room</span>
                <span>Window</span>
                <span>Status</span>
                <span>Action</span>
              </div>
              {pendingRows.length === 0 && (
                <div className="table-empty-state">
                  All priority requests have been processed. New student or academic requests will
                  appear here automatically.
                </div>
              )}
              {pendingRows.map((row) => {
                const resolving = resolvingRows[row.id];
                const displayStatus = resolving ? resolving.nextStatus : row.status;
                return (
                  <div
                    className={`admin-row ${resolving ? `is-row-${resolving.phase}` : ""}`}
                    key={row.id}
                  >
                    <span className="admin-priority-cell">
                      <span
                        className={`priority-badge ${
                          row.priority.startsWith("P1")
                            ? "p1"
                            : row.priority.startsWith("P2")
                              ? "p2"
                              : row.priority.startsWith("P3")
                                ? "p3"
                                : "p4"
                        }`}
                      >
                        {row.priority}
                      </span>
                      <small>
                        {row.id} · {row.requester}
                      </small>
                    </span>
                    <span className="admin-room-cell">
                      <b>{row.room}</b>
                    </span>
                    <span className="admin-window-cell">{row.window}</span>
                    <span className="admin-status-cell">
                      <span
                        className={`state-chip ${
                          displayStatus === "Approved"
                            ? "active"
                            : displayStatus === "Held"
                              ? "muted"
                              : "pending"
                        }`}
                      >
                        {displayStatus}
                      </span>
                    </span>
                    <span className="inline-actions">
                      {!resolving ? (
                        <>
                          <button
                            type="button"
                            className="icon-expand-btn approve"
                            aria-label={`Approve ${row.id}`}
                            onClick={() => handleQueueDecision(row, "Approved")}
                          >
                            <Icon name="check" size={16} />
                            <span>Approve</span>
                          </button>
                          <button
                            type="button"
                            className="icon-expand-btn hold"
                            aria-label={`Hold ${row.id}`}
                            onClick={() => handleQueueDecision(row, "Held")}
                          >
                            <Icon name="clock" size={16} />
                            <span>Hold</span>
                          </button>
                        </>
                      ) : (
                        <span className="muted-dash">
                          {resolving.nextStatus === "Approved" ? "Approved" : "Placed on hold"}
                        </span>
                      )}
                    </span>
                  </div>
                );
              })}
              {showProcessed &&
                processedRows.map((row) => (
                  <div className="admin-row processed-row" key={row.id}>
                    <span className="admin-priority-cell">
                      <span
                        className={`priority-badge ${
                          row.priority.startsWith("P1")
                            ? "p1"
                            : row.priority.startsWith("P2")
                              ? "p2"
                              : row.priority.startsWith("P3")
                                ? "p3"
                                : "p4"
                        }`}
                      >
                        {row.priority}
                      </span>
                      <small>
                        {row.id} · {row.requester}
                      </small>
                    </span>
                    <span className="admin-room-cell">
                      <b>{row.room}</b>
                    </span>
                    <span className="admin-window-cell">{row.window}</span>
                    <span className="admin-status-cell">
                      <span
                        className={`state-chip ${row.status === "Approved" ? "active" : "muted"}`}
                      >
                        {row.status}
                      </span>
                    </span>
                    <span className="inline-actions">
                      <span className="muted-dash">Processed</span>
                    </span>
                  </div>
                ))}
            </div>
          </section>
        </>
      )}

      {nav === "relocation" && (
        <>
          <div className="page-heading">
            <div>
              <h1>Relocation & safety clearance</h1>
            </div>
            <GuidelinesButton role="admin" />
          </div>

          <section className="card relocation refined-relocation">
            <div className="panel-head">
              <div>
                <h2>Emergency relocation</h2>
              </div>
              {relocationDone && (
                <span className="state-chip active state-chip-anim">{relocationDone}</span>
              )}
            </div>
            <div className="relocation-body refined-relocation-body">
              <div className="relocation-box refined-relocation-box source">
                <div className="reloc-box-head">
                  <span>From</span>
                  {selectedSource && <StatusPill status={selectedSource.status} />}
                </div>
                <select value={fromRoom} onChange={(e) => setFromRoom(e.target.value)}>
                  <option value="" disabled>
                    Select source room
                  </option>
                  {relocationSourceOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.value}
                    </option>
                  ))}
                </select>
                {selectedSource && (
                  <>
                    <b>{selectedSource.title}</b>
                    <small>{selectedSource.meta}</small>
                  </>
                )}
              </div>
              <div className="swap-arrow refined-swap-arrow" aria-hidden="true">
                <Icon name="arrow" size={20} />
              </div>
              <div className="relocation-box refined-relocation-box target">
                <div className="reloc-box-head">
                  <span>To</span>
                  {selectedTarget && <StatusPill status="Available" />}
                </div>
                <select value={toRoom} onChange={(e) => setToRoom(e.target.value)}>
                  <option value="" disabled>
                    Select available room
                  </option>
                  {relocationTargetOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.value}
                    </option>
                  ))}
                </select>
                {selectedTarget && (
                  <>
                    <b>
                      {selectedTarget.type} · {selectedTarget.capacity} seats
                    </b>
                    <small>{selectedTarget.until} · Ready for handover</small>
                  </>
                )}
              </div>
            </div>
            <div className="relocation-actions refined-relocation-actions">
              <button
                type="button"
                className="btn btn-primary action-btn motion-swap"
                disabled={!fromRoom || !toRoom}
                onClick={() => {
                  if (!fromRoom || !toRoom) return;
                  onConfirmRelocation(fromRoom, toRoom);
                  setRelocationDone("Relocation dispatched");
                  showToast(`Relocation synced across campus: ${fromRoom} → ${toRoom}`);
                  setFromRoom("");
                  setToRoom("");
                  window.setTimeout(() => setRelocationDone(null), 4000);
                }}
              >
                <span className="action-btn-icon" aria-hidden="true">
                  <Icon name="swap" size={16} />
                </span>
                <span>Confirm relocation</span>
              </button>
            </div>
          </section>

          <div className="security-tile-grid" style={{ marginTop: 20 }}>
            {activeRestrictionList.length === 0 ? (
              <div className="card security-empty-card" style={{ gridColumn: "1 / -1" }}>
                <Icon name="check" size={22} />
                <div>
                  <h3>No active safety restrictions</h3>
                  <p>All classrooms and laboratories are currently cleared for use.</p>
                </div>
              </div>
            ) : (
              activeRestrictionList.map((rst) => {
                const phase = clearingIds[rst.id];
                return (
                  <article
                    className={`card security-tile ${phase ? `is-${phase === "confirming" ? "confirming" : "minimizing"}` : ""}`}
                    key={rst.id}
                  >
                    <div className="security-tile-top">
                      <span className={`state-chip ${phase ? "active" : "danger"}`}>
                        {phase ? "Cleared" : "Active restriction"}
                      </span>
                      <span className="meta-code">{rst.id}</span>
                    </div>
                    <h3>{rst.roomCode}</h3>
                    <span className="security-tile-loc">{rst.room}</span>
                    <p>{rst.reason}</p>
                    <div className="security-tile-actions">
                      {!phase ? (
                        <ActionButton
                          className="btn btn-action-green"
                          icon="check"
                          motion="check"
                          onClick={() => handleAnimatedClearRestriction(rst)}
                        >
                          Clear restriction
                        </ActionButton>
                      ) : (
                        <span className="meta-note">Reopening room across campus...</span>
                      )}
                    </div>
                  </article>
                );
              })
            )}
          </div>
          {clearedRestrictionList.length > 0 && (
            <section className="card security-recent-card" style={{ marginTop: 18 }}>
              <div className="security-recent-head">
                <h2>Cleared restrictions</h2>
                <span className="meta-code">{clearedRestrictionList.length} cleared</span>
              </div>
              <div className="security-recent-list">
                {clearedRestrictionList.map((rst) => (
                  <div className="security-recent-row" key={rst.id}>
                    <div className="security-recent-main">
                      <b>{rst.room}</b>
                      <small>{rst.reason}</small>
                    </div>
                    <span className="state-chip active">Reopened</span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      {nav === "governance" && (
        <>
          <div className="page-heading">
            <div>
              <h1>Timetable & provisioned accounts</h1>
              <p>
                Mon–Sat academic draft completeness and pre-provisioned institutional roles (no open
                registration).
              </p>
            </div>
          </div>
          <div className="role-list-grid">
            <article className="card workflow-card">
              <div className="workflow-card-top">
                <span className="state-chip scheduled">Draft validated</span>
                <span className="meta-code">Asia/Manila · Mon–Sat</span>
              </div>
              <h3>BSIT 3A · 1st Semester Timetable</h3>
              <p>
                All 6 days explicitly marked (Mon–Fri classes, Sat marked no-classes). Zero room
                overlaps.
              </p>
            </article>
            <article className="card workflow-card">
              <div className="workflow-card-top">
                <span className="state-chip active">Provisioned roster</span>
                <span className="meta-code">4 active stakeholder roles</span>
              </div>
              <h3>Institutional account scopes</h3>
              <p>
                Juan Dela Cruz (Student) · Prof. Elena Santos (Instructor · {INSTRUCTOR_DEPARTMENT})
                · Officer Marco Villanueva (Security · NAB & Bautista scope) · Maria Alonzo
                (Administrator).
              </p>
            </article>
          </div>
        </>
      )}

      {nav === "map" && (
        <section className="directory card">
          <div className="directory-head">
            <div>
              <h2>Campus directory</h2>
              <p className="sub-copy">
                {isMobile
                  ? "Browse classrooms and auditorium spaces across QCU San Bartolome."
                  : "Inspect every QCU San Bartolome building and floor layout."}
              </p>
            </div>
          </div>
          {isMobile ? (
            <>
              <div className="filters">
                <label className="search-field">
                  <Icon name="search" size={18} />
                  <input
                    value={adminRoomQuery}
                    onChange={(e) => setAdminRoomQuery(e.target.value)}
                    placeholder="Search classroom or building..."
                  />
                </label>
              </div>
              <div className="room-table">
                <div className="table-row table-head">
                  <span>Room</span>
                  <span>Location</span>
                  <span>Type / Capacity</span>
                  <span>Status</span>
                  <span />
                </div>
                {roomData
                  .filter((r) =>
                    `${r.room} ${r.building} ${r.type}`
                      .toLowerCase()
                      .includes(adminRoomQuery.trim().toLowerCase()),
                  )
                  .map((room) => (
                    <div className="table-row" key={room.room}>
                      <span className="room-name">
                        <Icon name="door" size={18} />
                        <b>{room.room}</b>
                      </span>
                      <span>
                        <b>{room.building}</b>
                        <small>{room.floor}</small>
                      </span>
                      <span>
                        <b>{room.type}</b>
                        <small>{room.capacity} seats</small>
                      </span>
                      <span>
                        <StatusPill status={room.status} />
                        <small>{room.until}</small>
                      </span>
                      <span>
                        <button className="reserve-link" onClick={() => setNav("relocation")}>
                          Manage <Icon name="arrow" size={14} />
                        </button>
                      </span>
                    </div>
                  ))}
              </div>
            </>
          ) : (
            <IsometricCampusMap
              restrictedRooms={restrictedRooms}
              onListView={() => setNav("operations")}
              onReserve={() => setNav("relocation")}
            />
          )}
        </section>
      )}

      {broadcast && (
        <div className="modal-backdrop" onMouseDown={() => setBroadcast(false)}>
          <form
            className="booking-modal notice-modal"
            onSubmit={(e) => {
              e.preventDefault();
              const cleaned = noticeMessage.trim();
              if (!cleaned || !canSendNotice) return;
              const summary = onSendCampusNotice({
                group: noticeGroup,
                departmentScope,
                selectedDepartments,
                studentDepartment,
                sectionScope,
                selectedSections,
                message: cleaned,
              });
              setNoticeMessage("");
              setBroadcast(false);
              showToast(`Notice sent to ${summary}`);
            }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <button
              className="modal-close"
              type="button"
              onClick={() => setBroadcast(false)}
              aria-label="Close dialog"
            >
              <Icon name="close" />
            </button>
            <h2>Send campus notice</h2>
            <p>
              Scope your operational notice to exact QCU roles, departments, or student sections.
            </p>
            <label>
              Recipients
              <select
                value={noticeGroup}
                onChange={(e) => setNoticeGroup(e.target.value as NoticeRecipientGroup)}
              >
                <option value="All Security">All Security</option>
                <option value="All Instructors">All Instructors</option>
                <option value="Affected Student Sections">Affected Student Sections</option>
                <option value="All Users">All Users</option>
              </select>
            </label>

            {noticeGroup === "All Instructors" && (
              <div className="notice-scope-box">
                <label>
                  Department scope
                  <select
                    value={departmentScope}
                    onChange={(e) => setDepartmentScope(e.target.value as "all" | "selected")}
                  >
                    <option value="all">All Departments</option>
                    <option value="selected">Selected Departments</option>
                  </select>
                </label>
                {departmentScope === "selected" && (
                  <div className="notice-multi-group" role="group" aria-label="Select departments">
                    <span className="notice-multi-label">Choose departments</span>
                    <div className="notice-pill-grid">
                      {QCU_DEPARTMENTS.map((dept) => {
                        const active = selectedDepartments.includes(dept);
                        return (
                          <button
                            key={dept}
                            type="button"
                            className={`notice-scope-pill ${active ? "selected" : ""}`}
                            onClick={() =>
                              toggleItem(selectedDepartments, dept, setSelectedDepartments)
                            }
                            aria-pressed={active}
                          >
                            {active && <Icon name="check" size={13} />}
                            <span>{dept}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {noticeGroup === "Affected Student Sections" && (
              <div className="notice-scope-box">
                <div className="notice-scope-row">
                  <label>
                    Department
                    <select
                      value={studentDepartment}
                      onChange={(e) => setStudentDepartment(e.target.value)}
                    >
                      <option value={INSTRUCTOR_DEPARTMENT}>{INSTRUCTOR_DEPARTMENT}</option>
                    </select>
                  </label>
                  <label>
                    Section scope
                    <select
                      value={sectionScope}
                      onChange={(e) => setSectionScope(e.target.value as "all" | "selected")}
                    >
                      <option value="all">All Sections</option>
                      <option value="selected">Selected Sections</option>
                    </select>
                  </label>
                </div>
                {sectionScope === "selected" && (
                  <div className="notice-multi-group" role="group" aria-label="Select sections">
                    <span className="notice-multi-label">
                      Select one or more sections ({selectedSections.length} selected)
                    </span>
                    <div className="notice-pill-grid compact">
                      {CCS_SECTIONS.map((sec) => {
                        const active = selectedSections.includes(sec);
                        return (
                          <button
                            key={sec}
                            type="button"
                            className={`notice-scope-pill ${active ? "selected" : ""}`}
                            onClick={() => toggleItem(selectedSections, sec, setSelectedSections)}
                            aria-pressed={active}
                          >
                            {active && <Icon name="check" size={13} />}
                            <span>{sec}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            <label>
              Message
              <textarea
                value={noticeMessage}
                onChange={(e) => setNoticeMessage(e.target.value)}
                placeholder="Enter the operational update..."
                rows={4}
                required
              />
            </label>
            <button className="btn btn-primary modal-submit" disabled={!canSendNotice}>
              Send notice <Icon name="arrow" size={17} />
            </button>
          </form>
        </div>
      )}
      {toast && (
        <div className="toast" role="status">
          <span>
            <Icon name="check" size={17} />
          </span>
          <div>
            <b>{toast}</b>
          </div>
        </div>
      )}
    </AppShell>
  );
}

function AuthTransition({ signingIn }: { signingIn: boolean }) {
  return (
    <main className="min-h-dvh flex flex-col items-center justify-center gap-4 px-6 text-center">
      <div aria-hidden="true" className="size-10 rounded-full border-[3px] border-[var(--line)] border-t-[var(--burgundy)] motion-safe:animate-spin" />
      <div role="status" aria-live="polite" aria-busy="true" className="flex flex-col gap-2">
        <h1 className="text-xl font-bold">{signingIn ? "Signing you in…" : "Getting AvailaRoom ready…"}</h1>
        <p className="text-sm text-[var(--muted)]">Establishing your secure session.</p>
      </div>
    </main>
  );
}

export default function App() {
  const auth = useAuth();
  // A new visit opens Home. Refreshing an already-open dashboard preserves
  // its requested view, never its authorization; the verified role still wins.
  const [requestedScreen, setRequestedScreen] = useState<RequestedScreen>(
    () => initialAuthScreen(window.location.pathname, window.history.state?.availaroomView),
  );
  const screen = resolveAuthScreen(auth, requestedScreen);
  useEffect(() => {
    if (screen === "transition") return;
    const view = screen === "landing" || screen === "login" ? screen : "dashboard";
    if (window.history.state?.availaroomView !== view) {
      window.history.replaceState({ ...window.history.state, availaroomView: view }, "");
    }
  }, [screen]);
  if (screen === "transition") {
    return <AuthTransition signingIn={requestedScreen === "login" || !!auth.user} />;
  }
  const go = (next: Screen) => {
    // Only explicit account switching requests sign-out. Opening Home or the
    // dashboard retains the server-verified session.
    if (next === "login" && auth.user) void auth.signOut();
    setRequestedScreen(next === "landing" || next === "login" ? next : auth.status === "active" && auth.role ? auth.role : "login");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  // Reset account-scoped UI state when identity or assigned role changes.
  return <AppContent key={`${auth.user?.id ?? "guest"}:${auth.role ?? "none"}`} screen={screen} go={go} notice={auth.notice} />;
}

function AppContent({ screen, go, notice }: { screen: Screen; go: (next: Screen) => void; notice: string | null }) {
  const auth = useAuth();
  const [dark,setDark]=useState(false);
  // This is set only by the isolated browser fixture, never URL or user metadata.
  // A missing or failed gateway must never substitute fabricated records.
  if(auth.prototypePreview)return <PrototypeContent screen={screen} go={go} notice={notice}/>;
  return <AppErrorBoundary><div className={dark?"theme-dark":""}>
    {notice&&<AuthNoticeToast key={notice} message={notice}/>}
    {screen==="landing"?<Landing go={go} dark={dark} toggleTheme={()=>setDark(v=>!v)}/>:
      screen==="login"?<Login go={go} dark={dark} toggleTheme={()=>setDark(v=>!v)}/>:
      <LiveRoleDashboard key={screen} role={screen} go={go} dark={dark} toggleTheme={()=>setDark(v=>!v)}/>}
  </div></AppErrorBoundary>;
}

function LiveRoleDashboard({role,go,dark,toggleTheme}:{role:RoleId;go:(s:Screen)=>void;dark:boolean;toggleTheme:()=>void}){
  const auth=useAuth();
  const live=useOperations(auth.operations,role);
  const [nav,setNav]=useState(role==="security"?"queue":role==="admin"?"reviews":"directory");
  const snapshot=live.state.snapshot;
  const notices=visibleNotices(snapshot,live.now);
  const notifications:SecurityNotification[]=notices.map(n=>{
    const room=snapshot?.rooms.find(r=>r.id===n.room_id),building=snapshot?.buildings.find(b=>b.id===room?.building_id);
    return {id:n.id,title:n.title,category:NOTICE_CATEGORIES[n.kind],room:room?.code??"",building:building?.name??"",requester:n.kind==="announcement"?"Campus administration":"Room operations",summary:n.body.length>180?n.body.slice(0,177)+"…":n.body,details:n.body,timestamp:formatCampusTime(n.created_at)+" PHT",read:n.read_at!==null};
  });
  const navItems:NavItem[]=role==="student"||role==="instructor"?[
    {id:"directory",icon:"building",label:"Campus Directory"},
    {id:"request",icon:"plus",label:role==="instructor"?"Academic booking":"Request a room"},
    {id:"reservations",icon:"calendar",label:role==="instructor"?"My bookings":"My reservations"},
    {id:"map",icon:"map",label:"Campus map"},
    ...(role==="instructor"?[{id:"academic",icon:"calendar" as const,label:"My class schedule"}]:[]),
    {id:"relocations",icon:"warning",label:"My room relocations",badge:snapshot?.relocations?.filter(r=>r.status==="pending").length},
    {id:"notifications",icon:"bell",label:"Notifications",badge:unreadIds(notices).length},
  ]:role==="security"?[
    {id:"queue",icon:"shield",label:"Verification queue",badge:snapshot?.tasks.filter(t=>t.release_requested_at&&!t.released_at&&t.status==="approved").length},
    {id:"directory",icon:"building",label:"Room inspections"},
    {id:"map",icon:"map",label:"Campus map"},
    {id:"relocations",icon:"warning",label:"Relocation verification",badge:snapshot?.relocations?.filter(r=>r.status==="pending").length},
    {id:"notifications",icon:"bell",label:"Notifications",badge:unreadIds(notices).length},
  ]:[
    {id:"reviews",icon:"list",label:"Reservation review",badge:snapshot?.reservations.filter(r=>r.status==="pending").length},
    {id:"directory",icon:"building",label:"Campus Directory"},
    {id:"restrictions",icon:"warning",label:"Safety restrictions"},
    {id:"inventory",icon:"plus",label:"Room inventory"},
    {id:"map",icon:"map",label:"Campus map"},
    {id:"academic",icon:"calendar",label:"Academic schedules"},
    {id:"relocations",icon:"warning",label:"Room relocation",badge:snapshot?.relocations?.filter(r=>r.status==="pending").length},
    {id:"notifications",icon:"bell",label:"Notifications",badge:unreadIds(notices).length},
    {id:"reports",icon:"chart",label:"Reports and analytics"},
  ];
  return <AppShell role={role} go={go} dark={dark} toggleTheme={toggleTheme} activeNav={nav} onNav={setNav} navItems={navItems} resetOnNavigation
    notifications={notifications} notificationTitle="Notifications"
    notificationState={!snapshot&&live.state.status==="connecting"&&!live.state.failure?"loading":snapshot?.notifications===undefined?"unavailable":"ready"}
    notificationActionLabel="View records" onOpenNotificationQueue={item=>{const n=notices.find(x=>x.id===item.id);setNav(n?noticeDestination(n,role):"notifications");}}
    onMarkNotificationRead={live.writable?id=>{if(notices.some(n=>n.id===id&&n.read_at===null))void live.store.mutate({kind:"read-notifications",ids:[id]});}:undefined}
    onMarkAllNotificationsRead={live.writable?()=>{const ids=unreadIds(notices);if(ids.length)void live.store.mutate({kind:"read-notifications",ids});}:undefined}>
    <OperationsContent BuildingView={LiveBuildingView} role={role} nav={nav} pageTitle={navItems.find(item=>item.id===nav)?.label??"Campus operations"} onNav={setNav} {...live} displayName={profileDisplayName(auth.user,undefined,"Campus account")}/>
  </AppShell>;
}

function PrototypeContent({ screen, go, notice }: { screen: Screen; go: (next: Screen) => void; notice: string | null }) {
  // Light is the initial theme, independent of the OS. All screens share
  // the user's explicit choice for the lifetime of this mounted app.
  const [dark, setDark] = useState(false);
  const idSeqRef = useRef(500);
  const nextSeq = () => {
    idSeqRef.current += 1;
    return idSeqRef.current;
  };
  const [instructorClasses, setInstructorClasses] = useState<ClassOccurrence[]>([
    {
      id: "OCC-2041",
      course: "Object-Oriented Programming",
      section: "BSIT 3A · 42 students",
      room: "IL401A",
      building: "New Academic Building",
      buildingId: "nab",
      window: "10:30 AM – 12:00 PM",
      state: "Scheduled",
      guardVacancy: "Room clear · ready for check-in",
      note: "Protected class occurrence.",
    },
    {
      id: "OCC-2054",
      course: "Data Structures and Algorithms",
      section: "BSCS 2B · 36 students",
      room: "LAB 202",
      building: "Bautista Building",
      buildingId: "bautista",
      window: "01:00 PM – 03:00 PM",
      state: "Scheduled",
      guardVacancy: "Previous class wrapping up",
      note: "Protected class occurrence.",
    },
    {
      id: "OCC-2062",
      course: "Technopreneurship",
      section: "BSIT 4A · 28 students",
      room: "IL403A",
      building: "New Academic Building",
      buildingId: "nab",
      window: "03:30 PM – 05:00 PM",
      state: "Scheduled",
      guardVacancy: "Guard vacancy verified (4 min ago)",
      note: "Protected class occurrence.",
    },
  ]);
  const [studentRequests, setStudentRequests] = useState<StudentRoomRequest[]>([
    {
      id: "REQ-408",
      room: "IL403A · New Academic Building",
      time: "2:00 PM – 3:00 PM",
      course: "IS Project Management",
      purpose: "IS Project Management group review",
      priority: "P4 · Student",
      status: "Pending security check",
    },
  ]);
  const [instructorBookings, setInstructorBookings] = useState<InstructorAcademicBooking[]>([
    {
      id: "ACA-118",
      room: "IL402A · New Academic Building",
      time: "Friday · 02:00 PM",
      course: "IS Project Management",
      department: INSTRUCTOR_DEPARTMENT,
      purpose: "Make-up laboratory examination",
      status: "Pending security check",
    },
  ]);
  const [guardTasks, setGuardTasks] = useState<GuardTask[]>([
    {
      id: "GRD-901",
      room: "IL404A",
      building: "New Academic Building",
      floor: "4th Floor",
      category: "Arrival",
      taskType: "15-min arrival follow-up",
      requester: `Prof. Lorna Cruz · ${INSTRUCTOR_DEPARTMENT}`,
      course: "Discrete Mathematics",
      detail: "Scheduled class unconfirmed after 15 min. Verify physical presence (do not cancel).",
      status: "Pending verification",
    },
    {
      id: "GRD-902",
      room: "LAB 202",
      building: "Bautista Building",
      floor: "2nd Floor",
      category: "Turnover",
      taskType: "Turnover dispatch",
      requester: `Prof. Ramon Reyes · ${INSTRUCTOR_DEPARTMENT}`,
      course: "Data Structures and Algorithms",
      linkedClassId: "OCC-2054",
      detail:
        "Instructor requested room turnover. Confirm clearance to start 10-min check-in window.",
      status: "Pending verification",
    },
    {
      id: "GRD-903",
      room: "IL403A",
      building: "New Academic Building",
      floor: "4th Floor",
      category: "Release",
      taskType: "Vacancy check",
      requester: `Prof. Arnel Villanueva · ${INSTRUCTOR_DEPARTMENT}`,
      course: "Technopreneurship",
      linkedClassId: "OCC-2062",
      detail: "Vacancy confirmation needed for proposed class release / relocation target.",
      status: "Pending verification",
    },
  ]);
  const [securityNotifications, setSecurityNotifications] = useState<SecurityNotification[]>([
    {
      id: "NTF-201",
      title: "15-min arrival follow-up · IL404A",
      category: "Arrival",
      room: "IL404A",
      building: "New Academic Building",
      requester: `Prof. Lorna Cruz · ${INSTRUCTOR_DEPARTMENT}`,
      course: "Discrete Mathematics",
      summary: "Scheduled class unconfirmed after 15 minutes.",
      details:
        "Verify physical room presence in IL404A (4th Floor, New Academic Building). Official classes remain protected and cannot be cancelled by guards.",
      timestamp: "5 min ago",
      read: false,
      linkedTaskId: "GRD-901",
    },
    {
      id: "NTF-202",
      title: "Turnover dispatch · LAB 202",
      category: "Turnover",
      room: "LAB 202",
      building: "Bautista Building",
      requester: `Prof. Ramon Reyes · ${INSTRUCTOR_DEPARTMENT}`,
      course: "Data Structures and Algorithms",
      summary: "Instructor proceeding to class and requested room turnover.",
      details:
        "Confirm previous class exit in LAB 202 (2nd Floor, Bautista Building) to open the 10-minute instructor check-in window for OCC-2054.",
      timestamp: "12 min ago",
      read: false,
      linkedTaskId: "GRD-902",
    },
  ]);
  const [studentNotifications, setStudentNotifications] = useState<SecurityNotification[]>([
    {
      id: "STN-101",
      title: "Class in progress · Information Management",
      category: "Session",
      room: "LAB 201",
      building: "Bautista Building",
      requester: "Prof. Clarissa Bautista",
      course: "Information Management",
      summary: "Your 8:00 AM class is verified in progress at LAB 201.",
      details:
        "Information Management with Prof. Clarissa Bautista is currently in session at LAB 201, Bautista Building (08:00 AM – 10:00 AM).",
      timestamp: "20 min ago",
      read: false,
    },
  ]);
  const [instructorNotifications, setInstructorNotifications] = useState<SecurityNotification[]>([
    {
      id: "INN-101",
      title: "Room clear · IL403A",
      category: "Security",
      room: "IL403A",
      building: "New Academic Building",
      requester: "Officer Marco Villanueva · Campus Security",
      course: "Technopreneurship",
      summary: "Guard confirmed IL403A vacant (valid for under 10 minutes).",
      details:
        "Officer Marco Villanueva verified physical vacancy in IL403A (4th Floor, New Academic Building) for your Technopreneurship schedule.",
      timestamp: "4 min ago",
      read: false,
    },
  ]);
  const [adminPriorityQueue, setAdminPriorityQueue] = useState<PriorityQueueItem[]>([
    {
      id: "RES-101",
      priority: "P1 · Emergency",
      room: "IL402A",
      requester: "Facilities Safety",
      window: "10:30 AM – 12:00 PM",
      status: "Pending",
    },
    {
      id: "RES-104",
      priority: "P2 · Academic",
      room: "LAB 102",
      requester: `Prof. Elena Santos · ${INSTRUCTOR_DEPARTMENT}`,
      window: "01:00 PM – 03:00 PM",
      status: "Pending",
    },
    {
      id: "RES-109",
      priority: "P3 · Administration",
      room: "IC 201",
      requester: "Registrar Office",
      window: "02:00 PM – 03:30 PM",
      status: "Pending",
    },
    {
      id: "RES-112",
      priority: "P4 · Student",
      room: "IL403A",
      requester: "Juan Dela Cruz (BSIT 3A)",
      window: "03:30 PM – 04:30 PM",
      status: "Pending",
    },
  ]);
  const [safetyRestrictions, setSafetyRestrictions] = useState<SafetyRestriction[]>([
    {
      id: "RST-12",
      roomCode: "LAB 204",
      room: "LAB 204 · Bautista Building (2nd Floor)",
      reason: "Aircon maintenance",
      active: true,
    },
    {
      id: "RST-14",
      roomCode: "IL504A",
      room: "IL504A · New Academic Building (5th Floor)",
      reason: "Projector / AV equipment repair",
      active: true,
    },
  ]);

  const restrictedRoomMap = useMemo(
    () =>
      Object.fromEntries(
        safetyRestrictions.filter((r) => r.active).map((r) => [r.roomCode, r.reason]),
      ) as Record<string, string>,
    [safetyRestrictions],
  );

  const handleStudentRequest = (
    room: string,
    time: string,
    course: string,
    purpose: string,
  ): string | null => {
    const parsed = parseRoomOption(room);
    if (restrictedRoomMap[parsed.room]) {
      return `Cannot reserve ${parsed.room}: restricted for ${restrictedRoomMap[parsed.room]}.`;
    }
    const duplicate = studentRequests.some(
      (r) => r.room === room && r.time.startsWith(time) && r.status.includes("Pending"),
    );
    if (duplicate) {
      return `You already have a pending request for ${parsed.room} at ${time}.`;
    }
    const reqId = `REQ-${nextSeq()}`;
    const taskId = `GRD-${nextSeq()}`;
    setStudentRequests((prev) => [
      {
        id: reqId,
        room,
        time: `${time} (Asia/Manila)`,
        course,
        purpose,
        priority: "P4 · Student",
        status: "Pending security check",
      },
      ...prev,
    ]);
    setGuardTasks((prev) => [
      {
        id: taskId,
        room: parsed.room,
        building: parsed.building,
        floor: parsed.floor,
        category: "Room Request",
        taskType: "Student room request",
        requester: "Juan Dela Cruz (BSIT 3A · Student)",
        course,
        linkedRequestId: reqId,
        linkedRole: "student",
        detail: `P4 student room request (${reqId}) for ${course} at ${time} (Asia/Manila): "${purpose}". Verify physical vacancy before access.`,
        status: "Pending verification",
      },
      ...prev,
    ]);
    setSecurityNotifications((prev) => [
      {
        id: `NTF-${nextSeq()}`,
        title: `Student room request · ${parsed.room}`,
        category: "Room Request",
        room: parsed.room,
        building: parsed.building,
        requester: "Juan Dela Cruz (BSIT 3A · Student)",
        course,
        summary: `P4 request (${reqId}) for ${course} at ${time}.`,
        details: `Juan Dela Cruz requested ${parsed.room} (${parsed.building}, ${parsed.floor}) for ${course} — "${purpose}" at ${time} (Asia/Manila). Verify room vacancy before granting access.`,
        timestamp: "Just now",
        read: false,
        linkedTaskId: taskId,
      },
      ...prev,
    ]);
    setAdminPriorityQueue((prev) => [
      {
        id: reqId,
        priority: "P4 · Student",
        room: parsed.room,
        requester: `Juan Dela Cruz (BSIT 3A · ${course})`,
        window: `${time} (Asia/Manila)`,
        status: "Pending",
      },
      ...prev,
    ]);
    return null;
  };

  const handleWithdrawStudentRequest = (id: string) => {
    setStudentRequests((prev) => prev.filter((item) => item.id !== id));
    setGuardTasks((prev) => prev.filter((task) => task.linkedRequestId !== id));
    setAdminPriorityQueue((prev) => prev.filter((item) => item.id !== id));
  };

  const handleInstructorAcademicBooking = (
    room: string,
    time: string,
    course: string,
    purpose: string,
  ): string | null => {
    const parsed = parseRoomOption(room);
    if (restrictedRoomMap[parsed.room]) {
      return `Cannot reserve ${parsed.room}: restricted for ${restrictedRoomMap[parsed.room]}.`;
    }
    const duplicate = instructorBookings.some(
      (b) => b.room === room && b.time.includes(time) && b.status.includes("Pending"),
    );
    if (duplicate) {
      return `A pending P2 booking already exists for ${parsed.room} at ${time}.`;
    }
    const bookingId = `ACA-${nextSeq()}`;
    const taskId = `GRD-${nextSeq()}`;
    setInstructorBookings((prev) => [
      {
        id: bookingId,
        room,
        time: `Today · ${time} (Asia/Manila)`,
        course,
        department: INSTRUCTOR_DEPARTMENT,
        purpose,
        status: "Pending security check",
      },
      ...prev,
    ]);
    setGuardTasks((prev) => [
      {
        id: taskId,
        room: parsed.room,
        building: parsed.building,
        floor: parsed.floor,
        category: "Room Request",
        taskType: "Academic room request",
        requester: `Prof. Elena Santos · ${INSTRUCTOR_DEPARTMENT}`,
        course,
        linkedRequestId: bookingId,
        linkedRole: "instructor",
        detail: `P2 academic room request (${bookingId}) for ${course} at ${time} (Asia/Manila): "${purpose}". Verify room readiness and vacancy.`,
        status: "Pending verification",
      },
      ...prev,
    ]);
    setSecurityNotifications((prev) => [
      {
        id: `NTF-${nextSeq()}`,
        title: `Academic room request · ${parsed.room}`,
        category: "Room Request",
        room: parsed.room,
        building: parsed.building,
        requester: `Prof. Elena Santos · ${INSTRUCTOR_DEPARTMENT}`,
        course,
        summary: `P2 academic booking (${bookingId}) for ${course} at ${time}.`,
        details: `Prof. Elena Santos (${INSTRUCTOR_DEPARTMENT}) requested ${parsed.room} (${parsed.building}, ${parsed.floor}) for ${course} — "${purpose}" at ${time} (Asia/Manila). Confirm physical readiness.`,
        timestamp: "Just now",
        read: false,
        linkedTaskId: taskId,
      },
      ...prev,
    ]);
    setAdminPriorityQueue((prev) => [
      {
        id: bookingId,
        priority: "P2 · Academic",
        room: parsed.room,
        requester: `Prof. Elena Santos · ${INSTRUCTOR_DEPARTMENT} (${course})`,
        window: `Today · ${time} (Asia/Manila)`,
        status: "Pending",
      },
      ...prev,
    ]);
    return null;
  };

  const handleInstructorClassAction = (
    classId: string,
    action: "confirm" | "turnover" | "release",
    fallbackRoomName?: string,
  ) => {
    const cls = instructorClasses.find((c) => c.id === classId);
    const roomName = cls?.room ?? fallbackRoomName ?? "IL401A";
    const buildingName = cls?.building ?? "New Academic Building";
    const parsed = parseRoomOption(`${roomName} · ${buildingName}`);
    const courseName = cls?.course ?? "Assigned class";
    const nextState: ClassOccurrence["state"] =
      action === "confirm"
        ? "Verified in progress"
        : action === "turnover"
          ? "Awaiting turnover"
          : "Release proposed";

    if (cls) {
      setInstructorClasses((prev) =>
        prev.map((c) =>
          c.id === cls.id
            ? {
                ...c,
                state: nextState,
                guardVacancy:
                  action === "confirm"
                    ? "Instructor checked in · Security notified"
                    : action === "turnover"
                      ? "Turnover dispatched to Campus Security"
                      : "Awaiting guard vacancy confirmation",
              }
            : c,
        ),
      );
    }

    const taskId = `GRD-${904 + guardTasks.length}`;
    if (action === "turnover") {
      setGuardTasks((prev) => [
        {
          id: taskId,
          room: parsed.room,
          building: parsed.building,
          floor: parsed.floor,
          category: "Turnover",
          taskType: "Turnover dispatch",
          requester: `Prof. Elena Santos · ${INSTRUCTOR_DEPARTMENT}`,
          course: courseName,
          linkedClassId: cls?.id,
          detail: `Instructor selected Proceed to class / Request turnover for ${cls ? `${cls.id} (${cls.section})` : roomName}. Clear room to start 10-min check-in window.`,
          status: "Pending verification",
        },
        ...prev,
      ]);
      setSecurityNotifications((prev) => [
        {
          id: `NTF-${203 + prev.length}`,
          title: `Turnover requested · ${parsed.room}`,
          category: "Turnover",
          room: parsed.room,
          building: parsed.building,
          requester: `Prof. Elena Santos · ${INSTRUCTOR_DEPARTMENT}`,
          course: courseName,
          summary: `Proceed to class dispatched for ${parsed.room} (${courseName}).`,
          details: `Prof. Elena Santos (${INSTRUCTOR_DEPARTMENT}) is proceeding to ${parsed.room} (${parsed.building}, ${parsed.floor}) for ${courseName}${cls ? ` (${cls.id} · ${cls.window})` : ""}. Confirm room turnover to start the 10-minute check-in window.`,
          timestamp: "Just now",
          read: false,
          linkedTaskId: taskId,
        },
        ...prev,
      ]);
    } else if (action === "release") {
      setGuardTasks((prev) => [
        {
          id: taskId,
          room: parsed.room,
          building: parsed.building,
          floor: parsed.floor,
          category: "Release",
          taskType: "Vacancy check",
          requester: `Prof. Elena Santos · ${INSTRUCTOR_DEPARTMENT}`,
          course: courseName,
          linkedClassId: cls?.id,
          detail: `Instructor proposed release for ${cls ? `${cls.id} (${cls.window})` : roomName}. Confirm undisputed physical vacancy before reopening room.`,
          status: "Pending verification",
        },
        ...prev,
      ]);
      setSecurityNotifications((prev) => [
        {
          id: `NTF-${203 + prev.length}`,
          title: `Release proposed · ${parsed.room}`,
          category: "Release",
          room: parsed.room,
          building: parsed.building,
          requester: `Prof. Elena Santos · ${INSTRUCTOR_DEPARTMENT}`,
          course: courseName,
          summary: `Vacancy check requested before releasing ${parsed.room}.`,
          details: `Prof. Elena Santos (${INSTRUCTOR_DEPARTMENT}) proposed releasing ${parsed.room} (${parsed.building}, ${parsed.floor}) for ${courseName}. Verify physical vacancy (<10 min validity) in the Verification Queue.`,
          timestamp: "Just now",
          read: false,
          linkedTaskId: taskId,
        },
        ...prev,
      ]);
      setStudentNotifications((prev) => [
        {
          id: `STN-${102 + prev.length}`,
          title: `Class release update · ${courseName}`,
          category: "Release",
          room: parsed.room,
          building: parsed.building,
          requester: "Prof. Elena Santos",
          course: courseName,
          summary: `Room release proposed for ${parsed.room} (${parsed.building}).`,
          details: `Prof. Elena Santos proposed releasing ${parsed.room} (${parsed.building}) for ${courseName}${cls ? ` (${cls.window})` : ""}. Check My schedule for room updates.`,
          timestamp: "Just now",
          read: false,
        },
        ...prev,
      ]);
    } else {
      setGuardTasks((prev) => [
        {
          id: taskId,
          room: parsed.room,
          building: parsed.building,
          floor: parsed.floor,
          category: "Session",
          taskType: "Session check-in",
          requester: `Prof. Elena Santos · ${INSTRUCTOR_DEPARTMENT}`,
          course: courseName,
          linkedClassId: cls?.id,
          detail: `Instructor confirmed session start for ${courseName}. Acknowledge check-in to clear arrival monitoring.`,
          status: "Pending verification",
        },
        ...prev,
      ]);
      setSecurityNotifications((prev) => [
        {
          id: `NTF-${203 + prev.length}`,
          title: `Session confirmed · ${parsed.room}`,
          category: "Session",
          room: parsed.room,
          building: parsed.building,
          requester: `Prof. Elena Santos · ${INSTRUCTOR_DEPARTMENT}`,
          course: courseName,
          summary: `Instructor checked in and started ${courseName}.`,
          details: `Prof. Elena Santos (${INSTRUCTOR_DEPARTMENT}) confirmed active occupancy in ${parsed.room} (${parsed.building}, ${parsed.floor}) for ${courseName}. No 15-min arrival follow-up required.`,
          timestamp: "Just now",
          read: false,
          linkedTaskId: taskId,
        },
        ...prev,
      ]);
      setStudentNotifications((prev) => [
        {
          id: `STN-${102 + prev.length}`,
          title: `Class started · ${courseName}`,
          category: "Session",
          room: parsed.room,
          building: parsed.building,
          requester: "Prof. Elena Santos",
          course: courseName,
          summary: `Proceed to ${parsed.room} (${parsed.building}). Session is now in progress.`,
          details: `Your scheduled ${courseName} session with Prof. Elena Santos has started at ${parsed.room}, ${parsed.building}${cls ? ` (${cls.window})` : ""}.`,
          timestamp: "Just now",
          read: false,
        },
        ...prev,
      ]);
    }
  };

  const handleGuardTaskUpdate = (id: string, status: GuardTask["status"], reason?: string) => {
    const target = guardTasks.find((t) => t.id === id);
    const nowLabel = new Date().toLocaleTimeString("en-PH", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    });
    setGuardTasks((prev) =>
      prev.map((t) =>
        t.id === id
          ? {
              ...t,
              status,
              detail: reason ? `${reason} · ${t.detail}` : t.detail,
              completedAt: nowLabel,
            }
          : t,
      ),
    );
    setSecurityNotifications((prev) =>
      prev.map((n) => (n.linkedTaskId === id ? { ...n, read: true } : n)),
    );
    if (status === "Safety restricted" && target) {
      const flagText = reason?.trim() || "Safety restriction flagged by Campus Security";
      const rstId = `RST-${nextSeq()}`;
      setSafetyRestrictions((prev) => {
        const existing = prev.find((r) => r.active && r.roomCode === target.room);
        if (existing) {
          return prev.map((r) => (r.id === existing.id ? { ...r, reason: flagText } : r));
        }
        return [
          {
            id: rstId,
            roomCode: target.room,
            room: `${target.room} · ${target.building} (${target.floor})`,
            reason: flagText,
            active: true,
          },
          ...prev,
        ];
      });
      setStudentNotifications((prev) => [
        {
          id: `STN-${102 + prev.length}`,
          title: `Room restricted · ${target.room}`,
          category: "Notice",
          room: target.room,
          building: target.building,
          requester: "Campus Security",
          course: target.course,
          summary: `${target.room} is temporarily unavailable (${flagText}).`,
          details: `Campus Security flagged ${target.room} (${target.building}, ${target.floor}) for ${flagText}. Room reservations are paused until cleared by Operations Admin.`,
          timestamp: "Just now",
          read: false,
        },
        ...prev,
      ]);
      if (!target.linkedClassId) {
        setInstructorNotifications((prev) => [
          {
            id: `INN-${102 + prev.length}`,
            title: `Room restricted · ${target.room}`,
            category: "Security",
            room: target.room,
            building: target.building,
            requester: "Officer Marco Villanueva · Campus Security",
            course: target.course,
            summary: `Flagged for ${flagText}.`,
            details: `${target.room} (${target.building}, ${target.floor}) has been restricted for ${flagText} and synced to Operations Admin.`,
            timestamp: "Just now",
            read: false,
          },
          ...prev,
        ]);
      }
    }
    if (target?.linkedClassId) {
      const guardMsg =
        status === "Turnover completed"
          ? "Guard turnover complete · 10-min check-in window active"
          : status === "Confirmed vacant (<10m)"
            ? "Guard confirmed vacant (<10 min validity)"
            : status === "Safety restricted"
              ? `Restricted: ${reason || "Safety restriction flagged by Campus Security"}`
              : "Guard confirmed room occupied";
      setInstructorClasses((prev) =>
        prev.map((c) => (c.id === target.linkedClassId ? { ...c, guardVacancy: guardMsg } : c)),
      );
      setInstructorNotifications((prev) => [
        {
          id: `INN-${102 + prev.length}`,
          title: `Security update · ${target.room}`,
          category: status === "Turnover completed" ? "Turnover" : "Security",
          room: target.room,
          building: target.building,
          requester: "Officer Marco Villanueva · Campus Security",
          course: target.course,
          summary: guardMsg,
          details: `Campus Security updated ${target.room} (${target.building}, ${target.floor}) to "${status}" for ${target.course ?? "your assigned class"}.`,
          timestamp: "Just now",
          read: false,
        },
        ...prev,
      ]);
    }
    if (!target?.linkedRequestId) return;
    const syncedStatus =
      status === "Confirmed vacant (<10m)"
        ? "Security verified vacant · Ready"
        : status === "Confirmed occupied"
          ? "Security reported occupied"
          : status === "Safety restricted"
            ? "Safety restricted by security"
            : "Security turnover completed";
    if (target.linkedRole === "student") {
      setStudentRequests((prev) =>
        prev.map((req) =>
          req.id === target.linkedRequestId ? { ...req, status: syncedStatus } : req,
        ),
      );
      setStudentNotifications((prev) => [
        {
          id: `STN-${102 + prev.length}`,
          title: `Room request update · ${target.room}`,
          category: "Room Request",
          room: target.room,
          building: target.building,
          requester: "Campus Security",
          course: target.course,
          summary: syncedStatus,
          details: `Your room request (${target.linkedRequestId}) for ${target.room}, ${target.building} is now marked: ${syncedStatus}.`,
          timestamp: "Just now",
          read: false,
        },
        ...prev,
      ]);
    } else if (target.linkedRole === "instructor") {
      setInstructorBookings((prev) =>
        prev.map((b) => (b.id === target.linkedRequestId ? { ...b, status: syncedStatus } : b)),
      );
      setInstructorNotifications((prev) => [
        {
          id: `INN-${102 + prev.length}`,
          title: `P2 booking update · ${target.room}`,
          category: "Security",
          room: target.room,
          building: target.building,
          requester: "Officer Marco Villanueva · Campus Security",
          course: target.course,
          summary: syncedStatus,
          details: `Campus Security verified ${target.room} (${target.building}) for your P2 academic request ${target.linkedRequestId}: ${syncedStatus}.`,
          timestamp: "Just now",
          read: false,
        },
        ...prev,
      ]);
    }
  };

  const handleSendCampusNotice = (payload: CampusNoticePayload): string => {
    const scopeLabel =
      payload.group === "All Security"
        ? "All Security"
        : payload.group === "All Users"
          ? "All Users"
          : payload.group === "All Instructors"
            ? payload.departmentScope === "all"
              ? "All Instructors (All Departments)"
              : `Instructors (${payload.selectedDepartments.join(", ")})`
            : payload.sectionScope === "all"
              ? `${payload.studentDepartment} (All Sections)`
              : `${payload.studentDepartment} (${payload.selectedSections.join(", ")})`;

    const buildNotice = (prefix: string, count: number): SecurityNotification => ({
      id: `${prefix}-${300 + count}`,
      title: "Campus notice · Operations Admin",
      category: "Notice",
      room: "Campus-wide",
      building: "QCU San Bartolome",
      requester: "Maria Alonzo · Operations Admin",
      summary: payload.message.length > 78 ? `${payload.message.slice(0, 75)}...` : payload.message,
      details: `${payload.message} (Scope: ${scopeLabel})`,
      timestamp: "Just now",
      read: false,
    });

    if (payload.group === "All Security" || payload.group === "All Users") {
      setSecurityNotifications((prev) => [buildNotice("NTF", prev.length), ...prev]);
    }
    if (
      payload.group === "All Users" ||
      (payload.group === "All Instructors" &&
        (payload.departmentScope === "all" ||
          payload.selectedDepartments.includes(INSTRUCTOR_DEPARTMENT)))
    ) {
      setInstructorNotifications((prev) => [buildNotice("INN", prev.length), ...prev]);
    }
    if (
      payload.group === "All Users" ||
      (payload.group === "Affected Student Sections" &&
        payload.studentDepartment === INSTRUCTOR_DEPARTMENT &&
        (payload.sectionScope === "all" || payload.selectedSections.includes(STUDENT_SECTION)))
    ) {
      setStudentNotifications((prev) => [buildNotice("STN", prev.length), ...prev]);
    }
    return scopeLabel;
  };

  const handleAdminPriorityUpdate = (id: string, status: string) => {
    setAdminPriorityQueue((prev) =>
      prev.map((item) => (item.id === id ? { ...item, status } : item)),
    );
  };

  const handleClearRestriction = (id: string) => {
    const cleared = safetyRestrictions.find((r) => r.id === id);
    setSafetyRestrictions((prev) => prev.map((r) => (r.id === id ? { ...r, active: false } : r)));
    if (cleared) {
      setInstructorClasses((prev) =>
        prev.map((c) =>
          c.room === cleared.roomCode
            ? { ...c, guardVacancy: "Restriction cleared · Room available" }
            : c,
        ),
      );
      setSecurityNotifications((prev) => [
        {
          id: `NTF-${203 + prev.length}`,
          title: `Restriction cleared · ${cleared.roomCode}`,
          category: "Notice",
          room: cleared.roomCode,
          building: "QCU San Bartolome",
          requester: "Maria Alonzo · Operations Admin",
          summary: `${cleared.roomCode} is open for use again.`,
          details: `Operations Admin cleared safety restriction ${cleared.id} (${cleared.reason}) on ${cleared.room}.`,
          timestamp: "Just now",
          read: false,
        },
        ...prev,
      ]);
      setInstructorNotifications((prev) => [
        {
          id: `INN-${102 + prev.length}`,
          title: `Room reopened · ${cleared.roomCode}`,
          category: "Notice",
          room: cleared.roomCode,
          building: "QCU San Bartolome",
          requester: "Maria Alonzo · Operations Admin",
          summary: `${cleared.roomCode} restriction cleared and available for classes.`,
          details: `Safety restriction (${cleared.reason}) on ${cleared.room} has been cleared. The room status is now updated in real time across the directory.`,
          timestamp: "Just now",
          read: false,
        },
        ...prev,
      ]);
      setStudentNotifications((prev) => [
        {
          id: `STN-${102 + prev.length}`,
          title: `Room available · ${cleared.roomCode}`,
          category: "Notice",
          room: cleared.roomCode,
          building: "QCU San Bartolome",
          requester: "Operations Admin",
          summary: `${cleared.roomCode} is cleared and open for reservation.`,
          details: `${cleared.room} has been cleared from ${cleared.reason} and is now available in the Campus Directory.`,
          timestamp: "Just now",
          read: false,
        },
        ...prev,
      ]);
    }
  };

  const handleConfirmRelocation = (fromRoom: string, toRoom: string) => {
    const buildRelocNotif = (prefix: string, count: number): SecurityNotification => ({
      id: `${prefix}-${400 + count}`,
      title: `Emergency relocation · ${toRoom.split("·")[0].trim()}`,
      category: "Notice",
      room: toRoom.split("·")[0].trim(),
      building: "QCU San Bartolome",
      requester: "Maria Alonzo · Operations Admin",
      course: "Networking 1",
      summary: `Moved OCC-2045 from ${fromRoom.split("·")[0].trim()} to ${toRoom.split("·")[0].trim()}.`,
      details: `Emergency room relocation confirmed: OCC-2045 (Networking 1) moved from ${fromRoom} to ${toRoom}.`,
      timestamp: "Just now",
      read: false,
    });
    setSecurityNotifications((prev) => [buildRelocNotif("NTF", prev.length), ...prev]);
    setInstructorNotifications((prev) => [buildRelocNotif("INN", prev.length), ...prev]);
    setStudentNotifications((prev) => [buildRelocNotif("STN", prev.length), ...prev]);
  };

  const handleMarkNotificationRead = (id: string) => {
    setSecurityNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
  };

  const handleMarkAllNotificationsRead = () => {
    setSecurityNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  const handleMarkStudentNotificationRead = (id: string) => {
    setStudentNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
  };
  const handleMarkAllStudentNotificationsRead = () => {
    setStudentNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  const handleMarkInstructorNotificationRead = (id: string) => {
    setInstructorNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
  };
  const handleMarkAllInstructorNotificationsRead = () => {
    setInstructorNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  return (
    <AppErrorBoundary>
      <div className={dark ? "theme-dark" : ""}>
        {notice && <AuthNoticeToast key={notice} message={notice} />}
        {screen === "landing" && <Landing go={go} dark={dark} toggleTheme={() => setDark(!dark)} />}
        {screen === "login" && <Login go={go} dark={dark} toggleTheme={() => setDark(value => !value)} />}
        {screen === "student" && (
          <StudentDashboard
            go={go}
            dark={dark}
            toggleTheme={() => setDark(!dark)}
            requests={studentRequests}
            onSubmitRequest={handleStudentRequest}
            onWithdrawRequest={handleWithdrawStudentRequest}
            notifications={studentNotifications}
            onMarkNotificationRead={handleMarkStudentNotificationRead}
            onMarkAllNotificationsRead={handleMarkAllStudentNotificationsRead}
            restrictedRooms={restrictedRoomMap}
          />
        )}
        {screen === "instructor" && (
          <InstructorDashboard
            go={go}
            dark={dark}
            toggleTheme={() => setDark(!dark)}
            classes={instructorClasses}
            onClassAction={handleInstructorClassAction}
            bookings={instructorBookings}
            onSubmitAcademicBooking={handleInstructorAcademicBooking}
            notifications={instructorNotifications}
            onMarkNotificationRead={handleMarkInstructorNotificationRead}
            onMarkAllNotificationsRead={handleMarkAllInstructorNotificationsRead}
            restrictedRooms={restrictedRoomMap}
          />
        )}
        {screen === "security" && (
          <SecurityDashboard
            go={go}
            dark={dark}
            toggleTheme={() => setDark(!dark)}
            tasks={guardTasks}
            onUpdateTask={handleGuardTaskUpdate}
            notifications={securityNotifications}
            onMarkNotificationRead={handleMarkNotificationRead}
            onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
            restrictedRooms={restrictedRoomMap}
          />
        )}
        {screen === "admin" && (
          <AdminDashboard
            go={go}
            dark={dark}
            toggleTheme={() => setDark(!dark)}
            priorityQueue={adminPriorityQueue}
            onUpdatePriorityQueue={handleAdminPriorityUpdate}
            onSendCampusNotice={handleSendCampusNotice}
            restrictions={safetyRestrictions}
            onClearRestriction={handleClearRestriction}
            onConfirmRelocation={handleConfirmRelocation}
            restrictedRooms={restrictedRoomMap}
          />
        )}
      </div>
    </AppErrorBoundary>
  );
}
