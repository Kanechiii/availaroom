import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "../auth/database.types";
import { parseSnapshot, type OperationsGateway } from "./model";
import { parseAdminReport } from "./reports";

// Use the SAME authenticated client as the AuthController. No second session,
// service key, fabricated records or raw reservation status writes.
export function createOperationsGateway(client:SupabaseClient<Database>):OperationsGateway {
  return {
    async snapshot() {
      const {data,error}=await client.rpc("dashboard_snapshot");
      if(error) throw error;
      return parseSnapshot(data);
    },
    async report(input) {
      const {data,error}=await client.rpc("admin_operations_report",input);
      if(error)throw error;
      return parseAdminReport(data,input);
    },
    async execute(command) {
      const result=await (()=>{
        switch(command.kind){
          case "submit": return client.rpc("submit_room_request",command.input);
          case "acknowledge": return client.rpc("acknowledge_class",{p_task_id:command.id,p_expected_updated_at:command.version,p_room_version:command.roomVersion});
          case "decide": return command.securityReview ? client.rpc("review_room_request",{p_task_id:command.id,p_status:command.status,p_expected_updated_at:command.version}) : client.rpc("set_reservation_status",{p_reservation_id:command.id,p_status:command.status,p_expected_updated_at:command.version});
          case "condition": return client.rpc("change_room_condition",{p_room_id:command.roomId,p_action:command.action,p_version:command.version,...(command.reason?{p_reason:command.reason}:{})});
          case "propose": return client.rpc("propose_room_release",{p_reservation_id:command.id,p_expected_updated_at:command.version});
          case "confirm": return client.rpc("confirm_room_release",{p_task_id:command.id,p_expected_updated_at:command.version,p_room_version:command.roomVersion});
          case "building": return client.from("buildings").insert(command.input).select("id").single();
          case "room": return client.from("rooms").insert(command.input).select("id").single();
          case "read-notifications": return client.rpc("read_notifications",{p_ids:command.ids});
          case "publish-announcement": return client.rpc("publish_announcement",command.input);
          case "withdraw-announcement": return client.rpc("withdraw_announcement",{p_id:command.id});
          case "propose-relocation": return client.rpc("propose_room_relocation",command.input);
          case "confirm-relocation": return client.rpc("confirm_room_relocation",command.input);
          case "withdraw-relocation": return client.rpc("withdraw_room_relocation",{p_proposal_id:command.id});
          case "publish-academic": return client.rpc("publish_academic_series",command.input);
          case "confirm-academic": return client.rpc("confirm_academic_session",{p_reservation_id:command.id,p_expected_updated_at:command.version});
          case "map-position": return client.rpc("set_building_map_position",{p_building_id:command.id,p_version:command.version,p_x:command.x,p_y:command.y,p_verified:command.verified});
          case "edit-building": return client.rpc("edit_building_inventory",{p_building_id:command.id,p_version:command.version,p_campus_name:command.input.campus_name,p_code:command.input.code,p_name:command.input.name});
          case "edit-room": return client.rpc("edit_room_inventory",{p_room_id:command.id,p_version:command.version,p_code:command.input.code,p_name:command.input.name,p_floor:command.input.floor,p_capacity:command.input.capacity,p_active:command.input.active});
        }
      })();
      if(result.error) throw result.error;
      // PostgREST void RPCs return null. Non-void submissions/inventory must
      // return an ID; an unexpected result is not proof of success.
      if(command.kind==="read-notifications"&&(typeof result.data!=="number"||!Number.isSafeInteger(result.data)||result.data<0||result.data>command.ids.length)) throw new Error("Missing notification receipt count");
      if(command.kind==="publish-announcement"&&result.data!==command.input.p_id) throw new Error("Missing announcement ID");
      if(command.kind==="withdraw-announcement"&&result.data!==command.id) throw new Error("Missing withdrawal ID");
      if(command.kind==="submit"&&typeof result.data!=="string") throw new Error("Missing submitted request ID");
      if((command.kind==="propose-relocation"||command.kind==="confirm-relocation")&&result.data!==command.input.p_proposal_id) throw new Error("Missing relocation decision ID");
      if(command.kind==="withdraw-relocation"&&result.data!==command.id) throw new Error("Missing withdrawal ID");
      if(command.kind==="publish-academic"&&result.data!==command.input.p_series_id) throw new Error("Missing published series ID");
      if((command.kind==="decide"||command.kind==="confirm-academic")&&typeof result.data!=="string") throw new Error("Missing decision version");
      if((command.kind==="edit-building"||command.kind==="edit-room"||command.kind==="map-position")&&(typeof result.data!=="number"||!Number.isSafeInteger(result.data)||result.data<command.version)) throw new Error("Missing inventory version");
      if((command.kind==="building"||command.kind==="room")&&(!result.data||typeof result.data!=="object"||!("id" in result.data))) throw new Error("Missing inventory ID");
    },
    subscribe(invalidate,connected) {
      // Subscribe to invalidation ONLY. The role-filtered RPC is authoritative.
      const channel=client.channel("operations-revision-"+crypto.randomUUID())
        .on("postgres_changes",{event:"UPDATE",schema:"public",table:"operations_revision",filter:"id=eq.1"},()=>invalidate())
        .subscribe(status=>connected(status==="SUBSCRIBED"));
      return ()=>{void client.removeChannel(channel).catch(()=>{});};
    },
  };
}
