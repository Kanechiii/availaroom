import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { AppRole } from "../auth/types";
import { AuthNoticeToast } from "../auth/AuthNoticeToast";
import { conditionLabel, FLAG_REASONS, formatCampusTime, isActive, manilaInput, manilaInstant, reservationLabel, roomConflict, type Command, type Snapshot, type Task, type Room, type RequestInput } from "./model";
import { MAX_SNAPSHOT_AGE, type OperationsStore, type OperationsState } from "./store";

export const operationTitle:Record<AppRole,string>={student:"Student reservations",instructor:"Academic reservations",security:"Campus verification",admin:"Reservation operations"};
type Props={role:AppRole;nav:string;onNav:(id:string)=>void;store:OperationsStore;state:OperationsState;now:number;writable:boolean;displayName:string};
function Panel({title,description,children}:{title:string;description?:string;children:ReactNode}){
  return <section className="ops-panel"><header><h2>{title}</h2>{description&&<p>{description}</p>}</header>{children}</section>;
}
function Empty({children}:{children:ReactNode}){return <div className="ops-empty">{children}</div>;}
function Pill({children,kind="neutral"}:{children:ReactNode;kind?:"neutral"|"positive"|"warning"|"danger"}){return <span className="ops-pill" data-kind={kind}>{children}</span>;}
function Action({children,onClick,disabled,primary=false}:{children:ReactNode;onClick:()=>void;disabled?:boolean;primary?:boolean}){
  return <button type="button" className={primary?"btn btn-primary ops-action":"btn btn-ghost ops-action"} disabled={disabled} onClick={onClick}>{children}</button>;
}
const roomName=(s:Snapshot,id:string)=>{const r=s.rooms.find(room=>room.id===id);return r? r.code+" · "+r.name:"Room no longer in active inventory";};
const location=(s:Snapshot,r:Room)=>{const b=s.buildings.find(x=>x.id===r.building_id);return [b?.name,b?.campus_name,"Floor "+r.floor,r.capacity===null?"Capacity unlisted":r.capacity+" seats"].filter(Boolean).join(" · ");};
const timeRange=(r:Task)=>formatCampusTime(r.starts_at)+" – "+formatCampusTime(r.ends_at);
const errorText=(s:OperationsState)=>s.failure?.message??"Room information is unavailable.";
const statusKind=(label:string)=>label==="Safety restricted"||label==="Rejected"?"danger":label==="Verified occupied"||label==="Observation outdated"||label==="Release proposed"||label==="Pending"?"warning":label==="Verified vacant"||label==="Approved"||label==="Released"?"positive":"neutral";

export function OperationsContent({role,nav,onNav,store,state,now,writable,displayName}:Props){
  const s=state.snapshot;
  const owner=role==="student"||role==="instructor";
  const [query,setQuery]=useState("");
  const [building,setBuilding]=useState("");
  const [draft,setDraft]=useState({room:"",start:"",end:"",course:"",purpose:""});
  const [formError,setFormError]=useState("");
  const [confirm,setConfirm]=useState<{command:Command;title:string;description:string}|null>(null);
  const requestRef=useRef<{fingerprint:string;key:string}|null>(null);
  const dialogRef=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const d=dialogRef.current;
    if(confirm&&d&&!d.open)d.showModal();
    if(!confirm&&d?.open)d.close();
  },[confirm]);
  const stale=!!s&&Date.now()-state.receivedAt>MAX_SNAPSHOT_AGE;
  const syncLabel=state.status==="offline"?"Offline":state.status==="error"?"Updates unavailable":stale?"Outdated information":state.status==="live"?"Live":state.status==="polling"?"Polling · live connection unavailable":"Connecting";
  const disable=!writable||stale;
  const showConfirm=(command:Command,title:string,description:string)=>setConfirm({command,title,description});
  const chooseRoom=(id:string)=>{
    const start=Math.ceil((now+10*60_000)/300_000)*300_000;
    setDraft(old=>({...old,room:id,start:old.start||manilaInput(start),end:old.end||manilaInput(start+3600000)}));
    setFormError("");onNav("request");
  };
  const submit=async(e:FormEvent)=>{
    e.preventDefault();setFormError("");
    if(disable||!s)return;
    const start=manilaInstant(draft.start),end=manilaInstant(draft.end);
    const room=s.rooms.find(r=>r.id===draft.room);
    if(!room||!start||!end||Date.parse(start)<=now||Date.parse(end)<=Date.parse(start)||!draft.purpose.trim()){
      setFormError("Select a room, future start time, later end time and purpose.");return;
    }
    const payload={p_room_id:room.id,p_starts_at:start,p_ends_at:end,p_course:draft.course.trim(),p_purpose:draft.purpose.trim()};
    const fingerprint=JSON.stringify(payload);
    // A repeat of the same payload keeps the request key even after a
    // timeout or an ambiguous response. Never automatically retry writes.
    const retry=requestRef.current?.fingerprint===fingerprint;
    if(!retry&&(s.conditions.find(c=>c.room_id===room.id)?.state==="restricted"||roomConflict(s,room.id,start,end))){
      setFormError("This room is restricted or has an approved booking in the selected interval. Choose another room or time.");return;
    }
    if(!retry)requestRef.current={fingerprint,key:crypto.randomUUID()};
    const input:RequestInput={...payload,p_request_key:requestRef.current!.key};
    if(await store.mutate({kind:"submit",input})){
      requestRef.current=null;setDraft({room:"",start:"",end:"",course:"",purpose:""});onNav("reservations");
    }
  };
  const filtered=useMemo(()=>s?.rooms.filter(r=>(!building||r.building_id===building)&&[r.code,r.name,location(s,r)].join(" ").toLowerCase().includes(query.trim().toLowerCase()))??[],[s,building,query]);
  const renderRoom=(r:Room)=>{
    if(!s)return null;
    const c=s.conditions.find(x=>x.room_id===r.id);
    const physical=conditionLabel(c,now);
    const current=s.busy.some(b=>b.room_id===r.id&&Date.parse(b.starts_at)<=now&&now<Date.parse(b.ends_at));
    const next=s.busy.find(b=>b.room_id===r.id&&Date.parse(b.starts_at)>now);
    return <article className="ops-room" key={r.id} data-room-id={r.id}>
      <div className="ops-row-head"><div><h3>{r.code} · {r.name}</h3><p>{location(s,r)}</p></div><Pill kind={statusKind(physical)}>{physical}</Pill></div>
      {c?.observed_at&&<p className="ops-muted">Last checked {formatCampusTime(c.observed_at)} PHT</p>}
      <p>{current?"Approved reservation in progress":"No active approved reservation"}{next?" · Next: "+formatCampusTime(next.starts_at)+" PHT":""}</p>
      {c?.restriction_reason&&<p className="ops-reason">{c.restriction_reason}</p>}
      {owner&&<div className="ops-actions"><Action primary disabled={disable||c?.state==="restricted"} onClick={()=>chooseRoom(r.id)}>Request room</Action></div>}
      {role==="security"&&c&&<ConditionActions room={r} version={c.version} restricted={c.state==="restricted"} disabled={disable} confirm={showConfirm}/>}
      {role==="admin"&&c?.state==="restricted"&&<div className="ops-actions"><Action disabled={disable} onClick={()=>showConfirm({kind:"condition",roomId:r.id,action:"clear",version:c.version},"Clear safety restriction?","This returns the room to not verified. It does not confirm physical vacancy.")}>Clear restriction</Action></div>}
    </article>;
  };
  const renderTask=(r:Task,kind:"reservation"|"queue"|"review")=>{
    if(!s)return null;
    const label=reservationLabel(r,now),condition=s.conditions.find(c=>c.room_id===r.room_id);
    const future=Date.parse(r.starts_at)>now;
    const active=isActive(r,now);
    const booking="course" in r?r as Snapshot["reservations"][number]:null;
    const decide=(status:"approved"|"rejected"|"cancelled")=>showConfirm({kind:"decide",id:r.id,status,version:r.updated_at},status==="approved"?"Approve reservation?":status==="rejected"?"Reject request?":"Cancel reservation?",roomName(s,r.room_id)+" · "+timeRange(r));
    return <article className="ops-record" key={r.id} data-record-id={r.id}>
      <div className="ops-row-head"><div><h3>{roomName(s,r.room_id)}</h3><p>{timeRange(r)} PHT</p></div><Pill kind={statusKind(label)}>{label}</Pill></div>
      {booking&&<><p className="ops-course">{booking.course||"Room reservation"}</p><p>{booking.purpose}</p></>}
      {r.release_requested_at&&!r.released_at&&<p className="ops-muted">Release requested {formatCampusTime(r.release_requested_at)} PHT</p>}
      {kind==="reservation"&&<div className="ops-actions">
        {future&&(r.status==="pending"||r.status==="approved")&&<Action disabled={disable} onClick={()=>decide("cancelled")}>Cancel reservation</Action>}
        {active&&!r.release_requested_at&&<Action disabled={disable} onClick={()=>showConfirm({kind:"propose",id:r.id,version:r.updated_at},"Propose early release?","Security must physically confirm vacancy before the reserved interval is released.")}>Propose release</Action>}
      </div>}
      {kind==="review"&&<div className="ops-actions">
        {r.status==="pending"&&<><Action primary disabled={disable||!future||!condition||condition.state==="restricted"||!s.rooms.some(x=>x.id===r.room_id)||roomConflict(s,r.room_id,r.starts_at,r.ends_at)} onClick={()=>decide("approved")}>Approve</Action><Action disabled={disable} onClick={()=>decide("rejected")}>Reject</Action></>}
        {r.status==="approved"&&future&&<Action disabled={disable} onClick={()=>decide("cancelled")}>Cancel future booking</Action>}
        {active&&<p className="ops-muted">Active bookings require the owner and Security release workflow.</p>}
      </div>}
      {kind==="queue"&&<><p>Room observation: {conditionLabel(condition,now)}</p><div className="ops-actions">
        {condition&&condition.state!=="restricted"&&<><Action disabled={disable} onClick={()=>showConfirm({kind:"condition",roomId:r.room_id,action:"vacant",version:condition.version},"Confirm physical vacancy?","Record vacancy only after inspecting the room. This does not approve or release the reservation.")}>Confirm vacancy</Action><Action disabled={disable} onClick={()=>showConfirm({kind:"condition",roomId:r.room_id,action:"occupied",version:condition.version},"Confirm physical occupancy?","Record only a current physical observation.")}>Confirm occupied</Action></>}
        {active&&r.release_requested_at&&condition&&condition.state!=="restricted"&&<Action primary disabled={disable} onClick={()=>showConfirm({kind:"confirm",id:r.id,version:r.updated_at,roomVersion:condition.version},"Confirm vacant and release?","By confirming, you attest the room is physically vacant. The remaining approved interval will be released.")}>Confirm vacant & release</Action>}
      </div></>}
    </article>;
  };
  return <div className="ops-workspace">
    <div className="page-heading ops-heading"><div><p>{operationTitle[role]}</p><h1>{displayName}</h1><p>Campus room information and reservations</p></div><div className="heading-actions ops-heading-actions"><span className="ops-sync" data-status={state.status} role="status"><i/>{syncLabel}</span><Action onClick={()=>void store.refresh()} disabled={state.busy||state.status==="offline"}>Refresh</Action></div></div>
    {state.notice&&<AuthNoticeToast key={state.notice.id} variant={state.notice.variant} message={state.notice.message}/>}
    {state.busy&&<p className="ops-status" role="status">Saving and refreshing records…</p>}
    {(state.failure||stale||state.status==="offline")&&<div className="ops-status ops-warning" role="alert">{state.status==="offline"?"You are offline. Changes are disabled.":stale?"The last information is outdated. Refresh before making changes.":errorText(state)}{s?" Last successful snapshot: "+formatCampusTime(s.server_time)+" PHT.":""}</div>}
    {s&&<p className="ops-updated">Last database snapshot: {formatCampusTime(s.server_time)} PHT · Revision {s.revision}</p>}
    {!s?<Panel title={state.status==="connecting"?"Loading campus records":"Room information unavailable"}><Empty>{state.status==="connecting"?"Retrieving your authorized records.":"No verified data is available. Refresh or contact campus support; no demo records will be displayed."}</Empty></Panel>:
    <>
    {nav==="directory"&&<Panel title="Campus directory" description="Physical observations and approved reservations are separate. An observation older than 15 minutes is marked outdated.">
      <div className="ops-filters"><label>Search rooms<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Room or building"/></label><label>Building<select value={building} onChange={e=>setBuilding(e.target.value)}><option value="">All buildings</option>{s.buildings.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label></div>
      {filtered.length?<div className="ops-room-grid">{filtered.map(renderRoom)}</div>:<Empty>{s.rooms.length?"No rooms match your filters.":"No verified rooms have been registered yet."}</Empty>}
    </Panel>}
    {nav==="request"&&owner&&<Panel title={role==="instructor"?"Request academic booking":"Request a room"} description="All times are Philippine time (Asia/Manila). A pending request does not reserve a room; an administrator must approve it.">
      <form className="ops-form" onSubmit={e=>void submit(e)}>
        <label>Room<select required value={draft.room} onChange={e=>setDraft({...draft,room:e.target.value})}><option value="">Select room</option>{s.rooms.map(r=><option key={r.id} value={r.id} disabled={s.conditions.some(c=>c.room_id===r.id&&c.state==="restricted")}>{r.code} · {r.name} · {s.buildings.find(b=>b.id===r.building_id)?.name}</option>)}</select></label>
        <div className="ops-two"><label>Start date and time<input type="datetime-local" required value={draft.start} onChange={e=>setDraft({...draft,start:e.target.value})}/></label><label>End date and time<input type="datetime-local" required value={draft.end} onChange={e=>setDraft({...draft,end:e.target.value})}/></label></div>
        <label>Course (optional)<input maxLength={120} value={draft.course} onChange={e=>setDraft({...draft,course:e.target.value})}/></label>
        <label>Purpose<textarea required maxLength={500} rows={3} value={draft.purpose} onChange={e=>setDraft({...draft,purpose:e.target.value})}/></label>
        {formError&&<p className="ops-reason" role="alert">{formError}</p>}
        {draft.room&&manilaInstant(draft.start)&&manilaInstant(draft.end)&&roomConflict(s,draft.room,manilaInstant(draft.start)!,manilaInstant(draft.end)!)&&<p className="ops-reason">An approved booking overlaps this interval.</p>}
        <button className="btn btn-primary ops-action" type="submit" disabled={disable||!s.rooms.length}>Submit reservation request</button>
      </form>
    </Panel>}
    {nav==="reservations"&&owner&&<Panel title={role==="instructor"?"My academic bookings":"My reservations"} description="See your own requests, approvals and release status.">
      {s.reservations.length?s.reservations.map(r=>renderTask(r,"reservation")):<Empty>You have no reservations in the current history window.</Empty>}
      <div className="ops-actions"><Action primary disabled={disable} onClick={()=>onNav("request")}>New request</Action></div>
    </Panel>}
    {nav==="queue"&&role==="security"&&<Panel title="Verification & release queue" description="Inspect rooms before recording observations. Only a confirmed early release frees an active reservation.">
      {s.tasks.filter(r=>r.status==="pending"&&Date.parse(r.starts_at)>now||r.status==="approved"&&Date.parse(r.ends_at)>now).length?s.tasks.filter(r=>r.status==="pending"&&Date.parse(r.starts_at)>now||r.status==="approved"&&Date.parse(r.ends_at)>now).map(r=>renderTask(r,"queue")):<Empty>No active verification or release tasks.</Empty>}
    </Panel>}
    {nav==="reviews"&&role==="admin"&&<Panel title="Reservation review" description="Approve conflict-free future requests or reject them. The server checks all decisions again.">
      {s.reservations.length?s.reservations.map(r=>renderTask(r,"review")):<Empty>No reservations to review.</Empty>}
    </Panel>}
    {nav==="restrictions"&&role==="admin"&&<Panel title="Safety restrictions" description="Clear restrictions only after the responsible campus team resolves the issue.">
      {s.rooms.filter(r=>s.conditions.some(c=>c.room_id===r.id&&c.state==="restricted")).length?s.rooms.filter(r=>s.conditions.some(c=>c.room_id===r.id&&c.state==="restricted")).map(renderRoom):<Empty>No active safety restrictions.</Empty>}
    </Panel>}
    {nav==="inventory"&&role==="admin"&&<Inventory snapshot={s} disabled={disable} store={store}/>}
    </>
    }
    <dialog ref={dialogRef} className="ops-confirm" onCancel={()=>setConfirm(null)} onClick={e=>{if(e.target===dialogRef.current)setConfirm(null);}}>
      {confirm&&<div><h2>{confirm.title}</h2><p>{confirm.description}</p><div className="ops-actions"><Action onClick={()=>setConfirm(null)}>Back</Action><Action primary disabled={disable} onClick={()=>{const command=confirm.command;setConfirm(null);void store.mutate(command);}}>Confirm action</Action></div></div>}
    </dialog>
  </div>;
}

function ConditionActions({room,version,restricted,disabled,confirm}:{room:Room;version:number;restricted:boolean;disabled:boolean;confirm:(command:Command,title:string,description:string)=>void}){
  const [reason,setReason]=useState<string>(FLAG_REASONS[0]);
  if(restricted)return <p className="ops-muted">Only an administrator can clear this restriction.</p>;
  return <>
    <div className="ops-actions">
      <Action disabled={disabled} onClick={()=>confirm({kind:"condition",roomId:room.id,action:"vacant",version},"Confirm physical vacancy?","Inspect "+room.code+" before confirming that no one is using the room.")}>Confirm vacancy</Action>
      <Action disabled={disabled} onClick={()=>confirm({kind:"condition",roomId:room.id,action:"occupied",version},"Confirm physical occupancy?","Inspect "+room.code+" before recording occupancy.")}>Confirm occupied</Action>
    </div>
    <div className="ops-flag"><label>Safety issue<select value={reason} onChange={e=>setReason(e.target.value)}>{FLAG_REASONS.map(r=><option key={r}>{r}</option>)}</select></label><Action disabled={disabled} onClick={()=>confirm({kind:"condition",roomId:room.id,action:"flag",version,reason},"Flag room for safety?","This blocks new requests and approvals for "+room.code+" until an administrator clears the restriction.")}>Flag room</Action></div>
  </>;
}

function Inventory({snapshot,disabled,store}:{snapshot:Snapshot;disabled:boolean;store:OperationsStore}){
  const [b,setB]=useState({campus_name:"",code:"",name:""});
  const [r,setR]=useState({building_id:"",code:"",name:"",floor:"",capacity:""});
  const [error,setError]=useState("");
  const addBuilding=async(e:FormEvent)=>{
    e.preventDefault();setError("");
    const input={campus_name:b.campus_name.trim(),code:b.code.trim(),name:b.name.trim()};
    if(Object.values(input).some(v=>!v)){setError("Fill in the verified campus, building code and name.");return;}
    if(await store.mutate({kind:"building",input}))setB({campus_name:"",code:"",name:""});
  };
  const addRoom=async(e:FormEvent)=>{
    e.preventDefault();setError("");
    const floor=Number(r.floor),capacity=r.capacity===""?null:Number(r.capacity);
    if(!snapshot.buildings.some(b=>b.id===r.building_id)||!r.code.trim()||!r.name.trim()||!r.floor||!Number.isInteger(floor)||floor<-32768||floor>32767||(capacity!==null&&(!Number.isInteger(capacity)||capacity<1||capacity>2147483647))){setError("Enter a registered building, room code, name, valid floor and optional positive capacity.");return;}
    if(await store.mutate({kind:"room",input:{building_id:r.building_id,code:r.code.trim(),name:r.name.trim(),floor,capacity}}))setR(old=>({...old,code:"",name:"",floor:"",capacity:""}));
  };
  return <Panel title="Verified campus inventory" description="Register only records confirmed by the university. New rooms start with no physical verification.">
    {error&&<p className="ops-reason" role="alert">{error}</p>}
    <div className="ops-inventory">
      <form className="ops-form" onSubmit={e=>void addBuilding(e)}><h3>Register building</h3><label>Campus name<input required maxLength={120} value={b.campus_name} onChange={e=>setB({...b,campus_name:e.target.value})}/></label><label>Building code<input required maxLength={32} value={b.code} onChange={e=>setB({...b,code:e.target.value})}/></label><label>Building name<input required maxLength={120} value={b.name} onChange={e=>setB({...b,name:e.target.value})}/></label><button type="submit" className="btn btn-primary ops-action" disabled={disabled}>Register building</button></form>
      <form className="ops-form" onSubmit={e=>void addRoom(e)}><h3>Register room</h3><label>Building<select required value={r.building_id} onChange={e=>setR({...r,building_id:e.target.value})}><option value="">Select building</option>{snapshot.buildings.map(b=><option key={b.id} value={b.id}>{b.name} · {b.campus_name}</option>)}</select></label><label>Room code<input required maxLength={40} value={r.code} onChange={e=>setR({...r,code:e.target.value})}/></label><label>Room name<input required maxLength={120} value={r.name} onChange={e=>setR({...r,name:e.target.value})}/></label><div className="ops-two"><label>Floor<input type="number" required step={1} min={-32768} max={32767} value={r.floor} onChange={e=>setR({...r,floor:e.target.value})}/></label><label>Capacity (optional)<input type="number" step={1} min={1} max={2147483647} value={r.capacity} onChange={e=>setR({...r,capacity:e.target.value})}/></label></div><button type="submit" className="btn btn-primary ops-action" disabled={disabled||!snapshot.buildings.length}>Register room</button></form>
    </div>
    <p className="ops-muted">{snapshot.buildings.length} registered buildings · {snapshot.rooms.length} registered rooms</p>
  </Panel>;
}
