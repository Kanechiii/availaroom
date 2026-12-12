import { Icon } from "../Icon";
import { campusBuildings, referenceBuilding, type CampusBuilding } from "../campusBuildings";
import { BuildingPhoto, CampusPinCard } from "../CampusPinCard";
import { useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import type { AppRole } from "../auth/types";
import aerial from "../assets/qcu-campus-drone-map.jpg";
import { conditionLabel, formatCampusTime, isReferenceCampus, type Building, type Command, type Room, type Snapshot } from "./model";
import { activeBuildings, buildingFloorLevels, floorLabel, floorSummary, mapRoomSelection, mapRooms, roomLevels, parsePoint, pointFromImage, supportsMapEditing, verifiedPoint } from "./campus-map-utils";
import { intervalAvailability, type Interval } from "./availability";

export type BuildingViewProps = {
  building: CampusBuilding;
  levels: number[];
  initialRoomId?: string;
  rooms: Room[];
  floor: string;
  setFloor: (floor: string) => void;
  availability: (room: Room) => ReturnType<typeof intervalAvailability>;
  occupiedNow: (room: Room) => boolean;
  renderRoom: (room: Room) => ReactNode;
  reserve?: (id: string) => void;
  back: () => void;
};
export type BuildingViewComponent = React.ComponentType<BuildingViewProps>;
type Props={reserve?: (id: string) => void;BuildingView:BuildingViewComponent;initialRoomId?:string;snapshot:Snapshot;role:AppRole;now:number;fresh:boolean;disabled:boolean;interval:Interval|null;renderRoom:(r:Room,mode?:"plan")=>ReactNode;confirm:(command:Command,title:string,description:string)=>void};
type Draft={id:string;version:number;x:string;y:string;verified:boolean};
const button="btn btn-ghost ops-action";
function BuildingIcon(){return <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M3 21h18M5 21V3h10v18m0-13h4v13M8 7h4M8 11h4M8 15h4M9 21v-3h2v3"/></svg>;}
export function CampusMap({BuildingView,reserve,snapshot,role,now,fresh,disabled,interval,renderRoom,confirm,initialRoomId}:Props){
  const [initial]=useState(()=>mapRoomSelection(snapshot,initialRoomId));
  const [selected,setSelected]=useState(initial?.building??"");
  const [floor,setFloor]=useState(initial?.floor??"");
  const [previewId, setPreviewId] = useState<string | null>(null);
  const detailsRef = useRef<HTMLElement>(null);
  const [query,setQuery]=useState("");
  const [draft,setDraft]=useState<Draft|null>(null);
  const [imageReady,setImageReady]=useState(false);
  const [imageError,setImageError]=useState(false);
  const [error,setError]=useState("");
  const buildings=activeBuildings(snapshot);
  const referenceBuildings=buildings.filter(b=>isReferenceCampus(b.campus_name));
  const pins = referenceBuildings.flatMap(building => {
    const point = verifiedPoint(building);
    if (!point) return [];
    const reference = referenceBuilding(building);
    const levels = buildingFloorLevels(snapshot, building);
    const buildingRooms = mapRooms(snapshot, building.id, "");
    const statuses = buildingRooms.map(room => intervalAvailability(snapshot, room, interval, fresh));
    const available = fresh && interval && !statuses.includes("unconfirmed")
      ? statuses.filter(status => status === "clear").length : null;
    return [{ building, point, reference, levels, roomCount: buildingRooms.length, available }];
  }).sort((a, b) => {
    const order = (pin: typeof a) => pin.reference ? campusBuildings.indexOf(pin.reference) : campusBuildings.length;
    return order(a) - order(b);
  });
  const current=buildings.find(b=>b.id===selected);
  const reference = current && referenceBuilding(current);
  const [listView, setListView] = useState(false);
  const returnControl = useRef<HTMLButtonElement | null>(null);
  const currentPoint=current?verifiedPoint(current):null;
  const allRooms=current?mapRooms(snapshot,current.id,""):[];
  const floors=roomLevels(allRooms);
  const visibleFloor=floors.includes(Number(floor))?floor:"";
  const rooms=visibleFloor?allRooms.filter(room=>String(room.floor)===visibleFloor):allRooms;
  const availableCount=(id:string)=>mapRooms(snapshot,id,"").filter(r=>intervalAvailability(snapshot,r,interval,fresh)==="clear").length;
  const select=(id:string)=>{setPreviewId(null);setSelected(id);setFloor("");setDraft(null);setError("");};
  const explore = (id: string, trigger: HTMLButtonElement) => {
    returnControl.current = trigger;
    select(id);
    requestAnimationFrame(() => {
      const details = detailsRef.current;
      details?.focus({ preventScroll: true });
      details?.scrollIntoView({ block: "start", behavior: "instant" });
    });
  };
  const previewEvents = (id: string) => ({
    onPointerEnter: (event: React.PointerEvent<HTMLButtonElement>) => {
      if (event.pointerType !== "touch") setPreviewId(id);
    },
    onPointerLeave: () => setPreviewId(active => active === id ? null : active),
    onFocus: (event: React.FocusEvent<HTMLButtonElement>) => {
      if (event.currentTarget.matches(":focus-visible")) setPreviewId(id);
    },
    onBlur: () => setPreviewId(active => active === id ? null : active),
    onKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>) => {
      if (event.key === "Escape") setPreviewId(null);
    },
  });
  const edit=(b:Building)=>{
    if(disabled||!fresh||!supportsMapEditing(b)||!imageReady)return;
    setPreviewId(null);
    const point=verifiedPoint(b);
    setDraft({id:b.id,version:b.inventory_version!,x:point?String(point.x):"",y:point?String(point.y):"",verified:false});setError("");
  };
  const editing=draft&&current&&draft.id===current.id;
  const activePin = !editing && imageReady ? pins.find(p => p.building.id === previewId) : undefined;
  const stale=!!draft&&(!current||current.inventory_version!==draft.version||!supportsMapEditing(current));
  const preview=editing?parsePoint(draft.x,draft.y):null;
  const save=(e:FormEvent)=>{
    e.preventDefault();setError("");
    if(!draft||!current||stale||disabled||!fresh||!imageReady)return;
    const point=parsePoint(draft.x,draft.y);
    if(!point||!draft.verified){setError("Choose a position and confirm the reference before saving.");return;}
    confirm({kind:"map-position",id:current.id,version:draft.version,x:point.x,y:point.y,verified:true},"Publish verified map position?","Confirm this anchor against authorized campus information for "+current.name+". It locates the building on the aerial reference, not a walking route.");
    if (reference) select(""); else setDraft(null);
  };
  const matches=buildings.filter(b=>[b.code,referenceBuilding(b)?.short,b.name,b.campus_name].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const showExplorer = !!reference && !editing;
  const showList = !showExplorer && (listView || !pins.length || imageError || buildings.length > pins.length);
  const backToCampus = () => {
    select("");
    requestAnimationFrame(() => {
      const trigger = returnControl.current;
      if (trigger?.isConnected && trigger.getClientRects().length) trigger.focus();
      else document.querySelector<HTMLButtonElement>(".ops-map-dock button, .ops-map-building")?.focus();
    });
  };
  const pinActions = (building: Building) => {
    const point = verifiedPoint(building);
    return <>
          {role==="admin"&&isReferenceCampus(building.campus_name)&&<div className="ops-actions">
            <button type="button" className={button} data-map-edit disabled={disabled||!fresh||!supportsMapEditing(building)||!imageReady} onClick={()=>{select(building.id);edit(building);requestAnimationFrame(()=>detailsRef.current?.scrollIntoView({block:"nearest"}));}}>{point?"Move or verify pin":"Verify map position"}</button>
            {point&&<button type="button" className={button} data-map-clear disabled={disabled||!fresh||!supportsMapEditing(building)} onClick={()=>{setDraft(null);confirm({kind:"map-position",id:building.id,version:building.inventory_version!,x:null,y:null,verified:false},"Remove map position?","The building stays in the directory, but no pin is shown until verified again.");}}>Remove pin</button>}
          </div>}
          {role==="admin"&&isReferenceCampus(building.campus_name)&&!supportsMapEditing(building)&&<p className="ops-muted">Map position editing is unavailable. Refresh campus records or contact campus support.</p>}
    </>;
  };
  return <section className="ops-panel ops-campus-map">
    {!showExplorer && <header className="ops-map-toolbar"><h2>Quezon City University - San Bartolome Campus</h2>
      {!editing && pins.length > 0 && !imageError && <div className="view-switch" role="group" aria-label="Building view">
        {(["Map", "List"] as const).map(label => <button key={label} type="button" className={listView === (label === "List") ? "active" : ""}
          aria-pressed={listView === (label === "List")} onClick={() => setListView(label === "List")}><Icon name={label === "Map" ? "map" : "list"} size={16}/>{label}</button>)}
      </div>}
    </header>}
    {!fresh&&<p className="ops-status ops-warning">Showing last known locations. Availability cannot be confirmed until the database is refreshed.</p>}
    {referenceBuildings.length>0?<div className="ops-map-frame" hidden={showExplorer || (listView && !editing)} data-dock-below={pins.some(p => p.point.y > 78)}>
      <div className="ops-map-stage" data-image-loading={!imageReady&&!imageError} aria-busy={!imageReady&&!imageError}>
        {!imageReady&&!imageError&&<span className="ops-skeleton-block ops-map-image-skeleton" aria-hidden="true"/>}
        {imageError?<p className="ops-empty">The aerial reference could not be loaded. Use the building list below.</p>:<img src={aerial} width={1376} height={768} draggable={false} alt="Aerial view of QCU San Bartolome Campus" onLoad={()=>setImageReady(true)} onError={()=>{setImageReady(false);setImageError(true);}}/>}
        {imageReady && <span className="map-spotlight" aria-hidden="true" data-active={!!activePin}
          style={{ "--spot-x": (activePin?.point.x ?? 50) + "%", "--spot-y": (activePin?.point.y ?? 50) + "%" } as CSSProperties} />}
        {imageReady&&<div className="ops-map-pins" aria-label="Verified building positions">
          {editing&&!stale&&!disabled&&<div className="ops-map-pick" aria-hidden="true" onClick={e=>{
            const point=pointFromImage(e.clientX,e.clientY,e.currentTarget.getBoundingClientRect());
            if(point)setDraft(old=>old?{...old,x:String(point.x),y:String(point.y),verified:false}:old);
          }}/>}
          {pins.map(({ building, point, reference, levels, roomCount, available }, index) => {
            const active = activePin?.building.id === building.id;
            const floorsText = floorSummary(levels);
            const above = point.y >= 42;
            const offset = point.x < 32 ? 22 : point.x > 68 ? 78 : 50;
            return (
              <button key={building.id} type="button" data-map-pin={building.id}
                className={`ops-map-pin campus-pin place-${above ? "above" : "below"} ${active ? "is-hovered" : activePin ? "is-dimmed" : ""}`}
                style={{ left: point.x + "%", top: point.y + "%", "--i": index,
                  "--anchor-x": point.x + "cqw", "--card-offset": offset / 100 } as CSSProperties}
                aria-label={"Select mapped building " + building.name} aria-pressed={selected === building.id}
                aria-describedby={active ? "campus-preview-description" : undefined}
                disabled={!!editing} {...previewEvents(building.id)} onClick={e => explore(building.id, e.currentTarget)}>
                <span className="ops-pin-origin">
                  <span className="campus-pin-beacon">
                    <span className="campus-pin-pulse" aria-hidden="true" />
                    <BuildingIcon /><em>{reference?.short ?? building.code}</em>
                  </span>
                  <span className="campus-pin-label ops-map-pin-label" aria-hidden="true" data-above={point.y > 75}
                    data-align={point.x < 15 ? "left" : point.x > 85 ? "right" : "center"}>
                    <b>{building.name}</b><small>{floorsText}</small>
                  </span>
                  <CampusPinCard name={building.name} category={reference?.buildingType ?? building.campus_name}
                    photo={reference?.photo} summary={reference?.summary} floors={floorsText}
                    rooms={roomCount} available={available}
                    arrow={<span aria-hidden="true">→</span>} />
                </span>
              </button>
            );
          })}
          {preview&&<span className="ops-map-preview" aria-hidden="true" style={{left:preview.x+"%",top:preview.y+"%"}}>+</span>}
        </div>}
      </div>
      {imageReady && !editing && pins.length > 0 && (
        <nav className="map-building-dock ops-map-dock" aria-label="Mapped buildings">
          {pins.map(({ building, reference, levels }, index) => (
            <button key={building.id} type="button" data-map-shortcut={building.id}
              style={{ "--i": index } as CSSProperties}
              className={activePin?.building.id === building.id ? "is-hovered" : ""}
              aria-label={"Explore floors in " + building.name} aria-pressed={selected === building.id}
              {...previewEvents(building.id)} onClick={e => explore(building.id, e.currentTarget)}>
              <BuildingPhoto src={reference?.photo} />
              <span><b>{reference?.short ?? building.code}</b>{levels.length > 0 && <small>{levels.length}F</small>}</span>
            </button>
          ))}
        </nav>
      )}
      {activePin && <span id="campus-preview-description" className="sr-only">
        {floorSummary(activePin.levels)}. {activePin.roomCount} registered rooms.
        {activePin.available !== null ? activePin.available + " available for the next hour." : "Availability unconfirmed."}
        Activate to explore floors.
      </span>}
      {!pins.length&&<p className="ops-muted">No verified positions yet. Select a registered building from the list.</p>}
    </div>:<p className="ops-empty">No mapped campus buildings. Browse registered buildings below.</p>}
    <div className="ops-map-body">
      <section hidden={!showList} className="ops-map-building-list" aria-label="Registered buildings">
        <label>Find a building<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Building or campus"/></label>
        <div className="ops-campus-building-grid">{matches.length?matches.map(b=>{
          const pinIndex=pins.findIndex(p=>p.building.id===b.id);
          return <div key={b.id} className="ops-directory-entry">
            <button type="button" className="ops-map-building" data-map-building={b.id} aria-pressed={selected===b.id} onClick={e=>explore(b.id,e.currentTarget)}>
            <span className="ops-map-number"><BuildingIcon/></span><span><strong>{b.name}</strong><small>{referenceBuilding(b)?.short ?? b.code} · {floorSummary(buildingFloorLevels(snapshot,b))}</small><small>{mapRooms(snapshot,b.id,"").length} rooms{pinIndex<0&&role==="admin"?" · No map pin":""}</small></span>
            </button>
            {showList && role === "admin" && referenceBuilding(b) && isReferenceCampus(b.campus_name) &&
              <details className="ops-pin-settings"><summary>Map settings</summary>{pinActions(b)}</details>}
          </div>;
        }):<p className="ops-empty">{buildings.length?"No matching buildings.":"No active campus inventory."}</p>}</div>
      </section>
      <section hidden={!current} ref={detailsRef} tabIndex={-1} className="ops-map-details" aria-label="Selected building">
        {current?<><header><h3>{reference?.short ?? current.code} · {current.name}</h3><p hidden={showExplorer} className="ops-muted">{current.campus_name}{role==="admin"?(currentPoint&&current.map_verified_at?" · Position verified "+formatCampusTime(current.map_verified_at)+" PHT":" · No map pin"):""}</p></header>
          {reference && !editing && <BuildingView key={current.id} building={reference} levels={floors} rooms={allRooms}
            initialRoomId={initial?.building === current.id && initial.floor === floor ? initial.roomId : undefined}
            floor={floor} setFloor={setFloor} availability={room => intervalAvailability(snapshot, room, interval, fresh)}
            occupiedNow={room => fresh && conditionLabel(snapshot.conditions.find(check => check.room_id === room.id),now) === "Verified occupied"}
            renderRoom={room=>renderRoom(room,"plan")} reserve={disabled ? undefined : reserve}
            back={backToCampus} />}
          {!reference && pinActions(current)}
          {editing&&<form className="ops-form ops-map-editor" onSubmit={save}><h3>Verify image anchor</h3><p className="ops-muted">Click the reference image or enter percentages from its left and top edges. Confirm against an authorized campus source.</p>
            <div className="ops-two"><label>Horizontal position (%)<input data-map-x type="number" min={0} max={100} step="any" required value={draft.x} onChange={e=>setDraft({...draft,x:e.target.value,verified:false})}/></label><label>Vertical position (%)<input data-map-y type="number" min={0} max={100} step="any" required value={draft.y} onChange={e=>setDraft({...draft,y:e.target.value,verified:false})}/></label></div>
            <label className="ops-map-verify"><input type="checkbox" checked={draft.verified} onChange={e=>setDraft({...draft,verified:e.target.checked})}/> I verified this position against authorized campus information.</label>
            {(error||stale)&&<p role="alert" className="ops-reason">{stale?"The building changed. Cancel and reopen the editor.":error}</p>}
            <div className="ops-actions"><button type="button" className={button} onClick={()=>reference ? select("") : setDraft(null)}>Cancel</button><button type="submit" className="btn btn-primary ops-action" disabled={disabled||!fresh||stale||!imageReady||!preview||!draft.verified}>Review and save pin</button></div>
          </form>}
          {!showExplorer && floors.length>0 && <label>Floor<select value={visibleFloor} onChange={e=>setFloor(e.target.value)}><option value="">All registered floors</option>{floors.map(f=><option key={f} value={String(f)}>{floorLabel(f)}</option>)}</select></label>}
          {initial?.building===current.id&&initial.floor===floor&&allRooms.some(r=>r.id===initial.roomId)&&<p className="ops-map-located">Selected room: {allRooms.find(r=>r.id===initial.roomId)?.code}</p>}
          <p hidden={showExplorer} className="ops-muted">{allRooms.length} registered rooms{fresh&&interval?" · "+availableCount(current.id)+" available for the next hour":""}</p>
        </>:<p className="ops-empty">Choose a building pin or a building from the list to view its registered floors and rooms.</p>}
      </section>
    </div>

    {current&&!showExplorer&&<section className="ops-map-rooms" aria-label="Rooms in selected building"><h3>{visibleFloor?floorLabel(Number(visibleFloor)):"All floors"} · {current.name}</h3>{rooms.length?<div className="ops-room-grid">{rooms.map(room => <div key={room.id} id={"map-room-" + room.id} tabIndex={-1}>{renderRoom(room)}</div>)}</div>:<p className="ops-empty">No active rooms on the selected floor.</p>}</section>}
  </section>;
}
