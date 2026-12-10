import { isReferenceCampus, type Building, type Snapshot } from "./model";
import { mapRooms } from "./campusMap";

// Owner-provided AvailaRoom.zip: original CampusBuilding metadata and
// roof anchors on qcu-campus-drone-map.jpg. These are reference labels,
// not inventory rows, a survey, or a claim of operational verification.
export type ReferenceId = "nab"|"ic"|"bautista"|"admin";
export type ReferenceBuilding = {
  id: ReferenceId; short: string; name: string; buildingType: string;
  floors: readonly number[]; tone: "yellow"|"slate"|"blue";
  point: {x:number;y:number;place:"above"|"below";align:"left"|"center"|"right"};
};
export const campusReference: readonly ReferenceBuilding[] = [
  {id:"nab",short:"NAB",name:"New Academic Building",buildingType:"Academic & Library",floors:[1,2,3,4,5,6,7],tone:"yellow",point:{x:35,y:21.5,place:"below",align:"center"}},
  {id:"ic",short:"IC",name:"Belmonte Hall",buildingType:"IT Training & Academic",floors:[1,2,3,4,5,6],tone:"slate",point:{x:58.5,y:24.5,place:"below",align:"center"}},
  {id:"bautista",short:"BAT",name:"Bautista Building",buildingType:"Laboratories & Auditorium",floors:[0,1,2,3,4,5,6,7,8],tone:"blue",point:{x:26.5,y:45.5,place:"above",align:"left"}},
  {id:"admin",short:"ADM",name:"Administration Building",buildingType:"Administration & Services",floors:[1,2,3,4],tone:"slate",point:{x:72.5,y:50.5,place:"above",align:"right"}},
];
const normalized=(v:string)=>v.trim().replace(/\s+/g," ").toLowerCase();

// Match the exact unique campus and reference name, not a guessed code,
// substring, room name or first result. Ambiguity must remain unlinked.
// Nothing here writes to the database or confers reservation eligibility.
export function linkedBuilding(snapshot:Snapshot, reference:ReferenceBuilding):Building|undefined {
  const matches=snapshot.buildings.filter(b=>isReferenceCampus(b.campus_name)&&normalized(b.name)===normalized(reference.name));
  return matches.length===1&&matches[0].active?matches[0]:undefined;
}
export function referenceRooms(snapshot:Snapshot, reference:ReferenceBuilding, floor?:number) {
  const building=linkedBuilding(snapshot,reference);
  return building?mapRooms(snapshot,building.id,floor===undefined?"":String(floor)):[];
}
export function referenceFloors(snapshot:Snapshot, reference:ReferenceBuilding) {
  return [...new Set([...reference.floors,...referenceRooms(snapshot,reference).map(r=>r.floor)])].sort((a,b)=>a-b);
}
export function referenceFloorLabel(reference:ReferenceBuilding,floor:number) {
  if(reference.id==="bautista"&&floor===0)return "Underground Canteen";
  if(reference.id==="nab"&&floor===1)return "Open Space";
  if(reference.id==="nab"&&floor===2)return "Library";
  if(reference.id==="bautista"&&floor===7)return "Auditorium · Main Level";
  if(reference.id==="bautista"&&floor===8)return "Auditorium · Balcony";
  if(reference.id==="admin"&&floor===1)return "Student Services";
  return "Floor "+floor;
}
export function floorCode(floor:number) {return floor===0?"UG":floor+"F";}
export function floorName(floor:number) {
  if(floor===0)return "Underground";
  if(floor<0)return "Floor "+floor;
  const mod=floor%100,suffix=mod>=11&&mod<=13?"th":floor%10===1?"st":floor%10===2?"nd":floor%10===3?"rd":"th";
  return floor+suffix+" Floor";
}
