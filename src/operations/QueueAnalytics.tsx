import { Icon } from "../Icon";
import { useState } from "react";
import type { Reservation } from "./model";

type Bucket = { label: string; count: number; color: string };

function Distribution({ title, buckets, pie }: { title: string; buckets: Bucket[]; pie: boolean }) {
  const total = buckets.reduce((sum, item) => sum + item.count, 0);
  let offset = 0;
  const segments = buckets.map(item => {
    const start = offset;
    offset += total ? item.count / total * 100 : 0;
    return item.color + " " + start + "% " + offset + "%";
  });
  return <section className="admin-chart-box">
    <h3>{title}</h3>
    {pie ? <div className="admin-pie-layout">
      <div aria-hidden="true" className="ops-chart-ring" style={{background: total ? "conic-gradient("+segments.join(",")+")" : "var(--line)"}}>
        <div><b>{total}</b><small>Total</small></div>
      </div>
      <ul className="admin-pie-legend">{buckets.map(item => <li key={item.label}>
        <span className="legend-swatch" style={{background:item.color}}/><span>{item.label}</span><b>{item.count}</b>
      </li>)}</ul>
    </div> : <div className="admin-bar-list">{buckets.map(item => {
      const pct = total ? Math.round(100 * item.count / total) : 0;
      return <div className="admin-bar-row" key={item.label}>
        <div className="admin-bar-meta"><span>{item.label}</span><b>{item.count} <small>({pct}%)</small></b></div>
        <div className="admin-bar-track" aria-hidden="true"><span className="admin-bar-fill" style={{width:pct+"%",background:item.color}}/></div>
      </div>;
    })}</div>}
  </section>;
}

type MetricsProps = {
  rooms: number;
  booked: number;
  pending: number;
  restricted: number;
  onNav: (page:string)=>void;
  onReview: (view:"pending"|"booked")=>void;
};

export function ReviewMetrics({rooms,booked,pending,restricted,onNav,onReview}:MetricsProps) {
  const metrics = [
    {icon:"door",tone:"navy",value:rooms,label:"Active rooms",note:"Campus directory",action:()=>onNav("directory")},
    {icon:"calendar",tone:"burgundy",value:booked,label:"Approved bookings",note:"Active or upcoming",action:()=>onReview("booked")},
    {icon:"check",tone:"amber",value:pending,label:"Pending requests",note:"Awaiting review",action:()=>onReview("pending")},
    {icon:"warning",tone:"red",value:restricted,label:"Safety restrictions",note:"Require clearance",action:()=>onNav("restrictions")},
  ] as const;
  return <section className="metrics admin-kpi-grid ops-metrics" aria-label="Campus operations">
    {metrics.map(metric=><button type="button" className="metric-card admin-kpi-card" key={metric.label} onClick={metric.action}>
      <span className={"metric-icon "+metric.tone}><Icon name={metric.icon} size={22}/></span>
      <span className="admin-kpi-body">
        <b className="metric-val-pop" key={metric.value}>{metric.value}</b>
        <span>{metric.label}</span><small>{metric.note}</small>
      </span>
    </button>)}
  </section>;
}

export function QueueAnalytics({ reservations,updated,fresh }: { reservations: Reservation[];updated:string;fresh:boolean }) {
  const [pie, setPie] = useState(false);
  const statuses = [
    { key:"pending", label:"Pending", color:"#c9972c" },
    { key:"approved", label:"Approved", color:"#15803d" },
    { key:"rejected", label:"Rejected", color:"#ad3049" },
    { key:"cancelled", label:"Cancelled", color:"#64748b" },
  ].map(item => ({...item, count:reservations.filter(r => r.status === item.key).length}));
  const academic = reservations.filter(r => r.academic_series_id).length;
  const types = [
    { label:"Room requests", count:reservations.length-academic, color:"#0f766e" },
    { label:"Scheduled classes", count:academic, color:"#690c27" },
  ];
  return <section className="card admin-analytics-card ops-analytics" aria-label="Live queue analytics">
    <div className="panel-head admin-analytics-head">
      <div><h2>{fresh?"Live queue analytics":"Last known queue analytics"}</h2>
        <p>All loaded records · Updated {updated} PHT</p></div>
      <div className="view-switch" role="group" aria-label="Chart view">
        <button type="button" aria-pressed={!pie} className={!pie?"active":""} onClick={()=>setPie(false)}><Icon name="chart" size={15}/> Bar graph</button>
        <button type="button" aria-pressed={pie} className={pie?"active":""} onClick={()=>setPie(true)}><Icon name="grid" size={15}/> Pie chart</button>
      </div>
    </div>
    <div className="admin-charts-grid">
      <Distribution title="Reservation status" buckets={statuses} pie={pie}/>
      <Distribution title="Booking type" buckets={types} pie={pie}/>
    </div>
  </section>;
}
