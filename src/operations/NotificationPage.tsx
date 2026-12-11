import {useRef,useState,type FormEvent} from "react";
import type {AppRole} from "../auth/types";
import {formatCampusTime,type AnnouncementInput,type Command,type NoticeAudience,type Snapshot} from "./model";
import {announcementStatus,audienceLabel,NOTICE_CATEGORIES,noticeDestination,unreadIds,validAnnouncement,visibleNotices} from "./notifications";
import type {OperationsStore} from "./store";

type Props={snapshot:Snapshot;role:AppRole;now:number;disabled:boolean;store:OperationsStore;onNav:(id:string)=>void;confirm:(c:Command,t:string,d:string)=>void};
export function NotificationPage({snapshot,role,now,disabled,store,onNav,confirm}:Props){
  const [filter,setFilter]=useState("all"),[query,setQuery]=useState("");
  const [title,setTitle]=useState(""),[body,setBody]=useState(""),[audience,setAudience]=useState<NoticeAudience>("all"),[days,setDays]=useState("7"),[important,setImportant]=useState(false),[verified,setVerified]=useState(false);
  const retry=useRef<{fingerprint:string;key:string}|null>(null);
  const notices=visibleNotices(snapshot,now),ids=unreadIds(notices);
  const records=notices.filter(n=>(filter==="all"||filter==="unread"&&n.read_at===null||filter==="announcement"&&n.kind==="announcement")&&(n.title+" "+n.body).toLowerCase().includes(query.trim().toLowerCase()));
  const ready=validAnnouncement(title,body,days)&&verified;
  const publish=async(e:FormEvent)=>{
    e.preventDefault();if(role!=="admin"||disabled||!snapshot.announcements||!ready)return;
    const payload={p_audience:audience,p_title:title.trim(),p_body:body.trim(),p_important:important,p_days:Number(days)};
    const fingerprint=JSON.stringify(payload);
    if(retry.current?.fingerprint!==fingerprint)retry.current={fingerprint,key:crypto.randomUUID()};
    const input:AnnouncementInput={...payload,p_id:retry.current.key};
    if(await store.mutate({kind:"publish-announcement",input})){retry.current=null;setTitle("");setBody("");setVerified(false);setImportant(false);}
  };
  return <section className="ops-panel ops-notifications">
    <header><h2>Notifications</h2><p>Review room updates and campus announcements. Read status is saved to your account.</p></header>
    {snapshot.notifications===undefined?<p className="ops-status ops-warning">Notifications are unavailable. Refresh campus records or contact campus support. Check current reservation and room records for updates.</p>:<>
      <div className="ops-row-head"><div><h3>Inbox</h3><p className="ops-muted">{ids.length} unread · {notices.length} of the latest 100 visible notifications</p></div><button className="btn btn-ghost ops-action" type="button" data-notice-read-all disabled={disabled||!ids.length} onClick={()=>void store.mutate({kind:"read-notifications",ids})}>Mark all loaded notifications read</button></div>
      <div className="ops-filters"><label>Show<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">All notifications</option><option value="unread">Unread</option><option value="announcement">Announcements</option></select></label><label>Search notifications<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Title or message"/></label></div>
      <div className="ops-notice-list">{records.length?records.map(n=>{
        const room=snapshot.rooms.find(r=>r.id===n.room_id),building=snapshot.buildings.find(b=>b.id===room?.building_id);
        return <article className="ops-record ops-notice" data-notice-id={n.id} key={n.id} data-unread={n.read_at===null}>
          <div className="ops-row-head"><div><h3>{n.title}</h3><p>{NOTICE_CATEGORIES[n.kind]} · {formatCampusTime(n.created_at)} PHT</p></div><span className="ops-pill" data-kind={n.important?"warning":"neutral"}>{n.important?"Important":n.read_at?"Read":"Unread"}</span></div>
          {room&&<p className="ops-muted">{room.code} · {room.name}{building?" · "+building.name:""}</p>}
          <p className="ops-notice-message">{n.body}</p>
          <p className="ops-muted">Visible until {formatCampusTime(n.expires_at)} PHT{n.important?" · "+(n.read_at?"Read":"Unread"):""}</p>
          <div className="ops-actions">{n.read_at===null&&<button className="btn btn-ghost ops-action" type="button" data-notice-read disabled={disabled} onClick={()=>void store.mutate({kind:"read-notifications",ids:[n.id]})}>Mark as read</button>}
            {n.kind!=="announcement"&&<button type="button" className="btn btn-ghost ops-action" onClick={()=>onNav(noticeDestination(n,role))}>View current records</button>}</div>
        </article>;
      }):<p className="ops-empty">No notifications match this view.</p>}</div>
      {role==="admin"&&snapshot.announcements!==undefined&&<>
        <form className="ops-form ops-announcement-form" onSubmit={e=>void publish(e)}>
          <h3>Publish campus announcement</h3>
          <p className="ops-muted">Announcements are visible to the selected active account roles in the app. Do not include private student details or use this for emergency dispatch.</p>
          <div className="ops-two"><label>Audience<select data-announcement-audience value={audience} onChange={e=>{setAudience(e.target.value as NoticeAudience);setVerified(false);}}>{Object.entries(audienceLabel).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><label>Visible for (days)<input type="number" min={1} max={30} step={1} required value={days} onChange={e=>{setDays(e.target.value);setVerified(false);}}/></label></div>
          <label>Title<input data-announcement-title maxLength={120} required value={title} onChange={e=>{setTitle(e.target.value);setVerified(false);}}/></label>
          <label>Message<textarea data-announcement-body maxLength={2000} rows={4} required value={body} onChange={e=>{setBody(e.target.value);setVerified(false);}}/></label>
          <p className="ops-muted">{body.length}/2000 characters</p>
          <label className="ops-announcement-check"><input type="checkbox" checked={important} onChange={e=>{setImportant(e.target.checked);setVerified(false);}}/> Mark as important</label>
          <label className="ops-announcement-check"><input data-announcement-verify type="checkbox" checked={verified} onChange={e=>setVerified(e.target.checked)}/> I verified the message and selected audience ({audienceLabel[audience]}).</label>
          <button className="btn btn-primary ops-action" type="submit" disabled={disabled||!ready}>Publish announcement</button>
        </form>
        <div className="ops-notice-list"><header><h3>Announcement management</h3><p className="ops-muted">Latest 100 announcements published within 30 days. Withdraw a notice to remove it from recipient inboxes.</p></header>
          {snapshot.announcements.length?snapshot.announcements.map(a=><article className="ops-record ops-announcement" data-announcement-id={a.id} key={a.id}>
            <div className="ops-row-head"><div><h3>{a.title}</h3><p>{audienceLabel[a.audience]} · {formatCampusTime(a.created_at)} PHT</p></div><span className="ops-pill" data-kind={a.withdrawn_at?"neutral":a.important?"warning":"positive"}>{announcementStatus(a,now)}</span></div>
            <p className="ops-notice-message">{a.body}</p><p className="ops-muted">Expires {formatCampusTime(a.expires_at)} PHT</p>
            {!a.withdrawn_at&&Date.parse(a.expires_at)>now&&<div className="ops-actions"><button type="button" data-announcement-withdraw className="btn btn-ghost ops-action" disabled={disabled} onClick={()=>confirm({kind:"withdraw-announcement",id:a.id},"Withdraw announcement?","This removes the announcement from all recipient inboxes. The administrative record is retained.")}>Withdraw announcement</button></div>}
          </article>):<p className="ops-empty">No announcements published in this window.</p>}
        </div>
      </>}
    </>}
  </section>;
}
