import {useEffect,useRef,useState,type FormEvent} from "react";
import {formatCampusTime,type Snapshot} from "./model";
import {describeOperationsError} from "./errors";
import {ACTIVITY_KEYS,activityLabels,campusDate,dayNumber,defaultReportInput,hours,reportBuildingLabel,reportCsv,reportInputValid,type AdminReport,type ReportInput,type Activity} from "./reports";
import type {OperationsStore} from "./store";
import {ReportResultsSkeleton} from "./Skeletons";

type Props={snapshot:Snapshot;now:number;fresh:boolean;store:OperationsStore};
const count=(n:number)=>n.toLocaleString("en-PH");
export function ReportsPage({snapshot,now,fresh,store}:Props){
  const [draft,setDraft]=useState<ReportInput>(()=>defaultReportInput(now));
  const [report,setReport]=useState<AdminReport|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState("");
  const [metric,setMetric]=useState<keyof Activity>("allocated_seconds");
  const [buildingLabel,setBuildingLabel]=useState("");
  const generation=useRef(0);
  useEffect(()=>()=>{generation.current++;},[]);
  const generate=async(e:FormEvent)=>{
    e.preventDefault();
    if(!fresh||loading||!reportInputValid(draft,now))return;
    const request={...draft},sequence=++generation.current;
    setLoading(true);setError("");setReport(null);
    try{const next=await store.loadReport(request);if(generation.current===sequence){setReport(next);setBuildingLabel(reportBuildingLabel(snapshot,request.p_building_id));}}
    catch(err){if(generation.current===sequence)setError(describeOperationsError(err).message);}
    finally{if(generation.current===sequence)setLoading(false);}
  };
  const changed=report&&(draft.p_start!==report.start||draft.p_end!==report.end||draft.p_building_id!==report.building_id);
  const stale=report&&(!fresh||report.revision!==snapshot.revision||now-Date.parse(report.generated_at)>60_000);
  const max=report?Math.max(1,...report.daily.map(d=>d[metric])):1;
  const download=()=>{
    if(!report||stale||changed||loading)return;
    const url=URL.createObjectURL(new Blob([reportCsv(report,buildingLabel)],{type:"text/csv;charset=utf-8"}));
    const a=document.createElement("a");a.href=url;a.download="availaroom-report-"+report.start+"-"+report.end+".csv";document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  return <section className="ops-panel ops-reports">
    <header><h2>Reports and analytics</h2><p>Review recorded room activity, elapsed booking allocations and current safety observations. Reports contain aggregate operational data, not personal details.</p></header>
    <form className="ops-form ops-report-form" onSubmit={e=>void generate(e)}>
      <div className="ops-report-presets">{[7,30,90].map(days=><button key={days} type="button" className="btn btn-ghost ops-action" disabled={loading} onClick={()=>setDraft(old=>({...defaultReportInput(now,days),p_building_id:old.p_building_id}))}>Last {days} days</button>)}</div>
      <div className="ops-two"><label>From (PHT)<input data-report-start type="date" required max={campusDate(now)} min={campusDate(now-365*86400000)} value={draft.p_start} disabled={loading} onChange={e=>setDraft({...draft,p_start:e.target.value})}/></label><label>Through (PHT)<input data-report-end type="date" required max={campusDate(now)} min={campusDate(now-365*86400000)} value={draft.p_end} disabled={loading} onChange={e=>setDraft({...draft,p_end:e.target.value})}/></label></div>
      <label>Building<select data-report-building value={draft.p_building_id??""} disabled={loading} onChange={e=>setDraft({...draft,p_building_id:e.target.value||null})}><option value="">All registered buildings</option>{snapshot.buildings.map(b=><option value={b.id} key={b.id}>{b.name} · {b.campus_name}{!b.active?" (inactive)":""}</option>)}</select></label>
      <p className="ops-muted">Choose up to 90 inclusive days within the last year. Today's results stop at report generation.</p>
      {!reportInputValid(draft,now)&&<p className="ops-reason" role="alert">Choose a valid date range ending no later than today.</p>}
      <div className="ops-actions"><button data-report-generate type="submit" className="btn btn-primary ops-action" disabled={!fresh||loading||!reportInputValid(draft,now)}>{loading?"Generating…":"Generate report"}</button><button data-report-export type="button" className="btn btn-ghost ops-action" onClick={download} disabled={!report||!!stale||!!changed||loading}>Export CSV</button></div>
    </form>
    {loading&&<ReportResultsSkeleton days={dayNumber(draft.p_end)-dayNumber(draft.p_start)+1}/> }
    {error&&<p className="ops-status ops-warning" role="alert">{error}</p>}
    {!report&&!loading&&!error&&<p className="ops-empty">Choose a date range and generate a report.</p>}
    {report&&<>
      <div className="ops-report-meta" role="status"><strong>{buildingLabel} · {report.start} to {report.end}</strong><p>Generated {formatCampusTime(report.generated_at)} PHT · Revision {report.revision}</p>{(stale||changed)&&<p className="ops-reason">This report is not current for the selected filters or database revision. Generate again before exporting.</p>}</div>
      <div className="ops-report-kpis">
        {([["requests","Room requests"],["classes","Class occurrences created"],["allocated_seconds","Allocated hours"],["releases","Confirmed releases"],["flags","Restrictions reported"],["relocations","Completed relocations"]] as const).map(([k,label])=><div className="ops-report-kpi" key={k} data-report-kpi={k}><span>{label}</span><strong>{k==="allocated_seconds"?hours(report.totals[k]):count(report.totals[k])}</strong></div>)}
      </div>
      <section className="ops-record ops-report-section"><h3>Daily activity</h3><p className="ops-muted">Selected metric by Philippine calendar date. All activity is available in the CSV.</p>
        <label className="ops-report-metric">Metric<select value={metric} onChange={e=>setMetric(e.target.value as keyof Activity)}>{ACTIVITY_KEYS.map(k=><option key={k} value={k}>{activityLabels[k]}</option>)}</select></label>
        <div className="ops-report-bars" aria-label={activityLabels[metric]+" by day"}>{report.daily.map(d=><div className="ops-report-bar" key={d.day}><span>{d.day.slice(5)}</span><div className="ops-report-track" aria-hidden="true"><div style={{width:(100*d[metric]/max)+"%"}}/></div><strong>{metric==="allocated_seconds"?hours(d[metric]):count(d[metric])}</strong></div>)}</div>
      </section>
      <div className="ops-report-pair">
        <section className="ops-record ops-report-section"><h3>New records by current status</h3><p className="ops-muted">Requests and class occurrences created during the selected period, grouped by their status now.</p>{Object.entries(report.cohort).map(([k,n])=><div key={k} className="ops-report-value"><span>{k[0].toUpperCase()+k.slice(1)}</span><strong>{count(n)}</strong></div>)}</section>
        <section className="ops-record ops-report-section"><h3>Current room conditions</h3><p className="ops-muted">At report generation, independent of the date filter. Observations must be within 15 minutes.</p>{([["active_rooms","Active rooms"],["inactive_rooms","Inactive rooms"],["verified_vacant","Verified vacant"],["verified_occupied","Verified occupied"],["restricted","Safety restricted"],["unverified","Unverified or outdated"]] as const).map(([k,label])=><div key={k} className="ops-report-value"><span>{label}</span><strong>{count(report.conditions[k])}</strong></div>)}</section>
      </div>
      <section className="ops-record ops-report-section"><h3>Rooms by allocated hours</h3><p className="ops-muted">Showing {report.rooms.length} of {report.ranked_room_count} rooms with recorded elapsed allocations.</p>{report.rooms.length?report.rooms.map(r=><div className="ops-report-value ops-report-room" key={r.room_id}><div><strong>{r.code} · {r.name}</strong><p>{r.building_name} · {r.campus_name}</p></div><strong>{hours(r.allocated_seconds)} h</strong></div>):<p className="ops-empty">No allocated room time in this period.</p>}</section>
      <details className="ops-record ops-report-method"><summary>How the figures are calculated</summary><p>New requests and class occurrences are attributed to their original room. Restrictions, clearances and releases are recorded action counts; relocations count at the source building. Allocated hours include retained approved and early-released intervals, split at completed relocation times and clipped to elapsed time. Cancelled bookings without a recorded release are excluded. Deleted records and incomplete earlier history may reduce coverage. Booked time is not attendance, physical occupancy or a percentage of operating capacity.</p></details>
    </>}
  </section>;
}
