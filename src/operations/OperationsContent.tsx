import { BookingList } from "./BookingList";
import { DepartmentField, Faculty, SubjectOptions } from "./Faculty";
import { courseLabel, courseDetails } from "./subjects";
import { Icon, type IconName } from "../Icon";
import { useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from "react";
import type { AppRole } from "../auth/types";
import { AuthNoticeToast } from "../auth/AuthNoticeToast";
import { conditionLabel, FLAG_REASONS, formatCampusTime, isActive, manilaInput, manilaInstant, reservationLabel, roomConflict, type Command, type Snapshot, type Task, type Room, type RequestInput } from "./model";
import { MAX_SNAPSHOT_AGE, type OperationsStore, type OperationsState } from "./store";
import { duplicateBuilding, duplicateRoom, intervalAvailability, nextRequestWindow, parseFutureWindow } from "./availability";
import { activeRoomList, directorySummary, filterDirectory, roomPage } from "./browse";
import { InventoryRegistry } from "./InventoryRegistry";
import { CampusMap, type BuildingViewComponent } from "./CampusMap";
import { AcademicSchedule } from "./AcademicSchedule";
import { RelocationPage } from "./RelocationPage";
import { NotificationPage } from "./NotificationPage";
import { ReviewMetrics, QueueAnalytics } from "./QueueAnalytics";
import { ReportsPage } from "./ReportsPage";
import { academicLabel,canConfirmClass } from "./academic";
import { roomIsActive } from "./inventory";
import { floorLabel } from "./campus-map-utils";
import { reviewCounts, reviewRecords, type ReviewView } from "./reviewQueue";
import "./campus-reference.css";
import "./booking.css";
import { DashboardSkeleton } from "./Skeletons";

type Props={requestOpen:boolean;setRequestOpen:(open:boolean)=>void;BuildingView:BuildingViewComponent;role:AppRole;nav:string;pageTitle:string;onNav:(id:string)=>void;store:OperationsStore;state:OperationsState;now:number;writable:boolean};
function Panel({title,description,children}:{title:string;description?:string;children:ReactNode}){
  return <section className="ops-panel"><header><h2>{title}</h2>{description&&<p>{description}</p>}</header>{children}</section>;
}
function outsideDialog(event:MouseEvent<HTMLDialogElement>){
  if(event.target!==event.currentTarget)return false;
  const {left,right,top,bottom}=event.currentTarget.getBoundingClientRect();
  const {clientX:x,clientY:y}=event;
  return x<left||x>right||y<top||y>bottom;
}
function Empty({children}:{children:ReactNode}){return <div className="ops-empty">{children}</div>;}
function Pill({children,kind="neutral"}:{children:ReactNode;kind?:"neutral"|"positive"|"warning"|"danger"}){return <span className="ops-pill" data-kind={kind}>{children}</span>;}
function Action({children,onClick,disabled,primary=false,tone,icon}:{children:ReactNode;onClick:()=>void;disabled?:boolean;primary?:boolean;tone?:"confirm"|"release";icon?:IconName}){
  return <button type="button" className={(primary?"btn btn-primary ops-action":"btn btn-ghost ops-action")+(tone?" ops-class-"+tone:"")} disabled={disabled} onClick={onClick}>{icon&&<Icon name={icon} size={15}/>} {children}</button>;
}
const roomName=(s:Snapshot,id:string)=>{const r=s.rooms.find(room=>room.id===id);return r? r.code+" · "+r.name:"Room no longer in active inventory";};
const roomInfo=(r:Room)=>[floorLabel(r.floor),r.capacity===null?"Capacity unlisted":r.capacity+" seats"].join(" · ");
const location=(s:Snapshot,r:Room)=>{const b=s.buildings.find(x=>x.id===r.building_id);return [b?.name,b?.campus_name,roomInfo(r)].filter(Boolean).join(" · ");};
const clock = new Intl.DateTimeFormat("en-PH",{timeZone:"Asia/Manila",hour:"numeric",minute:"2-digit"});
const timeRange=(r:Pick<Task,"starts_at"|"ends_at">)=>formatCampusTime(r.starts_at)+" – "+(
  manilaInput(Date.parse(r.starts_at)).slice(0,10)===manilaInput(Date.parse(r.ends_at)).slice(0,10)
    ? clock.format(new Date(r.ends_at)) : formatCampusTime(r.ends_at));
const errorText=(s:OperationsState)=>s.failure?.message??"Room information is unavailable.";
const statusKind=(label:string)=>label==="Safety restricted"||label==="Rejected"?"danger":label==="Verified occupied"||label==="Observation outdated"||label==="Release proposed"||label==="Pending"?"warning":label==="Verified vacant"||label==="Approved"||label==="Released"?"positive":"neutral";

export function OperationsContent({requestOpen,setRequestOpen,BuildingView,role,nav,pageTitle,onNav,store,state,now,writable}:Props){
  const s=state.snapshot;
  const owner=role==="student"||role==="instructor";
  const [query,setQuery]=useState("");
  const [directoryPage,setDirectoryPage]=useState(1);
  const reviewFilter=useRef<HTMLSelectElement>(null);
  const [reviewView,setReviewView]=useState<ReviewView>("current");
  const [bookingRevision,setBookingRevision]=useState(0);
  const [building,setBuilding]=useState("");
  const [floor,setFloor]=useState("");
  const [mapRoomId,setMapRoomId]=useState<string>();
  const [capacity,setCapacity]=useState("");
  const [onlyClear,setOnlyClear]=useState(false);
  const windowDraft=nextRequestWindow(now);
  const [draft,setDraft]=useState({room:"",start:"",end:"",course:"",purpose:""});
  const [department,setDepartment]=useState("");
  const [formError,setFormError]=useState("");
  const updateDraft=(field:keyof typeof draft,value:string)=>{setDraft(old=>({...old,[field]:value}));setFormError("");};
  const [confirm,setConfirm]=useState<{command:Command;title:string;description:string}|null>(null);
  const requestRef=useRef<{fingerprint:string;key:string}|null>(null);
  const flag = confirm?.command.kind==="condition" && confirm.command.action==="flag" ? confirm.command : null;
  const dialogRef=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const d=dialogRef.current;
    if(confirm&&d&&!d.open)d.showModal();
    if(!confirm&&d?.open)d.close();
  },[confirm]);
  const stale=!!s&&Date.now()-state.receivedAt>MAX_SNAPSHOT_AGE;
  const syncLabel=state.status==="offline"?"Offline":state.status==="error"?"Updates unavailable":stale?"Refresh needed":state.status==="live"?"Up to date":state.status==="polling"?"Automatic updates":"Connecting";
  const disable=!writable||stale;
  const fresh=!!s&&!stale&&(state.status==="live"||state.status==="polling");
  const interval=parseFutureWindow(windowDraft,now);
  const bookingDialog=useRef<HTMLDialogElement>(null);
  const bookingVisible=owner&&requestOpen&&!!s;
  useEffect(()=>{
    if(!bookingVisible)return;
    const dialog=bookingDialog.current!;
    const trigger=document.activeElement;
    if(!dialog.open)dialog.showModal();
    return ()=>{
      dialog.close();
      if(trigger instanceof HTMLElement&&trigger.isConnected)trigger.focus({preventScroll:true});
    };
  },[bookingVisible]);
  const closeBooking=()=>{
    if(state.busy)return;
    setRequestOpen(false);
    setFormError("");
  };
  const showConfirm=(command:Command,title:string,description:string)=>setConfirm({command,title,description});
  const chooseRoom=(id:string)=>{
    const room=s?.rooms.find(r=>r.id===id);
    if(!s||!room||intervalAvailability(s,room,interval,fresh)!=="clear")return;
    setDraft(old=>({...old,room:id,start:windowDraft.start,end:windowDraft.end}));
    setFormError("");setRequestOpen(true);
  };
  const submit=async(e:FormEvent)=>{
    e.preventDefault();setFormError("");
    if(disable||!s)return;
    const start=manilaInstant(draft.start),end=manilaInstant(draft.end);
    const room=s.rooms.find(r=>r.id===draft.room);
    if(!room||!roomIsActive(s,room)){setFormError("Choose an active room from the list.");return;}
    if(!start||Date.parse(start)<=now){setFormError("Choose a future start time in Philippine time.");return;}
    if(!end||Date.parse(end)<=Date.parse(start)){setFormError("Choose an end time after the start time.");return;}
    if(!draft.purpose.trim()||draft.purpose.trim().length>500){setFormError("Enter a purpose of 1 to 500 characters.");return;}
    const course=role==="instructor"?courseLabel(draft.course,department):draft.course.trim();
    if(course.length>120){setFormError("Keep the course and department within 120 characters.");return;}
    const payload={p_room_id:room.id,p_starts_at:start,p_ends_at:end,p_course:course,p_purpose:draft.purpose.trim()};
    const fingerprint=JSON.stringify(payload);
    // A repeat of the same payload keeps the request key even after a
    // timeout or an ambiguous response. Never automatically retry writes.
    const retry=requestRef.current?.fingerprint===fingerprint;
    const condition=s.conditions.find(c=>c.room_id===room.id);
    if(!retry&&(!condition||condition.state==="restricted"||roomConflict(s,room.id,start,end))){
      setFormError(!condition?"Room condition information is unavailable. Refresh before submitting.":"This room is restricted or has an approved booking in the selected interval. Choose another room or time.");return;
    }
    if(!retry)requestRef.current={fingerprint,key:crypto.randomUUID()};
    const input:RequestInput={...payload,p_request_key:requestRef.current!.key};
    if(await store.mutate({kind:"submit",input})){
      requestRef.current=null;setDepartment("");setRequestOpen(false);setDraft({room:"",start:"",end:"",course:"",purpose:""});setBookingRevision(n=>n+1);onNav("reservations");
    }
  };
  const activeRooms=useMemo(()=>s?activeRoomList(s):[],[s]);
  const requestRoom=s?.rooms.find(r=>r.id===draft.room);
  const requestInterval=parseFutureWindow(draft,now);
  const requestAvailability=s&&requestRoom&&requestInterval?intervalAvailability(s,requestRoom,requestInterval,fresh):null;
  const filtered=useMemo(()=>s?filterDirectory(s,activeRooms,{query,building,floor,capacity,onlyClear},interval,fresh):[],[s,activeRooms,building,floor,capacity,query,onlyClear,interval?.start,interval?.end,fresh]);
  const page=roomPage(filtered,directoryPage);
  const restrictedRooms=role==="admin"&&s?s.rooms.filter(r=>s.conditions.some(c=>c.room_id===r.id&&c.state==="restricted")):[];
  const reviewSummary=role==="admin"&&nav==="reviews"&&s?reviewCounts(s.reservations,now):null;
  const visibleReviews=reviewSummary&&s?reviewRecords(s.reservations,reviewView,now):[];
  const overview=useMemo(()=>s?directorySummary(s,activeRooms,interval,fresh):null,[s,activeRooms,interval?.start,interval?.end,fresh]);
  const floors=useMemo(()=>[...new Set(s?.rooms.filter(r=>roomIsActive(s,r)&&(!building||r.building_id===building)).map(r=>r.floor)??[])].sort((a,b)=>a-b),[s,building]);
  const renderRoom=(r:Room,mode?:"plan")=>{
    if(!s)return null;
    const c=s.conditions.find(x=>x.room_id===r.id);
    const physical=conditionLabel(c,now);
    const activeInventory=roomIsActive(s,r);
    const historical=stale||state.status==="offline"||state.status==="error";
    const current=s.busy.find(b=>b.room_id===r.id&&Date.parse(b.starts_at)<=now&&now<Date.parse(b.ends_at));
    const next=s.busy.filter(b=>b.room_id===r.id&&Date.parse(b.starts_at)>now).sort((a,b)=>Date.parse(a.starts_at)-Date.parse(b.starts_at))[0];
    const availability=intervalAvailability(s,r,interval,fresh);
    const restricted=c?.state==="restricted";
    const conflict=availability==="conflict";
    const available=availability==="clear";
    const badge=restricted?"Safety restricted":historical?"Last known · "+physical:conflict?"Reserved":physical;
    return <article className="ops-room" key={r.id} data-room-id={r.id} data-availability={availability}>
      {mode!=="plan"&&<>
        <div className="ops-row-head">
          <h3>{r.code}</h3>
          <Pill kind={conflict&&!restricted?"warning":statusKind(physical)}>{badge}</Pill>
        </div>
        <strong className="ops-room-name">{r.name}</strong>
        <p className="ops-muted">{location(s,r)}</p>
      </>}
      {fresh&&current&&<p className="ops-room-until">Booked until {formatCampusTime(current.ends_at)} PHT</p>}
      {c?.restriction_reason&&<p className="ops-reason">{c.restriction_reason}</p>}
      {(next||c?.observed_at||conflict||mode==="plan")&&<details className="ops-facts" open={mode==="plan"}>
        <summary>Room details</summary>
        {mode==="plan"&&<p>{s.buildings.find(b=>b.id===r.building_id)?.name} · {floorLabel(r.floor)}</p>}
        <p>{historical?"Last known · ":""}{physical}{c?.observed_at?" · "+formatCampusTime(c.observed_at)+" PHT":""}</p>
        {fresh&&next&&<p>Next booking · {formatCampusTime(next.starts_at)} PHT</p>}
      </details>}
      {owner&&mode!=="plan"&&available&&!disable&&<div className="ops-actions"><Action primary disabled={false} onClick={()=>chooseRoom(r.id)}>Request room</Action></div>}
      {role==="security"&&c&&<ConditionActions room={r} version={c.version} restricted={c.state==="restricted"} disabled={disable} confirm={showConfirm}/>}
      {role==="admin"&&c?.state==="restricted"&&!activeInventory&&<p className="ops-muted">Inactive inventory. Reactivate the room before clearing its restriction.</p>}
      {role==="admin"&&c?.state==="restricted"&&activeInventory&&<div className="ops-actions"><Action disabled={disable} onClick={()=>showConfirm({kind:"condition",roomId:r.id,action:"clear",version:c.version},"Clear safety restriction?","This returns the room to not verified. It does not confirm physical vacancy.")}>Clear restriction</Action></div>}
    </article>;
  };
  const renderTask=(r:Task,kind:"reservation"|"queue"|"review")=>{
    if(!s)return null;
    const condition=s.conditions.find(c=>c.room_id===r.room_id);
    const future=Date.parse(r.starts_at)>now;
    const active=isActive(r,now);
    const booking="course" in r?r as Snapshot["reservations"][number]:null;
    const waiting=s.reviewQueue&&active&&booking?.academic_confirmed_at&&!booking.acknowledged_at&&!r.release_requested_at;
    const label=waiting?"Awaiting Security":r.workflow==="acknowledge"?"Session confirmed":booking?.academic_series_id?academicLabel(booking,now):reservationLabel(r,now);
    const assigned=booking?.academic_instructor_id?s.academic_instructors?.find(i=>i.id===booking.academic_instructor_id):null;
    const subject=courseDetails(booking?.course??"");
    const courseTitle=<>{subject.code&&<span className="ops-subject-code">{subject.code}</span>}{subject.title}</>;
    const profile=assigned?<Faculty person={assigned} department={subject.department} section={booking?.academic_section}/>:null;
    const classCard=role==="instructor"&&kind==="reservation"&&!!booking?.academic_series_id;
    const locatedRoom=classCard||r.workflow?s.rooms.find(room=>room.id===r.room_id&&roomIsActive(s,room)):undefined;
    const roomBuilding=locatedRoom?s.buildings.find(b=>b.id===locatedRoom.building_id):undefined;
    const canApprove=future&&condition&&condition.state!=="restricted"&&s.rooms.some(x=>x.id===r.room_id&&roomIsActive(s,x))&&!roomConflict(s,r.room_id,r.starts_at,r.ends_at);
    const securityCard=kind==="queue"&&!!r.workflow;
    const review=securityCard||kind==="review"&&nav==="reviews";
    const locate=()=>{setMapRoomId(r.room_id);onNav("map")};
    const room=s.rooms.find(item=>item.id===r.room_id);
    const decide=(status:"approved"|"rejected"|"cancelled")=>showConfirm({kind:"decide",securityReview:securityCard,id:r.id,status,version:r.updated_at},status==="approved"?"Approve reservation?":status==="rejected"?"Reject request?":"Cancel reservation?",roomName(s,r.room_id)+" · "+timeRange(r));
    return <article className={"ops-record"+(classCard?" ops-class-card":review?" ops-review-card":"")} data-booking-state={r.status} key={r.id} data-record-id={r.id}>
      {review&&booking?<div className="ops-review-body">
        <div className="ops-review-top"><span className="ops-room-code">{room?.code??"Archived room"}</span>
          <Pill kind={statusKind(label)}>{label}</Pill></div>
        <h3>{booking.course?courseTitle:booking.purpose||room?.name}</h3>
        {room&&<p className="ops-review-location"><Icon name="pin" size={16}/><span>{[room.name,s.buildings.find(b=>b.id===room.building_id)?.name].filter(Boolean).join(" · ")}</span></p>}
        <time dateTime={r.starts_at}><Icon name="calendar" size={16}/>{timeRange(r)} PHT</time>
        {booking.academic_series_id?profile??<p>{booking.academic_section} · Instructor unavailable</p>:subject.department&&<p>{subject.department}</p>}
        {(room||(booking.course&&booking.purpose)||booking.academic_occurrence_no||booking.academic_confirmed_at||r.release_requested_at)&&<details className="ops-facts">
          <summary>Booking details</summary>
          <dl className="ops-booking-details">
            {room&&<div><dt>Room</dt><dd>{roomInfo(room)}</dd></div>}
            {securityCard&&r.requester&&<div><dt>Requested by</dt><dd>{r.requester==="instructor"?"Instructor":"Student"}</dd></div>}
            {(securityCard||booking.course)&&booking.purpose&&booking.purpose!=="Scheduled academic class"&&<div><dt>{booking.academic_series_id?"Course details":"Purpose"}</dt><dd>{booking.purpose}</dd></div>}
            {booking.academic_occurrence_no&&<div><dt>Session</dt><dd>Class {booking.academic_occurrence_no}</dd></div>}

            {booking.academic_confirmed_at&&<div><dt>Confirmed</dt><dd>{formatCampusTime(booking.academic_confirmed_at)} PHT</dd></div>}
            {r.release_requested_at&&<div><dt>Release requested</dt><dd>{formatCampusTime(r.release_requested_at)} PHT</dd></div>}
          </dl>
        </details>}
        {r.workflow==="review"&&locatedRoom&&<button className="security-locate" onClick={locate}><Icon name="map" size={16}/>Locate on map</button>}
      </div>:classCard&&booking?<><div className="ops-class-top"><Pill kind={statusKind(label)}>{label}</Pill><time dateTime={r.starts_at}>{booking.academic_occurrence_no ? "Class "+booking.academic_occurrence_no+" · " : ""}{timeRange(r)} PHT</time></div>
        <h3 className="ops-class-title">{subject.label||"Scheduled class"}<span>{locatedRoom?.code ?? roomName(s,r.room_id)}{roomBuilding?" · "+roomBuilding.name:""}{booking.academic_section?" · "+booking.academic_section:""}{locatedRoom?" · "+floorLabel(locatedRoom.floor):""}</span></h3>
        <div className="ops-class-observation"><strong>{fresh?conditionLabel(condition,now):"Last known · "+conditionLabel(condition,now)}</strong>{condition?.observed_at&&<p>Checked {formatCampusTime(condition.observed_at)} PHT</p>}</div>
      </>:<><div className="ops-row-head"><div><h3>{roomName(s,r.room_id)}</h3><p>{timeRange(r)} PHT</p></div><Pill kind={statusKind(label)}>{label}</Pill></div>
      {booking&&<>{booking.course&&<p className="ops-course">{courseTitle}</p>}{!booking.academic_series_id&&<p>{booking.purpose}</p>}</>}</>}
      {!review&&booking?.academic_series_id&&(!classCard||booking.academic_confirmed_at)&&<div className="ops-academic-meta">
        {role==="admin"&&(profile??<p>Instructor unavailable · {booking.academic_section}</p>)}
        {!classCard&&<strong>Class {booking.academic_occurrence_no}</strong>}
        {booking.academic_confirmed_at&&<p>Session confirmed {formatCampusTime(booking.academic_confirmed_at)} PHT</p>}
      </div>}
      {condition?.state==="restricted"&&r.status==="approved"&&Date.parse(r.ends_at)>now&&<p className="ops-reason">Assigned room is safety restricted. Follow campus safety instructions and check relocation status.</p>}
      {booking?.original_room_id&&booking.room_assigned_from&&<p className="ops-muted">Reassigned from {roomName(s,booking.original_room_id)}. Current assignment effective {formatCampusTime(booking.room_assigned_from)} PHT.</p>}
      {booking&&s.relocations?.some(x=>x.reservation_id===booking.id&&x.status==="pending")&&<div className="ops-actions"><Action onClick={()=>onNav("relocations")}>View relocation proposal</Action></div>}
      {!review&&r.release_requested_at&&!r.released_at&&<p className="ops-muted">Release requested {formatCampusTime(r.release_requested_at)} PHT</p>}
      {kind==="reservation"&&<div className="ops-actions">
        {role==="instructor"&&booking&&canConfirmClass(booking,now)&&condition&&condition.state!=="restricted"&&<Action primary icon="check" tone="confirm" disabled={disable} onClick={()=>showConfirm({kind:"confirm-academic",id:r.id,version:r.updated_at},"Confirm class session?","Confirm your current scheduled class. This does not certify room occupancy or release the booking.")}>Confirm session</Action>}
        {future&&(r.status==="pending"||r.status==="approved")&&<Action disabled={disable} onClick={()=>decide("cancelled")}>Cancel reservation</Action>}
        {active&&!r.release_requested_at&&(!s.reviewQueue||!booking?.academic_series_id||booking.acknowledged_at)&&<Action icon={classCard?"release":undefined} tone={classCard?"release":undefined} disabled={disable} onClick={()=>showConfirm({kind:"propose",id:r.id,version:r.updated_at},"Propose early release?","Security must physically confirm vacancy before the reserved interval is released.")}>Propose release</Action>}
        {classCard&&locatedRoom&&<Action icon="map" onClick={locate}>Locate on map</Action>}
      </div>}
      {(kind==="review"||r.workflow==="review")&&<div className="ops-actions">
        {r.status==="pending"&&<>{canApprove?<Action primary disabled={disable} onClick={()=>decide("approved")}>Approve</Action>:<span className="ops-muted" data-approval-blocked>{!future?"Start time passed":roomConflict(s,r.room_id,r.starts_at,r.ends_at)?"Booking conflict":"Room unavailable"}</span>}<Action disabled={disable} onClick={()=>decide("rejected")}>Reject</Action></>}
        {r.status==="approved"&&future&&<Action disabled={disable} onClick={()=>decide("cancelled")}>Cancel future booking</Action>}
      </div>}
      {securityCard&&r.workflow!=="review"&&<div className="ops-actions">
        {condition&&condition.state!=="restricted"&&active&&
          (r.workflow==="acknowledge"?
            <Action primary icon="check" disabled={disable} onClick={()=>showConfirm({kind:"acknowledge",id:r.id,version:r.updated_at,roomVersion:condition.version},"Acknowledge session?","Confirm that the instructor is present and the room is occupied.")}>Acknowledge</Action>:
            <Action primary icon="check" disabled={disable} onClick={()=>showConfirm({kind:"confirm",id:r.id,version:r.updated_at,roomVersion:condition.version},"Confirm release?","Confirm the room is vacant to release the remaining time.")}>Confirm release</Action>)}
        {locatedRoom&&<Action icon="map" onClick={locate}>Locate on map</Action>}
      </div>}
      {kind==="queue"&&!r.workflow&&<><p>Room observation: {conditionLabel(condition,now)}</p>
        {condition&&s.rooms.find(x=>x.id===r.room_id)&&<ConditionActions room={s.rooms.find(x=>x.id===r.room_id)!} version={condition.version} restricted={condition.state==="restricted"} disabled={disable} confirm={showConfirm}/>}
        {active&&r.release_requested_at&&condition&&condition.state!=="restricted"&&<div className="ops-actions"><Action primary disabled={disable} onClick={()=>showConfirm({kind:"confirm",id:r.id,version:r.updated_at,roomVersion:condition.version},"Confirm vacant and release?","By confirming, you attest the room is physically vacant. The remaining approved interval will be released.")}>Confirm vacant & release</Action></div>}
      </>}
    </article>;
  };
  const writeFeedback=state.notice?.variant==="error"&&<div className="ops-status ops-warning ops-write-feedback"><div role="alert" aria-atomic="true"><strong>{state.notice.recovery==="check-status"?"Check action status":"Action needs attention"}</strong><p>{state.notice.message}</p></div><div className="ops-actions">{(state.notice.recovery==="refresh"||state.notice.recovery==="check-status")&&<Action onClick={()=>void store.refresh()} disabled={state.busy||state.refreshing||state.status==="offline"}>Refresh records</Action>}<Action onClick={()=>store.clearNotice()}>Dismiss</Action></div></div>;
  return <div className="ops-workspace">
    <div className="page-heading ops-heading"><div><h1>{pageTitle}</h1></div><div className="heading-actions ops-heading-actions"><span className="ops-sync" data-status={state.status} title={s ? "Updated "+formatCampusTime(s.server_time)+" PHT" : undefined} role="status"><i/>{syncLabel}{state.refreshing&&!state.busy&&state.status!=="connecting"&&state.status!=="offline"?" · Refreshing":""}</span><Action onClick={()=>void store.refresh()} disabled={state.busy||state.refreshing||state.status==="offline"}>Refresh</Action></div></div>
    {state.notice?.variant==="success"&&<AuthNoticeToast key={state.notice.id} variant="success" message={state.notice.message}/>}
    {!bookingVisible&&writeFeedback}
    {state.busy&&<p className="ops-status" role="status">Saving and refreshing records…</p>}
    {(state.failure||stale||state.status==="offline")&&<div className="ops-status ops-warning" role="alert">{state.status==="offline"?(s?"You are offline. You can view the last updated information. Changes will be available when you reconnect.":"You are offline. Reconnect to load room information."):stale?"Room information may be out of date. Refresh before making changes.":errorText(state)}</div>}
    {!s?(state.status==="connecting"&&!state.failure?<DashboardSkeleton role={role} nav={nav} title={pageTitle}/>:<Panel title="Room information unavailable"><Empty>Room information is unavailable. Refresh or contact campus support.</Empty></Panel>):
    <>
    {nav==="reports"&&role==="admin"&&<ReportsPage snapshot={s} now={now} fresh={fresh&&!state.busy} store={store}/>}
    {nav==="notifications"&&<NotificationPage snapshot={s} role={role} now={now} disabled={disable} store={store} onNav={onNav} confirm={showConfirm}/>}
    {nav==="relocations"&&<RelocationPage snapshot={s} role={role} now={now} disabled={disable} store={store} confirm={showConfirm}/>}
    {nav==="map"&&<CampusMap reserve={owner ? chooseRoom : undefined} BuildingView={BuildingView} initialRoomId={mapRoomId} snapshot={s} role={role} now={now} fresh={fresh} disabled={disable} interval={interval} renderRoom={renderRoom} confirm={showConfirm}/>}
    {nav==="directory"&&<Panel title="Room list">
      {overview&&<><dl className="ops-directory-overview" aria-label="Campus inventory summary"><div><dt>Active buildings</dt><dd>{overview.buildings}</dd></div><div><dt>Registered rooms</dt><dd>{overview.rooms}</dd></div><div><dt>Available</dt><dd>{overview.clear??"—"}</dd></div><div><dt>Safety restrictions</dt><dd>{overview.restricted??"—"}</dd></div></dl></>}
      <div className="ops-filters"><label>Search rooms<input value={query} onChange={e=>{setQuery(e.target.value);setDirectoryPage(1);}} placeholder="Room code, name or building"/></label><label>Building<select value={building} onChange={e=>{setBuilding(e.target.value);setFloor("");setDirectoryPage(1);}}><option value="">All buildings</option>{s.buildings.filter(b=>b.active).map(b=><option key={b.id} value={b.id}>{b.name} · {b.campus_name}</option>)}</select></label>
        <label>Floor<select value={floor} onChange={e=>{setFloor(e.target.value);setDirectoryPage(1);}}><option value="">All floors</option>{floors.map(f=><option key={f} value={String(f)}>{floorLabel(f)}</option>)}</select></label>
        <label>Minimum capacity<input type="number" min={1} step={1} value={capacity} onChange={e=>{setCapacity(e.target.value);setDirectoryPage(1);}} placeholder="Any capacity"/></label>
      </div>
      <div className="ops-filter-footer"><label className="ops-filter-check"><input type="checkbox" checked={onlyClear} onChange={e=>{setOnlyClear(e.target.checked);setDirectoryPage(1);}}/> Available for the next hour</label><span role="status" className="ops-muted">{filtered.length} of {activeRooms.length} rooms</span><Action onClick={()=>{setQuery("");setBuilding("");setFloor("");setCapacity("");setOnlyClear(false);setDirectoryPage(1);}}>Clear filters</Action></div>
      {overview&&capacity!==""&&overview.unlisted>0&&<p className="ops-muted">{overview.unlisted} registered {overview.unlisted===1?"room has":"rooms have"} no recorded capacity and {overview.unlisted===1?"is":"are"} excluded from this capacity filter.</p>}
      {page.pages>1&&<nav className="ops-directory-pages" aria-label="Room result pages"><p role="status">Showing {page.start}–{page.end} of {filtered.length} rooms</p><div><button type="button" className="btn btn-ghost ops-action" data-directory-prev disabled={page.page===1} onClick={()=>setDirectoryPage(page.page-1)}>Previous</button><span>Page {page.page} of {page.pages}</span><button type="button" className="btn btn-ghost ops-action" data-directory-next disabled={page.page===page.pages} onClick={()=>setDirectoryPage(page.page+1)}>Next</button></div></nav>}
      {filtered.length?<div className="ops-room-grid">{page.items.map(room=>renderRoom(room))}</div>:<Empty>{activeRooms.length?"No rooms match your filters.":"No active rooms are registered."}</Empty>}
    </Panel>}
    {bookingVisible&&<dialog className="ops-booking" ref={bookingDialog} aria-labelledby="booking-title"
      onClick={event=>{if(outsideDialog(event))closeBooking();}}
      onCancel={event=>{event.preventDefault();closeBooking();}}>
      <header><h2 id="booking-title">{role==="instructor"?"Academic booking":"Request a room"}</h2>
      </header>
      <p>Philippine time (PHT)</p>
      <form className="ops-form" aria-busy={state.busy} onSubmit={e=>void submit(e)}>
        <label>Room<select required disabled={state.busy} value={draft.room} onChange={e=>updateDraft("room",e.target.value)}><option value="">Select room</option>{activeRooms.map(r=><option key={r.id} value={r.id} disabled={s.conditions.some(c=>c.room_id===r.id&&c.state==="restricted")}>{r.code} · {r.name} · {s.buildings.find(b=>b.id===r.building_id)?.name}</option>)}</select></label>
        <div className="ops-two"><label>Start date and time<input type="datetime-local" required disabled={state.busy} value={draft.start} onChange={e=>updateDraft("start",e.target.value)}/></label><label>End date and time<input type="datetime-local" required disabled={state.busy} value={draft.end} onChange={e=>updateDraft("end",e.target.value)}/></label></div>
        {role==="instructor"&&<><DepartmentField optional value={department} change={setDepartment}/><SubjectOptions department={department}/></>}
        <label>Course (optional)<input list={role==="instructor"?"campus-subjects":undefined} maxLength={120} disabled={state.busy} value={draft.course} onChange={e=>updateDraft("course",e.target.value)}/></label>
        <label>Purpose<textarea required maxLength={500} rows={2} disabled={state.busy} value={draft.purpose} onChange={e=>updateDraft("purpose",e.target.value)}/></label>
        {formError&&<p className="ops-reason" role="alert">{formError}</p>}
        {!formError&&requestAvailability&&requestAvailability!=="clear"&&<p className="ops-reason ops-request-preview" role="status">{requestAvailability==="conflict"?"This room is booked at that time. Choose another time.":requestAvailability==="restricted"?"This room is restricted. Choose another room.":"Availability cannot be verified. Refresh before booking."}</p>}
        {!fresh&&<p role="alert">Room data is unavailable. Reconnect or close and refresh.</p>}
        {writeFeedback}
        <div className="ops-booking-actions">
          <button type="button" className="btn btn-ghost" onClick={closeBooking} disabled={state.busy}>Cancel</button>
          <button className="btn btn-primary ops-action" type="submit" disabled={disable||!activeRooms.length}>{state.busy?"Submitting…":"Submit"}</button>
        </div>
      </form>
    </dialog>}
    {nav==="reservations"&&owner&&<Panel title={role==="instructor"?"My academic bookings":"My reservations"}>
      <BookingList key={bookingRevision} records={s.reservations} now={now} render={r=>renderTask(r,"reservation")} disabled={disable} request={()=>onNav("request")}/>
    </Panel>}
    {nav==="queue"&&role==="security"&&<Panel title="Verification & release queue" description={s.reviewQueue?"Review requests and verify class sessions and releases.":"Inspect the room before confirming its condition."}>
      {s.reviewQueue?<SecurityQueue tasks={s.tasks} render={r=>renderTask(r,"queue")}/>:s.tasks.filter(r=>r.status==="pending"&&Date.parse(r.starts_at)>now||r.status==="approved"&&Date.parse(r.ends_at)>now).length?s.tasks.filter(r=>r.status==="pending"&&Date.parse(r.starts_at)>now||r.status==="approved"&&Date.parse(r.ends_at)>now).map(r=>renderTask(r,"queue")):<Empty>No active verification or release tasks.</Empty>}
    </Panel>}
    {nav==="reviews"&&role==="admin"&&reviewSummary&&<>
      <ReviewMetrics rooms={activeRooms.length} booked={reviewSummary.booked} pending={reviewSummary.pending}
        restricted={restrictedRooms.length}
        onNav={onNav} onReview={view=>{
          setReviewView(view);
          reviewFilter.current?.focus({preventScroll:true});
          reviewFilter.current?.scrollIntoView({block:"center",behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
        }}/>
      <section className="ops-panel ops-review-list" aria-label="Reservation queue">
      <div className="ops-filters ops-review-filters"><label>Show reservations<select ref={reviewFilter} data-review-view value={reviewView} onChange={e=>setReviewView(e.target.value as ReviewView)}><option value="current">Current requests and bookings</option><option value="pending">Pending requests</option><option value="history">History ({reviewSummary.history})</option><option value="booked">Active or upcoming</option><option value="all">All records</option></select></label><p className="ops-muted" role="status">{visibleReviews.length} of {reviewSummary.total} loaded reservations{!fresh?" · Last known":""}</p></div>
      {visibleReviews.length?visibleReviews.map(r=>renderTask(r,"review")):<Empty>{reviewView==="current"?"No current requests or bookings.":reviewView==="pending"?"No pending requests.":reviewView==="history"?"No reservation history.":reviewView==="booked"?"No active or upcoming bookings.":"No reservations to review."}</Empty>}
    </section>
    <QueueAnalytics reservations={s.reservations} updated={formatCampusTime(s.server_time)} fresh={fresh}/>
    </>}
    {nav==="restrictions"&&role==="admin"&&<Panel title="Safety restrictions" description="Clear restrictions only after the responsible campus team resolves the issue.">
      {restrictedRooms.length?restrictedRooms.map(room=>renderRoom(room)):<Empty>No active safety restrictions.</Empty>}
    </Panel>}
    {nav==="academic"&&(role==="admin"||role==="instructor")&&<AcademicSchedule snapshot={s} role={role} now={now} disabled={disable} store={store} renderRecord={r=>renderTask(r,role==="admin"?"review":"reservation")}/>}
    {nav==="inventory"&&role==="admin"&&<Inventory snapshot={s} disabled={disable} store={store} now={now} confirm={showConfirm}/>}
    </>
    }
    <dialog ref={dialogRef} className={flag?"ops-booking ops-flag-dialog":"ops-confirm"} aria-label={confirm?.title??"Confirm action"}
      onCancel={()=>setConfirm(null)} onClick={e=>{if(outsideDialog(e))setConfirm(null);}}>
      {confirm&&flag?<form className="ops-form" onSubmit={e=>{
        e.preventDefault();
        if(disable||!flag.reason)return;
        setConfirm(null);
        void store.mutate(flag);
      }}>
        <h2>{confirm.title}</h2>
        <p className="ops-muted">{confirm.description}</p>
        <label>Reason<select required value={flag.reason??""} onChange={e=>setConfirm({...confirm,command:{...flag,reason:e.target.value}})}>
          <option value="" disabled>Select a reason</option>
          {FLAG_REASONS.map(r=><option key={r}>{r}</option>)}
        </select></label>
        <div className="ops-booking-actions">
          <button type="button" className="btn btn-ghost" onClick={()=>setConfirm(null)}>Cancel</button>
          <button type="submit" className="btn ops-danger" disabled={disable||!flag.reason}>Submit</button>
        </div>
      </form>:confirm&&<div><h2>{confirm.title}</h2><p>{confirm.description}</p><div className="ops-actions"><Action onClick={()=>setConfirm(null)}>Back</Action><Action primary disabled={disable} onClick={()=>{const command=confirm.command;setConfirm(null);void store.mutate(command);}}>Confirm action</Action></div></div>}
    </dialog>
  </div>;
}

function ConditionActions({room,version,restricted,disabled,confirm}:{room:Room;version:number;restricted:boolean;disabled:boolean;confirm:(command:Command,title:string,description:string)=>void}){
  if(restricted)return <p className="ops-muted">Administrator clearance required.</p>;
  return <>
    <div className="ops-actions ops-verification-actions">
      <Action disabled={disabled} onClick={()=>confirm({kind:"condition",roomId:room.id,action:"vacant",version},"Confirm physical vacancy?","Inspect "+room.code+" before confirming that no one is using the room. This observation does not approve or release a reservation.")}>Confirm vacancy</Action>
      <Action disabled={disabled} onClick={()=>confirm({kind:"condition",roomId:room.id,action:"occupied",version},"Confirm physical occupancy?","Inspect "+room.code+" before recording occupancy.")}>Confirm occupied</Action>
      <button type="button" className="btn ops-action ops-danger" disabled={disabled}
        onClick={()=>confirm({kind:"condition",roomId:room.id,action:"flag",version},"Flag room · "+room.code,
          "New requests and approvals will be blocked until an administrator clears the restriction.")}>
        <Icon name="warning" size={16}/> Flag room
      </button>
    </div>
  </>;
}

function Inventory({snapshot,disabled,store,now,confirm}:{snapshot:Snapshot;disabled:boolean;store:OperationsStore;now:number;confirm:(command:Command,title:string,description:string)=>void}){
  const [b,setB]=useState({campus_name:"",code:"",name:""});
  const [r,setR]=useState({building_id:"",code:"",name:"",floor:"",capacity:""});
  const [error,setError]=useState("");
  const addBuilding=async(e:FormEvent)=>{
    e.preventDefault();setError("");
    const input={campus_name:b.campus_name.trim(),code:b.code.trim(),name:b.name.trim()};
    if(Object.values(input).some(v=>!v)){setError("Fill in the verified campus, building code and name.");return;}
    if(duplicateBuilding(snapshot,input.campus_name,input.code)){setError("This building code is already registered for the campus. Review the inventory below.");return;}
    if(await store.mutate({kind:"building",input}))setB({campus_name:"",code:"",name:""});
  };
  const addRoom=async(e:FormEvent)=>{
    e.preventDefault();setError("");
    const floor=Number(r.floor),capacity=r.capacity===""?null:Number(r.capacity);
    if(!snapshot.buildings.some(b=>b.id===r.building_id&&b.active)||!r.code.trim()||!r.name.trim()||!r.floor||!Number.isInteger(floor)||floor<-32768||floor>32767||(capacity!==null&&(!Number.isInteger(capacity)||capacity<1||capacity>2147483647))){setError("Enter a registered building, room code, name, valid floor and optional positive capacity.");return;}
    if(duplicateRoom(snapshot,r.building_id,r.code)){setError("This room code is already registered in the selected building. Review the inventory below.");return;}
    if(await store.mutate({kind:"room",input:{building_id:r.building_id,code:r.code.trim(),name:r.name.trim(),floor,capacity}}))setR(old=>({...old,code:"",name:"",floor:"",capacity:""}));
  };
  return <Panel title="Campus inventory" description="Manage buildings, rooms and capacities. New rooms start with an unknown physical condition.">
    {error&&<p className="ops-reason" role="alert">{error}</p>}
    <div className="ops-inventory">
      <form className="ops-form" onSubmit={e=>void addBuilding(e)}><h3>Register building</h3><label>Campus name<input required maxLength={120} value={b.campus_name} onChange={e=>setB({...b,campus_name:e.target.value})}/></label><label>Building code<input required maxLength={32} value={b.code} onChange={e=>setB({...b,code:e.target.value})}/></label><label>Building name<input required maxLength={120} value={b.name} onChange={e=>setB({...b,name:e.target.value})}/></label><button type="submit" className="btn btn-primary ops-action" disabled={disabled}>Register building</button></form>
      <form className="ops-form" onSubmit={e=>void addRoom(e)}><h3>Register room</h3><label>Building<select required value={r.building_id} onChange={e=>setR({...r,building_id:e.target.value})}><option value="">Select building</option>{snapshot.buildings.filter(b=>b.active).map(b=><option key={b.id} value={b.id}>{b.name} · {b.campus_name}</option>)}</select></label><label>Room code<input required maxLength={40} value={r.code} onChange={e=>setR({...r,code:e.target.value})}/></label><label>Room name<input required maxLength={120} value={r.name} onChange={e=>setR({...r,name:e.target.value})}/></label><div className="ops-two"><label>Floor<input type="number" required step={1} min={-32768} max={32767} value={r.floor} onChange={e=>setR({...r,floor:e.target.value})}/></label><label>Capacity (optional)<input type="number" step={1} min={1} max={2147483647} value={r.capacity} onChange={e=>setR({...r,capacity:e.target.value})}/></label></div><button type="submit" className="btn btn-primary ops-action" disabled={disabled||!snapshot.buildings.some(b=>b.active)}>Register room</button></form>
    </div>
    <p className="ops-muted">{snapshot.buildings.length} registered buildings · {snapshot.rooms.length} registered rooms</p>
    <InventoryRegistry snapshot={snapshot} disabled={disabled} store={store} now={now} confirm={confirm}/>
  </Panel>;
}

function SecurityQueue({tasks,render}:{tasks:Task[];render:(task:Task)=>ReactNode}){
  const [previous,setPrevious]=useState(tasks)
  const key=(t:Task)=>t.id+t.workflow
  const current=new Set(tasks.map(key))
  const rows=[...tasks]
  previous.forEach((t,i)=>{if(!current.has(key(t)))rows.splice(i,0,t)})
  useEffect(()=>{
    if(previous===tasks)return
    if(!previous.some(t=>!tasks.some(next=>key(next)===key(t)))||window.matchMedia('(prefers-reduced-motion: reduce)').matches){
      setPrevious(tasks);return
    }
    const timeout=setTimeout(()=>setPrevious(tasks),290)
    return ()=>clearTimeout(timeout)
  },[tasks,previous])
  return rows.length?<div className="ops-review-list security-cards">{rows.map(t=><div key={key(t)} className="security-item" inert={!current.has(key(t))}><div>{render(t)}</div></div>)}</div>:<Empty>No outstanding requests.</Empty>
}
