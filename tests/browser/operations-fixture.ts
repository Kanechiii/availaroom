// Browser-test-only deterministic gateway. No network, credentials or hosted data.
import type { AppRole } from "../../src/auth/types";
import type { OperationsGateway, Snapshot } from "../../src/operations/model";
import { CAMPUS_MAP_REFERENCE, isReferenceCampus, overlaps, roomConflict } from "../../src/operations/model";
import { inventoryBlockReason } from "../../src/operations/inventory";
const building="aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const room="aaaaaaaa-0000-0000-0000-000000000001";
const baseTime=()=>new Date().toISOString();
const instructorId="22222222-2222-2222-2222-222222222222";
const error=(code:string,message:string):never=>{throw {code,message}};
export function createFixtureOperations(role:AppRole,caseId:string):OperationsGateway{
  const key="availaroom-test-operations-"+caseId;
  const start=()=>new Date(Date.now()-60_000).toISOString();
  const end=()=>new Date(Date.now()+3600000).toISOString();
  type StoredSnapshot=Snapshot & {owners:Record<string,AppRole>};
  const seed:StoredSnapshot={server_time:baseTime(),revision:1,owners:caseId==="release"?{"11111111-0000-0000-0000-000000000001":"instructor"}:{},
    buildings:[{id:building,campus_name:"Fixture campus",code:"TEST",name:"Fixture building",active:true,created_at:baseTime(),inventory_version:0}],
    rooms:[{id:room,building_id:building,code:"FIX-101",name:"Fixture room",floor:1,capacity:30,active:true,created_at:baseTime(),inventory_version:0}],
    conditions:[{room_id:room,state:"unknown",observed_at:null,restriction_reason:null,version:0,updated_at:baseTime()}],
    reservations:caseId==="release"?[{id:"11111111-0000-0000-0000-000000000001",room_id:room,starts_at:start(),ends_at:end(),status:"approved",updated_at:baseTime(),release_requested_at:null,released_at:null,course:"Fixture class",purpose:"Fixture active booking"}]:[],
    tasks:[],busy:[],inventory_history:[],academic_instructors:[{id:instructorId,display_name:"Fixture instructor",email:"instructor@example.invalid"}]};
  if(caseId==="empty"){seed.rooms=[];seed.conditions=[];seed.buildings=[];}
  if(caseId==="academic-active"){
    const id="11111111-0000-0000-0000-000000000008";
    seed.reservations.push({id,room_id:room,starts_at:start(),ends_at:end(),status:"approved",updated_at:baseTime(),release_requested_at:null,released_at:null,course:"Active fixture class",purpose:"Scheduled academic class",academic_series_id:"30000000-0000-4000-8000-000000000001",academic_occurrence_no:1,academic_section:"TEST-2",academic_instructor_id:instructorId,academic_confirmed_at:null});
    seed.owners[id]="instructor";
  }
  if(caseId==="map"){
    Object.assign(seed.buildings[0],{campus_name:"San Bartolome Campus",map_x:null,map_y:null,map_reference:null,map_verified_at:null});
    seed.rooms.push({...seed.rooms[0],id:"aaaaaaaa-0000-0000-0000-000000000002",code:"FIX-201",name:"Second floor fixture",floor:2});
    seed.conditions.push({...seed.conditions[0],room_id:"aaaaaaaa-0000-0000-0000-000000000002"});
  }
  const read=():StoredSnapshot=>{const stored=localStorage.getItem(key);return stored?JSON.parse(stored):structuredClone(seed)};
  const write=(s:StoredSnapshot)=>{s.revision++;localStorage.setItem(key,JSON.stringify(s));for(const fn of listeners)fn();};
  const listeners=new Set<()=>void>();
  const scope=(stored:StoredSnapshot):Snapshot=>{
    const {owners,...s}=stored;
    s.server_time=baseTime();
    s.tasks=(role==="security"||role==="admin")?s.reservations.map(r=>({id:"task-"+r.id,room_id:r.room_id,starts_at:r.starts_at,ends_at:r.ends_at,status:r.status,updated_at:r.updated_at,release_requested_at:r.release_requested_at,released_at:r.released_at})):[];
    s.busy=s.reservations.filter(r=>r.status==="approved").map(r=>({room_id:r.room_id,starts_at:r.starts_at,ends_at:r.ends_at}));
    if(role!=="admin"){
      s.buildings=s.buildings.filter(b=>b.active);
      s.rooms=s.rooms.filter(r=>r.active&&s.buildings.some(b=>b.id===r.building_id));
      s.conditions=s.conditions.filter(c=>s.rooms.some(r=>r.id===c.room_id));
      s.inventory_history=[];
      s.academic_instructors=[];
    }
    if(role==="security")s.reservations=[];
    else if(role!=="admin")s.reservations=s.reservations.filter(r=>owners[r.id]===role);
    return s;
  };
  return {
    async snapshot(){if(caseId==="denied")error("42501","OPERATIONS_FORBIDDEN");return scope(read());},
    subscribe(invalidate,connected){
      const onStorage=(e:StorageEvent)=>{if(e.key===key)invalidate();};
      listeners.add(invalidate);window.addEventListener("storage",onStorage);
      connected(true);
      return()=>{listeners.delete(invalidate);window.removeEventListener("storage",onStorage);};
    },
    async execute(c){
      const s=read();
      const stamp=baseTime();
      const owner=role==="student"||role==="instructor";
      if(c.kind==="submit"){
        if(!owner)error("42501","OPERATIONS_FORBIDDEN");
        const existing=s.reservations.find(r=>r.id===c.input.p_request_key);
        if(existing)return;
        s.owners[c.input.p_request_key]=role;
        if(s.conditions.find(x=>x.room_id===c.input.p_room_id)?.state==="restricted")error("23514","ROOM_RESTRICTED");
        s.reservations.push({id:c.input.p_request_key,room_id:c.input.p_room_id,starts_at:c.input.p_starts_at,ends_at:c.input.p_ends_at,status:"pending",updated_at:stamp,release_requested_at:null,released_at:null,course:c.input.p_course,purpose:c.input.p_purpose});
      }else if(c.kind==="publish-academic"){
        if(role!=="admin")error("42501","OPERATIONS_FORBIDDEN");
        const input=c.input;
        if(s.reservations.some(r=>r.academic_series_id===input.p_series_id))return;
        if(input.p_instructor_id!==instructorId)error("23514","INSTRUCTOR_UNAVAILABLE");
        for(let i=0;i<input.p_weeks;i++){
          const a=new Date(Date.parse(input.p_starts_at)+i*604800000).toISOString(),b=new Date(Date.parse(input.p_ends_at)+i*604800000).toISOString();
          if(s.reservations.some(r=>r.status==="approved"&&r.room_id===input.p_room_id&&overlaps(a,b,r.starts_at,r.ends_at)))error("23P01","RESERVATION_CONFLICT");
          if(s.reservations.some(r=>r.status==="approved"&&r.academic_instructor_id===input.p_instructor_id&&overlaps(a,b,r.starts_at,r.ends_at)))error("23P01","INSTRUCTOR_SCHEDULE_CONFLICT");
          const id=crypto.randomUUID();
          s.reservations.push({id,room_id:input.p_room_id,starts_at:a,ends_at:b,status:"approved",updated_at:stamp,release_requested_at:null,released_at:null,course:input.p_course,purpose:"Scheduled academic class",academic_series_id:input.p_series_id,academic_occurrence_no:i+1,academic_section:input.p_section,academic_instructor_id:instructorId,academic_confirmed_at:null});
          s.owners[id]="instructor";
        }
      }else if(c.kind==="condition"){
        if((role!=="security"||c.action==="clear")&&(role!=="admin"||c.action!=="clear"))error("42501","OPERATIONS_FORBIDDEN");
        const item=s.conditions.find(x=>x.room_id===c.roomId);
        if(!item||item.version!==c.version)error("40001","STALE_ROOM");
        item!.state=c.action==="flag"?"restricted":c.action==="clear"?"unknown":c.action;
        item!.restriction_reason=c.action==="flag"?c.reason??null:null;item!.observed_at=c.action==="clear"?null:stamp;item!.version++;item!.updated_at=stamp;
        if(c.action==="flag"||c.action==="clear")s.inventory_history!.unshift({id:crypto.randomUUID(),room_id:c.roomId,building_id:s.rooms.find(r=>r.id===c.roomId)?.building_id??null,action:c.action,reason:c.reason??null,occurred_at:stamp});
      }else if(c.kind==="building"||c.kind==="room"){
        if(role!=="admin")error("42501","OPERATIONS_FORBIDDEN");
        const id=crypto.randomUUID();
        if(c.kind==="building")s.buildings.push({...c.input,id,active:true,created_at:stamp,inventory_version:0});
        else {s.rooms.push({...c.input,id,active:true,created_at:stamp,inventory_version:0});s.conditions.push({room_id:id,state:"unknown",version:0,observed_at:null,restriction_reason:null,updated_at:stamp});}
      }else if(c.kind==="map-position"){
        if(role!=="admin")error("42501","OPERATIONS_FORBIDDEN");
        const b=s.buildings.find(x=>x.id===c.id);
        if(!b||b.inventory_version!==c.version)error("40001","STALE_INVENTORY");
        if(c.x!==null&&(!c.verified||!isReferenceCampus(b!.campus_name)))error("23514","INVALID_MAP_POSITION");
        Object.assign(b!,{map_x:c.x,map_y:c.y,map_reference:c.x===null?null:CAMPUS_MAP_REFERENCE,map_verified_at:c.x===null?null:stamp,inventory_version:c.version+1});
        s.inventory_history!.unshift({id:crypto.randomUUID(),room_id:null,building_id:c.id,action:c.x===null?"building_map_clear":"building_map_pin",reason:null,occurred_at:stamp});
      }else if(c.kind==="edit-building"||c.kind==="edit-room"){
        if(role!=="admin")error("42501","OPERATIONS_FORBIDDEN");
        if(c.kind==="edit-building"){
          const b=s.buildings.find(x=>x.id===c.id);
          if(!b||b.inventory_version!==c.version)error("40001","STALE_INVENTORY");
          Object.assign(b!,c.input,{inventory_version:c.version+1});
          if(!isReferenceCampus(b!.campus_name))Object.assign(b!,{map_x:null,map_y:null,map_reference:null,map_verified_at:null});
          s.inventory_history!.unshift({id:crypto.randomUUID(),room_id:null,building_id:c.id,action:"building_edit",reason:null,occurred_at:stamp});
        }else{
          const r=s.rooms.find(x=>x.id===c.id);
          if(!r||r.inventory_version!==c.version)error("40001","STALE_INVENTORY");
          if(inventoryBlockReason(s,r!,Date.now()))error("23514","ROOM_HAS_RESERVATIONS");
          const action=r!.active&&!c.input.active?"room_deactivate":!r!.active&&c.input.active?"room_reactivate":"room_edit";
          Object.assign(r!,c.input,{inventory_version:c.version+1});
          const condition=s.conditions.find(x=>x.room_id===c.id)!;
          if(condition.state!=="restricted"){condition.state="unknown";condition.observed_at=null;condition.restriction_reason=null;}
          condition.version++;condition.updated_at=stamp;
          s.inventory_history!.unshift({id:crypto.randomUUID(),room_id:c.id,building_id:r!.building_id,action,reason:null,occurred_at:stamp});
        }
      }else{
        const r=s.reservations.find(x=>c.kind==="confirm"?"task-"+x.id===c.id:x.id===c.id);
        if(r&&owner&&s.owners[r.id]!==role)error("42501","OPERATIONS_FORBIDDEN");
        if(!r||r.updated_at!==c.version)error("40001","STALE_RESERVATION");
        if(c.kind==="decide"){
          if(role!=="admin"&&(!owner||c.status!=="cancelled"))error("42501","OPERATIONS_FORBIDDEN");
          const snapshot=scope(structuredClone(s));
          if(c.status==="approved"&&roomConflict(snapshot,r!.room_id,r!.starts_at,r!.ends_at))error("23P01","RESERVATION_CONFLICT");
          r!.status=c.status;
        }else if(c.kind==="confirm-academic"){
          if(role!=="instructor"||s.owners[r!.id]!=="instructor")error("42501","OPERATIONS_FORBIDDEN");
          r!.academic_confirmed_at=stamp;
        }else if(c.kind==="propose"){
          if(!owner)error("42501","OPERATIONS_FORBIDDEN");
          r!.release_requested_at=stamp;
        }else{
          if(role!=="security")error("42501","OPERATIONS_FORBIDDEN");
          const item=s.conditions.find(x=>x.room_id===r!.room_id);
          if(!item||item.version!==c.roomVersion)error("40001","STALE_ROOM");
          r!.status="cancelled";r!.released_at=stamp;item!.state="vacant";item!.observed_at=stamp;item!.version++;item!.updated_at=stamp;
        }
        r!.updated_at=stamp;
      }
      write(s);
    },
  };
}
