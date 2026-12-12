import { DepartmentField, Faculty, SubjectOptions } from "./Faculty";
import { courseLabel, departments, courseDetails } from "./subjects";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { classIntervals, classConflict, type ClassDraft } from "./academic";
import { nextRequestWindow } from "./availability";
import { formatCampusTime, type AcademicSeriesInput, type Reservation, type Snapshot } from "./model";
import { roomIsActive } from "./inventory";
import type { OperationsStore } from "./store";

type Props={snapshot:Snapshot;role:"admin"|"instructor";now:number;disabled:boolean;store:OperationsStore;renderRecord:(r:Reservation)=>ReactNode};
const emptyDraft=(now:number):ClassDraft=>({instructor:"",room:"",course:"",section:"",...nextRequestWindow(now),weeks:"1"});
export function AcademicSchedule({snapshot,role,now,disabled,store,renderRecord}:Props){
  const [draft,setDraft]=useState(()=>emptyDraft(now));
  const [department,setDepartment]=useState(departments[0]);
  const course=courseLabel(draft.course,department);
  const instructor=snapshot.academic_instructors?.find(i=>i.id===draft.instructor);
  const [verified,setVerified]=useState(false);
  const [error,setError]=useState("");
  const [query,setQuery]=useState("");
  const [filter,setFilter]=useState("upcoming");
  const [instructorFilter,setInstructorFilter]=useState("");
  const retry=useRef<{fingerprint:string;key:string}|null>(null);
  const supported=snapshot.academic_instructors!==undefined;
  const intervals=classIntervals(draft,now);
  const problem=intervals&&draft.instructor?classConflict(snapshot,draft,intervals):null;
  const valid=!!intervals&&!!draft.course.trim()&&!!draft.section.trim()&&course.length<=120&&draft.section.trim().length<=80&&!!draft.instructor;
  const payload=valid&&intervals?{p_instructor_id:draft.instructor,p_room_id:draft.room,p_course:course,p_section:draft.section.trim(),p_starts_at:intervals[0].starts_at,p_ends_at:intervals[0].ends_at,p_weeks:intervals.length}:null;
  const fingerprint=payload?JSON.stringify(payload):"";
  // Same payload retains its UUID after ambiguous responses. A retry can
  // succeed even if its own published rows now occupy the requested slots.
  const sameRetry=!!payload&&retry.current?.fingerprint===fingerprint;
  const update=(name:keyof ClassDraft,value:string)=>{setDraft(old=>({...old,[name]:value}));setVerified(false);setError("");};
  const publish=async(e:FormEvent)=>{
    e.preventDefault();setError("");
    if(role!=="admin"||disabled||!supported||!payload||!verified)return;
    if(problem&&!sameRetry){setError(problem);return;}
    if(!sameRetry)retry.current={fingerprint,key:crypto.randomUUID()};
    const input:AcademicSeriesInput={...payload,p_series_id:retry.current!.key};
    if(await store.mutate({kind:"publish-academic",input})){
      retry.current=null;setDraft(emptyDraft(now));setVerified(false);setFilter("upcoming");setQuery("");setInstructorFilter("");
    }
  };
  const classes=snapshot.reservations.filter(r=>r.academic_series_id);
  const records=classes.filter(r=>(filter==="all"||(filter==="upcoming"?r.status==="approved"&&Date.parse(r.ends_at)>now:r.status!=="approved"||Date.parse(r.ends_at)<=now))
    &&(!instructorFilter||r.academic_instructor_id===instructorFilter)
    &&[r.course,r.academic_section,snapshot.rooms.find(room=>room.id===r.room_id)?.code].join(" ").toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a,b)=>Date.parse(a.starts_at)-Date.parse(b.starts_at));
  return <section className="ops-panel ops-academic">
    <header><h2>{role==="admin"?"Academic schedules":"My class schedule"}</h2><p>{role==="admin"?"Publish classes in Philippine time.":"Class times are in PHT."}</p></header>
    {!supported?<p className="ops-status ops-warning">Academic schedules are unavailable. Refresh campus records or contact campus support. Existing room reservations remain available.</p>:<>
      {role==="admin"&&<form className="ops-form ops-academic-form" onSubmit={e=>void publish(e)}>
        <h3>Publish class occurrences</h3>
        {!snapshot.academic_instructors?.length&&<p className="ops-empty">No active instructor accounts are available. Provision approved instructor accounts before assigning classes.</p>}
        <div className="ops-two">
          <label>Instructor<select data-academic-instructor required value={draft.instructor} onChange={e=>update("instructor",e.target.value)}><option value="">Select active instructor</option>{snapshot.academic_instructors?.map(i=><option key={i.id} value={i.id}>{i.display_name}{i.email?" · "+i.email:" · "+i.id}</option>)}</select></label>
          <label>Room<select data-academic-room required value={draft.room} onChange={e=>update("room",e.target.value)}><option value="">Select active room</option>{snapshot.rooms.filter(r=>roomIsActive(snapshot,r)).map(r=><option key={r.id} value={r.id} disabled={snapshot.conditions.some(c=>c.room_id===r.id&&c.state==="restricted")}>{r.code} · {r.name} · {snapshot.buildings.find(b=>b.id===r.building_id)?.name}</option>)}</select></label>
        </div>
        <DepartmentField value={department} change={value=>{setDepartment(value);setVerified(false);setError("");}}/>
        {instructor&&<Faculty person={instructor} department={department}/>}
        <SubjectOptions department={department}/>
        <div className="ops-two"><label>Course<input list="campus-subjects" placeholder="Course code or title" data-academic-course required maxLength={120} value={draft.course} onChange={e=>update("course",e.target.value)}/></label><label>Section<input data-academic-section required maxLength={80} value={draft.section} onChange={e=>update("section",e.target.value)}/></label></div>
        <div className="ops-two"><label>First start (PHT)<input required type="datetime-local" value={draft.start} onChange={e=>update("start",e.target.value)}/></label><label>First end (PHT)<input required type="datetime-local" value={draft.end} onChange={e=>update("end",e.target.value)}/></label></div>
        <label>Weekly occurrences<input data-academic-weeks type="number" min={1} max={16} step={1} required value={draft.weeks} onChange={e=>update("weeks",e.target.value)}/></label>
        <p className="ops-muted">One occurrence creates a single class. More than one repeats at the same weekday and time, up to 16 weeks. A conflict rejects the entire series.</p>
        {course.length>120&&<p role="alert" className="ops-reason">Shorten the course name. The course and department together must fit 120 characters.</p>}
        {intervals&&<details className="ops-academic-preview" open><summary>{course&&courseDetails(course).label+" · "}{intervals.length} planned {intervals.length===1?"occurrence":"occurrences"}</summary><ol>{intervals.map(slot=><li key={slot.starts_at}>{formatCampusTime(slot.starts_at)} – {formatCampusTime(slot.ends_at)} PHT</li>)}</ol></details>}
        {(error||problem&&!sameRetry||!intervals&&draft.room)&&<p className="ops-reason" role="alert">{error||problem||"Choose a future interval of at most 24 hours within the next year."}</p>}
        {sameRetry&&<p className="ops-muted">A previous publication was not confirmed. Review the class list; retrying this exact form uses the same series key.</p>}
        <label className="ops-academic-verify"><input data-academic-verify type="checkbox" checked={verified} onChange={e=>setVerified(e.target.checked)}/> I have verified these class details and authorize the room bookings.</label>
        <button className="btn btn-primary ops-action" type="submit" disabled={disabled||!valid||!verified||!!problem&&!sameRetry}>{sameRetry?"Check or retry publication":"Publish class occurrences"}</button>
      </form>}
      <div className="ops-academic-list"><header><h3>{role==="admin"?"Published class schedule":"Assigned classes"}</h3></header>
        <div className="ops-filters"><label>Search classes<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Course, section or room"/></label><label>Show<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="upcoming">Upcoming and active</option><option value="history">Ended and cancelled</option><option value="all">All loaded occurrences</option></select></label>
          {role==="admin"&&<label>Instructor<select value={instructorFilter} onChange={e=>setInstructorFilter(e.target.value)}><option value="">All instructors</option>{snapshot.academic_instructors?.map(i=><option key={i.id} value={i.id}>{i.display_name} · {i.email||i.id}</option>)}</select></label>}
        </div>
        <p className="ops-muted">{records.length} of {classes.length} class occurrences</p>
        {records.length?<div className="ops-academic-records">{records.map(renderRecord)}</div>:<p className="ops-empty">No class occurrences match this view.</p>}
      </div>
    </>}
  </section>;
}
