import { useState, useRef, type CSSProperties, type ReactNode } from "react";
import aerial from "../assets/qcu-campus-drone-map.jpg";
import nabPhoto from "../assets/map-detail/new-academic-building.jpg";
import batPhoto from "../assets/map-detail/bautista-building.jpg";
import icPhoto from "../assets/qcu-belmonte-hall.jpg";
import adminPhoto from "../assets/qcu-admin-building.jpg";
import libraryPhoto from "../assets/map-detail/library.jpg";
import digitalLibraryPhoto from "../assets/map-detail/digital-library.jpg";
import auditoriumPhoto from "../assets/map-detail/auditorium.jpg";
import korPhilPhoto from "../assets/qcu-ic-building.jpg";
import type { Room, Snapshot } from "./model";
import "./campusReference.css";
import { intervalAvailability, type Availability, type Interval } from "./availability";
import { campusReference, floorCode, floorName, linkedBuilding, referenceFloorLabel, referenceFloors, referenceRooms, type ReferenceBuilding, type ReferenceId } from "./campusReference";
type StackBuilding=Omit<ReferenceBuilding,"floors">&{floors:number[]};
const getFloorLabel=referenceFloorLabel;
const photos:Record<ReferenceId,string>={nab:nabPhoto,ic:icPhoto,bautista:batPhoto,admin:adminPhoto};
function floorPhotos(b:ReferenceBuilding,f:number){
  if(b.id==="nab"&&f===2)return [{src:libraryPhoto,label:"Main Library"},{src:digitalLibraryPhoto,label:"Digital Library"}];
  if(b.id==="bautista"&&(f===7||f===8))return [{src:auditoriumPhoto,label:f===7?"Main Auditorium":"Auditorium Balcony"}];
  if(b.id==="ic")return [{src:icPhoto,label:"Belmonte Hall"},{src:korPhilPhoto,label:"KorPhil IT Center"}];
  return [{src:photos[b.id],label:b.name}];
}
function BuildingIcon(){return <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 21V5l8-3 8 3v16M2 21h20M10 21v-5h4v5M8 7h1m6 0h1M8 11h1m6 0h1"/></svg>;}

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

function HologramAcademicFloor({ rooms }: { rooms: {name:string}[] }) {
  const names = Array.from({ length: 6 }, (_, index) => rooms[index]?.name ?? "");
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

function HologramWingFloor({ variant, rooms }: { variant: "ic" | "admin"; rooms: {name:string}[] }) {
  const names = Array.from(
    { length: 4 },
    (_, i) => rooms[i]?.name ?? "",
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
  roomsAtFloor,
  onActivate,
  onFloor,
  onFloorHover,
}: {
  building: StackBuilding;
  active: boolean;
  selectedFloor: number | null;
  hoveredFloor: number | null;
  isFloorDimmed?: (floor: number) => boolean;
  roomsAtFloor: (floor:number)=>{name:string}[];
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
        } as CSSProperties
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
              } as CSSProperties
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
                  <HologramAcademicFloor rooms={roomsAtFloor(floor)} />
                ) : (
                  <HologramWingFloor variant={building.id} rooms={roomsAtFloor(floor)} />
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



const PLAN_DOOR = 28;
type DoorEdge = "top" | "bottom";
type PlanShape = { x: number; y: number; w: number; h: number };
type PlanZone = PlanShape & {
  kind: "stair" | "elevator" | "restroom" | "service" | "open";
  label: string;
  sub?: string;
  edge?: DoorEdge;
  door?: number;
};

// Original uploaded schematic geometry only. Not surveyed facilities or operational inventory.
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



type ReferenceShape=PlanShape & {edge:DoorEdge;doors:number[];room:Room|null};
function planGeometry(reference:ReferenceBuilding,floor:number,rooms:Room[]){
  const exact=reference.id==="nab"&&floor===4;
  const shapes:ReferenceShape[]=[];
  if(exact){
    const used=new Set<string>();
    for(const [code,shape] of Object.entries(nabFloorFourPlan.rooms)){
      const live=rooms.find(r=>r.code.trim().toUpperCase()===code);
      if(live)used.add(live.id);
      shapes.push({...shape,room:live??null});
    }
    const unplaced=rooms.filter(r=>!used.has(r.id));
    const rows=Math.ceil(unplaced.length/4);
    unplaced.forEach((room,i)=>shapes.push({room,x:35+(i%4)*235,y:610+Math.floor(i/4)*120,w:225,h:104,edge:"top",doors:[]}));
    return {width:1000,height:600+rows*120+(rows?30:0),shapes,zones:[...planCoreZones,...nabFloorFourPlan.zones],unplaced:unplaced.length};
  }
  const northCount=Math.ceil(rooms.length/2),south=rooms.slice(northCount),leftCount=Math.ceil(south.length/2);
  const width=Math.max(1000, northCount*130+260,leftCount*260+400),factor=width/1000;
  const bands=[
    {rooms:rooms.slice(0,northCount),x:130,w:740,y:40,h:230,edge:"bottom" as const},
    {rooms:south.slice(0,leftCount),x:130,w:300,y:330,h:230,edge:"top" as const},
    {rooms:south.slice(leftCount),x:570,w:300,y:330,h:230,edge:"top" as const}
  ];
  for(const band of bands){
    const w=band.w*factor/Math.max(1,band.rooms.length);
    band.rooms.forEach((room,i)=>shapes.push({room,x:band.x*factor+i*w,y:band.y,w,h:band.h,edge:band.edge,doors:[.35]}));
  }
  const zones=planCoreZones.map(zone=>({...zone,x:zone.x*factor,w:zone.w*factor}));
  return {width,height:600,shapes,zones,unplaced:0};
}
const availabilityLabel:Record<Availability,string>={clear:"No approved conflict",conflict:"Approved conflict",restricted:"Safety restricted",unconfirmed:"Unconfirmed"};
type PlanProps={reference:ReferenceBuilding;floor:number;rooms:Room[];selected:string|null;availability:(room:Room)=>Availability;onSelect:(id:string)=>void};
// Keep the original corridor/room-plan visual treatment and pan/zoom controls.
// Room tiles are a schematic directory, not surveyed coordinates or measurements.
function ReferencePlan({reference,floor,rooms,selected,availability,onSelect}:PlanProps){
  const [zoom,setZoom]=useState(1);
  const [pan,setPan]=useState({x:0,y:0});
  const drag=useRef<{x:number;y:number;px:number;py:number}|null>(null);
  const dragged=useRef(false);
  const move=(x:number,y:number)=>setPan(p=>({x:Math.max(-1200,Math.min(1200,p.x+x)),y:Math.max(-1200,Math.min(1200,p.y+y))}));
  const scale=(delta:number)=>setZoom(z=>Math.min(2.4,Math.max(.8,Math.round((z+delta)*100)/100)));
  const reset=()=>{setZoom(1);setPan({x:0,y:0});};
  const {width,height,shapes,zones,unplaced}=planGeometry(reference,floor,rooms);
  return <div className="fp-canvas reference-plan" tabIndex={0} aria-label="Schematic room layout. Use arrow keys to pan and plus or minus to zoom."
    onPointerDown={e=>{if(e.button!==0)return;dragged.current=false;drag.current={x:e.clientX,y:e.clientY,px:pan.x,py:pan.y};}}
    onPointerMove={e=>{const d=drag.current;if(!d)return;const dx=e.clientX-d.x,dy=e.clientY-d.y;if(Math.hypot(dx,dy)>5)dragged.current=true;if(dragged.current)setPan({x:d.px+dx,y:d.py+dy});}}
    onPointerUp={()=>{drag.current=null;}} onPointerLeave={()=>{drag.current=null;}} onPointerCancel={()=>{drag.current=null;}}
    onKeyDown={e=>{if(e.target!==e.currentTarget)return;const keys:Record<string,[number,number]>={ArrowUp:[0,40],ArrowDown:[0,-40],ArrowLeft:[40,0],ArrowRight:[-40,0]};if(keys[e.key]){e.preventDefault();move(...keys[e.key]);}else if(e.key==="+"||e.key==="="){e.preventDefault();scale(.2);}else if(e.key==="-"){e.preventDefault();scale(-.2);}}}>
    <div className="fp-viewport" style={{transform:"translate("+pan.x+"px, "+pan.y+"px) scale("+zoom+")"}}>
      <svg viewBox={"0 0 "+width+" "+height} role="group" aria-label="Registered room layout, schematic and not to scale">
        <rect className="fp-base" x={30} y={40} width={width-60} height={520}/>
        <rect className="fp-corridor" x={30} y={270} width={width-60} height={60}/>
        <line className="fp-corridor-line" x1={60} x2={width-60} y1={300} y2={300}/>
        <text className="fp-corridor-label" x={width/2} y={304} textAnchor="middle">SCHEMATIC · NOT TO SCALE</text>
        {zones.map(zone=><PlanZoneShape key={zone.label+"-"+zone.x+"-"+zone.y} zone={zone}/>)}
        {shapes.map((shape,i)=>{
          const {room,x,y,w,h,edge,doors}=shape;
          if(!room)return <g key={"outline-"+i} className="fp-zone open" aria-hidden="true"><rect x={x} y={y} width={w} height={h}/>{doors.map(d=><PlanDoor key={d} x={x+w*d} y={edge==="bottom"?y+h:y} edge={edge}/>)}</g>;
          const status=availability(room),tone=status==="clear"?"available":status==="conflict"?"reserved":status==="restricted"?"occupied":"unconfirmed";
          const activate=()=>{if(!dragged.current)onSelect(room.id);};
          return <g key={room.id} data-reference-room={room.id} className={"fp-room "+tone+(selected===room.id?" selected":"")} role="button" tabIndex={0} aria-label={room.code+" · "+room.name+" · "+availabilityLabel[status]} aria-pressed={selected===room.id} onClick={activate} onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();onSelect(room.id);}}}>
            <rect className="fp-room-shape" x={x} y={y} width={w} height={h}/>
            <rect className="fp-room-tint" x={x+6} y={y+6} width={Math.max(0,w-12)} height={h-12} rx={4}/>
            {doors.map(d=><PlanDoor key={d} x={x+w*d} y={edge==="bottom"?y+h:y} edge={edge}/>)}
            <text className="fp-room-code" x={x+w/2} y={y+h/2-5} textAnchor="middle" style={{fontSize:Math.max(8,Math.min(18,(w-18)/Math.max(1,room.code.length*.65)))}}>{room.code}</text>
            <text className="fp-room-seats" x={x+w/2} y={y+h/2+15} textAnchor="middle">{room.capacity===null?"Capacity unlisted":room.capacity+" seats"}</text>
            <title>{room.name+" · "+availabilityLabel[status]}</title>
          </g>;
        })}
        {unplaced>0&&<text className="fp-zone-label" x={width/2} y={593} textAnchor="middle">Registered rooms without a reference position</text>}
        {Array.from({length:12},(_,index)=><g key={index} aria-hidden="true"><line className="fp-window" x1={150+index*60} x2={184+index*60} y1={40} y2={40}/><line className="fp-window" x1={150+index*60} x2={184+index*60} y1={560} y2={560}/></g>)}
        {!rooms.length&&<text className="fp-zone-label" x={width/2} y={200} textAnchor="middle">No registered rooms on this floor</text>}
        <rect className="fp-outer" x={30} y={40} width={width-60} height={520}/>
      </svg>
    </div>
    <div className="fp-legend"><span><i className="available"/> No approved conflict</span><span><i className="reserved"/> Approved conflict</span><span><i className="occupied"/> Safety restricted</span><span><i className="reference-unconfirmed"/> Unconfirmed</span></div>
    <div className="fp-controls" onPointerDown={e=>e.stopPropagation()}>
      <div className="fp-pan" aria-label="Pan floor plan">
        <button className="up" onClick={()=>move(0,60)} aria-label="Pan up">↑</button><button className="left" onClick={()=>move(60,0)} aria-label="Pan left">←</button><button className="center" onClick={reset} aria-label="Reset view">⌗</button><button className="right" onClick={()=>move(-60,0)} aria-label="Pan right">→</button><button className="down" onClick={()=>move(0,-60)} aria-label="Pan down">↓</button>
      </div><div className="fp-zoom" aria-label="Zoom floor plan"><button onClick={()=>scale(.2)} aria-label="Zoom in">+</button><span>{Math.round(zoom*100)}%</span><button onClick={()=>scale(-.2)} aria-label="Zoom out">−</button></div>
    </div>
  </div>;
}
type Props={snapshot:Snapshot;fresh:boolean;interval:Interval|null;renderRoom:(room:Room)=>ReactNode;onListView:()=>void;onRegisteredSelect:(id:string)=>void};
export function CampusReferenceExplorer({snapshot,fresh,interval,renderRoom,onListView,onRegisteredSelect}:Props){
  const [id,setId]=useState<ReferenceId|null>(null),[stackFloor,setStackFloor]=useState<number|null>(null),[planFloor,setPlanFloor]=useState<number|null>(null);
  const [hover,setHover]=useState<ReferenceId|null>(null),[hoverFloor,setHoverFloor]=useState<number|null>(null);
  const [selectedRoom,setSelectedRoom]=useState<string|null>(null),[query,setQuery]=useState(""),[onlyClear,setOnlyClear]=useState(false);
  const items=useRef<Record<string,HTMLDivElement|null>>({});
  const listRef=useRef<HTMLDivElement>(null);
  const b=campusReference.find(r=>r.id===id),floors=b?referenceFloors(snapshot,b):[],linked=b?linkedBuilding(snapshot,b):undefined;
  const activeFloor=b&&planFloor!==null&&floors.includes(planFloor)?planFloor:null;
  const focusFloor=b&&stackFloor!==null&&floors.includes(stackFloor)?stackFloor:floors[0];
  const plan=b&&activeFloor!==null,focus=(b??campusReference[0]).point,spot=(campusReference.find(x=>x.id===hover)??b??campusReference[0]).point;
  const availability=(r:Room)=>intervalAvailability(snapshot,r,interval,fresh);
  const matches=(r:Room)=>!onlyClear||availability(r)==="clear";
  const q=query.trim().toLowerCase();
  const filtered=(r:Room)=>matches(r)&&(!q||[r.code,r.name,r.floor,b?.name,b?.short].join(" ").toLowerCase().includes(q));
  const rooms=b&&activeFloor!==null?referenceRooms(snapshot,b,activeFloor).filter(filtered):[];
  const count=(ref:ReferenceBuilding,f?:number)=>referenceRooms(snapshot,ref,f).filter(filtered).length;
  const clear=()=>{setId(null);setPlanFloor(null);setStackFloor(null);setSelectedRoom(null);setHover(null);};
  const openBuilding=(r:ReferenceBuilding)=>{setId(r.id);setStackFloor(r.floors[Math.min(1,r.floors.length-1)]);setPlanFloor(null);setSelectedRoom(null);setHover(null);setHoverFloor(null);const live=linkedBuilding(snapshot,r);if(live)onRegisteredSelect(live.id);};
  const openFloor=(f:number)=>{setStackFloor(f);setPlanFloor(f);setSelectedRoom(null);};
  const selectRoom=(roomId:string)=>{setSelectedRoom(roomId);requestAnimationFrame(()=>{const list=listRef.current,item=items.current[roomId];if(!list||!item)return;const top=item.getBoundingClientRect().top-list.getBoundingClientRect().top+list.scrollTop;list.scrollTo({top:Math.max(0,top-(list.clientHeight-item.clientHeight)/2),behavior:"auto"});});};
  const results=q?campusReference.flatMap(r=>{const matchedBuilding=[r.name,r.short,r.buildingType].join(" ").toLowerCase().includes(q);return referenceRooms(snapshot,r).filter(x=>matches(x)&&(matchedBuilding||[x.code,x.name,x.floor].join(" ").toLowerCase().includes(q))).map(room=>({r,room}));}):[];
  return <div className={"isometric-map refined-map campus-reference-explorer "+(b?"has-active-building ":"")+(plan?"is-plan-mode":b?"stack-mode":"")}>
    <div className="map-topbar"><div className="map-topbar-left">{b?<button type="button" className="map-back-btn icon-only" aria-label={plan?"Back to building":"Back to campus map"} onClick={()=>{if(plan){setPlanFloor(null);setSelectedRoom(null);}else clear();}}>←</button>:<span className="map-campus-title">QCU San Bartolome</span>}</div>
      <div className="map-topbar-controls"><label className="map-search-box"><span aria-hidden="true">⌕</span><input aria-label="Search campus rooms and buildings" placeholder="Search room or building..." value={query} onChange={e=>setQuery(e.target.value)}/>{query&&<button type="button" className="map-search-clear" aria-label="Clear search" onClick={()=>setQuery("")}>×</button>}</label>
      <button type="button" className={"map-filter-btn "+(onlyClear?"active":"")} aria-pressed={onlyClear} onClick={()=>setOnlyClear(v=>!v)}><span className="live-dot"/> Available</button><button type="button" className="map-filter-btn" onClick={onListView}>☷ List</button></div>
    </div>
    <p className="reference-map-note">Campus reference from the supplied AvailaRoom design. Pins and floor layouts are illustrative; registered rooms, availability and actions use live inventory.</p>
    {q&&<div className="map-search-results" role="region" aria-label="Campus search results"><div className="map-search-results-head"><span>{results.length} matching registered rooms</span><button type="button" className="text-link" onClick={()=>setQuery("")}>Clear</button></div><div className="map-search-results-list">
      {campusReference.filter(r=>[r.short,r.name].join(" ").toLowerCase().includes(q)).map(r=><button key={r.id} type="button" className="map-search-result-item" onClick={()=>{openBuilding(r);setQuery("");}}><b>{r.name}</b><small>Explore reference floors</small></button>)}
      {results.slice(0,16).map(({r,room})=><button key={room.id} type="button" className="map-search-result-item" onClick={()=>{openBuilding(r);openFloor(room.floor);setSelectedRoom(room.id);setQuery("");}}><span className="map-search-result-main"><b>{room.code} · {room.name}</b><small>{r.name} · {floorName(room.floor)}</small></span><span>{availabilityLabel[availability(room)]}</span></button>)}
    </div></div>}
    <div className="map-stage-body">
      {!plan&&<div className={"isometric-map-world "+(b?"focus-"+b.id:"")}>
        <div className={"map-backdrop "+(hover&&!b?"is-spotlit":"")} style={{"--focus-x":focus.x+"%","--focus-y":focus.y+"%","--spot-x":spot.x+"%","--spot-y":spot.y+"%"} as CSSProperties}>
          <img className="map-backdrop-img" src={aerial} alt="QCU San Bartolome campus aerial reference" draggable={false}/><span className="map-spotlight" aria-hidden="true"/>
          {!b&&<div className="campus-pins">{campusReference.map((r,i)=><button key={r.id} type="button" data-reference-pin={r.id} className={"campus-pin place-"+r.point.place+" pin-"+r.point.align+(hover===r.id?" is-hovered":hover?" is-dimmed":"")} style={{"--x":r.point.x+"%","--y":r.point.y+"%","--i":i} as CSSProperties} aria-label={"Explore reference building "+r.name} onPointerEnter={()=>setHover(r.id)} onPointerLeave={()=>setHover(null)} onFocus={()=>setHover(r.id)} onBlur={()=>setHover(null)} onClick={()=>openBuilding(r)}>
            <span className="campus-pin-beacon"><span className="campus-pin-pulse" aria-hidden="true"/><BuildingIcon/><em>{r.short}</em></span><span className="campus-pin-label"><b>{r.name}</b><small>{r.floors.length} levels</small></span>
            <span className="campus-pin-card" aria-hidden="true"><span className="campus-pin-media"><img src={photos[r.id]} alt=""/><span className="campus-pin-floors">{r.floors.length} levels</span></span><span className="campus-pin-body"><small>{r.buildingType}</small><b>{r.name}</b><span className="campus-pin-stats"><span>{referenceRooms(snapshot,r).length} registered rooms</span></span><span className="campus-pin-cta">Explore floors →</span></span></span>
          </button>)}</div>}
        </div>
        {b&&<div className="campus-ground real-satellite-ground"><IsometricBuilding building={{...b,floors:[...b.floors]}} active selectedFloor={focusFloor??null} hoveredFloor={hoverFloor} isFloorDimmed={f=>Boolean(q||onlyClear)&&count(b,f)===0} roomsAtFloor={f=>referenceRooms(snapshot,b,f).map(r=>({name:r.code}))} onActivate={clear} onFloor={f=>focusFloor===f?openFloor(f):setStackFloor(f)} onFloorHover={setHoverFloor}/></div>}
      </div>}
      {!b&&<div className="map-building-dock" role="navigation" aria-label="Reference campus buildings">{campusReference.map(r=><button type="button" key={r.id} className={hover===r.id?"is-hovered":""} onPointerEnter={()=>setHover(r.id)} onPointerLeave={()=>setHover(null)} onClick={()=>openBuilding(r)} aria-label={"Open "+r.name}><img src={photos[r.id]} alt=""/><span><b>{r.short}</b><small>{r.floors.length} levels</small></span></button>)}</div>}
      {b&&!plan&&<><nav className="stack-floor-rail" aria-label={b.name+" floor selector"}><span className="rail-line" aria-hidden="true"/>{[...floors].reverse().map(f=><button key={f} type="button" className={focusFloor===f?"active":""} aria-pressed={focusFloor===f} onClick={()=>setStackFloor(f)}><i/>{floorName(f)}</button>)}</nav>
        <aside className="building-inspector"><div className="inspector-photo-banner"><img src={photos[b.id]} alt={b.name}/><div className="inspector-photo-overlay"/><div className="inspector-photo-title"><h3>{b.name}</h3><p>{b.buildingType}</p></div></div><section><div className="inspector-floor-list">{[...floors].reverse().map(f=><button key={f} type="button" className={focusFloor===f?"active":""} aria-pressed={focusFloor===f} onClick={()=>setStackFloor(f)}><i/><b>{floorName(f)}</b><span>{count(b,f)} registered</span></button>)}</div></section>
          <button type="button" className="view-floor-plan" onClick={()=>openFloor(focusFloor)} disabled={focusFloor===undefined}>Open {focusFloor===undefined?"floor":floorName(focusFloor)} plan →</button></aside></>}
      {plan&&b&&activeFloor!==null&&<div className="plan-layout-grid"><nav className="mini-floor-stack" aria-label={b.name+" floors"}><div className="mini-stack-list">{[...floors].reverse().map(f=><button key={f} type="button" className={"mini-floor tone-"+b.tone+(activeFloor===f?" selected":"")} aria-label={referenceFloorLabel(b,f)} aria-pressed={activeFloor===f} onClick={()=>openFloor(f)}><span className="mini-slab"/><b>{floorCode(f)}</b></button>)}</div><button type="button" className="mini-stack-exit" onClick={clear}>Campus</button></nav>
        <section className="floor-plan-stage" aria-label="Reference floor plan"><header className="fp-stage-head"><h3>{b.short} · {referenceFloorLabel(b,activeFloor)}</h3><div className="fp-floor-switcher" role="group" aria-label="Switch floor">{floors.map(f=><button type="button" key={f} className={f===activeFloor?"active":""} aria-pressed={f===activeFloor} onClick={()=>openFloor(f)}>{floorCode(f)}</button>)}</div></header>
          <ReferencePlan key={b.id+"-"+activeFloor} reference={b} floor={activeFloor} rooms={rooms} availability={availability} selected={selectedRoom} onSelect={selectRoom}/><p className="reference-map-note">Room arrangement is schematic, not an architectural or evacuation plan.</p>
        </section><aside className="floor-room-panel"><div className="floor-panel-head"><h3>Rooms on {floorCode(activeFloor)}</h3><button type="button" aria-label="Back to building" onClick={()=>{setPlanFloor(null);setSelectedRoom(null);}}>×</button></div>
          <div className="floor-reference-gallery">{floorPhotos(b,activeFloor).map((photo,i)=><figure className={i===0?"primary":""} key={photo.label}><img src={photo.src} alt={photo.label}/><figcaption>{photo.label}</figcaption></figure>)}</div>
          <div className="floor-room-list reference-live-rooms" ref={listRef}>{rooms.length?rooms.map(room=><div key={room.id} ref={el=>{items.current[room.id]=el;}} data-reference-room-card={room.id} className={selectedRoom===room.id?"reference-room-selected":""}><button type="button" className="btn btn-ghost ops-action reference-locate" aria-pressed={selectedRoom===room.id} onClick={()=>setSelectedRoom(room.id)}>Locate {room.code} on plan</button>{renderRoom(room)}</div>):<p className="no-map-results">{linked?(q||onlyClear?"No registered rooms match these filters.":"No active registered rooms on this floor."):"This reference building has no uniquely matched active inventory record. An administrator can register the building and its actual rooms."}</p>}</div>
        </aside></div>}
    </div>
  </div>;
}
