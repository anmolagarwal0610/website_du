export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.1"
  }
  public: {
    Tables: {
      app_settings: {
        Row: {
          key: string
          updated_at: string
          updated_by: string | null
          value: Json
        }
        Insert: {
          key: string
          updated_at?: string
          updated_by?: string | null
          value: Json
        }
        Update: {
          key?: string
          updated_at?: string
          updated_by?: string | null
          value?: Json
        }
        Relationships: []
      }
      audit_log: {
        Row: {
          action: string
          admin_id: string
          created_at: string
          details: Json | null
          id: string
          ip_address: string | null
          target_user_id: string
          user_agent: string | null
        }
        Insert: {
          action: string
          admin_id: string
          created_at?: string
          details?: Json | null
          id?: string
          ip_address?: string | null
          target_user_id: string
          user_agent?: string | null
        }
        Update: {
          action?: string
          admin_id?: string
          created_at?: string
          details?: Json | null
          id?: string
          ip_address?: string | null
          target_user_id?: string
          user_agent?: string | null
        }
        Relationships: []
      }
      case_csv_files: {
        Row: {
          case_id: string
          corrected_csv_url: string | null
          created_at: string | null
          id: string
          is_corrected: boolean | null
          original_csv_url: string
          pdf_file_name: string
          updated_at: string | null
        }
        Insert: {
          case_id: string
          corrected_csv_url?: string | null
          created_at?: string | null
          id?: string
          is_corrected?: boolean | null
          original_csv_url: string
          pdf_file_name: string
          updated_at?: string | null
        }
        Update: {
          case_id?: string
          corrected_csv_url?: string | null
          created_at?: string | null
          id?: string
          is_corrected?: boolean | null
          original_csv_url?: string
          pdf_file_name?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "case_csv_files_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
        ]
      }
      case_files: {
        Row: {
          case_id: string
          file_name: string
          file_url: string | null
          id: string
          type: Database["public"]["Enums"]["file_type"]
          uploaded_at: string
          uploaded_by: string
        }
        Insert: {
          case_id: string
          file_name: string
          file_url?: string | null
          id?: string
          type?: Database["public"]["Enums"]["file_type"]
          uploaded_at?: string
          uploaded_by: string
        }
        Update: {
          case_id?: string
          file_name?: string
          file_url?: string | null
          id?: string
          type?: Database["public"]["Enums"]["file_type"]
          uploaded_at?: string
          uploaded_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "case_files_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
        ]
      }
      cases: {
        Row: {
          analysis_mode: string | null
          analysis_status: string | null
          color_hex: string
          created_at: string
          creator_id: string
          csv_zip_url: string | null
          description: string | null
          hitl_stage: string | null
          id: string
          input_zip_url: string | null
          merge_config: Json | null
          name: string
          org_id: string | null
          pre_archive_status: string | null
          pre_archive_updated_at: string | null
          previous_result_zip_url: string | null
          result_zip_url: string | null
          stale_alert_sent: boolean | null
          status: Database["public"]["Enums"]["case_status"]
          tags: string[] | null
          updated_at: string
        }
        Insert: {
          analysis_mode?: string | null
          analysis_status?: string | null
          color_hex?: string
          created_at?: string
          creator_id: string
          csv_zip_url?: string | null
          description?: string | null
          hitl_stage?: string | null
          id?: string
          input_zip_url?: string | null
          merge_config?: Json | null
          name: string
          org_id?: string | null
          pre_archive_status?: string | null
          pre_archive_updated_at?: string | null
          previous_result_zip_url?: string | null
          result_zip_url?: string | null
          stale_alert_sent?: boolean | null
          status?: Database["public"]["Enums"]["case_status"]
          tags?: string[] | null
          updated_at?: string
        }
        Update: {
          analysis_mode?: string | null
          analysis_status?: string | null
          color_hex?: string
          created_at?: string
          creator_id?: string
          csv_zip_url?: string | null
          description?: string | null
          hitl_stage?: string | null
          id?: string
          input_zip_url?: string | null
          merge_config?: Json | null
          name?: string
          org_id?: string | null
          pre_archive_status?: string | null
          pre_archive_updated_at?: string | null
          previous_result_zip_url?: string | null
          result_zip_url?: string | null
          stale_alert_sent?: boolean | null
          status?: Database["public"]["Enums"]["case_status"]
          tags?: string[] | null
          updated_at?: string
        }
        Relationships: []
      }
      events: {
        Row: {
          case_id: string
          created_at: string
          id: string
          payload: Json | null
          type: Database["public"]["Enums"]["event_type"]
        }
        Insert: {
          case_id: string
          created_at?: string
          id?: string
          payload?: Json | null
          type: Database["public"]["Enums"]["event_type"]
        }
        Update: {
          case_id?: string
          created_at?: string
          id?: string
          payload?: Json | null
          type?: Database["public"]["Enums"]["event_type"]
        }
        Relationships: [
          {
            foreignKeyName: "events_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
        ]
      }
      fund_trail_views: {
        Row: {
          case_id: string
          created_at: string | null
          filters: Json | null
          id: string
          positions: Json
          updated_at: string | null
          version: string | null
          view_data: Json | null
        }
        Insert: {
          case_id: string
          created_at?: string | null
          filters?: Json | null
          id?: string
          positions: Json
          updated_at?: string | null
          version?: string | null
          view_data?: Json | null
        }
        Update: {
          case_id?: string
          created_at?: string | null
          filters?: Json | null
          id?: string
          positions?: Json
          updated_at?: string | null
          version?: string | null
          view_data?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "fund_trail_views_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: true
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
        ]
      }
      jobs: {
        Row: {
          attempt_count: number
          created_at: string | null
          error: string | null
          id: string
          idempotency_key: string | null
          input_url: string
          locked_at: string | null
          locked_by: string | null
          result_file_id: string | null
          session_id: string | null
          status: string
          task: string
          updated_at: string | null
          url: string | null
          user_id: string | null
        }
        Insert: {
          attempt_count?: number
          created_at?: string | null
          error?: string | null
          id: string
          idempotency_key?: string | null
          input_url: string
          locked_at?: string | null
          locked_by?: string | null
          result_file_id?: string | null
          session_id?: string | null
          status?: string
          task: string
          updated_at?: string | null
          url?: string | null
          user_id?: string | null
        }
        Update: {
          attempt_count?: number
          created_at?: string | null
          error?: string | null
          id?: string
          idempotency_key?: string | null
          input_url?: string
          locked_at?: string | null
          locked_by?: string | null
          result_file_id?: string | null
          session_id?: string | null
          status?: string
          task?: string
          updated_at?: string | null
          url?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "jobs_result_file_id_fkey"
            columns: ["result_file_id"]
            isOneToOne: false
            referencedRelation: "result_files"
            referencedColumns: ["id"]
          },
        ]
      }
      login_logs: {
        Row: {
          accuracy: number | null
          city: string | null
          country: string | null
          created_at: string
          email: string | null
          id: string
          ip_address: string | null
          latitude: number | null
          location_error: string | null
          location_granted: boolean
          longitude: number | null
          region: string | null
          user_agent: string | null
          user_id: string
        }
        Insert: {
          accuracy?: number | null
          city?: string | null
          country?: string | null
          created_at?: string
          email?: string | null
          id?: string
          ip_address?: string | null
          latitude?: number | null
          location_error?: string | null
          location_granted?: boolean
          longitude?: number | null
          region?: string | null
          user_agent?: string | null
          user_id: string
        }
        Update: {
          accuracy?: number | null
          city?: string | null
          country?: string | null
          created_at?: string
          email?: string | null
          id?: string
          ip_address?: string | null
          latitude?: number | null
          location_error?: string | null
          location_granted?: boolean
          longitude?: number | null
          region?: string | null
          user_agent?: string | null
          user_id?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          bonus_pages: number
          created_at: string
          current_period_pages_used: number
          current_period_start: string | null
          full_name: string
          id: string
          organization_name: string
          phone_number: string | null
          subscription_expires_at: string | null
          subscription_granted_at: string | null
          subscription_granted_by: string | null
          subscription_tier: Database["public"]["Enums"]["subscription_tier"]
          total_files_processed: number
          total_pages_granted: number | null
          updated_at: string
          user_id: string
        }
        Insert: {
          bonus_pages?: number
          created_at?: string
          current_period_pages_used?: number
          current_period_start?: string | null
          full_name: string
          id?: string
          organization_name: string
          phone_number?: string | null
          subscription_expires_at?: string | null
          subscription_granted_at?: string | null
          subscription_granted_by?: string | null
          subscription_tier?: Database["public"]["Enums"]["subscription_tier"]
          total_files_processed?: number
          total_pages_granted?: number | null
          updated_at?: string
          user_id: string
        }
        Update: {
          bonus_pages?: number
          created_at?: string
          current_period_pages_used?: number
          current_period_start?: string | null
          full_name?: string
          id?: string
          organization_name?: string
          phone_number?: string | null
          subscription_expires_at?: string | null
          subscription_granted_at?: string | null
          subscription_granted_by?: string | null
          subscription_tier?: Database["public"]["Enums"]["subscription_tier"]
          total_files_processed?: number
          total_pages_granted?: number | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      result_artifacts: {
        Row: {
          case_id: string
          created_at: string
          id: string
          kind: string
          path: string
          result_file_id: string
          sha256: string | null
          size_bytes: number | null
          user_id: string
        }
        Insert: {
          case_id: string
          created_at?: string
          id?: string
          kind: string
          path: string
          result_file_id: string
          sha256?: string | null
          size_bytes?: number | null
          user_id: string
        }
        Update: {
          case_id?: string
          created_at?: string
          id?: string
          kind?: string
          path?: string
          result_file_id?: string
          sha256?: string | null
          size_bytes?: number | null
          user_id?: string
        }
        Relationships: []
      }
      result_files: {
        Row: {
          case_id: string
          created_at: string
          expires_at: string | null
          file_name: string
          file_size_bytes: number | null
          file_type: string
          id: string
          is_current: boolean | null
          job_id: string | null
          mime_type: string | null
          storage_path: string
          user_id: string
        }
        Insert: {
          case_id: string
          created_at?: string
          expires_at?: string | null
          file_name: string
          file_size_bytes?: number | null
          file_type?: string
          id?: string
          is_current?: boolean | null
          job_id?: string | null
          mime_type?: string | null
          storage_path: string
          user_id: string
        }
        Update: {
          case_id?: string
          created_at?: string
          expires_at?: string | null
          file_name?: string
          file_size_bytes?: number | null
          file_type?: string
          id?: string
          is_current?: boolean | null
          job_id?: string | null
          mime_type?: string | null
          storage_path?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "result_files_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
        ]
      }
      shared_fund_trails: {
        Row: {
          case_id: string
          created_at: string | null
          expires_at: string | null
          id: string
          is_revoked: boolean | null
          short_code: string
          storage_path: string
          user_id: string
          view_count: number | null
        }
        Insert: {
          case_id: string
          created_at?: string | null
          expires_at?: string | null
          id?: string
          is_revoked?: boolean | null
          short_code: string
          storage_path: string
          user_id: string
          view_count?: number | null
        }
        Update: {
          case_id?: string
          created_at?: string | null
          expires_at?: string | null
          id?: string
          is_revoked?: boolean | null
          short_code?: string
          storage_path?: string
          user_id?: string
          view_count?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "shared_fund_trails_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "cases"
            referencedColumns: ["id"]
          },
        ]
      }
      usage_history: {
        Row: {
          created_at: string | null
          id: string
          pages_processed: number
          period_end: string
          period_start: string
          tier: Database["public"]["Enums"]["subscription_tier"]
          user_id: string
        }
        Insert: {
          created_at?: string | null
          id?: string
          pages_processed?: number
          period_end: string
          period_start: string
          tier: Database["public"]["Enums"]["subscription_tier"]
          user_id: string
        }
        Update: {
          created_at?: string | null
          id?: string
          pages_processed?: number
          period_end?: string
          period_start?: string
          tier?: Database["public"]["Enums"]["subscription_tier"]
          user_id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      storage_metrics: {
        Row: {
          bucket_id: string | null
          file_count: number | null
          file_type: string | null
          total_mb: number | null
        }
        Relationships: []
      }
    }
    Functions: {
      admin_list_storage_objects: {
        Args: {
          p_bucket_id?: string
          p_file_type_category?: string
          p_limit?: number
          p_offset?: number
          p_sort_by?: string
          p_sort_order?: string
        }
        Returns: {
          bucket_id: string
          created_at: string
          file_type_category: string
          id: string
          name: string
          size_bytes: number
          total_count: number
        }[]
      }
      apply_job_update:
        | {
            Args: {
              p_error: string
              p_id: string
              p_idempotency_key: string
              p_input_url: string
              p_session_id: string
              p_status: string
              p_task: string
              p_updated_at: string
              p_url: string
              p_user_id: string
            }
            Returns: {
              attempt_count: number
              created_at: string | null
              error: string | null
              id: string
              idempotency_key: string | null
              input_url: string
              locked_at: string | null
              locked_by: string | null
              result_file_id: string | null
              session_id: string | null
              status: string
              task: string
              updated_at: string | null
              url: string | null
              user_id: string | null
            }
            SetofOptions: {
              from: "*"
              to: "jobs"
              isOneToOne: true
              isSetofReturn: false
            }
          }
        | {
            Args: {
              p_attempt_count?: number
              p_error: string
              p_id: string
              p_idempotency_key: string
              p_input_url: string
              p_result_file_id?: string
              p_session_id: string
              p_status: string
              p_task: string
              p_updated_at: string
              p_url: string
              p_user_id: string
            }
            Returns: {
              attempt_count: number
              created_at: string | null
              error: string | null
              id: string
              idempotency_key: string | null
              input_url: string
              locked_at: string | null
              locked_by: string | null
              result_file_id: string | null
              session_id: string | null
              status: string
              task: string
              updated_at: string | null
              url: string | null
              user_id: string | null
            }
            SetofOptions: {
              from: "*"
              to: "jobs"
              isOneToOne: true
              isSetofReturn: false
            }
          }
      get_pending_jobs_for_replay: {
        Args: { p_lock_expiry_minutes?: number; p_max_age_hours?: number }
        Returns: {
          attempt_count: number
          created_at: string | null
          error: string | null
          id: string
          idempotency_key: string | null
          input_url: string
          locked_at: string | null
          locked_by: string | null
          result_file_id: string | null
          session_id: string | null
          status: string
          task: string
          updated_at: string | null
          url: string | null
          user_id: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "jobs"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      get_subscription_status: {
        Args: { _user_id: string }
        Returns: {
          expires_at: string
          is_active: boolean
          pages_remaining: number
          tier: Database["public"]["Enums"]["subscription_tier"]
        }[]
      }
      handle_result_upload: {
        Args: {
          p_artifacts?: Json
          p_case_id: string
          p_file_path: string
          p_file_type?: string
          p_job_id: string
          p_user_id: string
        }
        Returns: string
      }
      has_role: { Args: { _role: string; _user_id: string }; Returns: boolean }
      lock_job_for_processing: {
        Args: { p_job_id: string; p_worker_id: string }
        Returns: boolean
      }
      log_admin_action:
        | {
            Args: {
              p_action: string
              p_admin_id: string
              p_details?: Json
              p_target_user_id: string
            }
            Returns: string
          }
        | {
            Args: {
              p_action: string
              p_admin_id: string
              p_details?: Json
              p_ip_address?: string
              p_target_user_id: string
              p_user_agent?: string
            }
            Returns: string
          }
      reset_usage_period: { Args: never; Returns: undefined }
      restore_case_status: {
        Args: { p_case_id: string }
        Returns: {
          analysis_mode: string | null
          analysis_status: string | null
          color_hex: string
          created_at: string
          creator_id: string
          csv_zip_url: string | null
          description: string | null
          hitl_stage: string | null
          id: string
          input_zip_url: string | null
          merge_config: Json | null
          name: string
          org_id: string | null
          pre_archive_status: string | null
          pre_archive_updated_at: string | null
          previous_result_zip_url: string | null
          result_zip_url: string | null
          stale_alert_sent: boolean | null
          status: Database["public"]["Enums"]["case_status"]
          tags: string[] | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "cases"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      track_page_usage: {
        Args: { p_pages_processed: number; p_user_id: string }
        Returns: undefined
      }
    }
    Enums: {
      app_role: "admin" | "moderator" | "user"
      case_status:
        | "Active"
        | "Processing"
        | "Ready"
        | "Archived"
        | "Failed"
        | "Timeout"
        | "Review"
        | "Draft"
      event_type:
        | "created"
        | "files_uploaded"
        | "analysis_submitted"
        | "analysis_ready"
        | "note_added"
      file_type: "upload" | "result"
      subscription_tier:
        | "free"
        | "starter"
        | "professional"
        | "enterprise"
        | "monthly"
        | "yearly_tier"
        | "yearly_plan"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "moderator", "user"],
      case_status: [
        "Active",
        "Processing",
        "Ready",
        "Archived",
        "Failed",
        "Timeout",
        "Review",
        "Draft",
      ],
      event_type: [
        "created",
        "files_uploaded",
        "analysis_submitted",
        "analysis_ready",
        "note_added",
      ],
      file_type: ["upload", "result"],
      subscription_tier: [
        "free",
        "starter",
        "professional",
        "enterprise",
        "monthly",
        "yearly_tier",
        "yearly_plan",
      ],
    },
  },
} as const
