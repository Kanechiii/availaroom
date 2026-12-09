import { describe,expect,it } from "vitest";
import { CAMPUS_MAP_REFERENCE, parseSnapshot, type Building, type Snapshot } from "../src/operations/model";
import { activeBuildings, mapRooms, parsePoint, pointFromImage, supportsMapEditing, verifiedPoint } from "../src/operations/campusMap";
const time="2026-12-09T04:00:00Z";
const building:Building={id:"b",code:"B",name:"Building",campus_name:"San Bartolome Campus",active:true,created_at:time,inventory_version:0,map_x:null,map_y:null,map_reference:null,map_verified_at:null};
const pinned={...building,map_x:0,map_y:100,map_reference:CAMPUS_MAP_REFERENCE,map_verified_at:time};
const seed=():Snapshot=>({server_time:time,revision:1,buildings:[building],rooms:[],conditions:[],reservations:[],busy:[],tasks:[],inventory_history:[]});
describe("verified campus map",()=>{
  it("uses only complete, compatible verified positions and no default pins",()=>{
    expect(verifiedPoint(building)).toBeNull();
    expect(verifiedPoint(pinned)).toEqual({x:0,y:100});
    expect(verifiedPoint({...pinned,campus_name:"Other campus"})).toBeNull();
    expect(verifiedPoint({...pinned,active:false})).toBeNull();
    expect(verifiedPoint({...pinned,map_reference:"old"})).toBeNull();
    expect(verifiedPoint({...pinned,map_verified_at:null})).toBeNull();
  });
  it("validates image percentages including zero and excludes invalid or partial inputs",()=>{
    expect(parsePoint("0","100")).toEqual({x:0,y:100});
    for(const [x,y] of [["","10"],["-1","10"],["10","101"],["NaN","0"],["Infinity","0"]])expect(parsePoint(x,y)).toBeNull();
  });
  it("preserves normalized positions across image sizes without using screen coordinates",()=>{
    expect(pointFromImage(200,100,{left:100,top:50,width:400,height:200})).toEqual({x:25,y:25});
    expect(pointFromImage(150,75,{left:100,top:50,width:200,height:100})).toEqual({x:25,y:25});
    expect(pointFromImage(0,0,{left:100,top:50,width:200,height:100})).toBeNull();
  });
  it("fails closed for malformed snapshots and disables old-schema editing",()=>{
    const s=seed();s.buildings=[pinned];expect(parseSnapshot(s)).toEqual(s);
    expect(()=>parseSnapshot({...s,buildings:[{...pinned,map_x:101}]})).toThrow();
    expect(()=>parseSnapshot({...s,buildings:[{...pinned,map_y:null}]})).toThrow();
    const old={...building};delete old.map_x;delete old.map_y;delete old.map_reference;delete old.map_verified_at;
    expect(parseSnapshot({...s,buildings:[old]}).buildings[0]).toEqual(old);
    expect(supportsMapEditing(old)).toBe(false);expect(supportsMapEditing(building)).toBe(true);
  });
  it("lists active inventory independently of pins and filters actual floors",()=>{
    const s=seed();s.buildings.push({...building,id:"inactive",active:false});
    s.rooms=[{id:"r",building_id:"b",code:"101",name:"Room",floor:1,capacity:30,active:true,created_at:time},{id:"r2",building_id:"b",code:"201",name:"Room",floor:2,capacity:30,active:true,created_at:time},{id:"r3",building_id:"b",code:"102",name:"Inactive",floor:1,capacity:30,active:false,created_at:time}];
    expect(activeBuildings(s).map(b=>b.id)).toEqual(["b"]);
    expect(mapRooms(s,"b","1").map(r=>r.id)).toEqual(["r"]);
    expect(mapRooms(s,"b","").map(r=>r.id)).toEqual(["r","r2"]);
  });
});
