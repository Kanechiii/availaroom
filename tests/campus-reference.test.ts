import { describe,expect,it } from "vitest";
import { campusReference, floorCode, linkedBuilding, referenceFloorLabel, referenceFloors, referenceRooms } from "../src/operations/campusReference";
import { verifiedPoint } from "../src/operations/campusMap";
import { intervalAvailability } from "../src/operations/availability";
import type { Building, Room, Snapshot } from "../src/operations/model";

const now="2026-12-10T01:00:00Z";
const building:Building={id:"b",code:"IK",name:"Bautista Building",campus_name:"San Bartolome Campus",active:true,created_at:now,inventory_version:0,map_x:null,map_y:null,map_reference:null,map_verified_at:null};
const room=(id:string,floor:number,active=true,building_id="b"):Room=>({id,building_id,code:id,name:"Registered room "+id,capacity:42,floor,active,created_at:now});
const empty=():Snapshot=>({server_time:now,revision:1,buildings:[],rooms:[],conditions:[],reservations:[],busy:[],tasks:[]});
const bat=campusReference[2];
describe("owner-supplied campus reference, not operational inventory",()=>{
  it("retains all four original anchors and level ranges even without inventory",()=>{
    expect(campusReference.map(b=>[b.short,b.point.x,b.point.y,b.floors.length])).toEqual([
      ["NAB",35,21.5,7],["IC",58.5,24.5,6],["BAT",26.5,45.5,9],["ADM",72.5,50.5,4]
    ]);
    for(const b of campusReference){expect(referenceFloors(empty(),b)).toEqual(b.floors);expect(referenceRooms(empty(),b)).toEqual([]);}
    expect(referenceFloorLabel(bat,0)).toBe("Underground Canteen");
    expect(floorCode(0)).toBe("UG");
  });
  it("links exact unique name/campus independently of registry code and verified pin",()=>{
    const s={...empty(),buildings:[building],rooms:[room("ACTUAL-1",0),room("ACTUAL-2",2)]};
    expect(linkedBuilding(s,bat)).toBe(building);
    expect(verifiedPoint(building)).toBeNull();
    expect(referenceRooms(s,bat,0).map(r=>r.id)).toEqual(["ACTUAL-1"]);
    expect(referenceRooms(s,bat,2).map(r=>r.id)).toEqual(["ACTUAL-2"]);
    expect(intervalAvailability(s,s.rooms[0],null,true)).toBe("unconfirmed");
  });
  it("never links another campus, ambiguous names, inactive buildings or similarly named records",()=>{
    for(const buildings of [[{...building,campus_name:"Fictional Staging Campus"}],[{...building,name:"Bautista Building sample"}],[{...building,active:false}],[building,{...building,id:"duplicate",code:"DUP"}]]){
      expect(linkedBuilding({...empty(),buildings},bat)).toBeUndefined();
      expect(referenceRooms({...empty(),buildings,rooms:[room("101",1)]},bat)).toEqual([]);
    }
  });
  it("shows newly registered active rooms on the correct floor, excludes unrelated or deactivated rooms, and never mutates the snapshot",()=>{
    const s={...empty(),buildings:[building,{...building,id:"other",name:"Other Building"}],rooms:[room("NEW",10),room("UG",0),room("INACTIVE",10,false),room("OTHER",10,true,"other")]};
    const prior=JSON.stringify(s);
    expect(referenceFloors(s,bat)).toEqual([0,1,2,3,4,5,6,7,8,10]);
    expect(referenceRooms(s,bat,10).map(r=>r.code)).toEqual(["NEW"]);
    expect(JSON.stringify(s)).toBe(prior);
  });
});
