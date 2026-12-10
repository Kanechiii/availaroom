import { useRef,useState,type FormEvent } from "react";
import type { AppRole } from "../auth/types";
import { conditionLabel,formatCampusTime,type Command,type Relocation,type Snapshot } from "./model";
import { relocationCandidates,relocationEligible,relocationDestinationIssue,relocationVerificationIssue } from "./relocation";
import type { OperationsStore } from "./store";

type Confirm=(command:Command,title:string,description:string)=>void;
type Props={snapshot:Snapshot;role:AppRole;now:number;disabled:boolean;store:OperationsStore;confirm:Confirm};
const button="btn btn-ghost ops-action";
const roomLabel=(s:Snapshot,id:string)=>{
  const r=s.rooms.find(r=>r.id===id);
  if(!r)return "Room no longer in active inventory";
  const b=s.buildings.find(b=>b.id===r.building_id);
  return [r.code+" · "+r.name,b?.name,"Floor "+r.floor].filter(Boolean).join(" · ");
};
const interval=(r:{starts_at:string;ends_at:string})=>formatCampusTime(r.starts_at)+" – "+formatCampusTime(r.ends_at)+" PHT";
export function RelocationPage({snapshot,role,now,disabled,store,confirm}:Props){
  const [booking,setBooking]=useState("");
  const [destination,setDestination]=useState("");
  const [verified,setVerified]=useState(false);
  const [filter,setFilter]=useState("all");
  const retry=useRef<{fingerprint:string;key:string}|null>(null);
  const proposals=snapshot.relocations;
  const eligible=snapshot.reservations.filter(r=>relocationEligible(snapshot,r,now));
  const selected=eligible.find(r=>r.id===booking);
  const candidates=selected?relocationCandidates(snapshot,selected,now):[];
  const selectedRoom=candidates.find(r=>r.id===destination);
  const publish=async(e:FormEvent)=>{
    e.preventDefault();
    if(role!=="admin"||disabled||!proposals||!selected||!selectedRoom||!verified)return;
    const payload={p_reservation_id:selected.id,p_expected_updated_at:selected.updated_at,p_destination_room_id:selectedRoom.id,p_verified:true};
    const fingerprint=JSON.stringify(payload);
    if(retry.current?.fingerprint!==fingerprint)retry.current={fingerprint,key:crypto.randomUUID()};
    if(await store.mutate({kind:"propose-relocation",input:{...payload,p_proposal_id:retry.current.key}})){
      retry.current=null;setBooking("");setDestination("");setVerified(false);setFilter("all");
    }
  };
  const records=(proposals??[]).filter(x=>filter==="all"||x.status===filter).sort((a,b)=>Number(b.status==="pending")-Number(a.status==="pending")||Date.parse(b.created_at)-Date.parse(a.created_at));
  return <section className="ops-panel ops-relocation">
    <header><h2>{role==="admin"?"Emergency room relocation":role==="security"?"Relocation verification":"My room relocations"}</h2><p>Manage approved reservations affected by a safety restriction. For immediate hazards, follow official campus emergency procedures; this page only manages room assignments.</p></header>
    {!proposals?<p className="ops-status ops-warning">Room relocation is unavailable. Refresh campus records or contact campus support. Existing reservations remain available.</p>:<>
      {role==="admin"&&<form className="ops-form ops-relocation-form" onSubmit={e=>void publish(e)}>
        <h3>Propose a replacement room</h3>
        {!eligible.length&&<p className="ops-empty">No approved bookings in restricted rooms are eligible for a new proposal.</p>}
        <label>Affected reservation<select required data-relocation-booking value={selected?booking:""} onChange={e=>{setBooking(e.target.value);setDestination("");setVerified(false);}}><option value="">Select an affected booking</option>{eligible.map(r=><option key={r.id} value={r.id}>{roomLabel(snapshot,r.room_id)} · {r.course||r.purpose} · {interval(r)}</option>)}</select></label>
        {selected&&<><div className="ops-relocation-summary"><strong>{selected.course||selected.purpose}</strong><span>{interval(selected)}</span><span>Restriction: {snapshot.conditions.find(c=>c.room_id===selected.room_id)?.restriction_reason}</span></div>
          <label>Replacement room<select data-relocation-destination required value={selectedRoom?destination:""} onChange={e=>{setDestination(e.target.value);setVerified(false);}}><option value="">Select replacement room</option>{candidates.map(r=><option key={r.id} value={r.id}>{roomLabel(snapshot,r.id)} · {r.capacity===null?"Capacity unlisted":r.capacity+" seats"}</option>)}</select></label>
          {!candidates.length&&<p role="status" className="ops-empty">No compatible rooms are free of approved conflicts. Review the booking with campus staff.</p>}
          <label className="ops-relocation-check"><input data-relocation-verify type="checkbox" checked={verified} onChange={e=>setVerified(e.target.checked)}/> I verified the replacement's suitability, capacity and accessibility for the affected group.</label>
        </>}
        <p className="ops-muted">A proposal does not reserve the replacement or release the original room. Security must verify the move.</p>
        <button type="submit" className="btn btn-primary ops-action" disabled={disabled||!selected||!selectedRoom||!verified}>Propose relocation</button>
      </form>}
      <div className="ops-relocation-history"><div className="ops-row-head"><div><h3>{role==="security"?"Verification and decision history":"Relocation history"}</h3><p className="ops-muted">Pending proposals and decisions from the last 30 days.</p></div><label>Show<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">All records</option><option value="pending">Pending</option><option value="completed">Completed</option><option value="withdrawn">Withdrawn</option></select></label></div>
        {records.length?records.map(x=>{
          const source=snapshot.conditions.find(c=>c.room_id===x.source_room_id),dest=snapshot.conditions.find(c=>c.room_id===x.destination_room_id);
          const active=Date.parse(x.starts_at)<=now&&now<Date.parse(x.ends_at);
          return <RelocationRecord key={x.id+":"+x.status+":"+x.current_booking+":"+source?.version+":"+dest?.version+":"+active} x={x} snapshot={snapshot} role={role} now={now} disabled={disabled} confirm={confirm}/>;
        }):<p className="ops-empty">No relocation records in this view.</p>}
      </div>
    </>}
  </section>;
}
function RelocationRecord({x,snapshot,role,now,disabled,confirm}:{x:Relocation;snapshot:Snapshot;role:AppRole;now:number;disabled:boolean;confirm:Confirm}){
  const [attested,setAttested]=useState(false),[cleared,setCleared]=useState(false);
  const active=Date.parse(x.starts_at)<=now&&now<Date.parse(x.ends_at);
  const pending=x.status==="pending";
  const source=snapshot.conditions.find(c=>c.room_id===x.source_room_id),destination=snapshot.conditions.find(c=>c.room_id===x.destination_room_id);
  const issue=pending?relocationVerificationIssue(snapshot,x,now):null;
  const suitability=pending?relocationDestinationIssue(snapshot,x.source_room_id,x.destination_room_id,x.starts_at,x.ends_at,now):null;
  const booking=x.reservation_id?snapshot.reservations.find(r=>r.id===x.reservation_id):undefined;
  return <article className="ops-record ops-relocation-record" data-relocation-id={x.id}>
    <div className="ops-row-head"><div><h3>{pending?"Replacement proposed":x.status==="completed"?"Relocation confirmed":"Proposal withdrawn"}</h3><p>{interval(x)}</p></div><span className="ops-pill" data-kind={pending?"warning":x.status==="completed"?"positive":"neutral"}>{pending?"Pending":x.status==="completed"?"Completed":"Withdrawn"}</span></div>
    {booking&&<p>{booking.course||booking.purpose}{booking.academic_section?" · "+booking.academic_section:""}</p>}
    <div className="ops-relocation-route"><div><small>Original room</small><strong>{roomLabel(snapshot,x.source_room_id)}</strong></div><span aria-hidden="true">→</span><div><small>{pending?"Proposed replacement":"Replacement room"}</small><strong>{roomLabel(snapshot,x.destination_room_id)}</strong></div></div>
    <p className="ops-reason">Reported restriction: {x.restriction_reason}</p>
    {x.decided_at&&<p className="ops-muted">Decision recorded {formatCampusTime(x.decided_at)} PHT. Check the latest reservation for its current assignment.</p>}
    {pending&&<p className="ops-muted">Not yet confirmed. The original booking is unchanged; do not use the proposed room until the relocation is confirmed.</p>}
    {pending&&role==="admin"&&<>{!x.current_booking&&<p className="ops-reason">Booking or inventory changed. Withdraw and review the proposal.</p>}<button type="button" data-relocation-withdraw className={button} disabled={disabled} onClick={()=>confirm({kind:"withdraw-relocation",id:x.id},"Withdraw relocation proposal?","No room assignment or reservation will change.")}>Withdraw proposal</button></>}
    {pending&&role==="security"&&<div className="ops-relocation-verification">
      <p>Replacement observation: <strong>{conditionLabel(destination,now)}</strong></p>
      {issue&&<p className="ops-reason" role="alert">{issue}</p>}
      {active&&x.current_booking&&!suitability&&destination&&conditionLabel(destination,now)!=="Verified vacant"&&<button type="button" data-relocation-vacancy className={button} disabled={disabled} onClick={()=>confirm({kind:"condition",roomId:x.destination_room_id,action:"vacant",version:destination.version},"Verify replacement vacancy?","Inspect the replacement room in person and confirm that it is currently vacant. This does not approve relocation.")}>Verify replacement vacancy</button>}
      <label className="ops-relocation-check"><input data-relocation-attest type="checkbox" checked={attested} disabled={disabled||!!issue} onChange={e=>setAttested(e.target.checked)}/> I verified the replacement is suitable and informed the affected group of the change.</label>
      {active&&<label className="ops-relocation-check"><input data-relocation-cleared type="checkbox" checked={cleared} disabled={disabled||!!issue} onChange={e=>setCleared(e.target.checked)}/> I verified the affected group has left the restricted room. Its restriction remains in effect.</label>}
      <button type="button" data-relocation-confirm className="btn btn-primary ops-action" disabled={disabled||!!issue||!source||!destination||!attested||(active&&!cleared)} onClick={()=>{if(!source||!destination||issue||!attested||(active&&!cleared))return;confirm({kind:"confirm-relocation",input:{p_proposal_id:x.id,p_source_version:source.version,p_destination_version:destination.version,p_attested:attested,p_active_source_cleared:cleared}},"Confirm room relocation?","The approved reservation will move to the replacement room. The original safety restriction stays in effect; no physical occupancy observation is changed.");}}>Confirm relocation</button>
    </div>}
  </article>;
}
