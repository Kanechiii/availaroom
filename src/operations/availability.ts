import { manilaInput, manilaInstant, overlaps, type Snapshot, type Room, type Slot } from "./model";

export type Interval = {start:string; end:string};
export type IntervalDraft = {start:string; end:string};
export type Availability = "unconfirmed"|"restricted"|"conflict"|"clear";
export function nextRequestWindow(now:number):IntervalDraft {
  const start=Math.ceil((now+10*60_000)/300_000)*300_000;
  return {start:manilaInput(start),end:manilaInput(start+3600000)};
}
export function parseFutureWindow(draft:IntervalDraft,now:number):Interval|null {
  const start=manilaInstant(draft.start),end=manilaInstant(draft.end);
  return start&&end&&Date.parse(start)>now&&Date.parse(end)>Date.parse(start)?{start,end}:null;
}
// The source contains approved intervals only, never another user's details.
// Never infer physical vacancy, a guaranteed reservation, or a free slot
// from a missing/stale snapshot or a pending request.
export function approvedIntervals(snapshot:Snapshot,roomId:string,window:Interval):Slot[] {
  return snapshot.busy.filter(b=>b.room_id===roomId&&overlaps(window.start,window.end,b.starts_at,b.ends_at))
    .sort((a,b)=>Date.parse(a.starts_at)-Date.parse(b.starts_at));
}
export function intervalAvailability(snapshot:Snapshot,room:Room,window:Interval|null,fresh:boolean):Availability {
  if(!fresh||!window||!room.active||!snapshot.buildings.some(b=>b.id===room.building_id&&b.active))return "unconfirmed";
  const condition=snapshot.conditions.find(c=>c.room_id===room.id);
  if(!condition)return "unconfirmed";
  if(condition.state==="restricted")return "restricted";
  return approvedIntervals(snapshot,room.id,window).length?"conflict":"clear";
}
export function matchesCapacity(room:Room,minimum:string):boolean {
  if(minimum==="")return true;
  const n=Number(minimum);
  return Number.isInteger(n)&&n>0&&room.capacity!==null&&room.capacity>=n;
}
export function duplicateBuilding(snapshot:Snapshot,campus:string,code:string):boolean {
  return snapshot.buildings.some(b=>b.campus_name===campus.trim()&&b.code===code.trim());
}
export function duplicateRoom(snapshot:Snapshot,buildingId:string,code:string):boolean {
  return snapshot.rooms.some(r=>r.building_id===buildingId&&r.code===code.trim());
}
