import type { Room, Snapshot, InventoryAction } from "./model";

export const roomIsActive=(snapshot:Snapshot,room:Room)=>room.active&&snapshot.buildings.some(b=>b.id===room.building_id&&b.active);
export function inventoryBlockReason(snapshot:Snapshot,room:Room,now:number):string|null {
  if(snapshot.reservations.some(r=>r.room_id===room.id&&((r.status==="approved"&&Date.parse(r.ends_at)>now)||(r.status==="pending"&&Date.parse(r.starts_at)>now))))return "Resolve pending or approved reservations first.";
  const condition=snapshot.conditions.find(c=>c.room_id===room.id);
  if(!condition)return "Room condition is unavailable.";
  if(condition.state==="occupied")return "Security must recheck occupancy first.";
  return null;
}
export const inventoryActionLabel:Record<InventoryAction,string>={
  building_edit:"Building details updated",room_edit:"Room details updated",room_deactivate:"Room deactivated",room_reactivate:"Room reactivated",building_map_pin:"Building map position verified",building_map_clear:"Building map position removed",flag:"Safety restriction reported",clear:"Safety restriction cleared",
};
export function parseInventoryNumbers(floor:string,capacity:string):{floor:number;capacity:number|null}|null {
  if(!floor.trim())return null;
  const f=Number(floor),c=capacity.trim()===""?null:Number(capacity);
  return Number.isInteger(f)&&f>=-32768&&f<=32767&&(c===null||Number.isInteger(c)&&c>=1&&c<=2147483647)?{floor:f,capacity:c}:null;
}
