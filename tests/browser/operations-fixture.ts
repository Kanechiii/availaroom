// Browser-test-only deterministic gateway. No network, credentials or hosted data.
import type { AppRole } from "../../src/auth/types";
import type { OperationsGateway, Snapshot, NotificationRecord, NoticeAudience } from "../../src/operations/model";
import {campusDate,dayNumber,type AdminReport,type Activity} from "../../src/operations/reports";
import { CAMPUS_MAP_REFERENCE, isReferenceCampus, overlaps, roomConflict } from "../../src/operations/model";
import { inventoryBlockReason } from "../../src/operations/inventory";
import { courseLabel,departments } from "../../src/operations/subjects";
import classes from "../../reference/fictional-classes.json";
import campusReference from "../../reference/campus-reference.json";
import { relocationEligible,relocationDestinationIssue,relocationVerificationIssue } from "../../src/operations/relocation";
const building="aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const room="aaaaaaaa-0000-0000-0000-000000000001";
const baseTime=()=>new Date().toISOString();
const instructorId="22222222-2222-2222-2222-222222222222";
const error=(code:string,message:string):never=>{throw {code,message}};
export function createFixtureOperations(role:AppRole,caseId:string):OperationsGateway{
  const key="availaroom-test-operations-"+caseId+(caseId==="ui-refinement"?"-v5":"");
  const start=()=>new Date(Date.now()-60_000).toISOString();
  const end=()=>new Date(Date.now()+3600000).toISOString();
  type FixtureNotice=NotificationRecord & {actor?:AppRole;audience:NoticeAudience|"staff";withdrawn_at:string|null};
  type StoredSnapshot=Snapshot & {owners:Record<string,AppRole>;noticeRecords:FixtureNotice[];receipts:Partial<Record<AppRole,Record<string,string>>>};
  const seed:StoredSnapshot={server_time:baseTime(),revision:1,noticeRecords:[],receipts:{},owners:caseId==="release"?{"11111111-0000-0000-0000-000000000001":"instructor"}:{},
    buildings:[{id:building,campus_name:"Fixture campus",code:"TEST",name:"Fixture building",active:true,created_at:baseTime(),inventory_version:0}],
    rooms:[{id:room,building_id:building,code:"FIX-101",name:"Fixture room",floor:1,capacity:30,active:true,created_at:baseTime(),inventory_version:0}],
    conditions:[{room_id:room,state:"unknown",observed_at:null,restriction_reason:null,version:0,updated_at:baseTime()}],
    reservations:caseId==="release"?[{id:"11111111-0000-0000-0000-000000000001",room_id:room,starts_at:start(),ends_at:end(),status:"approved",updated_at:baseTime(),release_requested_at:null,released_at:null,course:"Fixture class",purpose:"Fixture active booking"}]:[],
    tasks:[],busy:[],inventory_history:[],relocations:[],academic_instructors:[{id:instructorId,display_name:"Fixture instructor",email:"instructor@example.invalid"}]};
  if(caseId==="reports"){
    seed.buildings.push({...seed.buildings[0],id:"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",code:"EMPTY",name:"Empty fixture building"});
    const t=Date.parse(campusDate(Date.now()-86400000)+"T08:00:00+08:00");
    const id="11111111-0000-0000-0000-000000000020";
    seed.reservations.push({id,room_id:room,starts_at:new Date(t).toISOString(),ends_at:new Date(t+7200000).toISOString(),status:"approved",updated_at:baseTime(),release_requested_at:null,released_at:null,course:"Private fixture subject",purpose:"Private fixture report booking"});
    seed.owners[id]="student";
  }
  if(caseId==="empty"){seed.rooms=[];seed.conditions=[];seed.buildings=[];}
  if(caseId==="directory-large"){
    for(let i=1;i<=13;i++){
      const id="aaaaaaaa-0000-0000-0001-"+String(i).padStart(12,"0");
      seed.rooms.push({...seed.rooms[0],id,code:"LAB "+(200+i),name:"Laboratory",floor:2,capacity:null});
      seed.conditions.push({...seed.conditions[0],room_id:id});
    }
  }
  if(caseId==="academic-active"){
    const id="11111111-0000-0000-0000-000000000008";
    seed.reservations.push({id,room_id:room,starts_at:start(),ends_at:end(),status:"approved",updated_at:baseTime(),release_requested_at:null,released_at:null,course:"Active fixture class",purpose:"Scheduled academic class",academic_series_id:"30000000-0000-4000-8000-000000000001",academic_occurrence_no:1,academic_section:"TEST-2",academic_instructor_id:instructorId,academic_confirmed_at:null});
    seed.owners[id]="instructor";
  }
  if(caseId==="relocation"||caseId==="relocation-active"){
    const id="11111111-0000-0000-0000-000000000010",dest="aaaaaaaa-0000-0000-0000-000000000002",active=caseId==="relocation-active";
    seed.rooms.push({...seed.rooms[0],id:dest,code:"FIX-102",name:"Replacement fixture room",capacity:40});
    seed.conditions.push({...seed.conditions[0],room_id:dest});
    Object.assign(seed.conditions[0],{state:"restricted",restriction_reason:"Water leak",observed_at:baseTime(),version:1});
    seed.reservations.push({id,room_id:room,starts_at:active?start():new Date(Date.now()+86400000).toISOString(),ends_at:active?end():new Date(Date.now()+90000000).toISOString(),status:"approved",updated_at:baseTime(),release_requested_at:null,released_at:null,course:"Private affected booking",purpose:"Fixture relocation",...(active?{academic_series_id:"30000000-0000-4000-8000-000000000008",academic_occurrence_no:1,academic_section:"TEST-3",academic_instructor_id:instructorId,academic_confirmed_at:null}:{})});
    seed.owners[id]=active?"instructor":"student";
  }
  if(caseId==="map"){
    Object.assign(seed.buildings[0],{campus_name:"San Bartolome Campus",map_x:null,map_y:null,map_reference:null,map_verified_at:null});
    seed.rooms.push({...seed.rooms[0],id:"aaaaaaaa-0000-0000-0000-000000000002",code:"FIX-201",name:"Second floor fixture",floor:2});
    seed.conditions.push({...seed.conditions[0],room_id:"aaaaaaaa-0000-0000-0000-000000000002"});
  }
  if(caseId==="map-reference" || caseId==="ui-refinement"){
    // Public physical anchors only; private room and operational records are
    // not copied. Each building gets one isolated fictional room.
    const exampleRoom=seed.rooms[0],exampleCondition=seed.conditions[0];
    seed.buildings=campusReference.buildings.map((b,i)=>({
      id:"bbbbbbbb-0000-4000-8000-"+String(i+1).padStart(12,"0"),
      campus_name:campusReference.campus,code:b.code,name:b.name,active:true,
      created_at:baseTime(),inventory_version:0,map_x:b.pin.x,map_y:b.pin.y,
      map_reference:CAMPUS_MAP_REFERENCE,map_verified_at:baseTime(),
    }));
    seed.rooms=seed.buildings.map((b,i)=>({...exampleRoom,
      id:"cccccccc-0000-4000-8000-"+String(i+1).padStart(12,"0"),
      building_id:b.id,code:b.code+"-CHECK",name:"Fixture room for "+b.code,floor:1,
    }));
    seed.conditions=seed.rooms.map(r=>({...exampleCondition,room_id:r.id}));
  }
  if (caseId === "ui-refinement") {
    const sample = seed.rooms[0];
    seed.rooms = campusReference.buildings.flatMap((b, i) =>
      b.rooms.map((r, j) => ({...sample, code:r.code,name:r.name,floor:r.floor,capacity:r.referenceCapacity,
        id:"cccccccc-0000-4000-8000-"+String((i+1)*1000+j).padStart(12,"0"), building_id:seed.buildings[i].id})));
    const names: Record<string,string> = {
      IL301A:"Multimedia Lecture Hall", IL302A:"Programming Lab", IL303A:"Seminar Room",
      IL304A:"Learning Studio", IL305A:"Network Systems Lab", IL306A:"Collaboration Room",
      IL401A:"Software Design Studio", "IC 102":"Training Room", "IC 103":"Digital Skills Lab",
      "ADM 201":"Conference Room", "ADM 202":"Meeting Room", "ADM 203":"Planning Studio",
    };
    for (const room of seed.rooms) room.name=names[room.code]??room.name;
    const lab=seed.rooms.find(room=>room.code==="LAB 101")!;
    seed.rooms.push({...lab,id:"cccccccc-0000-4000-8000-000000003999",code:"OFF 105",name:"Faculty Office",capacity:12});
    seed.conditions = seed.rooms.map(r => ({...seed.conditions[0], room_id:r.id}));
    // Each meeting uses the next matching day in Philippine time.
    const midnight = Date.parse(campusDate(Date.now())+"T00:00:00+08:00");
    const weekday = new Date(midnight+8*3600000).getUTCDay();
    const days = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
    const primary = classes.find(item=>item.code==="PF101")!.professor;
    seed.academic_instructors = [...new Set(classes.map(c=>c.professor))].map(name=>({
      id:name===primary ? instructorId : crypto.randomUUID(), display_name:name,
      email:name.split(" ").pop()!.toLowerCase()+"@example.invalid",
    }));
    for (const item of classes) {
      const teacher = seed.academic_instructors.find(i=>i.display_name===item.professor)!.id;
      const day = campusDate(midnight+((days.indexOf(item.day)-weekday+7)%7)*86400000);
      const course = courseLabel(item.code,departments[0]);
      for (const {start,end,room} of item.meetings) {
        const assignedRoom = seed.rooms.find(r=>r.code===room)!;
        const id = crypto.randomUUID();
        const time = (value:string)=>Date.parse(day+"T"+value+":00+08:00");
        const offset = time(end)<=Date.now() ? 7*86400000 : 0;
        const ends_at = new Date(time(end)+offset).toISOString();
        seed.reservations.push({id,room_id:assignedRoom.id,starts_at:new Date(time(start)+offset).toISOString(),
          ends_at,status:"approved",updated_at:baseTime(),release_requested_at:null,released_at:null,course,
          purpose:"Scheduled academic class",academic_series_id:crypto.randomUUID(),academic_occurrence_no:1,
          academic_section:item.section,academic_instructor_id:teacher,academic_confirmed_at:null});
        seed.owners[id]="instructor";
        if(teacher===instructorId)seed.noticeRecords.push({id:crypto.randomUUID(),audience:"instructor",
          kind:"academic",title:"Class scheduled",body:course+" · "+item.section+" · "+room,
          room_id:assignedRoom.id,important:false,created_at:baseTime(),expires_at:ends_at,
          read_at:null,withdrawn_at:null});
      }
    }
    const bookedRoom = seed.rooms.find(r => r.code === "IL301A")!;
    const bookingId = "11111111-0000-4000-8000-000000000009";
    seed.reservations.push({id:bookingId,room_id:bookedRoom.id,starts_at:start(),ends_at:end(),status:"approved",
      updated_at:baseTime(),release_requested_at:null,released_at:null,course:"",purpose:"Study group"});
    seed.owners[bookingId]="student";
    for (const code of ["IL303A","LAB 101"]) {
      const occupied=seed.rooms.find(r=>r.code===code)!;
      const check=seed.conditions.find(c=>c.room_id===occupied.id)!;
      check.state="occupied";
      check.observed_at=baseTime();
    }
    // One upcoming booking and one request that can be approved from another tab.
    for (const [code,status,course] of [["LAB 102","approved","Computer networks"],["LAB 103","pending","Chemistry workshop"]] as const) {
      const id=crypto.randomUUID();
      seed.reservations.push({id,room_id:seed.rooms.find(r=>r.code===code)!.id,
        starts_at:new Date(Date.now()+30*60_000).toISOString(),ends_at:new Date(Date.now()+90*60_000).toISOString(),
        status,course,purpose:"Laboratory exercises",updated_at:baseTime(),release_requested_at:null,released_at:null});
      seed.owners[id]="student";
    }
    // Share the same IDs and time windows before any role makes its first edit.
    if (!localStorage.getItem(key)) localStorage.setItem(key,JSON.stringify(seed));
  }
  const read=():StoredSnapshot=>{const stored=localStorage.getItem(key);return stored?JSON.parse(stored):structuredClone(seed)};
  const write=(s:StoredSnapshot)=>{s.revision++;localStorage.setItem(key,JSON.stringify(s));for(const fn of listeners)fn();};
  const listeners=new Set<()=>void>();
  // The instructor tab represents only the primary instructor in the catalog.
  const owns=(s:StoredSnapshot,r:Snapshot["reservations"][number])=>
    s.owners[r.id]===role&&(!r.academic_instructor_id||r.academic_instructor_id===instructorId);
  const scope=(stored:StoredSnapshot):Snapshot=>{
    const {owners,noticeRecords,receipts,...s}=stored;
    s.notifications=(noticeRecords??[]).filter(n=>n.actor!==role&&!n.withdrawn_at&&Date.parse(n.expires_at)>Date.now()&&(n.audience==="all"||n.audience===role||n.audience==="staff"&&(role==="admin"||role==="security"))).map(({actor:_actor,audience:_a,withdrawn_at:_w,...n})=>({...n,read_at:receipts?.[role]?.[n.id]??null})).sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at)).slice(0,100);
    s.announcements=role==="admin"?(noticeRecords??[]).filter(n=>n.kind==="announcement").sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at)||a.id.localeCompare(b.id)).slice(0,100).map(n=>({id:n.id,title:n.title,body:n.body,audience:n.audience as NoticeAudience,important:n.important,created_at:n.created_at,expires_at:n.expires_at,withdrawn_at:n.withdrawn_at})):[];
    s.server_time=baseTime();
    s.tasks=(role==="security"||role==="admin")?s.reservations.map(r=>({id:"task-"+r.id,room_id:r.room_id,starts_at:r.starts_at,ends_at:r.ends_at,status:r.status,updated_at:r.updated_at,release_requested_at:r.release_requested_at,released_at:r.released_at})):[];
    s.busy=s.reservations.filter(r=>r.status==="approved").map(r=>({room_id:r.room_id,starts_at:r.room_assigned_from??r.starts_at,ends_at:r.ends_at}));
    s.relocations=s.relocations?.filter(x=>role==="admin"||role==="security"||(x.reservation_id!==null&&s.reservations.some(r=>r.id===x.reservation_id&&owns(stored,r)))).map(x=>({...x,reservation_id:role==="security"?null:x.reservation_id}));
    if(role!=="admin"){
      s.buildings=s.buildings.filter(b=>b.active);
      s.rooms=s.rooms.filter(r=>r.active&&s.buildings.some(b=>b.id===r.building_id));
      s.conditions=s.conditions.filter(c=>s.rooms.some(r=>r.id===c.room_id));
      s.inventory_history=[];
      s.academic_instructors=[];
    }
    if(role==="security")s.reservations=[];
    else if(role!=="admin")s.reservations=s.reservations.filter(r=>owns(stored,r));
    return s;
  };
  return {
    async snapshot(){if(caseId==="loading")await new Promise(resolve=>setTimeout(resolve,3500));if(caseId==="denied")error("42501","OPERATIONS_FORBIDDEN");return scope(read());},
    subscribe(invalidate,connected){
      const onStorage=(e:StorageEvent)=>{if(e.key===key)invalidate();};
      listeners.add(invalidate);window.addEventListener("storage",onStorage);
      connected(true);
      return()=>{listeners.delete(invalidate);window.removeEventListener("storage",onStorage);};
    },
    async report(input){
      if(role!=="admin")error("42501","OPERATIONS_FORBIDDEN");
      // Delay only the isolated browser report fixture to exercise real loading UI.
      await new Promise(resolve=>setTimeout(resolve,1000));
      const s=read(),day=campusDate(Date.now()-86400000),included=input.p_start<=day&&input.p_end>=day&&(!input.p_building_id||input.p_building_id===building)&&caseId==="reports";
      const empty=():Activity=>({requests:0,classes:0,flags:0,clearances:0,releases:0,relocations:0,allocated_seconds:0});
      const totals={...empty(),requests:included?1:0,allocated_seconds:included?7200:0};
      const result:AdminReport={generated_at:baseTime(),revision:s.revision,start:input.p_start,end:input.p_end,building_id:input.p_building_id,
        totals,cohort:{pending:0,approved:included?1:0,rejected:0,cancelled:0},conditions:{active_rooms:input.p_building_id&&input.p_building_id!==building?0:1,inactive_rooms:0,restricted:0,verified_vacant:0,verified_occupied:0,unverified:input.p_building_id&&input.p_building_id!==building?0:1},
        daily:Array.from({length:dayNumber(input.p_end)-dayNumber(input.p_start)+1},(_,i)=>{const d=new Date((dayNumber(input.p_start)+i)*86400000).toISOString().slice(0,10);return {day:d,...(d===day?totals:empty())};}),
        ranked_room_count:included?1:0,rooms:included?[{room_id:room,code:"FIX-101",name:"Fixture room",building_name:"Fixture building",campus_name:"Fixture campus",allocated_seconds:7200}]:[]};
      return result;
    },
    async execute(c){
      if(caseId==="write-failure"&&c.kind==="submit")throw new Error("Private fixture gateway detail");
      if(caseId==="inventory-write-failure"&&c.kind==="edit-room")error("23505","INVENTORY_CODE_CONFLICT");
      const s=read();
      const stamp=baseTime();
      const owner=role==="student"||role==="instructor";
      const addNotice=(audience:FixtureNotice["audience"],kind:NotificationRecord["kind"],title:string,roomId:string|null,body:string,important=false)=>{
        s.noticeRecords.push({actor:role,id:crypto.randomUUID(),audience,kind,title,body,room_id:roomId,important,created_at:stamp,expires_at:new Date(Date.now()+30*86400000).toISOString(),read_at:null,withdrawn_at:null});
      };
      const relocationNotice=(bookingId:string|null,destination:string,title:string)=>{
        const record=s.reservations.find(r=>r.id===bookingId);
        const body="Review the room assignment and relocation status.";
        addNotice("staff","relocation",title,destination,body,true);
        if(record&&(!record.academic_instructor_id||record.academic_instructor_id===instructorId))addNotice(s.owners[record.id],"relocation",title,destination,body,true);
      };
      if(c.kind==="read-notifications"){
        const visible=scope(structuredClone(s)).notifications??[];
        if(!c.ids.length||c.ids.some(id=>!visible.some(n=>n.id===id)))error("23514","NOTIFICATION_UNAVAILABLE");
        const receipts=s.receipts[role]??={};for(const id of c.ids)receipts[id]??=stamp;
      }else if(c.kind==="publish-announcement"){
        if(role!=="admin")error("42501","OPERATIONS_FORBIDDEN");
        const i=c.input;if(s.noticeRecords.some(n=>n.id===i.p_id))return;
        s.noticeRecords.push({actor:role,id:i.p_id,kind:"announcement",audience:i.p_audience,title:i.p_title,body:i.p_body,room_id:null,important:i.p_important,created_at:stamp,expires_at:new Date(Date.now()+i.p_days*86400000).toISOString(),read_at:null,withdrawn_at:null});
      }else if(c.kind==="withdraw-announcement"){
        if(role!=="admin")error("42501","OPERATIONS_FORBIDDEN");
        const n=s.noticeRecords.find(n=>n.id===c.id&&n.kind==="announcement");
        if(!n)error("23514","NOTIFICATION_UNAVAILABLE");n!.withdrawn_at??=stamp;
      }else if(c.kind==="submit"){
        if(!owner)error("42501","OPERATIONS_FORBIDDEN");
        const existing=s.reservations.find(r=>r.id===c.input.p_request_key);
        if(existing)return;
        s.owners[c.input.p_request_key]=role;
        if(s.conditions.find(x=>x.room_id===c.input.p_room_id)?.state==="restricted")error("23514","ROOM_RESTRICTED");
        s.reservations.push({id:c.input.p_request_key,room_id:c.input.p_room_id,starts_at:c.input.p_starts_at,ends_at:c.input.p_ends_at,status:"pending",updated_at:stamp,release_requested_at:null,released_at:null,course:c.input.p_course,purpose:c.input.p_purpose});
        addNotice("admin","reservation","Reservation requested",c.input.p_room_id,"A room request was submitted for administrator review.");
      }else if(c.kind==="propose-relocation"){
        if(role!=="admin")error("42501","OPERATIONS_FORBIDDEN");
        const i=c.input,r=s.reservations.find(r=>r.id===i.p_reservation_id);
        if(s.relocations!.some(x=>x.id===i.p_proposal_id))return;
        const snap=scope(structuredClone(s));
        if(!r||r.updated_at!==i.p_expected_updated_at||!i.p_verified||!relocationEligible(snap,r,Date.now()))error("23514","RELOCATION_NOT_ELIGIBLE");
        if(relocationDestinationIssue(snap,r!.room_id,i.p_destination_room_id,r!.starts_at,r!.ends_at,Date.now()))error("23514","RELOCATION_DESTINATION_UNSUITABLE");
        s.relocations!.unshift({id:i.p_proposal_id,reservation_id:r!.id,source_room_id:r!.room_id,destination_room_id:i.p_destination_room_id,restriction_reason:s.conditions.find(x=>x.room_id===r!.room_id)!.restriction_reason!,starts_at:r!.starts_at,ends_at:r!.ends_at,created_at:stamp,status:"pending",decided_at:null,current_booking:true});
        relocationNotice(r!.id,i.p_destination_room_id,"Relocation proposed");
      }else if(c.kind==="confirm-relocation"){
        if(role!=="security")error("42501","OPERATIONS_FORBIDDEN");
        const i=c.input,x=s.relocations!.find(x=>x.id===i.p_proposal_id);
        if(!x||x.status!=="pending"||!x.current_booking||!i.p_attested)error("23514","RELOCATION_NOT_ELIGIBLE");
        const source=s.conditions.find(d=>d.room_id===x!.source_room_id),dest=s.conditions.find(d=>d.room_id===x!.destination_room_id);
        if(source?.version!==i.p_source_version||dest?.version!==i.p_destination_version)error("PT409","STALE_ROOM");
        if(relocationVerificationIssue(scope(structuredClone(s)),x!,Date.now())||(Date.parse(x!.starts_at)<=Date.now()&&!i.p_active_source_cleared))error("23514","RELOCATION_ACTIVE_VERIFICATION_REQUIRED");
        const r=s.reservations.find(r=>r.id===x!.reservation_id)!;
        r.original_room_id=r.original_room_id??r.room_id;r.room_id=x!.destination_room_id;r.room_assigned_from=new Date(Math.max(Date.parse(r.starts_at),Date.parse(stamp))).toISOString();r.updated_at=stamp;
        relocationNotice(x!.reservation_id,x!.destination_room_id,"Relocation confirmed");
        x!.status="completed";x!.decided_at=stamp;x!.current_booking=false;
      }else if(c.kind==="withdraw-relocation"){
        if(role!=="admin")error("42501","OPERATIONS_FORBIDDEN");
        const x=s.relocations!.find(x=>x.id===c.id);
        if(!x||x.status!=="pending")error("23514","RELOCATION_NOT_ELIGIBLE");
        relocationNotice(x!.reservation_id,x!.destination_room_id,"Relocation withdrawn");
        x!.status="withdrawn";x!.decided_at=stamp;x!.current_booking=false;
      }else if(c.kind==="publish-academic"){
        if(role!=="admin")error("42501","OPERATIONS_FORBIDDEN");
        const input=c.input;
        if(s.reservations.some(r=>r.academic_series_id===input.p_series_id))return;
        if(!s.academic_instructors?.some(i=>i.id===input.p_instructor_id))error("23514","INSTRUCTOR_UNAVAILABLE");
        for(let i=0;i<input.p_weeks;i++){
          const a=new Date(Date.parse(input.p_starts_at)+i*604800000).toISOString(),b=new Date(Date.parse(input.p_ends_at)+i*604800000).toISOString();
          if(s.reservations.some(r=>r.status==="approved"&&r.room_id===input.p_room_id&&overlaps(a,b,r.starts_at,r.ends_at)))error("23P01","RESERVATION_CONFLICT");
          if(s.reservations.some(r=>r.status==="approved"&&r.academic_instructor_id===input.p_instructor_id&&overlaps(a,b,r.starts_at,r.ends_at)))error("23P01","INSTRUCTOR_SCHEDULE_CONFLICT");
          const id=crypto.randomUUID();
          s.reservations.push({id,room_id:input.p_room_id,starts_at:a,ends_at:b,status:"approved",updated_at:stamp,release_requested_at:null,released_at:null,course:input.p_course,purpose:"Scheduled academic class",academic_series_id:input.p_series_id,academic_occurrence_no:i+1,academic_section:input.p_section,academic_instructor_id:input.p_instructor_id,academic_confirmed_at:null});
          s.owners[id]="instructor";
        }
        if(input.p_instructor_id===instructorId)addNotice("instructor","academic","Class scheduled",input.p_room_id,input.p_course+" · "+input.p_section);
        addNotice("staff","academic","Class scheduled",input.p_room_id,"An academic class was scheduled.");
      }else if(c.kind==="condition"){
        if((role!=="security"||c.action==="clear")&&(role!=="admin"||c.action!=="clear"))error("42501","OPERATIONS_FORBIDDEN");
        const item=s.conditions.find(x=>x.room_id===c.roomId);
        if(!item||item.version!==c.version)error("PT409","STALE_ROOM");
        item!.state=c.action==="flag"?"restricted":c.action==="clear"?"unknown":c.action;
        item!.restriction_reason=c.action==="flag"?c.reason??null:null;item!.observed_at=c.action==="clear"?null:stamp;item!.version++;item!.updated_at=stamp;
        if(c.action==="flag"||c.action==="clear"){
          const title=c.action==="flag"?"Room safety restriction":"Restriction cleared";
          const recipients=new Set(s.reservations.filter(r=>r.room_id===c.roomId&&r.status==="approved"&&Date.parse(r.ends_at)>Date.now()&&(!r.academic_instructor_id||r.academic_instructor_id===instructorId)).map(r=>s.owners[r.id]));
          for(const audience of ["staff" as const,...recipients])addNotice(audience,"safety",title,c.roomId,"Check the room status before your visit.",c.action==="flag");
        }
        if(c.action==="flag"||c.action==="clear")s.inventory_history!.unshift({id:crypto.randomUUID(),room_id:c.roomId,building_id:s.rooms.find(r=>r.id===c.roomId)?.building_id??null,action:c.action,reason:c.reason??null,occurred_at:stamp});
      }else if(c.kind==="building"||c.kind==="room"){
        if(role!=="admin")error("42501","OPERATIONS_FORBIDDEN");
        const id=crypto.randomUUID();
        if(c.kind==="building")s.buildings.push({...c.input,id,active:true,created_at:stamp,inventory_version:0});
        else {s.rooms.push({...c.input,id,active:true,created_at:stamp,inventory_version:0});s.conditions.push({room_id:id,state:"unknown",version:0,observed_at:null,restriction_reason:null,updated_at:stamp});}
      }else if(c.kind==="map-position"){
        if(role!=="admin")error("42501","OPERATIONS_FORBIDDEN");
        const b=s.buildings.find(x=>x.id===c.id);
        if(!b||b.inventory_version!==c.version)error("PT409","STALE_INVENTORY");
        if(c.x!==null&&(!c.verified||!isReferenceCampus(b!.campus_name)))error("23514","INVALID_MAP_POSITION");
        Object.assign(b!,{map_x:c.x,map_y:c.y,map_reference:c.x===null?null:CAMPUS_MAP_REFERENCE,map_verified_at:c.x===null?null:stamp,inventory_version:c.version+1});
        s.inventory_history!.unshift({id:crypto.randomUUID(),room_id:null,building_id:c.id,action:c.x===null?"building_map_clear":"building_map_pin",reason:null,occurred_at:stamp});
      }else if(c.kind==="edit-building"||c.kind==="edit-room"){
        if(role!=="admin")error("42501","OPERATIONS_FORBIDDEN");
        if(c.kind==="edit-building"){
          const b=s.buildings.find(x=>x.id===c.id);
          if(!b||b.inventory_version!==c.version)error("PT409","STALE_INVENTORY");
          Object.assign(b!,c.input,{inventory_version:c.version+1});
          if(!isReferenceCampus(b!.campus_name))Object.assign(b!,{map_x:null,map_y:null,map_reference:null,map_verified_at:null});
          s.inventory_history!.unshift({id:crypto.randomUUID(),room_id:null,building_id:c.id,action:"building_edit",reason:null,occurred_at:stamp});
        }else{
          const r=s.rooms.find(x=>x.id===c.id);
          if(!r||r.inventory_version!==c.version)error("PT409","STALE_INVENTORY");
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
        if(r&&owner&&!owns(s,r))error("42501","OPERATIONS_FORBIDDEN");
        if(!r||r.updated_at!==c.version)error("PT409","STALE_RESERVATION");
        if(c.kind==="decide"){
          if(role!=="admin"&&(!owner||c.status!=="cancelled"))error("42501","OPERATIONS_FORBIDDEN");
          const snapshot=scope(structuredClone(s));
          if(c.status==="approved"&&roomConflict(snapshot,r!.room_id,r!.starts_at,r!.ends_at))error("23P01","RESERVATION_CONFLICT");
          r!.status=c.status;
          const title="Reservation "+c.status;
          if(!r!.academic_instructor_id||r!.academic_instructor_id===instructorId)addNotice(s.owners[r!.id],"reservation",title,r!.room_id,"A room request was "+c.status+".");
          addNotice(c.status==="approved"?"staff":"admin","reservation",title,r!.room_id,"A room request was "+c.status+".");
        }else if(c.kind==="confirm-academic"){
          if(role!=="instructor"||s.owners[r!.id]!=="instructor")error("42501","OPERATIONS_FORBIDDEN");
          r!.academic_confirmed_at=stamp;
          addNotice("admin","academic","Class confirmed",r!.room_id,r!.course+" · "+r!.academic_section);
        }else if(c.kind==="propose"){
          if(!owner)error("42501","OPERATIONS_FORBIDDEN");
          r!.release_requested_at=stamp;
          addNotice("staff","release","Release requested",r!.room_id,"A room is ready for a vacancy check.");
        }else{
          if(role!=="security")error("42501","OPERATIONS_FORBIDDEN");
          const item=s.conditions.find(x=>x.room_id===r!.room_id);
          if(!item||item.version!==c.roomVersion)error("PT409","STALE_ROOM");
          addNotice("staff","release","Room released",r!.room_id,"Security confirmed release.");
          if(!r!.academic_instructor_id||r!.academic_instructor_id===instructorId)addNotice(s.owners[r!.id],"release","Room released",r!.room_id,"Security confirmed the room is vacant.");
          r!.status="cancelled";r!.released_at=stamp;item!.state="vacant";item!.observed_at=stamp;item!.version++;item!.updated_at=stamp;
        }
        r!.updated_at=stamp;
      }
      write(s);
    },
  };
}
