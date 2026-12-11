import { describe,expect,it } from "vitest";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { CAMPUS_MAP_REFERENCE, parseSnapshot, type Building, type Snapshot } from "../src/operations/model";
import { activeBuildings, buildingFloorLevels, floorLabel, floorSummary, mapRoomSelection, mapRooms, roomLevels, parsePoint, pointFromImage, supportsMapEditing, verifiedPoint } from "../src/operations/campus-map-utils";
import campusReference from "../reference/campus-reference.json";
const time="2026-12-09T04:00:00Z";
const building:Building={id:"b",code:"B",name:"Building",campus_name:"San Bartolome Campus",active:true,created_at:time,inventory_version:0,map_x:null,map_y:null,map_reference:null,map_verified_at:null};
const pinned={...building,map_x:0,map_y:100,map_reference:CAMPUS_MAP_REFERENCE,map_verified_at:time};
const seed=():Snapshot=>({server_time:time,revision:1,buildings:[building],rooms:[],conditions:[],reservations:[],busy:[],tasks:[],inventory_history:[]});
describe("verified campus map",()=>{
  it("preserves the exact aerial photograph and four reviewed building anchors",()=>{
    const bytes=readFileSync(new URL("../src/assets/qcu-campus-drone-map.jpg",import.meta.url));
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(campusReference.map.sha256);
    expect(campusReference.map).toMatchObject({reference:CAMPUS_MAP_REFERENCE,width:1376,height:768});
    expect(campusReference.buildings.map(b=>({code:b.code,name:b.name,pin:b.pin}))).toEqual([
      {code:"NAB",name:"New Academic Building",pin:{x:35,y:21.5}},
      {code:"IC",name:"Belmonte Hall",pin:{x:58.5,y:24.5}},
      {code:"BAT",name:"Bautista Building",pin:{x:26.5,y:45.5}},
      {code:"ADM",name:"Administration Building",pin:{x:72.5,y:50.5}},
    ]);
  });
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
  it("preserves all owner-designated physical levels without fabricating reservable rooms",()=>{
    const s=seed();
    for(const reference of campusReference.buildings){
      const b={...building,code:reference.code,name:reference.name};
      s.buildings=[b];
      expect(buildingFloorLevels(s,b)).toEqual(reference.floors);
      expect(mapRooms(s,b.id,"")).toEqual([]);
      expect(verifiedPoint(b)).toBeNull();
    }
    expect(floorLabel(0)).toBe("Underground");
    expect(floorSummary([0,1,2,3,4,5,6,7,8])).toBe("9 levels");
    expect(floorSummary([1])).toBe("1 floor");
  });
  it("adds future registered levels and never applies a campus reference to another building",()=>{
    const s=seed();
    const bat={...building,code:"BAT",name:"Bautista Building"};
    s.buildings=[bat];
    s.rooms=[{id:"new",building_id:"b",code:"NEW",name:"New room",floor:9,capacity:null,active:true,created_at:time},{id:"old",building_id:"b",code:"OLD",name:"Archived",floor:10,capacity:null,active:false,created_at:time}];
    expect(roomLevels(s.rooms)).toEqual([9]);
    expect(roomLevels([])).toEqual([]);
    expect(buildingFloorLevels(s,bat)).toEqual([0,1,2,3,4,5,6,7,8,9]);
    expect(buildingFloorLevels(s,{...bat,name:"Different building"})).toEqual([9]);
    expect(buildingFloorLevels(s,{...bat,campus_name:"Other campus"})).toEqual([9]);
    expect(buildingFloorLevels(s,{...bat,active:false})).toEqual([]);
    expect(mapRoomSelection(s,"new")).toEqual({building:"b",floor:"9",roomId:"new"});
    expect(mapRoomSelection(s,"old")).toBeNull();
    expect(mapRoomSelection(s,"missing")).toBeNull();
    s.buildings=[{...bat,active:false}];
    expect(mapRoomSelection(s,"new")).toBeNull();
  });
});
