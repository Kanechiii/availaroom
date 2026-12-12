// Keep this narrow schema in sync with supabase/migrations. Regenerate with the CLI after applying migrations.
import type { Membership } from "./types";
import type { Building, Room, BuildingInput, RoomInput, RequestInput, Snapshot, BuildingEditArgs, RoomEditArgs, MapPositionArgs, AcademicSeriesInput, RelocationProposalInput, RelocationConfirmationInput, AnnouncementInput } from "../operations/model";

import type { AdminReport, ReportInput } from "../operations/reports";

type Profile = { id: string; display_name: string; created_at: string };
export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: Profile;
        Insert: { id: string; display_name?: string; created_at?: string };
        Update: { display_name?: string };
        Relationships: [];
      };
      buildings: { Row: Building; Insert: BuildingInput; Update: never; Relationships: [] };
      rooms: { Row: Room; Insert: RoomInput; Update: never; Relationships: [] };
      memberships: {
        Row: Membership & { created_at: string };
        Insert: never;
        Update: never;
        Relationships: [];
      };
    };
    Views: { [_ in never]: never };
    Functions: {
      admin_operations_report: { Args: ReportInput; Returns: AdminReport };
      read_notifications: { Args: {p_ids:string[]}; Returns: number };
      publish_announcement: { Args: AnnouncementInput; Returns: string };
      withdraw_announcement: { Args: {p_id:string}; Returns: string };
      propose_room_relocation: { Args: RelocationProposalInput; Returns: string };
      confirm_room_relocation: { Args: RelocationConfirmationInput; Returns: string };
      withdraw_room_relocation: { Args: {p_proposal_id:string}; Returns: string };
      publish_academic_series: { Args: AcademicSeriesInput; Returns: string };
      confirm_academic_session: { Args: {p_reservation_id:string;p_expected_updated_at:string}; Returns: string };
      set_building_map_position: { Args: MapPositionArgs; Returns: number };
      edit_building_inventory: { Args: BuildingEditArgs; Returns: number };
      edit_room_inventory: { Args: RoomEditArgs; Returns: number };
      dashboard_snapshot: { Args: Record<PropertyKey,never>; Returns: Snapshot };
      acknowledge_class: { Args: {p_task_id:string;p_expected_updated_at:string;p_room_version:number}; Returns:undefined };
      review_room_request: { Args: {p_task_id:string;p_status:string;p_expected_updated_at:string}; Returns:string };
      operations_snapshot: { Args: Record<PropertyKey,never>; Returns: Snapshot };
      submit_room_request: { Args: RequestInput; Returns: string };
      set_reservation_status: { Args: {p_reservation_id:string;p_status:string;p_expected_updated_at:string}; Returns:string };
      change_room_condition: { Args: {p_room_id:string;p_action:string;p_version:number;p_reason?:string}; Returns:undefined };
      propose_room_release: { Args: {p_reservation_id:string;p_expected_updated_at:string}; Returns:undefined };
      confirm_room_release: { Args: {p_task_id:string;p_expected_updated_at:string;p_room_version:number}; Returns:undefined };
    };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};
