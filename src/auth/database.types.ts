// Keep this narrow schema in sync with supabase/migrations. Regenerate with the CLI after applying migrations.
import type { Membership } from "./types";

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
      memberships: {
        Row: Membership & { created_at: string };
        Insert: never;
        Update: never;
        Relationships: [];
      };
    };
    Views: { [_ in never]: never };
    Functions: { [_ in never]: never };
    Enums: { [_ in never]: never };
    CompositeTypes: { [_ in never]: never };
  };
};
