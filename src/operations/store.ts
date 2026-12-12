import type { AppRole } from "../auth/types";
import { describeOperationsError, type OperationsFailure } from "./errors";
import { assertSnapshotScope, type Command, type OperationsGateway, type Snapshot } from "./model";

import {parseAdminReport,type ReportInput,type AdminReport} from "./reports";

export type SyncStatus="connecting"|"live"|"polling"|"offline"|"error";
export type OperationNotice={id:number;variant:"success"|"error";message:string;recovery?:OperationsFailure["recovery"]};
export type OperationsState={snapshot:Snapshot|null;status:SyncStatus;receivedAt:number;busy:boolean;refreshing:boolean;failure:OperationsFailure|null;notice:OperationNotice|null};
type SyncMetrics={snapshotAttempts:number;snapshotSuccesses:number;snapshotFailures:number;discardedSnapshots:number;consecutiveFailures:number;lastSnapshotDurationMs:number|null;networkTransitions:number;subscriptionDisconnects:number;subscriptionErrors:number;writeFailures:number};
const initialMetrics=():SyncMetrics=>({snapshotAttempts:0,snapshotSuccesses:0,snapshotFailures:0,discardedSnapshots:0,consecutiveFailures:0,lastSnapshotDurationMs:null,networkTransitions:0,subscriptionDisconnects:0,subscriptionErrors:0,writeFailures:0});
type Run={online:boolean;networkEpoch:number;accessEpoch:number;connected:boolean;dirty:boolean;flight:Promise<void>|null;invalidationTimer:ReturnType<typeof setTimeout>|null;unsubscribe:()=>void;metrics:SyncMetrics};
const initial=():OperationsState=>({snapshot:null,status:"connecting",receivedAt:0,busy:false,refreshing:false,failure:null,notice:null});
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
  // Explicit allowlist: no snapshot, command, raw error, user, URL or credential.
  // Current store session only; no persistence or external telemetry.
  diagnostics=()=>{
    const run=this.run;
    return {version:1,status:this.state.status,online:run?.online??false,subscribed:!!run?.online&&run.connected,
      snapshotAgeMs:this.state.snapshot?Math.max(0,this.now()-this.state.receivedAt):null,lastRecovery:this.state.failure?.recovery??null,
      ...(run?.metrics??initialMetrics())};
  };
  subscribe=(listener:()=>void)=>{this.listeners.add(listener);return()=>{this.listeners.delete(listener)}};
  private patch(patch:Partial<OperationsState>){this.state={...this.state,...patch};for(const fn of this.listeners)fn();}
  private invalidateAccess(run:Run,failure:OperationsFailure){
    // A read started before a server denial must not restore private records.
    run.accessEpoch++;
    this.patch({snapshot:null,receivedAt:0,status:"error",failure});
  }
  start(online=true){
    this.stop();
    const run:Run={online,networkEpoch:0,accessEpoch:0,connected:false,dirty:false,flight:null,invalidationTimer:null,unsubscribe:()=>{},metrics:initialMetrics()};
    this.run=run;
    this.patch(initial());
    if(!this.gateway){this.patch({status:"error",failure:{message:"Room operations are not configured. Contact campus support.",recovery:"check-status"}});return;}
    if(!online)this.patch({status:"offline"});
    try{
      run.unsubscribe=this.gateway.subscribe(
        ()=>this.scheduleInvalidation(run),
        connected=>{
          if(this.run!==run)return;
          if(run.connected&&!connected)run.metrics.subscriptionDisconnects++;
          run.connected=connected&&run.online;
          if(run.connected)void this.refresh();
          else if(run.online&&this.state.status==="live"&&this.state.snapshot&&!this.state.failure)this.patch({status:"polling"});
        });
    }catch{run.metrics.subscriptionErrors++;/* Periodic snapshot requests remain available if subscription fails. */}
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
    if(run){this.clearInvalidation(run);try{run.unsubscribe();}catch{/* Cleanup cannot prevent clearing account records. */}}
    // No cached account data survives a stopped session.
    this.patch(initial());
  }
  setOnline(online:boolean){
    const run=this.run;if(!run||run.online===online)return;
    run.online=online;run.networkEpoch++;run.metrics.networkTransitions++;
    if(!online){run.connected=false;this.clearInvalidation(run);this.patch({status:"offline",refreshing:false});return;}
    this.patch({status:"connecting"});void this.refresh();
  }
  refresh=():Promise<void>=>{
    const run=this.run;if(!run||!this.gateway||!run.online)return Promise.resolve();
    // Manual/focus/reconnect/post-write refreshes never wait for the coalescing window.
    this.clearInvalidation(run);
    run.dirty=true;
    if(run.flight){if(!this.state.refreshing)this.patch({refreshing:true});return run.flight;}
    const gateway=this.gateway;
    const fetchLoop=async()=>{
      while(this.run===run&&run.online&&run.dirty){
        run.dirty=false;
        const networkEpoch=run.networkEpoch,accessEpoch=run.accessEpoch,started=this.now();
        run.metrics.snapshotAttempts++;
        try{
          const response=await gateway.snapshot();
          if(this.run!==run)return;
          if(!run.online||networkEpoch!==run.networkEpoch||accessEpoch!==run.accessEpoch){run.metrics.discardedSnapshots++;continue;}
          const next=assertSnapshotScope(response,this.role);
          if(this.state.snapshot&&next.revision<this.state.snapshot.revision)throw new Error("Outdated operations snapshot");
          run.metrics.snapshotSuccesses++;run.metrics.consecutiveFailures=0;
          run.metrics.lastSnapshotDurationMs=Math.max(0,this.now()-started);
          this.patch({snapshot:next,receivedAt:this.now(),status:run.connected?"live":"polling",failure:null});
        }catch(error){
          if(this.run!==run)return;
          if(!run.online||networkEpoch!==run.networkEpoch||accessEpoch!==run.accessEpoch){run.metrics.discardedSnapshots++;continue;}
          run.metrics.snapshotFailures++;run.metrics.consecutiveFailures++;
          run.metrics.lastSnapshotDurationMs=Math.max(0,this.now()-started);
          const failure=describeOperationsError(error);
          if(failure.recovery==="reauthenticate")this.invalidateAccess(run,failure);
          else this.patch({status:"error",failure});
        }
      }
    };
    // Set flight before executing so synchronous invalidations cannot overlap.
    run.flight=Promise.resolve().then(fetchLoop).finally(()=>{
      run.flight=null;
      if(this.run!==run)return;
      if(run.dirty&&run.online)void this.refresh();
      else this.patch({refreshing:false});
    });
    this.patch({refreshing:true});
    return run.flight;
  };
  canWrite=()=>!!this.run?.online&&!!this.state.snapshot&&!this.state.busy&&(this.state.status==="live"||this.state.status==="polling")&&this.now()-this.state.receivedAt<=MAX_SNAPSHOT_AGE;
  async loadReport(input:ReportInput):Promise<AdminReport>{
    const run=this.run;
    if(this.role!=="admin"||!run||!run.online||!this.canWrite())throw {code:"42501",message:"OPERATIONS_FORBIDDEN"};
    if(!this.gateway?.report)throw {code:"PGRST202",message:"Reporting unavailable"};
    const networkEpoch=run.networkEpoch,accessEpoch=run.accessEpoch;
    const current=()=>this.run===run&&run.online&&run.networkEpoch===networkEpoch&&run.accessEpoch===accessEpoch;
    try{
      const result=await this.gateway.report(input);
      if(!current())throw new Error("Obsolete report response");
      if(!this.state.snapshot||this.state.failure?.recovery==="reauthenticate")throw {code:"42501",message:"OPERATIONS_FORBIDDEN"};
      return parseAdminReport(result,input);
    }catch(error){
      if(!current())throw new Error("Obsolete report response");
      const failure=describeOperationsError(error);
      if(failure.recovery==="reauthenticate")this.invalidateAccess(run,failure);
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
      // The command is confirmed, but wait for the follow-up read before announcing the result.
    }catch(error){
      if(this.run!==run)return false;
      run.metrics.writeFailures++;
      const failure=describeOperationsError(error);
      if(failure.recovery==="reauthenticate")this.invalidateAccess(run,failure);
      this.patch({notice:{id:++this.noticeId,variant:"error",message:failure.message,recovery:failure.recovery}});
    }finally{
      if(this.run===run){
        await this.refresh();
        if(this.run===run){
          const refreshed=!!this.state.snapshot&&(this.state.status==="live"||this.state.status==="polling")&&this.now()-this.state.receivedAt<=MAX_SNAPSHOT_AGE;
          const message=refreshed?successMessage(command):"Saved to the database, but the latest records could not be loaded. Refresh before continuing.";
          this.patch({busy:false,...(confirmed&&(command.kind!=="read-notifications"||!refreshed)?{notice:{id:++this.noticeId,variant:"success" as const,message}}:{})});
        }
      }
    }
    return confirmed&&this.run===run;
  }
}

function successMessage(command:Command):string {
  switch(command.kind){
    case "submit":return "Reservation request submitted for review.";
    case "decide":return command.status==="approved"?"Reservation approved.":command.status==="rejected"?"Reservation rejected.":"Reservation cancelled.";
    case "building":return "Building registered.";
    case "room":return "Room registered.";
    case "edit-building":return "Building details saved.";
    case "edit-room":return command.input.active?"Room details saved.":"Room archived.";
    case "condition":return command.action==="flag"?"Safety restriction recorded.":command.action==="clear"?"Safety restriction cleared.":"Room observation recorded.";
    case "propose":return "Early release proposed. Await Security confirmation.";
    case "acknowledge":return "Class acknowledged.";
    case "confirm":return "Room release confirmed.";
    case "map-position":return command.verified?"Campus map position saved.":"Campus map position removed.";
    case "publish-academic":return "Class occurrences published.";
    case "confirm-academic":return "Class session confirmed.";
    case "propose-relocation":return "Relocation proposed. Await Security confirmation.";
    case "confirm-relocation":return "Relocation confirmed. The booking has been reassigned.";
    case "withdraw-relocation":return "Relocation proposal withdrawn.";
    case "publish-announcement":return "Announcement published.";
    case "withdraw-announcement":return "Announcement withdrawn.";
    case "read-notifications":return "Notifications marked as read.";
  }
}
