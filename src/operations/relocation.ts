import { conditionLabel, roomConflict, type Relocation, type Reservation, type Room, type Snapshot } from "./model";
import { roomIsActive } from "./inventory";

export function relocationEligible(snapshot:Snapshot,r:Reservation,now:number){
  const room=snapshot.rooms.find(x=>x.id===r.room_id);
  return !!room&&roomIsActive(snapshot,room)&&r.status==="approved"&&Date.parse(r.ends_at)>now&&!r.release_requested_at
    &&snapshot.conditions.some(c=>c.room_id===r.room_id&&c.state==="restricted")
    &&!snapshot.relocations?.some(x=>x.reservation_id===r.id&&x.status==="pending");
}
export function relocationDestinationIssue(snapshot:Snapshot,sourceId:string,destinationId:string,starts:string,ends:string,now:number):string|null{
  const source=snapshot.rooms.find(r=>r.id===sourceId),dest=snapshot.rooms.find(r=>r.id===destinationId);
  if(!source||!dest||source.id===dest.id||!roomIsActive(snapshot,source)||!roomIsActive(snapshot,dest))return "Select another active room.";
  const a=snapshot.buildings.find(b=>b.id===source.building_id),b=snapshot.buildings.find(b=>b.id===dest.building_id);
  if(!a||!b||a.campus_name.trim().toLowerCase()!==b.campus_name.trim().toLowerCase())return "Choose a replacement on the same campus.";
  if(source.capacity!==null&&(dest.capacity===null||dest.capacity<source.capacity))return "The replacement must have at least the original room's known capacity.";
  if(!snapshot.conditions.some(c=>c.room_id===sourceId&&c.state==="restricted"))return "The original room is no longer safety restricted.";
  const condition=snapshot.conditions.find(c=>c.room_id===destinationId);
  if(!condition||condition.state==="restricted")return "The replacement is restricted or its condition is unavailable.";
  const from=Math.max(Date.parse(starts),now);
  if(!Number.isFinite(from)||from>=Date.parse(ends))return "The booking has ended.";
  if(roomConflict(snapshot,destinationId,new Date(from).toISOString(),ends))return "An approved booking conflicts with the replacement interval.";
  return null;
}
export function relocationCandidates(snapshot:Snapshot,r:Reservation,now:number):Room[]{
  return snapshot.rooms.filter(d=>!relocationDestinationIssue(snapshot,r.room_id,d.id,r.starts_at,r.ends_at,now));
}
export function relocationVerificationIssue(snapshot:Snapshot,x:Relocation,now:number){
  if(x.status!=="pending"||!x.current_booking)return "The proposal is no longer current. Ask an administrator to review or withdraw it.";
  const source=snapshot.conditions.find(c=>c.room_id===x.source_room_id);
  if(source?.restriction_reason!==x.restriction_reason)return "The original restriction changed. Ask an administrator to review this proposal.";
  const issue=relocationDestinationIssue(snapshot,x.source_room_id,x.destination_room_id,x.starts_at,x.ends_at,now);
  if(issue)return issue;
  if(Date.parse(x.starts_at)<=now&&conditionLabel(snapshot.conditions.find(c=>c.room_id===x.destination_room_id),now)!=="Verified vacant")
    return "Security must verify current physical vacancy at the replacement room.";
  return null;
}
