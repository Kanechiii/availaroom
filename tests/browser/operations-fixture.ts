// Browser-test-only deterministic gateway. No network, credentials or hosted data.
import type { AppRole } from "../../src/auth/types";
import type { OperationsGateway, Snapshot } from "../../src/operations/model";
import { roomConflict } from "../../src/operations/model";
const building="aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const room="aaaaaaaa-0000-0000-0000-000000000001";
const baseTime=()=>new Date().toISOString();
const error=(code:string,message:string):never=>{throw {code,message}};
export function createFixtureOperations(role:AppRole,caseId:string):OperationsGateway{
  const key="availaroom-test-operations-"+caseId;
  const start=()=>new Date(Date.now()-60_000).toISOString();
  const end=()=>new Date(Date.now()+3600000).toISOString();
  type StoredSnapshot=Snapshot & {owners:Record<string,AppRole>};
  const seed:StoredSnapshot={server_time:baseTime(),revision:1,owners:caseId==="release"?{"11111111-0000-0000-0000-000000000001":"instructor"}:{},
    buildings:[{id:building,campus_name:"Fixture campus",code:"TEST",name:"Fixture building",active:true,created_at:baseTime()}],
    rooms:[{id:room,building_id:building,code:"FIX-101",name:"Fixture room",floor:1,capacity:30,active:true,created_at:baseTime()}],
    conditions:[{room_id:room,state:"unknown",observed_at:null,restriction_reason:null,version:0,updated_at:baseTime()}],
    reservations:caseId==="release"?[{id:"11111111-0000-0000-0000-000000000001",room_id:room,starts_at:start(),ends_at:end(),status:"approved",updated_at:baseTime(),release_requested_at:null,released_at:null,course:"Fixture class",purpose:"Fixture active booking"}]:[],
    tasks:[],busy:[]};
  if(caseId==="empty"){seed.rooms=[];seed.conditions=[];seed.buildings=[];}
  const read=():StoredSnapshot=>{const stored=localStorage.getItem(key);return stored?JSON.parse(stored):structuredClone(seed)};
  const write=(s:StoredSnapshot)=>{s.revision++;localStorage.setItem(key,JSON.stringify(s));for(const fn of listeners)fn();};
  const listeners=new Set<()=>void>();
  const scope=(stored:StoredSnapshot):Snapshot=>{
    const {owners,...s}=stored;
    s.server_time=baseTime();
    s.tasks=(role==="security"||role==="admin")?s.reservations.map(({course,purpose,...t})=>({...t,id:"task-"+t.id})):[];
    s.busy=s.reservations.filter(r=>r.status==="approved").map(r=>({room_id:r.room_id,starts_at:r.starts_at,ends_at:r.ends_at}));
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
      }else if(c.kind==="condition"){
        if((role!=="security"||c.action==="clear")&&(role!=="admin"||c.action!=="clear"))error("42501","OPERATIONS_FORBIDDEN");
        const item=s.conditions.find(x=>x.room_id===c.roomId);
        if(!item||item.version!==c.version)error("40001","STALE_ROOM");
        item!.state=c.action==="flag"?"restricted":c.action==="clear"?"unknown":c.action;
        item!.restriction_reason=c.action==="flag"?c.reason??null:null;item!.observed_at=c.action==="clear"?null:stamp;item!.version++;item!.updated_at=stamp;
      }else if(c.kind==="building"||c.kind==="room"){
        if(role!=="admin")error("42501","OPERATIONS_FORBIDDEN");
        const id=crypto.randomUUID();
        if(c.kind==="building")s.buildings.push({...c.input,id,active:true,created_at:stamp});
        else {s.rooms.push({...c.input,id,active:true,created_at:stamp});s.conditions.push({room_id:id,state:"unknown",version:0,observed_at:null,restriction_reason:null,updated_at:stamp});}
      }else{
        const r=s.reservations.find(x=>c.kind==="confirm"?"task-"+x.id===c.id:x.id===c.id);
        if(r&&owner&&s.owners[r.id]!==role)error("42501","OPERATIONS_FORBIDDEN");
        if(!r||r.updated_at!==c.version)error("40001","STALE_RESERVATION");
        if(c.kind==="decide"){
          if(role!=="admin"&&(!owner||c.status!=="cancelled"))error("42501","OPERATIONS_FORBIDDEN");
          const snapshot=scope(structuredClone(s));
          if(c.status==="approved"&&roomConflict(snapshot,r!.room_id,r!.starts_at,r!.ends_at))error("23P01","RESERVATION_CONFLICT");
          r!.status=c.status;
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
