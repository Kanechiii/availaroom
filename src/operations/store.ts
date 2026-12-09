import type { AppRole } from "../auth/types";
import { describeOperationsError, type OperationsFailure } from "./errors";
import { assertSnapshotScope, type Command, type OperationsGateway, type Snapshot } from "./model";

import {parseAdminReport,type ReportInput,type AdminReport} from "./reports";

export type SyncStatus="connecting"|"live"|"polling"|"offline"|"error";
export type OperationNotice={id:number;variant:"success"|"error";message:string};
export type OperationsState={snapshot:Snapshot|null;status:SyncStatus;receivedAt:number;busy:boolean;failure:OperationsFailure|null;notice:OperationNotice|null};
type Run={online:boolean;connected:boolean;dirty:boolean;flight:Promise<void>|null;invalidationTimer:ReturnType<typeof setTimeout>|null;unsubscribe:()=>void};
const initial=():OperationsState=>({snapshot:null,status:"connecting",receivedAt:0,busy:false,failure:null,notice:null});
export const MAX_SNAPSHOT_AGE=45_000;
// Fixed window, not a trailing debounce: continuous updates cannot postpone the first fetch.
export const INVALIDATION_WINDOW_MS=150;
export class OperationsStore {
  private state=initial();
  private listeners=new Set<()=>void>();
  private run:Run|null=null;
  private noticeId=0;
  constructor(private gateway:OperationsGateway|null,private role:AppRole,private now=()=>Date.now()){}
  getSnapshot=()=>this.state;
  subscribe=(listener:()=>void)=>{this.listeners.add(listener);return()=>{this.listeners.delete(listener)}};
  private patch(patch:Partial<OperationsState>){this.state={...this.state,...patch};for(const fn of this.listeners)fn();}
  start(online=true){
    this.stop();
    const run:Run={online,connected:false,dirty:false,flight:null,invalidationTimer:null,unsubscribe:()=>{}};
    this.run=run;
    this.patch(initial());
    if(!this.gateway){this.patch({status:"error",failure:{message:"Room operations are not configured. Contact campus support.",recovery:"check-status"}});return;}
    if(!online)this.patch({status:"offline"});
    try{
      run.unsubscribe=this.gateway.subscribe(
        ()=>this.scheduleInvalidation(run),
        connected=>{
          if(this.run!==run)return;
          run.connected=connected;
          if(connected)void this.refresh();
          else if(run.online&&this.state.snapshot&&!this.state.failure)this.patch({status:"polling"});
        });
    }catch{/* Periodic snapshot requests remain available if subscription fails. */}
    void this.refresh();
  }
  private clearInvalidation(run:Run){
    if(run.invalidationTimer!==null)clearTimeout(run.invalidationTimer);
    run.invalidationTimer=null;
  }
  private scheduleInvalidation(run:Run){
    if(this.run!==run||!run.online||run.invalidationTimer!==null)return;
    run.invalidationTimer=setTimeout(()=>{
      run.invalidationTimer=null;
      if(this.run===run&&run.online)void this.refresh();
    },INVALIDATION_WINDOW_MS);
  }
  stop(){
    const run=this.run;
    this.run=null;
    if(run){this.clearInvalidation(run);run.unsubscribe();}
    // No cached account data survives a stopped session.
    this.patch(initial());
  }
  setOnline(online:boolean){
    const run=this.run;if(!run)return;
    run.online=online;
    if(!online){this.clearInvalidation(run);this.patch({status:"offline"});return;}
    this.patch({status:"connecting"});void this.refresh();
  }
  refresh=():Promise<void>=>{
    const run=this.run;if(!run||!this.gateway||!run.online)return Promise.resolve();
    // Manual/focus/reconnect/post-write refreshes never wait for the coalescing window.
    this.clearInvalidation(run);
    run.dirty=true;
    if(run.flight)return run.flight;
    const gateway=this.gateway;
    const fetchLoop=async()=>{
      while(this.run===run&&run.online&&run.dirty){
        run.dirty=false;
        try{
          const next=assertSnapshotScope(await gateway.snapshot(),this.role);
          if(this.run!==run||!run.online)return;
          if(this.state.snapshot&&next.revision<this.state.snapshot.revision)throw new Error("Outdated operations snapshot");
          this.patch({snapshot:next,receivedAt:this.now(),status:run.connected?"live":"polling",failure:null});
        }catch(error){
          if(this.run!==run||!run.online)return;
          const failure=describeOperationsError(error);
          this.patch({status:"error",failure,...(failure.recovery==="reauthenticate"?{snapshot:null,receivedAt:0}:{})});
        }
      }
    };
    // Set flight before executing so synchronous invalidations cannot overlap.
    run.flight=Promise.resolve().then(fetchLoop).finally(()=>{run.flight=null;if(this.run===run&&run.dirty&&run.online)void this.refresh();});
    return run.flight;
  };
  canWrite=()=>!!this.run?.online&&!!this.state.snapshot&&!this.state.busy&&(this.state.status==="live"||this.state.status==="polling")&&this.now()-this.state.receivedAt<=MAX_SNAPSHOT_AGE;
  async loadReport(input:ReportInput):Promise<AdminReport>{
    const run=this.run;
    if(this.role!=="admin"||!run||!run.online||!this.canWrite())throw {code:"42501",message:"OPERATIONS_FORBIDDEN"};
    if(!this.gateway?.report)throw {code:"PGRST202",message:"Reporting unavailable"};
    try{
      const result=await this.gateway.report(input);
      if(this.run!==run||!run.online||!this.state.snapshot||this.state.failure?.recovery==="reauthenticate")throw {code:"42501",message:"OPERATIONS_FORBIDDEN"};
      return parseAdminReport(result,input);
    }catch(error){
      if(this.run===run&&describeOperationsError(error).recovery==="reauthenticate")this.patch({snapshot:null,receivedAt:0,status:"error",failure:describeOperationsError(error)});
      throw error;
    }
  }
  clearNotice=()=>this.patch({notice:null});
  async mutate(command:Command):Promise<boolean>{
    const run=this.run;
    if(!run||!this.gateway||!this.canWrite())return false;
    this.patch({busy:true,notice:null});
    let confirmed=false;
    try{
      await this.gateway.execute(command);
      if(this.run!==run)return false;
      confirmed=true;
      if(command.kind!=="read-notifications")this.patch({notice:{id:++this.noticeId,variant:"success",message:command.kind==="submit"?"Reservation request submitted. Await administrator review.":command.kind==="publish-academic"?"Class occurrences published.":command.kind==="confirm-academic"?"Class session confirmed.":command.kind==="propose-relocation"?"Relocation proposed. Await Security confirmation.":command.kind==="confirm-relocation"?"Relocation confirmed. The booking has been reassigned.":command.kind==="withdraw-relocation"?"Relocation proposal withdrawn.":command.kind==="publish-announcement"?"Announcement published.":command.kind==="withdraw-announcement"?"Announcement withdrawn.":"Saved to the database."}});
    }catch(error){
      if(this.run!==run)return false;
      const failure=describeOperationsError(error);
      this.patch({notice:{id:++this.noticeId,variant:"error",message:failure.message},...(failure.recovery==="reauthenticate"?{snapshot:null,receivedAt:0,status:"error",failure}:{})});
    }finally{
      if(this.run===run){
        await this.refresh();
        if(this.run===run)this.patch({busy:false});
      }
    }
    return confirmed&&this.run===run;
  }
}
