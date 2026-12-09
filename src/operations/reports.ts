import type { Snapshot } from "./model";

export type ReportInput={p_start:string;p_end:string;p_building_id:string|null};
export const ACTIVITY_KEYS=["requests","classes","flags","clearances","releases","relocations","allocated_seconds"] as const;
export const COHORT_KEYS=["pending","approved","rejected","cancelled"] as const;
export const CONDITION_KEYS=["active_rooms","inactive_rooms","restricted","verified_vacant","verified_occupied","unverified"] as const;
export type Activity=Record<typeof ACTIVITY_KEYS[number],number>;
export type ReportDay=Activity&{day:string};
export type ReportRoom={room_id:string;code:string;name:string;building_name:string;campus_name:string;allocated_seconds:number};
export type AdminReport={generated_at:string;revision:number;start:string;end:string;building_id:string|null;daily:ReportDay[];totals:Activity;cohort:Record<typeof COHORT_KEYS[number],number>;conditions:Record<typeof CONDITION_KEYS[number],number>;ranked_room_count:number;rooms:ReportRoom[]};
const DAY=86400000;
export function campusDate(now:number){return new Date(now+8*3600000).toISOString().slice(0,10);}
export function dayNumber(s:string){if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return NaN;const t=Date.parse(s+"T00:00:00Z");return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===s?t/DAY:NaN;}
export function reportInputValid(input:ReportInput,now:number){const a=dayNumber(input.p_start),b=dayNumber(input.p_end),today=dayNumber(campusDate(now));return Number.isFinite(a)&&Number.isFinite(b)&&a<=b&&b<=today&&a>=today-365&&b-a<=89;}
export function defaultReportInput(now:number,days=7):ReportInput{return {p_start:campusDate(now-(days-1)*DAY),p_end:campusDate(now),p_building_id:null};}
const object=(v:unknown):v is Record<string,unknown>=>typeof v==="object"&&v!==null&&!Array.isArray(v);
const count=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0;
const seconds=(v:unknown):v is number=>typeof v==="number"&&Number.isFinite(v)&&v>=0;
const string=(v:unknown):v is string=>typeof v==="string";
const date=(v:unknown):v is string=>string(v)&&Number.isFinite(Date.parse(v));
const counts=(v:unknown,keys:readonly string[])=>object(v)&&keys.every(k=>count(v[k]));
const activity=(v:unknown):v is Activity=>object(v)&&ACTIVITY_KEYS.every(k=>k==="allocated_seconds"?seconds(v[k]):count(v[k]));
const exactKeys=(v:unknown,keys:readonly string[])=>object(v)&&Object.keys(v).length===keys.length&&keys.every(k=>k in v);
const roomKeys=["room_id","code","name","building_name","campus_name","allocated_seconds"];
const room=(v:unknown):v is ReportRoom=>object(v)&&exactKeys(v,roomKeys)&&roomKeys.filter(k=>k!=="allocated_seconds").every(k=>string(v[k]))&&seconds(v.allocated_seconds)&&v.allocated_seconds>0;
export function parseAdminReport(value:unknown,input:ReportInput):AdminReport{
  if(!object(value)||!exactKeys(value,["generated_at","revision","start","end","building_id","daily","totals","cohort","conditions","ranked_room_count","rooms"])
    ||!date(value.generated_at)||!count(value.revision)||value.start!==input.p_start||value.end!==input.p_end||value.building_id!==input.p_building_id
    ||!reportInputValid(input,Date.parse(value.generated_at))||!activity(value.totals)||!exactKeys(value.totals,ACTIVITY_KEYS)
    ||!counts(value.cohort,COHORT_KEYS)||!exactKeys(value.cohort,COHORT_KEYS)||!counts(value.conditions,CONDITION_KEYS)||!exactKeys(value.conditions,CONDITION_KEYS)
    ||!Array.isArray(value.daily)||value.daily.length!==dayNumber(input.p_end)-dayNumber(input.p_start)+1
    ||!value.daily.every((d,i)=>object(d)&&exactKeys(d,["day",...ACTIVITY_KEYS])&&d.day===new Date((dayNumber(input.p_start)+i)*DAY).toISOString().slice(0,10)&&activity(d))
    ||!count(value.ranked_room_count)||!Array.isArray(value.rooms)||value.rooms.length!==Math.min(20,value.ranked_room_count)
    ||!value.rooms.every(room)||new Set(value.rooms.map(r=>r.room_id)).size!==value.rooms.length)throw new Error("Invalid administrative report");
  const report=value as unknown as AdminReport;
  // Cross-check totals and count partitions. Fractional seconds are rounded
  // on the server per day and per room; tolerate at most 0.1s rounding drift.
  if(ACTIVITY_KEYS.some(k=>Math.abs(report.daily.reduce((sum,d)=>sum+d[k],0)-report.totals[k])>(k==="allocated_seconds"?0.1:0))
    ||COHORT_KEYS.reduce((sum,k)=>sum+report.cohort[k],0)!==report.totals.requests+report.totals.classes
    ||["restricted","verified_vacant","verified_occupied","unverified"].reduce((sum,k)=>sum+report.conditions[k as keyof AdminReport["conditions"]],0)!==report.conditions.active_rooms
    ||report.rooms.some((r,i)=>i>0&&r.allocated_seconds>report.rooms[i-1].allocated_seconds))throw new Error("Inconsistent administrative report");
  return report;
}
export const hours=(n:number)=>new Intl.NumberFormat("en-PH",{maximumFractionDigits:2}).format(n/3600);
export const activityLabels:Record<keyof Activity,string>={requests:"Room requests",classes:"Class occurrences created",flags:"Restrictions reported",clearances:"Restrictions cleared",releases:"Confirmed releases",relocations:"Completed relocations",allocated_seconds:"Allocated hours"};
// Export aggregate rows only. Neutralize spreadsheet formulas including
// leading whitespace and control characters; quote every field.
export function csvCell(v:string|number){let s=String(v);if(typeof v==="string"&&/^[\s\u0000-\u001f]*[=+\-@]/u.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
export function reportCsv(r:AdminReport,buildingLabel:string){
  const lines:(string|number)[][]=[["AvailaRoom administrative report"],["Start (PHT)",r.start],["End (PHT)",r.end],["Generated at (UTC)",r.generated_at],["Revision",r.revision],["Building",buildingLabel],["Scope","Retained records; elapsed allocated time is not physical occupancy"],[],["Metric","Value"]];
  for(const k of ACTIVITY_KEYS)lines.push([activityLabels[k],k==="allocated_seconds"?Number((r.totals[k]/3600).toFixed(4)):r.totals[k]]);
  lines.push([],["Creation cohort (current status)","Count"],...COHORT_KEYS.map(k=>[k,r.cohort[k]]),[],["Current condition","Count"],...CONDITION_KEYS.map(k=>[k,r.conditions[k]]),[],["PHT date",...ACTIVITY_KEYS.map(k=>activityLabels[k])]);
  for(const d of r.daily)lines.push([d.day,...ACTIVITY_KEYS.map(k=>k==="allocated_seconds"?Number((d[k]/3600).toFixed(4)):d[k])]);
  lines.push([],["Ranked rooms",r.rooms.length,"Of",r.ranked_room_count],["Campus","Building","Room code","Room name","Allocated hours"]);
  for(const x of r.rooms)lines.push([x.campus_name,x.building_name,x.code,x.name,Number((x.allocated_seconds/3600).toFixed(4))]);
  return "\uFEFF"+lines.map(l=>l.map(csvCell).join(",")).join("\r\n");
}
export function reportBuildingLabel(snapshot:Snapshot,id:string|null){if(id===null)return "All buildings";const b=snapshot.buildings.find(x=>x.id===id);return b?b.name+" · "+b.campus_name:"Previously selected building";}
