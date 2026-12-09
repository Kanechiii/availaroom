import { describe,expect,it } from "vitest";
import { inventoryBlockReason, parseInventoryNumbers, roomIsActive } from "../src/operations/inventory";
import { assertSnapshotScope, parseSnapshot, type Room, type Snapshot } from "../src/operations/model";
import { describeOperationsError } from "../src/operations/errors";
const time="2026-12-09T04:00:00Z",now=Date.parse(time);
const room:Room={id:"r",building_id:"b",code:"R",name:"Room",floor:1,capacity:30,active:true,created_at:time,inventory_version:0};
const seed=():Snapshot=>({server_time:time,revision:1,rooms:[room],buildings:[{id:"b",code:"B",name:"Building",campus_name:"Campus",active:true,created_at:time,inventory_version:0}],conditions:[{room_id:"r",state:"unknown",observed_at:null,restriction_reason:null,version:0,updated_at:time}],busy:[],reservations:[],tasks:[],inventory_history:[]});
describe("inventory lifecycle",()=>{
  it("excludes inactive buildings and rooms",()=>{
    const s=seed();expect(roomIsActive(s,room)).toBe(true);expect(roomIsActive(s,{...room,active:false})).toBe(false);s.buildings[0].active=false;expect(roomIsActive(s,room)).toBe(false);
  });
  it("prevents edits with future pending or ongoing approved reservations",()=>{
    const s=seed();s.reservations=[{id:"a",room_id:"r",starts_at:"2026-12-09T05:00:00Z",ends_at:"2026-12-09T06:00:00Z",status:"pending",course:"",purpose:"Test",updated_at:time,release_requested_at:null,released_at:null}];
    expect(inventoryBlockReason(s,room,now)).toContain("reservations");
    s.reservations[0].status="approved";s.reservations[0].starts_at="2026-12-09T03:00:00Z";
    expect(inventoryBlockReason(s,room,now)).toContain("reservations");
    expect(inventoryBlockReason(s,room,Date.parse("2026-12-09T06:00:00Z"))).toBeNull();
  });
  it("blocks occupied or missing conditions, while preserving restricted state on the server",()=>{
    const s=seed();s.conditions[0].state="occupied";expect(inventoryBlockReason(s,room,now)).toContain("occupancy");
    s.conditions[0].state="restricted";expect(inventoryBlockReason(s,room,now)).toBeNull();
    s.conditions=[];expect(inventoryBlockReason(s,room,now)).toContain("unavailable");
  });
  it("validates floor and optional capacity",()=>{
    expect(parseInventoryNumbers("0","")).toEqual({floor:0,capacity:null});
    expect(parseInventoryNumbers("-1","25")).toEqual({floor:-1,capacity:25});
    for(const [f,c] of [["","30"],["1","0"],["1.5","20"],["32768",""],["2","1.2"]])expect(parseInventoryNumbers(f,c)).toBeNull();
  });
  it("validates redacted history and rejects non-admin scope",()=>{
    const s=seed();s.inventory_history=[{id:"i",building_id:"b",room_id:"r",action:"flag",reason:"Water leak",occurred_at:time}];
    expect(parseSnapshot(s)).toEqual(s);expect(assertSnapshotScope(s,"admin")).toEqual(s);
    for(const role of ["student","instructor","security"] as const)expect(()=>assertSnapshotScope(s,role)).toThrow();
    expect(()=>parseSnapshot({...s,inventory_history:[{...s.inventory_history[0],actor_id:"private"}]})).toThrow();
    expect(()=>parseSnapshot({...s,rooms:[{...room,inventory_version:-1}]})).toThrow();
  });
  it("accepts older snapshots without inventing management capability",()=>{
    const s=seed();delete s.inventory_history;expect(parseSnapshot(s).inventory_history).toBeUndefined();
  });
  it("maps inventory conflicts and occupancy safely",()=>{
    expect(describeOperationsError({code:"23514",message:"ROOM_HAS_RESERVATIONS"}).message).toContain("reservations");
    expect(describeOperationsError({code:"23514",message:"ROOM_PHYSICALLY_OCCUPIED"}).message).toContain("Security");
    expect(describeOperationsError({code:"23505",message:"INVENTORY_CODE_CONFLICT"}).recovery).toBe("correct-input");
  });
});
