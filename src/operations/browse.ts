import { referenceBuilding } from "../campusBuildings";
import type { Building, Room, Snapshot } from "./model";
import { roomIsActive } from "./inventory";
import { intervalAvailability, matchesCapacity, type Interval } from "./availability";
import { floorLabel } from "./campus-map-utils";

const natural=new Intl.Collator("en",{numeric:true,sensitivity:"base"});
const normalized=(s:string)=>s.trim().toLowerCase().replace(/\s+/g," ");
const compact=(s:string)=>normalized(s).replace(/[^a-z0-9]/g,"");
export const DIRECTORY_PAGE_SIZE=12;
export type InventoryView="active"|"archived"|"all";
export type RoomFilters={query:string;building:string;floor:string;capacity:string;onlyClear:boolean};
const buildingOrder=(a:Building,b:Building)=>natural.compare(a.campus_name,b.campus_name)||natural.compare(a.name,b.name)||a.id.localeCompare(b.id);
const roomOrder=(a:Room,b:Room)=>a.floor-b.floor||natural.compare(a.code,b.code)||a.id.localeCompare(b.id);
const matchBuilding=(b:Building,q:string)=>normalized([b.code,referenceBuilding(b)?.short,b.name,b.campus_name].join(" ")).includes(normalized(q));
export function matchesRoomQuery(r:Room,b:Building|undefined,query:string){
  const q=normalized(query);
  if(!q)return true;
  const text=normalized([r.code,r.name,b && referenceBuilding(b)?.short,b?.code,b?.name,b?.campus_name,floorLabel(r.floor),r.capacity===null?"Capacity unlisted":r.capacity+" seats"].filter(Boolean).join(" "));
  const token=compact(q);
  return text.includes(q)||!!token&&compact(r.code).includes(token);
}
export function activeRoomList(s:Snapshot){
  const buildings=new Map(s.buildings.map(b=>[b.id,b]));
  return s.rooms.filter(r=>roomIsActive(s,r)).sort((a,b)=>buildingOrder(buildings.get(a.building_id)!,buildings.get(b.building_id)!)||roomOrder(a,b));
}
export function filterDirectory(s:Snapshot,rooms:readonly Room[],f:RoomFilters,interval:Interval|null,fresh:boolean){
  const buildings=new Map(s.buildings.map(b=>[b.id,b]));
  return rooms.filter(r=>roomIsActive(s,r)&&(!f.building||r.building_id===f.building)&&(!f.floor||String(r.floor)===f.floor)&&matchesCapacity(r,f.capacity)&&matchesRoomQuery(r,buildings.get(r.building_id),f.query)&&(!f.onlyClear||intervalAvailability(s,r,interval,fresh)==="clear"));
}
export function roomPage<T>(items:readonly T[],requested:number){
  const pages=Math.max(1,Math.ceil(items.length/DIRECTORY_PAGE_SIZE));
  const page=Math.min(pages,Math.max(1,Number.isFinite(requested)?Math.floor(requested):1));
  const offset=(page-1)*DIRECTORY_PAGE_SIZE;
  return {page,pages,start:items.length?offset+1:0,end:Math.min(items.length,offset+DIRECTORY_PAGE_SIZE),items:items.slice(offset,offset+DIRECTORY_PAGE_SIZE)};
}
export function directorySummary(s:Snapshot,rooms:readonly Room[],interval:Interval|null,fresh:boolean){
  const active=rooms.filter(r=>roomIsActive(s,r));
  return {buildings:s.buildings.filter(b=>b.active).length,rooms:active.length,unlisted:active.filter(r=>r.capacity===null).length,
    clear:fresh&&interval?active.filter(r=>intervalAvailability(s,r,interval,true)==="clear").length:null,
    restricted:fresh?active.filter(r=>s.conditions.some(c=>c.room_id===r.id&&c.state==="restricted")).length:null};
}
export function inventoryGroups(s:Snapshot,query:string,view:InventoryView){
  return [...s.buildings].sort(buildingOrder).flatMap(b=>{
    const buildingMatches=matchBuilding(b,query);
    const rooms=s.rooms.filter(r=>r.building_id===b.id&&(view==="all"||(view==="active"?b.active&&r.active:!b.active||!r.active))&&(buildingMatches||matchesRoomQuery(r,b,query))).sort(roomOrder);
    const showEmpty=view==="all"||(view==="active"?b.active:!b.active);
    return rooms.length||showEmpty&&buildingMatches?[{building:b,rooms}]:[];
  });
}
