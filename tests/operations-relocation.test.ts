import {describe,it,expect} from "vitest";
import {relocationEligible,relocationCandidates,relocationDestinationIssue,relocationVerificationIssue} from "../src/operations/relocation";
import {parseSnapshot,assertSnapshotScope,type Reservation,type Relocation,type Snapshot} from "../src/operations/model";
const now=Date.parse("2026-12-09T04:00:00Z"),stamp=new Date(now).toISOString(),start="2026-12-09T05:00:00Z",end="2026-12-09T06:00:00Z";
const booking:Reservation={id:"r",room_id:"s",starts_at:start,ends_at:end,status:"approved",updated_at:stamp,release_requested_at:null,released_at:null,course:"Course",purpose:"Purpose"};
const proposal:Relocation={id:"p",reservation_id:"r",source_room_id:"s",destination_room_id:"d",restriction_reason:"Water leak",starts_at:start,ends_at:end,created_at:stamp,status:"pending",decided_at:null,current_booking:true};
const seed=():Snapshot=>({server_time:stamp,revision:1,buildings:[{id:"b",campus_name:"Campus",code:"B",name:"Building",active:true,created_at:stamp}],rooms:["s","d"].map((id,i)=>({id,building_id:"b",code:String(i),name:id,floor:1,capacity:30,active:true,created_at:stamp})),conditions:[{room_id:"s",state:"restricted",restriction_reason:"Water leak",observed_at:stamp,version:1,updated_at:stamp},{room_id:"d",state:"unknown",restriction_reason:null,observed_at:null,version:0,updated_at:stamp}],reservations:[booking],busy:[{room_id:"s",starts_at:start,ends_at:end}],tasks:[],relocations:[]});
describe("room relocation",()=>{
  it("requires an unexpired approved restricted booking without a pending proposal or release",()=>{
    const s=seed();expect(relocationEligible(s,booking,now)).toBe(true);s.relocations=[proposal];expect(relocationEligible(s,booking,now)).toBe(false);
    s.relocations=[];expect(relocationEligible(s,{...booking,status:"pending"},now)).toBe(false);expect(relocationEligible(s,{...booking,release_requested_at:stamp},now)).toBe(false);expect(relocationEligible(s,booking,Date.parse(end))).toBe(false);
  });
  it("filters inactive, undersized, cross-campus, restricted and conflicting destinations",()=>{
    const s=seed();expect(relocationCandidates(s,booking,now).map(r=>r.id)).toEqual(["d"]);
    s.rooms[1].capacity=20;expect(relocationCandidates(s,booking,now)).toEqual([]);
    s.rooms[1].capacity=30;s.busy.push({room_id:"d",starts_at:start,ends_at:end});expect(relocationCandidates(s,booking,now)).toEqual([]);
    s.busy.pop();s.conditions[1].state="restricted";expect(relocationCandidates(s,booking,now)).toEqual([]);
    s.conditions[1].state="unknown";s.rooms[1].active=false;expect(relocationCandidates(s,booking,now)).toEqual([]);
    s.rooms[1].active=true;s.buildings.push({...s.buildings[0],id:"other",campus_name:"Other campus"});s.rooms[1].building_id="other";expect(relocationCandidates(s,booking,now)).toEqual([]);
  });
  it("requires fresh verified vacancy only for active relocation",()=>{
    const s=seed();expect(relocationVerificationIssue(s,proposal,now)).toBeNull();
    const active=Date.parse(start)+60000;expect(relocationVerificationIssue(s,proposal,active)).toContain("vacancy");
    s.conditions[1].state="vacant";s.conditions[1].observed_at=new Date(active-60000).toISOString();expect(relocationVerificationIssue(s,proposal,active)).toBeNull();
    s.conditions[1].observed_at=stamp;expect(relocationVerificationIssue(s,proposal,active)).toContain("vacancy");
    expect(relocationVerificationIssue(s,{...proposal,current_booking:false},active)).toContain("no longer current");
  });
  it("does not reject a destination because of an already-ended slot",()=>{
    const s=seed();s.busy.push({room_id:"d",starts_at:start,ends_at:"2026-12-09T05:10:00Z"});
    expect(relocationDestinationIssue(s,"s","d",start,end,Date.parse("2026-12-09T05:10:00Z"))).toBeNull();
  });
  it("validates role-safe relocation snapshots and assignment timestamps",()=>{
    const s=seed();s.relocations=[proposal];expect(parseSnapshot(s)).toEqual(s);expect(()=>assertSnapshotScope({...s,reservations:[]},"security")).toThrow();
    const sec={...s,reservations:[],relocations:[{...proposal,reservation_id:null}]};expect(assertSnapshotScope(parseSnapshot(sec),"security")).toEqual(sec);
    expect(()=>parseSnapshot({...s,relocations:[{...proposal,proposed_by:"private"}]})).toThrow();
    expect(()=>parseSnapshot({...s,reservations:[{...booking,original_room_id:"s",room_assigned_from:"2026-12-09T07:00:00Z"}]})).toThrow();
    const moved={...s,reservations:[{...booking,room_id:"d",original_room_id:"s",room_assigned_from:start}]};expect(parseSnapshot(moved)).toEqual(moved);
  });
});
