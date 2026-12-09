import { manilaInstant, overlaps, isActive, type Reservation, type Snapshot, type Slot } from "./model";
import { roomIsActive } from "./inventory";
export const WEEK_MS=7*24*60*60*1000;
export type ClassDraft={instructor:string;room:string;course:string;section:string;start:string;end:string;weeks:string};
export function classIntervals(draft:ClassDraft,now:number):Slot[]|null {
  const start=manilaInstant(draft.start),end=manilaInstant(draft.end),weeks=Number(draft.weeks);
  if(!start||!end||!draft.room||!Number.isInteger(weeks)||weeks<1||weeks>16)return null;
  const a=Date.parse(start),b=Date.parse(end);
  if(a<=now||b<=a||b-a>86400000||b+(weeks-1)*WEEK_MS>now+365*86400000)return null;
  return Array.from({length:weeks},(_,i)=>({room_id:draft.room,starts_at:new Date(a+i*WEEK_MS).toISOString(),ends_at:new Date(b+i*WEEK_MS).toISOString()}));
}
export function classConflict(snapshot:Snapshot,draft:ClassDraft,intervals:Slot[]):string|null {
  const room=snapshot.rooms.find(r=>r.id===draft.room);
  if(!room||!roomIsActive(snapshot,room))return "The selected room is no longer active.";
  const condition=snapshot.conditions.find(c=>c.room_id===room.id);
  if(!condition||condition.state==="restricted")return "The room is restricted or its condition is unavailable.";
  if(!snapshot.academic_instructors?.some(i=>i.id===draft.instructor))return "Select an active instructor account.";
  for(const [index,slot] of intervals.entries()){
    if(snapshot.busy.some(b=>b.room_id===slot.room_id&&overlaps(slot.starts_at,slot.ends_at,b.starts_at,b.ends_at)))return "Occurrence "+(index+1)+" overlaps an approved room booking.";
    if(snapshot.reservations.some(r=>r.status==="approved"&&r.academic_series_id&&r.academic_instructor_id===draft.instructor&&overlaps(slot.starts_at,slot.ends_at,r.starts_at,r.ends_at)))return "Occurrence "+(index+1)+" overlaps another scheduled class for this instructor.";
  }
  return null;
}
export function canConfirmClass(r:Reservation,now:number){
  return !!r.academic_series_id&&isActive(r,now)&&!r.academic_confirmed_at&&!r.release_requested_at;
}
export function academicLabel(r:Reservation,now:number){
  if(r.released_at)return "Released";
  if(r.status==="cancelled")return "Cancelled";
  if(r.status==="approved"&&Date.parse(r.ends_at)<=now)return "Ended";
  if(r.release_requested_at)return "Release proposed";
  if(r.academic_confirmed_at)return "Session confirmed";
  if(isActive(r,now))return "Awaiting session confirmation";
  return "Scheduled";
}
