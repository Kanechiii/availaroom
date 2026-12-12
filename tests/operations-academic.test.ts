import {describe,expect,it} from "vitest";
import {classIntervals,classConflict,canConfirmClass,academicLabel,WEEK_MS,type ClassDraft} from "../src/operations/academic";
import {parseSnapshot,assertSnapshotScope,type Reservation,type Snapshot} from "../src/operations/model";
const now=Date.parse("2026-12-09T04:00:00Z");
const stamp=new Date(now).toISOString();
const draft:ClassDraft={room:"r",instructor:"i",course:"Course",section:"Section",start:"2026-12-09T13:00",end:"2026-12-09T14:00",weeks:"2"};
const seed=():Snapshot=>({server_time:stamp,revision:1,buildings:[{id:"b",code:"B",name:"Building",campus_name:"Campus",active:true,created_at:stamp}],rooms:[{id:"r",building_id:"b",code:"101",name:"Room",floor:1,capacity:30,active:true,created_at:stamp}],conditions:[{room_id:"r",state:"unknown",observed_at:null,restriction_reason:null,version:0,updated_at:stamp}],busy:[],tasks:[],reservations:[],academic_instructors:[{id:"i",display_name:"Instructor",email:"test@example.invalid"}]});
const record:Reservation={id:"class",room_id:"r",starts_at:"2026-12-09T03:00:00Z",ends_at:"2026-12-09T05:00:00Z",status:"approved",updated_at:stamp,release_requested_at:null,released_at:null,course:"Course",purpose:"Scheduled academic class",academic_series_id:"series",academic_section:"Section",academic_occurrence_no:1,academic_confirmed_at:null,academic_instructor_id:"i"};
describe("academic scheduling",()=>{
  it("preserves PHT weekly intervals, with bounded future recurrence",()=>{
    const slots=classIntervals(draft,now)!;expect(slots).toHaveLength(2);expect(slots[0].starts_at).toBe("2026-12-09T05:00:00.000Z");expect(Date.parse(slots[1].starts_at)-Date.parse(slots[0].starts_at)).toBe(WEEK_MS);
    expect(classIntervals({...draft,weeks:"17"},now)).toBeNull();expect(classIntervals({...draft,start:"2026-12-09T12:00"},now)).toBeNull();expect(classIntervals({...draft,end:"2026-12-11T14:00"},now)).toBeNull();
  });
  it("checks every occurrence including cross-room instructor conflict",()=>{
    const s=seed(),slots=classIntervals(draft,now)!;
    expect(classConflict(s,draft,slots)).toBeNull();
    s.busy=[slots[1]];expect(classConflict(s,draft,slots)).toContain("Occurrence 2");
    s.busy=[];s.reservations=[{...record,...slots[1],room_id:"different-room"}];expect(classConflict(s,draft,slots)).toContain("instructor");
    s.reservations[0].status="cancelled";expect(classConflict(s,draft,slots)).toBeNull();
    s.conditions[0].state="restricted";expect(classConflict(s,draft,slots)).toContain("restricted");
  });
  it("requires an active instructor and active class for confirmation",()=>{
    const s=seed();s.academic_instructors=[];expect(classConflict(s,draft,classIntervals(draft,now)!)).toContain("active instructor");
    expect(canConfirmClass(record,now)).toBe(true);expect(canConfirmClass({...record,academic_confirmed_at:stamp},now)).toBe(false);
    expect(canConfirmClass({...record,release_requested_at:stamp},now)).toBe(false);expect(canConfirmClass(record,Date.parse(record.ends_at))).toBe(false);
  });
  it("distinguishes confirmation, release proposal, completion and cancellation",()=>{
    expect(academicLabel(record,now)).toBe("Awaiting session confirmation");expect(academicLabel({...record,academic_confirmed_at:stamp},now)).toBe("Session confirmed");
    expect(academicLabel({...record,release_requested_at:stamp},now)).toBe("Release proposed");expect(academicLabel({...record,status:"cancelled",released_at:stamp},now)).toBe("Released");
    expect(academicLabel(record,Date.parse(record.ends_at))).toBe("Ended");
  });
  it("validates metadata and prevents instructor roster exposure",()=>{
    const s=seed();s.reservations=[record];expect(parseSnapshot(s)).toEqual(s);expect(assertSnapshotScope(s,"admin")).toEqual(s);
    expect(()=>assertSnapshotScope(s,"instructor")).toThrow();expect(()=>parseSnapshot({...s,reservations:[{...record,academic_occurrence_no:17}]})).toThrow();
    expect(()=>parseSnapshot({...s,reservations:[{...record,academic_confirmed_at:"2026-12-10T04:00:00Z"}]})).toThrow();
    delete s.academic_instructors;expect(parseSnapshot(s).academic_instructors).toBeUndefined();
  });
});

import { courseDetails, courseLabel, departments, subjects } from "../src/operations/subjects";
import schedule from "../reference/fictional-classes.json";

describe("Academic subject labels",()=>{
  it("keeps all eleven meetings tied to the seven subject codes",()=>{
    expect(schedule.flatMap(s=>s.meetings)).toHaveLength(11);
    for(const {meetings} of schedule)expect(new Set(meetings.map(m=>m.room)).size).toBe(meetings.length);
    expect(schedule.map(s=>s.code)).toEqual(subjects.map(s=>s.code));
    for(const {code,title} of subjects){
      const label=courseLabel(code,departments[0]);
      expect(label.length).toBeLessThanOrEqual(120);
      expect(courseDetails(label)).toMatchObject({title,code,department:departments[0]});
      expect(courseLabel(title,departments[0])).toBe(label);
    }
  });
  it("preserves custom titles, legacy entries and blank optional subjects",()=>{
    expect(courseDetails(courseLabel("Teaching · Methods",departments[1]))).toMatchObject({department:departments[1],title:"Teaching · Methods"});
    expect(courseDetails("Existing course").title).toBe("Existing course");
    expect(courseLabel(" ","")).toBe("");
  });
});
