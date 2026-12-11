import { referenceBuilding } from "../campusBuildings";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { formatCampusTime, type Building, type BuildingInput, type Command, type Room, type RoomEdit, type Snapshot } from "./model";
import { inventoryActionLabel, inventoryBlockReason, parseInventoryNumbers } from "./inventory";
import { inventoryGroups, type InventoryView } from "./browse";
import { floorLabel } from "./campus-map-utils";
import type { OperationsStore } from "./store";

type Edit={kind:"building";record:Building}|{kind:"room";record:Room};
type Props={snapshot:Snapshot;disabled:boolean;store:OperationsStore;now:number;confirm:(command:Command,title:string,description:string)=>void};
const button="btn btn-ghost ops-action";
const supported=(version:number|undefined)=>typeof version==="number"&&Number.isSafeInteger(version)&&version>=0;
const roomInput=(r:Room):RoomEdit=>({code:r.code,name:r.name,floor:r.floor,capacity:r.capacity,active:r.active});

export function InventoryRegistry({snapshot,disabled,store,now,confirm}:Props){
  const [editing,setEditing]=useState<Edit|null>(null);
  const [historyRoom,setHistoryRoom]=useState("");
  const [query,setQuery]=useState("");
  const [view,setView]=useState<InventoryView>("active");
  const groups=inventoryGroups(snapshot,query,view);
  const dialogRef=useRef<HTMLDialogElement>(null);
  const history=snapshot.inventory_history;
  const ready=Array.isArray(history);
  useEffect(()=>{
    const dialog=dialogRef.current;
    if(editing&&dialog&&!dialog.open)dialog.showModal();
    if(!editing&&dialog?.open)dialog.close();
  },[editing]);
  const toggle=(room:Room)=>{
    if(disabled||!ready||!supported(room.inventory_version)||inventoryBlockReason(snapshot,room,now))return;
    const active=!room.active;
    if(active&&!snapshot.buildings.some(b=>b.id===room.building_id&&b.active))return;
    confirm({kind:"edit-room",id:room.id,version:room.inventory_version!,input:{...roomInput(room),active}},active?"Reactivate room?":"Deactivate room?",active?"Restore "+room.code+" to the directory. Existing safety restrictions remain in effect and other physical observations require a new check.":"Remove "+room.code+" from the active directory. Existing reservation and maintenance history are retained; no reservation is cancelled.");
  };
  const selectedHistory=history?.filter(e=>!historyRoom||e.room_id===historyRoom)??[];
  return <>
    {!ready&&<p className="ops-status ops-warning" role="status">Inventory editing and maintenance history are unavailable. Refresh campus records or contact campus support. Registration and existing records remain available.</p>}
    <div className="ops-filters ops-inventory-filters"><label>Find inventory<input data-inventory-search value={query} onChange={e=>setQuery(e.target.value)} placeholder="Building, room code or name"/></label><label>Inventory view<select data-inventory-view value={view} onChange={e=>setView(e.target.value as InventoryView)}><option value="active">Active inventory</option><option value="archived">Archived inventory</option><option value="all">All records</option></select></label></div>
    <p className="ops-muted" role="status">{groups.reduce((n,g)=>n+g.rooms.length,0)} matching rooms · {groups.length} buildings</p>
    <div className="ops-inventory-list" aria-label="Registered inventory">
      {groups.map(({building:b,rooms})=><details key={b.id} open={query.trim()?true:undefined}><summary><strong>{referenceBuilding(b)?.short ?? b.code} · {b.name}</strong><span>{b.campus_name} · {rooms.length} rooms{b.active?"":" · Inactive building"}</span></summary>
        <div className="ops-actions ops-building-actions"><button type="button" className={button} disabled={disabled||!ready||!supported(b.inventory_version)} onClick={()=>setEditing({kind:"building",record:{...b}})}>Edit building</button></div>
        {rooms.length?<ul>{rooms.map(room=>{
          const blocked=inventoryBlockReason(snapshot,room,now);
          const noEdit=disabled||!ready||!supported(room.inventory_version)||!!blocked;
          const restricted=snapshot.conditions.some(c=>c.room_id===room.id&&c.state==="restricted");
          return <li key={room.id} data-inventory-room={room.id}><div className="ops-inventory-record"><div className="ops-row-head"><strong>{room.code} · {room.name}</strong><span className="ops-pill" data-kind={!room.active?"neutral":restricted?"danger":"positive"}>{!room.active?"Inactive":restricted?"Safety restricted":"Active"}</span></div><p className="ops-muted">{floorLabel(room.floor)} · {room.capacity===null?"Capacity unlisted":room.capacity+" seats"}{!room.active&&restricted?" · Safety restriction retained":""}</p>
            {blocked&&<p className="ops-muted">{blocked}</p>}
            <div className="ops-actions"><button type="button" className={button} disabled={noEdit} onClick={()=>setEditing({kind:"room",record:{...room}})}>Edit room</button><button type="button" className={button} disabled={noEdit||(!room.active&&!b.active)} onClick={()=>toggle(room)}>{room.active?"Deactivate room":"Reactivate room"}</button></div>
          </div></li>;
        })}</ul>:<p className="ops-muted">No matching rooms in this building.</p>}
      </details>)}
      {!groups.length&&<p className="ops-empty">{snapshot.buildings.length?"No inventory matches this view.":"No buildings have been registered."}</p>}
    </div>
    {ready&&<section className="ops-maintenance" aria-label="Inventory and maintenance history"><header><h3>Inventory and maintenance history</h3><p className="ops-muted">Latest 100 inventory changes, safety reports and restriction clearances. Staff identities and private audit records are not shown.</p></header>
      <label>Filter history by room<select value={historyRoom} onChange={e=>setHistoryRoom(e.target.value)}><option value="">All inventory</option>{snapshot.rooms.map(r=><option key={r.id} value={r.id}>{r.code} · {r.name}</option>)}</select></label>
      {selectedHistory.length?<ol className="ops-history-list">{selectedHistory.map(event=>{
        const room=snapshot.rooms.find(r=>r.id===event.room_id);
        const building=snapshot.buildings.find(b=>b.id===event.building_id);
        return <li key={event.id}><strong>{inventoryActionLabel[event.action]}</strong><span>{room?room.code+" · "+room.name:building?(referenceBuilding(building)?.short ?? building.code)+" · "+building.name:"Archived inventory record"}</span>{event.reason&&<span>{event.reason}</span>}<time dateTime={event.occurred_at}>{formatCampusTime(event.occurred_at)} PHT</time></li>;
      })}</ol>:<p className="ops-empty">No matching events in the latest history.</p>}
    </section>}
    <dialog ref={dialogRef} className="ops-confirm ops-inventory-editor" aria-label={editing?.kind==="building"?"Edit building":"Edit room"} onCancel={()=>setEditing(null)} onClick={e=>{if(e.target===dialogRef.current)setEditing(null);}}>
      {editing&&<InventoryEdit key={editing.record.id} editing={editing} snapshot={snapshot} now={now} disabled={disabled||!ready} store={store} close={()=>setEditing(null)}/>}
    </dialog>
  </>;
}
function InventoryEdit({editing,snapshot,now,disabled,store,close}:{editing:Edit;snapshot:Snapshot;now:number;disabled:boolean;store:OperationsStore;close:()=>void}){
  const [code,setCode]=useState(editing.record.code),[name,setName]=useState(editing.record.name);
  const [campus,setCampus]=useState(editing.kind==="building"?editing.record.campus_name:"");
  const [floor,setFloor]=useState(editing.kind==="room"?String(editing.record.floor):"");
  const [capacity,setCapacity]=useState(editing.kind==="room"&&editing.record.capacity!==null?String(editing.record.capacity):"");
  const [error,setError]=useState("");
  const current=editing.kind==="building"?snapshot.buildings.find(b=>b.id===editing.record.id):snapshot.rooms.find(r=>r.id===editing.record.id);
  const version=editing.record.inventory_version;
  const stale=!current||!supported(version)||current.inventory_version!==version;
  const currentRoom=editing.kind==="room"?snapshot.rooms.find(r=>r.id===editing.record.id):undefined;
  const blocked=currentRoom?inventoryBlockReason(snapshot,currentRoom,now):null;
  const submit=async(e:FormEvent)=>{
    e.preventDefault();setError("");
    if(disabled||stale||blocked||version===undefined)return;
    if(!code.trim()||!name.trim()){setError("Enter a verified code and name.");return;}
    let command:Command;
    if(editing.kind==="building"){
      const input:BuildingInput={campus_name:campus.trim(),code:code.trim(),name:name.trim()};
      if(!input.campus_name){setError("Enter a verified campus name.");return;}
      if(snapshot.buildings.some(b=>b.id!==editing.record.id&&b.campus_name===input.campus_name&&b.code===input.code)){setError("This building code already exists for the campus.");return;}
      command={kind:"edit-building",id:editing.record.id,version,input};
    }else{
      const numbers=parseInventoryNumbers(floor,capacity);
      if(!numbers){setError("Enter a valid floor and optional positive capacity.");return;}
      const buildingId=editing.record.building_id;
      if(snapshot.rooms.some(r=>r.id!==editing.record.id&&r.building_id===buildingId&&r.code===code.trim())){setError("This room code already exists in the building.");return;}
      command={kind:"edit-room",id:editing.record.id,version,input:{code:code.trim(),name:name.trim(),...numbers,active:editing.record.active}};
    }
    const previousNotice=store.getSnapshot().notice?.id;
    if(await store.mutate(command)){close();return;}
    // Native dialogs are above the page-level feedback. Surface the new,
    // sanitized outcome in the editor without discarding the user's draft.
    const notice=store.getSnapshot().notice;
    setError(notice?.variant==="error"&&notice.id!==previousNotice?notice.message:"The save could not be confirmed. Close the editor and refresh campus records before trying again.");
  };
  return <form className="ops-form" onSubmit={e=>void submit(e)}>
    <h2>{editing.kind==="building"?"Edit building":"Edit room"}</h2><p className="ops-muted">Correct verified details only. Records keep the same database identity; this does not relocate bookings.</p>
    {editing.kind==="building"&&<label>Campus name<input value={campus} onChange={e=>setCampus(e.target.value)} required maxLength={120}/></label>}
    <label>{editing.kind==="building"?"Building code":"Room code"}<input value={code} onChange={e=>setCode(e.target.value)} required maxLength={editing.kind==="building"?32:40}/></label>
    <label>{editing.kind==="building"?"Building name":"Room name"}<input data-inventory-edit-name value={name} onChange={e=>setName(e.target.value)} required maxLength={120}/></label>
    {editing.kind==="room"&&<div className="ops-two"><label>Floor<input type="number" min={-32768} max={32767} step={1} required value={floor} onChange={e=>setFloor(e.target.value)}/></label><label>Capacity (optional)<input type="number" min={1} max={2147483647} step={1} value={capacity} onChange={e=>setCapacity(e.target.value)}/></label></div>}
    {(stale||blocked)&&<p className="ops-reason" role="alert">{stale?"The record has changed. Close and reopen the editor to review the latest information.":blocked}</p>}
    {error&&<p className="ops-reason" data-inventory-edit-error role="alert">{error}</p>}
    <div className="ops-actions"><button type="button" className={button} onClick={close}>Cancel</button><button type="submit" className="btn btn-primary ops-action" disabled={disabled||stale||!!blocked}>Save changes</button></div>
  </form>;
}
