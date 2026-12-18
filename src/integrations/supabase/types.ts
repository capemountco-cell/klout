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
    PostgrestVersion: "14.15"
  }
  public: {
    Tables: {
      customers: {
        Row: {
          currency: string
          external_id: string
          first_seen_at: string
          id: string
          ltv_minor: number
          site_id: string
          visitor_id: string | null
        }
        Insert: {
          currency?: string
          external_id: string
          first_seen_at?: string
          id?: string
          ltv_minor?: number
          site_id: string
          visitor_id?: string | null
        }
        Update: {
          currency?: string
          external_id?: string
          first_seen_at?: string
          id?: string
          ltv_minor?: number
          site_id?: string
          visitor_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "customers_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customers_visitor_id_fkey"
            columns: ["visitor_id"]
            isOneToOne: false
            referencedRelation: "visitors"
            referencedColumns: ["id"]
          },
        ]
      }
      events: {
        Row: {
          created_at: string
          duration_seconds: number | null
          id: string
          idempotency_key: string | null
          name: string | null
          occurred_at: string
          path: string | null
          props: Json
          referrer: string | null
          session_id: string | null
          site_id: string
          title: string | null
          type: string
          visitor_id: string | null
        }
        Insert: {
          created_at?: string
          duration_seconds?: number | null
          id?: string
          idempotency_key?: string | null
          name?: string | null
          occurred_at?: string
          path?: string | null
          props?: Json
          referrer?: string | null
          session_id?: string | null
          site_id: string
          title?: string | null
          type: string
          visitor_id?: string | null
        }
        Update: {
          created_at?: string
          duration_seconds?: number | null
          id?: string
          idempotency_key?: string | null
          name?: string | null
          occurred_at?: string
          path?: string | null
          props?: Json
          referrer?: string | null
          session_id?: string | null
          site_id?: string
          title?: string | null
          type?: string
          visitor_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "events_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "events_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "events_visitor_id_fkey"
            columns: ["visitor_id"]
            isOneToOne: false
            referencedRelation: "visitors"
            referencedColumns: ["id"]
          },
        ]
      }
      funnel_steps: {
        Row: {
          funnel_id: string
          id: string
          kind: string
          label: string | null
          operator: string
          position: number
          value: string
        }
        Insert: {
          funnel_id: string
          id?: string
          kind?: string
          label?: string | null
          operator?: string
          position: number
          value: string
        }
        Update: {
          funnel_id?: string
          id?: string
          kind?: string
          label?: string | null
          operator?: string
          position?: number
          value?: string
        }
        Relationships: [
          {
            foreignKeyName: "funnel_steps_funnel_id_fkey"
            columns: ["funnel_id"]
            isOneToOne: false
            referencedRelation: "funnels"
            referencedColumns: ["id"]
          },
        ]
      }
      funnels: {
        Row: {
          created_at: string
          id: string
          name: string
          site_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          site_id: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          site_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "funnels_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      google_connections: {
        Row: {
          access_token: string | null
          access_token_expires_at: string | null
          connected_by: string | null
          created_at: string
          google_email: string | null
          refresh_token: string
          scope: string | null
          updated_at: string
          workspace_id: string
        }
        Insert: {
          access_token?: string | null
          access_token_expires_at?: string | null
          connected_by?: string | null
          created_at?: string
          google_email?: string | null
          refresh_token: string
          scope?: string | null
          updated_at?: string
          workspace_id: string
        }
        Update: {
          access_token?: string | null
          access_token_expires_at?: string | null
          connected_by?: string | null
          created_at?: string
          google_email?: string | null
          refresh_token?: string
          scope?: string | null
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "google_connections_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: true
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      goal_rules: {
        Row: {
          goal_id: string
          id: string
          match_type: string
          operator: string
          value: string
        }
        Insert: {
          goal_id: string
          id?: string
          match_type?: string
          operator?: string
          value: string
        }
        Update: {
          goal_id?: string
          id?: string
          match_type?: string
          operator?: string
          value?: string
        }
        Relationships: [
          {
            foreignKeyName: "goal_rules_goal_id_fkey"
            columns: ["goal_id"]
            isOneToOne: false
            referencedRelation: "goals"
            referencedColumns: ["id"]
          },
        ]
      }
      goals: {
        Row: {
          created_at: string
          id: string
          kind: string
          name: string
          site_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          kind?: string
          name: string
          site_id: string
        }
        Update: {
          created_at?: string
          id?: string
          kind?: string
          name?: string
          site_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "goals_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      ingest_log: {
        Row: {
          accepted: boolean
          detail: string | null
          error_category: string | null
          event_type: string | null
          hostname: string | null
          id: string
          is_diagnostic: boolean
          occurred_at: string
          path: string | null
          site_id: string
          status: number
          tracker_version: string | null
        }
        Insert: {
          accepted: boolean
          detail?: string | null
          error_category?: string | null
          event_type?: string | null
          hostname?: string | null
          id?: string
          is_diagnostic?: boolean
          occurred_at?: string
          path?: string | null
          site_id: string
          status: number
          tracker_version?: string | null
        }
        Update: {
          accepted?: boolean
          detail?: string | null
          error_category?: string | null
          event_type?: string | null
          hostname?: string | null
          id?: string
          is_diagnostic?: boolean
          occurred_at?: string
          path?: string | null
          site_id?: string
          status?: number
          tracker_version?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ingest_log_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      insights: {
        Row: {
          confidence: string
          created_at: string
          evidence: Json
          finding: string
          id: string
          kind: string
          opportunity_minor: number | null
          period_end: string | null
          period_start: string | null
          recommendation: string
          sample_size: number | null
          site_id: string
          title: string
        }
        Insert: {
          confidence?: string
          created_at?: string
          evidence?: Json
          finding: string
          id?: string
          kind: string
          opportunity_minor?: number | null
          period_end?: string | null
          period_start?: string | null
          recommendation: string
          sample_size?: number | null
          site_id: string
          title: string
        }
        Update: {
          confidence?: string
          created_at?: string
          evidence?: Json
          finding?: string
          id?: string
          kind?: string
          opportunity_minor?: number | null
          period_end?: string | null
          period_start?: string | null
          recommendation?: string
          sample_size?: number | null
          site_id?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "insights_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      portfolio_views: {
        Row: {
          config: Json
          created_at: string
          id: string
          name: string
          updated_at: string
          user_id: string
          workspace_id: string
        }
        Insert: {
          config?: Json
          created_at?: string
          id?: string
          name: string
          updated_at?: string
          user_id?: string
          workspace_id: string
        }
        Update: {
          config?: Json
          created_at?: string
          id?: string
          name?: string
          updated_at?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "portfolio_views_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          display_name: string | null
          email: string | null
          id: string
          last_scope: Json
        }
        Insert: {
          created_at?: string
          display_name?: string | null
          email?: string | null
          id: string
          last_scope?: Json
        }
        Update: {
          created_at?: string
          display_name?: string | null
          email?: string | null
          id?: string
          last_scope?: Json
        }
        Relationships: []
      }
      purchases: {
        Row: {
          amount_minor: number
          created_at: string
          currency: string
          customer_id: string | null
          external_order_id: string
          first_campaign: string | null
          first_medium: string | null
          first_source: string | null
          id: string
          landing_path: string | null
          last_campaign: string | null
          last_medium: string | null
          last_source: string | null
          occurred_at: string
          session_id: string | null
          site_id: string
          visitor_id: string | null
        }
        Insert: {
          amount_minor: number
          created_at?: string
          currency?: string
          customer_id?: string | null
          external_order_id: string
          first_campaign?: string | null
          first_medium?: string | null
          first_source?: string | null
          id?: string
          landing_path?: string | null
          last_campaign?: string | null
          last_medium?: string | null
          last_source?: string | null
          occurred_at?: string
          session_id?: string | null
          site_id: string
          visitor_id?: string | null
        }
        Update: {
          amount_minor?: number
          created_at?: string
          currency?: string
          customer_id?: string | null
          external_order_id?: string
          first_campaign?: string | null
          first_medium?: string | null
          first_source?: string | null
          id?: string
          landing_path?: string | null
          last_campaign?: string | null
          last_medium?: string | null
          last_source?: string | null
          occurred_at?: string
          session_id?: string | null
          site_id?: string
          visitor_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "purchases_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchases_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchases_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchases_visitor_id_fkey"
            columns: ["visitor_id"]
            isOneToOne: false
            referencedRelation: "visitors"
            referencedColumns: ["id"]
          },
        ]
      }
      sessions: {
        Row: {
          browser: string | null
          campaign: string | null
          content: string | null
          country: string | null
          device: string | null
          duration_seconds: number
          engaged_seconds: number
          exit_path: string | null
          id: string
          is_returning: boolean
          landing_path: string | null
          last_activity_at: string
          medium: string | null
          os: string | null
          referrer: string | null
          session_key: string
          site_id: string
          source: string | null
          started_at: string
          term: string | null
          view_count: number
          viewport: string | null
          visitor_id: string
        }
        Insert: {
          browser?: string | null
          campaign?: string | null
          content?: string | null
          country?: string | null
          device?: string | null
          duration_seconds?: number
          engaged_seconds?: number
          exit_path?: string | null
          id?: string
          is_returning?: boolean
          landing_path?: string | null
          last_activity_at?: string
          medium?: string | null
          os?: string | null
          referrer?: string | null
          session_key: string
          site_id: string
          source?: string | null
          started_at?: string
          term?: string | null
          view_count?: number
          viewport?: string | null
          visitor_id: string
        }
        Update: {
          browser?: string | null
          campaign?: string | null
          content?: string | null
          country?: string | null
          device?: string | null
          duration_seconds?: number
          engaged_seconds?: number
          exit_path?: string | null
          id?: string
          is_returning?: boolean
          landing_path?: string | null
          last_activity_at?: string
          medium?: string | null
          os?: string | null
          referrer?: string | null
          session_key?: string
          site_id?: string
          source?: string | null
          started_at?: string
          term?: string | null
          view_count?: number
          viewport?: string | null
          visitor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sessions_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sessions_visitor_id_fkey"
            columns: ["visitor_id"]
            isOneToOne: false
            referencedRelation: "visitors"
            referencedColumns: ["id"]
          },
        ]
      }
      shared_dashboards: {
        Row: {
          access_count: number
          created_at: string
          created_by: string | null
          expires_at: string | null
          from_at: string | null
          id: string
          last_accessed_at: string | null
          metrics: string[]
          range_id: string
          range_kind: string
          revoked_at: string | null
          site_id: string
          title: string | null
          to_at: string | null
          token_hash: string
          updated_at: string
          workspace_id: string
        }
        Insert: {
          access_count?: number
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          from_at?: string | null
          id?: string
          last_accessed_at?: string | null
          metrics?: string[]
          range_id?: string
          range_kind?: string
          revoked_at?: string | null
          site_id: string
          title?: string | null
          to_at?: string | null
          token_hash: string
          updated_at?: string
          workspace_id: string
        }
        Update: {
          access_count?: number
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          from_at?: string | null
          id?: string
          last_accessed_at?: string | null
          metrics?: string[]
          range_id?: string
          range_kind?: string
          revoked_at?: string | null
          site_id?: string
          title?: string | null
          to_at?: string | null
          token_hash?: string
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shared_dashboards_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shared_dashboards_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      site_diagnostics: {
        Row: {
          checked_url: string | null
          detail: string | null
          error_category: string | null
          http_status: number | null
          key_found: boolean
          last_check_at: string
          observed_hostname: string | null
          script_found: boolean
          site_id: string
          tracker_version: string | null
        }
        Insert: {
          checked_url?: string | null
          detail?: string | null
          error_category?: string | null
          http_status?: number | null
          key_found?: boolean
          last_check_at?: string
          observed_hostname?: string | null
          script_found?: boolean
          site_id: string
          tracker_version?: string | null
        }
        Update: {
          checked_url?: string | null
          detail?: string | null
          error_category?: string | null
          http_status?: number | null
          key_found?: boolean
          last_check_at?: string
          observed_hostname?: string | null
          script_found?: boolean
          site_id?: string
          tracker_version?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "site_diagnostics_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: true
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      site_tags: {
        Row: {
          site_id: string
          tag_id: string
        }
        Insert: {
          site_id: string
          tag_id: string
        }
        Update: {
          site_id?: string
          tag_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "site_tags_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "site_tags_tag_id_fkey"
            columns: ["tag_id"]
            isOneToOne: false
            referencedRelation: "tags"
            referencedColumns: ["id"]
          },
        ]
      }
      sites: {
        Row: {
          allowed_hosts: string[]
          created_at: string
          currency: string
          domain: string | null
          ga_property_id: string | null
          ga_property_name: string | null
          id: string
          last_event_at: string | null
          name: string
          timezone: string
          workspace_id: string
        }
        Insert: {
          allowed_hosts?: string[]
          created_at?: string
          currency?: string
          domain?: string | null
          ga_property_id?: string | null
          ga_property_name?: string | null
          id?: string
          last_event_at?: string | null
          name: string
          timezone?: string
          workspace_id: string
        }
        Update: {
          allowed_hosts?: string[]
          created_at?: string
          currency?: string
          domain?: string | null
          ga_property_id?: string | null
          ga_property_name?: string | null
          id?: string
          last_event_at?: string | null
          name?: string
          timezone?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sites_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      tags: {
        Row: {
          color: string
          created_at: string
          id: string
          name: string
          workspace_id: string
        }
        Insert: {
          color?: string
          created_at?: string
          id?: string
          name: string
          workspace_id: string
        }
        Update: {
          color?: string
          created_at?: string
          id?: string
          name?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tags_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      tracking_keys: {
        Row: {
          created_at: string
          id: string
          public_key: string
          revoked_at: string | null
          secret_hash: string | null
          secret_hint: string | null
          site_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          public_key: string
          revoked_at?: string | null
          secret_hash?: string | null
          secret_hint?: string | null
          site_id: string
        }
        Update: {
          created_at?: string
          id?: string
          public_key?: string
          revoked_at?: string | null
          secret_hash?: string | null
          secret_hint?: string | null
          site_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tracking_keys_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      usage_counters: {
        Row: {
          event_count: number
          id: string
          period_month: string
          purchase_count: number
          updated_at: string
          workspace_id: string
        }
        Insert: {
          event_count?: number
          id?: string
          period_month: string
          purchase_count?: number
          updated_at?: string
          workspace_id: string
        }
        Update: {
          event_count?: number
          id?: string
          period_month?: string
          purchase_count?: number
          updated_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "usage_counters_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      visitors: {
        Row: {
          anon_id: string
          browser: string | null
          country: string | null
          device: string | null
          first_campaign: string | null
          first_content: string | null
          first_landing_path: string | null
          first_medium: string | null
          first_referrer: string | null
          first_seen_at: string
          first_source: string | null
          first_term: string | null
          first_touch_at: string | null
          id: string
          last_campaign: string | null
          last_content: string | null
          last_landing_path: string | null
          last_medium: string | null
          last_referrer: string | null
          last_seen_at: string
          last_source: string | null
          last_term: string | null
          last_touch_at: string | null
          os: string | null
          session_count: number
          site_id: string
          viewport: string | null
        }
        Insert: {
          anon_id: string
          browser?: string | null
          country?: string | null
          device?: string | null
          first_campaign?: string | null
          first_content?: string | null
          first_landing_path?: string | null
          first_medium?: string | null
          first_referrer?: string | null
          first_seen_at?: string
          first_source?: string | null
          first_term?: string | null
          first_touch_at?: string | null
          id?: string
          last_campaign?: string | null
          last_content?: string | null
          last_landing_path?: string | null
          last_medium?: string | null
          last_referrer?: string | null
          last_seen_at?: string
          last_source?: string | null
          last_term?: string | null
          last_touch_at?: string | null
          os?: string | null
          session_count?: number
          site_id: string
          viewport?: string | null
        }
        Update: {
          anon_id?: string
          browser?: string | null
          country?: string | null
          device?: string | null
          first_campaign?: string | null
          first_content?: string | null
          first_landing_path?: string | null
          first_medium?: string | null
          first_referrer?: string | null
          first_seen_at?: string
          first_source?: string | null
          first_term?: string | null
          first_touch_at?: string | null
          id?: string
          last_campaign?: string | null
          last_content?: string | null
          last_landing_path?: string | null
          last_medium?: string | null
          last_referrer?: string | null
          last_seen_at?: string
          last_source?: string | null
          last_term?: string | null
          last_touch_at?: string | null
          os?: string | null
          session_count?: number
          site_id?: string
          viewport?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "visitors_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "sites"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_members: {
        Row: {
          created_at: string
          id: string
          role: string
          user_id: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          role?: string
          user_id: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "workspace_members_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspaces: {
        Row: {
          created_at: string
          id: string
          is_demo: boolean
          name: string
          owner_id: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          is_demo?: boolean
          name: string
          owner_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          is_demo?: boolean
          name?: string
          owner_id?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      assert_can_read_sites: {
        Args: { _site_ids: string[] }
        Returns: undefined
      }
      can_read_funnel: { Args: { _funnel_id: string }; Returns: boolean }
      can_read_goal: { Args: { _goal_id: string }; Returns: boolean }
      can_read_site: { Args: { _site_id: string }; Returns: boolean }
      can_write_funnel: { Args: { _funnel_id: string }; Returns: boolean }
      can_write_goal: { Args: { _goal_id: string }; Returns: boolean }
      can_write_site: { Args: { _site_id: string }; Returns: boolean }
      event_matches_goal: {
        Args: { _name: string; _path: string; _site_id: string }
        Returns: boolean
      }
      is_workspace_member: { Args: { _workspace_id: string }; Returns: boolean }
      is_workspace_writer: { Args: { _workspace_id: string }; Returns: boolean }
      portfolio_daily: {
        Args: { _from: string; _site_ids: string[]; _to: string }
        Returns: Json
      }
      portfolio_overview: { Args: { _site_ids: string[] }; Returns: Json }
      stats_breakdown: {
        Args: {
          _dimension: string
          _from: string
          _limit?: number
          _site_ids: string[]
          _to: string
        }
        Returns: Json
      }
      stats_live: { Args: { _site_ids: string[] }; Returns: Json }
      stats_timeseries: {
        Args: {
          _from: string
          _granularity?: string
          _site_ids: string[]
          _to: string
        }
        Returns: Json
      }
      stats_totals: {
        Args: {
          _exclude_bounces?: boolean
          _from: string
          _site_ids: string[]
          _to: string
        }
        Returns: Json
      }
      traffic_channel: {
        Args: { _medium: string; _source: string }
        Returns: string
      }
    }
    Enums: {
      [_ in never]: never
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
    Enums: {},
  },
} as const
