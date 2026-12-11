import type { ReactNode } from "react";
import type { AppRole } from "../auth/types";
import "./skeletons.css";

// Presentation only. Never manufacture records, counts, links or enabled
// controls to represent an outstanding authorized request.
export function SkeletonBlock({width="100%",height=12,pill=false}:{width?:string;height?:number;pill?:boolean}){
  return <span aria-hidden="true" className={"ops-skeleton-block"+(pill?" ops-skeleton-pill":"")} style={{width,height}}/>;
}
function Lines({widths=["76%","48%"]}:{widths?:string[]}){
  return <div className="ops-skeleton-lines">{widths.map((width,i)=><SkeletonBlock key={i} width={width} height={i===0?16:12}/>)}</div>;
}
function Fields({labels,columns=true}:{labels:string[];columns?:boolean}){
  return <div className={columns?"ops-two ops-skeleton-fields":"ops-skeleton-fields"}>{labels.map(label=><div key={label} className="ops-skeleton-field"><span>{label}</span><SkeletonBlock height={44}/></div>)}</div>;
}
function Actions({count=2}:{count?:number}){
  return <div className="ops-actions ops-skeleton-actions">{Array.from({length:count},(_,i)=><SkeletonBlock key={i} width={i===0?"148px":"112px"} height={44} pill/>)}</div>;
}
function Summary({labels,review=false}:{labels:string[];review?:boolean}){
  return <div className={"ops-directory-overview"+(review?" ops-review-overview":"")}>{labels.map(label=><div key={label}><span className="ops-skeleton-caption">{label}</span><SkeletonBlock width="64px" height={34}/></div>)}</div>;
}
function Record({kind="booking",role}:{kind?:"booking"|"room"|"class"|"notice"|"building"|"inventory"|"queue"|"restriction";role:AppRole}){
  const owner=role==="student"||role==="instructor";
  return <div className={"ops-skeleton-card ops-skeleton-"+kind} data-skeleton-kind={kind}>
    {kind==="class"?<><div className="ops-class-top"><SkeletonBlock width="86px" height={25} pill/><SkeletonBlock width="140px"/></div><Lines widths={["66%","80%"]}/></>:<div className="ops-row-head"><Lines/><SkeletonBlock width="86px" height={25} pill/></div>}
    {kind==="building"||kind==="inventory"?<SkeletonBlock width="36%" height={12}/>:<>
      <SkeletonBlock width={kind==="notice"?"92%":"68%"} height={12}/>
      {kind==="room"&&<div className="ops-slot-summary"><SkeletonBlock width="65%" height={16}/><SkeletonBlock width="42%"/></div>}
      {kind==="class"&&<div className="ops-class-observation"><SkeletonBlock width="72%" height={14}/><SkeletonBlock width="90%"/></div>}
      {kind==="notice"&&<SkeletonBlock width="66%"/>}
      {kind!=="notice"&&(kind!=="room"||owner||role==="security")&&<Actions count={kind==="restriction"||kind==="room"&&owner?1:2}/>}
      {role==="security"&&(kind==="room"||kind==="queue")&&<Fields labels={["Safety issue"]} columns={false}/>}
    </>}
  </div>;
}
function Records({role,kind="booking",count=2,grid=false}:{role:AppRole;kind?:"booking"|"room"|"class"|"notice"|"building"|"inventory"|"queue"|"restriction";count?:number;grid?:boolean}){
  return <div className={grid?"ops-room-grid":"ops-skeleton-stack"}>{Array.from({length:count},(_,i)=><Record key={i} role={role} kind={kind}/>)}</div>;
}
function SlotControls(){
  return <div className="ops-availability-controls"><div className="ops-row-head"><div><h3>Check a time slot</h3><p>Philippine time (PHT).</p></div><SkeletonBlock height={44} width="104px" pill/></div><Fields labels={["Start date and time","End date and time"]}/></div>;
}
function ReportForm(){
  return <div className="ops-form ops-report-form"><Actions count={3}/><Fields labels={["From (PHT)","Through (PHT)"]}/><Fields labels={["Building"]} columns={false}/><SkeletonBlock width="84%"/><Actions/></div>;
}
function FormShape({title,children}:{title?:string;children:ReactNode}){
  return <div className="ops-form">{title&&<h3>{title}</h3>}{children}<Actions count={1}/></div>;
}
function NoticeShape({role}:{role:AppRole}){
  return <><Fields labels={["Show","Search notifications"]}/><Records role={role} kind="notice"/>
    {role==="admin"&&<FormShape title="Publish campus announcement"><Fields labels={["Audience","Visible for (days)"]}/><Fields labels={["Title"]} columns={false}/><div className="ops-skeleton-field"><span>Message</span><SkeletonBlock height={112}/></div></FormShape>}</>;
}
function AcademicShape({role}:{role:AppRole}){
  return <>{role==="admin"&&<FormShape title="Publish class occurrences"><Fields labels={["Instructor","Room","Course","Section","First start (PHT)","First end (PHT)"]}/><Fields labels={["Weekly occurrences"]} columns={false}/></FormShape>}
    <Fields labels={role==="admin"?["Search classes","Show","Instructor"]:["Search classes","Show"]}/><Records role={role} kind={role==="instructor"?"class":"booking"}/></>;
}
export function DashboardSkeleton({role,nav,title}:{role:AppRole;nav:string;title:string}){
  let content:ReactNode;
  switch(nav){
    case "directory":content=<><Summary labels={["Active buildings","Registered rooms","No approved conflict","Safety restrictions"]}/><SkeletonBlock width="82%"/><SlotControls/><Fields labels={["Search rooms","Building","Floor","Minimum capacity"]}/><div className="ops-filter-footer"><SkeletonBlock width="220px"/><SkeletonBlock width="96px" height={44} pill/></div><Records role={role} kind="room" grid count={4}/></>;break;
    case "reviews":content=<>
      <div className="ops-metrics">{Array.from({length:4},(_,i)=><SkeletonBlock key={i} height={128}/>)}</div>
      <SkeletonBlock height={230}/>
      <Summary review labels={["Pending requests","Active or upcoming","History"]}/><Fields labels={["Show reservations"]}/><Records role={role}/></>;break;
    case "request":content=<FormShape><Fields labels={["Room"]} columns={false}/><Fields labels={["Start date and time","End date and time"]}/><Fields labels={["Course (optional)"]} columns={false}/><div className="ops-skeleton-field"><span>Purpose</span><SkeletonBlock height={88}/></div></FormShape>;break;
    case "map":content=<><Lines/><div className="ops-map-frame"><div className="ops-skeleton-map ops-skeleton-block"/></div><Fields labels={["Find a building"]} columns={false}/><div className="ops-campus-building-grid">{Array.from({length:4},(_,i)=><Record key={i} role={role} kind="building"/>)}</div></>;break;
    case "inventory":content=<><div className="ops-inventory"><FormShape title="Register building"><Fields labels={["Campus name","Building code","Building name"]} columns={false}/></FormShape><FormShape title="Register room"><Fields labels={["Building","Room code","Room name"]} columns={false}/><Fields labels={["Floor","Capacity (optional)"]}/></FormShape></div><Fields labels={["Find inventory","Inventory view"]}/><Records role={role} kind="inventory" count={4}/></>;break;
    case "academic":content=<AcademicShape role={role}/>;break;
    case "reports":content=<ReportForm/>;break;
    case "notifications":content=<NoticeShape role={role}/>;break;
    case "relocations":content=<>{role==="admin"&&<FormShape title="Propose a replacement room"><Fields labels={["Affected reservation","Replacement room"]}/><Fields labels={["Reason"]} columns={false}/></FormShape>}<Fields labels={["Show"]}/><Records role={role}/></>;break;
    case "restrictions":content=<Records role={role} kind="restriction"/>;break;
    case "reservations":content=<Records role={role} kind={role==="instructor"?"class":"booking"}/>;break;
    case "queue":content=<Records role={role} kind="queue"/>;break;
    default:content=<Records role={role}/>;break;
  }
  return <section className="ops-panel ops-skeleton-panel" data-skeleton-section={nav}>
    <header><h2>{title}</h2><p role="status">Loading campus records…</p></header>
    <div className="ops-skeleton-stack" aria-busy="true" aria-hidden="true">{content}</div>
  </section>;
}
export function ReportResultsSkeleton({days}:{days:number}){
  const rows=Number.isFinite(days)?Math.min(90,Math.max(1,Math.floor(days))):7;
  return <div className="ops-skeleton-stack" data-report-skeleton>
    <p className="ops-muted" role="status">Retrieving authorized aggregate records…</p>
    <div aria-hidden="true" aria-busy="true" className="ops-skeleton-stack">
      <div className="ops-report-meta"><SkeletonBlock width="58%" height={16}/><SkeletonBlock width="42%"/></div>
      <div className="ops-report-kpis">{["Room requests","Class occurrences created","Allocated hours","Confirmed releases","Restrictions reported","Completed relocations"].map(label=><div key={label} className="ops-report-kpi"><span>{label}</span><SkeletonBlock width="64px" height={36}/></div>)}</div>
      <div className="ops-skeleton-card ops-report-section"><h3>Daily activity</h3><Fields labels={["Metric"]} columns={false}/><div className="ops-report-bars">{Array.from({length:rows},(_,i)=><div className="ops-report-bar" key={i}><SkeletonBlock/><SkeletonBlock height={12}/><SkeletonBlock/></div>)}</div></div>
      <div className="ops-report-pair">{["New records by current status","Current room conditions"].map((title,i)=><div className="ops-skeleton-card ops-report-section" key={title}><h3>{title}</h3>{Array.from({length:i===0?4:6},(_,j)=><div className="ops-report-value" key={j}><SkeletonBlock width="62%"/><SkeletonBlock width="40px" height={14}/></div>)}</div>)}</div>
      <div className="ops-skeleton-card"><h3>Rooms by allocated hours</h3><Lines/><Lines/></div>
    </div>
  </div>;
}
export function InboxSkeleton(){
  return <div className="ops-skeleton-inbox" data-inbox-skeleton>
    <p role="status" className="ops-skeleton-caption">Loading updates…</p>
    <div aria-hidden="true" aria-busy="true" className="ops-skeleton-stack">{Array.from({length:3},(_,i)=><div className="ops-skeleton-card" key={i}><div className="ops-actions"><SkeletonBlock width="76px" height={22} pill/><SkeletonBlock width="80px"/></div><Lines widths={["80%","96%","65%"]}/></div>)}</div>
  </div>;
}
