import { describe,expect,it } from "vitest";
import { approvedIntervals, duplicateBuilding, duplicateRoom, intervalAvailability, matchesCapacity, nextRequestWindow, parseFutureWindow } from "../src/operations/availability";
import type { Snapshot, Room } from "../src/operations/model";
const now=Date.parse("2026-12-09T04:00:00Z");
const room:Room={id:"room",building_id:"building",code:"101",name:"Test room",floor:1,capacity:30,active:true,created_at:new Date(now).toISOString()};
const window={start:"2026-12-09T05:00:00.000Z",end:"2026-12-09T06:00:00.000Z"};
const snapshot=():Snapshot=>({server_time:new Date(now).toISOString(),revision:1,buildings:[{id:"building",code:"B",name:"Test",campus_name:"Campus",active:true,created_at:room.created_at}],rooms:[room],conditions:[{room_id:room.id,state:"unknown",observed_at:null,restriction_reason:null,version:0,updated_at:room.created_at}],reservations:[],busy:[],tasks:[]});
describe("time-specific room availability",()=>{
  it("checks a future interval in Philippine time and rejects invalid times",()=>{
    expect(parseFutureWindow(nextRequestWindow(now),now)).toEqual({start:"2026-12-09T04:10:00.000Z",end:"2026-12-09T05:10:00.000Z"});
    expect(parseFutureWindow({start:"2026-12-09T12:00",end:"2026-12-09T13:00"},now)).toBeNull();
    expect(parseFutureWindow({start:"2026-12-09T13:00",end:"2026-12-09T12:00"},now)).toBeNull();
  });
  it("reports only approved conflicts and permits adjacent intervals",()=>{
    const s=snapshot();
    s.busy=[{room_id:room.id,starts_at:"2026-12-09T04:00:00Z",ends_at:window.start},{room_id:room.id,starts_at:window.end,ends_at:"2026-12-09T07:00:00Z"}];
    expect(intervalAvailability(s,room,window,true)).toBe("clear");
    s.busy.push({room_id:room.id,starts_at:"2026-12-09T05:30:00Z",ends_at:"2026-12-09T07:00:00Z"});
    expect(intervalAvailability(s,room,window,true)).toBe("conflict");
    expect(approvedIntervals(s,room.id,window)).toHaveLength(1);
  });
  it("does not mistake unknown or occupied physical status for reservation conflict",()=>{
    const s=snapshot();
    expect(intervalAvailability(s,room,window,true)).toBe("clear");
    s.conditions[0].state="occupied";
    expect(intervalAvailability(s,room,window,true)).toBe("clear");
    s.conditions[0].state="restricted";
    expect(intervalAvailability(s,room,window,true)).toBe("restricted");
  });
  it("does not certify unavailable, invalid or stale data",()=>{
    const s=snapshot();
    expect(intervalAvailability(s,room,window,false)).toBe("unconfirmed");
    expect(intervalAvailability(s,room,null,true)).toBe("unconfirmed");
    expect(intervalAvailability(s,{...room,active:false},window,true)).toBe("unconfirmed");
    s.conditions=[];expect(intervalAvailability(s,room,window,true)).toBe("unconfirmed");
  });
  it("filters known capacities without claiming unknown capacity is sufficient",()=>{
    expect(matchesCapacity(room,"30")).toBe(true);
    expect(matchesCapacity(room,"31")).toBe(false);
    expect(matchesCapacity({...room,capacity:null},"1")).toBe(false);
    expect(matchesCapacity({...room,capacity:null},"")).toBe(true);
    expect(matchesCapacity(room,"1.5")).toBe(false);
  });
  it("recognizes existing scoped inventory codes and leaves server uniqueness authoritative",()=>{
    const s=snapshot();
    expect(duplicateBuilding(s," Campus "," B ")).toBe(true);
    expect(duplicateBuilding(s,"Other campus","B")).toBe(false);
    expect(duplicateRoom(s,"building"," 101 ")).toBe(true);
    expect(duplicateRoom(s,"other-building","101")).toBe(false);
  });
});
