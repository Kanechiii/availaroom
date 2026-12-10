import {describe,it,expect} from "vitest";
import {activeRoomList,directorySummary,filterDirectory,inventoryGroups,matchesRoomQuery,roomPage,DIRECTORY_PAGE_SIZE} from "../src/operations/browse";
import type {Building,Room,Snapshot} from "../src/operations/model";
const time="2026-12-11T00:00:00Z";
const b:Building={id:"b",code:"BAT",name:"Bautista Building",campus_name:"San Bartolome Campus",active:true,created_at:time};
const room=(n:number,extra:Partial<Room>={}):Room=>({id:String(n),building_id:"b",code:"LAB "+n,name:"Laboratory",floor:6,capacity:null,active:true,created_at:time,...extra});
const seed=():Snapshot=>({server_time:time,revision:1,buildings:[b,{...b,id:"old",active:false}],rooms:[room(604),room(2,{capacity:30}),room(10),room(1,{active:false}),room(3,{building_id:"old"})],conditions:[],reservations:[],busy:[],tasks:[]});
describe("campus directory browsing",()=>{
  it("sorts actual active rooms naturally and matches compact codes",()=>{
    const s=seed(),rooms=activeRoomList(s);
    expect(rooms.map(r=>r.code)).toEqual(["LAB 2","LAB 10","LAB 604"]);
    expect(matchesRoomQuery(rooms[2],b," lab604 ")).toBe(true);
    expect(matchesRoomQuery(rooms[2],b,"floor 6")).toBe(true);
    const f={query:"lab604",building:"",floor:"",capacity:"",onlyClear:false};
    expect(filterDirectory(s,rooms,f,null,false).map(r=>r.id)).toEqual(["604"]);
    expect(filterDirectory(s,rooms,{...f,query:"",capacity:"1"},null,false).map(r=>r.id)).toEqual(["2"]);
  });
  it("bounds pages and safely clamps a page after live filtering",()=>{
    const rooms=Array.from({length:86},(_,i)=>room(i+1));
    expect(roomPage(rooms,1).items).toHaveLength(DIRECTORY_PAGE_SIZE);
    expect(roomPage(rooms,8)).toMatchObject({page:8,pages:8,start:85,end:86});
    expect(roomPage(rooms.slice(0,2),8)).toMatchObject({page:1,pages:1,start:1,end:2});
    expect(roomPage([],3)).toMatchObject({page:1,start:0,end:0,items:[]});
  });
  it("reports counts without mistaking stale or missing observations for availability",()=>{
    const s=seed(),rooms=activeRoomList(s),interval={start:"2026-12-11T01:00:00Z",end:"2026-12-11T02:00:00Z"};
    expect(directorySummary(s,rooms,interval,false)).toEqual({buildings:1,rooms:3,unlisted:2,clear:null,restricted:null});
    expect(directorySummary(s,rooms,interval,true).clear).toBe(0);
    s.conditions=[{room_id:"604",state:"unknown",observed_at:null,restriction_reason:null,version:0,updated_at:time}];
    expect(directorySummary(s,rooms,interval,true).clear).toBe(1);
  });
  it("keeps archived rows discoverable only in the archive or all-records view",()=>{
    const s=seed();
    expect(inventoryGroups(s,"","active").flatMap(g=>g.rooms.map(r=>r.id))).toEqual(["2","10","604"]);
    expect(inventoryGroups(s,"","archived").flatMap(g=>g.rooms.map(r=>r.id))).toEqual(["1","3"]);
    expect(inventoryGroups(s,"LAB604","all").flatMap(g=>g.rooms.map(r=>r.id))).toEqual(["604"]);
    expect(inventoryGroups(s,"Bautista","active")).toHaveLength(1);
  });
});
