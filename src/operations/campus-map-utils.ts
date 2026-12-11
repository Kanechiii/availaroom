import { CAMPUS_MAP_REFERENCE, isReferenceCampus, validMapCoordinate, type Building, type Snapshot } from "./model";
import { roomIsActive } from "./inventory";

export type MapPoint={x:number;y:number};
export function verifiedPoint(building:Building):MapPoint|null {
  return building.active&&isReferenceCampus(building.campus_name)&&building.map_reference===CAMPUS_MAP_REFERENCE
    &&typeof building.map_verified_at==="string"&&Number.isFinite(Date.parse(building.map_verified_at))
    &&validMapCoordinate(building.map_x)&&validMapCoordinate(building.map_y)
    ?{x:building.map_x,y:building.map_y}:null;
}
export const supportsMapEditing=(building:Building)=>building.active&&isReferenceCampus(building.campus_name)
  &&Number.isSafeInteger(building.inventory_version)&&building.map_x!==undefined&&building.map_y!==undefined
  &&building.map_reference!==undefined&&building.map_verified_at!==undefined;
export function parsePoint(x:string,y:string):MapPoint|null {
  if(!x.trim()||!y.trim())return null;
  const a=Number(x),b=Number(y);
  return validMapCoordinate(a)&&validMapCoordinate(b)?{x:a,y:b}:null;
}
export function pointFromImage(clientX:number,clientY:number,rect:{left:number;top:number;width:number;height:number}):MapPoint|null {
  if(rect.width<=0||rect.height<=0)return null;
  const x=(clientX-rect.left)/rect.width*100,y=(clientY-rect.top)/rect.height*100;
  if(!validMapCoordinate(x)||!validMapCoordinate(y))return null;
  return {x:Math.round(x*100)/100,y:Math.round(y*100)/100};
}
export function activeBuildings(snapshot:Snapshot){
  return snapshot.buildings.filter(b=>b.active).sort((a,b)=>a.campus_name.localeCompare(b.campus_name)||a.code.localeCompare(b.code)||a.id.localeCompare(b.id));
}
export function mapRooms(snapshot:Snapshot,buildingId:string,floor:string){
  return snapshot.rooms.filter(r=>r.building_id===buildingId&&roomIsActive(snapshot,r)&&(!floor||String(r.floor)===floor))
    .sort((a,b)=>a.floor-b.floor||a.code.localeCompare(b.code));
}

// Owner-designated floor reference from reference/campus-reference.json. Only use
// these physical levels for matching campus/building identities; actual rooms
// and newly registered floors always come from the authorized snapshot.
const campusLevels:ReadonlyArray<{code:string;name:string;floors:readonly number[]}>=[
  {code:"NAB",name:"New Academic Building",floors:[1,2,3,4,5,6,7]},
  {code:"IC",name:"Belmonte Hall",floors:[1,2,3,4,5,6]},
  {code:"BAT",name:"Bautista Building",floors:[0,1,2,3,4,5,6,7,8]},
  {code:"ADM",name:"Administration Building",floors:[1,2,3,4]},
];
export function buildingFloorLevels(snapshot:Snapshot,building:Building):number[]{
  if(!building.active)return [];
  const reference=isReferenceCampus(building.campus_name)
    ?campusLevels.find(b=>b.code===building.code&&b.name===building.name):undefined;
  return [...new Set([...(reference?.floors??[]),...mapRooms(snapshot,building.id,"").map(r=>r.floor)])].sort((a,b)=>a-b);
}
export function floorLabel(floor:number){
  return floor===0?"Underground":"Floor "+floor;
}
export function floorSummary(floors:readonly number[]){
  if(!floors.length)return "No registered floors";
  if(floors.includes(0)&&floors.every(f=>f>=0))return floors.length+" levels";
  return floors.length+" "+(floors.length===1?"floor":"floors");
}
export function mapRoomSelection(snapshot:Snapshot,id:string|undefined){
  const room=id?snapshot.rooms.find(r=>r.id===id&&roomIsActive(snapshot,r)):undefined;
  return room?{building:room.building_id,floor:String(room.floor),roomId:room.id}:null;
}
