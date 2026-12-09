import {describe,it,expect} from "vitest";
import {campusDate,defaultReportInput,reportInputValid,parseAdminReport,reportCsv,csvCell,type AdminReport,type Activity} from "../src/operations/reports";
const now=Date.parse("2026-12-09T04:00:00Z"),input={p_start:"2026-12-08",p_end:"2026-12-09",p_building_id:null};
const empty:Activity={requests:0,classes:0,flags:0,clearances:0,releases:0,relocations:0,allocated_seconds:0};
const seed=():AdminReport=>({generated_at:new Date(now).toISOString(),revision:1,start:input.p_start,end:input.p_end,building_id:null,totals:{...empty,requests:1,allocated_seconds:7200},daily:[{day:input.p_start,...empty,requests:1,allocated_seconds:7200},{day:input.p_end,...empty}],cohort:{pending:0,approved:1,rejected:0,cancelled:0},conditions:{active_rooms:1,inactive_rooms:0,restricted:0,verified_vacant:0,verified_occupied:0,unverified:1},ranked_room_count:1,rooms:[{room_id:"r",code:"=1+1",name:"Room",building_name:"Building",campus_name:"Campus",allocated_seconds:7200}]});
describe("admin reports",()=>{
  it("validates calendar dates, PHT midnight, inclusive bounds and defaults",()=>{
    expect(campusDate(Date.parse("2026-12-08T16:00:00Z"))).toBe("2026-12-09");
    expect(defaultReportInput(now,7).p_start).toBe("2026-12-03");
    expect(reportInputValid(input,now)).toBe(true);expect(reportInputValid({...input,p_start:"2026-02-30"},now)).toBe(false);expect(reportInputValid({...input,p_end:"2026-12-10"},now)).toBe(false);expect(reportInputValid({...input,p_start:"2026-08-01"},now)).toBe(false);
  });
  it("validates report matching and reconciliation",()=>{
    const s=seed();expect(parseAdminReport(s,input)).toEqual(s);
    expect(()=>parseAdminReport({...s,building_id:"other"},input)).toThrow();
    expect(()=>parseAdminReport({...s,totals:{...s.totals,requests:2}},input)).toThrow();
    expect(()=>parseAdminReport({...s,conditions:{...s.conditions,unverified:0}},input)).toThrow();
    expect(()=>parseAdminReport({...s,daily:s.daily.slice(1)},input)).toThrow();
  });
  it("rejects unexpected private fields and invalid ranking",()=>{
    const s=seed();expect(()=>parseAdminReport({...s,requester_id:"private"},input)).toThrow();
    expect(()=>parseAdminReport({...s,rooms:[{...s.rooms[0],actor_id:"private"}]},input)).toThrow();
    expect(()=>parseAdminReport({...s,ranked_room_count:2},input)).toThrow();
  });
  it("exports quoted aggregate CSV with formula injection protection",()=>{
    const csv=reportCsv(seed(),"All buildings");expect(csv).toContain('"Allocated hours","2"');expect(csv).toContain('"\'=1+1"');expect(csv).not.toContain("requester_id");
    expect(csvCell('a,"b"')).toBe('"a,""b"""');expect(csvCell("  +123")).toBe('"\'  +123"');expect(csvCell(-5)).toBe('"-5"');
  });
});
