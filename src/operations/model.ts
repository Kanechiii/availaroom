import type { AppRole } from "../auth/types";
import type { AdminReport, ReportInput } from "./reports";

export const CAMPUS_MAP_REFERENCE="qcu-san-bartolome-aerial-v1";
export const isReferenceCampus=(name:string)=>name.trim().toLowerCase()==="san bartolome campus";
export const validMapCoordinate=(value:unknown):value is number=>typeof value==="number"&&Number.isFinite(value)&&value>=0&&value<=100;
export type Building = {id:string; campus_name:string; code:string; name:string; active:boolean; created_at:string; inventory_version?:number; map_x?:number|null; map_y?:number|null; map_reference?:string|null; map_verified_at?:string|null};
export type Room = {id:string; building_id:string; code:string; name:string; floor:number; capacity:number|null; active:boolean; created_at:string; inventory_version?:number};
export type ConditionState = "unknown"|"vacant"|"occupied"|"restricted";
export type RoomCondition = {room_id:string; state:ConditionState; observed_at:string|null; restriction_reason:string|null; version:number; updated_at:string};
export type ReservationStatus = "pending"|"approved"|"rejected"|"cancelled";
export type Slot = {room_id:string; starts_at:string; ends_at:string};
export type Task = Slot & {requester?:AppRole; course?:string; purpose?:string; workflow?:"review"|"acknowledge"|"release"; acknowledged_at?:string|null;id:string; status:ReservationStatus; updated_at:string; release_requested_at:string|null; released_at:string|null};
export type Reservation = Task & {course:string; purpose:string;original_room_id?:string|null;room_assigned_from?:string|null;academic_series_id?:string|null;academic_occurrence_no?:number|null;academic_section?:string|null;academic_confirmed_at?:string|null;academic_instructor_id?:string|null};
export type AcademicInstructor={id:string;display_name:string;email:string};
export type InventoryAction = "building_edit"|"room_edit"|"room_deactivate"|"room_reactivate"|"building_map_pin"|"building_map_clear"|"flag"|"clear";
export type InventoryEvent = {id:string;building_id:string|null;room_id:string|null;action:InventoryAction;reason:string|null;occurred_at:string};
export type Relocation = {id:string;reservation_id:string|null;source_room_id:string;destination_room_id:string;restriction_reason:string;starts_at:string;ends_at:string;created_at:string;status:"pending"|"completed"|"withdrawn";decided_at:string|null;current_booking:boolean};
export type NoticeKind="reservation"|"release"|"academic"|"relocation"|"safety"|"announcement";
export type NoticeAudience="all"|AppRole;
export type NotificationRecord={id:string;kind:NoticeKind;title:string;body:string;room_id:string|null;important:boolean;created_at:string;expires_at:string;read_at:string|null};
export type AnnouncementRecord=Pick<NotificationRecord,"id"|"title"|"body"|"important"|"created_at"|"expires_at">&{audience:NoticeAudience;withdrawn_at:string|null};
export type AnnouncementInput={p_id:string;p_audience:NoticeAudience;p_title:string;p_body:string;p_important:boolean;p_days:number};
export type Snapshot = {reviewQueue?:boolean;server_time:string; revision:number; buildings:Building[]; rooms:Room[]; conditions:RoomCondition[]; reservations:Reservation[]; busy:Slot[]; tasks:Task[]; inventory_history?:InventoryEvent[];academic_instructors?:AcademicInstructor[];relocations?:Relocation[];notifications?:NotificationRecord[];announcements?:AnnouncementRecord[]};
export type RequestInput = {p_room_id:string; p_request_key:string; p_starts_at:string; p_ends_at:string; p_course:string; p_purpose:string};
export type BuildingInput = Pick<Building,"campus_name"|"code"|"name">;
export type RoomInput = Pick<Room,"building_id"|"code"|"name"|"floor"|"capacity">;
export type RoomEdit = Pick<Room,"code"|"name"|"floor"|"capacity"|"active">;
export type BuildingEditArgs = {p_building_id:string;p_version:number;p_campus_name:string;p_code:string;p_name:string};
export type RoomEditArgs = {p_room_id:string;p_version:number;p_code:string;p_name:string;p_floor:number;p_capacity:number|null;p_active:boolean};
export type MapPositionArgs = {p_building_id:string;p_version:number;p_x:number|null;p_y:number|null;p_verified:boolean};
export type AcademicSeriesInput={p_series_id:string;p_instructor_id:string;p_room_id:string;p_starts_at:string;p_ends_at:string;p_course:string;p_section:string;p_weeks:number};
export type RelocationProposalInput={p_proposal_id:string;p_reservation_id:string;p_expected_updated_at:string;p_destination_room_id:string;p_verified:boolean};
export type RelocationConfirmationInput={p_proposal_id:string;p_source_version:number;p_destination_version:number;p_attested:boolean;p_active_source_cleared:boolean};
export type Command =
  | {kind:"submit"; input:RequestInput}
  | {kind:"decide"; securityReview?:boolean; id:string; status:Exclude<ReservationStatus,"pending">; version:string}
  | {kind:"condition"; roomId:string; action:"vacant"|"occupied"|"flag"|"clear"; version:number; reason?:string}
  | {kind:"propose"; id:string; version:string}
  | {kind:"acknowledge";id:string;version:string;roomVersion:number}
  | {kind:"confirm"; id:string; version:string; roomVersion:number}
  | {kind:"building"; input:BuildingInput}
  | {kind:"room"; input:RoomInput}
  | {kind:"edit-building"; id:string; version:number; input:BuildingInput}
  | {kind:"edit-room"; id:string; version:number; input:RoomEdit}
  | {kind:"map-position"; id:string; version:number; x:number|null; y:number|null; verified:boolean}
  | {kind:"publish-academic"; input:AcademicSeriesInput}
  | {kind:"confirm-academic"; id:string; version:string}
  | {kind:"propose-relocation"; input:RelocationProposalInput}
  | {kind:"confirm-relocation"; input:RelocationConfirmationInput}
  | {kind:"withdraw-relocation"; id:string}
  | {kind:"read-notifications"; ids:string[]}
  | {kind:"publish-announcement"; input:AnnouncementInput}
  | {kind:"withdraw-announcement"; id:string};
export type OperationsGateway = {
  snapshot():Promise<Snapshot>;
  report?(input:ReportInput):Promise<AdminReport>;
  execute(command:Command):Promise<void>;
  subscribe(invalidate:()=>void, connected:(value:boolean)=>void):()=>void;
};
export const FLAG_REASONS = ["Aircon maintenance","Light replacement","Electrical repair","Projector repair","Furniture repair","Door repair","Water leak","Sanitation","Other safety issue"] as const;

// Validate network data rather than treating a malformed response as empty inventory.
const record = (v:unknown): v is Record<string,unknown> => typeof v==="object"&&v!==null&&!Array.isArray(v);
const str = (v:unknown):v is string => typeof v==="string";
const date = (v:unknown):v is string => str(v)&&Number.isFinite(Date.parse(v));
const integer = (v:unknown):v is number => typeof v==="number"&&Number.isSafeInteger(v);
const nullable = (v:unknown,test:(x:unknown)=>boolean) => v===null||test(v);
const texts = (v:Record<string,unknown>,keys:string[]) => keys.every(k=>str(v[k]));
const slot = (v:unknown):v is Slot => record(v)&&str(v.room_id)&&date(v.starts_at)&&date(v.ends_at)&&Date.parse(v.starts_at)<Date.parse(v.ends_at);
const task = (v:unknown):v is Task => record(v)&&str(v.id)&&["pending","approved","rejected","cancelled"].includes(String(v.status))&&date(v.updated_at)&&nullable(v.release_requested_at,date)&&nullable(v.released_at,date)&&slot(v);
const rows = (v:unknown,test:(x:unknown)=>boolean) => Array.isArray(v)&&v.every(test);
const validVersion=(v:unknown)=>v===undefined||(integer(v)&&v>=0);
const inventoryEvent=(v:unknown)=>record(v)&&str(v.id)&&nullable(v.building_id,str)&&nullable(v.room_id,str)&&["building_edit","room_edit","room_deactivate","room_reactivate","building_map_pin","building_map_clear","flag","clear"].includes(String(v.action))&&nullable(v.reason,str)&&date(v.occurred_at)&&!("actor_id" in v)&&!("before_data" in v)&&!("after_data" in v);
const validMapFields=(b:Record<string,unknown>)=>{
  const values=[b.map_x,b.map_y,b.map_reference,b.map_verified_at];
  // Older deployments omit all four fields. Never infer a verified pin.
  if(values.every(v=>v===undefined)||values.every(v=>v===null))return true;
  return validMapCoordinate(b.map_x)&&validMapCoordinate(b.map_y)&&b.map_reference===CAMPUS_MAP_REFERENCE
    &&date(b.map_verified_at)&&b.active===true&&str(b.campus_name)&&isReferenceCampus(b.campus_name);
};
const validAcademicFields=(r:Record<string,unknown>)=>{
  const fields=[r.academic_series_id,r.academic_occurrence_no,r.academic_section,r.academic_confirmed_at,r.academic_instructor_id];
  if(fields.every(x=>x===undefined)||fields.every(x=>x===null))return true;
  return str(r.academic_series_id)&&r.academic_series_id.length>0&&integer(r.academic_occurrence_no)&&r.academic_occurrence_no>=1&&r.academic_occurrence_no<=16
    &&str(r.academic_section)&&r.academic_section.trim().length>0&&str(r.academic_instructor_id)
    &&(r.academic_confirmed_at===null||(date(r.academic_confirmed_at)&&date(r.starts_at)&&date(r.ends_at)&&Date.parse(r.academic_confirmed_at)>=Date.parse(r.starts_at)&&Date.parse(r.academic_confirmed_at)<Date.parse(r.ends_at)));
};
const validAssignment=(r:Record<string,unknown>)=>{
  const a=r.original_room_id,b=r.room_assigned_from;
  if((a===undefined&&b===undefined)||(a===null&&b===null))return true;
  return str(a)&&date(b)&&date(r.starts_at)&&date(r.ends_at)&&Date.parse(b)>=Date.parse(r.starts_at)&&Date.parse(b)<Date.parse(r.ends_at);
};
const relocation=(v:unknown)=>record(v)&&str(v.id)&&nullable(v.reservation_id,str)&&str(v.source_room_id)&&str(v.destination_room_id)&&v.source_room_id!==v.destination_room_id
  &&str(v.restriction_reason)&&date(v.starts_at)&&date(v.ends_at)&&Date.parse(v.starts_at)<Date.parse(v.ends_at)&&date(v.created_at)
  &&["pending","completed","withdrawn"].includes(String(v.status))&&typeof v.current_booking==="boolean"
  &&(v.status==="pending"?v.decided_at===null:date(v.decided_at))&&!("proposed_by" in v)&&!("decided_by" in v)&&!("requester_id" in v);
const noticeContent=(v:Record<string,unknown>)=>str(v.id)&&str(v.title)&&v.title.trim().length>0&&v.title.length<=120
  &&str(v.body)&&v.body.trim().length>0&&v.body.length<=2000&&typeof v.important==="boolean"
  &&date(v.created_at)&&date(v.expires_at)&&Date.parse(v.expires_at)>Date.parse(v.created_at)
  &&!["owner_id","user_id","requester_id","reservation_id","published_by","withdrawn_by","actor_id"].some(k=>k in v);
const notice=(v:unknown)=>record(v)&&noticeContent(v)&&["reservation","release","academic","relocation","safety","announcement"].includes(String(v.kind))
  &&nullable(v.room_id,str)&&nullable(v.read_at,date)&&!("audience" in v);
const announcement=(v:unknown)=>record(v)&&noticeContent(v)&&["all","student","instructor","security","admin"].includes(String(v.audience))&&nullable(v.withdrawn_at,date);
const uniqueNotices=(v:unknown,test:(x:unknown)=>boolean)=>Array.isArray(v)&&v.length<=100&&v.every(test)&&new Set(v.map(x=>x.id)).size===v.length;
export function parseSnapshot(v:unknown):Snapshot {
  if (!record(v)||!date(v.server_time)||!integer(v.revision)||v.revision<0
    ||!rows(v.buildings,b=>record(b)&&texts(b,["id","campus_name","code","name"])&&typeof b.active==="boolean"&&date(b.created_at)&&validVersion(b.inventory_version)&&validMapFields(b))
    ||!rows(v.rooms,r=>record(r)&&texts(r,["id","building_id","code","name"])&&integer(r.floor)&&nullable(r.capacity,integer)&&typeof r.active==="boolean"&&date(r.created_at)&&validVersion(r.inventory_version))
    ||!rows(v.conditions,c=>record(c)&&str(c.room_id)&&["unknown","vacant","occupied","restricted"].includes(String(c.state))&&integer(c.version)&&c.version>=0&&nullable(c.observed_at,date)&&nullable(c.restriction_reason,str)&&date(c.updated_at))
    ||!rows(v.reservations,r=>record(r)&&str(r.course)&&str(r.purpose)&&validAcademicFields(r)&&validAssignment(r)&&task(r))
    ||!rows(v.busy,slot)||!rows(v.tasks,task)||(v.inventory_history!==undefined&&!rows(v.inventory_history,inventoryEvent))
    ||(v.academic_instructors!==undefined&&!rows(v.academic_instructors,i=>record(i)&&texts(i,["id","display_name","email"])))
    ||(v.relocations!==undefined&&!rows(v.relocations,relocation))
    ||(v.notifications!==undefined&&!uniqueNotices(v.notifications,notice))
    ||(v.announcements!==undefined&&!uniqueNotices(v.announcements,announcement))) throw new Error("Invalid operations snapshot");
  return v as unknown as Snapshot;
}
export function assertSnapshotScope(snapshot:Snapshot,role:AppRole):Snapshot {
  if ((role==="security"&&snapshot.reservations.length)||(role!=="admin"&&role!=="security"&&snapshot.tasks.length)||(role!=="admin"&&snapshot.inventory_history?.length)||(role!=="admin"&&snapshot.academic_instructors?.length)||(role!=="admin"&&snapshot.announcements?.length)
    ||snapshot.relocations?.some(r=>role==="security"?r.reservation_id!==null:r.reservation_id===null)) throw {code:"42501",message:"OPERATIONS_FORBIDDEN"};
  return snapshot;
}
export function manilaInstant(value:string):string|null {
  // datetime-local is interpreted in campus time, not the device's time zone.
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const ms=Date.parse(value+":00+08:00");
  if (!Number.isFinite(ms)||new Date(ms+8*3600000).toISOString().slice(0,16)!==value) return null;
  return new Date(ms).toISOString();
}
export function manilaInput(ms:number):string { return new Date(ms+8*3600000).toISOString().slice(0,16); }
export function formatCampusTime(value:string):string {
  return new Intl.DateTimeFormat("en-PH",{timeZone:"Asia/Manila",month:"short",day:"numeric",year:"numeric",hour:"numeric",minute:"2-digit"}).format(new Date(value));
}
export const overlaps = (a:string,b:string,c:string,d:string) => Date.parse(a)<Date.parse(d)&&Date.parse(c)<Date.parse(b);
export function roomConflict(snapshot:Snapshot,roomId:string,start:string,end:string) {
  return snapshot.busy.some(s=>s.room_id===roomId&&overlaps(start,end,s.starts_at,s.ends_at));
}
export function conditionLabel(condition:RoomCondition|undefined,now:number):string {
  if (!condition||condition.state==="unknown") return "Not verified";
  if (condition.state==="restricted") return "Safety restricted";
  // A conservative display freshness window, not an automatic state change.
  const age=condition.observed_at===null?Infinity:now-Date.parse(condition.observed_at);
  if (age<0||age>15*60_000) return "Observation outdated";
  return condition.state==="vacant"?"Verified vacant":"Verified occupied";
}
export function reservationLabel(r:Task,now:number) {
  if (r.released_at) return "Released";
  if (r.status==="approved"&&Date.parse(r.ends_at)<=now) return "Completed";
  if (r.status==="pending"&&Date.parse(r.starts_at)<=now) return "Expired request";
  if (r.status==="approved"&&r.release_requested_at) return "Release proposed";
  return r.status[0].toUpperCase()+r.status.slice(1);
}
export function isActive(r:Task,now:number) {return r.status==="approved"&&Date.parse(r.starts_at)<=now&&now<Date.parse(r.ends_at);}
