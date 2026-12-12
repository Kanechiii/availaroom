import { useEffect, useState, type ReactNode } from "react";
import type { Task } from "./model";
import { reviewRecords } from "./reviewQueue";
import "./booking-list.css";

const key = (t: Task) => t.id;

/** Retain departing cards only through the exit transition. */
function Cards({ tasks, render }: { tasks: Task[]; render: (task: Task) => ReactNode }) {
  const [previous, setPrevious] = useState(tasks);
  const current = new Set(tasks.map(key));
  const rows = [...tasks];
  previous.forEach((t, i) => {
    if (!current.has(t.id)) rows.splice(i, 0, t);
  });
  useEffect(() => {
    if (previous === tasks) return;
    const removed = previous.some(t => !tasks.some(next => next.id === t.id));
    if (!removed || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setPrevious(tasks);
      return;
    }
    const timer = window.setTimeout(() => setPrevious(tasks), 280);
    return () => window.clearTimeout(timer);
  }, [tasks, previous]);
  return <>{rows.map(t =>
    <div className="booking-row" key={t.id} inert={!current.has(t.id)}>
      <div>{render(t)}</div>
    </div>
  )}</>;
}

type Props = { records: Task[]; now: number; render: (task: Task) => ReactNode; request: () => void; disabled: boolean };
export function BookingList({records, now, render, request, disabled}: Props) {
  const [history,setHistory] = useState(false);
  const current = reviewRecords(records, "current", now);
  const past = reviewRecords(records, "history", now);
  const visible = history ? past : current;
  return <>
    <div className="booking-toolbar">
      <div className="booking-switch" role="group" aria-label="Reservation view">
        <button aria-pressed={!history} onClick={()=>setHistory(false)}>Current ({current.length})</button>
        <button aria-pressed={history} onClick={()=>setHistory(true)}>History ({past.length})</button>
      </div>
      <button className="btn btn-primary ops-action" disabled={disabled} onClick={request}>New request</button>
    </div>
    <div className="booking-list" aria-live="polite">
      <Cards key={history?"past":"current"} tasks={visible} render={render}/>
      {!visible.length&&<p className="ops-empty">{history?"No reservation history yet.":"No current requests or bookings."}</p>}
    </div>
  </>;
}
