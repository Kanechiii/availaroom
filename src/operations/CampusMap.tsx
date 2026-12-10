import { useState, type FormEvent, type ReactNode } from "react";
import type { AppRole } from "../auth/types";
import aerial from "../assets/qcu-campus-drone-map.jpg";
import { formatCampusTime, isReferenceCampus, type Building, type Command, type Room, type Snapshot } from "./model";
import { activeBuildings, buildingFloorLevels, floorLabel, floorSummary, mapRoomSelection, mapRooms, parsePoint, pointFromImage, supportsMapEditing, verifiedPoint } from "./campusMap";
import { intervalAvailability, type Interval } from "./availability";

type Props={initialRoomId?:string;snapshot:Snapshot;role:AppRole;fresh:boolean;disabled:boolean;interval:Interval|null;renderRoom:(r:Room)=>ReactNode;timeControls:ReactNode;confirm:(command:Command,title:string,description:string)=>void};
type Draft={id:string;version:number;x:string;y:string;verified:boolean};
const button="btn btn-ghost ops-action";
function BuildingIcon(){return <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M3 21h18M5 21V3h10v18m0-13h4v13M8 7h4M8 11h4M8 15h4M9 21v-3h2v3"/></svg>;}
export function CampusMap({snapshot,role,fresh,disabled,interval,renderRoom,timeControls,confirm,initialRoomId}:Props){
  const [initial]=useState(()=>mapRoomSelection(snapshot,initialRoomId));
  const [selected,setSelected]=useState(initial?.building??"");
  const [floor,setFloor]=useState(initial?.floor??"");
  const [query,setQuery]=useState("");
  const [draft,setDraft]=useState<Draft|null>(null);
  const [imageReady,setImageReady]=useState(false);
  const [imageError,setImageError]=useState(false);
  const [error,setError]=useState("");
  const buildings=activeBuildings(snapshot);
  const referenceBuildings=buildings.filter(b=>isReferenceCampus(b.campus_name));
  const pins=referenceBuildings.flatMap(b=>{const point=verifiedPoint(b);return point?[{building:b,point}]:[]});
  const current=buildings.find(b=>b.id===selected);
  const currentPoint=current?verifiedPoint(current):null;
  const rooms=current?mapRooms(snapshot,current.id,floor):[];
  const allRooms=current?mapRooms(snapshot,current.id,""):[];
  const floors=current?buildingFloorLevels(snapshot,current):[];
  const availableCount=(id:string)=>mapRooms(snapshot,id,"").filter(r=>intervalAvailability(snapshot,r,interval,fresh)==="clear").length;
  const select=(id:string)=>{setSelected(id);setFloor("");setDraft(null);setError("");};
  const edit=(b:Building)=>{
    if(disabled||!fresh||!supportsMapEditing(b)||!imageReady)return;
    const point=verifiedPoint(b);
    setDraft({id:b.id,version:b.inventory_version!,x:point?String(point.x):"",y:point?String(point.y):"",verified:false});setError("");
  };
  const editing=draft&&current&&draft.id===current.id;
  const stale=!!draft&&(!current||current.inventory_version!==draft.version||!supportsMapEditing(current));
  const preview=editing?parsePoint(draft.x,draft.y):null;
  const save=(e:FormEvent)=>{
    e.preventDefault();setError("");
    if(!draft||!current||stale||disabled||!fresh||!imageReady)return;
    const point=parsePoint(draft.x,draft.y);
    if(!point||!draft.verified){setError("Choose a position and confirm the reference before saving.");return;}
    confirm({kind:"map-position",id:current.id,version:draft.version,x:point.x,y:point.y,verified:true},"Publish verified map position?","Confirm this anchor against authorized campus information for "+current.name+". It locates the building on the aerial reference, not a walking route.");
    setDraft(null);
  };
  const matches=buildings.filter(b=>[b.code,b.name,b.campus_name].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  return <section className="ops-panel ops-campus-map">
    <header><h2>Campus map</h2><p>Explore campus buildings and floors. Select a building to browse rooms and check availability for your chosen time.</p></header>
    {!fresh&&<p className="ops-status ops-warning">Showing last known locations. Availability cannot be confirmed until the database is refreshed.</p>}
    <div className="ops-map-heading"><div><h3>QCU San Bartolome Campus</h3><p className="ops-muted">Building locations only · not a walking, floor-plan or evacuation map.</p></div><span className="ops-pill">{pins.length} mapped {pins.length===1?"building":"buildings"}</span></div>
    {referenceBuildings.length>0?<div className="ops-map-frame">
      <div className="ops-map-stage" data-image-loading={!imageReady&&!imageError} aria-busy={!imageReady&&!imageError}>
        {!imageReady&&!imageError&&<span className="ops-skeleton-block ops-map-image-skeleton" aria-hidden="true"/>}
        {imageError?<p className="ops-empty">The aerial reference could not be loaded. Use the building list below.</p>:<img src={aerial} width={1376} height={768} draggable={false} alt="Aerial view of QCU San Bartolome Campus" onLoad={()=>setImageReady(true)} onError={()=>{setImageReady(false);setImageError(true);}}/>}
        {imageReady&&<div className="ops-map-pins" aria-label="Verified building positions">
          {editing&&!stale&&!disabled&&<div className="ops-map-pick" aria-hidden="true" onClick={e=>{
            const point=pointFromImage(e.clientX,e.clientY,e.currentTarget.getBoundingClientRect());
            if(point)setDraft(old=>old?{...old,x:String(point.x),y:String(point.y),verified:false}:old);
          }}/>}
          {pins.map(({building:b,point})=><button key={b.id} type="button" className="ops-map-pin" data-map-pin={b.id} style={{left:point.x+"%",top:point.y+"%"}} aria-label={"Select mapped building "+b.name} aria-pressed={selected===b.id} title={b.name} data-label-side={point.y>75?"above":"below"} data-label-align={point.x<18?"left":point.x>82?"right":"center"} disabled={!!editing} onClick={()=>select(b.id)}><BuildingIcon/><span className="ops-map-pin-label" aria-hidden="true"><strong>{b.name}</strong><small>{floorSummary(buildingFloorLevels(snapshot,b))}</small></span></button>)}
          {preview&&<span className="ops-map-preview" aria-hidden="true" style={{left:preview.x+"%",top:preview.y+"%"}}>+</span>}
        </div>}
      </div>
      {!pins.length&&<p className="ops-muted">No verified positions yet. Select a registered building from the list.</p>}
    </div>:<p className="ops-empty">No active buildings are registered under San Bartolome Campus. Other campus records remain in the directory below.</p>}
    <div className="ops-map-body">
      <section className="ops-map-building-list" aria-label="Registered buildings">
        <label>Find a building<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Building or campus"/></label>
        <div className="ops-campus-building-grid">{matches.length?matches.map(b=>{
          const pinIndex=pins.findIndex(p=>p.building.id===b.id);
          return <button key={b.id} type="button" className="ops-map-building" data-map-building={b.id} aria-pressed={selected===b.id} onClick={()=>select(b.id)}>
            <span className="ops-map-number"><BuildingIcon/></span><span><strong>{b.name}</strong><small>{b.code} · {floorSummary(buildingFloorLevels(snapshot,b))}</small><small>{mapRooms(snapshot,b.id,"").length} rooms{pinIndex<0&&role==="admin"?" · No map pin":""}</small></span>
          </button>;
        }):<p className="ops-empty">{buildings.length?"No matching buildings.":"No active campus inventory."}</p>}</div>
      </section>
      <section className="ops-map-details" aria-label="Selected building">
        {current?<><header><h3>{current.code} · {current.name}</h3><p className="ops-muted">{current.campus_name}{role==="admin"?(currentPoint&&current.map_verified_at?" · Position verified "+formatCampusTime(current.map_verified_at)+" PHT":" · No map pin"):""}</p></header>
          {role==="admin"&&isReferenceCampus(current.campus_name)&&<div className="ops-actions">
            <button type="button" className={button} data-map-edit disabled={disabled||!fresh||!supportsMapEditing(current)||!imageReady} onClick={()=>edit(current)}>{currentPoint?"Correct or re-verify position":"Verify map position"}</button>
            {currentPoint&&<button type="button" className={button} data-map-clear disabled={disabled||!fresh||!supportsMapEditing(current)} onClick={()=>{setDraft(null);confirm({kind:"map-position",id:current.id,version:current.inventory_version!,x:null,y:null,verified:false},"Remove map position?","The building stays in the directory, but no pin is shown until verified again.");}}>Remove pin</button>}
          </div>}
          {role==="admin"&&isReferenceCampus(current.campus_name)&&!supportsMapEditing(current)&&<p className="ops-muted">Map position editing is unavailable. Refresh campus records or contact campus support.</p>}
          {editing&&<form className="ops-form ops-map-editor" onSubmit={save}><h3>Verify image anchor</h3><p className="ops-muted">Click the reference image or enter percentages from its left and top edges. Confirm against an authorized campus source.</p>
            <div className="ops-two"><label>Horizontal position (%)<input data-map-x type="number" min={0} max={100} step="any" required value={draft.x} onChange={e=>setDraft({...draft,x:e.target.value,verified:false})}/></label><label>Vertical position (%)<input data-map-y type="number" min={0} max={100} step="any" required value={draft.y} onChange={e=>setDraft({...draft,y:e.target.value,verified:false})}/></label></div>
            <label className="ops-map-verify"><input type="checkbox" checked={draft.verified} onChange={e=>setDraft({...draft,verified:e.target.checked})}/> I verified this position against authorized campus information.</label>
            {(error||stale)&&<p role="alert" className="ops-reason">{stale?"The building changed. Cancel and reopen the editor.":error}</p>}
            <div className="ops-actions"><button type="button" className={button} onClick={()=>setDraft(null)}>Cancel</button><button type="submit" className="btn btn-primary ops-action" disabled={disabled||!fresh||stale||!imageReady||!preview||!draft.verified}>Review and save pin</button></div>
          </form>}
          <label>Floor<select value={floor} onChange={e=>setFloor(e.target.value)}><option value="">All registered floors</option>{floors.map(f=><option key={f} value={String(f)}>{floorLabel(f)}</option>)}</select></label>
          {initial?.building===current.id&&initial.floor===floor&&allRooms.some(r=>r.id===initial.roomId)&&<p className="ops-map-located">Selected room: {allRooms.find(r=>r.id===initial.roomId)?.code}</p>}
          <p className="ops-muted">{allRooms.length} registered rooms{fresh&&interval?" · "+availableCount(current.id)+" without approved conflict in selected interval":""}</p>
        </>:<p className="ops-empty">Choose a building pin or a building from the list to view its registered floors and rooms.</p>}
      </section>
    </div>
    {timeControls}
    {current&&<section className="ops-map-rooms" aria-label="Rooms in selected building"><h3>{floor?floorLabel(Number(floor)):"All floors"} · {current.name}</h3>{rooms.length?<div className="ops-room-grid">{rooms.map(renderRoom)}</div>:<p className="ops-empty">No active rooms on the selected floor.</p>}</section>}
  </section>;
}
