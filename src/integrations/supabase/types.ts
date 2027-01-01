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
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      account_audit_log: {
        Row: {
          actor_role: string | null
          actor_user_id: string | null
          created_at: string
          details: NonNullable<Json>
          dispute_id: string | null
          event_type: Database["public"]["Enums"]["audit_event_type"]
          evidence_id: string | null
          id: string
          occurred_at: string
          order_id: string | null
          payment_intent_id: string | null
          payout_id: string | null
          report_id: string | null
          severity: Database["public"]["Enums"]["audit_severity"]
          stream_id: string | null
          subject_user_id: string
          summary: string
        }
        ComputedFields: never
        Insert: {
          actor_role?: string | null
          actor_user_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          dispute_id?: string | null
          event_type: Database["public"]["Enums"]["audit_event_type"]
          evidence_id?: string | null
          id?: string
          occurred_at?: string
          order_id?: string | null
          payment_intent_id?: string | null
          payout_id?: string | null
          report_id?: string | null
          severity?: Database["public"]["Enums"]["audit_severity"]
          stream_id?: string | null
          subject_user_id: string
          summary: string
        }
        Update: {
          actor_role?: string | null
          actor_user_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          dispute_id?: string | null
          event_type?: Database["public"]["Enums"]["audit_event_type"]
          evidence_id?: string | null
          id?: string
          occurred_at?: string
          order_id?: string | null
          payment_intent_id?: string | null
          payout_id?: string | null
          report_id?: string | null
          severity?: Database["public"]["Enums"]["audit_severity"]
          stream_id?: string | null
          subject_user_id?: string
          summary?: string
        }
        Relationships: []
      }
      account_deactivation_history: {
        Row: {
          action: string
          at: string
          id: number
          listings_hidden: number
          listings_restored: number
          note: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          at?: string
          id?: never
          listings_hidden?: number
          listings_restored?: number
          note?: string | null
          user_id: string
        }
        Update: {
          action?: string
          at?: string
          id?: never
          listings_hidden?: number
          listings_restored?: number
          note?: string | null
          user_id?: string
        }
        Relationships: []
      }
      account_deactivations: {
        Row: {
          deactivated_at: string
          hidden_listing_ids: string[]
          reason: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          deactivated_at?: string
          hidden_listing_ids?: string[]
          reason?: string | null
          user_id: string
        }
        Update: {
          deactivated_at?: string
          hidden_listing_ids?: string[]
          reason?: string | null
          user_id?: string
        }
        Relationships: []
      }
      account_holds: {
        Row: {
          balance_owed_cents: number
          cleared_at: string | null
          cleared_by: string | null
          created_at: string
          id: string
          notes: string | null
          opened_at: string
          opened_by: string | null
          reason: string | null
          source: Database["public"]["Enums"]["hold_source"]
          status: Database["public"]["Enums"]["hold_status"]
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          balance_owed_cents?: number
          cleared_at?: string | null
          cleared_by?: string | null
          created_at?: string
          id?: string
          notes?: string | null
          opened_at?: string
          opened_by?: string | null
          reason?: string | null
          source?: Database["public"]["Enums"]["hold_source"]
          status?: Database["public"]["Enums"]["hold_status"]
          updated_at?: string
          user_id: string
        }
        Update: {
          balance_owed_cents?: number
          cleared_at?: string | null
          cleared_by?: string | null
          created_at?: string
          id?: string
          notes?: string | null
          opened_at?: string
          opened_by?: string | null
          reason?: string | null
          source?: Database["public"]["Enums"]["hold_source"]
          status?: Database["public"]["Enums"]["hold_status"]
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      account_investigations: {
        Row: {
          closed_at: string | null
          closed_by: string | null
          closing_notes: string | null
          created_at: string
          earliest_permitted_change_at: string | null
          id: string
          opened_by: string | null
          override_at: string | null
          override_by: string | null
          override_reason: string | null
          reason: string
          restriction_start: string
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          closed_at?: string | null
          closed_by?: string | null
          closing_notes?: string | null
          created_at?: string
          earliest_permitted_change_at?: string | null
          id?: string
          opened_by?: string | null
          override_at?: string | null
          override_by?: string | null
          override_reason?: string | null
          reason: string
          restriction_start?: string
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          closed_at?: string | null
          closed_by?: string | null
          closing_notes?: string | null
          created_at?: string
          earliest_permitted_change_at?: string | null
          id?: string
          opened_by?: string | null
          override_at?: string | null
          override_by?: string | null
          override_reason?: string | null
          reason?: string
          restriction_start?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      account_link_reviews: {
        Row: {
          context: string
          created_at: string
          decided_at: string | null
          id: string
          note: string | null
          reasons: string[]
          reviewer_id: string | null
          score: number
          status: string
          user_a: string
          user_b: string
        }
        ComputedFields: never
        Insert: {
          context?: string
          created_at?: string
          decided_at?: string | null
          id?: string
          note?: string | null
          reasons?: string[]
          reviewer_id?: string | null
          score?: number
          status?: string
          user_a: string
          user_b: string
        }
        Update: {
          context?: string
          created_at?: string
          decided_at?: string | null
          id?: string
          note?: string | null
          reasons?: string[]
          reviewer_id?: string | null
          score?: number
          status?: string
          user_a?: string
          user_b?: string
        }
        Relationships: []
      }
      account_security_signals: {
        Row: {
          country: string | null
          created_at: string
          device_hash: string | null
          id: string
          ip_hash: string | null
          kind: string
          lat: number | null
          lon: number | null
          network_hash: string | null
          ua_hash: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          country?: string | null
          created_at?: string
          device_hash?: string | null
          id?: string
          ip_hash?: string | null
          kind?: string
          lat?: number | null
          lon?: number | null
          network_hash?: string | null
          ua_hash?: string | null
          user_id: string
        }
        Update: {
          country?: string | null
          created_at?: string
          device_hash?: string | null
          id?: string
          ip_hash?: string | null
          kind?: string
          lat?: number | null
          lon?: number | null
          network_hash?: string | null
          ua_hash?: string | null
          user_id?: string
        }
        Relationships: []
      }
      achievements: {
        Row: {
          category: string
          created_at: string
          description: string
          icon: string
          id: string
          is_secret: boolean
          slug: string
          sort_order: number
          threshold: number | null
          title: string
          xp_reward: number
        }
        ComputedFields: never
        Insert: {
          category?: string
          created_at?: string
          description: string
          icon?: string
          id?: string
          is_secret?: boolean
          slug: string
          sort_order?: number
          threshold?: number | null
          title: string
          xp_reward?: number
        }
        Update: {
          category?: string
          created_at?: string
          description?: string
          icon?: string
          id?: string
          is_secret?: boolean
          slug?: string
          sort_order?: number
          threshold?: number | null
          title?: string
          xp_reward?: number
        }
        Relationships: []
      }
      admin_action_log: {
        Row: {
          action: string
          admin_id: string
          after_state: Json | null
          before_state: Json | null
          created_at: string
          id: string
          reason: string | null
          subject_user_id: string | null
          target_id: string | null
          target_table: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          admin_id: string
          after_state?: Json | null
          before_state?: Json | null
          created_at?: string
          id?: string
          reason?: string | null
          subject_user_id?: string | null
          target_id?: string | null
          target_table?: string | null
        }
        Update: {
          action?: string
          admin_id?: string
          after_state?: Json | null
          before_state?: Json | null
          created_at?: string
          id?: string
          reason?: string | null
          subject_user_id?: string | null
          target_id?: string | null
          target_table?: string | null
        }
        Relationships: []
      }
      ai_hype_posts: {
        Row: {
          body: string
          category: string | null
          created_at: string
          created_by: string | null
          id: string
          image_url: string | null
          source: string
          title: string
        }
        ComputedFields: never
        Insert: {
          body: string
          category?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          image_url?: string | null
          source?: string
          title: string
        }
        Update: {
          body?: string
          category?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          image_url?: string | null
          source?: string
          title?: string
        }
        Relationships: []
      }
      arena_badges: {
        Row: {
          badge_key: string
          earned_at: string
          id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          badge_key: string
          earned_at?: string
          id?: string
          user_id: string
        }
        Update: {
          badge_key?: string
          earned_at?: string
          id?: string
          user_id?: string
        }
        Relationships: []
      }
      arena_battles: {
        Row: {
          battle_type: string
          challenger_companion_id: string
          challenger_id: string
          created_at: string
          difficulty: string | null
          id: string
          log: NonNullable<Json>
          opponent_companion_id: string | null
          opponent_id: string | null
          season_id: string | null
          status: string
          winner_companion_id: string | null
        }
        ComputedFields: never
        Insert: {
          battle_type?: string
          challenger_companion_id: string
          challenger_id: string
          created_at?: string
          difficulty?: string | null
          id?: string
          log?: NonNullable<Json>
          opponent_companion_id?: string | null
          opponent_id?: string | null
          season_id?: string | null
          status?: string
          winner_companion_id?: string | null
        }
        Update: {
          battle_type?: string
          challenger_companion_id?: string
          challenger_id?: string
          created_at?: string
          difficulty?: string | null
          id?: string
          log?: NonNullable<Json>
          opponent_companion_id?: string | null
          opponent_id?: string | null
          season_id?: string | null
          status?: string
          winner_companion_id?: string | null
        }
        Relationships: []
      }
      arena_companions: {
        Row: {
          arena_category: string
          arena_rank: number
          attack: number
          category: string | null
          community: string
          cosmetics: NonNullable<Json>
          created_at: string
          defense: number
          fighter_image_url: string | null
          hidden_traits: NonNullable<Json>
          id: string
          image_url: string | null
          level: number
          longest_win_streak: number
          losses: number
          name: string
          season_wins: number
          speed: number
          title: Database["public"]["Enums"]["arena_title"]
          trophies: number
          updated_at: string
          user_id: string
          vault_card_id: string
          win_streak: number
          wins: number
          xp: number
        }
        ComputedFields: never
        Insert: {
          arena_category?: string
          arena_rank?: number
          attack?: number
          category?: string | null
          community?: string
          cosmetics?: NonNullable<Json>
          created_at?: string
          defense?: number
          fighter_image_url?: string | null
          hidden_traits?: NonNullable<Json>
          id?: string
          image_url?: string | null
          level?: number
          longest_win_streak?: number
          losses?: number
          name: string
          season_wins?: number
          speed?: number
          title?: Database["public"]["Enums"]["arena_title"]
          trophies?: number
          updated_at?: string
          user_id: string
          vault_card_id: string
          win_streak?: number
          wins?: number
          xp?: number
        }
        Update: {
          arena_category?: string
          arena_rank?: number
          attack?: number
          category?: string | null
          community?: string
          cosmetics?: NonNullable<Json>
          created_at?: string
          defense?: number
          fighter_image_url?: string | null
          hidden_traits?: NonNullable<Json>
          id?: string
          image_url?: string | null
          level?: number
          longest_win_streak?: number
          losses?: number
          name?: string
          season_wins?: number
          speed?: number
          title?: Database["public"]["Enums"]["arena_title"]
          trophies?: number
          updated_at?: string
          user_id?: string
          vault_card_id?: string
          win_streak?: number
          wins?: number
          xp?: number
        }
        Relationships: []
      }
      arena_daily_claims: {
        Row: {
          challenge_date: string
          challenge_key: string
          created_at: string
          id: string
          reward_credits: number
          reward_xp: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          challenge_date?: string
          challenge_key: string
          created_at?: string
          id?: string
          reward_credits?: number
          reward_xp?: number
          user_id: string
        }
        Update: {
          challenge_date?: string
          challenge_key?: string
          created_at?: string
          id?: string
          reward_credits?: number
          reward_xp?: number
          user_id?: string
        }
        Relationships: []
      }
      arena_feed_comments: {
        Row: {
          body: string
          created_at: string
          id: string
          post_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          id?: string
          post_id: string
          user_id: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          post_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "arena_feed_comments_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "arena_feed_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      arena_feed_likes: {
        Row: {
          created_at: string
          id: string
          post_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          post_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          post_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "arena_feed_likes_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "arena_feed_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      arena_feed_posts: {
        Row: {
          battle_id: string | null
          caption: string | null
          comment_count: number
          companion_name: string | null
          created_at: string
          id: string
          image_url: string | null
          like_count: number
          opponent_name: string | null
          updated_at: string
          user_id: string
          won: boolean
        }
        ComputedFields: never
        Insert: {
          battle_id?: string | null
          caption?: string | null
          comment_count?: number
          companion_name?: string | null
          created_at?: string
          id?: string
          image_url?: string | null
          like_count?: number
          opponent_name?: string | null
          updated_at?: string
          user_id: string
          won?: boolean
        }
        Update: {
          battle_id?: string | null
          caption?: string | null
          comment_count?: number
          companion_name?: string | null
          created_at?: string
          id?: string
          image_url?: string | null
          like_count?: number
          opponent_name?: string | null
          updated_at?: string
          user_id?: string
          won?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "arena_feed_posts_battle_id_fkey"
            columns: ["battle_id"]
            isOneToOne: false
            referencedRelation: "arena_battles"
            referencedColumns: ["id"]
          },
        ]
      }
      arena_mission_claims: {
        Row: {
          created_at: string
          id: string
          mission_key: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          mission_key: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          mission_key?: string
          user_id?: string
        }
        Relationships: []
      }
      arena_seasons: {
        Row: {
          active: boolean
          created_at: string
          ends_at: string | null
          id: string
          name: string
          starts_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          ends_at?: string | null
          id?: string
          name: string
          starts_at?: string
        }
        Update: {
          active?: boolean
          created_at?: string
          ends_at?: string | null
          id?: string
          name?: string
          starts_at?: string
        }
        Relationships: []
      }
      arena_set_rewards: {
        Row: {
          category: string
          claimed_at: string
          id: string
          reward_credits: number
          reward_xp: number
          set_key: string
          set_name: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          category: string
          claimed_at?: string
          id?: string
          reward_credits?: number
          reward_xp?: number
          set_key: string
          set_name: string
          user_id: string
        }
        Update: {
          category?: string
          claimed_at?: string
          id?: string
          reward_credits?: number
          reward_xp?: number
          set_key?: string
          set_name?: string
          user_id?: string
        }
        Relationships: []
      }
      arena_user_cosmetics: {
        Row: {
          cosmetic_key: string
          cosmetic_type: string
          created_at: string
          equipped: boolean
          id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          cosmetic_key: string
          cosmetic_type: string
          created_at?: string
          equipped?: boolean
          id?: string
          user_id: string
        }
        Update: {
          cosmetic_key?: string
          cosmetic_type?: string
          created_at?: string
          equipped?: boolean
          id?: string
          user_id?: string
        }
        Relationships: []
      }
      auction_ending_alerts: {
        Row: {
          alert_window: string
          listing_id: string
          sent_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          alert_window: string
          listing_id: string
          sent_at?: string
          user_id: string
        }
        Update: {
          alert_window?: string
          listing_id?: string
          sent_at?: string
          user_id?: string
        }
        Relationships: []
      }
      auction_queue: {
        Row: {
          buy_now_price: number | null
          created_at: string
          description: string | null
          duration_seconds: number
          finished_at: string | null
          host_id: string
          id: string
          image_url: string | null
          min_offer: number | null
          order_id: string | null
          photos: Json | null
          position: number
          prebid_enabled: boolean
          quantity: number
          reserved_by: string | null
          reserved_order_id: string | null
          reserved_until: string | null
          reveal_mode: string | null
          sale_type: string
          scheduled_show_id: string | null
          snipe_price: number | null
          sold_at: string | null
          sold_to: string | null
          started_at: string | null
          starting_bid: number
          status: string
          stream_id: string
          title: string
          trigger_word: string | null
          vault_card_id: string | null
          visibility: string
          voice_trigger: string | null
          winner_id: string | null
          winning_bid: number | null
        }
        ComputedFields: never
        Insert: {
          buy_now_price?: number | null
          created_at?: string
          description?: string | null
          duration_seconds?: number
          finished_at?: string | null
          host_id: string
          id?: string
          image_url?: string | null
          min_offer?: number | null
          order_id?: string | null
          photos?: Json | null
          position?: number
          prebid_enabled?: boolean
          quantity?: number
          reserved_by?: string | null
          reserved_order_id?: string | null
          reserved_until?: string | null
          reveal_mode?: string | null
          sale_type?: string
          scheduled_show_id?: string | null
          snipe_price?: number | null
          sold_at?: string | null
          sold_to?: string | null
          started_at?: string | null
          starting_bid?: number
          status?: string
          stream_id: string
          title: string
          trigger_word?: string | null
          vault_card_id?: string | null
          visibility?: string
          voice_trigger?: string | null
          winner_id?: string | null
          winning_bid?: number | null
        }
        Update: {
          buy_now_price?: number | null
          created_at?: string
          description?: string | null
          duration_seconds?: number
          finished_at?: string | null
          host_id?: string
          id?: string
          image_url?: string | null
          min_offer?: number | null
          order_id?: string | null
          photos?: Json | null
          position?: number
          prebid_enabled?: boolean
          quantity?: number
          reserved_by?: string | null
          reserved_order_id?: string | null
          reserved_until?: string | null
          reveal_mode?: string | null
          sale_type?: string
          scheduled_show_id?: string | null
          snipe_price?: number | null
          sold_at?: string | null
          sold_to?: string | null
          started_at?: string | null
          starting_bid?: number
          status?: string
          stream_id?: string
          title?: string
          trigger_word?: string | null
          vault_card_id?: string | null
          visibility?: string
          voice_trigger?: string | null
          winner_id?: string | null
          winning_bid?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "auction_queue_scheduled_show_id_fkey"
            columns: ["scheduled_show_id"]
            isOneToOne: false
            referencedRelation: "scheduled_shows"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "auction_queue_stream_id_fkey"
            columns: ["stream_id"]
            isOneToOne: false
            referencedRelation: "live_streams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "auction_queue_vault_card_id_fkey"
            columns: ["vault_card_id"]
            isOneToOne: false
            referencedRelation: "vault_cards"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_log: {
        Row: {
          actor_id: string | null
          actor_username: string | null
          created_at: string
          event_type: string
          id: string
          metadata: Json | null
          stream_id: string | null
          target_id: string | null
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          actor_username?: string | null
          created_at?: string
          event_type: string
          id?: string
          metadata?: Json | null
          stream_id?: string | null
          target_id?: string | null
        }
        Update: {
          actor_id?: string | null
          actor_username?: string | null
          created_at?: string
          event_type?: string
          id?: string
          metadata?: Json | null
          stream_id?: string | null
          target_id?: string | null
        }
        Relationships: []
      }
      audit_logs: {
        Row: {
          action: string
          actor_id: string | null
          actor_username: string | null
          created_at: string
          id: string
          ip_hash: string | null
          meta: NonNullable<Json>
          target_id: string | null
          target_type: string | null
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          actor_username?: string | null
          created_at?: string
          id?: string
          ip_hash?: string | null
          meta?: NonNullable<Json>
          target_id?: string | null
          target_type?: string | null
          user_agent?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          actor_username?: string | null
          created_at?: string
          id?: string
          ip_hash?: string | null
          meta?: NonNullable<Json>
          target_id?: string | null
          target_type?: string | null
          user_agent?: string | null
        }
        Relationships: []
      }
      balance_audit_log: {
        Row: {
          actor_id: string | null
          balance_after: number | null
          balance_before: number | null
          created_at: string
          delta_cents: number
          event_type: string
          id: number
          metadata: NonNullable<Json>
          reference_id: string | null
          reference_table: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          balance_after?: number | null
          balance_before?: number | null
          created_at?: string
          delta_cents: number
          event_type: string
          id?: number
          metadata?: NonNullable<Json>
          reference_id?: string | null
          reference_table?: string | null
          user_id: string
        }
        Update: {
          actor_id?: string | null
          balance_after?: number | null
          balance_before?: number | null
          created_at?: string
          delta_cents?: number
          event_type?: string
          id?: number
          metadata?: NonNullable<Json>
          reference_id?: string | null
          reference_table?: string | null
          user_id?: string
        }
        Relationships: []
      }
      bazaar_auto_approval_rules: {
        Row: {
          conditions: NonNullable<Json>
          created_at: string
          enabled: boolean
          id: string
          name: string
          supplier_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          conditions?: NonNullable<Json>
          created_at?: string
          enabled?: boolean
          id?: string
          name: string
          supplier_id?: string | null
          updated_at?: string
        }
        Update: {
          conditions?: NonNullable<Json>
          created_at?: string
          enabled?: boolean
          id?: string
          name?: string
          supplier_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bazaar_auto_approval_rules_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "bazaar_suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      bazaar_backfill_queue: {
        Row: {
          attempts: number
          filled: NonNullable<Json>
          last_error: string | null
          product_id: string
          status: string
          supplier_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          filled?: NonNullable<Json>
          last_error?: string | null
          product_id: string
          status?: string
          supplier_id: string
          updated_at?: string
        }
        Update: {
          attempts?: number
          filled?: NonNullable<Json>
          last_error?: string | null
          product_id?: string
          status?: string
          supplier_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bazaar_backfill_queue_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: true
            referencedRelation: "bazaar_products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bazaar_backfill_queue_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "bazaar_suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      bazaar_fulfillment_control: {
        Row: {
          auto_enabled: boolean
          daily_limit_cents: number
          id: boolean
          max_cost_increase_bps: number
          max_cost_increase_cents: number
          min_profit_bps: number
          min_profit_cents: number
          paused: boolean
          per_order_limit_cents: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          auto_enabled?: boolean
          daily_limit_cents?: number
          id?: boolean
          max_cost_increase_bps?: number
          max_cost_increase_cents?: number
          min_profit_bps?: number
          min_profit_cents?: number
          paused?: boolean
          per_order_limit_cents?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          auto_enabled?: boolean
          daily_limit_cents?: number
          id?: boolean
          max_cost_increase_bps?: number
          max_cost_increase_cents?: number
          min_profit_bps?: number
          min_profit_cents?: number
          paused?: boolean
          per_order_limit_cents?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      bazaar_fulfillment_control_history: {
        Row: {
          action: string
          changed_at: string
          changed_by: string
          id: number
          note: string
          snapshot: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          action: string
          changed_at?: string
          changed_by: string
          id?: never
          note: string
          snapshot: NonNullable<Json>
        }
        Update: {
          action?: string
          changed_at?: string
          changed_by?: string
          id?: never
          note?: string
          snapshot?: NonNullable<Json>
        }
        Relationships: []
      }
      bazaar_fulfillment_exceptions: {
        Row: {
          code: string
          created_at: string
          detail: string
          id: number
          order_id: string
          resolution: string | null
          resolved_at: string | null
          resolved_by: string | null
          supplier_order_id: string | null
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          detail: string
          id?: never
          order_id: string
          resolution?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          supplier_order_id?: string | null
        }
        Update: {
          code?: string
          created_at?: string
          detail?: string
          id?: never
          order_id?: string
          resolution?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          supplier_order_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bazaar_fulfillment_exceptions_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "bazaar_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bazaar_fulfillment_exceptions_supplier_order_id_fkey"
            columns: ["supplier_order_id"]
            isOneToOne: false
            referencedRelation: "bazaar_supplier_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      bazaar_inventory_reservations: {
        Row: {
          created_at: string
          expires_at: string
          id: string
          order_id: string
          quantity: number
          status: string
          updated_at: string
          variant_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at: string
          id?: string
          order_id: string
          quantity: number
          status?: string
          updated_at?: string
          variant_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          id?: string
          order_id?: string
          quantity?: number
          status?: string
          updated_at?: string
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bazaar_inventory_reservations_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "bazaar_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bazaar_inventory_reservations_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "bazaar_product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      bazaar_order_item_fulfillments: {
        Row: {
          authorized_at: string | null
          authorized_by: string | null
          created_at: string
          order_item_id: string
          status: string
          supplier_id: string | null
          supplier_order_ref: string | null
          supplier_product_ref: string | null
          supplier_shipping_cents: number | null
          supplier_unit_cost_cents: number | null
          supplier_variant_ref: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          authorized_at?: string | null
          authorized_by?: string | null
          created_at?: string
          order_item_id: string
          status?: string
          supplier_id?: string | null
          supplier_order_ref?: string | null
          supplier_product_ref?: string | null
          supplier_shipping_cents?: number | null
          supplier_unit_cost_cents?: number | null
          supplier_variant_ref?: string | null
          updated_at?: string
        }
        Update: {
          authorized_at?: string | null
          authorized_by?: string | null
          created_at?: string
          order_item_id?: string
          status?: string
          supplier_id?: string | null
          supplier_order_ref?: string | null
          supplier_product_ref?: string | null
          supplier_shipping_cents?: number | null
          supplier_unit_cost_cents?: number | null
          supplier_variant_ref?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bazaar_order_item_fulfillments_order_item_id_fkey"
            columns: ["order_item_id"]
            isOneToOne: true
            referencedRelation: "bazaar_order_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bazaar_order_item_fulfillments_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "bazaar_suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      bazaar_order_items: {
        Row: {
          created_at: string
          id: string
          image_url: string | null
          line_total_cents: number
          order_id: string
          product_id: string
          quantity: number
          sku: string
          title: string
          unit_price_cents: number
          variant_id: string
          variant_label: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          image_url?: string | null
          line_total_cents: number
          order_id: string
          product_id: string
          quantity: number
          sku?: string
          title: string
          unit_price_cents: number
          variant_id: string
          variant_label?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          image_url?: string | null
          line_total_cents?: number
          order_id?: string
          product_id?: string
          quantity?: number
          sku?: string
          title?: string
          unit_price_cents?: number
          variant_id?: string
          variant_label?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bazaar_order_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "bazaar_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bazaar_order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "bazaar_products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bazaar_order_items_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "bazaar_product_variants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fk_bazaar_order_items_product_variant"
            columns: ["variant_id", "product_id"]
            isOneToOne: false
            referencedRelation: "bazaar_product_variants"
            referencedColumns: ["id", "product_id"]
          },
        ]
      }
      bazaar_order_private_details: {
        Row: {
          created_at: string
          idempotency_key: string
          landed_cost_cents: number | null
          order_id: string
          profit_cents: number | null
          stripe_checkout_session_id: string | null
          stripe_payment_intent_id: string | null
          updated_at: string
          validation_snapshot: NonNullable<Json>
          verified_amount_cents: number | null
          verified_currency: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          idempotency_key: string
          landed_cost_cents?: number | null
          order_id: string
          profit_cents?: number | null
          stripe_checkout_session_id?: string | null
          stripe_payment_intent_id?: string | null
          updated_at?: string
          validation_snapshot?: NonNullable<Json>
          verified_amount_cents?: number | null
          verified_currency?: string | null
        }
        Update: {
          created_at?: string
          idempotency_key?: string
          landed_cost_cents?: number | null
          order_id?: string
          profit_cents?: number | null
          stripe_checkout_session_id?: string | null
          stripe_payment_intent_id?: string | null
          updated_at?: string
          validation_snapshot?: NonNullable<Json>
          verified_amount_cents?: number | null
          verified_currency?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bazaar_order_private_details_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "bazaar_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      bazaar_order_refunds: {
        Row: {
          amount_cents: number
          cancel_order: boolean
          confirmed_at: string | null
          created_at: string
          failure: string | null
          id: string
          order_id: string
          reason: string
          requested_by: string
          restocked: boolean
          state: string
          stripe_refund_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          cancel_order?: boolean
          confirmed_at?: string | null
          created_at?: string
          failure?: string | null
          id?: string
          order_id: string
          reason: string
          requested_by: string
          restocked?: boolean
          state?: string
          stripe_refund_id?: string | null
        }
        Update: {
          amount_cents?: number
          cancel_order?: boolean
          confirmed_at?: string | null
          created_at?: string
          failure?: string | null
          id?: string
          order_id?: string
          reason?: string
          requested_by?: string
          restocked?: boolean
          state?: string
          stripe_refund_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bazaar_order_refunds_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "bazaar_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      bazaar_order_shipments: {
        Row: {
          carrier: string
          delivered_at: string | null
          delivered_by: string | null
          order_id: string
          shipped_at: string
          shipped_by: string
          tracking_number: string
        }
        ComputedFields: never
        Insert: {
          carrier: string
          delivered_at?: string | null
          delivered_by?: string | null
          order_id: string
          shipped_at?: string
          shipped_by: string
          tracking_number: string
        }
        Update: {
          carrier?: string
          delivered_at?: string | null
          delivered_by?: string | null
          order_id?: string
          shipped_at?: string
          shipped_by?: string
          tracking_number?: string
        }
        Relationships: [
          {
            foreignKeyName: "bazaar_order_shipments_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "bazaar_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      bazaar_orders: {
        Row: {
          buyer_id: string
          created_at: string
          currency: string
          environment: string
          id: string
          order_number: string
          paid_at: string | null
          shipping_cents: number
          shipping_city: string | null
          shipping_country: string | null
          shipping_line1: string | null
          shipping_line2: string | null
          shipping_name: string | null
          shipping_phone: string | null
          shipping_postal_code: string | null
          shipping_region: string | null
          source: string
          status: string
          store_id: string
          subtotal_cents: number
          tax_calculation_status: string
          tax_cents: number
          tax_country: string | null
          tax_jurisdiction: string
          tax_provider: string
          tax_rate_bps: number
          tax_reconciliation_status: string
          tax_ruleset_version: string
          tax_state: string | null
          taxable_subtotal_cents: number
          total_cents: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          buyer_id: string
          created_at?: string
          currency: string
          environment: string
          id?: string
          order_number?: string
          paid_at?: string | null
          shipping_cents?: number
          shipping_city?: string | null
          shipping_country?: string | null
          shipping_line1?: string | null
          shipping_line2?: string | null
          shipping_name?: string | null
          shipping_phone?: string | null
          shipping_postal_code?: string | null
          shipping_region?: string | null
          source: string
          status?: string
          store_id: string
          subtotal_cents: number
          tax_calculation_status: string
          tax_cents?: number
          tax_country?: string | null
          tax_jurisdiction: string
          tax_provider: string
          tax_rate_bps?: number
          tax_reconciliation_status?: string
          tax_ruleset_version?: string
          tax_state?: string | null
          taxable_subtotal_cents?: number
          total_cents: number
          updated_at?: string
        }
        Update: {
          buyer_id?: string
          created_at?: string
          currency?: string
          environment?: string
          id?: string
          order_number?: string
          paid_at?: string | null
          shipping_cents?: number
          shipping_city?: string | null
          shipping_country?: string | null
          shipping_line1?: string | null
          shipping_line2?: string | null
          shipping_name?: string | null
          shipping_phone?: string | null
          shipping_postal_code?: string | null
          shipping_region?: string | null
          source?: string
          status?: string
          store_id?: string
          subtotal_cents?: number
          tax_calculation_status?: string
          tax_cents?: number
          tax_country?: string | null
          tax_jurisdiction?: string
          tax_provider?: string
          tax_rate_bps?: number
          tax_reconciliation_status?: string
          tax_ruleset_version?: string
          tax_state?: string | null
          taxable_subtotal_cents?: number
          total_cents?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bazaar_orders_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "bazaar_stores"
            referencedColumns: ["id"]
          },
        ]
      }
      bazaar_payment_release: {
        Row: {
          id: boolean
          live_enabled: boolean
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          id?: boolean
          live_enabled?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          id?: boolean
          live_enabled?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      bazaar_payment_release_history: {
        Row: {
          changed_at: string
          changed_by: string
          id: number
          live_enabled: boolean
          note: string
        }
        ComputedFields: never
        Insert: {
          changed_at?: string
          changed_by: string
          id?: never
          live_enabled: boolean
          note: string
        }
        Update: {
          changed_at?: string
          changed_by?: string
          id?: never
          live_enabled?: boolean
          note?: string
        }
        Relationships: []
      }
      bazaar_pricing_rules: {
        Row: {
          created_at: string
          fee_fixed_cents: number
          fee_percent: number
          id: string
          markup_fixed_cents: number
          markup_percent: number
          min_margin_percent: number
          min_profit_cents: number
          other_cost_cents: number
          product_id: string | null
          round_to_cents: number
          scope: string
          shipping_cost_cents: number
          supplier_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          fee_fixed_cents?: number
          fee_percent?: number
          id?: string
          markup_fixed_cents?: number
          markup_percent?: number
          min_margin_percent?: number
          min_profit_cents?: number
          other_cost_cents?: number
          product_id?: string | null
          round_to_cents?: number
          scope: string
          shipping_cost_cents?: number
          supplier_id?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          fee_fixed_cents?: number
          fee_percent?: number
          id?: string
          markup_fixed_cents?: number
          markup_percent?: number
          min_margin_percent?: number
          min_profit_cents?: number
          other_cost_cents?: number
          product_id?: string | null
          round_to_cents?: number
          scope?: string
          shipping_cost_cents?: number
          supplier_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bazaar_pricing_rules_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "bazaar_products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bazaar_pricing_rules_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "bazaar_suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      bazaar_product_variants: {
        Row: {
          compare_at_cents: number | null
          created_at: string
          id: string
          is_active: boolean
          options: NonNullable<Json>
          price_cents: number
          product_id: string
          quantity: number
          sku: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          compare_at_cents?: number | null
          created_at?: string
          id?: string
          is_active?: boolean
          options?: NonNullable<Json>
          price_cents: number
          product_id: string
          quantity?: number
          sku?: string | null
          updated_at?: string
        }
        Update: {
          compare_at_cents?: number | null
          created_at?: string
          id?: string
          is_active?: boolean
          options?: NonNullable<Json>
          price_cents?: number
          product_id?: string
          quantity?: number
          sku?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bazaar_product_variants_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "bazaar_products"
            referencedColumns: ["id"]
          },
        ]
      }
      bazaar_product_view_days: {
        Row: {
          product_id: string
          view_date: string
          views: number
        }
        ComputedFields: never
        Insert: {
          product_id: string
          view_date?: string
          views?: number
        }
        Update: {
          product_id?: string
          view_date?: string
          views?: number
        }
        Relationships: [
          {
            foreignKeyName: "bazaar_product_view_days_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "bazaar_products"
            referencedColumns: ["id"]
          },
        ]
      }
      bazaar_products: {
        Row: {
          brand: string | null
          condition: string
          created_at: string
          department: string | null
          description: string | null
          id: string
          images: string[]
          model: string | null
          published_at: string | null
          specifications: NonNullable<Json>
          status: string
          store_id: string
          subcategory: string | null
          title: string
          updated_at: string
          video_url: string | null
        }
        ComputedFields: never
        Insert: {
          brand?: string | null
          condition?: string
          created_at?: string
          department?: string | null
          description?: string | null
          id?: string
          images?: string[]
          model?: string | null
          published_at?: string | null
          specifications?: NonNullable<Json>
          status?: string
          store_id: string
          subcategory?: string | null
          title: string
          updated_at?: string
          video_url?: string | null
        }
        Update: {
          brand?: string | null
          condition?: string
          created_at?: string
          department?: string | null
          description?: string | null
          id?: string
          images?: string[]
          model?: string | null
          published_at?: string | null
          specifications?: NonNullable<Json>
          status?: string
          store_id?: string
          subcategory?: string | null
          title?: string
          updated_at?: string
          video_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bazaar_products_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "bazaar_stores"
            referencedColumns: ["id"]
          },
        ]
      }
      bazaar_scan_coordinator: {
        Row: {
          checkpoint: NonNullable<Json>
          cron_token: string
          current_category_id: string | null
          heartbeat_at: string | null
          last_error: string | null
          last_run_at: string | null
          last_run_processed: number
          lease_owner: string | null
          lease_until: string | null
          status: string
          supplier_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          checkpoint?: NonNullable<Json>
          cron_token?: string
          current_category_id?: string | null
          heartbeat_at?: string | null
          last_error?: string | null
          last_run_at?: string | null
          last_run_processed?: number
          lease_owner?: string | null
          lease_until?: string | null
          status?: string
          supplier_id: string
          updated_at?: string
        }
        Update: {
          checkpoint?: NonNullable<Json>
          cron_token?: string
          current_category_id?: string | null
          heartbeat_at?: string | null
          last_error?: string | null
          last_run_at?: string | null
          last_run_processed?: number
          lease_owner?: string | null
          lease_until?: string | null
          status?: string
          supplier_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bazaar_scan_coordinator_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: true
            referencedRelation: "bazaar_suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      bazaar_scan_outcomes: {
        Row: {
          attempts: number
          category_id: string | null
          category_top: string
          outcome: string
          product_id: string | null
          reason: string | null
          supplier_id: string
          supplier_item_ref: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          category_id?: string | null
          category_top: string
          outcome: string
          product_id?: string | null
          reason?: string | null
          supplier_id: string
          supplier_item_ref: string
          updated_at?: string
        }
        Update: {
          attempts?: number
          category_id?: string | null
          category_top?: string
          outcome?: string
          product_id?: string | null
          reason?: string | null
          supplier_id?: string
          supplier_item_ref?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bazaar_scan_outcomes_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "bazaar_suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      bazaar_store_members: {
        Row: {
          created_at: string
          id: string
          role: string
          store_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: string
          store_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: string
          store_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bazaar_store_members_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "bazaar_stores"
            referencedColumns: ["id"]
          },
        ]
      }
      bazaar_stores: {
        Row: {
          application_notes: string | null
          category: string | null
          cover_url: string | null
          created_at: string
          description: string | null
          id: string
          logo_url: string | null
          name: string
          owner_id: string
          processing_days: number | null
          published_at: string | null
          return_policy: string | null
          review_notes: string | null
          shipping_policy: string | null
          slug: string
          status: string
          store_type: string
          updated_at: string
          verification_status: string
        }
        ComputedFields: never
        Insert: {
          application_notes?: string | null
          category?: string | null
          cover_url?: string | null
          created_at?: string
          description?: string | null
          id?: string
          logo_url?: string | null
          name: string
          owner_id: string
          processing_days?: number | null
          published_at?: string | null
          return_policy?: string | null
          review_notes?: string | null
          shipping_policy?: string | null
          slug: string
          status?: string
          store_type?: string
          updated_at?: string
          verification_status?: string
        }
        Update: {
          application_notes?: string | null
          category?: string | null
          cover_url?: string | null
          created_at?: string
          description?: string | null
          id?: string
          logo_url?: string | null
          name?: string
          owner_id?: string
          processing_days?: number | null
          published_at?: string | null
          return_policy?: string | null
          review_notes?: string | null
          shipping_policy?: string | null
          slug?: string
          status?: string
          store_type?: string
          updated_at?: string
          verification_status?: string
        }
        Relationships: []
      }
      bazaar_supplier_automation: {
        Row: {
          auto_order: boolean
          auto_pay: boolean
          supplier_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          auto_order?: boolean
          auto_pay?: boolean
          supplier_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          auto_order?: boolean
          auto_pay?: boolean
          supplier_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bazaar_supplier_automation_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: true
            referencedRelation: "bazaar_suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      bazaar_supplier_capability_checks: {
        Row: {
          balance_cents: number | null
          can_order: boolean
          can_pay: boolean
          checked_at: string
          detail: string
          id: number
          supplier_id: string
        }
        ComputedFields: never
        Insert: {
          balance_cents?: number | null
          can_order: boolean
          can_pay: boolean
          checked_at?: string
          detail: string
          id?: never
          supplier_id: string
        }
        Update: {
          balance_cents?: number | null
          can_order?: boolean
          can_pay?: boolean
          checked_at?: string
          detail?: string
          id?: never
          supplier_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bazaar_supplier_capability_checks_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "bazaar_suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      bazaar_supplier_credentials: {
        Row: {
          access_expires_at: string | null
          access_token_ciphertext: string | null
          key_version: number
          last_error: string | null
          last_login_at: string | null
          last_refresh_at: string | null
          refresh_expires_at: string | null
          refresh_lock_owner: string | null
          refresh_lock_until: string | null
          refresh_token_ciphertext: string | null
          supplier_id: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          access_expires_at?: string | null
          access_token_ciphertext?: string | null
          key_version?: number
          last_error?: string | null
          last_login_at?: string | null
          last_refresh_at?: string | null
          refresh_expires_at?: string | null
          refresh_lock_owner?: string | null
          refresh_lock_until?: string | null
          refresh_token_ciphertext?: string | null
          supplier_id: string
          updated_at?: string
          version?: number
        }
        Update: {
          access_expires_at?: string | null
          access_token_ciphertext?: string | null
          key_version?: number
          last_error?: string | null
          last_login_at?: string | null
          last_refresh_at?: string | null
          refresh_expires_at?: string | null
          refresh_lock_owner?: string | null
          refresh_lock_until?: string | null
          refresh_token_ciphertext?: string | null
          supplier_id?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "bazaar_supplier_credentials_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: true
            referencedRelation: "bazaar_suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      bazaar_supplier_events: {
        Row: {
          actor: string | null
          created_at: string
          details: NonNullable<Json>
          event_type: string
          id: string
          link_id: string | null
          supplier_id: string | null
        }
        ComputedFields: never
        Insert: {
          actor?: string | null
          created_at?: string
          details?: NonNullable<Json>
          event_type: string
          id?: string
          link_id?: string | null
          supplier_id?: string | null
        }
        Update: {
          actor?: string | null
          created_at?: string
          details?: NonNullable<Json>
          event_type?: string
          id?: string
          link_id?: string | null
          supplier_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bazaar_supplier_events_link_id_fkey"
            columns: ["link_id"]
            isOneToOne: false
            referencedRelation: "bazaar_supplier_product_links"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bazaar_supplier_events_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "bazaar_suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      bazaar_supplier_orders: {
        Row: {
          actual_payment_fee_cents: number | null
          attempts: number
          carrier: string | null
          charge_cents: number | null
          created_at: string
          delivered_at: string | null
          expected_profit_cents: number
          held_reason: string | null
          id: string
          last_error: string | null
          next_attempt_at: string
          order_id: string
          other_cost_cents: number | null
          paid_at: string | null
          payment_group_ref: string | null
          payment_ref: string | null
          quoted_cost_cents: number
          reference: string
          shipped_at: string | null
          stage: string
          supplier_id: string
          supplier_order_ref: string | null
          tracking_number: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          actual_payment_fee_cents?: number | null
          attempts?: number
          carrier?: string | null
          charge_cents?: number | null
          created_at?: string
          delivered_at?: string | null
          expected_profit_cents: number
          held_reason?: string | null
          id?: string
          last_error?: string | null
          next_attempt_at?: string
          order_id: string
          other_cost_cents?: number | null
          paid_at?: string | null
          payment_group_ref?: string | null
          payment_ref?: string | null
          quoted_cost_cents: number
          reference: string
          shipped_at?: string | null
          stage?: string
          supplier_id: string
          supplier_order_ref?: string | null
          tracking_number?: string | null
          updated_at?: string
        }
        Update: {
          actual_payment_fee_cents?: number | null
          attempts?: number
          carrier?: string | null
          charge_cents?: number | null
          created_at?: string
          delivered_at?: string | null
          expected_profit_cents?: number
          held_reason?: string | null
          id?: string
          last_error?: string | null
          next_attempt_at?: string
          order_id?: string
          other_cost_cents?: number | null
          paid_at?: string | null
          payment_group_ref?: string | null
          payment_ref?: string | null
          quoted_cost_cents?: number
          reference?: string
          shipped_at?: string | null
          stage?: string
          supplier_id?: string
          supplier_order_ref?: string | null
          tracking_number?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bazaar_supplier_orders_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "bazaar_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bazaar_supplier_orders_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "bazaar_suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      bazaar_supplier_payments: {
        Row: {
          amount_cents: number
          note: string | null
          reserved_at: string
          settled_at: string | null
          state: string
          supplier_id: string
          supplier_order_id: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          note?: string | null
          reserved_at?: string
          settled_at?: string | null
          state: string
          supplier_id: string
          supplier_order_id: string
        }
        Update: {
          amount_cents?: number
          note?: string | null
          reserved_at?: string
          settled_at?: string | null
          state?: string
          supplier_id?: string
          supplier_order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bazaar_supplier_payments_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "bazaar_suppliers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bazaar_supplier_payments_supplier_order_id_fkey"
            columns: ["supplier_order_id"]
            isOneToOne: true
            referencedRelation: "bazaar_supplier_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      bazaar_supplier_product_links: {
        Row: {
          below_floor: boolean
          computed_price_cents: number | null
          created_at: string
          currency: string
          id: string
          last_synced_at: string | null
          margin_cents: number | null
          price_override_cents: number | null
          product_id: string
          review_status: string
          reviewed_at: string | null
          reviewed_by: string | null
          supplier_cost_cents: number
          supplier_id: string
          supplier_item_ref: string
          supplier_sku: string | null
          supplier_stock: number | null
          sync_status: string
          updated_at: string
          variant_id: string
        }
        ComputedFields: never
        Insert: {
          below_floor?: boolean
          computed_price_cents?: number | null
          created_at?: string
          currency?: string
          id?: string
          last_synced_at?: string | null
          margin_cents?: number | null
          price_override_cents?: number | null
          product_id: string
          review_status?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          supplier_cost_cents: number
          supplier_id: string
          supplier_item_ref: string
          supplier_sku?: string | null
          supplier_stock?: number | null
          sync_status?: string
          updated_at?: string
          variant_id: string
        }
        Update: {
          below_floor?: boolean
          computed_price_cents?: number | null
          created_at?: string
          currency?: string
          id?: string
          last_synced_at?: string | null
          margin_cents?: number | null
          price_override_cents?: number | null
          product_id?: string
          review_status?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          supplier_cost_cents?: number
          supplier_id?: string
          supplier_item_ref?: string
          supplier_sku?: string | null
          supplier_stock?: number | null
          sync_status?: string
          updated_at?: string
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bazaar_supplier_product_links_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "bazaar_products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bazaar_supplier_product_links_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "bazaar_suppliers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bazaar_supplier_product_links_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: true
            referencedRelation: "bazaar_product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      bazaar_supplier_sync_jobs: {
        Row: {
          error: string | null
          finished_at: string | null
          id: string
          items_changed: number
          items_seen: number
          kind: string
          started_at: string
          started_by: string | null
          status: string
          supplier_id: string
        }
        ComputedFields: never
        Insert: {
          error?: string | null
          finished_at?: string | null
          id?: string
          items_changed?: number
          items_seen?: number
          kind: string
          started_at?: string
          started_by?: string | null
          status?: string
          supplier_id: string
        }
        Update: {
          error?: string | null
          finished_at?: string | null
          id?: string
          items_changed?: number
          items_seen?: number
          kind?: string
          started_at?: string
          started_by?: string | null
          status?: string
          supplier_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "bazaar_supplier_sync_jobs_supplier_id_fkey"
            columns: ["supplier_id"]
            isOneToOne: false
            referencedRelation: "bazaar_suppliers"
            referencedColumns: ["id"]
          },
        ]
      }
      bazaar_suppliers: {
        Row: {
          created_at: string
          delivery_max_days: number
          delivery_min_days: number
          id: string
          is_demo: boolean
          kind: string
          name: string
          notes: string | null
          stale_after_hours: number
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          delivery_max_days?: number
          delivery_min_days?: number
          id?: string
          is_demo?: boolean
          kind: string
          name: string
          notes?: string | null
          stale_after_hours?: number
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          delivery_max_days?: number
          delivery_min_days?: number
          id?: string
          is_demo?: boolean
          kind?: string
          name?: string
          notes?: string | null
          stale_after_hours?: number
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      beta_access_requests: {
        Row: {
          created_at: string
          email: string
          id: string
          ip_hash: string | null
          message: string | null
          name: string | null
          role: string | null
          status: string
          updated_at: string
          user_agent: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          ip_hash?: string | null
          message?: string | null
          name?: string | null
          role?: string | null
          status?: string
          updated_at?: string
          user_agent?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          ip_hash?: string | null
          message?: string | null
          name?: string | null
          role?: string | null
          status?: string
          updated_at?: string
          user_agent?: string | null
        }
        Relationships: []
      }
      beta_account_grants: {
        Row: {
          credential_epoch: string
          expires_at: string
          invite_id: string | null
          user_id: string
          via: string
        }
        ComputedFields: never
        Insert: {
          credential_epoch: string
          expires_at: string
          invite_id?: string | null
          user_id: string
          via: string
        }
        Update: {
          credential_epoch?: string
          expires_at?: string
          invite_id?: string | null
          user_id?: string
          via?: string
        }
        Relationships: [
          {
            foreignKeyName: "beta_account_grants_invite_id_fkey"
            columns: ["invite_id"]
            isOneToOne: false
            referencedRelation: "beta_invites"
            referencedColumns: ["id"]
          },
        ]
      }
      beta_feedback: {
        Row: {
          category: string
          created_at: string
          id: string
          message: string
          page_path: string | null
          status: string
          user_agent: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          category: string
          created_at?: string
          id?: string
          message: string
          page_path?: string | null
          status?: string
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          category?: string
          created_at?: string
          id?: string
          message?: string
          page_path?: string | null
          status?: string
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      beta_invites: {
        Row: {
          active: boolean
          code: string
          created_at: string
          created_by: string | null
          id: string
          label: string | null
          last_used_at: string | null
          max_uses: number
          updated_at: string
          use_count: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          code: string
          created_at?: string
          created_by?: string | null
          id?: string
          label?: string | null
          last_used_at?: string | null
          max_uses?: number
          updated_at?: string
          use_count?: number
        }
        Update: {
          active?: boolean
          code?: string
          created_at?: string
          created_by?: string | null
          id?: string
          label?: string | null
          last_used_at?: string | null
          max_uses?: number
          updated_at?: string
          use_count?: number
        }
        Relationships: []
      }
      beta_runtime_config: {
        Row: {
          credential_epoch: string
          enabled: boolean
          id: boolean
        }
        ComputedFields: never
        Insert: {
          credential_epoch?: string
          enabled?: boolean
          id?: boolean
        }
        Update: {
          credential_epoch?: string
          enabled?: boolean
          id?: boolean
        }
        Relationships: []
      }
      break_slots: {
        Row: {
          amount: number
          assigned_at: string | null
          buyer_id: string
          buyer_username: string
          character_label: string | null
          created_at: string
          held_until: string | null
          id: string
          order_id: string | null
          released_at: string | null
          slot_number: number | null
          stream_id: string
          team_label: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          assigned_at?: string | null
          buyer_id: string
          buyer_username: string
          character_label?: string | null
          created_at?: string
          held_until?: string | null
          id?: string
          order_id?: string | null
          released_at?: string | null
          slot_number?: number | null
          stream_id: string
          team_label?: string | null
        }
        Update: {
          amount?: number
          assigned_at?: string | null
          buyer_id?: string
          buyer_username?: string
          character_label?: string | null
          created_at?: string
          held_until?: string | null
          id?: string
          order_id?: string | null
          released_at?: string | null
          slot_number?: number | null
          stream_id?: string
          team_label?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "break_slots_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      break_wheel_draws: {
        Row: {
          dismissed_at: string | null
          ends_at: string
          host_id: string
          id: string
          order_id: string | null
          outcome: string | null
          preview: boolean
          request_id: string
          settled_at: string | null
          slot_label: string
          slot_number: number
          slots: NonNullable<Json>
          started_at: string
          stream_id: string
          winner_id: string | null
          winner_username: string
        }
        ComputedFields: never
        Insert: {
          dismissed_at?: string | null
          ends_at: string
          host_id: string
          id?: string
          order_id?: string | null
          outcome?: string | null
          preview: boolean
          request_id: string
          settled_at?: string | null
          slot_label: string
          slot_number: number
          slots: NonNullable<Json>
          started_at?: string
          stream_id: string
          winner_id?: string | null
          winner_username: string
        }
        Update: {
          dismissed_at?: string | null
          ends_at?: string
          host_id?: string
          id?: string
          order_id?: string | null
          outcome?: string | null
          preview?: boolean
          request_id?: string
          settled_at?: string | null
          slot_label?: string
          slot_number?: number
          slots?: NonNullable<Json>
          started_at?: string
          stream_id?: string
          winner_id?: string | null
          winner_username?: string
        }
        Relationships: []
      }
      broadcast_stats_settings: {
        Row: {
          id: boolean
          tracking_since: string
        }
        ComputedFields: never
        Insert: {
          id?: boolean
          tracking_since?: string
        }
        Update: {
          id?: boolean
          tracking_since?: string
        }
        Relationships: []
      }
      buyer_fee_label_history: {
        Row: {
          after: NonNullable<Json>
          before: NonNullable<Json>
          changed_at: string
          changed_by: string
          id: number
        }
        ComputedFields: never
        Insert: {
          after: NonNullable<Json>
          before: NonNullable<Json>
          changed_at?: string
          changed_by: string
          id?: never
        }
        Update: {
          after?: NonNullable<Json>
          before?: NonNullable<Json>
          changed_at?: string
          changed_by?: string
          id?: never
        }
        Relationships: []
      }
      buyer_fee_label_settings: {
        Row: {
          compliance_confirmed_at: string | null
          compliance_note: string | null
          id: boolean
          label: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          compliance_confirmed_at?: string | null
          compliance_note?: string | null
          id?: boolean
          label?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          compliance_confirmed_at?: string | null
          compliance_note?: string | null
          id?: boolean
          label?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      buyer_payment_methods: {
        Row: {
          brand: string | null
          created_at: string
          exp_month: number | null
          exp_year: number | null
          id: string
          is_default: boolean
          last4: string | null
          stripe_customer_id: string
          stripe_payment_method_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          brand?: string | null
          created_at?: string
          exp_month?: number | null
          exp_year?: number | null
          id?: string
          is_default?: boolean
          last4?: string | null
          stripe_customer_id: string
          stripe_payment_method_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          brand?: string | null
          created_at?: string
          exp_month?: number | null
          exp_year?: number | null
          id?: string
          is_default?: boolean
          last4?: string | null
          stripe_customer_id?: string
          stripe_payment_method_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      buyer_restrictions: {
        Row: {
          active: boolean
          cents_limit: number | null
          cleared_at: string | null
          cleared_by: string | null
          created_at: string
          created_by: string | null
          expires_at: string | null
          id: string
          kind: string
          reason: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          cents_limit?: number | null
          cleared_at?: string | null
          cleared_by?: string | null
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          id?: string
          kind: string
          reason: string
          user_id: string
        }
        Update: {
          active?: boolean
          cents_limit?: number | null
          cleared_at?: string | null
          cleared_by?: string | null
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          id?: string
          kind?: string
          reason?: string
          user_id?: string
        }
        Relationships: []
      }
      buyer_review_queue: {
        Row: {
          buyer_id: string
          created_at: string
          id: string
          reason: string
          resolution_notes: string | null
          resolved_at: string | null
          resolved_by: string | null
          status: string
          unpaid_strikes: number
        }
        ComputedFields: never
        Insert: {
          buyer_id: string
          created_at?: string
          id?: string
          reason: string
          resolution_notes?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          unpaid_strikes?: number
        }
        Update: {
          buyer_id?: string
          created_at?: string
          id?: string
          reason?: string
          resolution_notes?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          unpaid_strikes?: number
        }
        Relationships: []
      }
      buyer_risk_signals: {
        Row: {
          created_at: string
          id: string
          kind: string
          metadata: NonNullable<Json>
          ref_id: string | null
          ref_table: string | null
          seller_id: string | null
          severity_weight: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          kind: string
          metadata?: NonNullable<Json>
          ref_id?: string | null
          ref_table?: string | null
          seller_id?: string | null
          severity_weight?: number
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          kind?: string
          metadata?: NonNullable<Json>
          ref_id?: string | null
          ref_table?: string | null
          seller_id?: string | null
          severity_weight?: number
          user_id?: string
        }
        Relationships: []
      }
      card_identities: {
        Row: {
          ai_reference_image_url: string | null
          category: string
          confidence_score: number | null
          created_at: string
          external_ids: NonNullable<Json>
          fingerprint: string
          grade: string | null
          grading_company: string | null
          id: string
          image_source: string | null
          image_url: string | null
          is_rookie: boolean
          language: string | null
          last_price_sync: string | null
          manufacturer: string | null
          market_value_cents: number | null
          name: string
          number: string | null
          owner_count: number
          player: string | null
          price_currency: string
          price_source: string | null
          provider_keys: string[]
          rarity: string | null
          set_code: string | null
          set_name: string | null
          team: string | null
          updated_at: string
          variant: string | null
          verification_status: string
          year: number | null
        }
        ComputedFields: never
        Insert: {
          ai_reference_image_url?: string | null
          category: string
          confidence_score?: number | null
          created_at?: string
          external_ids?: NonNullable<Json>
          fingerprint: string
          grade?: string | null
          grading_company?: string | null
          id?: string
          image_source?: string | null
          image_url?: string | null
          is_rookie?: boolean
          language?: string | null
          last_price_sync?: string | null
          manufacturer?: string | null
          market_value_cents?: number | null
          name: string
          number?: string | null
          owner_count?: number
          player?: string | null
          price_currency?: string
          price_source?: string | null
          provider_keys?: string[]
          rarity?: string | null
          set_code?: string | null
          set_name?: string | null
          team?: string | null
          updated_at?: string
          variant?: string | null
          verification_status?: string
          year?: number | null
        }
        Update: {
          ai_reference_image_url?: string | null
          category?: string
          confidence_score?: number | null
          created_at?: string
          external_ids?: NonNullable<Json>
          fingerprint?: string
          grade?: string | null
          grading_company?: string | null
          id?: string
          image_source?: string | null
          image_url?: string | null
          is_rookie?: boolean
          language?: string | null
          last_price_sync?: string | null
          manufacturer?: string | null
          market_value_cents?: number | null
          name?: string
          number?: string | null
          owner_count?: number
          player?: string | null
          price_currency?: string
          price_source?: string | null
          provider_keys?: string[]
          rarity?: string | null
          set_code?: string | null
          set_name?: string | null
          team?: string | null
          updated_at?: string
          variant?: string | null
          verification_status?: string
          year?: number | null
        }
        Relationships: []
      }
      card_images: {
        Row: {
          created_at: string
          id: string
          identity_id: string
          is_primary: boolean
          quality_score: number | null
          source: string
          uploaded_by: string | null
          url: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          identity_id: string
          is_primary?: boolean
          quality_score?: number | null
          source: string
          uploaded_by?: string | null
          url: string
        }
        Update: {
          created_at?: string
          id?: string
          identity_id?: string
          is_primary?: boolean
          quality_score?: number | null
          source?: string
          uploaded_by?: string | null
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "card_images_identity_id_fkey"
            columns: ["identity_id"]
            isOneToOne: false
            referencedRelation: "card_identities"
            referencedColumns: ["id"]
          },
        ]
      }
      card_price_cache: {
        Row: {
          card_key: string
          expires_at: string
          payload: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          card_key: string
          expires_at: string
          payload: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          card_key?: string
          expires_at?: string
          payload?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: []
      }
      card_price_history: {
        Row: {
          captured_at: string
          card_key: string
          currency: string
          id: string
          last_sold_price: number | null
          market_price: number | null
          mid: number | null
          name: string
          payload: NonNullable<Json>
          price_high: number | null
          price_low: number | null
          source: string | null
          tcg_number: string | null
          tcg_set: string | null
        }
        ComputedFields: never
        Insert: {
          captured_at?: string
          card_key: string
          currency?: string
          id?: string
          last_sold_price?: number | null
          market_price?: number | null
          mid?: number | null
          name: string
          payload?: NonNullable<Json>
          price_high?: number | null
          price_low?: number | null
          source?: string | null
          tcg_number?: string | null
          tcg_set?: string | null
        }
        Update: {
          captured_at?: string
          card_key?: string
          currency?: string
          id?: string
          last_sold_price?: number | null
          market_price?: number | null
          mid?: number | null
          name?: string
          payload?: NonNullable<Json>
          price_high?: number | null
          price_low?: number | null
          source?: string | null
          tcg_number?: string | null
          tcg_set?: string | null
        }
        Relationships: []
      }
      card_scans: {
        Row: {
          cards_detected: number
          chosen_source: string | null
          created_at: string
          duration_ms: number | null
          error_message: string | null
          id: string
          language: string | null
          match_candidates: Json | null
          multi: boolean
          price_sources: Json | null
          source: string | null
          status: string
          top_name: string | null
          top_set: string | null
          top_value: number | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          cards_detected?: number
          chosen_source?: string | null
          created_at?: string
          duration_ms?: number | null
          error_message?: string | null
          id?: string
          language?: string | null
          match_candidates?: Json | null
          multi?: boolean
          price_sources?: Json | null
          source?: string | null
          status?: string
          top_name?: string | null
          top_set?: string | null
          top_value?: number | null
          user_id: string
        }
        Update: {
          cards_detected?: number
          chosen_source?: string | null
          created_at?: string
          duration_ms?: number | null
          error_message?: string | null
          id?: string
          language?: string | null
          match_candidates?: Json | null
          multi?: boolean
          price_sources?: Json | null
          source?: string | null
          status?: string
          top_name?: string | null
          top_set?: string | null
          top_value?: number | null
          user_id?: string
        }
        Relationships: []
      }
      card_sets: {
        Row: {
          category: string
          created_at: string
          id: string
          printed_total: number
          release_date: string | null
          series: string | null
          set_code: string | null
          set_name: string
          total: number
        }
        ComputedFields: never
        Insert: {
          category?: string
          created_at?: string
          id?: string
          printed_total?: number
          release_date?: string | null
          series?: string | null
          set_code?: string | null
          set_name: string
          total?: number
        }
        Update: {
          category?: string
          created_at?: string
          id?: string
          printed_total?: number
          release_date?: string | null
          series?: string | null
          set_code?: string | null
          set_name?: string
          total?: number
        }
        Relationships: []
      }
      cart_items: {
        Row: {
          created_at: string
          id: string
          listing_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          listing_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          listing_id?: string
          user_id?: string
        }
        Relationships: []
      }
      cf_call_sessions: {
        Row: {
          created_at: string
          session_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          session_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          session_id?: string
          user_id?: string
        }
        Relationships: []
      }
      chat_group_config: {
        Row: {
          id: boolean
          member_limit: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          id?: boolean
          member_limit?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          id?: boolean
          member_limit?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      chat_group_members: {
        Row: {
          archived: boolean
          created_at: string
          group_id: string
          invited_by: string | null
          joined_at: string | null
          last_delivered_at: string | null
          last_read_at: string | null
          muted: boolean
          role: string
          status: string
          status_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          archived?: boolean
          created_at?: string
          group_id: string
          invited_by?: string | null
          joined_at?: string | null
          last_delivered_at?: string | null
          last_read_at?: string | null
          muted?: boolean
          role?: string
          status?: string
          status_at?: string
          user_id: string
        }
        Update: {
          archived?: boolean
          created_at?: string
          group_id?: string
          invited_by?: string | null
          joined_at?: string | null
          last_delivered_at?: string | null
          last_read_at?: string | null
          muted?: boolean
          role?: string
          status?: string
          status_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "chat_group_members_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "chat_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_group_message_history: {
        Row: {
          actor_id: string
          author_id: string
          created_at: string
          event: string
          group_id: string
          id: string
          message_id: string
          prev_content: string | null
          prev_share: Json | null
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          author_id: string
          created_at?: string
          event: string
          group_id: string
          id?: string
          message_id: string
          prev_content?: string | null
          prev_share?: Json | null
        }
        Update: {
          actor_id?: string
          author_id?: string
          created_at?: string
          event?: string
          group_id?: string
          id?: string
          message_id?: string
          prev_content?: string | null
          prev_share?: Json | null
        }
        Relationships: []
      }
      chat_group_messages: {
        Row: {
          attachment: Json | null
          content: string
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          edited_at: string | null
          group_id: string
          id: string
          kind: string
          mentions: string[]
          pinned_at: string | null
          pinned_by: string | null
          reactions_at: string | null
          reply_to_id: string | null
          sender_id: string
          sender_username: string
          share: Json | null
        }
        ComputedFields: never
        Insert: {
          attachment?: Json | null
          content: string
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          edited_at?: string | null
          group_id: string
          id?: string
          kind?: string
          mentions?: string[]
          pinned_at?: string | null
          pinned_by?: string | null
          reactions_at?: string | null
          reply_to_id?: string | null
          sender_id: string
          sender_username: string
          share?: Json | null
        }
        Update: {
          attachment?: Json | null
          content?: string
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          edited_at?: string | null
          group_id?: string
          id?: string
          kind?: string
          mentions?: string[]
          pinned_at?: string | null
          pinned_by?: string | null
          reactions_at?: string | null
          reply_to_id?: string | null
          sender_id?: string
          sender_username?: string
          share?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "chat_group_messages_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "chat_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_group_messages_reply_to_id_fkey"
            columns: ["reply_to_id"]
            isOneToOne: false
            referencedRelation: "chat_group_messages"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_group_privacy: {
        Row: {
          updated_at: string
          user_id: string
          who_can_add: string
        }
        ComputedFields: never
        Insert: {
          updated_at?: string
          user_id: string
          who_can_add?: string
        }
        Update: {
          updated_at?: string
          user_id?: string
          who_can_add?: string
        }
        Relationships: []
      }
      chat_group_reactions: {
        Row: {
          created_at: string
          emoji: string
          group_id: string
          message_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          emoji: string
          group_id: string
          message_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          emoji?: string
          group_id?: string
          message_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "chat_group_reactions_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "chat_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_group_reactions_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "chat_group_messages"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_groups: {
        Row: {
          closed_at: string | null
          created_at: string
          created_by: string
          description: string
          id: string
          name: string
          owner_id: string
          picture_path: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          closed_at?: string | null
          created_at?: string
          created_by: string
          description?: string
          id?: string
          name: string
          owner_id: string
          picture_path?: string | null
          updated_at?: string
        }
        Update: {
          closed_at?: string | null
          created_at?: string
          created_by?: string
          description?: string
          id?: string
          name?: string
          owner_id?: string
          picture_path?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      chat_messages: {
        Row: {
          audience: string
          content: string
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          id: string
          image_path: string | null
          image_reviewed_at: string | null
          image_reviewed_by: string | null
          image_status: string | null
          is_announcement: boolean
          is_hype: boolean
          is_system: boolean
          pinned_at: string | null
          pinned_by: string | null
          reply_to_id: string | null
          safety_flag: string | null
          stream_id: string
          user_id: string | null
          username: string
        }
        ComputedFields: never
        Insert: {
          audience?: string
          content: string
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          image_path?: string | null
          image_reviewed_at?: string | null
          image_reviewed_by?: string | null
          image_status?: string | null
          is_announcement?: boolean
          is_hype?: boolean
          is_system?: boolean
          pinned_at?: string | null
          pinned_by?: string | null
          reply_to_id?: string | null
          safety_flag?: string | null
          stream_id: string
          user_id?: string | null
          username: string
        }
        Update: {
          audience?: string
          content?: string
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          image_path?: string | null
          image_reviewed_at?: string | null
          image_reviewed_by?: string | null
          image_status?: string | null
          is_announcement?: boolean
          is_hype?: boolean
          is_system?: boolean
          pinned_at?: string | null
          pinned_by?: string | null
          reply_to_id?: string | null
          safety_flag?: string | null
          stream_id?: string
          user_id?: string | null
          username?: string
        }
        Relationships: [
          {
            foreignKeyName: "chat_messages_stream_id_fkey"
            columns: ["stream_id"]
            isOneToOne: false
            referencedRelation: "live_streams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_messages_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_messages_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "v_user_hold_status"
            referencedColumns: ["user_id"]
          },
        ]
      }
      checkout_verification_sessions: {
        Row: {
          created_at: string
          environment: string
          session_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          environment: string
          session_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          environment?: string
          session_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "checkout_verification_sessions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "checkout_verification_sessions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "v_user_hold_status"
            referencedColumns: ["user_id"]
          },
        ]
      }
      cj_lookup_usage: {
        Row: {
          hour_start: string
          updated_at: string
          used: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          hour_start: string
          updated_at?: string
          used?: number
          user_id: string
        }
        Update: {
          hour_start?: string
          updated_at?: string
          used?: number
          user_id?: string
        }
        Relationships: []
      }
      collection_goals: {
        Row: {
          category: string
          created_at: string
          id: string
          set_name: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          category: string
          created_at?: string
          id?: string
          set_name: string
          updated_at?: string
          user_id: string
        }
        Update: {
          category?: string
          created_at?: string
          id?: string
          set_name?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      collection_streaks: {
        Row: {
          created_at: string
          current_streak: number
          last_activity_date: string | null
          longest_streak: number
          total_activities: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          current_streak?: number
          last_activity_date?: string | null
          longest_streak?: number
          total_activities?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          current_streak?: number
          last_activity_date?: string | null
          longest_streak?: number
          total_activities?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      collection_wheel_slots: {
        Row: {
          color: string
          created_at: string
          credits: number
          icon: string
          id: string
          is_active: boolean
          label: string
          rarity: string
          reward_kind: string
          reward_slug: string | null
          sort_order: number
          updated_at: string
          weight: number
          xp: number
        }
        ComputedFields: never
        Insert: {
          color?: string
          created_at?: string
          credits?: number
          icon?: string
          id?: string
          is_active?: boolean
          label: string
          rarity?: string
          reward_kind?: string
          reward_slug?: string | null
          sort_order?: number
          updated_at?: string
          weight?: number
          xp?: number
        }
        Update: {
          color?: string
          created_at?: string
          credits?: number
          icon?: string
          id?: string
          is_active?: boolean
          label?: string
          rarity?: string
          reward_kind?: string
          reward_slug?: string | null
          sort_order?: number
          updated_at?: string
          weight?: number
          xp?: number
        }
        Relationships: []
      }
      collection_wheel_spins: {
        Row: {
          context_key: string
          context_label: string | null
          created_at: string
          credits: number
          icon: string
          id: string
          label: string
          rarity: string
          reward_kind: string
          reward_slug: string | null
          slot_id: string | null
          user_id: string
          xp: number
        }
        ComputedFields: never
        Insert: {
          context_key: string
          context_label?: string | null
          created_at?: string
          credits?: number
          icon?: string
          id?: string
          label?: string
          rarity?: string
          reward_kind?: string
          reward_slug?: string | null
          slot_id?: string | null
          user_id: string
          xp?: number
        }
        Update: {
          context_key?: string
          context_label?: string | null
          created_at?: string
          credits?: number
          icon?: string
          id?: string
          label?: string
          rarity?: string
          reward_kind?: string
          reward_slug?: string | null
          slot_id?: string | null
          user_id?: string
          xp?: number
        }
        Relationships: [
          {
            foreignKeyName: "collection_wheel_spins_slot_id_fkey"
            columns: ["slot_id"]
            isOneToOne: false
            referencedRelation: "collection_wheel_slots"
            referencedColumns: ["id"]
          },
        ]
      }
      communities: {
        Row: {
          category: string | null
          cover_url: string | null
          created_at: string
          description: string | null
          emoji: string | null
          id: string
          is_official: boolean
          member_count: number
          name: string
          post_count: number
          slug: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category?: string | null
          cover_url?: string | null
          created_at?: string
          description?: string | null
          emoji?: string | null
          id?: string
          is_official?: boolean
          member_count?: number
          name: string
          post_count?: number
          slug: string
          updated_at?: string
        }
        Update: {
          category?: string | null
          cover_url?: string | null
          created_at?: string
          description?: string | null
          emoji?: string | null
          id?: string
          is_official?: boolean
          member_count?: number
          name?: string
          post_count?: number
          slug?: string
          updated_at?: string
        }
        Relationships: []
      }
      community_challenge_contributions: {
        Row: {
          challenge_id: string
          contribution: number
          created_at: string
          id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          challenge_id: string
          contribution?: number
          created_at?: string
          id?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          challenge_id?: string
          contribution?: number
          created_at?: string
          id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "community_challenge_contributions_challenge_id_fkey"
            columns: ["challenge_id"]
            isOneToOne: false
            referencedRelation: "community_challenges"
            referencedColumns: ["id"]
          },
        ]
      }
      community_challenges: {
        Row: {
          category: string | null
          community_id: string
          created_at: string
          created_by: string
          description: string | null
          ends_at: string | null
          id: string
          is_active: boolean
          set_name: string | null
          target_count: number
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category?: string | null
          community_id: string
          created_at?: string
          created_by: string
          description?: string | null
          ends_at?: string | null
          id?: string
          is_active?: boolean
          set_name?: string | null
          target_count?: number
          title: string
          updated_at?: string
        }
        Update: {
          category?: string | null
          community_id?: string
          created_at?: string
          created_by?: string
          description?: string | null
          ends_at?: string | null
          id?: string
          is_active?: boolean
          set_name?: string | null
          target_count?: number
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "community_challenges_community_id_fkey"
            columns: ["community_id"]
            isOneToOne: false
            referencedRelation: "communities"
            referencedColumns: ["id"]
          },
        ]
      }
      community_comments: {
        Row: {
          body: string
          created_at: string
          id: string
          parent_comment_id: string | null
          post_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          id?: string
          parent_comment_id?: string | null
          post_id: string
          user_id: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          parent_comment_id?: string | null
          post_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "community_comments_parent_comment_id_fkey"
            columns: ["parent_comment_id"]
            isOneToOne: false
            referencedRelation: "community_comments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "community_comments_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "community_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      community_members: {
        Row: {
          community_id: string
          id: string
          joined_at: string
          role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          community_id: string
          id?: string
          joined_at?: string
          role?: string
          user_id: string
        }
        Update: {
          community_id?: string
          id?: string
          joined_at?: string
          role?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "community_members_community_id_fkey"
            columns: ["community_id"]
            isOneToOne: false
            referencedRelation: "communities"
            referencedColumns: ["id"]
          },
        ]
      }
      community_post_likes: {
        Row: {
          created_at: string
          id: string
          post_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          post_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          post_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "community_post_likes_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "community_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      community_posts: {
        Row: {
          body: string
          comment_count: number
          community_id: string
          created_at: string
          id: string
          image_url: string | null
          like_count: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          comment_count?: number
          community_id: string
          created_at?: string
          id?: string
          image_url?: string | null
          like_count?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          body?: string
          comment_count?: number
          community_id?: string
          created_at?: string
          id?: string
          image_url?: string | null
          like_count?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "community_posts_community_id_fkey"
            columns: ["community_id"]
            isOneToOne: false
            referencedRelation: "communities"
            referencedColumns: ["id"]
          },
        ]
      }
      compensation_ledger: {
        Row: {
          available_delta: number
          created_at: string
          id: number
          idempotency_key: string
          kind: string
          reserved_delta: number
          source_id: string | null
          source_type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          available_delta: number
          created_at?: string
          id?: never
          idempotency_key: string
          kind: string
          reserved_delta?: number
          source_id?: string | null
          source_type: string
          user_id: string
        }
        Update: {
          available_delta?: number
          created_at?: string
          id?: never
          idempotency_key?: string
          kind?: string
          reserved_delta?: number
          source_id?: string | null
          source_type?: string
          user_id?: string
        }
        Relationships: []
      }
      compensation_prefs: {
        Row: {
          auto_apply: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auto_apply?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          auto_apply?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      compensation_reservations: {
        Row: {
          amount_cents: number
          created_at: string
          redeemed_cents: number
          reference: string
          resolved_at: string | null
          restored_cents: number
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          created_at?: string
          redeemed_cents?: number
          reference: string
          resolved_at?: string | null
          restored_cents?: number
          status?: string
          user_id: string
        }
        Update: {
          amount_cents?: number
          created_at?: string
          redeemed_cents?: number
          reference?: string
          resolved_at?: string | null
          restored_cents?: number
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      coupon_redemptions: {
        Row: {
          buyer_id: string
          code: string
          coupon_id: string
          created_at: string
          discount_amount: number
          order_id: string
          original_amount: number
          seller_id: string
        }
        ComputedFields: never
        Insert: {
          buyer_id: string
          code: string
          coupon_id: string
          created_at?: string
          discount_amount: number
          order_id: string
          original_amount: number
          seller_id: string
        }
        Update: {
          buyer_id?: string
          code?: string
          coupon_id?: string
          created_at?: string
          discount_amount?: number
          order_id?: string
          original_amount?: number
          seller_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "coupon_redemptions_coupon_id_fkey"
            columns: ["coupon_id"]
            isOneToOne: false
            referencedRelation: "store_coupons"
            referencedColumns: ["id"]
          },
        ]
      }
      crate_rewards: {
        Row: {
          created_at: string
          icon: string
          id: string
          is_active: boolean
          kind: string
          name: string
          rarity: string
          slug: string
          value: string | null
          weight: number
          xp_bonus: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          icon?: string
          id?: string
          is_active?: boolean
          kind?: string
          name: string
          rarity?: string
          slug: string
          value?: string | null
          weight?: number
          xp_bonus?: number
        }
        Update: {
          created_at?: string
          icon?: string
          id?: string
          is_active?: boolean
          kind?: string
          name?: string
          rarity?: string
          slug?: string
          value?: string | null
          weight?: number
          xp_bonus?: number
        }
        Relationships: []
      }
      creator_stream_tiers: {
        Row: {
          created_at: string
          enhanced_obs_features: boolean
          flex_extension_minutes: number
          flex_soft_limit_minutes: number
          guest_limit: number
          inactive_auto_end_minutes: number
          inactive_warning_minutes: number
          label: string
          priority_stream_quality: boolean
          tier: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          enhanced_obs_features?: boolean
          flex_extension_minutes?: number
          flex_soft_limit_minutes?: number
          guest_limit?: number
          inactive_auto_end_minutes?: number
          inactive_warning_minutes?: number
          label: string
          priority_stream_quality?: boolean
          tier: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          enhanced_obs_features?: boolean
          flex_extension_minutes?: number
          flex_soft_limit_minutes?: number
          guest_limit?: number
          inactive_auto_end_minutes?: number
          inactive_warning_minutes?: number
          label?: string
          priority_stream_quality?: boolean
          tier?: string
          updated_at?: string
        }
        Relationships: []
      }
      credit_transactions: {
        Row: {
          amount: number
          balance_after: number
          created_at: string
          description: string | null
          id: string
          ref_id: string | null
          source: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          balance_after: number
          created_at?: string
          description?: string | null
          id?: string
          ref_id?: string | null
          source?: string
          user_id: string
        }
        Update: {
          amount?: number
          balance_after?: number
          created_at?: string
          description?: string | null
          id?: string
          ref_id?: string | null
          source?: string
          user_id?: string
        }
        Relationships: []
      }
      credit_wallets: {
        Row: {
          balance: number
          lifetime_earned: number
          lifetime_spent: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          balance?: number
          lifetime_earned?: number
          lifetime_spent?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          balance?: number
          lifetime_earned?: number
          lifetime_spent?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      daily_quests: {
        Row: {
          created_at: string
          description: string
          id: string
          is_active: boolean
          kind: string
          slug: string
          sort_order: number
          target: number
          title: string
          xp_reward: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description: string
          id?: string
          is_active?: boolean
          kind?: string
          slug: string
          sort_order?: number
          target?: number
          title: string
          xp_reward?: number
        }
        Update: {
          created_at?: string
          description?: string
          id?: string
          is_active?: boolean
          kind?: string
          slug?: string
          sort_order?: number
          target?: number
          title?: string
          xp_reward?: number
        }
        Relationships: []
      }
      direct_messages: {
        Row: {
          attachment: Json | null
          content: string
          context_id: string | null
          context_type: string | null
          created_at: string
          deleted_at: string | null
          delivered_at: string | null
          edited_at: string | null
          id: string
          kind: string
          read: boolean
          read_at: string | null
          recipient_id: string
          reply_to_id: string | null
          safety_flag: string | null
          sender_id: string
          sender_username: string
        }
        ComputedFields: never
        Insert: {
          attachment?: Json | null
          content: string
          context_id?: string | null
          context_type?: string | null
          created_at?: string
          deleted_at?: string | null
          delivered_at?: string | null
          edited_at?: string | null
          id?: string
          kind?: string
          read?: boolean
          read_at?: string | null
          recipient_id: string
          reply_to_id?: string | null
          safety_flag?: string | null
          sender_id: string
          sender_username: string
        }
        Update: {
          attachment?: Json | null
          content?: string
          context_id?: string | null
          context_type?: string | null
          created_at?: string
          deleted_at?: string | null
          delivered_at?: string | null
          edited_at?: string | null
          id?: string
          kind?: string
          read?: boolean
          read_at?: string | null
          recipient_id?: string
          reply_to_id?: string | null
          safety_flag?: string | null
          sender_id?: string
          sender_username?: string
        }
        Relationships: []
      }
      dispute_appeal_assignments: {
        Row: {
          action: string
          appeal_id: string
          assigned_at: string
          assigned_by: string
          assignment_reason: string | null
          created_at: string
          dispute_id: string
          id: string
          reviewer_id: string
          reviewer_role: Database["public"]["Enums"]["app_role"]
        }
        ComputedFields: never
        Insert: {
          action?: string
          appeal_id: string
          assigned_at?: string
          assigned_by: string
          assignment_reason?: string | null
          created_at?: string
          dispute_id: string
          id?: string
          reviewer_id: string
          reviewer_role: Database["public"]["Enums"]["app_role"]
        }
        Update: {
          action?: string
          appeal_id?: string
          assigned_at?: string
          assigned_by?: string
          assignment_reason?: string | null
          created_at?: string
          dispute_id?: string
          id?: string
          reviewer_id?: string
          reviewer_role?: Database["public"]["Enums"]["app_role"]
        }
        Relationships: [
          {
            foreignKeyName: "dispute_appeal_assignments_appeal_id_fkey"
            columns: ["appeal_id"]
            isOneToOne: false
            referencedRelation: "dispute_appeals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispute_appeal_assignments_assigned_by_fkey"
            columns: ["assigned_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispute_appeal_assignments_assigned_by_fkey"
            columns: ["assigned_by"]
            isOneToOne: false
            referencedRelation: "v_user_hold_status"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "dispute_appeal_assignments_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "dispute_customer_decisions_view"
            referencedColumns: ["dispute_id"]
          },
          {
            foreignKeyName: "dispute_appeal_assignments_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "dispute_staff_summary_view"
            referencedColumns: ["dispute_id"]
          },
          {
            foreignKeyName: "dispute_appeal_assignments_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "disputes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispute_appeal_assignments_reviewer_id_fkey"
            columns: ["reviewer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispute_appeal_assignments_reviewer_id_fkey"
            columns: ["reviewer_id"]
            isOneToOne: false
            referencedRelation: "v_user_hold_status"
            referencedColumns: ["user_id"]
          },
        ]
      }
      dispute_appeal_decisions: {
        Row: {
          appeal_id: string
          appeal_level: number
          corrective_actions: string | null
          created_at: string
          decided_at: string
          decided_by: string
          decided_by_role: Database["public"]["Enums"]["app_role"]
          dispute_id: string
          findings: string
          id: string
          outcome: string
          public_explanation: string | null
          refund_amount_cents: number
          return_required: boolean
          reviewer_id: string | null
          reviewer_role: string | null
        }
        ComputedFields: never
        Insert: {
          appeal_id: string
          appeal_level: number
          corrective_actions?: string | null
          created_at?: string
          decided_at?: string
          decided_by: string
          decided_by_role: Database["public"]["Enums"]["app_role"]
          dispute_id: string
          findings: string
          id?: string
          outcome: string
          public_explanation?: string | null
          refund_amount_cents?: number
          return_required?: boolean
          reviewer_id?: string | null
          reviewer_role?: string | null
        }
        Update: {
          appeal_id?: string
          appeal_level?: number
          corrective_actions?: string | null
          created_at?: string
          decided_at?: string
          decided_by?: string
          decided_by_role?: Database["public"]["Enums"]["app_role"]
          dispute_id?: string
          findings?: string
          id?: string
          outcome?: string
          public_explanation?: string | null
          refund_amount_cents?: number
          return_required?: boolean
          reviewer_id?: string | null
          reviewer_role?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "dispute_appeal_decisions_appeal_id_fkey"
            columns: ["appeal_id"]
            isOneToOne: true
            referencedRelation: "dispute_appeals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispute_appeal_decisions_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "dispute_customer_decisions_view"
            referencedColumns: ["dispute_id"]
          },
          {
            foreignKeyName: "dispute_appeal_decisions_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "dispute_staff_summary_view"
            referencedColumns: ["dispute_id"]
          },
          {
            foreignKeyName: "dispute_appeal_decisions_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "disputes"
            referencedColumns: ["id"]
          },
        ]
      }
      dispute_appeal_waivers: {
        Row: {
          created_at: string
          dispute_id: string
          id: string
          party: string | null
          remaining_appeals_forfeited: number | null
          statement: string
          waived_at: string
          waived_by: string
          waiving_party: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          dispute_id: string
          id?: string
          party?: string | null
          remaining_appeals_forfeited?: number | null
          statement: string
          waived_at?: string
          waived_by: string
          waiving_party: string
        }
        Update: {
          created_at?: string
          dispute_id?: string
          id?: string
          party?: string | null
          remaining_appeals_forfeited?: number | null
          statement?: string
          waived_at?: string
          waived_by?: string
          waiving_party?: string
        }
        Relationships: [
          {
            foreignKeyName: "dispute_appeal_waivers_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "dispute_customer_decisions_view"
            referencedColumns: ["dispute_id"]
          },
          {
            foreignKeyName: "dispute_appeal_waivers_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "dispute_staff_summary_view"
            referencedColumns: ["dispute_id"]
          },
          {
            foreignKeyName: "dispute_appeal_waivers_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "disputes"
            referencedColumns: ["id"]
          },
        ]
      }
      dispute_appeals: {
        Row: {
          appeal_level: number
          appellant_id: string
          appellant_party: string
          assigned_at: string | null
          assigned_reviewer_id: string | null
          assigned_reviewer_role: Database["public"]["Enums"]["app_role"] | null
          created_at: string
          decision_id: string | null
          dispute_id: string
          evidence_keys: string[]
          evidence_urls: string[] | null
          id: string
          party: string | null
          party_appeal_number: number
          reason: string
          status: string
          submission_reason: string | null
          submitted_at: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          appeal_level: number
          appellant_id: string
          appellant_party: string
          assigned_at?: string | null
          assigned_reviewer_id?: string | null
          assigned_reviewer_role?:
            | Database["public"]["Enums"]["app_role"]
            | null
          created_at?: string
          decision_id?: string | null
          dispute_id: string
          evidence_keys?: string[]
          evidence_urls?: string[] | null
          id?: string
          party?: string | null
          party_appeal_number: number
          reason: string
          status?: string
          submission_reason?: string | null
          submitted_at: string
          updated_at?: string
        }
        Update: {
          appeal_level?: number
          appellant_id?: string
          appellant_party?: string
          assigned_at?: string | null
          assigned_reviewer_id?: string | null
          assigned_reviewer_role?:
            | Database["public"]["Enums"]["app_role"]
            | null
          created_at?: string
          decision_id?: string | null
          dispute_id?: string
          evidence_keys?: string[]
          evidence_urls?: string[] | null
          id?: string
          party?: string | null
          party_appeal_number?: number
          reason?: string
          status?: string
          submission_reason?: string | null
          submitted_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "dispute_appeals_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "dispute_customer_decisions_view"
            referencedColumns: ["dispute_id"]
          },
          {
            foreignKeyName: "dispute_appeals_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "dispute_staff_summary_view"
            referencedColumns: ["dispute_id"]
          },
          {
            foreignKeyName: "dispute_appeals_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "disputes"
            referencedColumns: ["id"]
          },
        ]
      }
      dispute_closure_events: {
        Row: {
          buyer_appeals_exhausted: boolean
          buyer_waived: boolean
          closed_at: string
          closed_by: string
          closer_role: Database["public"]["Enums"]["app_role"]
          closure_reason: string
          closure_summary: string | null
          created_at: string
          dispute_id: string
          id: string
          order_payout_released: boolean
          payout_released: boolean
          seller_appeals_exhausted: boolean
          seller_waived: boolean
        }
        ComputedFields: never
        Insert: {
          buyer_appeals_exhausted?: boolean
          buyer_waived?: boolean
          closed_at?: string
          closed_by: string
          closer_role: Database["public"]["Enums"]["app_role"]
          closure_reason: string
          closure_summary?: string | null
          created_at?: string
          dispute_id: string
          id?: string
          order_payout_released?: boolean
          payout_released?: boolean
          seller_appeals_exhausted?: boolean
          seller_waived?: boolean
        }
        Update: {
          buyer_appeals_exhausted?: boolean
          buyer_waived?: boolean
          closed_at?: string
          closed_by?: string
          closer_role?: Database["public"]["Enums"]["app_role"]
          closure_reason?: string
          closure_summary?: string | null
          created_at?: string
          dispute_id?: string
          id?: string
          order_payout_released?: boolean
          payout_released?: boolean
          seller_appeals_exhausted?: boolean
          seller_waived?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "dispute_closure_events_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "dispute_customer_decisions_view"
            referencedColumns: ["dispute_id"]
          },
          {
            foreignKeyName: "dispute_closure_events_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "dispute_staff_summary_view"
            referencedColumns: ["dispute_id"]
          },
          {
            foreignKeyName: "dispute_closure_events_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "disputes"
            referencedColumns: ["id"]
          },
        ]
      }
      dispute_initial_decisions: {
        Row: {
          awarded_amount_cents: number
          created_at: string
          decided_at: string
          decided_by: string
          decided_by_role: Database["public"]["Enums"]["app_role"]
          decision: string | null
          dispute_id: string
          id: string
          outcome: string
          public_explanation: string | null
          requires_return: boolean
          summary: string
        }
        ComputedFields: never
        Insert: {
          awarded_amount_cents?: number
          created_at?: string
          decided_at?: string
          decided_by: string
          decided_by_role: Database["public"]["Enums"]["app_role"]
          decision?: string | null
          dispute_id: string
          id?: string
          outcome: string
          public_explanation?: string | null
          requires_return?: boolean
          summary: string
        }
        Update: {
          awarded_amount_cents?: number
          created_at?: string
          decided_at?: string
          decided_by?: string
          decided_by_role?: Database["public"]["Enums"]["app_role"]
          decision?: string | null
          dispute_id?: string
          id?: string
          outcome?: string
          public_explanation?: string | null
          requires_return?: boolean
          summary?: string
        }
        Relationships: [
          {
            foreignKeyName: "dispute_initial_decisions_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "dispute_customer_decisions_view"
            referencedColumns: ["dispute_id"]
          },
          {
            foreignKeyName: "dispute_initial_decisions_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "dispute_staff_summary_view"
            referencedColumns: ["dispute_id"]
          },
          {
            foreignKeyName: "dispute_initial_decisions_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "disputes"
            referencedColumns: ["id"]
          },
        ]
      }
      dispute_internal_notes: {
        Row: {
          appeal_id: string | null
          author_id: string
          author_role: string
          created_at: string
          dispute_id: string
          id: string
          is_historical_unattributed: boolean
          note: string
          note_text: string | null
        }
        ComputedFields: never
        Insert: {
          appeal_id?: string | null
          author_id: string
          author_role: string
          created_at?: string
          dispute_id: string
          id?: string
          is_historical_unattributed?: boolean
          note: string
          note_text?: string | null
        }
        Update: {
          appeal_id?: string | null
          author_id?: string
          author_role?: string
          created_at?: string
          dispute_id?: string
          id?: string
          is_historical_unattributed?: boolean
          note?: string
          note_text?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "dispute_internal_notes_appeal_id_fkey"
            columns: ["appeal_id"]
            isOneToOne: false
            referencedRelation: "dispute_appeals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispute_internal_notes_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "dispute_customer_decisions_view"
            referencedColumns: ["dispute_id"]
          },
          {
            foreignKeyName: "dispute_internal_notes_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "dispute_staff_summary_view"
            referencedColumns: ["dispute_id"]
          },
          {
            foreignKeyName: "dispute_internal_notes_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "disputes"
            referencedColumns: ["id"]
          },
        ]
      }
      dispute_investigation_findings: {
        Row: {
          completed_at: string
          corrective_action: string
          created_at: string
          dispute_id: string
          findings: string
          findings_summary: string | null
          id: string
          investigator_id: string
          investigator_role: Database["public"]["Enums"]["app_role"]
          reopening_id: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string
          corrective_action: string
          created_at?: string
          dispute_id: string
          findings: string
          findings_summary?: string | null
          id?: string
          investigator_id: string
          investigator_role: Database["public"]["Enums"]["app_role"]
          reopening_id: string
        }
        Update: {
          completed_at?: string
          corrective_action?: string
          created_at?: string
          dispute_id?: string
          findings?: string
          findings_summary?: string | null
          id?: string
          investigator_id?: string
          investigator_role?: Database["public"]["Enums"]["app_role"]
          reopening_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "dispute_investigation_findings_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "dispute_customer_decisions_view"
            referencedColumns: ["dispute_id"]
          },
          {
            foreignKeyName: "dispute_investigation_findings_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "dispute_staff_summary_view"
            referencedColumns: ["dispute_id"]
          },
          {
            foreignKeyName: "dispute_investigation_findings_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "disputes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispute_investigation_findings_reopening_id_fkey"
            columns: ["reopening_id"]
            isOneToOne: false
            referencedRelation: "dispute_reopening_events"
            referencedColumns: ["id"]
          },
        ]
      }
      dispute_reopening_events: {
        Row: {
          appeal_decision_id: string | null
          created_at: string
          dispute_id: string
          id: string
          investigation_scope: string | null
          payout_relocked: boolean
          reason: string
          reopen_reason: string | null
          reopened_at: string
          reopened_by: string
          reopened_by_role: Database["public"]["Enums"]["app_role"]
          scope: string
        }
        ComputedFields: never
        Insert: {
          appeal_decision_id?: string | null
          created_at?: string
          dispute_id: string
          id?: string
          investigation_scope?: string | null
          payout_relocked?: boolean
          reason: string
          reopen_reason?: string | null
          reopened_at?: string
          reopened_by: string
          reopened_by_role: Database["public"]["Enums"]["app_role"]
          scope: string
        }
        Update: {
          appeal_decision_id?: string | null
          created_at?: string
          dispute_id?: string
          id?: string
          investigation_scope?: string | null
          payout_relocked?: boolean
          reason?: string
          reopen_reason?: string | null
          reopened_at?: string
          reopened_by?: string
          reopened_by_role?: Database["public"]["Enums"]["app_role"]
          scope?: string
        }
        Relationships: [
          {
            foreignKeyName: "dispute_reopening_events_appeal_decision_id_fkey"
            columns: ["appeal_decision_id"]
            isOneToOne: false
            referencedRelation: "dispute_appeal_decisions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispute_reopening_events_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "dispute_customer_decisions_view"
            referencedColumns: ["dispute_id"]
          },
          {
            foreignKeyName: "dispute_reopening_events_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "dispute_staff_summary_view"
            referencedColumns: ["dispute_id"]
          },
          {
            foreignKeyName: "dispute_reopening_events_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "disputes"
            referencedColumns: ["id"]
          },
        ]
      }
      dispute_response_windows: {
        Row: {
          created_at: string
          dispute_id: string
          evidence_due_at: string | null
          seller_responded_at: string | null
          seller_response_due_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          dispute_id: string
          evidence_due_at?: string | null
          seller_responded_at?: string | null
          seller_response_due_at: string
        }
        Update: {
          created_at?: string
          dispute_id?: string
          evidence_due_at?: string | null
          seller_responded_at?: string | null
          seller_response_due_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "dispute_response_windows_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: true
            referencedRelation: "dispute_customer_decisions_view"
            referencedColumns: ["dispute_id"]
          },
          {
            foreignKeyName: "dispute_response_windows_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: true
            referencedRelation: "dispute_staff_summary_view"
            referencedColumns: ["dispute_id"]
          },
          {
            foreignKeyName: "dispute_response_windows_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: true
            referencedRelation: "disputes"
            referencedColumns: ["id"]
          },
        ]
      }
      dispute_reviewer_assignments: {
        Row: {
          action: string
          appeal_id: string
          assigned_at: string
          assigned_by: string
          assignment_level: number
          created_at: string
          dispute_id: string
          id: string
          reviewer_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          appeal_id: string
          assigned_at?: string
          assigned_by: string
          assignment_level: number
          created_at?: string
          dispute_id: string
          id?: string
          reviewer_id: string
        }
        Update: {
          action?: string
          appeal_id?: string
          assigned_at?: string
          assigned_by?: string
          assignment_level?: number
          created_at?: string
          dispute_id?: string
          id?: string
          reviewer_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "dispute_reviewer_assignments_appeal_id_fkey"
            columns: ["appeal_id"]
            isOneToOne: false
            referencedRelation: "dispute_appeals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "dispute_reviewer_assignments_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "dispute_customer_decisions_view"
            referencedColumns: ["dispute_id"]
          },
          {
            foreignKeyName: "dispute_reviewer_assignments_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "dispute_staff_summary_view"
            referencedColumns: ["dispute_id"]
          },
          {
            foreignKeyName: "dispute_reviewer_assignments_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "disputes"
            referencedColumns: ["id"]
          },
        ]
      }
      disputes: {
        Row: {
          active_investigation_id: string | null
          amount_cents: number | null
          buyer_appeal_count: number
          buyer_appeal_waived: boolean
          buyer_appeal_waived_at: string | null
          buyer_appeals_waived: boolean
          buyer_id: string | null
          closed_at: string | null
          closed_by: string | null
          closure_event_id: string | null
          created_at: string
          current_reopen_event_id: string | null
          description: string
          escalated_at: string | null
          escalated_by: string | null
          evidence_urls: string[] | null
          id: string
          initial_decision: string | null
          initial_decision_at: string | null
          initial_decision_by: string | null
          initial_decision_note: string | null
          initial_decision_recorded: boolean
          investigation_active: boolean
          investigation_completed_at: string | null
          is_reopened: boolean
          lifecycle_status: Database["public"]["Enums"]["dispute_lifecycle"]
          messages: NonNullable<Json>
          order_id: string | null
          original_payout_id: string | null
          payout_held: boolean
          reason: string
          rebook_order_id: string | null
          reconciled_at: string | null
          reconciliation_notes: string | null
          refund_payment_intent_id: string | null
          reported_user_id: string | null
          reporter_id: string
          reporter_username: string
          requires_manual_reconciliation: boolean
          resolution_note: string | null
          resolved_at: string | null
          resolved_by: string | null
          seller_appeal_count: number
          seller_appeal_waived: boolean
          seller_appeal_waived_at: string | null
          seller_appeals_waived: boolean
          seller_id: string | null
          status: string
          stream_id: string | null
          stripe_charge_id: string | null
          stripe_dispute_id: string | null
          stripe_last_event_at: string | null
          stripe_last_event_id: string | null
          stripe_status: string | null
          updated_at: string
          dispute_caller_role: string | null
        }
        ComputedFields: "dispute_caller_role"
        Insert: {
          active_investigation_id?: string | null
          amount_cents?: number | null
          buyer_appeal_count?: number
          buyer_appeal_waived?: boolean
          buyer_appeal_waived_at?: string | null
          buyer_appeals_waived?: boolean
          buyer_id?: string | null
          closed_at?: string | null
          closed_by?: string | null
          closure_event_id?: string | null
          created_at?: string
          current_reopen_event_id?: string | null
          description: string
          escalated_at?: string | null
          escalated_by?: string | null
          evidence_urls?: string[] | null
          id?: string
          initial_decision?: string | null
          initial_decision_at?: string | null
          initial_decision_by?: string | null
          initial_decision_note?: string | null
          initial_decision_recorded?: boolean
          investigation_active?: boolean
          investigation_completed_at?: string | null
          is_reopened?: boolean
          lifecycle_status?: Database["public"]["Enums"]["dispute_lifecycle"]
          messages?: NonNullable<Json>
          order_id?: string | null
          original_payout_id?: string | null
          payout_held?: boolean
          reason: string
          rebook_order_id?: string | null
          reconciled_at?: string | null
          reconciliation_notes?: string | null
          refund_payment_intent_id?: string | null
          reported_user_id?: string | null
          reporter_id: string
          reporter_username: string
          requires_manual_reconciliation?: boolean
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          seller_appeal_count?: number
          seller_appeal_waived?: boolean
          seller_appeal_waived_at?: string | null
          seller_appeals_waived?: boolean
          seller_id?: string | null
          status?: string
          stream_id?: string | null
          stripe_charge_id?: string | null
          stripe_dispute_id?: string | null
          stripe_last_event_at?: string | null
          stripe_last_event_id?: string | null
          stripe_status?: string | null
          updated_at?: string
        }
        Update: {
          active_investigation_id?: string | null
          amount_cents?: number | null
          buyer_appeal_count?: number
          buyer_appeal_waived?: boolean
          buyer_appeal_waived_at?: string | null
          buyer_appeals_waived?: boolean
          buyer_id?: string | null
          closed_at?: string | null
          closed_by?: string | null
          closure_event_id?: string | null
          created_at?: string
          current_reopen_event_id?: string | null
          description?: string
          escalated_at?: string | null
          escalated_by?: string | null
          evidence_urls?: string[] | null
          id?: string
          initial_decision?: string | null
          initial_decision_at?: string | null
          initial_decision_by?: string | null
          initial_decision_note?: string | null
          initial_decision_recorded?: boolean
          investigation_active?: boolean
          investigation_completed_at?: string | null
          is_reopened?: boolean
          lifecycle_status?: Database["public"]["Enums"]["dispute_lifecycle"]
          messages?: NonNullable<Json>
          order_id?: string | null
          original_payout_id?: string | null
          payout_held?: boolean
          reason?: string
          rebook_order_id?: string | null
          reconciled_at?: string | null
          reconciliation_notes?: string | null
          refund_payment_intent_id?: string | null
          reported_user_id?: string | null
          reporter_id?: string
          reporter_username?: string
          requires_manual_reconciliation?: boolean
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          seller_appeal_count?: number
          seller_appeal_waived?: boolean
          seller_appeal_waived_at?: string | null
          seller_appeals_waived?: boolean
          seller_id?: string | null
          status?: string
          stream_id?: string | null
          stripe_charge_id?: string | null
          stripe_dispute_id?: string | null
          stripe_last_event_at?: string | null
          stripe_last_event_id?: string | null
          stripe_status?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "disputes_rebook_order_id_fkey"
            columns: ["rebook_order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      dm_conversation_settings: {
        Row: {
          last_read_at: string | null
          muted: boolean
          other_id: string
          theme: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          last_read_at?: string | null
          muted?: boolean
          other_id: string
          theme?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          last_read_at?: string | null
          muted?: boolean
          other_id?: string
          theme?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      early_member_events: {
        Row: {
          actor_id: string | null
          created_at: string
          details: NonNullable<Json>
          event: string
          id: number
          member_no: number | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          event: string
          id?: number
          member_no?: number | null
          user_id?: string | null
        }
        Update: {
          actor_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          event?: string
          id?: number
          member_no?: number | null
          user_id?: string | null
        }
        Relationships: []
      }
      early_member_exclusions: {
        Row: {
          added_at: string
          added_by: string | null
          note: string | null
          reason: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          added_at?: string
          added_by?: string | null
          note?: string | null
          reason: string
          user_id: string
        }
        Update: {
          added_at?: string
          added_by?: string | null
          note?: string | null
          reason?: string
          user_id?: string
        }
        Relationships: []
      }
      early_member_settings: {
        Row: {
          assigning: boolean
          id: boolean
          opened_at: string | null
          opened_by: string | null
        }
        ComputedFields: never
        Insert: {
          assigning?: boolean
          id?: boolean
          opened_at?: string | null
          opened_by?: string | null
        }
        Update: {
          assigning?: boolean
          id?: boolean
          opened_at?: string | null
          opened_by?: string | null
        }
        Relationships: []
      }
      early_members: {
        Row: {
          assigned_at: string
          basis: string
          member_no: number
          registered_at: string
          revoked_at: string | null
          revoked_by: string | null
          revoked_reason: string | null
          tier: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          assigned_at?: string
          basis: string
          member_no: number
          registered_at: string
          revoked_at?: string | null
          revoked_by?: string | null
          revoked_reason?: string | null
          tier: string
          user_id: string
        }
        Update: {
          assigned_at?: string
          basis?: string
          member_no?: number
          registered_at?: string
          revoked_at?: string | null
          revoked_by?: string | null
          revoked_reason?: string | null
          tier?: string
          user_id?: string
        }
        Relationships: []
      }
      email_send_log: {
        Row: {
          created_at: string
          error_message: string | null
          id: string
          message_id: string | null
          metadata: Json | null
          recipient_email: string
          status: string
          template_name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          error_message?: string | null
          id?: string
          message_id?: string | null
          metadata?: Json | null
          recipient_email: string
          status: string
          template_name: string
        }
        Update: {
          created_at?: string
          error_message?: string | null
          id?: string
          message_id?: string | null
          metadata?: Json | null
          recipient_email?: string
          status?: string
          template_name?: string
        }
        Relationships: []
      }
      email_send_state: {
        Row: {
          auth_email_ttl_minutes: number
          batch_size: number
          id: number
          retry_after_until: string | null
          send_delay_ms: number
          transactional_email_ttl_minutes: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          auth_email_ttl_minutes?: number
          batch_size?: number
          id?: number
          retry_after_until?: string | null
          send_delay_ms?: number
          transactional_email_ttl_minutes?: number
          updated_at?: string
        }
        Update: {
          auth_email_ttl_minutes?: number
          batch_size?: number
          id?: number
          retry_after_until?: string | null
          send_delay_ms?: number
          transactional_email_ttl_minutes?: number
          updated_at?: string
        }
        Relationships: []
      }
      email_unsubscribe_tokens: {
        Row: {
          created_at: string
          email: string
          id: string
          token: string
          used_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          token: string
          used_at?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          token?: string
          used_at?: string | null
        }
        Relationships: []
      }
      error_logs: {
        Row: {
          created_at: string
          id: number
          message: string
          metadata: NonNullable<Json>
          route: string | null
          severity: string
          source: string
          stack: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: number
          message: string
          metadata?: NonNullable<Json>
          route?: string | null
          severity?: string
          source?: string
          stack?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string
          id?: number
          message?: string
          metadata?: NonNullable<Json>
          route?: string | null
          severity?: string
          source?: string
          stack?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      evidence_review_log: {
        Row: {
          created_at: string
          evidence_id: string
          from_status: Database["public"]["Enums"]["evidence_status"] | null
          id: string
          notes: string | null
          reviewer_id: string
          to_status: Database["public"]["Enums"]["evidence_status"]
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          evidence_id: string
          from_status?: Database["public"]["Enums"]["evidence_status"] | null
          id?: string
          notes?: string | null
          reviewer_id: string
          to_status: Database["public"]["Enums"]["evidence_status"]
        }
        Update: {
          created_at?: string
          evidence_id?: string
          from_status?: Database["public"]["Enums"]["evidence_status"] | null
          id?: string
          notes?: string | null
          reviewer_id?: string
          to_status?: Database["public"]["Enums"]["evidence_status"]
        }
        Relationships: [
          {
            foreignKeyName: "evidence_review_log_evidence_id_fkey"
            columns: ["evidence_id"]
            isOneToOne: false
            referencedRelation: "moderation_evidence"
            referencedColumns: ["id"]
          },
        ]
      }
      financial_integrity_alerts: {
        Row: {
          amount_cents: number | null
          created_at: string
          details: NonNullable<Json>
          id: string
          kind: string
          order_id: string | null
          resolved_at: string | null
          resolved_by: string | null
          severity: string
        }
        ComputedFields: never
        Insert: {
          amount_cents?: number | null
          created_at?: string
          details?: NonNullable<Json>
          id?: string
          kind: string
          order_id?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          severity?: string
        }
        Update: {
          amount_cents?: number | null
          created_at?: string
          details?: NonNullable<Json>
          id?: string
          kind?: string
          order_id?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          severity?: string
        }
        Relationships: []
      }
      follows: {
        Row: {
          created_at: string
          followee_id: string
          follower_id: string
          notify_auction_start: boolean
          notify_new_listing: boolean
          notify_on_live: boolean
          notify_price_drop: boolean
          notify_promotions: boolean
          notify_store_update: boolean
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          followee_id: string
          follower_id: string
          notify_auction_start?: boolean
          notify_new_listing?: boolean
          notify_on_live?: boolean
          notify_price_drop?: boolean
          notify_promotions?: boolean
          notify_store_update?: boolean
        }
        Update: {
          created_at?: string
          followee_id?: string
          follower_id?: string
          notify_auction_start?: boolean
          notify_new_listing?: boolean
          notify_on_live?: boolean
          notify_price_drop?: boolean
          notify_promotions?: boolean
          notify_store_update?: boolean
        }
        Relationships: []
      }
      founder_agreement_decisions: {
        Row: {
          body_sha256: string
          decided_at: string
          decision: string
          evidence: NonNullable<Json>
          founder_id: string
          id: number
          version: number
        }
        ComputedFields: never
        Insert: {
          body_sha256: string
          decided_at?: string
          decision: string
          evidence?: NonNullable<Json>
          founder_id: string
          id?: number
          version: number
        }
        Update: {
          body_sha256?: string
          decided_at?: string
          decision?: string
          evidence?: NonNullable<Json>
          founder_id?: string
          id?: number
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "founder_agreement_decisions_founder_id_fkey"
            columns: ["founder_id"]
            isOneToOne: false
            referencedRelation: "founders"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "founder_agreement_decisions_version_fkey"
            columns: ["version"]
            isOneToOne: false
            referencedRelation: "founder_agreement_versions"
            referencedColumns: ["version"]
          },
        ]
      }
      founder_agreement_versions: {
        Row: {
          body: string
          body_sha256: string
          effective_at: string
          published_at: string
          published_by: string
          title: string
          version: number
        }
        ComputedFields: never
        Insert: {
          body: string
          body_sha256: string
          effective_at: string
          published_at?: string
          published_by: string
          title: string
          version: number
        }
        Update: {
          body?: string
          body_sha256?: string
          effective_at?: string
          published_at?: string
          published_by?: string
          title?: string
          version?: number
        }
        Relationships: []
      }
      founder_applications: {
        Row: {
          agreement_version: number | null
          classification: string
          decided_at: string | null
          decided_by: string | null
          decision_reason: string | null
          evidence: NonNullable<Json>
          flags: NonNullable<Json>
          id: string
          identity_keys: string[]
          kind: string
          linked_user_ids: string[]
          message: string | null
          monthly_cap_cents: number | null
          status: string
          submitted_at: string
          user_id: string
          username_at_apply: string | null
        }
        ComputedFields: never
        Insert: {
          agreement_version?: number | null
          classification?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_reason?: string | null
          evidence?: NonNullable<Json>
          flags?: NonNullable<Json>
          id?: string
          identity_keys?: string[]
          kind?: string
          linked_user_ids?: string[]
          message?: string | null
          monthly_cap_cents?: number | null
          status?: string
          submitted_at?: string
          user_id: string
          username_at_apply?: string | null
        }
        Update: {
          agreement_version?: number | null
          classification?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_reason?: string | null
          evidence?: NonNullable<Json>
          flags?: NonNullable<Json>
          id?: string
          identity_keys?: string[]
          kind?: string
          linked_user_ids?: string[]
          message?: string | null
          monthly_cap_cents?: number | null
          status?: string
          submitted_at?: string
          user_id?: string
          username_at_apply?: string | null
        }
        Relationships: []
      }
      founder_audit: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          details: NonNullable<Json>
          id: number
          target: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          id?: number
          target?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          id?: number
          target?: string | null
        }
        Relationships: []
      }
      founder_cases: {
        Row: {
          decided_at: string | null
          decided_by: string | null
          founder_id: string
          id: string
          kind: string
          opened_at: string
          opened_by: string | null
          order_id: string | null
          referred_user_id: string | null
          resolution: string | null
          status: string
          summary: string
        }
        ComputedFields: never
        Insert: {
          decided_at?: string | null
          decided_by?: string | null
          founder_id: string
          id?: string
          kind: string
          opened_at?: string
          opened_by?: string | null
          order_id?: string | null
          referred_user_id?: string | null
          resolution?: string | null
          status?: string
          summary: string
        }
        Update: {
          decided_at?: string | null
          decided_by?: string | null
          founder_id?: string
          id?: string
          kind?: string
          opened_at?: string
          opened_by?: string | null
          order_id?: string | null
          referred_user_id?: string | null
          resolution?: string | null
          status?: string
          summary?: string
        }
        Relationships: []
      }
      founder_company_funding: {
        Row: {
          actor_id: string
          amount_cents: number
          confirmed_at: string
          created_at: string
          id: string
          note: string | null
          provider_ref: string
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          amount_cents: number
          confirmed_at: string
          created_at?: string
          id?: string
          note?: string | null
          provider_ref: string
        }
        Update: {
          actor_id?: string
          amount_cents?: number
          confirmed_at?: string
          created_at?: string
          id?: string
          note?: string | null
          provider_ref?: string
        }
        Relationships: []
      }
      founder_company_transfers: {
        Row: {
          actor_id: string
          amount_cents: number
          created_at: string
          floor_cents: number
          free_before_cents: number
          id: string
          idem_key: string
          provider_ref: string | null
          reason: string
          sources: NonNullable<Json>
          status: string
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          amount_cents: number
          created_at?: string
          floor_cents: number
          free_before_cents: number
          id?: string
          idem_key: string
          provider_ref?: string | null
          reason: string
          sources?: NonNullable<Json>
          status: string
        }
        Update: {
          actor_id?: string
          amount_cents?: number
          created_at?: string
          floor_cents?: number
          free_before_cents?: number
          id?: string
          idem_key?: string
          provider_ref?: string | null
          reason?: string
          sources?: NonNullable<Json>
          status?: string
        }
        Relationships: []
      }
      founder_ledger: {
        Row: {
          account: string
          actor_id: string | null
          amount_cents: number
          created_at: string
          founder_id: string | null
          from_bucket: string | null
          id: string
          idem_key: string
          kind: string
          month: string | null
          order_id: string | null
          prev_hash: string | null
          provider_ref: string | null
          reason: string
          row_hash: string
          seq: number
          side: string | null
          source_founder_id: string | null
          to_bucket: string | null
          transfer_id: string | null
          withdrawal_id: string | null
          founder_ledger_hash_text: string | null
        }
        ComputedFields: "founder_ledger_hash_text"
        Insert: {
          account: string
          actor_id?: string | null
          amount_cents: number
          created_at?: string
          founder_id?: string | null
          from_bucket?: string | null
          id?: string
          idem_key: string
          kind: string
          month?: string | null
          order_id?: string | null
          prev_hash?: string | null
          provider_ref?: string | null
          reason: string
          row_hash: string
          seq: number
          side?: string | null
          source_founder_id?: string | null
          to_bucket?: string | null
          transfer_id?: string | null
          withdrawal_id?: string | null
        }
        Update: {
          account?: string
          actor_id?: string | null
          amount_cents?: number
          created_at?: string
          founder_id?: string | null
          from_bucket?: string | null
          id?: string
          idem_key?: string
          kind?: string
          month?: string | null
          order_id?: string | null
          prev_hash?: string | null
          provider_ref?: string | null
          reason?: string
          row_hash?: string
          seq?: number
          side?: string | null
          source_founder_id?: string | null
          to_bucket?: string | null
          transfer_id?: string | null
          withdrawal_id?: string | null
        }
        Relationships: []
      }
      founder_monthly_results: {
        Row: {
          converted_recently: boolean
          effective_at: string
          evaluated_at: string
          founder_id: string
          month: string
          new_referrals: number
          purchasers: number
          qualified: boolean
          sales_cents: number
          sellers: number
          status_after: string
          status_before: string
        }
        ComputedFields: never
        Insert: {
          converted_recently: boolean
          effective_at: string
          evaluated_at: string
          founder_id: string
          month: string
          new_referrals: number
          purchasers: number
          qualified: boolean
          sales_cents: number
          sellers: number
          status_after: string
          status_before: string
        }
        Update: {
          converted_recently?: boolean
          effective_at?: string
          evaluated_at?: string
          founder_id?: string
          month?: string
          new_referrals?: number
          purchasers?: number
          qualified?: boolean
          sales_cents?: number
          sellers?: number
          status_after?: string
          status_before?: string
        }
        Relationships: []
      }
      founder_notice_receipts: {
        Row: {
          at: string
          channel: string
          detail: string | null
          event: string
          id: number
          notice_id: number
        }
        ComputedFields: never
        Insert: {
          at?: string
          channel: string
          detail?: string | null
          event: string
          id?: number
          notice_id: number
        }
        Update: {
          at?: string
          channel?: string
          detail?: string | null
          event?: string
          id?: number
          notice_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "founder_notice_receipts_notice_id_fkey"
            columns: ["notice_id"]
            isOneToOne: false
            referencedRelation: "founder_notices"
            referencedColumns: ["id"]
          },
        ]
      }
      founder_notices: {
        Row: {
          body: string
          created_at: string
          effective_at: string | null
          founder_id: string
          id: number
          in_app_delivered: boolean
          kind: string
          month: string | null
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          effective_at?: string | null
          founder_id: string
          id?: number
          in_app_delivered?: boolean
          kind: string
          month?: string | null
        }
        Update: {
          body?: string
          created_at?: string
          effective_at?: string | null
          founder_id?: string
          id?: number
          in_app_delivered?: boolean
          kind?: string
          month?: string | null
        }
        Relationships: []
      }
      founder_program_settings: {
        Row: {
          agreement_notice_days: number
          attribution_window_days: number
          buyer_credit_enabled: boolean
          conversion_days: number
          earnings_enabled: boolean
          emergency_floor_cents: number
          enrollment_limit: number | null
          enrollment_open: boolean
          hold_days: number
          id: boolean
          monthly_budget_cents: number | null
          monthly_cap_cents: number
          opened_at: string | null
          payouts_enabled: boolean
          qualify_purchasers: number
          qualify_referrals: number
          qualify_sales_cents: number
          qualify_sellers: number
          referral_expiry_days: number
          referrals_enabled: boolean
          seller_bonus_enabled: boolean
          spins_enabled: boolean
          termination_notice_days: number
          update_reason: string | null
          updated_at: string
          updated_by: string | null
          withdrawal_min_cents: number
        }
        ComputedFields: never
        Insert: {
          agreement_notice_days?: number
          attribution_window_days?: number
          buyer_credit_enabled?: boolean
          conversion_days?: number
          earnings_enabled?: boolean
          emergency_floor_cents?: number
          enrollment_limit?: number | null
          enrollment_open?: boolean
          hold_days?: number
          id?: boolean
          monthly_budget_cents?: number | null
          monthly_cap_cents?: number
          opened_at?: string | null
          payouts_enabled?: boolean
          qualify_purchasers?: number
          qualify_referrals?: number
          qualify_sales_cents?: number
          qualify_sellers?: number
          referral_expiry_days?: number
          referrals_enabled?: boolean
          seller_bonus_enabled?: boolean
          spins_enabled?: boolean
          termination_notice_days?: number
          update_reason?: string | null
          updated_at?: string
          updated_by?: string | null
          withdrawal_min_cents?: number
        }
        Update: {
          agreement_notice_days?: number
          attribution_window_days?: number
          buyer_credit_enabled?: boolean
          conversion_days?: number
          earnings_enabled?: boolean
          emergency_floor_cents?: number
          enrollment_limit?: number | null
          enrollment_open?: boolean
          hold_days?: number
          id?: boolean
          monthly_budget_cents?: number | null
          monthly_cap_cents?: number
          opened_at?: string | null
          payouts_enabled?: boolean
          qualify_purchasers?: number
          qualify_referrals?: number
          qualify_sales_cents?: number
          qualify_sellers?: number
          referral_expiry_days?: number
          referrals_enabled?: boolean
          seller_bonus_enabled?: boolean
          spins_enabled?: boolean
          termination_notice_days?: number
          update_reason?: string | null
          updated_at?: string
          updated_by?: string | null
          withdrawal_min_cents?: number
        }
        Relationships: []
      }
      founder_program_settings_history: {
        Row: {
          after: NonNullable<Json>
          before: NonNullable<Json>
          changed_at: string
          changed_by: string | null
          id: number
          reason: string | null
        }
        ComputedFields: never
        Insert: {
          after: NonNullable<Json>
          before: NonNullable<Json>
          changed_at?: string
          changed_by?: string | null
          id?: number
          reason?: string | null
        }
        Update: {
          after?: NonNullable<Json>
          before?: NonNullable<Json>
          changed_at?: string
          changed_by?: string | null
          id?: number
          reason?: string | null
        }
        Relationships: []
      }
      founder_referrals: {
        Row: {
          attributed_at: string
          buyer_expired_at: string | null
          buyer_warn_stage: number
          first_purchase_at: string | null
          first_sale_at: string | null
          first_sale_completed_at: string | null
          founder_id: string
          identity_keys: string[]
          last_purchase_at: string | null
          last_sale_at: string | null
          referred_user_id: string
          seller_expired_at: string | null
          seller_warn_stage: number
          status: string
          username_at_attribution: string | null
          void_reason: string | null
          voided_at: string | null
        }
        ComputedFields: never
        Insert: {
          attributed_at?: string
          buyer_expired_at?: string | null
          buyer_warn_stage?: number
          first_purchase_at?: string | null
          first_sale_at?: string | null
          first_sale_completed_at?: string | null
          founder_id: string
          identity_keys?: string[]
          last_purchase_at?: string | null
          last_sale_at?: string | null
          referred_user_id: string
          seller_expired_at?: string | null
          seller_warn_stage?: number
          status?: string
          username_at_attribution?: string | null
          void_reason?: string | null
          voided_at?: string | null
        }
        Update: {
          attributed_at?: string
          buyer_expired_at?: string | null
          buyer_warn_stage?: number
          first_purchase_at?: string | null
          first_sale_at?: string | null
          first_sale_completed_at?: string | null
          founder_id?: string
          identity_keys?: string[]
          last_purchase_at?: string | null
          last_sale_at?: string | null
          referred_user_id?: string
          seller_expired_at?: string | null
          seller_warn_stage?: number
          status?: string
          username_at_attribution?: string | null
          void_reason?: string | null
          voided_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "founder_referrals_founder_id_fkey"
            columns: ["founder_id"]
            isOneToOne: false
            referencedRelation: "founders"
            referencedColumns: ["user_id"]
          },
        ]
      }
      founder_reports: {
        Row: {
          actor_id: string
          as_of: string
          content_sha256: string
          created_at: string
          dataset: NonNullable<Json>
          filters: NonNullable<Json>
          format: string
          founder_id: string | null
          id: string
          kind: string
          legal_hold: boolean
          report_no: number
          retain_until: string | null
          row_count: number
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          as_of: string
          content_sha256: string
          created_at?: string
          dataset: NonNullable<Json>
          filters?: NonNullable<Json>
          format: string
          founder_id?: string | null
          id?: string
          kind: string
          legal_hold?: boolean
          report_no?: number
          retain_until?: string | null
          row_count: number
        }
        Update: {
          actor_id?: string
          as_of?: string
          content_sha256?: string
          created_at?: string
          dataset?: NonNullable<Json>
          filters?: NonNullable<Json>
          format?: string
          founder_id?: string | null
          id?: string
          kind?: string
          legal_hold?: boolean
          report_no?: number
          retain_until?: string | null
          row_count?: number
        }
        Relationships: []
      }
      founder_sale_allocations: {
        Row: {
          buyer_agreement_version: number | null
          buyer_bps: number
          buyer_company_cents: number
          buyer_divisor: number
          buyer_founder_cents: number
          buyer_founder_id: string | null
          buyer_id: string
          buyer_state: string
          channel_eligible: boolean
          commission_at_payment_cents: number
          created_at: string
          delivered_at: string | null
          final_commission_cents: number
          ineligible_reason: string | null
          merch_cents: number
          month: string
          order_id: string
          order_number: string | null
          paid_at: string
          reconciled_at: string | null
          release_at: string | null
          released_at: string | null
          revision: number
          seller_agreement_version: number | null
          seller_bps: number
          seller_company_cents: number
          seller_divisor: number
          seller_founder_cents: number
          seller_founder_id: string | null
          seller_id: string
          seller_state: string
          state: string
          stream_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          buyer_agreement_version?: number | null
          buyer_bps?: number
          buyer_company_cents?: number
          buyer_divisor?: number
          buyer_founder_cents?: number
          buyer_founder_id?: string | null
          buyer_id: string
          buyer_state?: string
          channel_eligible: boolean
          commission_at_payment_cents?: number
          created_at?: string
          delivered_at?: string | null
          final_commission_cents?: number
          ineligible_reason?: string | null
          merch_cents?: number
          month: string
          order_id: string
          order_number?: string | null
          paid_at: string
          reconciled_at?: string | null
          release_at?: string | null
          released_at?: string | null
          revision?: number
          seller_agreement_version?: number | null
          seller_bps?: number
          seller_company_cents?: number
          seller_divisor?: number
          seller_founder_cents?: number
          seller_founder_id?: string | null
          seller_id: string
          seller_state?: string
          state?: string
          stream_id?: string | null
          updated_at?: string
        }
        Update: {
          buyer_agreement_version?: number | null
          buyer_bps?: number
          buyer_company_cents?: number
          buyer_divisor?: number
          buyer_founder_cents?: number
          buyer_founder_id?: string | null
          buyer_id?: string
          buyer_state?: string
          channel_eligible?: boolean
          commission_at_payment_cents?: number
          created_at?: string
          delivered_at?: string | null
          final_commission_cents?: number
          ineligible_reason?: string | null
          merch_cents?: number
          month?: string
          order_id?: string
          order_number?: string | null
          paid_at?: string
          reconciled_at?: string | null
          release_at?: string | null
          released_at?: string | null
          revision?: number
          seller_agreement_version?: number | null
          seller_bps?: number
          seller_company_cents?: number
          seller_divisor?: number
          seller_founder_cents?: number
          seller_founder_id?: string | null
          seller_id?: string
          seller_state?: string
          state?: string
          stream_id?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      founder_status_events: {
        Row: {
          actor_id: string | null
          created_at: string
          effective_at: string
          founder_id: string
          from_status: string | null
          id: number
          month: string | null
          reason: string
          to_status: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          created_at?: string
          effective_at: string
          founder_id: string
          from_status?: string | null
          id?: number
          month?: string | null
          reason: string
          to_status: string
        }
        Update: {
          actor_id?: string | null
          created_at?: string
          effective_at?: string
          founder_id?: string
          from_status?: string | null
          id?: number
          month?: string | null
          reason?: string
          to_status?: string
        }
        Relationships: []
      }
      founder_withdrawals: {
        Row: {
          amount_cents: number
          final_payout: boolean
          founder_id: string
          id: string
          idem_key: string
          provider_ref: string | null
          requested_at: string
          settled_at: string | null
          settled_by: string | null
          simulated: boolean
          status: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          final_payout?: boolean
          founder_id: string
          id?: string
          idem_key: string
          provider_ref?: string | null
          requested_at?: string
          settled_at?: string | null
          settled_by?: string | null
          simulated?: boolean
          status?: string
        }
        Update: {
          amount_cents?: number
          final_payout?: boolean
          founder_id?: string
          id?: string
          idem_key?: string
          provider_ref?: string | null
          requested_at?: string
          settled_at?: string | null
          settled_by?: string | null
          simulated?: boolean
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "founder_withdrawals_founder_id_fkey"
            columns: ["founder_id"]
            isOneToOne: false
            referencedRelation: "founders"
            referencedColumns: ["user_id"]
          },
        ]
      }
      founders: {
        Row: {
          account_closed_at: string | null
          agreement_note: string | null
          application_id: string | null
          approved_by: string | null
          classification: string
          failed_months: number
          financial_status: string
          founder_no: number
          identity_keys: string[]
          identity_verified_at: string | null
          ineligible_reason: string | null
          ineligible_since: string | null
          joined_at: string
          last_conversion_at: string | null
          linked_user_ids: string[]
          monthly_cap_cents: number | null
          owner_suspended_at: string | null
          owner_suspended_reason: string | null
          payout_verified_at: string | null
          recognition_revoked_at: string | null
          recognition_revoked_reason: string | null
          referral_code: string
          removed_at: string | null
          removed_reason: string | null
          spins_granted: number
          status_since: string
          tax_status: string
          termination_effective_at: string | null
          termination_notice_at: string | null
          tier: string
          user_id: string
          username_at_join: string | null
        }
        ComputedFields: never
        Insert: {
          account_closed_at?: string | null
          agreement_note?: string | null
          application_id?: string | null
          approved_by?: string | null
          classification?: string
          failed_months?: number
          financial_status?: string
          founder_no: number
          identity_keys?: string[]
          identity_verified_at?: string | null
          ineligible_reason?: string | null
          ineligible_since?: string | null
          joined_at?: string
          last_conversion_at?: string | null
          linked_user_ids?: string[]
          monthly_cap_cents?: number | null
          owner_suspended_at?: string | null
          owner_suspended_reason?: string | null
          payout_verified_at?: string | null
          recognition_revoked_at?: string | null
          recognition_revoked_reason?: string | null
          referral_code: string
          removed_at?: string | null
          removed_reason?: string | null
          spins_granted?: number
          status_since?: string
          tax_status?: string
          termination_effective_at?: string | null
          termination_notice_at?: string | null
          tier: string
          user_id: string
          username_at_join?: string | null
        }
        Update: {
          account_closed_at?: string | null
          agreement_note?: string | null
          application_id?: string | null
          approved_by?: string | null
          classification?: string
          failed_months?: number
          financial_status?: string
          founder_no?: number
          identity_keys?: string[]
          identity_verified_at?: string | null
          ineligible_reason?: string | null
          ineligible_since?: string | null
          joined_at?: string
          last_conversion_at?: string | null
          linked_user_ids?: string[]
          monthly_cap_cents?: number | null
          owner_suspended_at?: string | null
          owner_suspended_reason?: string | null
          payout_verified_at?: string | null
          recognition_revoked_at?: string | null
          recognition_revoked_reason?: string | null
          referral_code?: string
          removed_at?: string | null
          removed_reason?: string | null
          spins_granted?: number
          status_since?: string
          tax_status?: string
          termination_effective_at?: string | null
          termination_notice_at?: string | null
          tier?: string
          user_id?: string
          username_at_join?: string | null
        }
        Relationships: []
      }
      fraud_flags: {
        Row: {
          auto_action: string | null
          created_at: string
          details: NonNullable<Json>
          flag_type: string
          id: string
          resolved_at: string | null
          severity: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auto_action?: string | null
          created_at?: string
          details?: NonNullable<Json>
          flag_type: string
          id?: string
          resolved_at?: string | null
          severity?: string
          user_id: string
        }
        Update: {
          auto_action?: string | null
          created_at?: string
          details?: NonNullable<Json>
          flag_type?: string
          id?: string
          resolved_at?: string | null
          severity?: string
          user_id?: string
        }
        Relationships: []
      }
      gif_offers: {
        Row: {
          gif_id: string
          offered_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          gif_id: string
          offered_at?: string
          user_id: string
        }
        Update: {
          gif_id?: string
          offered_at?: string
          user_id?: string
        }
        Relationships: []
      }
      giveaway_entries: {
        Row: {
          created_at: string
          giveaway_id: string
          id: string
          reaction_ms: number | null
          user_id: string
          username: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          giveaway_id: string
          id?: string
          reaction_ms?: number | null
          user_id: string
          username: string
        }
        Update: {
          created_at?: string
          giveaway_id?: string
          id?: string
          reaction_ms?: number | null
          user_id?: string
          username?: string
        }
        Relationships: [
          {
            foreignKeyName: "giveaway_entries_giveaway_id_fkey"
            columns: ["giveaway_id"]
            isOneToOne: false
            referencedRelation: "giveaways"
            referencedColumns: ["id"]
          },
        ]
      }
      giveaway_prize_orders: {
        Row: {
          created_at: string
          created_by: string | null
          giveaway_id: string
          id: string
          order_id: string
          superseded_at: string | null
          superseded_by_request: string | null
          winner_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          giveaway_id: string
          id?: string
          order_id: string
          superseded_at?: string | null
          superseded_by_request?: string | null
          winner_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          giveaway_id?: string
          id?: string
          order_id?: string
          superseded_at?: string | null
          superseded_by_request?: string | null
          winner_id?: string
        }
        Relationships: []
      }
      giveaway_redraw_approvers: {
        Row: {
          granted_at: string
          granted_by: string
          revoked_at: string | null
          revoked_by: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          granted_at?: string
          granted_by: string
          revoked_at?: string | null
          revoked_by?: string | null
          user_id: string
        }
        Update: {
          granted_at?: string
          granted_by?: string
          revoked_at?: string | null
          revoked_by?: string | null
          user_id?: string
        }
        Relationships: []
      }
      giveaway_redraw_requests: {
        Row: {
          cancelled_prize_order_id: string | null
          created_at: string
          decided_as: string | null
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          eligible_entrants: number | null
          giveaway_id: string
          host_id: string
          id: string
          notifications: NonNullable<Json>
          original_winner_id: string
          original_winner_username: string | null
          prize_label: string | null
          reason_code: string
          reason_detail: string
          replacement_winner_id: string | null
          replacement_winner_username: string | null
          requested_by: string
          status: string
          stream_id: string | null
        }
        ComputedFields: never
        Insert: {
          cancelled_prize_order_id?: string | null
          created_at?: string
          decided_as?: string | null
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          eligible_entrants?: number | null
          giveaway_id: string
          host_id: string
          id?: string
          notifications?: NonNullable<Json>
          original_winner_id: string
          original_winner_username?: string | null
          prize_label?: string | null
          reason_code: string
          reason_detail: string
          replacement_winner_id?: string | null
          replacement_winner_username?: string | null
          requested_by: string
          status?: string
          stream_id?: string | null
        }
        Update: {
          cancelled_prize_order_id?: string | null
          created_at?: string
          decided_as?: string | null
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          eligible_entrants?: number | null
          giveaway_id?: string
          host_id?: string
          id?: string
          notifications?: NonNullable<Json>
          original_winner_id?: string
          original_winner_username?: string | null
          prize_label?: string | null
          reason_code?: string
          reason_detail?: string
          replacement_winner_id?: string | null
          replacement_winner_username?: string | null
          requested_by?: string
          status?: string
          stream_id?: string | null
        }
        Relationships: []
      }
      giveaways: {
        Row: {
          closed_at: string | null
          code: string
          created_at: string
          drawn_at: string | null
          duration_sec: number
          eligibility: string
          ends_at: string | null
          id: string
          opened_at: string
          prize_label: string
          quantity: number
          seller_id: string
          shipping_covered: boolean
          status: string
          stream_id: string
          title: string
          updated_at: string
          winner_id: string | null
          winner_username: string | null
        }
        ComputedFields: never
        Insert: {
          closed_at?: string | null
          code: string
          created_at?: string
          drawn_at?: string | null
          duration_sec?: number
          eligibility?: string
          ends_at?: string | null
          id?: string
          opened_at?: string
          prize_label: string
          quantity?: number
          seller_id: string
          shipping_covered?: boolean
          status?: string
          stream_id: string
          title?: string
          updated_at?: string
          winner_id?: string | null
          winner_username?: string | null
        }
        Update: {
          closed_at?: string | null
          code?: string
          created_at?: string
          drawn_at?: string | null
          duration_sec?: number
          eligibility?: string
          ends_at?: string | null
          id?: string
          opened_at?: string
          prize_label?: string
          quantity?: number
          seller_id?: string
          shipping_covered?: boolean
          status?: string
          stream_id?: string
          title?: string
          updated_at?: string
          winner_id?: string | null
          winner_username?: string | null
        }
        Relationships: []
      }
      graded_cards: {
        Row: {
          cert_number: string
          created_at: string
          grade: string | null
          grader: string
          id: string
          pop_data: NonNullable<Json>
          raw: NonNullable<Json>
          slab_image_url: string | null
          updated_at: string
          user_id: string
          vault_card_id: string
          verified_at: string | null
        }
        ComputedFields: never
        Insert: {
          cert_number: string
          created_at?: string
          grade?: string | null
          grader: string
          id?: string
          pop_data?: NonNullable<Json>
          raw?: NonNullable<Json>
          slab_image_url?: string | null
          updated_at?: string
          user_id: string
          vault_card_id: string
          verified_at?: string | null
        }
        Update: {
          cert_number?: string
          created_at?: string
          grade?: string | null
          grader?: string
          id?: string
          pop_data?: NonNullable<Json>
          raw?: NonNullable<Json>
          slab_image_url?: string | null
          updated_at?: string
          user_id?: string
          vault_card_id?: string
          verified_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "graded_cards_vault_card_id_fkey"
            columns: ["vault_card_id"]
            isOneToOne: false
            referencedRelation: "vault_cards"
            referencedColumns: ["id"]
          },
        ]
      }
      hold_recoveries: {
        Row: {
          created_at: string
          deducted_cents: number
          gross_cents: number
          hold_id: string | null
          id: string
          net_released_cents: number
          notes: string | null
          reference_id: string | null
          remaining_owed_cents: number
          source: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deducted_cents: number
          gross_cents: number
          hold_id?: string | null
          id?: string
          net_released_cents: number
          notes?: string | null
          reference_id?: string | null
          remaining_owed_cents: number
          source?: string
          user_id: string
        }
        Update: {
          created_at?: string
          deducted_cents?: number
          gross_cents?: number
          hold_id?: string | null
          id?: string
          net_released_cents?: number
          notes?: string | null
          reference_id?: string | null
          remaining_owed_cents?: number
          source?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "hold_recoveries_hold_id_fkey"
            columns: ["hold_id"]
            isOneToOne: false
            referencedRelation: "account_holds"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hold_recoveries_hold_id_fkey"
            columns: ["hold_id"]
            isOneToOne: false
            referencedRelation: "v_user_hold_status"
            referencedColumns: ["hold_id"]
          },
        ]
      }
      insurance_claim_evidence: {
        Row: {
          claim_id: string
          created_at: string
          file_path: string
          id: string
          kind: string
          notes: string | null
          uploaded_by: string
        }
        ComputedFields: never
        Insert: {
          claim_id: string
          created_at?: string
          file_path: string
          id?: string
          kind?: string
          notes?: string | null
          uploaded_by: string
        }
        Update: {
          claim_id?: string
          created_at?: string
          file_path?: string
          id?: string
          kind?: string
          notes?: string | null
          uploaded_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "insurance_claim_evidence_claim_id_fkey"
            columns: ["claim_id"]
            isOneToOne: false
            referencedRelation: "insurance_claims"
            referencedColumns: ["id"]
          },
        ]
      }
      insurance_claims: {
        Row: {
          admin_notes: string | null
          claim_amount_cents: number
          claimant_user_id: string
          created_at: string
          decided_at: string | null
          decided_by: string | null
          description: string | null
          id: string
          order_id: string
          provider_claim_ref: string | null
          provider_code: string | null
          reason: Database["public"]["Enums"]["insurance_claim_reason"]
          reimbursed_at: string | null
          reimbursed_cents: number
          status: Database["public"]["Enums"]["insurance_claim_status"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          admin_notes?: string | null
          claim_amount_cents: number
          claimant_user_id: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          description?: string | null
          id?: string
          order_id: string
          provider_claim_ref?: string | null
          provider_code?: string | null
          reason: Database["public"]["Enums"]["insurance_claim_reason"]
          reimbursed_at?: string | null
          reimbursed_cents?: number
          status?: Database["public"]["Enums"]["insurance_claim_status"]
          updated_at?: string
        }
        Update: {
          admin_notes?: string | null
          claim_amount_cents?: number
          claimant_user_id?: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          description?: string | null
          id?: string
          order_id?: string
          provider_claim_ref?: string | null
          provider_code?: string | null
          reason?: Database["public"]["Enums"]["insurance_claim_reason"]
          reimbursed_at?: string | null
          reimbursed_cents?: number
          status?: Database["public"]["Enums"]["insurance_claim_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "insurance_claims_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      insurance_providers: {
        Row: {
          code: string
          created_at: string
          display_name: string
          est_resolution_days: number
          flat_cents: number
          id: string
          is_active: boolean
          max_cents: number
          min_cents: number
          rate_bps: number
          supports_damaged: boolean
          supports_lost: boolean
          supports_stolen: boolean
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          display_name: string
          est_resolution_days?: number
          flat_cents?: number
          id?: string
          is_active?: boolean
          max_cents?: number
          min_cents?: number
          rate_bps?: number
          supports_damaged?: boolean
          supports_lost?: boolean
          supports_stolen?: boolean
        }
        Update: {
          code?: string
          created_at?: string
          display_name?: string
          est_resolution_days?: number
          flat_cents?: number
          id?: string
          is_active?: boolean
          max_cents?: number
          min_cents?: number
          rate_bps?: number
          supports_damaged?: boolean
          supports_lost?: boolean
          supports_stolen?: boolean
        }
        Relationships: []
      }
      ko_requests: {
        Row: {
          created_at: string
          from_avatar_url: string | null
          from_seller_id: string
          from_stream_id: string | null
          from_username: string
          from_viewer_count: number
          id: string
          status: string
          to_seller_id: string
          to_stream_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          from_avatar_url?: string | null
          from_seller_id: string
          from_stream_id?: string | null
          from_username: string
          from_viewer_count?: number
          id?: string
          status?: string
          to_seller_id: string
          to_stream_id: string
        }
        Update: {
          created_at?: string
          from_avatar_url?: string | null
          from_seller_id?: string
          from_stream_id?: string | null
          from_username?: string
          from_viewer_count?: number
          id?: string
          status?: string
          to_seller_id?: string
          to_stream_id?: string
        }
        Relationships: []
      }
      legal_acceptances: {
        Row: {
          accepted_at: string
          document_type: string
          id: string
          ip_address: string | null
          user_agent: string | null
          user_id: string
          version: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string
          document_type: string
          id?: string
          ip_address?: string | null
          user_agent?: string | null
          user_id: string
          version?: string
        }
        Update: {
          accepted_at?: string
          document_type?: string
          id?: string
          ip_address?: string | null
          user_agent?: string | null
          user_id?: string
          version?: string
        }
        Relationships: []
      }
      listing_bids: {
        Row: {
          amount: number
          created_at: string
          id: string
          listing_id: string
          user_id: string
          username: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          id?: string
          listing_id: string
          user_id: string
          username: string
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          listing_id?: string
          user_id?: string
          username?: string
        }
        Relationships: [
          {
            foreignKeyName: "listing_bids_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "listings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "listing_bids_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "listing_bids_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "v_user_hold_status"
            referencedColumns: ["user_id"]
          },
        ]
      }
      listing_boost_settings: {
        Row: {
          custom_cents_per_hour: number
          custom_max_hours: number
          custom_min_hours: number
          custom_weight: number
          feed_percent: number
          free_cooldown_days: number
          free_hours: number
          free_weight: number
          id: boolean
          max_paid_per_seller: number
          packages: NonNullable<Json>
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          custom_cents_per_hour?: number
          custom_max_hours?: number
          custom_min_hours?: number
          custom_weight?: number
          feed_percent?: number
          free_cooldown_days?: number
          free_hours?: number
          free_weight?: number
          id?: boolean
          max_paid_per_seller?: number
          packages?: NonNullable<Json>
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          custom_cents_per_hour?: number
          custom_max_hours?: number
          custom_min_hours?: number
          custom_weight?: number
          feed_percent?: number
          free_cooldown_days?: number
          free_hours?: number
          free_weight?: number
          id?: boolean
          max_paid_per_seller?: number
          packages?: NonNullable<Json>
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      listing_boosts: {
        Row: {
          amount_cents: number
          cancelled_by: string | null
          created_at: string
          ends_at: string | null
          environment: string
          hours: number
          id: string
          kind: string
          listing_id: string
          package_key: string
          seller_id: string
          starts_at: string | null
          status: string
          stripe_checkout_session_id: string | null
          stripe_payment_intent_id: string | null
          weight: number
        }
        ComputedFields: never
        Insert: {
          amount_cents?: number
          cancelled_by?: string | null
          created_at?: string
          ends_at?: string | null
          environment?: string
          hours: number
          id?: string
          kind: string
          listing_id: string
          package_key: string
          seller_id: string
          starts_at?: string | null
          status?: string
          stripe_checkout_session_id?: string | null
          stripe_payment_intent_id?: string | null
          weight?: number
        }
        Update: {
          amount_cents?: number
          cancelled_by?: string | null
          created_at?: string
          ends_at?: string | null
          environment?: string
          hours?: number
          id?: string
          kind?: string
          listing_id?: string
          package_key?: string
          seller_id?: string
          starts_at?: string | null
          status?: string
          stripe_checkout_session_id?: string | null
          stripe_payment_intent_id?: string | null
          weight?: number
        }
        Relationships: [
          {
            foreignKeyName: "listing_boosts_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "listings"
            referencedColumns: ["id"]
          },
        ]
      }
      listing_category_corrections: {
        Row: {
          corrected_at: string
          listing_id: string
          old_category: string | null
          old_department: string | null
        }
        ComputedFields: never
        Insert: {
          corrected_at?: string
          listing_id: string
          old_category?: string | null
          old_department?: string | null
        }
        Update: {
          corrected_at?: string
          listing_id?: string
          old_category?: string | null
          old_department?: string | null
        }
        Relationships: []
      }
      listing_favorites: {
        Row: {
          alerts_enabled: boolean
          created_at: string
          listing_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          alerts_enabled?: boolean
          created_at?: string
          listing_id: string
          user_id: string
        }
        Update: {
          alerts_enabled?: boolean
          created_at?: string
          listing_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "listing_favorites_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "listings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "listing_favorites_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "listing_favorites_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "v_user_hold_status"
            referencedColumns: ["user_id"]
          },
        ]
      }
      listing_moderation_checks: {
        Row: {
          categories: string[]
          created_at: string
          id: string
          image_sha256: string | null
          listing_id: string
          model: string | null
          reasons: string | null
          review_status: string
          reviewed_at: string | null
          reviewer_id: string | null
          risk_score: number
          seller_id: string
          verdict: string
        }
        ComputedFields: never
        Insert: {
          categories?: string[]
          created_at?: string
          id?: string
          image_sha256?: string | null
          listing_id: string
          model?: string | null
          reasons?: string | null
          review_status?: string
          reviewed_at?: string | null
          reviewer_id?: string | null
          risk_score?: number
          seller_id: string
          verdict: string
        }
        Update: {
          categories?: string[]
          created_at?: string
          id?: string
          image_sha256?: string | null
          listing_id?: string
          model?: string | null
          reasons?: string | null
          review_status?: string
          reviewed_at?: string | null
          reviewer_id?: string | null
          risk_score?: number
          seller_id?: string
          verdict?: string
        }
        Relationships: [
          {
            foreignKeyName: "listing_moderation_checks_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "listings"
            referencedColumns: ["id"]
          },
        ]
      }
      listing_pickup_options: {
        Row: {
          listing_id: string
          mode: string
          place_id: string | null
          seller_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          listing_id: string
          mode: string
          place_id?: string | null
          seller_id: string
          updated_at?: string
        }
        Update: {
          listing_id?: string
          mode?: string
          place_id?: string | null
          seller_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "listing_pickup_options_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "pickup_places"
            referencedColumns: ["id"]
          },
        ]
      }
      listings: {
        Row: {
          accepts_offers: boolean
          accepts_trades: boolean
          auction_ends_at: string | null
          auction_status: string
          back_image_url: string | null
          blocked_countries: string[]
          buy_now_price: number | null
          category: string | null
          channel: string
          closed_at: string | null
          closed_by: string | null
          closed_winner_id: string | null
          condition: Database["public"]["Enums"]["card_condition"] | null
          created_at: string
          current_bid: number | null
          custom_price: number | null
          custom_price_source: string | null
          department: string | null
          description: string | null
          expires_at: string
          height_in: number | null
          id: string
          image_url: string | null
          insurance_auto_add_by_seller: boolean
          insurance_default: Database["public"]["Enums"]["insurance_default_mode"]
          insurance_paid_by: Database["public"]["Enums"]["insurance_payer"]
          is_auction: boolean
          is_demo: boolean
          last_sold_price: number | null
          length_in: number | null
          listing_type: string
          market_price: number | null
          price: number | null
          price_high: number | null
          price_locked: boolean
          price_low: number | null
          price_source: string | null
          price_source_url: string | null
          price_updated_at: string | null
          pricing_details: NonNullable<Json>
          product_details: NonNullable<Json>
          quantity: number
          recent_sales_avg: number | null
          reserve_price: number | null
          seller_id: string
          shipping_preset: string | null
          shipping_price: number | null
          ships_internationally: boolean
          sold_count: number
          starting_bid: number | null
          tcg_number: string | null
          tcg_set: string | null
          tcg_year: string | null
          title: string
          top_bidder_id: string | null
          vault_card_id: string | null
          visibility: string
          weight_oz: number | null
          width_in: number | null
          community_listing_feed_visible: boolean | null
          community_listing_public: boolean | null
          community_listing_sold: boolean | null
        }
        ComputedFields:
          | "community_listing_feed_visible"
          | "community_listing_public"
          | "community_listing_sold"
        Insert: {
          accepts_offers?: boolean
          accepts_trades?: boolean
          auction_ends_at?: string | null
          auction_status?: string
          back_image_url?: string | null
          blocked_countries?: string[]
          buy_now_price?: number | null
          category?: string | null
          channel?: string
          closed_at?: string | null
          closed_by?: string | null
          closed_winner_id?: string | null
          condition?: Database["public"]["Enums"]["card_condition"] | null
          created_at?: string
          current_bid?: number | null
          custom_price?: number | null
          custom_price_source?: string | null
          department?: string | null
          description?: string | null
          expires_at?: string
          height_in?: number | null
          id?: string
          image_url?: string | null
          insurance_auto_add_by_seller?: boolean
          insurance_default?: Database["public"]["Enums"]["insurance_default_mode"]
          insurance_paid_by?: Database["public"]["Enums"]["insurance_payer"]
          is_auction?: boolean
          is_demo?: boolean
          last_sold_price?: number | null
          length_in?: number | null
          listing_type?: string
          market_price?: number | null
          price?: number | null
          price_high?: number | null
          price_locked?: boolean
          price_low?: number | null
          price_source?: string | null
          price_source_url?: string | null
          price_updated_at?: string | null
          pricing_details?: NonNullable<Json>
          product_details?: NonNullable<Json>
          quantity?: number
          recent_sales_avg?: number | null
          reserve_price?: number | null
          seller_id: string
          shipping_preset?: string | null
          shipping_price?: number | null
          ships_internationally?: boolean
          sold_count?: number
          starting_bid?: number | null
          tcg_number?: string | null
          tcg_set?: string | null
          tcg_year?: string | null
          title: string
          top_bidder_id?: string | null
          vault_card_id?: string | null
          visibility?: string
          weight_oz?: number | null
          width_in?: number | null
        }
        Update: {
          accepts_offers?: boolean
          accepts_trades?: boolean
          auction_ends_at?: string | null
          auction_status?: string
          back_image_url?: string | null
          blocked_countries?: string[]
          buy_now_price?: number | null
          category?: string | null
          channel?: string
          closed_at?: string | null
          closed_by?: string | null
          closed_winner_id?: string | null
          condition?: Database["public"]["Enums"]["card_condition"] | null
          created_at?: string
          current_bid?: number | null
          custom_price?: number | null
          custom_price_source?: string | null
          department?: string | null
          description?: string | null
          expires_at?: string
          height_in?: number | null
          id?: string
          image_url?: string | null
          insurance_auto_add_by_seller?: boolean
          insurance_default?: Database["public"]["Enums"]["insurance_default_mode"]
          insurance_paid_by?: Database["public"]["Enums"]["insurance_payer"]
          is_auction?: boolean
          is_demo?: boolean
          last_sold_price?: number | null
          length_in?: number | null
          listing_type?: string
          market_price?: number | null
          price?: number | null
          price_high?: number | null
          price_locked?: boolean
          price_low?: number | null
          price_source?: string | null
          price_source_url?: string | null
          price_updated_at?: string | null
          pricing_details?: NonNullable<Json>
          product_details?: NonNullable<Json>
          quantity?: number
          recent_sales_avg?: number | null
          reserve_price?: number | null
          seller_id?: string
          shipping_preset?: string | null
          shipping_price?: number | null
          ships_internationally?: boolean
          sold_count?: number
          starting_bid?: number | null
          tcg_number?: string | null
          tcg_set?: string | null
          tcg_year?: string | null
          title?: string
          top_bidder_id?: string | null
          vault_card_id?: string | null
          visibility?: string
          weight_oz?: number | null
          width_in?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "listings_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "listings_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: false
            referencedRelation: "v_user_hold_status"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "listings_vault_card_id_fkey"
            columns: ["vault_card_id"]
            isOneToOne: false
            referencedRelation: "vault_cards"
            referencedColumns: ["id"]
          },
        ]
      }
      live_bid_blocks: {
        Row: {
          created_at: string
          created_by: string | null
          expires_at: string | null
          id: string
          reason: string | null
          stream_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          id?: string
          reason?: string | null
          stream_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          id?: string
          reason?: string | null
          stream_id?: string
          user_id?: string
        }
        Relationships: []
      }
      live_bids: {
        Row: {
          amount: number
          bidder_id: string
          bidder_username: string | null
          created_at: string
          id: string
          round_number: number | null
          stream_id: string
          was_anti_snipe: boolean
          was_sudden_death: boolean
        }
        ComputedFields: never
        Insert: {
          amount: number
          bidder_id: string
          bidder_username?: string | null
          created_at?: string
          id?: string
          round_number?: number | null
          stream_id: string
          was_anti_snipe?: boolean
          was_sudden_death?: boolean
        }
        Update: {
          amount?: number
          bidder_id?: string
          bidder_username?: string | null
          created_at?: string
          id?: string
          round_number?: number | null
          stream_id?: string
          was_anti_snipe?: boolean
          was_sudden_death?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "live_bids_stream_id_fkey"
            columns: ["stream_id"]
            isOneToOne: false
            referencedRelation: "live_streams"
            referencedColumns: ["id"]
          },
        ]
      }
      live_broadcast_health: {
        Row: {
          down_since: string | null
          heartbeat_at: string
          host_id: string
          state: string
          stream_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          down_since?: string | null
          heartbeat_at?: string
          host_id: string
          state: string
          stream_id: string
          updated_at?: string
        }
        Update: {
          down_since?: string | null
          heartbeat_at?: string
          host_id?: string
          state?: string
          stream_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "live_broadcast_health_stream_id_fkey"
            columns: ["stream_id"]
            isOneToOne: true
            referencedRelation: "live_streams"
            referencedColumns: ["id"]
          },
        ]
      }
      live_capture_settings: {
        Row: {
          capture_phrase: string
          seller_id: string
          updated_at: string
          voice_capture_enabled: boolean
        }
        ComputedFields: never
        Insert: {
          capture_phrase?: string
          seller_id: string
          updated_at?: string
          voice_capture_enabled?: boolean
        }
        Update: {
          capture_phrase?: string
          seller_id?: string
          updated_at?: string
          voice_capture_enabled?: boolean
        }
        Relationships: []
      }
      live_chat_notes: {
        Row: {
          author_id: string
          author_username: string
          cleared_at: string | null
          content: string
          created_at: string
          expires_at: string
          id: string
          stream_id: string
        }
        ComputedFields: never
        Insert: {
          author_id: string
          author_username: string
          cleared_at?: string | null
          content: string
          created_at?: string
          expires_at: string
          id?: string
          stream_id: string
        }
        Update: {
          author_id?: string
          author_username?: string
          cleared_at?: string | null
          content?: string
          created_at?: string
          expires_at?: string
          id?: string
          stream_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "live_chat_notes_stream_id_fkey"
            columns: ["stream_id"]
            isOneToOne: false
            referencedRelation: "live_streams"
            referencedColumns: ["id"]
          },
        ]
      }
      live_checkout_batches: {
        Row: {
          authorized_cents: number
          capture_before: string | null
          capture_cents: number | null
          captured_cents: number | null
          created_at: string
          id: string
          session_id: string
          status: string
          stripe_payment_intent_id: string | null
          stripe_payment_method_id: string
          supports_increment: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          authorized_cents: number
          capture_before?: string | null
          capture_cents?: number | null
          captured_cents?: number | null
          created_at?: string
          id?: string
          session_id: string
          status?: string
          stripe_payment_intent_id?: string | null
          stripe_payment_method_id: string
          supports_increment?: boolean
          updated_at?: string
        }
        Update: {
          authorized_cents?: number
          capture_before?: string | null
          capture_cents?: number | null
          captured_cents?: number | null
          created_at?: string
          id?: string
          session_id?: string
          status?: string
          stripe_payment_intent_id?: string | null
          stripe_payment_method_id?: string
          supports_increment?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "live_checkout_batches_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "live_checkout_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      live_checkout_events: {
        Row: {
          amount_cents: number | null
          batch_id: string | null
          created_at: string
          detail: NonNullable<Json>
          id: number
          kind: string
          order_id: string | null
          session_id: string
        }
        ComputedFields: never
        Insert: {
          amount_cents?: number | null
          batch_id?: string | null
          created_at?: string
          detail?: NonNullable<Json>
          id?: number
          kind: string
          order_id?: string | null
          session_id: string
        }
        Update: {
          amount_cents?: number | null
          batch_id?: string | null
          created_at?: string
          detail?: NonNullable<Json>
          id?: number
          kind?: string
          order_id?: string | null
          session_id?: string
        }
        Relationships: []
      }
      live_checkout_items: {
        Row: {
          attempts: number
          batch_id: string | null
          commission_cents: number
          company_processing_cents: number
          created_at: string
          failure_message: string | null
          final_processing_cents: number | null
          final_shipping_cents: number | null
          final_tax_cents: number | null
          final_total_cents: number | null
          id: string
          item_cents: number
          order_id: string
          processing_cents: number
          seller_processing_cents: number
          session_id: string
          shipping_cents: number
          state: string
          tax_cents: number
          title: string | null
          total_cents: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          batch_id?: string | null
          commission_cents?: number
          company_processing_cents?: number
          created_at?: string
          failure_message?: string | null
          final_processing_cents?: number | null
          final_shipping_cents?: number | null
          final_tax_cents?: number | null
          final_total_cents?: number | null
          id?: string
          item_cents?: number
          order_id: string
          processing_cents?: number
          seller_processing_cents?: number
          session_id: string
          shipping_cents?: number
          state?: string
          tax_cents?: number
          title?: string | null
          total_cents?: number
          updated_at?: string
        }
        Update: {
          attempts?: number
          batch_id?: string | null
          commission_cents?: number
          company_processing_cents?: number
          created_at?: string
          failure_message?: string | null
          final_processing_cents?: number | null
          final_shipping_cents?: number | null
          final_tax_cents?: number | null
          final_total_cents?: number | null
          id?: string
          item_cents?: number
          order_id?: string
          processing_cents?: number
          seller_processing_cents?: number
          session_id?: string
          shipping_cents?: number
          state?: string
          tax_cents?: number
          title?: string | null
          total_cents?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "live_checkout_items_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "live_checkout_batches"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "live_checkout_items_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "live_checkout_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      live_checkout_sessions: {
        Row: {
          buyer_id: string
          card_funding: string | null
          claim_token: string | null
          claim_until: string | null
          consent_at: string
          consent_text: string
          created_at: string
          id: string
          payment_method_row: string
          seller_id: string
          settled_at: string | null
          status: string
          stream_id: string
        }
        ComputedFields: never
        Insert: {
          buyer_id: string
          card_funding?: string | null
          claim_token?: string | null
          claim_until?: string | null
          consent_at?: string
          consent_text: string
          created_at?: string
          id?: string
          payment_method_row: string
          seller_id: string
          settled_at?: string | null
          status?: string
          stream_id: string
        }
        Update: {
          buyer_id?: string
          card_funding?: string | null
          claim_token?: string | null
          claim_until?: string | null
          consent_at?: string
          consent_text?: string
          created_at?: string
          id?: string
          payment_method_row?: string
          seller_id?: string
          settled_at?: string | null
          status?: string
          stream_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "live_checkout_sessions_stream_id_fkey"
            columns: ["stream_id"]
            isOneToOne: false
            referencedRelation: "live_streams"
            referencedColumns: ["id"]
          },
        ]
      }
      live_checkout_settings: {
        Row: {
          enabled: boolean
          id: boolean
          increment_checked_at: string | null
          increment_requestable: boolean | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean
          id?: boolean
          increment_checked_at?: string | null
          increment_requestable?: boolean | null
          updated_at?: string
        }
        Update: {
          enabled?: boolean
          id?: boolean
          increment_checked_at?: string | null
          increment_requestable?: boolean | null
          updated_at?: string
        }
        Relationships: []
      }
      live_sale_evidence: {
        Row: {
          buyer_id: string
          byte_size: number | null
          capture_source: string
          captured_at: string | null
          content_type: string | null
          created_at: string
          deleted_at: string | null
          deletion_mode: string | null
          deletion_request_id: string | null
          duration_ms: number | null
          failure_reason: string | null
          id: string
          kind: string
          object_path: string | null
          order_id: string
          quality_flags: string[]
          seller_id: string
          sha256: string | null
          status: string
          stream_id: string
          verified_at: string | null
        }
        ComputedFields: never
        Insert: {
          buyer_id: string
          byte_size?: number | null
          capture_source: string
          captured_at?: string | null
          content_type?: string | null
          created_at?: string
          deleted_at?: string | null
          deletion_mode?: string | null
          deletion_request_id?: string | null
          duration_ms?: number | null
          failure_reason?: string | null
          id?: string
          kind: string
          object_path?: string | null
          order_id: string
          quality_flags?: string[]
          seller_id: string
          sha256?: string | null
          status: string
          stream_id: string
          verified_at?: string | null
        }
        Update: {
          buyer_id?: string
          byte_size?: number | null
          capture_source?: string
          captured_at?: string | null
          content_type?: string | null
          created_at?: string
          deleted_at?: string | null
          deletion_mode?: string | null
          deletion_request_id?: string | null
          duration_ms?: number | null
          failure_reason?: string | null
          id?: string
          kind?: string
          object_path?: string | null
          order_id?: string
          quality_flags?: string[]
          seller_id?: string
          sha256?: string | null
          status?: string
          stream_id?: string
          verified_at?: string | null
        }
        Relationships: []
      }
      live_sale_evidence_audit: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          details: NonNullable<Json>
          evidence_id: string | null
          id: number
          order_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          evidence_id?: string | null
          id?: never
          order_id?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          evidence_id?: string | null
          id?: never
          order_id?: string | null
        }
        Relationships: []
      }
      live_sale_evidence_config: {
        Row: {
          id: boolean
          missing_sweep_from: string | null
        }
        ComputedFields: never
        Insert: {
          id?: boolean
          missing_sweep_from?: string | null
        }
        Update: {
          id?: boolean
          missing_sweep_from?: string | null
        }
        Relationships: []
      }
      live_sale_evidence_holds: {
        Row: {
          hold_type: string
          id: string
          order_id: string
          placed_at: string
          placed_by: string
          reason: string
          release_note: string | null
          released_at: string | null
          released_by: string | null
        }
        ComputedFields: never
        Insert: {
          hold_type: string
          id?: string
          order_id: string
          placed_at?: string
          placed_by: string
          reason: string
          release_note?: string | null
          released_at?: string | null
          released_by?: string | null
        }
        Update: {
          hold_type?: string
          id?: string
          order_id?: string
          placed_at?: string
          placed_by?: string
          reason?: string
          release_note?: string | null
          released_at?: string | null
          released_by?: string | null
        }
        Relationships: []
      }
      live_sale_evidence_orders: {
        Row: {
          buyer_id: string
          created_at: string
          order_id: string
          photo_failure: string | null
          photo_status: string
          seller_id: string
          staff_notified_at: string | null
          stream_id: string
          updated_at: string
          video_failure: string | null
          video_status: string
        }
        ComputedFields: never
        Insert: {
          buyer_id: string
          created_at?: string
          order_id: string
          photo_failure?: string | null
          photo_status?: string
          seller_id: string
          staff_notified_at?: string | null
          stream_id: string
          updated_at?: string
          video_failure?: string | null
          video_status?: string
        }
        Update: {
          buyer_id?: string
          created_at?: string
          order_id?: string
          photo_failure?: string | null
          photo_status?: string
          seller_id?: string
          staff_notified_at?: string | null
          stream_id?: string
          updated_at?: string
          video_failure?: string | null
          video_status?: string
        }
        Relationships: []
      }
      live_sale_video_deletion_requests: {
        Row: {
          case_references: NonNullable<Json>
          closed_at: string | null
          closed_by: string | null
          closing_note: string | null
          evidence_id: string
          first_approved_at: string | null
          first_approver: string | null
          first_justification: string | null
          id: string
          justification: string
          order_id: string
          requested_at: string
          requested_by: string
          second_approved_at: string | null
          second_approver: string | null
          second_justification: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          case_references: NonNullable<Json>
          closed_at?: string | null
          closed_by?: string | null
          closing_note?: string | null
          evidence_id: string
          first_approved_at?: string | null
          first_approver?: string | null
          first_justification?: string | null
          id?: string
          justification: string
          order_id: string
          requested_at?: string
          requested_by: string
          second_approved_at?: string | null
          second_approver?: string | null
          second_justification?: string | null
          status?: string
        }
        Update: {
          case_references?: NonNullable<Json>
          closed_at?: string | null
          closed_by?: string | null
          closing_note?: string | null
          evidence_id?: string
          first_approved_at?: string | null
          first_approver?: string | null
          first_justification?: string | null
          id?: string
          justification?: string
          order_id?: string
          requested_at?: string
          requested_by?: string
          second_approved_at?: string | null
          second_approver?: string | null
          second_justification?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "live_sale_video_deletion_requests_evidence_id_fkey"
            columns: ["evidence_id"]
            isOneToOne: false
            referencedRelation: "live_sale_evidence"
            referencedColumns: ["id"]
          },
        ]
      }
      live_shipping_settings: {
        Row: {
          created_at: string
          method: string
          preset: string
          price_cents: number
          rules: NonNullable<Json>
          seller_id: string
          updated_at: string
          version: number
          weight_oz: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          method: string
          preset: string
          price_cents: number
          rules?: NonNullable<Json>
          seller_id: string
          updated_at?: string
          version?: number
          weight_oz: number
        }
        Update: {
          created_at?: string
          method?: string
          preset?: string
          price_cents?: number
          rules?: NonNullable<Json>
          seller_id?: string
          updated_at?: string
          version?: number
          weight_oz?: number
        }
        Relationships: [
          {
            foreignKeyName: "live_shipping_settings_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "live_shipping_settings_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: true
            referencedRelation: "v_user_hold_status"
            referencedColumns: ["user_id"]
          },
        ]
      }
      live_show_boost_settings: {
        Row: {
          allowance_per_week: number
          duration_minutes: number
          id: boolean
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          allowance_per_week?: number
          duration_minutes?: number
          id?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          allowance_per_week?: number
          duration_minutes?: number
          id?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      live_show_free_boosts: {
        Row: {
          created_at: string
          duration_minutes: number
          ends_at: string
          id: string
          seller_id: string
          starts_at: string
          stream_id: string
          week_start: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          duration_minutes: number
          ends_at: string
          id?: string
          seller_id: string
          starts_at: string
          stream_id: string
          week_start: string
        }
        Update: {
          created_at?: string
          duration_minutes?: number
          ends_at?: string
          id?: string
          seller_id?: string
          starts_at?: string
          stream_id?: string
          week_start?: string
        }
        Relationships: []
      }
      live_stage_layouts: {
        Row: {
          h: number
          hidden: boolean
          label: string | null
          object_fit: string
          source_key: string
          source_type: string
          stream_id: string
          tile_user_id: string
          updated_at: string
          updated_by: string | null
          w: number
          x: number
          y: number
          z: number
          zoom: number
        }
        ComputedFields: never
        Insert: {
          h?: number
          hidden?: boolean
          label?: string | null
          object_fit?: string
          source_key: string
          source_type?: string
          stream_id: string
          tile_user_id: string
          updated_at?: string
          updated_by?: string | null
          w?: number
          x?: number
          y?: number
          z?: number
          zoom?: number
        }
        Update: {
          h?: number
          hidden?: boolean
          label?: string | null
          object_fit?: string
          source_key?: string
          source_type?: string
          stream_id?: string
          tile_user_id?: string
          updated_at?: string
          updated_by?: string | null
          w?: number
          x?: number
          y?: number
          z?: number
          zoom?: number
        }
        Relationships: [
          {
            foreignKeyName: "live_stage_layouts_stream_id_fkey"
            columns: ["stream_id"]
            isOneToOne: false
            referencedRelation: "live_streams"
            referencedColumns: ["id"]
          },
        ]
      }
      live_stream_attendance: {
        Row: {
          first_seen_at: string
          last_seen_at: string
          role: string
          stream_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          first_seen_at?: string
          last_seen_at?: string
          role?: string
          stream_id: string
          user_id: string
        }
        Update: {
          first_seen_at?: string
          last_seen_at?: string
          role?: string
          stream_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "live_stream_attendance_stream_id_fkey"
            columns: ["stream_id"]
            isOneToOne: false
            referencedRelation: "live_streams"
            referencedColumns: ["id"]
          },
        ]
      }
      live_stream_credentials: {
        Row: {
          cf_live_input_id: string | null
          cf_rtmps_url: string | null
          cf_stream_key: string | null
          cf_whip_url: string | null
          created_at: string
          stream_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cf_live_input_id?: string | null
          cf_rtmps_url?: string | null
          cf_stream_key?: string | null
          cf_whip_url?: string | null
          created_at?: string
          stream_id: string
          updated_at?: string
        }
        Update: {
          cf_live_input_id?: string | null
          cf_rtmps_url?: string | null
          cf_stream_key?: string | null
          cf_whip_url?: string | null
          created_at?: string
          stream_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "live_stream_credentials_stream_id_fkey"
            columns: ["stream_id"]
            isOneToOne: true
            referencedRelation: "live_streams"
            referencedColumns: ["id"]
          },
        ]
      }
      live_stream_presence: {
        Row: {
          avatar_url: string | null
          last_seen_at: string
          stream_id: string
          user_id: string
          username: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          last_seen_at?: string
          stream_id: string
          user_id: string
          username: string
        }
        Update: {
          avatar_url?: string | null
          last_seen_at?: string
          stream_id?: string
          user_id?: string
          username?: string
        }
        Relationships: []
      }
      live_stream_stats: {
        Row: {
          peak_at: string | null
          peak_viewers: number
          stream_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          peak_at?: string | null
          peak_viewers?: number
          stream_id: string
          updated_at?: string
        }
        Update: {
          peak_at?: string | null
          peak_viewers?: number
          stream_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "live_stream_stats_stream_id_fkey"
            columns: ["stream_id"]
            isOneToOne: true
            referencedRelation: "live_streams"
            referencedColumns: ["id"]
          },
        ]
      }
      live_streams: {
        Row: {
          allow_collab_requests: boolean
          auction_reveal_mode: string
          auto_end_reason: string | null
          blocked_countries: string[]
          break_characters: Json | null
          break_force_visible: boolean
          break_mode: string | null
          break_slot_count: number | null
          break_slot_prefix: string | null
          break_slot_price: number
          break_teams: Json | null
          break_wheel_ends_at: string | null
          break_wheel_last_winner_label: string | null
          break_wheel_last_winner_username: string | null
          break_wheel_spinning: boolean
          break_wheel_started_at: string | null
          break_wheel_target_slot: number | null
          category: string | null
          cf_playback_hls: string | null
          cf_video_uid: string | null
          cf_whip_url: string | null
          chat_slow_mode_sec: number
          created_at: string
          creator_tier: string
          current_bid: number
          current_bidder_id: string | null
          current_condition:
            | Database["public"]["Enums"]["card_condition"]
            | null
          current_item: string | null
          current_tcg_number: string | null
          current_tcg_set: string | null
          default_condition:
            | Database["public"]["Enums"]["card_condition"]
            | null
          default_starting_bid: number
          default_timer_sec: number
          ended_at: string | null
          ends_at: string | null
          flex_extended_until: string | null
          free_promotion_until: string | null
          id: string
          inactivity_auto_end_after: string | null
          inactivity_warning_at: string | null
          is_active: boolean
          is_demo: boolean
          is_private: boolean
          item_description: string | null
          item_image_url: string | null
          ko_accepts_requests: boolean
          ko_active: boolean
          ko_destinations: NonNullable<Json>
          ko_message: string | null
          ko_started_at: string | null
          last_activity_at: string
          last_activity_type: string
          last_host_confirmed_at: string | null
          last_promoted_at: string | null
          listing_type: string
          max_collab_count: number
          min_bid_increment: number
          minutes_credited: number
          mode: string
          pause_message: string | null
          pause_started_at: string | null
          pause_until: string | null
          pinned_card: Json | null
          promotion_active_until: string | null
          promotion_min_amount: number
          promotion_score: number
          promotions_enabled: boolean
          quantity: number
          quantity_remaining: number | null
          quick_start_enabled: boolean
          quick_start_quantity: number
          quick_start_remaining: number | null
          recurrence: string
          recurrence_parent_id: string | null
          recurrence_until: string | null
          round_number: number
          scheduled_for: string | null
          seller_id: string
          shipping_method: string | null
          shipping_price: number | null
          shipping_service_tier: string | null
          ships_internationally: boolean
          snipe_extends: number
          snipe_price: number | null
          started_at: string | null
          starting_bid: number
          status: string
          stream_soft_reminder_at: string | null
          stream_type: string
          sudden_death_active: boolean
          sudden_death_enabled: boolean
          sudden_death_max_triggers: number
          sudden_death_seconds_added: number
          sudden_death_triggers_used: number
          tcg_tags: string[]
          thumbnail_url: string | null
          title: string
          total_promoted_amount: number
          video_filter: string
          voice_trigger_enabled: boolean
          voice_trigger_phrase: string | null
          winner_id: string | null
          winner_username: string | null
          winning_bid: number | null
        }
        ComputedFields: never
        Insert: {
          allow_collab_requests?: boolean
          auction_reveal_mode?: string
          auto_end_reason?: string | null
          blocked_countries?: string[]
          break_characters?: Json | null
          break_force_visible?: boolean
          break_mode?: string | null
          break_slot_count?: number | null
          break_slot_prefix?: string | null
          break_slot_price?: number
          break_teams?: Json | null
          break_wheel_ends_at?: string | null
          break_wheel_last_winner_label?: string | null
          break_wheel_last_winner_username?: string | null
          break_wheel_spinning?: boolean
          break_wheel_started_at?: string | null
          break_wheel_target_slot?: number | null
          category?: string | null
          cf_playback_hls?: string | null
          cf_video_uid?: string | null
          cf_whip_url?: string | null
          chat_slow_mode_sec?: number
          created_at?: string
          creator_tier?: string
          current_bid?: number
          current_bidder_id?: string | null
          current_condition?:
            | Database["public"]["Enums"]["card_condition"]
            | null
          current_item?: string | null
          current_tcg_number?: string | null
          current_tcg_set?: string | null
          default_condition?:
            | Database["public"]["Enums"]["card_condition"]
            | null
          default_starting_bid?: number
          default_timer_sec?: number
          ended_at?: string | null
          ends_at?: string | null
          flex_extended_until?: string | null
          free_promotion_until?: string | null
          id?: string
          inactivity_auto_end_after?: string | null
          inactivity_warning_at?: string | null
          is_active?: boolean
          is_demo?: boolean
          is_private?: boolean
          item_description?: string | null
          item_image_url?: string | null
          ko_accepts_requests?: boolean
          ko_active?: boolean
          ko_destinations?: NonNullable<Json>
          ko_message?: string | null
          ko_started_at?: string | null
          last_activity_at?: string
          last_activity_type?: string
          last_host_confirmed_at?: string | null
          last_promoted_at?: string | null
          listing_type?: string
          max_collab_count?: number
          min_bid_increment?: number
          minutes_credited?: number
          mode?: string
          pause_message?: string | null
          pause_started_at?: string | null
          pause_until?: string | null
          pinned_card?: Json | null
          promotion_active_until?: string | null
          promotion_min_amount?: number
          promotion_score?: number
          promotions_enabled?: boolean
          quantity?: number
          quantity_remaining?: number | null
          quick_start_enabled?: boolean
          quick_start_quantity?: number
          quick_start_remaining?: number | null
          recurrence?: string
          recurrence_parent_id?: string | null
          recurrence_until?: string | null
          round_number?: number
          scheduled_for?: string | null
          seller_id: string
          shipping_method?: string | null
          shipping_price?: number | null
          shipping_service_tier?: string | null
          ships_internationally?: boolean
          snipe_extends?: number
          snipe_price?: number | null
          started_at?: string | null
          starting_bid?: number
          status?: string
          stream_soft_reminder_at?: string | null
          stream_type?: string
          sudden_death_active?: boolean
          sudden_death_enabled?: boolean
          sudden_death_max_triggers?: number
          sudden_death_seconds_added?: number
          sudden_death_triggers_used?: number
          tcg_tags?: string[]
          thumbnail_url?: string | null
          title: string
          total_promoted_amount?: number
          video_filter?: string
          voice_trigger_enabled?: boolean
          voice_trigger_phrase?: string | null
          winner_id?: string | null
          winner_username?: string | null
          winning_bid?: number | null
        }
        Update: {
          allow_collab_requests?: boolean
          auction_reveal_mode?: string
          auto_end_reason?: string | null
          blocked_countries?: string[]
          break_characters?: Json | null
          break_force_visible?: boolean
          break_mode?: string | null
          break_slot_count?: number | null
          break_slot_prefix?: string | null
          break_slot_price?: number
          break_teams?: Json | null
          break_wheel_ends_at?: string | null
          break_wheel_last_winner_label?: string | null
          break_wheel_last_winner_username?: string | null
          break_wheel_spinning?: boolean
          break_wheel_started_at?: string | null
          break_wheel_target_slot?: number | null
          category?: string | null
          cf_playback_hls?: string | null
          cf_video_uid?: string | null
          cf_whip_url?: string | null
          chat_slow_mode_sec?: number
          created_at?: string
          creator_tier?: string
          current_bid?: number
          current_bidder_id?: string | null
          current_condition?:
            | Database["public"]["Enums"]["card_condition"]
            | null
          current_item?: string | null
          current_tcg_number?: string | null
          current_tcg_set?: string | null
          default_condition?:
            | Database["public"]["Enums"]["card_condition"]
            | null
          default_starting_bid?: number
          default_timer_sec?: number
          ended_at?: string | null
          ends_at?: string | null
          flex_extended_until?: string | null
          free_promotion_until?: string | null
          id?: string
          inactivity_auto_end_after?: string | null
          inactivity_warning_at?: string | null
          is_active?: boolean
          is_demo?: boolean
          is_private?: boolean
          item_description?: string | null
          item_image_url?: string | null
          ko_accepts_requests?: boolean
          ko_active?: boolean
          ko_destinations?: NonNullable<Json>
          ko_message?: string | null
          ko_started_at?: string | null
          last_activity_at?: string
          last_activity_type?: string
          last_host_confirmed_at?: string | null
          last_promoted_at?: string | null
          listing_type?: string
          max_collab_count?: number
          min_bid_increment?: number
          minutes_credited?: number
          mode?: string
          pause_message?: string | null
          pause_started_at?: string | null
          pause_until?: string | null
          pinned_card?: Json | null
          promotion_active_until?: string | null
          promotion_min_amount?: number
          promotion_score?: number
          promotions_enabled?: boolean
          quantity?: number
          quantity_remaining?: number | null
          quick_start_enabled?: boolean
          quick_start_quantity?: number
          quick_start_remaining?: number | null
          recurrence?: string
          recurrence_parent_id?: string | null
          recurrence_until?: string | null
          round_number?: number
          scheduled_for?: string | null
          seller_id?: string
          shipping_method?: string | null
          shipping_price?: number | null
          shipping_service_tier?: string | null
          ships_internationally?: boolean
          snipe_extends?: number
          snipe_price?: number | null
          started_at?: string | null
          starting_bid?: number
          status?: string
          stream_soft_reminder_at?: string | null
          stream_type?: string
          sudden_death_active?: boolean
          sudden_death_enabled?: boolean
          sudden_death_max_triggers?: number
          sudden_death_seconds_added?: number
          sudden_death_triggers_used?: number
          tcg_tags?: string[]
          thumbnail_url?: string | null
          title?: string
          total_promoted_amount?: number
          video_filter?: string
          voice_trigger_enabled?: boolean
          voice_trigger_phrase?: string | null
          winner_id?: string | null
          winner_username?: string | null
          winning_bid?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "live_streams_current_bidder_id_fkey"
            columns: ["current_bidder_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "live_streams_current_bidder_id_fkey"
            columns: ["current_bidder_id"]
            isOneToOne: false
            referencedRelation: "v_user_hold_status"
            referencedColumns: ["user_id"]
          },
          {
            foreignKeyName: "live_streams_recurrence_parent_id_fkey"
            columns: ["recurrence_parent_id"]
            isOneToOne: false
            referencedRelation: "live_streams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "live_streams_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "live_streams_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: false
            referencedRelation: "v_user_hold_status"
            referencedColumns: ["user_id"]
          },
        ]
      }
      live_test_account_events: {
        Row: {
          action: string
          actor_id: string
          actor_role: string
          created_at: string
          id: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id: string
          actor_role: string
          created_at?: string
          id?: never
          user_id: string
        }
        Update: {
          action?: string
          actor_id?: string
          actor_role?: string
          created_at?: string
          id?: never
          user_id?: string
        }
        Relationships: []
      }
      live_test_accounts: {
        Row: {
          added_at: string
          added_by: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          added_at?: string
          added_by: string
          user_id: string
        }
        Update: {
          added_at?: string
          added_by?: string
          user_id?: string
        }
        Relationships: []
      }
      member_activity_sessions: {
        Row: {
          last_beat_at: string
          session_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          last_beat_at?: string
          session_id: string
          user_id: string
        }
        Update: {
          last_beat_at?: string
          session_id?: string
          user_id?: string
        }
        Relationships: []
      }
      member_activity_settings: {
        Row: {
          topic_key: string
          updated_at: string
          user_id: string
          visibility: string | null
        }
        ComputedFields: never
        Insert: {
          topic_key?: string
          updated_at?: string
          user_id: string
          visibility?: string | null
        }
        Update: {
          topic_key?: string
          updated_at?: string
          user_id?: string
          visibility?: string | null
        }
        Relationships: []
      }
      member_media_deletions: {
        Row: {
          bucket: string
          deleted_at: string
          file_removed: boolean
          id: string
          kind: string
          object_path: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          bucket: string
          deleted_at?: string
          file_removed?: boolean
          id?: string
          kind: string
          object_path: string
          user_id: string
        }
        Update: {
          bucket?: string
          deleted_at?: string
          file_removed?: boolean
          id?: string
          kind?: string
          object_path?: string
          user_id?: string
        }
        Relationships: []
      }
      member_media_history: {
        Row: {
          bucket: string
          id: string
          is_current: boolean
          kind: string
          object_path: string
          recorded_at: string
          source: string
          uploaded_at: string | null
          user_id: string
          visibility: string
        }
        ComputedFields: never
        Insert: {
          bucket: string
          id?: string
          is_current?: boolean
          kind: string
          object_path: string
          recorded_at?: string
          source?: string
          uploaded_at?: string | null
          user_id: string
          visibility?: string
        }
        Update: {
          bucket?: string
          id?: string
          is_current?: boolean
          kind?: string
          object_path?: string
          recorded_at?: string
          source?: string
          uploaded_at?: string | null
          user_id?: string
          visibility?: string
        }
        Relationships: []
      }
      member_saved_items: {
        Row: {
          created_at: string
          item_id: string
          source: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          item_id: string
          source: string
          user_id: string
        }
        Update: {
          created_at?: string
          item_id?: string
          source?: string
          user_id?: string
        }
        Relationships: []
      }
      member_synced_state: {
        Row: {
          created_at: string
          kind: string
          payload: NonNullable<Json>
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          kind: string
          payload: NonNullable<Json>
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          kind?: string
          payload?: NonNullable<Json>
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      message_evidence: {
        Row: {
          actor_id: string | null
          author_id: string | null
          counterpart_id: string | null
          created_at: string
          event: string
          id: string
          legal_hold: boolean
          message_created_at: string | null
          message_id: string
          prev_attachment: Json | null
          prev_content: string | null
          reason: string | null
          report_id: string | null
          retain_until: string
          scope: string
          stream_id: string | null
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          author_id?: string | null
          counterpart_id?: string | null
          created_at?: string
          event: string
          id?: string
          legal_hold?: boolean
          message_created_at?: string | null
          message_id: string
          prev_attachment?: Json | null
          prev_content?: string | null
          reason?: string | null
          report_id?: string | null
          retain_until?: string
          scope: string
          stream_id?: string | null
        }
        Update: {
          actor_id?: string | null
          author_id?: string | null
          counterpart_id?: string | null
          created_at?: string
          event?: string
          id?: string
          legal_hold?: boolean
          message_created_at?: string | null
          message_id?: string
          prev_attachment?: Json | null
          prev_content?: string | null
          reason?: string | null
          report_id?: string | null
          retain_until?: string
          scope?: string
          stream_id?: string | null
        }
        Relationships: []
      }
      message_hidden_for_me: {
        Row: {
          hidden_at: string
          message_id: string
          scope: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          hidden_at?: string
          message_id: string
          scope: string
          user_id: string
        }
        Update: {
          hidden_at?: string
          message_id?: string
          scope?: string
          user_id?: string
        }
        Relationships: []
      }
      message_reactions: {
        Row: {
          created_at: string
          emoji: string
          message_id: string
          scope: string
          stream_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          emoji: string
          message_id: string
          scope: string
          stream_id?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          emoji?: string
          message_id?: string
          scope?: string
          stream_id?: string | null
          user_id?: string
        }
        Relationships: []
      }
      message_requests: {
        Row: {
          created_at: string
          id: string
          last_request_at: string
          recipient_id: string
          request_message: string | null
          sender_id: string
          sender_username: string
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          last_request_at?: string
          recipient_id: string
          request_message?: string | null
          sender_id: string
          sender_username: string
          status?: string
        }
        Update: {
          created_at?: string
          id?: string
          last_request_at?: string
          recipient_id?: string
          request_message?: string | null
          sender_id?: string
          sender_username?: string
          status?: string
        }
        Relationships: []
      }
      moderation_evidence: {
        Row: {
          audit_log_id: string | null
          caption: string | null
          created_at: string
          dispute_id: string | null
          file_size: number | null
          file_url: string
          id: string
          locked: boolean
          mime_type: string | null
          report_id: string | null
          review_notes: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: Database["public"]["Enums"]["evidence_status"]
          storage_path: string | null
          uploaded_by: string
        }
        ComputedFields: never
        Insert: {
          audit_log_id?: string | null
          caption?: string | null
          created_at?: string
          dispute_id?: string | null
          file_size?: number | null
          file_url: string
          id?: string
          locked?: boolean
          mime_type?: string | null
          report_id?: string | null
          review_notes?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["evidence_status"]
          storage_path?: string | null
          uploaded_by: string
        }
        Update: {
          audit_log_id?: string | null
          caption?: string | null
          created_at?: string
          dispute_id?: string | null
          file_size?: number | null
          file_url?: string
          id?: string
          locked?: boolean
          mime_type?: string | null
          report_id?: string | null
          review_notes?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["evidence_status"]
          storage_path?: string | null
          uploaded_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "moderation_evidence_audit_log_id_fkey"
            columns: ["audit_log_id"]
            isOneToOne: false
            referencedRelation: "account_audit_log"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "moderation_evidence_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "dispute_customer_decisions_view"
            referencedColumns: ["dispute_id"]
          },
          {
            foreignKeyName: "moderation_evidence_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "dispute_staff_summary_view"
            referencedColumns: ["dispute_id"]
          },
          {
            foreignKeyName: "moderation_evidence_dispute_id_fkey"
            columns: ["dispute_id"]
            isOneToOne: false
            referencedRelation: "disputes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "moderation_evidence_report_id_fkey"
            columns: ["report_id"]
            isOneToOne: false
            referencedRelation: "moderation_reports"
            referencedColumns: ["id"]
          },
        ]
      }
      moderation_reports: {
        Row: {
          assigned_admin_id: string | null
          category: string
          created_at: string
          description: string
          id: string
          reporter_id: string
          resolution_notes: string | null
          resolved_at: string | null
          resolved_by: string | null
          severity: Database["public"]["Enums"]["audit_severity"]
          status: Database["public"]["Enums"]["report_status"]
          subject_ref_id: string | null
          subject_type: Database["public"]["Enums"]["report_subject_type"]
          subject_user_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          assigned_admin_id?: string | null
          category: string
          created_at?: string
          description: string
          id?: string
          reporter_id: string
          resolution_notes?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          severity?: Database["public"]["Enums"]["audit_severity"]
          status?: Database["public"]["Enums"]["report_status"]
          subject_ref_id?: string | null
          subject_type: Database["public"]["Enums"]["report_subject_type"]
          subject_user_id?: string | null
          updated_at?: string
        }
        Update: {
          assigned_admin_id?: string | null
          category?: string
          created_at?: string
          description?: string
          id?: string
          reporter_id?: string
          resolution_notes?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          severity?: Database["public"]["Enums"]["audit_severity"]
          status?: Database["public"]["Enums"]["report_status"]
          subject_ref_id?: string | null
          subject_type?: Database["public"]["Enums"]["report_subject_type"]
          subject_user_id?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      notification_preferences: {
        Row: {
          cat_bids: boolean
          cat_live: boolean
          cat_orders: boolean
          cat_seller: boolean
          cat_social: boolean
          cat_system: boolean
          created_at: string
          email_enabled: boolean
          event_prefs: NonNullable<Json>
          inapp_enabled: boolean
          push_enabled: boolean
          quiet_end: string | null
          quiet_start: string | null
          sms_consent_at: string | null
          sms_enabled: boolean
          timezone: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          cat_bids?: boolean
          cat_live?: boolean
          cat_orders?: boolean
          cat_seller?: boolean
          cat_social?: boolean
          cat_system?: boolean
          created_at?: string
          email_enabled?: boolean
          event_prefs?: NonNullable<Json>
          inapp_enabled?: boolean
          push_enabled?: boolean
          quiet_end?: string | null
          quiet_start?: string | null
          sms_consent_at?: string | null
          sms_enabled?: boolean
          timezone?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          cat_bids?: boolean
          cat_live?: boolean
          cat_orders?: boolean
          cat_seller?: boolean
          cat_social?: boolean
          cat_system?: boolean
          created_at?: string
          email_enabled?: boolean
          event_prefs?: NonNullable<Json>
          inapp_enabled?: boolean
          push_enabled?: boolean
          quiet_end?: string | null
          quiet_start?: string | null
          sms_consent_at?: string | null
          sms_enabled?: boolean
          timezone?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      notifications: {
        Row: {
          body: string
          created_at: string
          dismissed_at: string | null
          id: string
          link: string | null
          read: boolean
          sender_id: string | null
          type: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          dismissed_at?: string | null
          id?: string
          link?: string | null
          read?: boolean
          sender_id?: string | null
          type: string
          user_id: string
        }
        Update: {
          body?: string
          created_at?: string
          dismissed_at?: string | null
          id?: string
          link?: string | null
          read?: boolean
          sender_id?: string | null
          type?: string
          user_id?: string
        }
        Relationships: []
      }
      obs_profiles: {
        Row: {
          cf_live_input_id: string | null
          cf_playback_hls: string | null
          cf_rtmps_url: string | null
          cf_stream_key: string | null
          cf_whip_url: string | null
          created_at: string
          default_category: string | null
          default_stream_type: string
          default_tcg_tags: string[]
          default_title: string | null
          last_status: string | null
          last_status_at: string | null
          preferred_method: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          cf_live_input_id?: string | null
          cf_playback_hls?: string | null
          cf_rtmps_url?: string | null
          cf_stream_key?: string | null
          cf_whip_url?: string | null
          created_at?: string
          default_category?: string | null
          default_stream_type?: string
          default_tcg_tags?: string[]
          default_title?: string | null
          last_status?: string | null
          last_status_at?: string | null
          preferred_method?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          cf_live_input_id?: string | null
          cf_playback_hls?: string | null
          cf_rtmps_url?: string | null
          cf_stream_key?: string | null
          cf_whip_url?: string | null
          created_at?: string
          default_category?: string | null
          default_stream_type?: string
          default_tcg_tags?: string[]
          default_title?: string | null
          last_status?: string | null
          last_status_at?: string | null
          preferred_method?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      offer_abuse_events: {
        Row: {
          created_at: string
          event_type: string
          id: string
          metadata: NonNullable<Json>
          offer_id: string | null
          queue_item_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event_type: string
          id?: string
          metadata?: NonNullable<Json>
          offer_id?: string | null
          queue_item_id?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          event_type?: string
          id?: string
          metadata?: NonNullable<Json>
          offer_id?: string | null
          queue_item_id?: string | null
          user_id?: string
        }
        Relationships: []
      }
      offer_history: {
        Row: {
          amount_cents: number | null
          buyer_id: string
          by_role: string
          created_at: string
          event: string
          expires_at: string | null
          id: number
          offer_id: string
          offer_kind: string
          previous_cents: number | null
          seller_id: string
        }
        ComputedFields: never
        Insert: {
          amount_cents?: number | null
          buyer_id: string
          by_role: string
          created_at?: string
          event: string
          expires_at?: string | null
          id?: never
          offer_id: string
          offer_kind: string
          previous_cents?: number | null
          seller_id: string
        }
        Update: {
          amount_cents?: number | null
          buyer_id?: string
          by_role?: string
          created_at?: string
          event?: string
          expires_at?: string | null
          id?: never
          offer_id?: string
          offer_kind?: string
          previous_cents?: number | null
          seller_id?: string
        }
        Relationships: []
      }
      offers: {
        Row: {
          amount: number
          buyer_agreed_at: string | null
          buyer_id: string
          buyer_username: string
          counter_amount: number | null
          created_at: string
          expires_at: string
          id: string
          listing_id: string
          seller_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          buyer_agreed_at?: string | null
          buyer_id: string
          buyer_username: string
          counter_amount?: number | null
          created_at?: string
          expires_at?: string
          id?: string
          listing_id: string
          seller_id: string
          status?: string
        }
        Update: {
          amount?: number
          buyer_agreed_at?: string | null
          buyer_id?: string
          buyer_username?: string
          counter_amount?: number | null
          created_at?: string
          expires_at?: string
          id?: string
          listing_id?: string
          seller_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "offers_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "listings"
            referencedColumns: ["id"]
          },
        ]
      }
      order_cancellations: {
        Row: {
          admin_id: string | null
          admin_note: string | null
          admin_requested: boolean
          created_at: string
          id: string
          messages: NonNullable<Json>
          order_id: string
          reason: string
          requested_by: string
          requested_by_role: string
          resolved_at: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          admin_id?: string | null
          admin_note?: string | null
          admin_requested?: boolean
          created_at?: string
          id?: string
          messages?: NonNullable<Json>
          order_id: string
          reason: string
          requested_by: string
          requested_by_role: string
          resolved_at?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          admin_id?: string | null
          admin_note?: string | null
          admin_requested?: boolean
          created_at?: string
          id?: string
          messages?: NonNullable<Json>
          order_id?: string
          reason?: string
          requested_by?: string
          requested_by_role?: string
          resolved_at?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      order_label_files: {
        Row: {
          label_url: string
          locked_at: string
          order_id: string
        }
        ComputedFields: never
        Insert: {
          label_url: string
          locked_at?: string
          order_id: string
        }
        Update: {
          label_url?: string
          locked_at?: string
          order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_label_files_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      order_label_reprints: {
        Row: {
          authorized_at: string
          authorized_by: string
          expires_at: string
          id: string
          order_id: string
          reason: string
          seller_id: string
          used_at: string | null
        }
        ComputedFields: never
        Insert: {
          authorized_at?: string
          authorized_by: string
          expires_at: string
          id?: string
          order_id: string
          reason: string
          seller_id: string
          used_at?: string | null
        }
        Update: {
          authorized_at?: string
          authorized_by?: string
          expires_at?: string
          id?: string
          order_id?: string
          reason?: string
          seller_id?: string
          used_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "order_label_reprints_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      order_pickup_address_access: {
        Row: {
          appointment_id: string
          changed_at: string
          changed_by: string
          mode: string
          order_id: string
        }
        ComputedFields: never
        Insert: {
          appointment_id: string
          changed_at?: string
          changed_by: string
          mode: string
          order_id: string
        }
        Update: {
          appointment_id?: string
          changed_at?: string
          changed_by?: string
          mode?: string
          order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_pickup_address_access_appointment_id_fkey"
            columns: ["appointment_id"]
            isOneToOne: true
            referencedRelation: "order_pickup_appointments"
            referencedColumns: ["id"]
          },
        ]
      }
      order_pickup_appointments: {
        Row: {
          address: string | null
          confirmed_at: string | null
          coordination_extended_at: string | null
          created_at: string
          id: string
          latitude: number | null
          longitude: number | null
          order_id: string
          postponed_at: string | null
          postponed_by: string | null
          proposed_by: string
          starts_at: string
          status: string
          pickup_window_close: string | null
        }
        ComputedFields: "pickup_window_close"
        Insert: {
          address?: string | null
          confirmed_at?: string | null
          coordination_extended_at?: string | null
          created_at?: string
          id?: string
          latitude?: number | null
          longitude?: number | null
          order_id: string
          postponed_at?: string | null
          postponed_by?: string | null
          proposed_by: string
          starts_at: string
          status?: string
        }
        Update: {
          address?: string | null
          confirmed_at?: string | null
          coordination_extended_at?: string | null
          created_at?: string
          id?: string
          latitude?: number | null
          longitude?: number | null
          order_id?: string
          postponed_at?: string | null
          postponed_by?: string | null
          proposed_by?: string
          starts_at?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_pickup_appointments_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_pickup_details"
            referencedColumns: ["order_id"]
          },
        ]
      }
      order_pickup_cases: {
        Row: {
          against: string | null
          appointment_id: string | null
          created_at: string
          decided_at: string | null
          decided_by: string | null
          decision_reason: string | null
          id: string
          kind: string
          order_id: string
          reason: string | null
          reported_by: string
          respond_by: string | null
          responded_at: string | null
          response: string | null
          statement: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          against?: string | null
          appointment_id?: string | null
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_reason?: string | null
          id?: string
          kind: string
          order_id: string
          reason?: string | null
          reported_by: string
          respond_by?: string | null
          responded_at?: string | null
          response?: string | null
          statement?: string | null
          status?: string
        }
        Update: {
          against?: string | null
          appointment_id?: string | null
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_reason?: string | null
          id?: string
          kind?: string
          order_id?: string
          reason?: string | null
          reported_by?: string
          respond_by?: string | null
          responded_at?: string | null
          response?: string | null
          statement?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_pickup_cases_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_pickup_details"
            referencedColumns: ["order_id"]
          },
        ]
      }
      order_pickup_details: {
        Row: {
          buyer_extension_at: string | null
          buyer_reschedules: number
          cancelled_at: string | null
          created_at: string
          deadline_at: string
          held_at: string | null
          hold_reason: string | null
          max_deadline_at: string
          merchandise_cents: number
          order_id: string
          paid_at: string
          policy_accepted_at: string
          policy_version: string
          protection_fee_cents: number
          seller_extension_at: string | null
          seller_reschedules: number
        }
        ComputedFields: never
        Insert: {
          buyer_extension_at?: string | null
          buyer_reschedules?: number
          cancelled_at?: string | null
          created_at?: string
          deadline_at: string
          held_at?: string | null
          hold_reason?: string | null
          max_deadline_at: string
          merchandise_cents: number
          order_id: string
          paid_at?: string
          policy_accepted_at: string
          policy_version: string
          protection_fee_cents: number
          seller_extension_at?: string | null
          seller_reschedules?: number
        }
        Update: {
          buyer_extension_at?: string | null
          buyer_reschedules?: number
          cancelled_at?: string | null
          created_at?: string
          deadline_at?: string
          held_at?: string | null
          hold_reason?: string | null
          max_deadline_at?: string
          merchandise_cents?: number
          order_id?: string
          paid_at?: string
          policy_accepted_at?: string
          policy_version?: string
          protection_fee_cents?: number
          seller_extension_at?: string | null
          seller_reschedules?: number
        }
        Relationships: [
          {
            foreignKeyName: "order_pickup_details_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      order_pickup_events: {
        Row: {
          accuracy_m: number | null
          appointment_id: string | null
          created_at: string
          details: Json | null
          distance_ft: number | null
          id: number
          kind: string
          latitude: number | null
          longitude: number | null
          order_id: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          accuracy_m?: number | null
          appointment_id?: string | null
          created_at?: string
          details?: Json | null
          distance_ft?: number | null
          id?: never
          kind: string
          latitude?: number | null
          longitude?: number | null
          order_id: string
          user_id?: string | null
        }
        Update: {
          accuracy_m?: number | null
          appointment_id?: string | null
          created_at?: string
          details?: Json | null
          distance_ft?: number | null
          id?: never
          kind?: string
          latitude?: number | null
          longitude?: number | null
          order_id?: string
          user_id?: string | null
        }
        Relationships: []
      }
      order_pickup_handoffs: {
        Row: {
          accepted_at: string | null
          code: string
          code_expires_at: string | null
          created_at: string
          failed_attempts: number
          locked_until: string | null
          order_id: string
          picked_up_at: string | null
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          code: string
          code_expires_at?: string | null
          created_at?: string
          failed_attempts?: number
          locked_until?: string | null
          order_id: string
          picked_up_at?: string | null
        }
        Update: {
          accepted_at?: string | null
          code?: string
          code_expires_at?: string | null
          created_at?: string
          failed_attempts?: number
          locked_until?: string | null
          order_id?: string
          picked_up_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "order_pickup_handoffs_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      order_pickup_places: {
        Row: {
          address: string
          city: string
          country: string
          latitude: number
          locked_at: string
          longitude: number
          order_id: string
          place_id: string
          postal_code: string
          seller_id: string
          state: string
          tax_cents: number
          tax_jurisdiction: string | null
          tax_provider: string
          tax_reference: string
        }
        ComputedFields: never
        Insert: {
          address: string
          city: string
          country: string
          latitude: number
          locked_at?: string
          longitude: number
          order_id: string
          place_id: string
          postal_code: string
          seller_id: string
          state: string
          tax_cents: number
          tax_jurisdiction?: string | null
          tax_provider: string
          tax_reference: string
        }
        Update: {
          address?: string
          city?: string
          country?: string
          latitude?: number
          locked_at?: string
          longitude?: number
          order_id?: string
          place_id?: string
          postal_code?: string
          seller_id?: string
          state?: string
          tax_cents?: number
          tax_jurisdiction?: string | null
          tax_provider?: string
          tax_reference?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_pickup_places_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_pickup_places_place_id_fkey"
            columns: ["place_id"]
            isOneToOne: false
            referencedRelation: "pickup_places"
            referencedColumns: ["id"]
          },
        ]
      }
      order_returns: {
        Row: {
          buyer_id: string
          created_at: string
          decided_at: string | null
          decided_by: string | null
          decision_history: NonNullable<Json>
          decision_note: string | null
          id: string
          label_carrier: string | null
          label_created_at: string | null
          label_postage_cents: number | null
          label_purchase_started_at: string | null
          label_shipment_id: string | null
          label_tracking_number: string | null
          label_url: string | null
          last_error: string | null
          order_delivered_at: string
          order_id: string
          reason: string
          refund_cents: number | null
          refund_id: string | null
          refunded_at: string | null
          request_deadline_at: string
          requested_at: string
          return_delivered_at: string | null
          seller_id: string
          staff_requested: boolean
          staff_requested_at: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          buyer_id: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_history?: NonNullable<Json>
          decision_note?: string | null
          id?: string
          label_carrier?: string | null
          label_created_at?: string | null
          label_postage_cents?: number | null
          label_purchase_started_at?: string | null
          label_shipment_id?: string | null
          label_tracking_number?: string | null
          label_url?: string | null
          last_error?: string | null
          order_delivered_at: string
          order_id: string
          reason: string
          refund_cents?: number | null
          refund_id?: string | null
          refunded_at?: string | null
          request_deadline_at: string
          requested_at?: string
          return_delivered_at?: string | null
          seller_id: string
          staff_requested?: boolean
          staff_requested_at?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          buyer_id?: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_history?: NonNullable<Json>
          decision_note?: string | null
          id?: string
          label_carrier?: string | null
          label_created_at?: string | null
          label_postage_cents?: number | null
          label_purchase_started_at?: string | null
          label_shipment_id?: string | null
          label_tracking_number?: string | null
          label_url?: string | null
          last_error?: string | null
          order_delivered_at?: string
          order_id?: string
          reason?: string
          refund_cents?: number | null
          refund_id?: string | null
          refunded_at?: string | null
          request_deadline_at?: string
          requested_at?: string
          return_delivered_at?: string | null
          seller_id?: string
          staff_requested?: boolean
          staff_requested_at?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_returns_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      order_staff_exceptions: {
        Row: {
          buyer_id: string
          due_at: string
          id: string
          kind: string
          opened_at: string
          order_id: string
          resolution: string | null
          resolution_note: string | null
          resolved_at: string | null
          resolved_by: string | null
          seller_id: string
        }
        ComputedFields: never
        Insert: {
          buyer_id: string
          due_at: string
          id?: string
          kind: string
          opened_at?: string
          order_id: string
          resolution?: string | null
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          seller_id: string
        }
        Update: {
          buyer_id?: string
          due_at?: string
          id?: string
          kind?: string
          opened_at?: string
          order_id?: string
          resolution?: string | null
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          seller_id?: string
        }
        Relationships: []
      }
      orders: {
        Row: {
          amount: number
          auction_number: number | null
          auction_round: number | null
          buyer_id: string
          buyer_processing_fee_cents: number | null
          buyer_received_at: string | null
          cancel_reason: string | null
          carrier: string | null
          carrier_delivered_at: string | null
          commission_amount: number | null
          commission_rate: number
          company_retail: boolean
          condition: Database["public"]["Enums"]["card_condition"] | null
          created_at: string
          delivered_at: string | null
          delivery_choice: Json | null
          description: string | null
          dropoff_scanned_at: string | null
          envelope_mailed_at: string | null
          fee_absorbed_by: string | null
          fee_index: number | null
          fee_split_mode: string | null
          final_charged_total_cents: number
          first_scan_at: string | null
          id: string
          idempotency_key: string | null
          insurance_added_post_purchase: boolean
          insurance_coverage_cents: number
          insurance_fee_cents: number
          insurance_paid_by:
            | Database["public"]["Enums"]["insurance_payer"]
            | null
          insurance_provider: string | null
          insurance_provider_ref: string | null
          insurance_purchased_at: string | null
          insurance_status: Database["public"]["Enums"]["insurance_status"]
          is_giveaway: boolean
          is_late_shipment: boolean
          item_image_url: string | null
          label_cost_cents: number | null
          label_purchase_started_at: string | null
          label_purchased_at: string | null
          label_refund_requested_at: string | null
          label_refund_status: string | null
          label_transaction_id: string | null
          label_url: string | null
          last_ship_reminder_at: string | null
          listing_id: string | null
          lost_marked_at: string | null
          order_group_id: string | null
          order_number: string | null
          packed_at: string | null
          paid_at: string | null
          parcel_dims: Json | null
          parcel_weight_oz: number | null
          payment_attempt_at: string | null
          payment_failed_at: string | null
          payment_failure_count: number
          payment_retry_deadline: string | null
          payment_status: string
          payout_eligible_at: string | null
          payout_held: boolean
          payout_hold_reason: string | null
          payout_paid_amount_cents: number | null
          payout_paid_at: string | null
          platform_fee_cents: number | null
          prep_status: string
          processing_fee_cents: number | null
          quantity: number
          ready_at: string | null
          refunded_amount: number | null
          refunded_at: string | null
          refunded_tax_cents: number
          seller_id: string
          seller_payout_amount: number | null
          seller_processing_fee_cents: number | null
          seller_stripe_account_id: string | null
          ship_address: string
          ship_address_revision: number
          ship_address_validated_at: string | null
          ship_city: string
          ship_country: string
          ship_name: string
          ship_reminder_count: number
          ship_state: string | null
          ship_zip: string
          shipment_insured_cents: number | null
          shipment_verification_code: string | null
          shipment_verified_at: string | null
          shipped_at: string | null
          shipping_amount: number
          shipping_due_at: string | null
          shipping_margin_cents: number | null
          shipping_settings_snapshot: Json | null
          shipping_status: Database["public"]["Enums"]["shipping_status"]
          signature_required: boolean
          signature_waived: boolean
          status: string
          stream_id: string | null
          stripe_charge_id: string | null
          stripe_payment_intent_id: string | null
          tax_cents: number
          tax_country: string | null
          tax_jurisdiction: string | null
          tax_provider: string | null
          tax_rate_bps: number
          tax_reconciliation_details: NonNullable<Json>
          tax_reconciliation_status: string
          tax_state: string | null
          taxable_subtotal_cents: number
          title: string
          tracking_number: string | null
          tracking_url: string | null
          vault_offer_id: string | null
          order_label_locked: boolean | null
          order_return_delivery_at: string | null
          orders_buyer_update_keeps: boolean | null
          orders_seller_update_keeps: boolean | null
        }
        ComputedFields:
          | "order_label_locked"
          | "order_return_delivery_at"
          | "orders_buyer_update_keeps"
          | "orders_seller_update_keeps"
        Insert: {
          amount: number
          auction_number?: number | null
          auction_round?: number | null
          buyer_id: string
          buyer_processing_fee_cents?: number | null
          buyer_received_at?: string | null
          cancel_reason?: string | null
          carrier?: string | null
          carrier_delivered_at?: string | null
          commission_amount?: number | null
          commission_rate?: number
          company_retail?: boolean
          condition?: Database["public"]["Enums"]["card_condition"] | null
          created_at?: string
          delivered_at?: string | null
          delivery_choice?: Json | null
          description?: string | null
          dropoff_scanned_at?: string | null
          envelope_mailed_at?: string | null
          fee_absorbed_by?: string | null
          fee_index?: number | null
          fee_split_mode?: string | null
          final_charged_total_cents?: number
          first_scan_at?: string | null
          id?: string
          idempotency_key?: string | null
          insurance_added_post_purchase?: boolean
          insurance_coverage_cents?: number
          insurance_fee_cents?: number
          insurance_paid_by?:
            | Database["public"]["Enums"]["insurance_payer"]
            | null
          insurance_provider?: string | null
          insurance_provider_ref?: string | null
          insurance_purchased_at?: string | null
          insurance_status?: Database["public"]["Enums"]["insurance_status"]
          is_giveaway?: boolean
          is_late_shipment?: boolean
          item_image_url?: string | null
          label_cost_cents?: number | null
          label_purchase_started_at?: string | null
          label_purchased_at?: string | null
          label_refund_requested_at?: string | null
          label_refund_status?: string | null
          label_transaction_id?: string | null
          label_url?: string | null
          last_ship_reminder_at?: string | null
          listing_id?: string | null
          lost_marked_at?: string | null
          order_group_id?: string | null
          order_number?: string | null
          packed_at?: string | null
          paid_at?: string | null
          parcel_dims?: Json | null
          parcel_weight_oz?: number | null
          payment_attempt_at?: string | null
          payment_failed_at?: string | null
          payment_failure_count?: number
          payment_retry_deadline?: string | null
          payment_status?: string
          payout_eligible_at?: string | null
          payout_held?: boolean
          payout_hold_reason?: string | null
          payout_paid_amount_cents?: number | null
          payout_paid_at?: string | null
          platform_fee_cents?: number | null
          prep_status?: string
          processing_fee_cents?: number | null
          quantity?: number
          ready_at?: string | null
          refunded_amount?: number | null
          refunded_at?: string | null
          refunded_tax_cents?: number
          seller_id: string
          seller_payout_amount?: number | null
          seller_processing_fee_cents?: number | null
          seller_stripe_account_id?: string | null
          ship_address: string
          ship_address_revision?: number
          ship_address_validated_at?: string | null
          ship_city: string
          ship_country?: string
          ship_name: string
          ship_reminder_count?: number
          ship_state?: string | null
          ship_zip: string
          shipment_insured_cents?: number | null
          shipment_verification_code?: string | null
          shipment_verified_at?: string | null
          shipped_at?: string | null
          shipping_amount?: number
          shipping_due_at?: string | null
          shipping_margin_cents?: number | null
          shipping_settings_snapshot?: Json | null
          shipping_status?: Database["public"]["Enums"]["shipping_status"]
          signature_required?: boolean
          signature_waived?: boolean
          status?: string
          stream_id?: string | null
          stripe_charge_id?: string | null
          stripe_payment_intent_id?: string | null
          tax_cents?: number
          tax_country?: string | null
          tax_jurisdiction?: string | null
          tax_provider?: string | null
          tax_rate_bps?: number
          tax_reconciliation_details?: NonNullable<Json>
          tax_reconciliation_status?: string
          tax_state?: string | null
          taxable_subtotal_cents?: number
          title: string
          tracking_number?: string | null
          tracking_url?: string | null
          vault_offer_id?: string | null
        }
        Update: {
          amount?: number
          auction_number?: number | null
          auction_round?: number | null
          buyer_id?: string
          buyer_processing_fee_cents?: number | null
          buyer_received_at?: string | null
          cancel_reason?: string | null
          carrier?: string | null
          carrier_delivered_at?: string | null
          commission_amount?: number | null
          commission_rate?: number
          company_retail?: boolean
          condition?: Database["public"]["Enums"]["card_condition"] | null
          created_at?: string
          delivered_at?: string | null
          delivery_choice?: Json | null
          description?: string | null
          dropoff_scanned_at?: string | null
          envelope_mailed_at?: string | null
          fee_absorbed_by?: string | null
          fee_index?: number | null
          fee_split_mode?: string | null
          final_charged_total_cents?: number
          first_scan_at?: string | null
          id?: string
          idempotency_key?: string | null
          insurance_added_post_purchase?: boolean
          insurance_coverage_cents?: number
          insurance_fee_cents?: number
          insurance_paid_by?:
            | Database["public"]["Enums"]["insurance_payer"]
            | null
          insurance_provider?: string | null
          insurance_provider_ref?: string | null
          insurance_purchased_at?: string | null
          insurance_status?: Database["public"]["Enums"]["insurance_status"]
          is_giveaway?: boolean
          is_late_shipment?: boolean
          item_image_url?: string | null
          label_cost_cents?: number | null
          label_purchase_started_at?: string | null
          label_purchased_at?: string | null
          label_refund_requested_at?: string | null
          label_refund_status?: string | null
          label_transaction_id?: string | null
          label_url?: string | null
          last_ship_reminder_at?: string | null
          listing_id?: string | null
          lost_marked_at?: string | null
          order_group_id?: string | null
          order_number?: string | null
          packed_at?: string | null
          paid_at?: string | null
          parcel_dims?: Json | null
          parcel_weight_oz?: number | null
          payment_attempt_at?: string | null
          payment_failed_at?: string | null
          payment_failure_count?: number
          payment_retry_deadline?: string | null
          payment_status?: string
          payout_eligible_at?: string | null
          payout_held?: boolean
          payout_hold_reason?: string | null
          payout_paid_amount_cents?: number | null
          payout_paid_at?: string | null
          platform_fee_cents?: number | null
          prep_status?: string
          processing_fee_cents?: number | null
          quantity?: number
          ready_at?: string | null
          refunded_amount?: number | null
          refunded_at?: string | null
          refunded_tax_cents?: number
          seller_id?: string
          seller_payout_amount?: number | null
          seller_processing_fee_cents?: number | null
          seller_stripe_account_id?: string | null
          ship_address?: string
          ship_address_revision?: number
          ship_address_validated_at?: string | null
          ship_city?: string
          ship_country?: string
          ship_name?: string
          ship_reminder_count?: number
          ship_state?: string | null
          ship_zip?: string
          shipment_insured_cents?: number | null
          shipment_verification_code?: string | null
          shipment_verified_at?: string | null
          shipped_at?: string | null
          shipping_amount?: number
          shipping_due_at?: string | null
          shipping_margin_cents?: number | null
          shipping_settings_snapshot?: Json | null
          shipping_status?: Database["public"]["Enums"]["shipping_status"]
          signature_required?: boolean
          signature_waived?: boolean
          status?: string
          stream_id?: string | null
          stripe_charge_id?: string | null
          stripe_payment_intent_id?: string | null
          tax_cents?: number
          tax_country?: string | null
          tax_jurisdiction?: string | null
          tax_provider?: string | null
          tax_rate_bps?: number
          tax_reconciliation_details?: NonNullable<Json>
          tax_reconciliation_status?: string
          tax_state?: string | null
          taxable_subtotal_cents?: number
          title?: string
          tracking_number?: string | null
          tracking_url?: string | null
          vault_offer_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "orders_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "listings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_vault_offer_id_fkey"
            columns: ["vault_offer_id"]
            isOneToOne: false
            referencedRelation: "vault_offers"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_environment_config: {
        Row: {
          id: boolean
          mode: string
        }
        ComputedFields: never
        Insert: {
          id?: boolean
          mode: string
        }
        Update: {
          id?: boolean
          mode?: string
        }
        Relationships: []
      }
      payment_recovery_cases: {
        Row: {
          amount_cents: number
          buyer_id: string
          created_at: string
          currency: string
          detail: NonNullable<Json>
          environment: string
          id: string
          kind: string
          listing_id: string | null
          offer_id: string | null
          order_id: string | null
          payment_intent_id: string
          refund_id: string | null
          refunded_cents: number | null
          resolution_note: string | null
          resolved_at: string | null
          seller_id: string | null
          status: string
          updated_at: string
          vault_offer_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          buyer_id: string
          created_at?: string
          currency?: string
          detail?: NonNullable<Json>
          environment: string
          id?: string
          kind: string
          listing_id?: string | null
          offer_id?: string | null
          order_id?: string | null
          payment_intent_id: string
          refund_id?: string | null
          refunded_cents?: number | null
          resolution_note?: string | null
          resolved_at?: string | null
          seller_id?: string | null
          status?: string
          updated_at?: string
          vault_offer_id?: string | null
        }
        Update: {
          amount_cents?: number
          buyer_id?: string
          created_at?: string
          currency?: string
          detail?: NonNullable<Json>
          environment?: string
          id?: string
          kind?: string
          listing_id?: string | null
          offer_id?: string | null
          order_id?: string | null
          payment_intent_id?: string
          refund_id?: string | null
          refunded_cents?: number | null
          resolution_note?: string | null
          resolved_at?: string | null
          seller_id?: string | null
          status?: string
          updated_at?: string
          vault_offer_id?: string | null
        }
        Relationships: []
      }
      payment_recovery_events: {
        Row: {
          case_id: string
          created_at: string
          from_status: string | null
          id: number
          note: string | null
          refund_id: string | null
          to_status: string
        }
        ComputedFields: never
        Insert: {
          case_id: string
          created_at?: string
          from_status?: string | null
          id?: never
          note?: string | null
          refund_id?: string | null
          to_status: string
        }
        Update: {
          case_id?: string
          created_at?: string
          from_status?: string | null
          id?: never
          note?: string | null
          refund_id?: string | null
          to_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_recovery_events_case_id_fkey"
            columns: ["case_id"]
            isOneToOne: false
            referencedRelation: "payment_recovery_cases"
            referencedColumns: ["id"]
          },
        ]
      }
      payout_adjustments: {
        Row: {
          amount_cents: number
          created_at: string
          id: string
          kind: Database["public"]["Enums"]["payout_adjustment_kind"]
          notes: string | null
          order_id: string | null
          seller_id: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          created_at?: string
          id?: string
          kind: Database["public"]["Enums"]["payout_adjustment_kind"]
          notes?: string | null
          order_id?: string | null
          seller_id: string
        }
        Update: {
          amount_cents?: number
          created_at?: string
          id?: string
          kind?: Database["public"]["Enums"]["payout_adjustment_kind"]
          notes?: string | null
          order_id?: string | null
          seller_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "payout_adjustments_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      payout_execution_events: {
        Row: {
          alert: boolean
          created_at: string
          details: NonNullable<Json>
          event: string
          from_state: string | null
          id: number
          payout_request_id: string | null
          provider_event_id: string | null
          seller_id: string | null
          to_state: string | null
        }
        ComputedFields: never
        Insert: {
          alert?: boolean
          created_at?: string
          details?: NonNullable<Json>
          event: string
          from_state?: string | null
          id?: number
          payout_request_id?: string | null
          provider_event_id?: string | null
          seller_id?: string | null
          to_state?: string | null
        }
        Update: {
          alert?: boolean
          created_at?: string
          details?: NonNullable<Json>
          event?: string
          from_state?: string | null
          id?: number
          payout_request_id?: string | null
          provider_event_id?: string | null
          seller_id?: string | null
          to_state?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payout_execution_events_payout_request_id_fkey"
            columns: ["payout_request_id"]
            isOneToOne: false
            referencedRelation: "payout_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      payout_executions: {
        Row: {
          amount_cents: number
          attempts: number
          currency: string
          destination_id: string
          destination_last4: string | null
          environment: string
          failed_at: string | null
          idempotency_key: string
          last_error: string | null
          lease_owner: string | null
          lease_until: string | null
          next_attempt_at: string
          paid_at: string | null
          payout_request_id: string
          provider_account_id: string
          provider_payout_id: string | null
          provider_status: string | null
          returned_at: string | null
          seller_id: string
          started_at: string
          state: string
          submitted_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          attempts?: number
          currency: string
          destination_id: string
          destination_last4?: string | null
          environment: string
          failed_at?: string | null
          idempotency_key: string
          last_error?: string | null
          lease_owner?: string | null
          lease_until?: string | null
          next_attempt_at?: string
          paid_at?: string | null
          payout_request_id: string
          provider_account_id: string
          provider_payout_id?: string | null
          provider_status?: string | null
          returned_at?: string | null
          seller_id: string
          started_at?: string
          state: string
          submitted_at?: string | null
          updated_at?: string
        }
        Update: {
          amount_cents?: number
          attempts?: number
          currency?: string
          destination_id?: string
          destination_last4?: string | null
          environment?: string
          failed_at?: string | null
          idempotency_key?: string
          last_error?: string | null
          lease_owner?: string | null
          lease_until?: string | null
          next_attempt_at?: string
          paid_at?: string | null
          payout_request_id?: string
          provider_account_id?: string
          provider_payout_id?: string | null
          provider_status?: string | null
          returned_at?: string | null
          seller_id?: string
          started_at?: string
          state?: string
          submitted_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "payout_executions_payout_request_id_fkey"
            columns: ["payout_request_id"]
            isOneToOne: true
            referencedRelation: "payout_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      payout_fee_reserve_ledger: {
        Row: {
          actor_id: string | null
          amount_cents: number
          created_at: string
          environment: string
          id: number
          idempotency_key: string
          kind: string
          note: string | null
          payout_request_id: string | null
          period: string | null
          provider_ref: string | null
          seller_id: string | null
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          amount_cents: number
          created_at?: string
          environment: string
          id?: never
          idempotency_key: string
          kind: string
          note?: string | null
          payout_request_id?: string | null
          period?: string | null
          provider_ref?: string | null
          seller_id?: string | null
        }
        Update: {
          actor_id?: string | null
          amount_cents?: number
          created_at?: string
          environment?: string
          id?: never
          idempotency_key?: string
          kind?: string
          note?: string | null
          payout_request_id?: string | null
          period?: string | null
          provider_ref?: string | null
          seller_id?: string | null
        }
        Relationships: []
      }
      payout_ledger_events: {
        Row: {
          actor_id: string | null
          amount_cents: number | null
          created_at: string
          details: NonNullable<Json>
          event: string
          id: string
          order_id: string | null
          reason: string | null
          seller_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          amount_cents?: number | null
          created_at?: string
          details?: NonNullable<Json>
          event: string
          id?: string
          order_id?: string | null
          reason?: string | null
          seller_id: string
        }
        Update: {
          actor_id?: string | null
          amount_cents?: number | null
          created_at?: string
          details?: NonNullable<Json>
          event?: string
          id?: string
          order_id?: string | null
          reason?: string | null
          seller_id?: string
        }
        Relationships: []
      }
      payout_locks: {
        Row: {
          amount_cents: number
          created_at: string
          id: string
          notes: string | null
          order_id: string
          reason: string
          released_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount_cents?: number
          created_at?: string
          id?: string
          notes?: string | null
          order_id: string
          reason: string
          released_at?: string | null
          user_id: string
        }
        Update: {
          amount_cents?: number
          created_at?: string
          id?: string
          notes?: string | null
          order_id?: string
          reason?: string
          released_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      payout_requests: {
        Row: {
          amount_cents: number
          completed_at: string | null
          created_at: string
          failure_reason: string | null
          id: string
          request_key: string | null
          requested_at: string
          reversed_at: string | null
          status: Database["public"]["Enums"]["payout_status"]
          stripe_transfer_id: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          completed_at?: string | null
          created_at?: string
          failure_reason?: string | null
          id?: string
          request_key?: string | null
          requested_at?: string
          reversed_at?: string | null
          status?: Database["public"]["Enums"]["payout_status"]
          stripe_transfer_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          amount_cents?: number
          completed_at?: string | null
          created_at?: string
          failure_reason?: string | null
          id?: string
          request_key?: string | null
          requested_at?: string
          reversed_at?: string | null
          status?: Database["public"]["Enums"]["payout_status"]
          stripe_transfer_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      pb_hub_launch: {
        Row: {
          changed_at: string
          changed_by: string | null
          enabled: boolean
          id: boolean
          phase2_ready: boolean
        }
        ComputedFields: never
        Insert: {
          changed_at?: string
          changed_by?: string | null
          enabled?: boolean
          id?: boolean
          phase2_ready?: boolean
        }
        Update: {
          changed_at?: string
          changed_by?: string | null
          enabled?: boolean
          id?: boolean
          phase2_ready?: boolean
        }
        Relationships: []
      }
      perf_alert_events: {
        Row: {
          alert_id: string | null
          alert_name: string
          created_at: string
          details: NonNullable<Json>
          id: number
          kind: string
          measured_value: number | null
          threshold: number | null
        }
        ComputedFields: never
        Insert: {
          alert_id?: string | null
          alert_name: string
          created_at?: string
          details?: NonNullable<Json>
          id?: number
          kind: string
          measured_value?: number | null
          threshold?: number | null
        }
        Update: {
          alert_id?: string | null
          alert_name?: string
          created_at?: string
          details?: NonNullable<Json>
          id?: number
          kind?: string
          measured_value?: number | null
          threshold?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "perf_alert_events_alert_id_fkey"
            columns: ["alert_id"]
            isOneToOne: false
            referencedRelation: "perf_alerts"
            referencedColumns: ["id"]
          },
        ]
      }
      perf_alerts: {
        Row: {
          created_at: string
          enabled: boolean
          id: string
          kind: string
          name: string
          notes: string | null
          threshold_count: number | null
          threshold_ms: number | null
          threshold_pct: number | null
          updated_at: string
          window_minutes: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          enabled?: boolean
          id?: string
          kind: string
          name: string
          notes?: string | null
          threshold_count?: number | null
          threshold_ms?: number | null
          threshold_pct?: number | null
          updated_at?: string
          window_minutes?: number
        }
        Update: {
          created_at?: string
          enabled?: boolean
          id?: string
          kind?: string
          name?: string
          notes?: string | null
          threshold_count?: number | null
          threshold_ms?: number | null
          threshold_pct?: number | null
          updated_at?: string
          window_minutes?: number
        }
        Relationships: []
      }
      perf_metrics: {
        Row: {
          created_at: string
          duration_ms: number
          id: number
          kind: string
          metadata: NonNullable<Json>
          method: string
          route: string
          status_code: number | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          duration_ms: number
          id?: number
          kind?: string
          metadata?: NonNullable<Json>
          method?: string
          route: string
          status_code?: number | null
          user_id?: string | null
        }
        Update: {
          created_at?: string
          duration_ms?: number
          id?: number
          kind?: string
          metadata?: NonNullable<Json>
          method?: string
          route?: string
          status_code?: number | null
          user_id?: string | null
        }
        Relationships: []
      }
      personal_appearance: {
        Row: {
          draft: Json | null
          draft_saved_at: string | null
          look: Json | null
          published_at: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          draft?: Json | null
          draft_saved_at?: string | null
          look?: Json | null
          published_at?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          draft?: Json | null
          draft_saved_at?: string | null
          look?: Json | null
          published_at?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      personal_social_comments: {
        Row: {
          content: string
          created_at: string
          id: string
          parent_comment_id: string | null
          post_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          id?: string
          parent_comment_id?: string | null
          post_id: string
          user_id: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          parent_comment_id?: string | null
          post_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "personal_social_comments_parent_comment_id_fkey"
            columns: ["parent_comment_id"]
            isOneToOne: false
            referencedRelation: "personal_social_comments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "personal_social_comments_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "personal_social_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      personal_social_identities: {
        Row: {
          activity_audience: string
          audience: string
          bio: string
          created_at: string
          display_name: string
          social_links: NonNullable<Json>
          user_id: string
          username: string
        }
        ComputedFields: never
        Insert: {
          activity_audience?: string
          audience?: string
          bio?: string
          created_at?: string
          display_name: string
          social_links?: NonNullable<Json>
          user_id: string
          username: string
        }
        Update: {
          activity_audience?: string
          audience?: string
          bio?: string
          created_at?: string
          display_name?: string
          social_links?: NonNullable<Json>
          user_id?: string
          username?: string
        }
        Relationships: []
      }
      personal_social_media: {
        Row: {
          created_at: string
          id: string
          kind: string
          object_path: string
          post_id: string | null
          slot: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          kind: string
          object_path: string
          post_id?: string | null
          slot: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          kind?: string
          object_path?: string
          post_id?: string | null
          slot?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "personal_social_media_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "personal_social_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      personal_social_posts: {
        Row: {
          allow_comments: boolean
          audience: string
          caption: string
          collectible_id: string | null
          created_at: string
          id: string
          pinned: boolean
          user_id: string
        }
        ComputedFields: never
        Insert: {
          allow_comments?: boolean
          audience?: string
          caption: string
          collectible_id?: string | null
          created_at?: string
          id?: string
          pinned?: boolean
          user_id: string
        }
        Update: {
          allow_comments?: boolean
          audience?: string
          caption?: string
          collectible_id?: string | null
          created_at?: string
          id?: string
          pinned?: boolean
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "personal_social_posts_collectible_id_fkey"
            columns: ["collectible_id"]
            isOneToOne: false
            referencedRelation: "vault_cards"
            referencedColumns: ["id"]
          },
        ]
      }
      personal_social_reactions: {
        Row: {
          created_at: string
          post_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          post_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          post_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "personal_social_reactions_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "personal_social_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      personal_social_removed_posts: {
        Row: {
          allow_comments: boolean
          audience: string
          caption: string
          collectible_id: string | null
          comments: NonNullable<Json>
          created_at: string
          id: string
          media: NonNullable<Json>
          pinned: boolean
          reaction_count: number
          removed_at: string
          removed_by: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          allow_comments: boolean
          audience: string
          caption: string
          collectible_id?: string | null
          comments?: NonNullable<Json>
          created_at: string
          id: string
          media?: NonNullable<Json>
          pinned: boolean
          reaction_count?: number
          removed_at?: string
          removed_by: string
          user_id: string
        }
        Update: {
          allow_comments?: boolean
          audience?: string
          caption?: string
          collectible_id?: string | null
          comments?: NonNullable<Json>
          created_at?: string
          id?: string
          media?: NonNullable<Json>
          pinned?: boolean
          reaction_count?: number
          removed_at?: string
          removed_by?: string
          user_id?: string
        }
        Relationships: []
      }
      personal_wallpapers: {
        Row: {
          design: NonNullable<Json>
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          design?: NonNullable<Json>
          updated_at?: string
          user_id: string
        }
        Update: {
          design?: NonNullable<Json>
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "personal_wallpapers_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "personal_wallpapers_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "v_user_hold_status"
            referencedColumns: ["user_id"]
          },
        ]
      }
      pickup_area_lookup: {
        Row: {
          code: string | null
          id: number
          kind: string
          latitude: number
          longitude: number
          name: string
          search_key: string
          state: string | null
          weight: number
        }
        ComputedFields: never
        Insert: {
          code?: string | null
          id?: never
          kind: string
          latitude: number
          longitude: number
          name: string
          search_key: string
          state?: string | null
          weight?: number
        }
        Update: {
          code?: string | null
          id?: never
          kind?: string
          latitude?: number
          longitude?: number
          name?: string
          search_key?: string
          state?: string | null
          weight?: number
        }
        Relationships: []
      }
      pickup_checkout_refunds: {
        Row: {
          created_at: string
          credit_cents: number
          fee_cents: number
          id: string
          merchandise_cents: number
          order_id: string
          processing_cents: number
          reason: string
          refund_reference: string
          tax_cents: number
          tax_reversal_reference: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          credit_cents?: number
          fee_cents: number
          id?: string
          merchandise_cents: number
          order_id: string
          processing_cents?: number
          reason: string
          refund_reference: string
          tax_cents: number
          tax_reversal_reference?: string | null
        }
        Update: {
          created_at?: string
          credit_cents?: number
          fee_cents?: number
          id?: string
          merchandise_cents?: number
          order_id?: string
          processing_cents?: number
          reason?: string
          refund_reference?: string
          tax_cents?: number
          tax_reversal_reference?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pickup_checkout_refunds_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "pickup_checkouts"
            referencedColumns: ["order_id"]
          },
        ]
      }
      pickup_checkouts: {
        Row: {
          buyer_id: string
          closed_reason: string | null
          commission_cents: number
          created_at: string
          credit_applied_cents: number
          environment: string
          expires_at: string
          listing_id: string
          merchandise_cents: number
          order_id: string
          paid_at: string | null
          payment_reference: string | null
          policy_accepted_at: string
          policy_version: string
          processing_fee_cents: number
          protection_fee_cents: number
          refunded_fee_cents: number
          refunded_merchandise_cents: number
          refunded_processing_cents: number
          refunded_tax_cents: number
          restored_credit_cents: number
          seller_id: string
          seller_payout_cents: number
          session_reference: string | null
          status: string
          tax_cents: number | null
          tax_jurisdiction: string | null
          tax_reference: string | null
          tax_transaction_reference: string | null
          total_cents: number | null
        }
        ComputedFields: never
        Insert: {
          buyer_id: string
          closed_reason?: string | null
          commission_cents?: number
          created_at?: string
          credit_applied_cents?: number
          environment: string
          expires_at: string
          listing_id: string
          merchandise_cents: number
          order_id: string
          paid_at?: string | null
          payment_reference?: string | null
          policy_accepted_at: string
          policy_version: string
          processing_fee_cents?: number
          protection_fee_cents: number
          refunded_fee_cents?: number
          refunded_merchandise_cents?: number
          refunded_processing_cents?: number
          refunded_tax_cents?: number
          restored_credit_cents?: number
          seller_id: string
          seller_payout_cents: number
          session_reference?: string | null
          status?: string
          tax_cents?: number | null
          tax_jurisdiction?: string | null
          tax_reference?: string | null
          tax_transaction_reference?: string | null
          total_cents?: number | null
        }
        Update: {
          buyer_id?: string
          closed_reason?: string | null
          commission_cents?: number
          created_at?: string
          credit_applied_cents?: number
          environment?: string
          expires_at?: string
          listing_id?: string
          merchandise_cents?: number
          order_id?: string
          paid_at?: string | null
          payment_reference?: string | null
          policy_accepted_at?: string
          policy_version?: string
          processing_fee_cents?: number
          protection_fee_cents?: number
          refunded_fee_cents?: number
          refunded_merchandise_cents?: number
          refunded_processing_cents?: number
          refunded_tax_cents?: number
          restored_credit_cents?: number
          seller_id?: string
          seller_payout_cents?: number
          session_reference?: string | null
          status?: string
          tax_cents?: number | null
          tax_jurisdiction?: string | null
          tax_reference?: string | null
          tax_transaction_reference?: string | null
          total_cents?: number | null
        }
        Relationships: []
      }
      pickup_identity_checks: {
        Row: {
          document_expires_on: string | null
          environment: string
          failure_code: string | null
          finished_at: string | null
          id: string
          reference: string | null
          started_at: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          document_expires_on?: string | null
          environment: string
          failure_code?: string | null
          finished_at?: string | null
          id?: string
          reference?: string | null
          started_at?: string
          status?: string
          user_id: string
        }
        Update: {
          document_expires_on?: string | null
          environment?: string
          failure_code?: string | null
          finished_at?: string | null
          id?: string
          reference?: string | null
          started_at?: string
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      pickup_identity_events: {
        Row: {
          actor: string | null
          created_at: string
          document_expires_on: string | null
          id: number
          kind: string
          note: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          actor?: string | null
          created_at?: string
          document_expires_on?: string | null
          id?: never
          kind: string
          note?: string | null
          user_id: string
        }
        Update: {
          actor?: string | null
          created_at?: string
          document_expires_on?: string | null
          id?: never
          kind?: string
          note?: string | null
          user_id?: string
        }
        Relationships: []
      }
      pickup_identity_status: {
        Row: {
          document_expires_on: string | null
          provider: string | null
          reference: string | null
          reverify_at: string | null
          reverify_reason: string | null
          updated_at: string
          user_id: string
          verified_at: string | null
        }
        ComputedFields: never
        Insert: {
          document_expires_on?: string | null
          provider?: string | null
          reference?: string | null
          reverify_at?: string | null
          reverify_reason?: string | null
          updated_at?: string
          user_id: string
          verified_at?: string | null
        }
        Update: {
          document_expires_on?: string | null
          provider?: string | null
          reference?: string | null
          reverify_at?: string | null
          reverify_reason?: string | null
          updated_at?: string
          user_id?: string
          verified_at?: string | null
        }
        Relationships: []
      }
      pickup_notices_sent: {
        Row: {
          key: string
          kind: string
          order_id: string
          sent_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          key: string
          kind: string
          order_id: string
          sent_at?: string
          user_id?: string | null
        }
        Update: {
          key?: string
          kind?: string
          order_id?: string
          sent_at?: string
          user_id?: string | null
        }
        Relationships: []
      }
      pickup_payment_release: {
        Row: {
          id: boolean
          id_check_limit_30d: number
          live_payments_enabled: boolean
          paid_id_checks_enabled: boolean
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          id?: boolean
          id_check_limit_30d?: number
          live_payments_enabled?: boolean
          paid_id_checks_enabled?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          id?: boolean
          id_check_limit_30d?: number
          live_payments_enabled?: boolean
          paid_id_checks_enabled?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      pickup_payment_release_history: {
        Row: {
          changed_at: string
          changed_by: string
          id: number
          note: string
          value: string
          what: string
        }
        ComputedFields: never
        Insert: {
          changed_at?: string
          changed_by: string
          id?: never
          note: string
          value: string
          what: string
        }
        Update: {
          changed_at?: string
          changed_by?: string
          id?: never
          note?: string
          value?: string
          what?: string
        }
        Relationships: []
      }
      pickup_penalties: {
        Row: {
          affected_id: string
          case_id: string | null
          collected_cents: number
          compensated_cents: number
          compensation_bps: number
          created_at: string
          fee_offset_cents: number
          id: string
          merchandise_cents: number
          order_id: string
          penalty_cents: number
          refund_merchandise_cents: number
          responsible: string
          responsible_id: string
          revenue_cents: number
        }
        ComputedFields: never
        Insert: {
          affected_id: string
          case_id?: string | null
          collected_cents?: number
          compensated_cents?: number
          compensation_bps: number
          created_at?: string
          fee_offset_cents?: number
          id?: string
          merchandise_cents: number
          order_id: string
          penalty_cents: number
          refund_merchandise_cents: number
          responsible: string
          responsible_id: string
          revenue_cents?: number
        }
        Update: {
          affected_id?: string
          case_id?: string | null
          collected_cents?: number
          compensated_cents?: number
          compensation_bps?: number
          created_at?: string
          fee_offset_cents?: number
          id?: string
          merchandise_cents?: number
          order_id?: string
          penalty_cents?: number
          refund_merchandise_cents?: number
          responsible?: string
          responsible_id?: string
          revenue_cents?: number
        }
        Relationships: []
      }
      pickup_penalty_collections: {
        Row: {
          amount_cents: number
          created_at: string
          idempotency_key: string
          penalty_id: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          created_at?: string
          idempotency_key: string
          penalty_id: string
        }
        Update: {
          amount_cents?: number
          created_at?: string
          idempotency_key?: string
          penalty_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pickup_penalty_collections_penalty_id_fkey"
            columns: ["penalty_id"]
            isOneToOne: false
            referencedRelation: "pickup_penalties"
            referencedColumns: ["id"]
          },
        ]
      }
      pickup_places: {
        Row: {
          active: boolean
          address: string
          area_label: string
          city: string
          country: string
          created_at: string
          id: string
          label: string | null
          latitude: number
          longitude: number
          postal_code: string
          seller_id: string
          state: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          address: string
          area_label: string
          city: string
          country?: string
          created_at?: string
          id?: string
          label?: string | null
          latitude: number
          longitude: number
          postal_code: string
          seller_id: string
          state: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          address?: string
          area_label?: string
          city?: string
          country?: string
          created_at?: string
          id?: string
          label?: string | null
          latitude?: number
          longitude?: number
          postal_code?: string
          seller_id?: string
          state?: string
          updated_at?: string
        }
        Relationships: []
      }
      pickup_protection_settings: {
        Row: {
          address_release_minutes: number
          arrival_radius_ft: number
          code_ttl_minutes: number
          compensation_bps: number
          coordination_minutes: number
          departure_radius_ft: number
          early_checkin_minutes: number
          enabled: boolean
          fee_bps: number
          fee_cap_cents: number
          grace_minutes: number
          id: boolean
          max_accuracy_m: number
          max_extension_days: number
          max_reading_age_s: number
          no_show_bps: number
          no_show_cap_cents: number
          no_show_response_hours: number
          payout_hours: number
          rejection_response_hours: number
          reschedule_notice_hours: number
          safety_checkin_count: number
          safety_checkin_interval_minutes: number
          schedule_days: number
          seller_verification_fee_cents: number
          seller_verification_threshold_cents: number
          strike_limit: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          address_release_minutes?: number
          arrival_radius_ft?: number
          code_ttl_minutes?: number
          compensation_bps?: number
          coordination_minutes?: number
          departure_radius_ft?: number
          early_checkin_minutes?: number
          enabled?: boolean
          fee_bps?: number
          fee_cap_cents?: number
          grace_minutes?: number
          id?: boolean
          max_accuracy_m?: number
          max_extension_days?: number
          max_reading_age_s?: number
          no_show_bps?: number
          no_show_cap_cents?: number
          no_show_response_hours?: number
          payout_hours?: number
          rejection_response_hours?: number
          reschedule_notice_hours?: number
          safety_checkin_count?: number
          safety_checkin_interval_minutes?: number
          schedule_days?: number
          seller_verification_fee_cents?: number
          seller_verification_threshold_cents?: number
          strike_limit?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          address_release_minutes?: number
          arrival_radius_ft?: number
          code_ttl_minutes?: number
          compensation_bps?: number
          coordination_minutes?: number
          departure_radius_ft?: number
          early_checkin_minutes?: number
          enabled?: boolean
          fee_bps?: number
          fee_cap_cents?: number
          grace_minutes?: number
          id?: boolean
          max_accuracy_m?: number
          max_extension_days?: number
          max_reading_age_s?: number
          no_show_bps?: number
          no_show_cap_cents?: number
          no_show_response_hours?: number
          payout_hours?: number
          rejection_response_hours?: number
          reschedule_notice_hours?: number
          safety_checkin_count?: number
          safety_checkin_interval_minutes?: number
          schedule_days?: number
          seller_verification_fee_cents?: number
          seller_verification_threshold_cents?: number
          strike_limit?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      pickup_protection_settings_history: {
        Row: {
          actor: string
          after: NonNullable<Json>
          before: NonNullable<Json>
          created_at: string
          id: number
          reason: string
        }
        ComputedFields: never
        Insert: {
          actor: string
          after: NonNullable<Json>
          before: NonNullable<Json>
          created_at?: string
          id?: never
          reason: string
        }
        Update: {
          actor?: string
          after?: NonNullable<Json>
          before?: NonNullable<Json>
          created_at?: string
          id?: never
          reason?: string
        }
        Relationships: []
      }
      pickup_reschedule_grants: {
        Row: {
          created_at: string
          granted_by: string
          id: string
          order_id: string
          reason: string
          used_at: string | null
          user_id: string
          waive_notice: boolean
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          granted_by: string
          id?: string
          order_id: string
          reason: string
          used_at?: string | null
          user_id: string
          waive_notice?: boolean
        }
        Update: {
          created_at?: string
          granted_by?: string
          id?: string
          order_id?: string
          reason?: string
          used_at?: string | null
          user_id?: string
          waive_notice?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "pickup_reschedule_grants_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "order_pickup_details"
            referencedColumns: ["order_id"]
          },
        ]
      }
      pickup_safe_exit: {
        Row: {
          alerted_at: string | null
          appointment_id: string
          code_hash: string | null
          code_set_at: string | null
          confirmed_at: string | null
          created_at: string
          failed_attempts: number
          id: string
          locked_at: string | null
          meeting_ended_at: string | null
          order_id: string
          reminded_at: string | null
          role: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          alerted_at?: string | null
          appointment_id: string
          code_hash?: string | null
          code_set_at?: string | null
          confirmed_at?: string | null
          created_at?: string
          failed_attempts?: number
          id?: string
          locked_at?: string | null
          meeting_ended_at?: string | null
          order_id: string
          reminded_at?: string | null
          role: string
          status?: string
          user_id: string
        }
        Update: {
          alerted_at?: string | null
          appointment_id?: string
          code_hash?: string | null
          code_set_at?: string | null
          confirmed_at?: string | null
          created_at?: string
          failed_attempts?: number
          id?: string
          locked_at?: string | null
          meeting_ended_at?: string | null
          order_id?: string
          reminded_at?: string | null
          role?: string
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pickup_safe_exit_appointment_id_fkey"
            columns: ["appointment_id"]
            isOneToOne: false
            referencedRelation: "order_pickup_appointments"
            referencedColumns: ["id"]
          },
        ]
      }
      pickup_safety_checkins: {
        Row: {
          answer: string | null
          answered_at: string | null
          appointment_id: string
          asked_at: string
          id: string
          order_id: string
          slot: number
          source: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          answer?: string | null
          answered_at?: string | null
          appointment_id: string
          asked_at?: string
          id?: string
          order_id: string
          slot: number
          source: string
          user_id: string
        }
        Update: {
          answer?: string | null
          answered_at?: string | null
          appointment_id?: string
          asked_at?: string
          id?: string
          order_id?: string
          slot?: number
          source?: string
          user_id?: string
        }
        Relationships: []
      }
      pickup_safety_incident_log: {
        Row: {
          action: string
          actor: string | null
          created_at: string
          id: number
          incident_id: string
          note: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor?: string | null
          created_at?: string
          id?: number
          incident_id: string
          note?: string | null
        }
        Update: {
          action?: string
          actor?: string | null
          created_at?: string
          id?: number
          incident_id?: string
          note?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pickup_safety_incident_log_incident_id_fkey"
            columns: ["incident_id"]
            isOneToOne: false
            referencedRelation: "pickup_safety_incidents"
            referencedColumns: ["id"]
          },
        ]
      }
      pickup_safety_incidents: {
        Row: {
          acknowledged_at: string | null
          appointment_id: string
          assigned_to: string | null
          created_at: string
          id: string
          kind: string
          note: string | null
          order_id: string
          resolution: string | null
          resolved_at: string | null
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          acknowledged_at?: string | null
          appointment_id: string
          assigned_to?: string | null
          created_at?: string
          id?: string
          kind: string
          note?: string | null
          order_id: string
          resolution?: string | null
          resolved_at?: string | null
          status?: string
          user_id: string
        }
        Update: {
          acknowledged_at?: string | null
          appointment_id?: string
          assigned_to?: string | null
          created_at?: string
          id?: string
          kind?: string
          note?: string | null
          order_id?: string
          resolution?: string | null
          resolved_at?: string | null
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      pickup_safety_selfies: {
        Row: {
          appointment_id: string
          captured_at: string
          created_at: string
          delete_after: string
          deleted_at: string | null
          hold_reason: string | null
          id: string
          legal_hold: boolean
          order_id: string
          storage_path: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          appointment_id: string
          captured_at?: string
          created_at?: string
          delete_after?: string
          deleted_at?: string | null
          hold_reason?: string | null
          id?: string
          legal_hold?: boolean
          order_id: string
          storage_path: string
          user_id: string
        }
        Update: {
          appointment_id?: string
          captured_at?: string
          created_at?: string
          delete_after?: string
          deleted_at?: string | null
          hold_reason?: string | null
          id?: string
          legal_hold?: boolean
          order_id?: string
          storage_path?: string
          user_id?: string
        }
        Relationships: []
      }
      pickup_selfie_access_log: {
        Row: {
          accessed_at: string
          id: number
          reason: string
          selfie_id: string
          staff_id: string
        }
        ComputedFields: never
        Insert: {
          accessed_at?: string
          id?: number
          reason: string
          selfie_id: string
          staff_id: string
        }
        Update: {
          accessed_at?: string
          id?: number
          reason?: string
          selfie_id?: string
          staff_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pickup_selfie_access_log_selfie_id_fkey"
            columns: ["selfie_id"]
            isOneToOne: false
            referencedRelation: "pickup_safety_selfies"
            referencedColumns: ["id"]
          },
        ]
      }
      pickup_strikes: {
        Row: {
          case_id: string | null
          confirmed_by: string
          created_at: string
          id: string
          order_id: string | null
          reason: string
          user_id: string
          voided_at: string | null
          voided_by: string | null
        }
        ComputedFields: never
        Insert: {
          case_id?: string | null
          confirmed_by: string
          created_at?: string
          id?: string
          order_id?: string | null
          reason: string
          user_id: string
          voided_at?: string | null
          voided_by?: string | null
        }
        Update: {
          case_id?: string | null
          confirmed_by?: string
          created_at?: string
          id?: string
          order_id?: string | null
          reason?: string
          user_id?: string
          voided_at?: string | null
          voided_by?: string | null
        }
        Relationships: []
      }
      pickup_suspensions: {
        Row: {
          lifted_at: string | null
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          strike_count: number
          suspended_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          lifted_at?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          strike_count: number
          suspended_at?: string
          user_id: string
        }
        Update: {
          lifted_at?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          strike_count?: number
          suspended_at?: string
          user_id?: string
        }
        Relationships: []
      }
      pickup_tax_ledger: {
        Row: {
          amount_cents: number
          created_at: string
          environment: string
          id: string
          idem_key: string
          jurisdiction: string | null
          kind: string
          order_id: string
          reference: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          created_at?: string
          environment: string
          id?: string
          idem_key: string
          jurisdiction?: string | null
          kind: string
          order_id: string
          reference: string
        }
        Update: {
          amount_cents?: number
          created_at?: string
          environment?: string
          id?: string
          idem_key?: string
          jurisdiction?: string | null
          kind?: string
          order_id?: string
          reference?: string
        }
        Relationships: []
      }
      platform_accounts: {
        Row: {
          key: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          key: string
          user_id: string
        }
        Update: {
          key?: string
          user_id?: string
        }
        Relationships: []
      }
      platform_payouts: {
        Row: {
          amount_cents: number
          completed_at: string | null
          created_at: string
          currency: string
          destination: string
          failure_reason: string | null
          id: string
          notes: string | null
          requested_at: string
          requested_by: string
          status: Database["public"]["Enums"]["payout_status"]
          stripe_payout_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          completed_at?: string | null
          created_at?: string
          currency?: string
          destination: string
          failure_reason?: string | null
          id?: string
          notes?: string | null
          requested_at?: string
          requested_by: string
          status?: Database["public"]["Enums"]["payout_status"]
          stripe_payout_id?: string | null
          updated_at?: string
        }
        Update: {
          amount_cents?: number
          completed_at?: string | null
          created_at?: string
          currency?: string
          destination?: string
          failure_reason?: string | null
          id?: string
          notes?: string | null
          requested_at?: string
          requested_by?: string
          status?: Database["public"]["Enums"]["payout_status"]
          stripe_payout_id?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      platform_revenue: {
        Row: {
          amount_cents: number
          buyer_id: string | null
          created_at: string
          currency: string
          id: string
          kind: Database["public"]["Enums"]["platform_revenue_kind"]
          meta: NonNullable<Json>
          notes: string | null
          order_id: string | null
          seller_id: string | null
          stripe_charge_id: string | null
          stripe_event_id: string | null
          stripe_payment_intent_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          buyer_id?: string | null
          created_at?: string
          currency?: string
          id?: string
          kind: Database["public"]["Enums"]["platform_revenue_kind"]
          meta?: NonNullable<Json>
          notes?: string | null
          order_id?: string | null
          seller_id?: string | null
          stripe_charge_id?: string | null
          stripe_event_id?: string | null
          stripe_payment_intent_id?: string | null
        }
        Update: {
          amount_cents?: number
          buyer_id?: string | null
          created_at?: string
          currency?: string
          id?: string
          kind?: Database["public"]["Enums"]["platform_revenue_kind"]
          meta?: NonNullable<Json>
          notes?: string | null
          order_id?: string | null
          seller_id?: string | null
          stripe_charge_id?: string | null
          stripe_event_id?: string | null
          stripe_payment_intent_id?: string | null
        }
        Relationships: []
      }
      pokemon_cards: {
        Row: {
          created_at: string
          id: string
          image_large: string | null
          image_small: string | null
          is_holo: boolean | null
          is_reverse_holo: boolean | null
          last_seen_at: string | null
          last_sold_price: number | null
          name: string
          number: string | null
          prices_updated_at: string | null
          rarity: string | null
          raw: Json | null
          set_code: string | null
          set_name: string | null
          source: string | null
          source_ids: NonNullable<Json>
          subtypes: string[] | null
          tcgplayer_price: number | null
          trend: string | null
          updated_at: string
          year: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id: string
          image_large?: string | null
          image_small?: string | null
          is_holo?: boolean | null
          is_reverse_holo?: boolean | null
          last_seen_at?: string | null
          last_sold_price?: number | null
          name: string
          number?: string | null
          prices_updated_at?: string | null
          rarity?: string | null
          raw?: Json | null
          set_code?: string | null
          set_name?: string | null
          source?: string | null
          source_ids?: NonNullable<Json>
          subtypes?: string[] | null
          tcgplayer_price?: number | null
          trend?: string | null
          updated_at?: string
          year?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          image_large?: string | null
          image_small?: string | null
          is_holo?: boolean | null
          is_reverse_holo?: boolean | null
          last_seen_at?: string | null
          last_sold_price?: number | null
          name?: string
          number?: string | null
          prices_updated_at?: string | null
          rarity?: string | null
          raw?: Json | null
          set_code?: string | null
          set_name?: string | null
          source?: string | null
          source_ids?: NonNullable<Json>
          subtypes?: string[] | null
          tcgplayer_price?: number | null
          trend?: string | null
          updated_at?: string
          year?: string | null
        }
        Relationships: []
      }
      policy_acceptances: {
        Row: {
          acceptance_context: string
          accepted_at: string
          id: string
          ip_address: string | null
          listing_id: string | null
          metadata: NonNullable<Json>
          order_id: string | null
          policy_type: string
          policy_version: string
          stream_id: string | null
          user_agent: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          acceptance_context: string
          accepted_at?: string
          id?: string
          ip_address?: string | null
          listing_id?: string | null
          metadata?: NonNullable<Json>
          order_id?: string | null
          policy_type: string
          policy_version: string
          stream_id?: string | null
          user_agent?: string | null
          user_id: string
        }
        Update: {
          acceptance_context?: string
          accepted_at?: string
          id?: string
          ip_address?: string | null
          listing_id?: string | null
          metadata?: NonNullable<Json>
          order_id?: string | null
          policy_type?: string
          policy_version?: string
          stream_id?: string | null
          user_agent?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "policy_acceptances_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      post_comments: {
        Row: {
          content: string
          created_at: string
          id: string
          parent_comment_id: string | null
          post_id: string
          user_id: string
          username: string
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          id?: string
          parent_comment_id?: string | null
          post_id: string
          user_id: string
          username: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          parent_comment_id?: string | null
          post_id?: string
          user_id?: string
          username?: string
        }
        Relationships: [
          {
            foreignKeyName: "post_comments_parent_comment_id_fkey"
            columns: ["parent_comment_id"]
            isOneToOne: false
            referencedRelation: "post_comments"
            referencedColumns: ["id"]
          },
        ]
      }
      post_edits: {
        Row: {
          action: string
          edited_at: string
          id: string
          post_id: string
          prev_caption: string | null
          prev_image_url: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          action?: string
          edited_at?: string
          id?: string
          post_id: string
          prev_caption?: string | null
          prev_image_url?: string | null
          user_id: string
        }
        Update: {
          action?: string
          edited_at?: string
          id?: string
          post_id?: string
          prev_caption?: string | null
          prev_image_url?: string | null
          user_id?: string
        }
        Relationships: []
      }
      post_reactions: {
        Row: {
          created_at: string
          id: string
          post_id: string
          reaction: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          post_id: string
          reaction: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          post_id?: string
          reaction?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "post_reactions_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
        ]
      }
      post_reposts: {
        Row: {
          created_at: string
          id: string
          post_id: string
          source: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          post_id: string
          source: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          post_id?: string
          source?: string
          user_id?: string
        }
        Relationships: []
      }
      post_share_events: {
        Row: {
          channel: string
          created_at: string
          dedupe_key: string
          id: string
          post_id: string
          source: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          channel: string
          created_at?: string
          dedupe_key?: string
          id?: string
          post_id: string
          source: string
          user_id: string
        }
        Update: {
          channel?: string
          created_at?: string
          dedupe_key?: string
          id?: string
          post_id?: string
          source?: string
          user_id?: string
        }
        Relationships: []
      }
      posts: {
        Row: {
          activity_href: string | null
          activity_kind: string | null
          activity_source_id: string | null
          activity_updated_at: string | null
          allow_comments: boolean
          caption: string
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          deletion_reason: string | null
          id: string
          image_url: string | null
          moderation_reason: string | null
          moderation_status: string
          previous_visibility: string | null
          retain_until: string | null
          user_id: string
          username: string
          visibility: string
          community_activity_current: boolean | null
        }
        ComputedFields: "community_activity_current"
        Insert: {
          activity_href?: string | null
          activity_kind?: string | null
          activity_source_id?: string | null
          activity_updated_at?: string | null
          allow_comments?: boolean
          caption: string
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          deletion_reason?: string | null
          id?: string
          image_url?: string | null
          moderation_reason?: string | null
          moderation_status?: string
          previous_visibility?: string | null
          retain_until?: string | null
          user_id: string
          username: string
          visibility?: string
        }
        Update: {
          activity_href?: string | null
          activity_kind?: string | null
          activity_source_id?: string | null
          activity_updated_at?: string | null
          allow_comments?: boolean
          caption?: string
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          deletion_reason?: string | null
          id?: string
          image_url?: string | null
          moderation_reason?: string | null
          moderation_status?: string
          previous_visibility?: string | null
          retain_until?: string | null
          user_id?: string
          username?: string
          visibility?: string
        }
        Relationships: [
          {
            foreignKeyName: "posts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "posts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "v_user_hold_status"
            referencedColumns: ["user_id"]
          },
        ]
      }
      prebids: {
        Row: {
          amount: number
          bidder_id: string
          bidder_username: string | null
          created_at: string
          id: string
          queue_item_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          bidder_id: string
          bidder_username?: string | null
          created_at?: string
          id?: string
          queue_item_id: string
        }
        Update: {
          amount?: number
          bidder_id?: string
          bidder_username?: string | null
          created_at?: string
          id?: string
          queue_item_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "prebids_queue_item_id_fkey"
            columns: ["queue_item_id"]
            isOneToOne: false
            referencedRelation: "auction_queue"
            referencedColumns: ["id"]
          },
        ]
      }
      price_observations: {
        Row: {
          currency: string
          id: string
          identity_id: string
          observed_at: string
          price_cents: number
          raw_payload: Json | null
          sample_size: number | null
          source: string
        }
        ComputedFields: never
        Insert: {
          currency?: string
          id?: string
          identity_id: string
          observed_at?: string
          price_cents: number
          raw_payload?: Json | null
          sample_size?: number | null
          source: string
        }
        Update: {
          currency?: string
          id?: string
          identity_id?: string
          observed_at?: string
          price_cents?: number
          raw_payload?: Json | null
          sample_size?: number | null
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "price_observations_identity_id_fkey"
            columns: ["identity_id"]
            isOneToOne: false
            referencedRelation: "card_identities"
            referencedColumns: ["id"]
          },
        ]
      }
      price_reports: {
        Row: {
          card_name: string
          category: string | null
          created_at: string
          id: string
          price_source: string | null
          reason: string | null
          shown_value: number | null
          status: string
          suggested_value: number | null
          user_id: string
          vault_card_id: string
        }
        ComputedFields: never
        Insert: {
          card_name: string
          category?: string | null
          created_at?: string
          id?: string
          price_source?: string | null
          reason?: string | null
          shown_value?: number | null
          status?: string
          suggested_value?: number | null
          user_id: string
          vault_card_id: string
        }
        Update: {
          card_name?: string
          category?: string | null
          created_at?: string
          id?: string
          price_source?: string | null
          reason?: string | null
          shown_value?: number | null
          status?: string
          suggested_value?: number | null
          user_id?: string
          vault_card_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "price_reports_vault_card_id_fkey"
            columns: ["vault_card_id"]
            isOneToOne: false
            referencedRelation: "vault_cards"
            referencedColumns: ["id"]
          },
        ]
      }
      private_call_cooldowns: {
        Row: {
          call_id: string | null
          until: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          call_id?: string | null
          until: string
          updated_at?: string
          user_id: string
        }
        Update: {
          call_id?: string | null
          until?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      private_call_events: {
        Row: {
          call_id: string
          created_at: string
          detail: string | null
          id: number
          kind: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          call_id: string
          created_at?: string
          detail?: string | null
          id?: number
          kind: string
          user_id: string
        }
        Update: {
          call_id?: string
          created_at?: string
          detail?: string | null
          id?: number
          kind?: string
          user_id?: string
        }
        Relationships: []
      }
      private_call_participants: {
        Row: {
          answered_at: string | null
          audio_on: boolean
          audio_track: string | null
          call_id: string
          invite_count: number
          invited_at: string
          invited_by: string | null
          joined_at: string | null
          last_seen_at: string | null
          left_at: string | null
          ring_expires_at: string | null
          role: string
          session_id: string | null
          silenced: boolean
          status: string
          user_id: string
          video_on: boolean
          video_track: string | null
        }
        ComputedFields: never
        Insert: {
          answered_at?: string | null
          audio_on?: boolean
          audio_track?: string | null
          call_id: string
          invite_count?: number
          invited_at?: string
          invited_by?: string | null
          joined_at?: string | null
          last_seen_at?: string | null
          left_at?: string | null
          ring_expires_at?: string | null
          role?: string
          session_id?: string | null
          silenced?: boolean
          status: string
          user_id: string
          video_on?: boolean
          video_track?: string | null
        }
        Update: {
          answered_at?: string | null
          audio_on?: boolean
          audio_track?: string | null
          call_id?: string
          invite_count?: number
          invited_at?: string
          invited_by?: string | null
          joined_at?: string | null
          last_seen_at?: string | null
          left_at?: string | null
          ring_expires_at?: string | null
          role?: string
          session_id?: string | null
          silenced?: boolean
          status?: string
          user_id?: string
          video_on?: boolean
          video_track?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "private_call_participants_call_id_fkey"
            columns: ["call_id"]
            isOneToOne: false
            referencedRelation: "private_calls"
            referencedColumns: ["id"]
          },
        ]
      }
      private_call_prefs: {
        Row: {
          allow_group: boolean
          allow_video: boolean
          allow_voice: boolean
          missed_call_notices: boolean
          silence_calls: boolean
          updated_at: string
          user_id: string
          who_can_call: string
        }
        ComputedFields: never
        Insert: {
          allow_group?: boolean
          allow_video?: boolean
          allow_voice?: boolean
          missed_call_notices?: boolean
          silence_calls?: boolean
          updated_at?: string
          user_id: string
          who_can_call?: string
        }
        Update: {
          allow_group?: boolean
          allow_video?: boolean
          allow_voice?: boolean
          missed_call_notices?: boolean
          silence_calls?: boolean
          updated_at?: string
          user_id?: string
          who_can_call?: string
        }
        Relationships: []
      }
      private_call_reports: {
        Row: {
          call_id: string
          created_at: string
          id: number
          reason: string
          reported_id: string
          reporter_id: string
          reviewed_at: string | null
          reviewed_by: string | null
        }
        ComputedFields: never
        Insert: {
          call_id: string
          created_at?: string
          id?: number
          reason: string
          reported_id: string
          reporter_id: string
          reviewed_at?: string | null
          reviewed_by?: string | null
        }
        Update: {
          call_id?: string
          created_at?: string
          id?: number
          reason?: string
          reported_id?: string
          reporter_id?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
        }
        Relationships: []
      }
      private_call_restrictions: {
        Row: {
          created_at: string
          created_by: string
          id: number
          lifted_at: string | null
          lifted_by: string | null
          reason: string
          until: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          id?: number
          lifted_at?: string | null
          lifted_by?: string | null
          reason: string
          until?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          created_by?: string
          id?: number
          lifted_at?: string | null
          lifted_by?: string | null
          reason?: string
          until?: string | null
          user_id?: string
        }
        Relationships: []
      }
      private_call_settings: {
        Row: {
          allow_group: boolean
          allow_video: boolean
          calling_enabled: boolean
          cooldown_minutes: number
          id: boolean
          max_minutes: number
          max_participants: number
          max_simultaneous_calls: number
          require_verified: boolean
          ring_seconds: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          allow_group?: boolean
          allow_video?: boolean
          calling_enabled?: boolean
          cooldown_minutes?: number
          id?: boolean
          max_minutes?: number
          max_participants?: number
          max_simultaneous_calls?: number
          require_verified?: boolean
          ring_seconds?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          allow_group?: boolean
          allow_video?: boolean
          calling_enabled?: boolean
          cooldown_minutes?: number
          id?: boolean
          max_minutes?: number
          max_participants?: number
          max_simultaneous_calls?: number
          require_verified?: boolean
          ring_seconds?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      private_call_settings_history: {
        Row: {
          after: NonNullable<Json>
          before: NonNullable<Json>
          changed_at: string
          changed_by: string
          id: number
        }
        ComputedFields: never
        Insert: {
          after: NonNullable<Json>
          before: NonNullable<Json>
          changed_at?: string
          changed_by: string
          id?: number
        }
        Update: {
          after?: NonNullable<Json>
          before?: NonNullable<Json>
          changed_at?: string
          changed_by?: string
          id?: number
        }
        Relationships: []
      }
      private_calls: {
        Row: {
          connected_at: string | null
          cooldown_minutes: number
          created_at: string
          created_by: string
          direct_peer_id: string | null
          end_reason: string | null
          ended_at: string | null
          ends_at: string | null
          group_id: string | null
          id: string
          kind: string
          max_minutes: number
          max_participants: number
          status: string
          video_requested_at: string | null
          video_requested_by: string | null
        }
        ComputedFields: never
        Insert: {
          connected_at?: string | null
          cooldown_minutes: number
          created_at?: string
          created_by: string
          direct_peer_id?: string | null
          end_reason?: string | null
          ended_at?: string | null
          ends_at?: string | null
          group_id?: string | null
          id?: string
          kind: string
          max_minutes: number
          max_participants: number
          status?: string
          video_requested_at?: string | null
          video_requested_by?: string | null
        }
        Update: {
          connected_at?: string | null
          cooldown_minutes?: number
          created_at?: string
          created_by?: string
          direct_peer_id?: string | null
          end_reason?: string | null
          ended_at?: string | null
          ends_at?: string | null
          group_id?: string | null
          id?: string
          kind?: string
          max_minutes?: number
          max_participants?: number
          status?: string
          video_requested_at?: string | null
          video_requested_by?: string | null
        }
        Relationships: []
      }
      private_flex_playback_grants: {
        Row: {
          created_at: string
          expires_at: string
          id: string
          stream_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at: string
          id?: string
          stream_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          id?: string
          stream_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "private_flex_playback_grants_stream_id_fkey"
            columns: ["stream_id"]
            isOneToOne: false
            referencedRelation: "live_streams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "private_flex_playback_grants_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "private_flex_playback_grants_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "v_user_hold_status"
            referencedColumns: ["user_id"]
          },
        ]
      }
      processed_webhook_events: {
        Row: {
          event_id: string
          event_type: string | null
          processed_at: string
          provider: string
        }
        ComputedFields: never
        Insert: {
          event_id: string
          event_type?: string | null
          processed_at?: string
          provider: string
        }
        Update: {
          event_id?: string
          event_type?: string | null
          processed_at?: string
          provider?: string
        }
        Relationships: []
      }
      processing_reserve_ledger: {
        Row: {
          amount_cents: number
          available_at: string
          created_at: string
          created_by: string | null
          entry_key: string
          entry_kind: string
          environment: string
          id: number
          note: string | null
          order_id: string | null
          stripe_balance_transaction_id: string | null
          stripe_charge_id: string | null
          stripe_payment_intent_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          available_at?: string
          created_at?: string
          created_by?: string | null
          entry_key: string
          entry_kind: string
          environment: string
          id?: never
          note?: string | null
          order_id?: string | null
          stripe_balance_transaction_id?: string | null
          stripe_charge_id?: string | null
          stripe_payment_intent_id?: string | null
        }
        Update: {
          amount_cents?: number
          available_at?: string
          created_at?: string
          created_by?: string | null
          entry_key?: string
          entry_kind?: string
          environment?: string
          id?: never
          note?: string | null
          order_id?: string | null
          stripe_balance_transaction_id?: string | null
          stripe_charge_id?: string | null
          stripe_payment_intent_id?: string | null
        }
        Relationships: []
      }
      production_test_reservations: {
        Row: {
          buyer_id: string
          created_at: string
          id: string
          kind: string
          merch_cents: number
          order_ids: string[]
          release_reason: string | null
          released_at: string | null
          request_key: string
          seller_id: string
          total_cents: number
          production_test_counts: boolean | null
        }
        ComputedFields: "production_test_counts"
        Insert: {
          buyer_id: string
          created_at?: string
          id?: string
          kind: string
          merch_cents: number
          order_ids: string[]
          release_reason?: string | null
          released_at?: string | null
          request_key: string
          seller_id: string
          total_cents: number
        }
        Update: {
          buyer_id?: string
          created_at?: string
          id?: string
          kind?: string
          merch_cents?: number
          order_ids?: string[]
          release_reason?: string | null
          released_at?: string | null
          request_key?: string
          seller_id?: string
          total_cents?: number
        }
        Relationships: []
      }
      production_test_settings: {
        Row: {
          daily_tester_cents: number
          enabled: boolean
          id: boolean
          max_merch_cents: number
          max_total_cents: number
          overall_budget_cents: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          daily_tester_cents?: number
          enabled?: boolean
          id?: boolean
          max_merch_cents?: number
          max_total_cents?: number
          overall_budget_cents?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          daily_tester_cents?: number
          enabled?: boolean
          id?: boolean
          max_merch_cents?: number
          max_total_cents?: number
          overall_budget_cents?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      production_test_settings_history: {
        Row: {
          actor_id: string
          created_at: string
          daily_tester_cents: number
          enabled: boolean
          id: number
          max_merch_cents: number
          max_total_cents: number
          note: string | null
          overall_budget_cents: number
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          created_at?: string
          daily_tester_cents: number
          enabled: boolean
          id?: never
          max_merch_cents: number
          max_total_cents: number
          note?: string | null
          overall_budget_cents: number
        }
        Update: {
          actor_id?: string
          created_at?: string
          daily_tester_cents?: number
          enabled?: boolean
          id?: never
          max_merch_cents?: number
          max_total_cents?: number
          note?: string | null
          overall_budget_cents?: number
        }
        Relationships: []
      }
      profiles: {
        Row: {
          a11y_settings: NonNullable<Json>
          accent_color: string | null
          address_city: string | null
          address_country: string | null
          address_line1: string | null
          address_state: string | null
          address_zip: string | null
          age_verified: boolean
          age_verified_at: string | null
          agreements_completed_at: string | null
          agreements_review_required: boolean
          agreements_version: string
          allow_signature_waiver: boolean
          avatar_url: string | null
          avg_response_minutes: number | null
          balance_cents: number
          banner_url: string | null
          bid_restricted_reason: string | null
          bid_restricted_until: string | null
          bio: string | null
          buyer_verified: boolean
          collector_goals: string[]
          created_at: string
          creator_tier: string
          current_streak: number
          featured_listing_ids: string[]
          full_name: string | null
          guidelines_accepted: boolean
          guidelines_accepted_at: string | null
          id: string
          id_document_url: string | null
          id_status: string
          interests: string[]
          is_demo: boolean
          is_seller: boolean
          last_login_date: string | null
          late_shipment_count: number
          live_verified: boolean
          longest_streak: number
          notify_quiet_end: number | null
          notify_quiet_start: number | null
          onboarding_completed: boolean
          onboarding_reasons: string[]
          original_username_assigned_at: string | null
          payout_hold: boolean
          phone: string | null
          phone_verified: boolean
          phone_verified_at: string | null
          preferred_currency: string | null
          preferred_language: string
          profile_cover_position: number
          profile_layout: string
          public_id: string | null
          pwe_enabled: boolean
          pwe_max_order_value: number
          pwe_price_usd: number
          pwe_stamp_price_usd: number
          report_count: number
          risk_flag: boolean
          seller_agreement_accepted_at: string | null
          seller_agreement_review_required: boolean
          seller_agreement_version: string | null
          seller_status: string
          selling_restricted_until: string | null
          shipping_cap: number | null
          shop_name: string | null
          shop_name_changes: number
          show_followers_list: boolean
          show_following_list: boolean
          social_links: NonNullable<Json>
          store_logo_url: string | null
          streaming_badge: string
          stripe_account_id: string | null
          stripe_charges_enabled: boolean
          stripe_onboarding_status: string
          stripe_payouts_enabled: boolean
          timezone: string | null
          tos_accepted: boolean
          tos_accepted_at: string | null
          total_stream_minutes: number
          unpaid_strikes: number
          username: string
          verification_history: NonNullable<Json>
          verification_reason: string | null
          verification_requested_at: string | null
          verification_status: string
          verified_at: string | null
          visibility_penalty_until: string | null
        }
        ComputedFields: never
        Insert: {
          a11y_settings?: NonNullable<Json>
          accent_color?: string | null
          address_city?: string | null
          address_country?: string | null
          address_line1?: string | null
          address_state?: string | null
          address_zip?: string | null
          age_verified?: boolean
          age_verified_at?: string | null
          agreements_completed_at?: string | null
          agreements_review_required?: boolean
          agreements_version?: string
          allow_signature_waiver?: boolean
          avatar_url?: string | null
          avg_response_minutes?: number | null
          balance_cents?: number
          banner_url?: string | null
          bid_restricted_reason?: string | null
          bid_restricted_until?: string | null
          bio?: string | null
          buyer_verified?: boolean
          collector_goals?: string[]
          created_at?: string
          creator_tier?: string
          current_streak?: number
          featured_listing_ids?: string[]
          full_name?: string | null
          guidelines_accepted?: boolean
          guidelines_accepted_at?: string | null
          id: string
          id_document_url?: string | null
          id_status?: string
          interests?: string[]
          is_demo?: boolean
          is_seller?: boolean
          last_login_date?: string | null
          late_shipment_count?: number
          live_verified?: boolean
          longest_streak?: number
          notify_quiet_end?: number | null
          notify_quiet_start?: number | null
          onboarding_completed?: boolean
          onboarding_reasons?: string[]
          original_username_assigned_at?: string | null
          payout_hold?: boolean
          phone?: string | null
          phone_verified?: boolean
          phone_verified_at?: string | null
          preferred_currency?: string | null
          preferred_language?: string
          profile_cover_position?: number
          profile_layout?: string
          public_id?: string | null
          pwe_enabled?: boolean
          pwe_max_order_value?: number
          pwe_price_usd?: number
          pwe_stamp_price_usd?: number
          report_count?: number
          risk_flag?: boolean
          seller_agreement_accepted_at?: string | null
          seller_agreement_review_required?: boolean
          seller_agreement_version?: string | null
          seller_status?: string
          selling_restricted_until?: string | null
          shipping_cap?: number | null
          shop_name?: string | null
          shop_name_changes?: number
          show_followers_list?: boolean
          show_following_list?: boolean
          social_links?: NonNullable<Json>
          store_logo_url?: string | null
          streaming_badge?: string
          stripe_account_id?: string | null
          stripe_charges_enabled?: boolean
          stripe_onboarding_status?: string
          stripe_payouts_enabled?: boolean
          timezone?: string | null
          tos_accepted?: boolean
          tos_accepted_at?: string | null
          total_stream_minutes?: number
          unpaid_strikes?: number
          username: string
          verification_history?: NonNullable<Json>
          verification_reason?: string | null
          verification_requested_at?: string | null
          verification_status?: string
          verified_at?: string | null
          visibility_penalty_until?: string | null
        }
        Update: {
          a11y_settings?: NonNullable<Json>
          accent_color?: string | null
          address_city?: string | null
          address_country?: string | null
          address_line1?: string | null
          address_state?: string | null
          address_zip?: string | null
          age_verified?: boolean
          age_verified_at?: string | null
          agreements_completed_at?: string | null
          agreements_review_required?: boolean
          agreements_version?: string
          allow_signature_waiver?: boolean
          avatar_url?: string | null
          avg_response_minutes?: number | null
          balance_cents?: number
          banner_url?: string | null
          bid_restricted_reason?: string | null
          bid_restricted_until?: string | null
          bio?: string | null
          buyer_verified?: boolean
          collector_goals?: string[]
          created_at?: string
          creator_tier?: string
          current_streak?: number
          featured_listing_ids?: string[]
          full_name?: string | null
          guidelines_accepted?: boolean
          guidelines_accepted_at?: string | null
          id?: string
          id_document_url?: string | null
          id_status?: string
          interests?: string[]
          is_demo?: boolean
          is_seller?: boolean
          last_login_date?: string | null
          late_shipment_count?: number
          live_verified?: boolean
          longest_streak?: number
          notify_quiet_end?: number | null
          notify_quiet_start?: number | null
          onboarding_completed?: boolean
          onboarding_reasons?: string[]
          original_username_assigned_at?: string | null
          payout_hold?: boolean
          phone?: string | null
          phone_verified?: boolean
          phone_verified_at?: string | null
          preferred_currency?: string | null
          preferred_language?: string
          profile_cover_position?: number
          profile_layout?: string
          public_id?: string | null
          pwe_enabled?: boolean
          pwe_max_order_value?: number
          pwe_price_usd?: number
          pwe_stamp_price_usd?: number
          report_count?: number
          risk_flag?: boolean
          seller_agreement_accepted_at?: string | null
          seller_agreement_review_required?: boolean
          seller_agreement_version?: string | null
          seller_status?: string
          selling_restricted_until?: string | null
          shipping_cap?: number | null
          shop_name?: string | null
          shop_name_changes?: number
          show_followers_list?: boolean
          show_following_list?: boolean
          social_links?: NonNullable<Json>
          store_logo_url?: string | null
          streaming_badge?: string
          stripe_account_id?: string | null
          stripe_charges_enabled?: boolean
          stripe_onboarding_status?: string
          stripe_payouts_enabled?: boolean
          timezone?: string | null
          tos_accepted?: boolean
          tos_accepted_at?: string | null
          total_stream_minutes?: number
          unpaid_strikes?: number
          username?: string
          verification_history?: NonNullable<Json>
          verification_reason?: string | null
          verification_requested_at?: string | null
          verification_status?: string
          verified_at?: string | null
          visibility_penalty_until?: string | null
        }
        Relationships: []
      }
      promotion_enrollment_events: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          details: NonNullable<Json>
          enrollment_id: string | null
          id: string
          note: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          enrollment_id?: string | null
          id?: string
          note?: string | null
          user_id?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          enrollment_id?: string | null
          id?: string
          note?: string | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "promotion_enrollment_events_enrollment_id_fkey"
            columns: ["enrollment_id"]
            isOneToOne: false
            referencedRelation: "promotion_enrollments"
            referencedColumns: ["id"]
          },
        ]
      }
      promotion_enrollments: {
        Row: {
          activated_at: string | null
          activated_by: string | null
          cap_cents: number
          created_at: string
          created_by: string | null
          expires_at: string | null
          first_sale_at: string | null
          first_sale_order_id: string | null
          id: string
          identity_keys: string[]
          linked_user_ids: string[]
          min_sales: number
          note: string | null
          program: string
          rate_bps: number
          reserved_cents: number
          status: string
          updated_at: string
          used_cents: number
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          activated_at?: string | null
          activated_by?: string | null
          cap_cents?: number
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          first_sale_at?: string | null
          first_sale_order_id?: string | null
          id?: string
          identity_keys?: string[]
          linked_user_ids?: string[]
          min_sales?: number
          note?: string | null
          program?: string
          rate_bps?: number
          reserved_cents?: number
          status?: string
          updated_at?: string
          used_cents?: number
          user_id?: string | null
        }
        Update: {
          activated_at?: string | null
          activated_by?: string | null
          cap_cents?: number
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          first_sale_at?: string | null
          first_sale_order_id?: string | null
          id?: string
          identity_keys?: string[]
          linked_user_ids?: string[]
          min_sales?: number
          note?: string | null
          program?: string
          rate_bps?: number
          reserved_cents?: number
          status?: string
          updated_at?: string
          used_cents?: number
          user_id?: string | null
        }
        Relationships: []
      }
      promotion_order_usage: {
        Row: {
          commission_cents: number
          created_at: string
          enrollment_id: string
          finalized_at: string | null
          order_id: string
          promo_cents: number
          reason: string | null
          returned_cents: number
          sale_cents: number
          seller_id: string
          standard_commission_cents: number
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          commission_cents: number
          created_at?: string
          enrollment_id: string
          finalized_at?: string | null
          order_id: string
          promo_cents: number
          reason?: string | null
          returned_cents?: number
          sale_cents: number
          seller_id: string
          standard_commission_cents: number
          status?: string
          updated_at?: string
        }
        Update: {
          commission_cents?: number
          created_at?: string
          enrollment_id?: string
          finalized_at?: string | null
          order_id?: string
          promo_cents?: number
          reason?: string | null
          returned_cents?: number
          sale_cents?: number
          seller_id?: string
          standard_commission_cents?: number
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "promotion_order_usage_enrollment_id_fkey"
            columns: ["enrollment_id"]
            isOneToOne: false
            referencedRelation: "promotion_enrollments"
            referencedColumns: ["id"]
          },
        ]
      }
      protection_reserve_ledger: {
        Row: {
          accrued_cents: number
          allocation_bps: number | null
          category: string | null
          created_at: string
          created_by: string | null
          entry_kind: string
          funded_cents: number
          id: string
          note: string | null
          order_id: string | null
          reference: string | null
          source_revenue_id: string | null
        }
        ComputedFields: never
        Insert: {
          accrued_cents?: number
          allocation_bps?: number | null
          category?: string | null
          created_at?: string
          created_by?: string | null
          entry_kind: string
          funded_cents?: number
          id?: string
          note?: string | null
          order_id?: string | null
          reference?: string | null
          source_revenue_id?: string | null
        }
        Update: {
          accrued_cents?: number
          allocation_bps?: number | null
          category?: string | null
          created_at?: string
          created_by?: string | null
          entry_kind?: string
          funded_cents?: number
          id?: string
          note?: string | null
          order_id?: string | null
          reference?: string | null
          source_revenue_id?: string | null
        }
        Relationships: []
      }
      protection_reserve_settings: {
        Row: {
          active_from: string | null
          allocation_bps: number
          id: boolean
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          active_from?: string | null
          allocation_bps?: number
          id?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          active_from?: string | null
          allocation_bps?: number
          id?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      protection_reserve_settings_history: {
        Row: {
          changed_at: string
          changed_by: string
          id: string
          new_active_from: string | null
          new_bps: number | null
          old_active_from: string | null
          old_bps: number | null
          reason: string
        }
        ComputedFields: never
        Insert: {
          changed_at?: string
          changed_by: string
          id?: string
          new_active_from?: string | null
          new_bps?: number | null
          old_active_from?: string | null
          old_bps?: number | null
          reason: string
        }
        Update: {
          changed_at?: string
          changed_by?: string
          id?: string
          new_active_from?: string | null
          new_bps?: number | null
          old_active_from?: string | null
          old_bps?: number | null
          reason?: string
        }
        Relationships: []
      }
      push_subscriptions: {
        Row: {
          auth_key: string
          created_at: string
          endpoint: string
          failure_count: number
          id: string
          last_attempt_at: string | null
          last_error: string | null
          last_status: string | null
          last_success_at: string | null
          p256dh: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auth_key: string
          created_at?: string
          endpoint: string
          failure_count?: number
          id?: string
          last_attempt_at?: string | null
          last_error?: string | null
          last_status?: string | null
          last_success_at?: string | null
          p256dh: string
          user_id: string
        }
        Update: {
          auth_key?: string
          created_at?: string
          endpoint?: string
          failure_count?: number
          id?: string
          last_attempt_at?: string | null
          last_error?: string | null
          last_status?: string | null
          last_success_at?: string | null
          p256dh?: string
          user_id?: string
        }
        Relationships: []
      }
      queue_offers: {
        Row: {
          accepted_at: string | null
          amount: number
          auth_amount_cents: number | null
          buyer_id: string
          buyer_username: string | null
          cancel_reason: string | null
          cancelled_at: string | null
          captured_at: string | null
          counter_amount: number | null
          created_at: string
          environment: string
          expires_at: string
          id: string
          last_action_at: string
          last_action_by: string
          order_id: string | null
          payment_intent_id: string | null
          payment_status: string
          queue_item_id: string
          status: string
          stripe_customer_id: string | null
          stripe_payment_method_id: string | null
          turn: string
          updated_at: string
          voided_at: string | null
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          amount: number
          auth_amount_cents?: number | null
          buyer_id: string
          buyer_username?: string | null
          cancel_reason?: string | null
          cancelled_at?: string | null
          captured_at?: string | null
          counter_amount?: number | null
          created_at?: string
          environment?: string
          expires_at?: string
          id?: string
          last_action_at?: string
          last_action_by?: string
          order_id?: string | null
          payment_intent_id?: string | null
          payment_status?: string
          queue_item_id: string
          status?: string
          stripe_customer_id?: string | null
          stripe_payment_method_id?: string | null
          turn?: string
          updated_at?: string
          voided_at?: string | null
        }
        Update: {
          accepted_at?: string | null
          amount?: number
          auth_amount_cents?: number | null
          buyer_id?: string
          buyer_username?: string | null
          cancel_reason?: string | null
          cancelled_at?: string | null
          captured_at?: string | null
          counter_amount?: number | null
          created_at?: string
          environment?: string
          expires_at?: string
          id?: string
          last_action_at?: string
          last_action_by?: string
          order_id?: string | null
          payment_intent_id?: string | null
          payment_status?: string
          queue_item_id?: string
          status?: string
          stripe_customer_id?: string | null
          stripe_payment_method_id?: string | null
          turn?: string
          updated_at?: string
          voided_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "queue_offers_queue_item_id_fkey"
            columns: ["queue_item_id"]
            isOneToOne: false
            referencedRelation: "auction_queue"
            referencedColumns: ["id"]
          },
        ]
      }
      receipts: {
        Row: {
          amount: number
          buyer_id: string
          created_at: string
          id: string
          item_image_url: string | null
          item_name: string
          listing_id: string | null
          seller_id: string
          stream_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          buyer_id: string
          created_at?: string
          id?: string
          item_image_url?: string | null
          item_name: string
          listing_id?: string | null
          seller_id: string
          stream_id?: string | null
        }
        Update: {
          amount?: number
          buyer_id?: string
          created_at?: string
          id?: string
          item_image_url?: string | null
          item_name?: string
          listing_id?: string | null
          seller_id?: string
          stream_id?: string | null
        }
        Relationships: []
      }
      refund_manual_repayments: {
        Row: {
          amount_cents: number
          case_key: string
          confirmed_at: string | null
          confirmed_by: string | null
          environment: string
          method: string
          note: string | null
          order_id: string
          recorded_at: string
          recorded_by: string
          reference: string
          sent_on: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          case_key: string
          confirmed_at?: string | null
          confirmed_by?: string | null
          environment: string
          method: string
          note?: string | null
          order_id: string
          recorded_at?: string
          recorded_by: string
          reference: string
          sent_on: string
        }
        Update: {
          amount_cents?: number
          case_key?: string
          confirmed_at?: string | null
          confirmed_by?: string | null
          environment?: string
          method?: string
          note?: string | null
          order_id?: string
          recorded_at?: string
          recorded_by?: string
          reference?: string
          sent_on?: string
        }
        Relationships: [
          {
            foreignKeyName: "refund_manual_repayments_case_key_fkey"
            columns: ["case_key"]
            isOneToOne: true
            referencedRelation: "refund_recovery_cases"
            referencedColumns: ["case_key"]
          },
        ]
      }
      refund_recovery_alerts: {
        Row: {
          acknowledged_at: string | null
          acknowledged_by: string | null
          alert_key: string
          case_key: string
          created_at: string
          detail: string
          environment: string
          kind: string
        }
        ComputedFields: never
        Insert: {
          acknowledged_at?: string | null
          acknowledged_by?: string | null
          alert_key: string
          case_key: string
          created_at?: string
          detail: string
          environment: string
          kind: string
        }
        Update: {
          acknowledged_at?: string | null
          acknowledged_by?: string | null
          alert_key?: string
          case_key?: string
          created_at?: string
          detail?: string
          environment?: string
          kind?: string
        }
        Relationships: [
          {
            foreignKeyName: "refund_recovery_alerts_case_key_fkey"
            columns: ["case_key"]
            isOneToOne: false
            referencedRelation: "refund_recovery_cases"
            referencedColumns: ["case_key"]
          },
        ]
      }
      refund_recovery_cases: {
        Row: {
          case_key: string
          created_at: string
          environment: string
          events: NonNullable<Json>
          keep_review: boolean
          last_checked_at: string | null
          manual_refund_required: boolean
          needs_admin_review: boolean
          next_check_at: string | null
          order_id: string
          recheck_count: number
          refund_attempts: number
          refund_cents: number
          reversed_cents: number
          review_reason: string | null
          seller_debt_cents: number
          seller_id: string
          seller_negative_balance_cents: number
          status: string
          stripe_refund_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          case_key: string
          created_at?: string
          environment: string
          events?: NonNullable<Json>
          keep_review?: boolean
          last_checked_at?: string | null
          manual_refund_required?: boolean
          needs_admin_review?: boolean
          next_check_at?: string | null
          order_id: string
          recheck_count?: number
          refund_attempts?: number
          refund_cents: number
          reversed_cents?: number
          review_reason?: string | null
          seller_debt_cents?: number
          seller_id: string
          seller_negative_balance_cents?: number
          status: string
          stripe_refund_id?: string | null
          updated_at?: string
        }
        Update: {
          case_key?: string
          created_at?: string
          environment?: string
          events?: NonNullable<Json>
          keep_review?: boolean
          last_checked_at?: string | null
          manual_refund_required?: boolean
          needs_admin_review?: boolean
          next_check_at?: string | null
          order_id?: string
          recheck_count?: number
          refund_attempts?: number
          refund_cents?: number
          reversed_cents?: number
          review_reason?: string | null
          seller_debt_cents?: number
          seller_id?: string
          seller_negative_balance_cents?: number
          status?: string
          stripe_refund_id?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      refund_recovery_holds: {
        Row: {
          case_key: string
          environment: string
          opened_at: string
          order_id: string
          owed_cents: number
          peak_owed_cents: number
          recovered_at: string | null
          seller_id: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          case_key: string
          environment: string
          opened_at?: string
          order_id: string
          owed_cents: number
          peak_owed_cents: number
          recovered_at?: string | null
          seller_id: string
          status: string
          updated_at?: string
        }
        Update: {
          case_key?: string
          environment?: string
          opened_at?: string
          order_id?: string
          owed_cents?: number
          peak_owed_cents?: number
          recovered_at?: string | null
          seller_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "refund_recovery_holds_case_key_fkey"
            columns: ["case_key"]
            isOneToOne: true
            referencedRelation: "refund_recovery_cases"
            referencedColumns: ["case_key"]
          },
        ]
      }
      restriction_appeals: {
        Row: {
          created_at: string
          decided_at: string | null
          decision_note: string | null
          id: string
          message: string
          restriction_kind: string
          restriction_ref: string | null
          reviewer_id: string | null
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          decided_at?: string | null
          decision_note?: string | null
          id?: string
          message: string
          restriction_kind: string
          restriction_ref?: string | null
          reviewer_id?: string | null
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          decided_at?: string | null
          decision_note?: string | null
          id?: string
          message?: string
          restriction_kind?: string
          restriction_ref?: string | null
          reviewer_id?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      review_reports: {
        Row: {
          created_at: string
          details: string | null
          id: string
          reason: string
          reporter_id: string
          resolved_at: string | null
          resolved_by: string | null
          review_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          details?: string | null
          id?: string
          reason: string
          reporter_id: string
          resolved_at?: string | null
          resolved_by?: string | null
          review_id: string
          status?: string
        }
        Update: {
          created_at?: string
          details?: string | null
          id?: string
          reason?: string
          reporter_id?: string
          resolved_at?: string | null
          resolved_by?: string | null
          review_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "review_reports_review_id_fkey"
            columns: ["review_id"]
            isOneToOne: false
            referencedRelation: "seller_reviews"
            referencedColumns: ["id"]
          },
        ]
      }
      review_responses: {
        Row: {
          author_id: string
          author_role: string
          body: string
          created_at: string
          id: string
          review_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          author_id: string
          author_role: string
          body: string
          created_at?: string
          id?: string
          review_id: string
          updated_at?: string
        }
        Update: {
          author_id?: string
          author_role?: string
          body?: string
          created_at?: string
          id?: string
          review_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "review_responses_review_id_fkey"
            columns: ["review_id"]
            isOneToOne: false
            referencedRelation: "seller_reviews"
            referencedColumns: ["id"]
          },
        ]
      }
      reward_claims: {
        Row: {
          claimed_at: string | null
          context_key: string
          context_label: string | null
          created_at: string
          expires_at: string | null
          id: string
          progress: number
          reward_def_id: string
          status: string
          target: number
          unlocked_at: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          claimed_at?: string | null
          context_key?: string
          context_label?: string | null
          created_at?: string
          expires_at?: string | null
          id?: string
          progress?: number
          reward_def_id: string
          status?: string
          target?: number
          unlocked_at?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          claimed_at?: string | null
          context_key?: string
          context_label?: string | null
          created_at?: string
          expires_at?: string | null
          id?: string
          progress?: number
          reward_def_id?: string
          status?: string
          target?: number
          unlocked_at?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "reward_claims_reward_def_id_fkey"
            columns: ["reward_def_id"]
            isOneToOne: false
            referencedRelation: "reward_definitions"
            referencedColumns: ["id"]
          },
        ]
      }
      reward_definitions: {
        Row: {
          badge_slug: string | null
          created_at: string
          credits: number
          description: string
          frame_slug: string | null
          icon: string
          id: string
          is_active: boolean
          slug: string
          sort_order: number
          threshold: number | null
          title: string
          title_slug: string | null
          trigger_key: string | null
          type: string
          updated_at: string
          xp: number
        }
        ComputedFields: never
        Insert: {
          badge_slug?: string | null
          created_at?: string
          credits?: number
          description?: string
          frame_slug?: string | null
          icon?: string
          id?: string
          is_active?: boolean
          slug: string
          sort_order?: number
          threshold?: number | null
          title: string
          title_slug?: string | null
          trigger_key?: string | null
          type?: string
          updated_at?: string
          xp?: number
        }
        Update: {
          badge_slug?: string | null
          created_at?: string
          credits?: number
          description?: string
          frame_slug?: string | null
          icon?: string
          id?: string
          is_active?: boolean
          slug?: string
          sort_order?: number
          threshold?: number | null
          title?: string
          title_slug?: string | null
          trigger_key?: string | null
          type?: string
          updated_at?: string
          xp?: number
        }
        Relationships: []
      }
      saved_listing_alerts: {
        Row: {
          kind: string
          last_price: number | null
          listing_id: string
          sent_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          kind: string
          last_price?: number | null
          listing_id: string
          sent_at?: string
          user_id: string
        }
        Update: {
          kind?: string
          last_price?: number | null
          listing_id?: string
          sent_at?: string
          user_id?: string
        }
        Relationships: []
      }
      saved_searches: {
        Row: {
          alerts_enabled: boolean
          created_at: string
          department: string
          id: string
          last_alerted_at: string | null
          max_price: number | null
          query: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          alerts_enabled?: boolean
          created_at?: string
          department?: string
          id?: string
          last_alerted_at?: string | null
          max_price?: number | null
          query?: string
          user_id: string
        }
        Update: {
          alerts_enabled?: boolean
          created_at?: string
          department?: string
          id?: string
          last_alerted_at?: string | null
          max_price?: number | null
          query?: string
          user_id?: string
        }
        Relationships: []
      }
      scan_history: {
        Row: {
          alternatives: Json | null
          created_at: string
          duplicate_of: string | null
          id: string
          image_url: string | null
          overall_confidence: number | null
          picked_card_id: string | null
          raw: Json | null
          source: string | null
          top_name: string | null
          top_number: string | null
          top_rarity: string | null
          top_set: string | null
          top_value: number | null
          top_variant: string | null
          user_id: string
          was_corrected: boolean | null
        }
        ComputedFields: never
        Insert: {
          alternatives?: Json | null
          created_at?: string
          duplicate_of?: string | null
          id?: string
          image_url?: string | null
          overall_confidence?: number | null
          picked_card_id?: string | null
          raw?: Json | null
          source?: string | null
          top_name?: string | null
          top_number?: string | null
          top_rarity?: string | null
          top_set?: string | null
          top_value?: number | null
          top_variant?: string | null
          user_id: string
          was_corrected?: boolean | null
        }
        Update: {
          alternatives?: Json | null
          created_at?: string
          duplicate_of?: string | null
          id?: string
          image_url?: string | null
          overall_confidence?: number | null
          picked_card_id?: string | null
          raw?: Json | null
          source?: string | null
          top_name?: string | null
          top_number?: string | null
          top_rarity?: string | null
          top_set?: string | null
          top_value?: number | null
          top_variant?: string | null
          user_id?: string
          was_corrected?: boolean | null
        }
        Relationships: [
          {
            foreignKeyName: "scan_history_duplicate_of_fkey"
            columns: ["duplicate_of"]
            isOneToOne: false
            referencedRelation: "scan_history"
            referencedColumns: ["id"]
          },
        ]
      }
      scheduled_job_runs: {
        Row: {
          duration_ms: number | null
          finished_at: string | null
          http_status: number | null
          id: number
          job: string
          ok: boolean | null
          overlapped: boolean
          started_at: string
          summary: string
        }
        ComputedFields: never
        Insert: {
          duration_ms?: number | null
          finished_at?: string | null
          http_status?: number | null
          id?: never
          job: string
          ok?: boolean | null
          overlapped?: boolean
          started_at: string
          summary?: string
        }
        Update: {
          duration_ms?: number | null
          finished_at?: string | null
          http_status?: number | null
          id?: never
          job?: string
          ok?: boolean | null
          overlapped?: boolean
          started_at?: string
          summary?: string
        }
        Relationships: []
      }
      scheduled_shows: {
        Row: {
          banner_url: string | null
          categories: string[]
          category: string | null
          created_at: string
          description: string | null
          id: string
          scheduled_for: string
          seller_id: string
          seller_username: string
          stream_id: string | null
          thumbnail_url: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          banner_url?: string | null
          categories?: string[]
          category?: string | null
          created_at?: string
          description?: string | null
          id?: string
          scheduled_for: string
          seller_id: string
          seller_username: string
          stream_id?: string | null
          thumbnail_url?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          banner_url?: string | null
          categories?: string[]
          category?: string | null
          created_at?: string
          description?: string | null
          id?: string
          scheduled_for?: string
          seller_id?: string
          seller_username?: string
          stream_id?: string | null
          thumbnail_url?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "scheduled_shows_stream_id_fkey"
            columns: ["stream_id"]
            isOneToOne: false
            referencedRelation: "live_streams"
            referencedColumns: ["id"]
          },
        ]
      }
      security_events: {
        Row: {
          created_at: string
          details: NonNullable<Json>
          event: string
          id: string
          resolution_note: string | null
          resolved_at: string | null
          resolved_by: string | null
          risk_level: string
          status: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          details?: NonNullable<Json>
          event: string
          id?: string
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          risk_level?: string
          status?: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          details?: NonNullable<Json>
          event?: string
          id?: string
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          risk_level?: string
          status?: string
          user_id?: string | null
        }
        Relationships: []
      }
      security_request_limits: {
        Row: {
          attempts: number
          key_hash: string
          window_started_at: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          key_hash: string
          window_started_at?: string
        }
        Update: {
          attempts?: number
          key_hash?: string
          window_started_at?: string
        }
        Relationships: []
      }
      seller_badge_audit: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          id: string
          metrics: Json | null
          note: string | null
          seller_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          id?: string
          metrics?: Json | null
          note?: string | null
          seller_id: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          id?: string
          metrics?: Json | null
          note?: string | null
          seller_id?: string
        }
        Relationships: []
      }
      seller_badge_status: {
        Row: {
          admin_note: string | null
          admin_state: string
          evaluated_at: string
          metrics: NonNullable<Json>
          seller_id: string
          trusted_active: boolean
          trusted_eligible: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          admin_note?: string | null
          admin_state?: string
          evaluated_at?: string
          metrics?: NonNullable<Json>
          seller_id: string
          trusted_active?: boolean
          trusted_eligible?: boolean
          updated_at?: string
        }
        Update: {
          admin_note?: string | null
          admin_state?: string
          evaluated_at?: string
          metrics?: NonNullable<Json>
          seller_id?: string
          trusted_active?: boolean
          trusted_eligible?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      seller_commission_adjustments: {
        Row: {
          adjustment_type: string
          admin_user_id: string | null
          amount_cents: number
          created_at: string
          id: string
          order_id: string | null
          reason: string
          review_id: string | null
          seller_id: string
        }
        ComputedFields: never
        Insert: {
          adjustment_type: string
          admin_user_id?: string | null
          amount_cents: number
          created_at?: string
          id?: string
          order_id?: string | null
          reason: string
          review_id?: string | null
          seller_id: string
        }
        Update: {
          adjustment_type?: string
          admin_user_id?: string | null
          amount_cents?: number
          created_at?: string
          id?: string
          order_id?: string | null
          reason?: string
          review_id?: string | null
          seller_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "seller_commission_adjustments_review_id_fkey"
            columns: ["review_id"]
            isOneToOne: false
            referencedRelation: "seller_weekly_vip_reviews"
            referencedColumns: ["id"]
          },
        ]
      }
      seller_commission_allocations: {
        Row: {
          commission_cents: number
          created_at: string
          order_id: string
          prior_sales_cents: number
          sale_cents: number
          seller_id: string
          status: string
          updated_at: string
          week_start: string
        }
        ComputedFields: never
        Insert: {
          commission_cents: number
          created_at?: string
          order_id: string
          prior_sales_cents: number
          sale_cents: number
          seller_id: string
          status?: string
          updated_at?: string
          week_start: string
        }
        Update: {
          commission_cents?: number
          created_at?: string
          order_id?: string
          prior_sales_cents?: number
          sale_cents?: number
          seller_id?: string
          status?: string
          updated_at?: string
          week_start?: string
        }
        Relationships: []
      }
      seller_credit_fund_events: {
        Row: {
          adjustment_id: string
          amount_cents: number | null
          created_at: string
          details: NonNullable<Json>
          event: string
          fund_id: string | null
          id: string
          seller_id: string
        }
        ComputedFields: never
        Insert: {
          adjustment_id: string
          amount_cents?: number | null
          created_at?: string
          details?: NonNullable<Json>
          event: string
          fund_id?: string | null
          id?: string
          seller_id: string
        }
        Update: {
          adjustment_id?: string
          amount_cents?: number | null
          created_at?: string
          details?: NonNullable<Json>
          event?: string
          fund_id?: string | null
          id?: string
          seller_id?: string
        }
        Relationships: []
      }
      seller_credit_funds: {
        Row: {
          adjustment_id: string
          amount_cents: number
          attempts: number
          environment: string
          funded_at: string | null
          id: string
          idempotency_key: string
          last_error: string | null
          paid_out_cents: number
          provider_account_id: string
          reversed_cents: number
          review_id: string | null
          seller_id: string
          started_at: string
          state: string
          transfer_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          adjustment_id: string
          amount_cents: number
          attempts?: number
          environment: string
          funded_at?: string | null
          id?: string
          idempotency_key: string
          last_error?: string | null
          paid_out_cents?: number
          provider_account_id: string
          reversed_cents?: number
          review_id?: string | null
          seller_id: string
          started_at?: string
          state?: string
          transfer_id?: string | null
          updated_at?: string
        }
        Update: {
          adjustment_id?: string
          amount_cents?: number
          attempts?: number
          environment?: string
          funded_at?: string | null
          id?: string
          idempotency_key?: string
          last_error?: string | null
          paid_out_cents?: number
          provider_account_id?: string
          reversed_cents?: number
          review_id?: string | null
          seller_id?: string
          started_at?: string
          state?: string
          transfer_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "seller_credit_funds_adjustment_id_fkey"
            columns: ["adjustment_id"]
            isOneToOne: true
            referencedRelation: "seller_commission_adjustments"
            referencedColumns: ["id"]
          },
        ]
      }
      seller_custom_rates: {
        Row: {
          created_at: string
          created_by: string
          ends_at: string | null
          id: string
          rate_bps: number
          reason: string
          request_id: string
          revoke_reason: string | null
          revoked_at: string | null
          revoked_by: string | null
          seller_id: string
          starts_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          ends_at?: string | null
          id?: string
          rate_bps: number
          reason: string
          request_id: string
          revoke_reason?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          seller_id: string
          starts_at: string
        }
        Update: {
          created_at?: string
          created_by?: string
          ends_at?: string | null
          id?: string
          rate_bps?: number
          reason?: string
          request_id?: string
          revoke_reason?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          seller_id?: string
          starts_at?: string
        }
        Relationships: []
      }
      seller_debt_recoveries: {
        Row: {
          amount_cents: number
          created_at: string
          debt_id: string
          id: number
          idempotency_key: string
          seller_id: string
          source_order_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          created_at?: string
          debt_id: string
          id?: never
          idempotency_key: string
          seller_id: string
          source_order_id?: string | null
        }
        Update: {
          amount_cents?: number
          created_at?: string
          debt_id?: string
          id?: never
          idempotency_key?: string
          seller_id?: string
          source_order_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "seller_debt_recoveries_debt_id_fkey"
            columns: ["debt_id"]
            isOneToOne: false
            referencedRelation: "seller_debts"
            referencedColumns: ["id"]
          },
        ]
      }
      seller_debts: {
        Row: {
          amount_cents: number
          created_at: string
          id: string
          idempotency_key: string
          kind: string
          note: string | null
          order_id: string | null
          penalty_id: string | null
          recovered_cents: number
          seller_id: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          created_at?: string
          id?: string
          idempotency_key: string
          kind: string
          note?: string | null
          order_id?: string | null
          penalty_id?: string | null
          recovered_cents?: number
          seller_id: string
        }
        Update: {
          amount_cents?: number
          created_at?: string
          id?: string
          idempotency_key?: string
          kind?: string
          note?: string | null
          order_id?: string | null
          penalty_id?: string | null
          recovered_cents?: number
          seller_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "seller_debts_penalty_id_fkey"
            columns: ["penalty_id"]
            isOneToOne: false
            referencedRelation: "pickup_penalties"
            referencedColumns: ["id"]
          },
        ]
      }
      seller_fee_allocations: {
        Row: {
          created_at: string
          fee_cents: number
          order_id: string
          rate_bps: number
          rate_source: string
          rated_at: string
          sale_cents: number
          seller_id: string
          tier: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          fee_cents: number
          order_id: string
          rate_bps: number
          rate_source: string
          rated_at: string
          sale_cents: number
          seller_id: string
          tier: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          fee_cents?: number
          order_id?: string
          rate_bps?: number
          rate_source?: string
          rated_at?: string
          sale_cents?: number
          seller_id?: string
          tier?: string
          updated_at?: string
        }
        Relationships: []
      }
      seller_payout_control: {
        Row: {
          account_type: string | null
          controlled_since: string | null
          country: string | null
          dashboard: string | null
          delay_days: number | null
          destination_changed_at: string | null
          destination_ref: string | null
          environment: string
          observed_at: string
          owner_matches: boolean
          payouts_enabled: boolean
          provider_account_id: string
          provider_available_cents: number | null
          provider_pending_cents: number | null
          reasons: string[]
          schedule_interval: string | null
          seller_id: string | null
          source: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          account_type?: string | null
          controlled_since?: string | null
          country?: string | null
          dashboard?: string | null
          delay_days?: number | null
          destination_changed_at?: string | null
          destination_ref?: string | null
          environment: string
          observed_at?: string
          owner_matches?: boolean
          payouts_enabled?: boolean
          provider_account_id: string
          provider_available_cents?: number | null
          provider_pending_cents?: number | null
          reasons?: string[]
          schedule_interval?: string | null
          seller_id?: string | null
          source?: string | null
          status: string
        }
        Update: {
          account_type?: string | null
          controlled_since?: string | null
          country?: string | null
          dashboard?: string | null
          delay_days?: number | null
          destination_changed_at?: string | null
          destination_ref?: string | null
          environment?: string
          observed_at?: string
          owner_matches?: boolean
          payouts_enabled?: boolean
          provider_account_id?: string
          provider_available_cents?: number | null
          provider_pending_cents?: number | null
          reasons?: string[]
          schedule_interval?: string | null
          seller_id?: string | null
          source?: string | null
          status?: string
        }
        Relationships: []
      }
      seller_payout_control_events: {
        Row: {
          alert: boolean
          created_at: string
          details: NonNullable<Json>
          environment: string
          event: string
          id: number
          provider_account_id: string
          provider_payout_id: string | null
          seller_id: string | null
        }
        ComputedFields: never
        Insert: {
          alert?: boolean
          created_at?: string
          details?: NonNullable<Json>
          environment: string
          event: string
          id?: number
          provider_account_id: string
          provider_payout_id?: string | null
          seller_id?: string | null
        }
        Update: {
          alert?: boolean
          created_at?: string
          details?: NonNullable<Json>
          environment?: string
          event?: string
          id?: number
          provider_account_id?: string
          provider_payout_id?: string | null
          seller_id?: string | null
        }
        Relationships: []
      }
      seller_payout_relief_reviews: {
        Row: {
          created_at: string
          id: string
          incident_at: string
          incident_kind: string
          note: string
          order_id: string | null
          recorded_by: string
          restriction_id: string
          seller_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          incident_at: string
          incident_kind: string
          note: string
          order_id?: string | null
          recorded_by: string
          restriction_id: string
          seller_id: string
        }
        Update: {
          created_at?: string
          id?: string
          incident_at?: string
          incident_kind?: string
          note?: string
          order_id?: string | null
          recorded_by?: string
          restriction_id?: string
          seller_id?: string
        }
        Relationships: []
      }
      seller_payout_restrictions: {
        Row: {
          end_note: string | null
          end_reason: string | null
          ended_at: string | null
          ended_by: string | null
          id: string
          metrics: NonNullable<Json>
          pct: number
          reasons: string[]
          relief_until: string | null
          seller_id: string
          started_at: string
        }
        ComputedFields: never
        Insert: {
          end_note?: string | null
          end_reason?: string | null
          ended_at?: string | null
          ended_by?: string | null
          id?: string
          metrics: NonNullable<Json>
          pct: number
          reasons: string[]
          relief_until?: string | null
          seller_id: string
          started_at?: string
        }
        Update: {
          end_note?: string | null
          end_reason?: string | null
          ended_at?: string | null
          ended_by?: string | null
          id?: string
          metrics?: NonNullable<Json>
          pct?: number
          reasons?: string[]
          relief_until?: string | null
          seller_id?: string
          started_at?: string
        }
        Relationships: []
      }
      seller_postage_applications: {
        Row: {
          cents: number
          charge_id: string
          order_id: string
        }
        ComputedFields: never
        Insert: {
          cents: number
          charge_id: string
          order_id: string
        }
        Update: {
          cents?: number
          charge_id?: string
          order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "seller_postage_applications_charge_id_fkey"
            columns: ["charge_id"]
            isOneToOne: false
            referencedRelation: "seller_postage_charges"
            referencedColumns: ["id"]
          },
        ]
      }
      seller_postage_charges: {
        Row: {
          amount_cents: number
          applied_cents: number
          buyer_paid_cents: number
          created_at: string
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          dispute_note: string | null
          dispute_until: string
          disputed_at: string | null
          environment: string
          explanation: string
          id: string
          order_id: string
          original_cents: number
          postage_cents: number
          reason: string
          reference: string
          return_due_cents: number
          seller_discount_cents: number
          seller_id: string
          state: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          applied_cents?: number
          buyer_paid_cents: number
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          dispute_note?: string | null
          dispute_until: string
          disputed_at?: string | null
          environment: string
          explanation: string
          id?: string
          order_id: string
          original_cents: number
          postage_cents: number
          reason: string
          reference: string
          return_due_cents?: number
          seller_discount_cents?: number
          seller_id: string
          state?: string
        }
        Update: {
          amount_cents?: number
          applied_cents?: number
          buyer_paid_cents?: number
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          dispute_note?: string | null
          dispute_until?: string
          disputed_at?: string | null
          environment?: string
          explanation?: string
          id?: string
          order_id?: string
          original_cents?: number
          postage_cents?: number
          reason?: string
          reference?: string
          return_due_cents?: number
          seller_discount_cents?: number
          seller_id?: string
          state?: string
        }
        Relationships: []
      }
      seller_postage_events: {
        Row: {
          actor_id: string | null
          amount_cents: number
          charge_id: string
          created_at: string
          id: number
          kind: string
          note: string | null
          order_id: string
          reference: string
          seller_id: string
          source_order_id: string | null
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          amount_cents: number
          charge_id: string
          created_at?: string
          id?: never
          kind: string
          note?: string | null
          order_id: string
          reference: string
          seller_id: string
          source_order_id?: string | null
        }
        Update: {
          actor_id?: string | null
          amount_cents?: number
          charge_id?: string
          created_at?: string
          id?: never
          kind?: string
          note?: string | null
          order_id?: string
          reference?: string
          seller_id?: string
          source_order_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "seller_postage_events_charge_id_fkey"
            columns: ["charge_id"]
            isOneToOne: false
            referencedRelation: "seller_postage_charges"
            referencedColumns: ["id"]
          },
        ]
      }
      seller_postage_settings: {
        Row: {
          dispute_hours: number
          effective_from: string
          enabled: boolean
          environment: string
          id: boolean
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          dispute_hours?: number
          effective_from?: string
          enabled?: boolean
          environment?: string
          id?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          dispute_hours?: number
          effective_from?: string
          enabled?: boolean
          environment?: string
          id?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      seller_postage_settings_history: {
        Row: {
          changed_at: string
          changed_by: string
          dispute_hours: number
          enabled: boolean
          id: number
          reason: string
        }
        ComputedFields: never
        Insert: {
          changed_at?: string
          changed_by: string
          dispute_hours: number
          enabled: boolean
          id?: never
          reason: string
        }
        Update: {
          changed_at?: string
          changed_by?: string
          dispute_hours?: number
          enabled?: boolean
          id?: never
          reason?: string
        }
        Relationships: []
      }
      seller_return_addresses: {
        Row: {
          archived_at: string | null
          city: string
          country: string
          created_at: string
          id: string
          is_default: boolean
          label: string
          name: string
          phone: string | null
          state: string
          street1: string
          street2: string | null
          updated_at: string
          user_id: string
          validated_at: string | null
          zip: string
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          city: string
          country?: string
          created_at?: string
          id?: string
          is_default?: boolean
          label?: string
          name: string
          phone?: string | null
          state: string
          street1: string
          street2?: string | null
          updated_at?: string
          user_id: string
          validated_at?: string | null
          zip: string
        }
        Update: {
          archived_at?: string | null
          city?: string
          country?: string
          created_at?: string
          id?: string
          is_default?: boolean
          label?: string
          name?: string
          phone?: string | null
          state?: string
          street1?: string
          street2?: string | null
          updated_at?: string
          user_id?: string
          validated_at?: string | null
          zip?: string
        }
        Relationships: [
          {
            foreignKeyName: "seller_return_addresses_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "seller_return_addresses_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "v_user_hold_status"
            referencedColumns: ["user_id"]
          },
        ]
      }
      seller_reviews: {
        Row: {
          accuracy_rating: number | null
          buyer_id: string
          buyer_username: string
          comment: string | null
          communication_rating: number | null
          created_at: string
          id: string
          order_id: string
          photo_urls: string[]
          rating: number
          seller_id: string
          shipping_rating: number
          stream_id: string | null
          verified_live_auction: boolean
          verified_purchase: boolean
        }
        ComputedFields: never
        Insert: {
          accuracy_rating?: number | null
          buyer_id: string
          buyer_username: string
          comment?: string | null
          communication_rating?: number | null
          created_at?: string
          id?: string
          order_id: string
          photo_urls?: string[]
          rating: number
          seller_id: string
          shipping_rating: number
          stream_id?: string | null
          verified_live_auction?: boolean
          verified_purchase?: boolean
        }
        Update: {
          accuracy_rating?: number | null
          buyer_id?: string
          buyer_username?: string
          comment?: string | null
          communication_rating?: number | null
          created_at?: string
          id?: string
          order_id?: string
          photo_urls?: string[]
          rating?: number
          seller_id?: string
          shipping_rating?: number
          stream_id?: string | null
          verified_live_auction?: boolean
          verified_purchase?: boolean
        }
        Relationships: []
      }
      seller_risk_exclusions: {
        Row: {
          created_at: string
          id: string
          kind: string
          order_id: string
          reason: string
          recorded_by: string
          revoke_reason: string | null
          revoked_at: string | null
          revoked_by: string | null
          seller_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          kind: string
          order_id: string
          reason: string
          recorded_by: string
          revoke_reason?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          seller_id: string
        }
        Update: {
          created_at?: string
          id?: string
          kind?: string
          order_id?: string
          reason?: string
          recorded_by?: string
          revoke_reason?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          seller_id?: string
        }
        Relationships: []
      }
      seller_shipping_profiles: {
        Row: {
          assignments: NonNullable<Json>
          created_at: string
          profiles: NonNullable<Json>
          seller_id: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          assignments?: NonNullable<Json>
          created_at?: string
          profiles?: NonNullable<Json>
          seller_id: string
          updated_at?: string
          version?: number
        }
        Update: {
          assignments?: NonNullable<Json>
          created_at?: string
          profiles?: NonNullable<Json>
          seller_id?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "seller_shipping_profiles_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "seller_shipping_profiles_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: true
            referencedRelation: "v_user_hold_status"
            referencedColumns: ["user_id"]
          },
        ]
      }
      seller_tier_events: {
        Row: {
          actor_id: string | null
          at: string
          created_at: string
          from_rate_bps: number | null
          from_tier: string | null
          id: string
          kind: string
          note: string | null
          protected_until: string | null
          request_id: string | null
          rolling_cents: number
          seller_id: string
          to_rate_bps: number
          to_tier: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          at: string
          created_at?: string
          from_rate_bps?: number | null
          from_tier?: string | null
          id?: string
          kind: string
          note?: string | null
          protected_until?: string | null
          request_id?: string | null
          rolling_cents: number
          seller_id: string
          to_rate_bps: number
          to_tier: string
        }
        Update: {
          actor_id?: string | null
          at?: string
          created_at?: string
          from_rate_bps?: number | null
          from_tier?: string | null
          id?: string
          kind?: string
          note?: string | null
          protected_until?: string | null
          request_id?: string | null
          rolling_cents?: number
          seller_id?: string
          to_rate_bps?: number
          to_tier?: string
        }
        Relationships: []
      }
      seller_tier_excluded_orders: {
        Row: {
          created_at: string
          excluded_by: string
          order_id: string
          reason: string
          seller_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          excluded_by: string
          order_id: string
          reason: string
          seller_id: string
        }
        Update: {
          created_at?: string
          excluded_by?: string
          order_id?: string
          reason?: string
          seller_id?: string
        }
        Relationships: []
      }
      seller_tier_notices: {
        Row: {
          created_at: string
          kind: string
          ref: string
          seller_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          kind: string
          ref: string
          seller_id: string
        }
        Update: {
          created_at?: string
          kind?: string
          ref?: string
          seller_id?: string
        }
        Relationships: []
      }
      seller_tier_status: {
        Row: {
          earned_at: string
          evaluated_at: string
          protected_until: string | null
          rate_bps: number
          rolling_cents: number
          seller_id: string
          tier: string
          updated_at: string
          seller_tier_state_json: Json | null
        }
        ComputedFields: "seller_tier_state_json"
        Insert: {
          earned_at: string
          evaluated_at: string
          protected_until?: string | null
          rate_bps: number
          rolling_cents?: number
          seller_id: string
          tier: string
          updated_at?: string
        }
        Update: {
          earned_at?: string
          evaluated_at?: string
          protected_until?: string | null
          rate_bps?: number
          rolling_cents?: number
          seller_id?: string
          tier?: string
          updated_at?: string
        }
        Relationships: []
      }
      seller_trust: {
        Row: {
          chargeback_rate_30d: number
          completed_deliveries: number
          dispute_rate_30d: number
          frozen: boolean
          instant_release_pct: number
          manual_override_pct: number | null
          pending_release_pct: number
          risk_flags: NonNullable<Json>
          tier: Database["public"]["Enums"]["seller_trust_tier"]
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          chargeback_rate_30d?: number
          completed_deliveries?: number
          dispute_rate_30d?: number
          frozen?: boolean
          instant_release_pct?: number
          manual_override_pct?: number | null
          pending_release_pct?: number
          risk_flags?: NonNullable<Json>
          tier?: Database["public"]["Enums"]["seller_trust_tier"]
          updated_at?: string
          user_id: string
        }
        Update: {
          chargeback_rate_30d?: number
          completed_deliveries?: number
          dispute_rate_30d?: number
          frozen?: boolean
          instant_release_pct?: number
          manual_override_pct?: number | null
          pending_release_pct?: number
          risk_flags?: NonNullable<Json>
          tier?: Database["public"]["Enums"]["seller_trust_tier"]
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      seller_verification_fees: {
        Row: {
          amount_cents: number
          assessed_at: string
          debt_id: string | null
          qualifying_cents: number
          seller_id: string
        }
        ComputedFields: never
        Insert: {
          amount_cents: number
          assessed_at?: string
          debt_id?: string | null
          qualifying_cents: number
          seller_id: string
        }
        Update: {
          amount_cents?: number
          assessed_at?: string
          debt_id?: string | null
          qualifying_cents?: number
          seller_id?: string
        }
        Relationships: []
      }
      seller_vip_review_events: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          id: string
          reason: string | null
          review_id: string
          snapshot: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          id?: string
          reason?: string | null
          review_id: string
          snapshot?: NonNullable<Json>
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          id?: string
          reason?: string | null
          review_id?: string
          snapshot?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "seller_vip_review_events_review_id_fkey"
            columns: ["review_id"]
            isOneToOne: false
            referencedRelation: "seller_weekly_vip_reviews"
            referencedColumns: ["id"]
          },
        ]
      }
      seller_weekly_sales_tracker: {
        Row: {
          cumulative_sales_cents: number
          seller_id: string
          updated_at: string
          week_start: string
        }
        ComputedFields: never
        Insert: {
          cumulative_sales_cents?: number
          seller_id: string
          updated_at?: string
          week_start: string
        }
        Update: {
          cumulative_sales_cents?: number
          seller_id?: string
          updated_at?: string
          week_start?: string
        }
        Relationships: []
      }
      seller_weekly_vip_reviews: {
        Row: {
          active_disputes_count: number
          created_at: string
          delivered_orders_count: number
          delivery_performance_pct: number
          disputed_excluded_cents: number
          eligible_vip_sales_cents: number
          id: string
          last_calculated_at: string
          notes: string | null
          pending_delivery_cents: number
          potential_vip_rebate_cents: number
          rejection_reason: string | null
          review_deadline: string
          reviewed_at: string | null
          reviewed_by: string | null
          seller_id: string
          standard_commission_cents: number
          status: string
          total_orders_count: number
          total_paid_sales_cents: number
          updated_at: string
          verified_delivered_cents: number
          week_end: string
          week_start: string
        }
        ComputedFields: never
        Insert: {
          active_disputes_count?: number
          created_at?: string
          delivered_orders_count?: number
          delivery_performance_pct?: number
          disputed_excluded_cents?: number
          eligible_vip_sales_cents?: number
          id?: string
          last_calculated_at?: string
          notes?: string | null
          pending_delivery_cents?: number
          potential_vip_rebate_cents?: number
          rejection_reason?: string | null
          review_deadline: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          seller_id: string
          standard_commission_cents?: number
          status?: string
          total_orders_count?: number
          total_paid_sales_cents?: number
          updated_at?: string
          verified_delivered_cents?: number
          week_end: string
          week_start: string
        }
        Update: {
          active_disputes_count?: number
          created_at?: string
          delivered_orders_count?: number
          delivery_performance_pct?: number
          disputed_excluded_cents?: number
          eligible_vip_sales_cents?: number
          id?: string
          last_calculated_at?: string
          notes?: string | null
          pending_delivery_cents?: number
          potential_vip_rebate_cents?: number
          rejection_reason?: string | null
          review_deadline?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          seller_id?: string
          standard_commission_cents?: number
          status?: string
          total_orders_count?: number
          total_paid_sales_cents?: number
          updated_at?: string
          verified_delivered_cents?: number
          week_end?: string
          week_start?: string
        }
        Relationships: []
      }
      shipment_address_records: {
        Row: {
          created_at: string
          from_address: NonNullable<Json>
          id: string
          kind: string
          order_id: string | null
          provider: string
          provider_shipment_id: string | null
          return_address_id: string | null
          sender_id: string
          to_address: NonNullable<Json>
          trade_id: string | null
          trade_side: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          from_address: NonNullable<Json>
          id?: string
          kind: string
          order_id?: string | null
          provider: string
          provider_shipment_id?: string | null
          return_address_id?: string | null
          sender_id: string
          to_address: NonNullable<Json>
          trade_id?: string | null
          trade_side?: string | null
        }
        Update: {
          created_at?: string
          from_address?: NonNullable<Json>
          id?: string
          kind?: string
          order_id?: string | null
          provider?: string
          provider_shipment_id?: string | null
          return_address_id?: string | null
          sender_id?: string
          to_address?: NonNullable<Json>
          trade_id?: string | null
          trade_side?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "shipment_address_records_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      shipment_events: {
        Row: {
          created_at: string
          id: string
          location: string | null
          message: string | null
          occurred_at: string
          order_id: string
          raw: Json | null
          shipping_status: Database["public"]["Enums"]["shipping_status"] | null
          source: string
          tracking_status: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          location?: string | null
          message?: string | null
          occurred_at?: string
          order_id: string
          raw?: Json | null
          shipping_status?:
            | Database["public"]["Enums"]["shipping_status"]
            | null
          source?: string
          tracking_status?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          location?: string | null
          message?: string | null
          occurred_at?: string
          order_id?: string
          raw?: Json | null
          shipping_status?:
            | Database["public"]["Enums"]["shipping_status"]
            | null
          source?: string
          tracking_status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "shipment_events_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      shipping_adjustments: {
        Row: {
          adjustment_type: string
          cost_cents: number
          created_at: string
          id: string
          notes: string | null
          order_id: string | null
          user_id: string
          was_charged: boolean
        }
        ComputedFields: never
        Insert: {
          adjustment_type: string
          cost_cents?: number
          created_at?: string
          id?: string
          notes?: string | null
          order_id?: string | null
          user_id: string
          was_charged?: boolean
        }
        Update: {
          adjustment_type?: string
          cost_cents?: number
          created_at?: string
          id?: string
          notes?: string | null
          order_id?: string | null
          user_id?: string
          was_charged?: boolean
        }
        Relationships: []
      }
      shipping_ledger: {
        Row: {
          actor_id: string | null
          amount_cents: number
          corrects_id: number | null
          created_at: string
          environment: string
          funder: string
          id: number
          kind: string
          note: string | null
          order_id: string
          reference: string
          seller_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          amount_cents: number
          corrects_id?: number | null
          created_at?: string
          environment: string
          funder: string
          id?: never
          kind: string
          note?: string | null
          order_id: string
          reference: string
          seller_id: string
        }
        Update: {
          actor_id?: string | null
          amount_cents?: number
          corrects_id?: number | null
          created_at?: string
          environment?: string
          funder?: string
          id?: never
          kind?: string
          note?: string | null
          order_id?: string
          reference?: string
          seller_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shipping_ledger_corrects_id_fkey"
            columns: ["corrects_id"]
            isOneToOne: false
            referencedRelation: "shipping_ledger"
            referencedColumns: ["id"]
          },
        ]
      }
      shipping_provider_settings: {
        Row: {
          enabled: boolean
          provider: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean
          provider: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          enabled?: boolean
          provider?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      shipping_provider_settings_history: {
        Row: {
          changed_at: string
          changed_by: string
          enabled: boolean
          id: number
          provider: string
          reason: string
        }
        ComputedFields: never
        Insert: {
          changed_at?: string
          changed_by: string
          enabled: boolean
          id?: never
          provider: string
          reason: string
        }
        Update: {
          changed_at?: string
          changed_by?: string
          enabled?: boolean
          id?: never
          provider?: string
          reason?: string
        }
        Relationships: []
      }
      shipping_scans: {
        Row: {
          ai_confidence: number | null
          ai_metadata: Json | null
          carrier: string | null
          code: string
          created_at: string
          id: string
          kind: string
          metadata: Json | null
          new_status: string | null
          order_id: string | null
          prev_status: string | null
          result: string
          scanned_by: string
          suggested_status: string | null
        }
        ComputedFields: never
        Insert: {
          ai_confidence?: number | null
          ai_metadata?: Json | null
          carrier?: string | null
          code: string
          created_at?: string
          id?: string
          kind?: string
          metadata?: Json | null
          new_status?: string | null
          order_id?: string | null
          prev_status?: string | null
          result?: string
          scanned_by: string
          suggested_status?: string | null
        }
        Update: {
          ai_confidence?: number | null
          ai_metadata?: Json | null
          carrier?: string | null
          code?: string
          created_at?: string
          id?: string
          kind?: string
          metadata?: Json | null
          new_status?: string | null
          order_id?: string | null
          prev_status?: string | null
          result?: string
          scanned_by?: string
          suggested_status?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "shipping_scans_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      shippo_webhook_events: {
        Row: {
          attempts: number
          claimed_at: string
          event_key: string
          last_error: string | null
          order_id: string | null
          processed_at: string | null
          received_at: string
          tracking_status: string | null
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          claimed_at?: string
          event_key: string
          last_error?: string | null
          order_id?: string | null
          processed_at?: string | null
          received_at?: string
          tracking_status?: string | null
        }
        Update: {
          attempts?: number
          claimed_at?: string
          event_key?: string
          last_error?: string | null
          order_id?: string | null
          processed_at?: string | null
          received_at?: string
          tracking_status?: string | null
        }
        Relationships: []
      }
      shop_name_history: {
        Row: {
          changed_at: string
          id: string
          new_name: string
          old_name: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          changed_at?: string
          id?: string
          new_name: string
          old_name?: string | null
          user_id: string
        }
        Update: {
          changed_at?: string
          id?: string
          new_name?: string
          old_name?: string | null
          user_id?: string
        }
        Relationships: []
      }
      show_bookmarks: {
        Row: {
          created_at: string
          id: string
          notify_email: boolean
          notify_inapp: boolean
          notify_push: boolean
          reminder_1h_sent_at: string | null
          reminder_24h_sent_at: string | null
          reminder_live_sent_at: string | null
          show_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          notify_email?: boolean
          notify_inapp?: boolean
          notify_push?: boolean
          reminder_1h_sent_at?: string | null
          reminder_24h_sent_at?: string | null
          reminder_live_sent_at?: string | null
          show_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          notify_email?: boolean
          notify_inapp?: boolean
          notify_push?: boolean
          reminder_1h_sent_at?: string | null
          reminder_24h_sent_at?: string | null
          reminder_live_sent_at?: string | null
          show_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "show_bookmarks_show_id_fkey"
            columns: ["show_id"]
            isOneToOne: false
            referencedRelation: "scheduled_shows"
            referencedColumns: ["id"]
          },
        ]
      }
      site_content_events: {
        Row: {
          action: string
          actor: string
          created_at: string
          details: NonNullable<Json>
          id: number
          version: number | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor: string
          created_at?: string
          details?: NonNullable<Json>
          id?: never
          version?: number | null
        }
        Update: {
          action?: string
          actor?: string
          created_at?: string
          details?: NonNullable<Json>
          id?: never
          version?: number | null
        }
        Relationships: []
      }
      site_content_state: {
        Row: {
          draft: Json | null
          draft_updated_at: string | null
          draft_updated_by: string | null
          id: boolean
          published: Json | null
          published_at: string | null
          published_version: number | null
        }
        ComputedFields: never
        Insert: {
          draft?: Json | null
          draft_updated_at?: string | null
          draft_updated_by?: string | null
          id?: boolean
          published?: Json | null
          published_at?: string | null
          published_version?: number | null
        }
        Update: {
          draft?: Json | null
          draft_updated_at?: string | null
          draft_updated_by?: string | null
          id?: boolean
          published?: Json | null
          published_at?: string | null
          published_version?: number | null
        }
        Relationships: []
      }
      site_content_versions: {
        Row: {
          content: NonNullable<Json>
          note: string | null
          published_at: string
          published_by: string
          restored_from: number | null
          version: number
        }
        ComputedFields: never
        Insert: {
          content: NonNullable<Json>
          note?: string | null
          published_at?: string
          published_by: string
          restored_from?: number | null
          version: number
        }
        Update: {
          content?: NonNullable<Json>
          note?: string | null
          published_at?: string
          published_by?: string
          restored_from?: number | null
          version?: number
        }
        Relationships: []
      }
      smart_scan_attempts: {
        Row: {
          actor_id: string
          code_sha256: string | null
          created_at: string
          id: number
          order_id: string | null
          reason: string
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          code_sha256?: string | null
          created_at?: string
          id?: never
          order_id?: string | null
          reason: string
        }
        Update: {
          actor_id?: string
          code_sha256?: string | null
          created_at?: string
          id?: never
          order_id?: string | null
          reason?: string
        }
        Relationships: [
          {
            foreignKeyName: "smart_scan_attempts_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      smart_scan_diagnostics: {
        Row: {
          avg_frame_ms: number | null
          camera: string | null
          camera_error: string | null
          client_version: string | null
          created_at: string
          decoder: string | null
          frames: number | null
          id: string
          last_format: string | null
          last_length: number | null
          order_id: string | null
          outcome: string | null
          reads: number | null
          resolution: string | null
          server_version: string | null
          still_attempts: number | null
          user_agent: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          avg_frame_ms?: number | null
          camera?: string | null
          camera_error?: string | null
          client_version?: string | null
          created_at?: string
          decoder?: string | null
          frames?: number | null
          id?: string
          last_format?: string | null
          last_length?: number | null
          order_id?: string | null
          outcome?: string | null
          reads?: number | null
          resolution?: string | null
          server_version?: string | null
          still_attempts?: number | null
          user_agent?: string | null
          user_id: string
        }
        Update: {
          avg_frame_ms?: number | null
          camera?: string | null
          camera_error?: string | null
          client_version?: string | null
          created_at?: string
          decoder?: string | null
          frames?: number | null
          id?: string
          last_format?: string | null
          last_length?: number | null
          order_id?: string | null
          outcome?: string | null
          reads?: number | null
          resolution?: string | null
          server_version?: string | null
          still_attempts?: number | null
          user_agent?: string | null
          user_id?: string
        }
        Relationships: []
      }
      smart_scan_orders: {
        Row: {
          created_at: string
          order_id: string
          shipment_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          order_id: string
          shipment_id: string
        }
        Update: {
          created_at?: string
          order_id?: string
          shipment_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "smart_scan_orders_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "smart_scan_orders_shipment_id_fkey"
            columns: ["shipment_id"]
            isOneToOne: false
            referencedRelation: "smart_scan_shipments"
            referencedColumns: ["id"]
          },
        ]
      }
      smart_scan_shipments: {
        Row: {
          barcode_sha256: string | null
          buyer_id: string
          capture_mode: string
          derivative_path: string
          derivative_sha256: string
          id: string
          original_path: string
          original_sha256: string
          package_photo: Json | null
          quality: NonNullable<Json>
          redaction: NonNullable<Json>
          replaced_at: string | null
          replaced_by: string | null
          seller_id: string
          shipment_reference: string
          status: string
          tracking_number: string | null
          verified_at: string
        }
        ComputedFields: never
        Insert: {
          barcode_sha256?: string | null
          buyer_id: string
          capture_mode: string
          derivative_path: string
          derivative_sha256: string
          id: string
          original_path: string
          original_sha256: string
          package_photo?: Json | null
          quality: NonNullable<Json>
          redaction: NonNullable<Json>
          replaced_at?: string | null
          replaced_by?: string | null
          seller_id: string
          shipment_reference: string
          status?: string
          tracking_number?: string | null
          verified_at?: string
        }
        Update: {
          barcode_sha256?: string | null
          buyer_id?: string
          capture_mode?: string
          derivative_path?: string
          derivative_sha256?: string
          id?: string
          original_path?: string
          original_sha256?: string
          package_photo?: Json | null
          quality?: NonNullable<Json>
          redaction?: NonNullable<Json>
          replaced_at?: string | null
          replaced_by?: string | null
          seller_id?: string
          shipment_reference?: string
          status?: string
          tracking_number?: string | null
          verified_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "smart_scan_shipments_replaced_by_fkey"
            columns: ["replaced_by"]
            isOneToOne: false
            referencedRelation: "smart_scan_shipments"
            referencedColumns: ["id"]
          },
        ]
      }
      social_content_reactions: {
        Row: {
          created_at: string
          post_id: string
          reaction: string
          source: string
          target_id: string
          target_kind: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          post_id: string
          reaction: string
          source: string
          target_id: string
          target_kind: string
          user_id: string
        }
        Update: {
          created_at?: string
          post_id?: string
          reaction?: string
          source?: string
          target_id?: string
          target_kind?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "social_content_reactions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "social_content_reactions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "v_user_hold_status"
            referencedColumns: ["user_id"]
          },
        ]
      }
      sold_comps: {
        Row: {
          buyer_user_id: string | null
          channel: string | null
          created_at: string
          currency: string
          external_url: string | null
          id: string
          identity_id: string
          meta: NonNullable<Json>
          sale_price_cents: number
          seller_user_id: string | null
          sold_at: string
          source: string
        }
        ComputedFields: never
        Insert: {
          buyer_user_id?: string | null
          channel?: string | null
          created_at?: string
          currency?: string
          external_url?: string | null
          id?: string
          identity_id: string
          meta?: NonNullable<Json>
          sale_price_cents: number
          seller_user_id?: string | null
          sold_at: string
          source: string
        }
        Update: {
          buyer_user_id?: string | null
          channel?: string | null
          created_at?: string
          currency?: string
          external_url?: string | null
          id?: string
          identity_id?: string
          meta?: NonNullable<Json>
          sale_price_cents?: number
          seller_user_id?: string | null
          sold_at?: string
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "sold_comps_identity_id_fkey"
            columns: ["identity_id"]
            isOneToOne: false
            referencedRelation: "card_identities"
            referencedColumns: ["id"]
          },
        ]
      }
      spin_wheels: {
        Row: {
          created_at: string
          id: string
          is_locked: boolean
          is_open: boolean
          is_spinning: boolean
          last_winner_at: string | null
          last_winner_slot_label: string | null
          last_winner_username: string | null
          mode: string
          pending_decision_slot_id: string | null
          pending_decision_slot_label: string | null
          seller_id: string
          spin_ends_at: string | null
          spin_seed: number | null
          spin_speed: string
          spin_started_at: string | null
          spin_target_slot_id: string | null
          stream_id: string
          title: string
          updated_at: string
          viewer_can_spin: boolean
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_locked?: boolean
          is_open?: boolean
          is_spinning?: boolean
          last_winner_at?: string | null
          last_winner_slot_label?: string | null
          last_winner_username?: string | null
          mode?: string
          pending_decision_slot_id?: string | null
          pending_decision_slot_label?: string | null
          seller_id: string
          spin_ends_at?: string | null
          spin_seed?: number | null
          spin_speed?: string
          spin_started_at?: string | null
          spin_target_slot_id?: string | null
          stream_id: string
          title?: string
          updated_at?: string
          viewer_can_spin?: boolean
        }
        Update: {
          created_at?: string
          id?: string
          is_locked?: boolean
          is_open?: boolean
          is_spinning?: boolean
          last_winner_at?: string | null
          last_winner_slot_label?: string | null
          last_winner_username?: string | null
          mode?: string
          pending_decision_slot_id?: string | null
          pending_decision_slot_label?: string | null
          seller_id?: string
          spin_ends_at?: string | null
          spin_seed?: number | null
          spin_speed?: string
          spin_started_at?: string | null
          spin_target_slot_id?: string | null
          stream_id?: string
          title?: string
          updated_at?: string
          viewer_can_spin?: boolean
        }
        Relationships: []
      }
      staff_access_sessions: {
        Row: {
          auth_session_id: string | null
          category: string
          deny_reason: string | null
          end_reason: string | null
          ended_at: string | null
          granted_at: string
          id: string
          last_activity_at: string
          outcome: string
          reason: string
          staff_id: string
          staff_role: string
          staff_username: string | null
          target_ref: string
          target_user_id: string | null
          target_username: string | null
        }
        ComputedFields: never
        Insert: {
          auth_session_id?: string | null
          category: string
          deny_reason?: string | null
          end_reason?: string | null
          ended_at?: string | null
          granted_at?: string
          id?: string
          last_activity_at?: string
          outcome: string
          reason: string
          staff_id: string
          staff_role: string
          staff_username?: string | null
          target_ref: string
          target_user_id?: string | null
          target_username?: string | null
        }
        Update: {
          auth_session_id?: string | null
          category?: string
          deny_reason?: string | null
          end_reason?: string | null
          ended_at?: string | null
          granted_at?: string
          id?: string
          last_activity_at?: string
          outcome?: string
          reason?: string
          staff_id?: string
          staff_role?: string
          staff_username?: string | null
          target_ref?: string
          target_user_id?: string | null
          target_username?: string | null
        }
        Relationships: []
      }
      staff_auth_code_events: {
        Row: {
          actor_id: string
          created_at: string
          event: string
          id: number
          lock_minutes: number | null
          staff_role: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          created_at?: string
          event: string
          id?: never
          lock_minutes?: number | null
          staff_role?: string | null
          user_id: string
        }
        Update: {
          actor_id?: string
          created_at?: string
          event?: string
          id?: never
          lock_minutes?: number | null
          staff_role?: string | null
          user_id?: string
        }
        Relationships: []
      }
      staff_auth_codes: {
        Row: {
          code_hash: string | null
          failed_attempts: number
          last_failed_at: string | null
          locked_until: string | null
          reset_at: string | null
          set_at: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          code_hash?: string | null
          failed_attempts?: number
          last_failed_at?: string | null
          locked_until?: string | null
          reset_at?: string | null
          set_at?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          code_hash?: string | null
          failed_attempts?: number
          last_failed_at?: string | null
          locked_until?: string | null
          reset_at?: string | null
          set_at?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      staff_auth_reset_requests: {
        Row: {
          decided_at: string | null
          decided_by: string | null
          decision_reason: string | null
          id: number
          requested_at: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          decided_at?: string | null
          decided_by?: string | null
          decision_reason?: string | null
          id?: never
          requested_at?: string
          status?: string
          user_id: string
        }
        Update: {
          decided_at?: string | null
          decided_by?: string | null
          decision_reason?: string | null
          id?: never
          requested_at?: string
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      staff_auth_unlocks: {
        Row: {
          expires_at: string
          session_id: string
          unlocked_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          expires_at: string
          session_id: string
          unlocked_at?: string
          user_id: string
        }
        Update: {
          expires_at?: string
          session_id?: string
          unlocked_at?: string
          user_id?: string
        }
        Relationships: []
      }
      staff_case_notices: {
        Row: {
          body: string
          case_key: string
          cleared_at: string | null
          created_at: string
          id: string
          link: string
          notification_id: string
          push_claimed_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          case_key: string
          cleared_at?: string | null
          created_at?: string
          id?: string
          link: string
          notification_id: string
          push_claimed_at?: string | null
          user_id: string
        }
        Update: {
          body?: string
          case_key?: string
          cleared_at?: string | null
          created_at?: string
          id?: string
          link?: string
          notification_id?: string
          push_claimed_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      staff_idle_reviews: {
        Row: {
          created_at: string
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          id: string
          period_id: string
          reason: string
          staff_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          id?: string
          period_id: string
          reason: string
          staff_id: string
          status?: string
        }
        Update: {
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          id?: string
          period_id?: string
          reason?: string
          staff_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_idle_reviews_period_id_fkey"
            columns: ["period_id"]
            isOneToOne: true
            referencedRelation: "staff_shift_idle_periods"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_private_access_log: {
        Row: {
          created_at: string
          id: string
          page: string
          reason: string
          session_id: string | null
          staff_id: string
          staff_role: string
          staff_username: string | null
          target_user_id: string
          target_username: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          page: string
          reason: string
          session_id?: string | null
          staff_id: string
          staff_role: string
          staff_username?: string | null
          target_user_id: string
          target_username?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          page?: string
          reason?: string
          session_id?: string | null
          staff_id?: string
          staff_role?: string
          staff_username?: string | null
          target_user_id?: string
          target_username?: string | null
        }
        Relationships: []
      }
      staff_shift_activity: {
        Row: {
          interacted: boolean
          minute: string
          shift_id: string
          staff_id: string
        }
        ComputedFields: never
        Insert: {
          interacted: boolean
          minute: string
          shift_id: string
          staff_id: string
        }
        Update: {
          interacted?: boolean
          minute?: string
          shift_id?: string
          staff_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_shift_activity_shift_id_fkey"
            columns: ["shift_id"]
            isOneToOne: false
            referencedRelation: "staff_shifts"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_shift_breaks: {
        Row: {
          ended_at: string | null
          id: string
          shift_id: string
          staff_id: string
          started_at: string
        }
        ComputedFields: never
        Insert: {
          ended_at?: string | null
          id?: string
          shift_id: string
          staff_id: string
          started_at?: string
        }
        Update: {
          ended_at?: string | null
          id?: string
          shift_id?: string
          staff_id?: string
          started_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_shift_breaks_shift_id_fkey"
            columns: ["shift_id"]
            isOneToOne: false
            referencedRelation: "staff_shifts"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_shift_idle_periods: {
        Row: {
          client_session: string
          created_at: string
          end_reason: string | null
          ended_at: string | null
          flag_reason: string | null
          flagged_at: string | null
          id: string
          kind: string
          last_confirmed_at: string
          shift_id: string
          staff_id: string
          started_at: string
          threshold_seconds: number
        }
        ComputedFields: never
        Insert: {
          client_session: string
          created_at?: string
          end_reason?: string | null
          ended_at?: string | null
          flag_reason?: string | null
          flagged_at?: string | null
          id?: string
          kind: string
          last_confirmed_at: string
          shift_id: string
          staff_id: string
          started_at: string
          threshold_seconds: number
        }
        Update: {
          client_session?: string
          created_at?: string
          end_reason?: string | null
          ended_at?: string | null
          flag_reason?: string | null
          flagged_at?: string | null
          id?: string
          kind?: string
          last_confirmed_at?: string
          shift_id?: string
          staff_id?: string
          started_at?: string
          threshold_seconds?: number
        }
        Relationships: [
          {
            foreignKeyName: "staff_shift_idle_periods_shift_id_fkey"
            columns: ["shift_id"]
            isOneToOne: false
            referencedRelation: "staff_shifts"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_shifts: {
        Row: {
          adjusted_by: string | null
          adjusted_clock_in: string | null
          adjusted_clock_out: string | null
          clock_in: string
          clock_out: string | null
          created_at: string
          from_correction: boolean
          id: string
          staff_id: string
          staff_role: string
          staff_time_shift_json: Json | null
        }
        ComputedFields: "staff_time_shift_json"
        Insert: {
          adjusted_by?: string | null
          adjusted_clock_in?: string | null
          adjusted_clock_out?: string | null
          clock_in?: string
          clock_out?: string | null
          created_at?: string
          from_correction?: boolean
          id?: string
          staff_id: string
          staff_role: string
        }
        Update: {
          adjusted_by?: string | null
          adjusted_clock_in?: string | null
          adjusted_clock_out?: string | null
          clock_in?: string
          clock_out?: string | null
          created_at?: string
          from_correction?: boolean
          id?: string
          staff_id?: string
          staff_role?: string
        }
        Relationships: []
      }
      staff_time_activity_settings: {
        Row: {
          away_seconds: number
          id: string
          idle_seconds: number
          reminder_seconds: number
          set_at: string
          set_by: string | null
        }
        ComputedFields: never
        Insert: {
          away_seconds: number
          id?: string
          idle_seconds: number
          reminder_seconds: number
          set_at?: string
          set_by?: string | null
        }
        Update: {
          away_seconds?: number
          id?: string
          idle_seconds?: number
          reminder_seconds?: number
          set_at?: string
          set_by?: string | null
        }
        Relationships: []
      }
      staff_time_corrections: {
        Row: {
          created_at: string
          decided_at: string | null
          decided_by: string | null
          decision_note: string | null
          id: string
          original_clock_in: string | null
          original_clock_out: string | null
          reason: string
          requested_clock_in: string
          requested_clock_out: string
          shift_id: string | null
          staff_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          id?: string
          original_clock_in?: string | null
          original_clock_out?: string | null
          reason: string
          requested_clock_in: string
          requested_clock_out: string
          shift_id?: string | null
          staff_id: string
          status?: string
        }
        Update: {
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string | null
          id?: string
          original_clock_in?: string | null
          original_clock_out?: string | null
          reason?: string
          requested_clock_in?: string
          requested_clock_out?: string
          shift_id?: string | null
          staff_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_time_corrections_shift_id_fkey"
            columns: ["shift_id"]
            isOneToOne: false
            referencedRelation: "staff_shifts"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_time_idle_settings: {
        Row: {
          id: string
          set_at: string
          set_by: string | null
          threshold_seconds: number
        }
        ComputedFields: never
        Insert: {
          id?: string
          set_at?: string
          set_by?: string | null
          threshold_seconds: number
        }
        Update: {
          id?: string
          set_at?: string
          set_by?: string | null
          threshold_seconds?: number
        }
        Relationships: []
      }
      staff_time_policy_acks: {
        Row: {
          acknowledged_at: string
          policy_version: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          acknowledged_at?: string
          policy_version: number
          user_id: string
        }
        Update: {
          acknowledged_at?: string
          policy_version?: number
          user_id?: string
        }
        Relationships: []
      }
      staff_time_presence: {
        Row: {
          interaction_session: string | null
          last_interaction_at: string | null
          last_seen_at: string
          reminded_for: string | null
          session: string | null
          staff_id: string
        }
        ComputedFields: never
        Insert: {
          interaction_session?: string | null
          last_interaction_at?: string | null
          last_seen_at?: string
          reminded_for?: string | null
          session?: string | null
          staff_id: string
        }
        Update: {
          interaction_session?: string | null
          last_interaction_at?: string | null
          last_seen_at?: string
          reminded_for?: string | null
          session?: string | null
          staff_id?: string
        }
        Relationships: []
      }
      staff_time_reviewers: {
        Row: {
          appointed_at: string
          appointed_by: string
          ended_at: string | null
          ended_by: string | null
          id: string
          reviewer_id: string
        }
        ComputedFields: never
        Insert: {
          appointed_at?: string
          appointed_by: string
          ended_at?: string | null
          ended_by?: string | null
          id?: string
          reviewer_id: string
        }
        Update: {
          appointed_at?: string
          appointed_by?: string
          ended_at?: string | null
          ended_by?: string | null
          id?: string
          reviewer_id?: string
        }
        Relationships: []
      }
      storage_media_bindings: {
        Row: {
          bucket_id: string
          object_path: string
          parent_id: string
          parent_table: string
        }
        ComputedFields: never
        Insert: {
          bucket_id: string
          object_path: string
          parent_id: string
          parent_table: string
        }
        Update: {
          bucket_id?: string
          object_path?: string
          parent_id?: string
          parent_table?: string
        }
        Relationships: []
      }
      store_appearance: {
        Row: {
          announce_next: boolean
          design_version: number
          draft: Json | null
          draft_saved_at: string | null
          last_announced_at: string | null
          published: NonNullable<Json>
          published_at: string | null
          seller_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          announce_next?: boolean
          design_version?: number
          draft?: Json | null
          draft_saved_at?: string | null
          last_announced_at?: string | null
          published?: NonNullable<Json>
          published_at?: string | null
          seller_id: string
          updated_at?: string
        }
        Update: {
          announce_next?: boolean
          design_version?: number
          draft?: Json | null
          draft_saved_at?: string | null
          last_announced_at?: string | null
          published?: NonNullable<Json>
          published_at?: string | null
          seller_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      store_coupons: {
        Row: {
          active: boolean
          code: string
          created_at: string
          expires_at: string | null
          id: string
          kind: string
          max_uses: number | null
          min_subtotal: number
          seller_id: string
          uses: number
          value: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          code: string
          created_at?: string
          expires_at?: string | null
          id?: string
          kind: string
          max_uses?: number | null
          min_subtotal?: number
          seller_id: string
          uses?: number
          value: number
        }
        Update: {
          active?: boolean
          code?: string
          created_at?: string
          expires_at?: string | null
          id?: string
          kind?: string
          max_uses?: number | null
          min_subtotal?: number
          seller_id?: string
          uses?: number
          value?: number
        }
        Relationships: []
      }
      store_events: {
        Row: {
          created_at: string
          dedupe_key: string
          design_version: number | null
          first_publication: boolean
          id: string
          kind: string
          new_price: number | null
          old_price: number | null
          seller_id: string
          source_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          dedupe_key: string
          design_version?: number | null
          first_publication?: boolean
          id?: string
          kind: string
          new_price?: number | null
          old_price?: number | null
          seller_id: string
          source_id?: string | null
        }
        Update: {
          created_at?: string
          dedupe_key?: string
          design_version?: number | null
          first_publication?: boolean
          id?: string
          kind?: string
          new_price?: number | null
          old_price?: number | null
          seller_id?: string
          source_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "store_events_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "store_events_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: false
            referencedRelation: "v_user_hold_status"
            referencedColumns: ["user_id"]
          },
        ]
      }
      store_feed_seen: {
        Row: {
          seen_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          seen_at?: string
          user_id: string
        }
        Update: {
          seen_at?: string
          user_id?: string
        }
        Relationships: []
      }
      store_layout_ratings: {
        Row: {
          created_at: string
          design_version: number
          rater_id: string
          rating: number
          seller_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          design_version: number
          rater_id: string
          rating: number
          seller_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          design_version?: number
          rater_id?: string
          rating?: number
          seller_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "store_layout_ratings_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "store_layout_ratings_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: false
            referencedRelation: "v_user_hold_status"
            referencedColumns: ["user_id"]
          },
        ]
      }
      store_name_history: {
        Row: {
          changed_at: string
          changed_by: string | null
          id: string
          new_name: string | null
          old_name: string | null
          seller_id: string
        }
        ComputedFields: never
        Insert: {
          changed_at?: string
          changed_by?: string | null
          id?: string
          new_name?: string | null
          old_name?: string | null
          seller_id: string
        }
        Update: {
          changed_at?: string
          changed_by?: string | null
          id?: string
          new_name?: string | null
          old_name?: string | null
          seller_id?: string
        }
        Relationships: []
      }
      stories: {
        Row: {
          avatar_url: string | null
          caption: string | null
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          deletion_reason: string | null
          expires_at: string
          id: string
          image_url: string
          keep_in_archive: boolean
          media_type: string
          moderation_category: string | null
          moderation_reason: string | null
          moderation_status: string
          overlays: NonNullable<Json>
          previous_visibility: string | null
          retain_until: string | null
          sequence_id: string | null
          user_id: string
          username: string
          visibility: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          caption?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          deletion_reason?: string | null
          expires_at?: string
          id?: string
          image_url: string
          keep_in_archive?: boolean
          media_type?: string
          moderation_category?: string | null
          moderation_reason?: string | null
          moderation_status?: string
          overlays?: NonNullable<Json>
          previous_visibility?: string | null
          retain_until?: string | null
          sequence_id?: string | null
          user_id: string
          username: string
          visibility?: string
        }
        Update: {
          avatar_url?: string | null
          caption?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          deletion_reason?: string | null
          expires_at?: string
          id?: string
          image_url?: string
          keep_in_archive?: boolean
          media_type?: string
          moderation_category?: string | null
          moderation_reason?: string | null
          moderation_status?: string
          overlays?: NonNullable<Json>
          previous_visibility?: string | null
          retain_until?: string | null
          sequence_id?: string | null
          user_id?: string
          username?: string
          visibility?: string
        }
        Relationships: []
      }
      story_close_friends: {
        Row: {
          created_at: string
          friend_id: string
          owner_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          friend_id: string
          owner_id: string
        }
        Update: {
          created_at?: string
          friend_id?: string
          owner_id?: string
        }
        Relationships: []
      }
      story_highlight_items: {
        Row: {
          added_at: string
          highlight_id: string
          position: number
          story_id: string
        }
        ComputedFields: never
        Insert: {
          added_at?: string
          highlight_id: string
          position?: number
          story_id: string
        }
        Update: {
          added_at?: string
          highlight_id?: string
          position?: number
          story_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "story_highlight_items_highlight_id_fkey"
            columns: ["highlight_id"]
            isOneToOne: false
            referencedRelation: "story_highlights"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "story_highlight_items_story_id_fkey"
            columns: ["story_id"]
            isOneToOne: false
            referencedRelation: "stories"
            referencedColumns: ["id"]
          },
        ]
      }
      story_highlights: {
        Row: {
          cover_story_id: string | null
          created_at: string
          hidden: boolean
          id: string
          position: number
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          cover_story_id?: string | null
          created_at?: string
          hidden?: boolean
          id?: string
          position?: number
          title: string
          user_id: string
        }
        Update: {
          cover_story_id?: string | null
          created_at?: string
          hidden?: boolean
          id?: string
          position?: number
          title?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "story_highlights_cover_story_id_fkey"
            columns: ["cover_story_id"]
            isOneToOne: false
            referencedRelation: "stories"
            referencedColumns: ["id"]
          },
        ]
      }
      story_reactions: {
        Row: {
          created_at: string
          id: string
          reaction: string
          story_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          reaction: string
          story_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          reaction?: string
          story_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "story_reactions_story_id_fkey"
            columns: ["story_id"]
            isOneToOne: false
            referencedRelation: "stories"
            referencedColumns: ["id"]
          },
        ]
      }
      story_views: {
        Row: {
          story_id: string
          viewed_at: string
          viewer_id: string
        }
        ComputedFields: never
        Insert: {
          story_id: string
          viewed_at?: string
          viewer_id: string
        }
        Update: {
          story_id?: string
          viewed_at?: string
          viewer_id?: string
        }
        Relationships: []
      }
      stream_chat_actions: {
        Row: {
          action: string
          by_user_id: string
          created_at: string
          expires_at: string | null
          id: string
          stream_id: string
          target_user_id: string
          target_username: string
        }
        ComputedFields: never
        Insert: {
          action: string
          by_user_id: string
          created_at?: string
          expires_at?: string | null
          id?: string
          stream_id: string
          target_user_id: string
          target_username: string
        }
        Update: {
          action?: string
          by_user_id?: string
          created_at?: string
          expires_at?: string | null
          id?: string
          stream_id?: string
          target_user_id?: string
          target_username?: string
        }
        Relationships: []
      }
      stream_chat_settings: {
        Row: {
          photos_enabled: boolean
          stream_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          photos_enabled?: boolean
          stream_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          photos_enabled?: boolean
          stream_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      stream_cohost_tracks: {
        Row: {
          audio_track_name: string | null
          avatar_url: string | null
          created_at: string
          id: string
          is_audio_enabled: boolean
          is_video_enabled: boolean
          session_id: string
          stream_id: string
          updated_at: string
          user_id: string
          username: string
          video_track_name: string | null
        }
        ComputedFields: never
        Insert: {
          audio_track_name?: string | null
          avatar_url?: string | null
          created_at?: string
          id?: string
          is_audio_enabled?: boolean
          is_video_enabled?: boolean
          session_id: string
          stream_id: string
          updated_at?: string
          user_id: string
          username: string
          video_track_name?: string | null
        }
        Update: {
          audio_track_name?: string | null
          avatar_url?: string | null
          created_at?: string
          id?: string
          is_audio_enabled?: boolean
          is_video_enabled?: boolean
          session_id?: string
          stream_id?: string
          updated_at?: string
          user_id?: string
          username?: string
          video_track_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "stream_cohost_tracks_stream_id_fkey"
            columns: ["stream_id"]
            isOneToOne: false
            referencedRelation: "live_streams"
            referencedColumns: ["id"]
          },
        ]
      }
      stream_collab_invites: {
        Row: {
          created_at: string
          host_id: string
          host_username: string
          id: string
          invitee_id: string
          invitee_username: string
          responded_at: string | null
          status: string
          stream_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          host_id: string
          host_username: string
          id?: string
          invitee_id: string
          invitee_username: string
          responded_at?: string | null
          status?: string
          stream_id: string
        }
        Update: {
          created_at?: string
          host_id?: string
          host_username?: string
          id?: string
          invitee_id?: string
          invitee_username?: string
          responded_at?: string | null
          status?: string
          stream_id?: string
        }
        Relationships: []
      }
      stream_collab_join_requests: {
        Row: {
          created_at: string
          host_id: string
          id: string
          requester_avatar_url: string | null
          requester_id: string
          requester_username: string
          responded_at: string | null
          status: string
          stream_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          host_id: string
          id?: string
          requester_avatar_url?: string | null
          requester_id: string
          requester_username: string
          responded_at?: string | null
          status?: string
          stream_id: string
        }
        Update: {
          created_at?: string
          host_id?: string
          id?: string
          requester_avatar_url?: string | null
          requester_id?: string
          requester_username?: string
          responded_at?: string | null
          status?: string
          stream_id?: string
        }
        Relationships: []
      }
      stream_collab_participants: {
        Row: {
          avatar_url: string | null
          id: string
          is_muted: boolean
          joined_at: string
          stream_id: string
          user_id: string
          username: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          id?: string
          is_muted?: boolean
          joined_at?: string
          stream_id: string
          user_id: string
          username: string
        }
        Update: {
          avatar_url?: string | null
          id?: string
          is_muted?: boolean
          joined_at?: string
          stream_id?: string
          user_id?: string
          username?: string
        }
        Relationships: []
      }
      stream_input_issuance: {
        Row: {
          created_at: string
          live_input_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          live_input_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          live_input_id?: string
          user_id?: string
        }
        Relationships: []
      }
      stream_mod_messages: {
        Row: {
          content: string
          created_at: string
          id: string
          stream_id: string
          user_id: string
          username: string
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          id?: string
          stream_id: string
          user_id: string
          username: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          stream_id?: string
          user_id?: string
          username?: string
        }
        Relationships: []
      }
      stream_moderators: {
        Row: {
          created_at: string
          grant_source: string
          host_id: string
          id: string
          mod_user_id: string
          mod_username: string
          stream_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          grant_source?: string
          host_id: string
          id?: string
          mod_user_id: string
          mod_username: string
          stream_id: string
        }
        Update: {
          created_at?: string
          grant_source?: string
          host_id?: string
          id?: string
          mod_user_id?: string
          mod_username?: string
          stream_id?: string
        }
        Relationships: []
      }
      stream_payment_events: {
        Row: {
          amount: number | null
          buyer_id: string | null
          buyer_username: string | null
          created_at: string
          event_type: string
          id: string
          item_label: string | null
          message: string | null
          order_id: string | null
          seller_id: string
          stream_id: string
        }
        ComputedFields: never
        Insert: {
          amount?: number | null
          buyer_id?: string | null
          buyer_username?: string | null
          created_at?: string
          event_type: string
          id?: string
          item_label?: string | null
          message?: string | null
          order_id?: string | null
          seller_id: string
          stream_id: string
        }
        Update: {
          amount?: number | null
          buyer_id?: string | null
          buyer_username?: string | null
          created_at?: string
          event_type?: string
          id?: string
          item_label?: string | null
          message?: string | null
          order_id?: string | null
          seller_id?: string
          stream_id?: string
        }
        Relationships: []
      }
      stream_promotions: {
        Row: {
          amount: number
          created_at: string
          duration_seconds: number
          id: string
          message: string | null
          paid_at: string | null
          promoter_id: string
          promoter_username: string
          promotion_ends_at: string | null
          status: string
          stream_id: string
          stripe_payment_intent_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          duration_seconds?: number
          id?: string
          message?: string | null
          paid_at?: string | null
          promoter_id: string
          promoter_username: string
          promotion_ends_at?: string | null
          status?: string
          stream_id: string
          stripe_payment_intent_id?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          duration_seconds?: number
          id?: string
          message?: string | null
          paid_at?: string | null
          promoter_id?: string
          promoter_username?: string
          promotion_ends_at?: string | null
          status?: string
          stream_id?: string
          stripe_payment_intent_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "stream_promotions_stream_id_fkey"
            columns: ["stream_id"]
            isOneToOne: false
            referencedRelation: "live_streams"
            referencedColumns: ["id"]
          },
        ]
      }
      stream_reactions: {
        Row: {
          created_at: string
          emoji: string
          id: string
          stream_id: string
          user_id: string
          username: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          emoji: string
          id?: string
          stream_id: string
          user_id: string
          username: string
        }
        Update: {
          created_at?: string
          emoji?: string
          id?: string
          stream_id?: string
          user_id?: string
          username?: string
        }
        Relationships: [
          {
            foreignKeyName: "stream_reactions_stream_id_fkey"
            columns: ["stream_id"]
            isOneToOne: false
            referencedRelation: "live_streams"
            referencedColumns: ["id"]
          },
        ]
      }
      stream_shoutouts: {
        Row: {
          amount: number
          buyer_id: string
          buyer_username: string
          created_at: string
          id: string
          message: string
          paid_at: string | null
          seller_id: string
          status: string
          stream_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          buyer_id: string
          buyer_username: string
          created_at?: string
          id?: string
          message: string
          paid_at?: string | null
          seller_id: string
          status?: string
          stream_id: string
        }
        Update: {
          amount?: number
          buyer_id?: string
          buyer_username?: string
          created_at?: string
          id?: string
          message?: string
          paid_at?: string | null
          seller_id?: string
          status?: string
          stream_id?: string
        }
        Relationships: []
      }
      stream_tips: {
        Row: {
          amount: number
          buyer_id: string
          buyer_username: string
          created_at: string
          id: string
          message: string | null
          paid_at: string | null
          platform_fee: number
          seller_id: string
          status: string
          stream_id: string
          streamer_payout: number
          stripe_payment_intent_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount: number
          buyer_id: string
          buyer_username: string
          created_at?: string
          id?: string
          message?: string | null
          paid_at?: string | null
          platform_fee?: number
          seller_id: string
          status?: string
          stream_id: string
          streamer_payout?: number
          stripe_payment_intent_id?: string | null
        }
        Update: {
          amount?: number
          buyer_id?: string
          buyer_username?: string
          created_at?: string
          id?: string
          message?: string | null
          paid_at?: string | null
          platform_fee?: number
          seller_id?: string
          status?: string
          stream_id?: string
          streamer_payout?: number
          stripe_payment_intent_id?: string | null
        }
        Relationships: []
      }
      stream_user_bans: {
        Row: {
          banned_by: string
          banned_user_id: string
          created_at: string
          id: string
          reason: string | null
          stream_id: string
        }
        ComputedFields: never
        Insert: {
          banned_by: string
          banned_user_id: string
          created_at?: string
          id?: string
          reason?: string | null
          stream_id: string
        }
        Update: {
          banned_by?: string
          banned_user_id?: string
          created_at?: string
          id?: string
          reason?: string | null
          stream_id?: string
        }
        Relationships: []
      }
      stripe_accounts: {
        Row: {
          charges_enabled: boolean
          country: string | null
          created_at: string
          default_currency: string | null
          deliveries_count: number
          details_submitted: boolean
          id: string
          payouts_enabled: boolean
          seller_id: string
          stripe_account_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          charges_enabled?: boolean
          country?: string | null
          created_at?: string
          default_currency?: string | null
          deliveries_count?: number
          details_submitted?: boolean
          id?: string
          payouts_enabled?: boolean
          seller_id: string
          stripe_account_id: string
          updated_at?: string
        }
        Update: {
          charges_enabled?: boolean
          country?: string | null
          created_at?: string
          default_currency?: string | null
          deliveries_count?: number
          details_submitted?: boolean
          id?: string
          payouts_enabled?: boolean
          seller_id?: string
          stripe_account_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      stripe_test_accounts: {
        Row: {
          charges_enabled: boolean
          country: string | null
          created_at: string
          default_currency: string | null
          details_submitted: boolean
          id: string
          onboarding_status: string
          payouts_enabled: boolean
          seller_id: string
          stripe_account_id: string
          transfers_active: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          charges_enabled?: boolean
          country?: string | null
          created_at?: string
          default_currency?: string | null
          details_submitted?: boolean
          id?: string
          onboarding_status?: string
          payouts_enabled?: boolean
          seller_id: string
          stripe_account_id: string
          transfers_active?: boolean
          updated_at?: string
        }
        Update: {
          charges_enabled?: boolean
          country?: string | null
          created_at?: string
          default_currency?: string | null
          details_submitted?: boolean
          id?: string
          onboarding_status?: string
          payouts_enabled?: boolean
          seller_id?: string
          stripe_account_id?: string
          transfers_active?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "stripe_test_accounts_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stripe_test_accounts_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: true
            referencedRelation: "v_user_hold_status"
            referencedColumns: ["user_id"]
          },
        ]
      }
      support_ticket_messages: {
        Row: {
          body: string
          created_at: string
          id: string
          is_staff: boolean
          sender_id: string
          ticket_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          id?: string
          is_staff?: boolean
          sender_id: string
          ticket_id: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          is_staff?: boolean
          sender_id?: string
          ticket_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "support_ticket_messages_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "support_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      support_tickets: {
        Row: {
          ai_conversation: Json | null
          attachments: string[] | null
          category: string
          created_at: string
          id: string
          order_id: string | null
          priority: string
          reported_user_id: string | null
          status: string
          stream_id: string | null
          subject: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          ai_conversation?: Json | null
          attachments?: string[] | null
          category: string
          created_at?: string
          id?: string
          order_id?: string | null
          priority?: string
          reported_user_id?: string | null
          status?: string
          stream_id?: string | null
          subject: string
          updated_at?: string
          user_id: string
        }
        Update: {
          ai_conversation?: Json | null
          attachments?: string[] | null
          category?: string
          created_at?: string
          id?: string
          order_id?: string | null
          priority?: string
          reported_user_id?: string | null
          status?: string
          stream_id?: string | null
          subject?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      suppressed_emails: {
        Row: {
          created_at: string
          email: string
          id: string
          metadata: Json | null
          reason: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          metadata?: Json | null
          reason: string
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          metadata?: Json | null
          reason?: string
        }
        Relationships: []
      }
      tax_checkout_decisions: {
        Row: {
          action: string
          code: string | null
          decided_at: string
          environment: string
          id: number
          order_ref: string | null
          reason: string
        }
        ComputedFields: never
        Insert: {
          action: string
          code?: string | null
          decided_at?: string
          environment: string
          id?: never
          order_ref?: string | null
          reason: string
        }
        Update: {
          action?: string
          code?: string | null
          decided_at?: string
          environment?: string
          id?: never
          order_ref?: string | null
          reason?: string
        }
        Relationships: []
      }
      tax_state_register: {
        Row: {
          code: string
          filing_frequency: string | null
          kind: string
          name: string
          next_filing_due: string | null
          nexus_sales_cents: number | null
          nexus_transactions: number | null
          reason: string | null
          registered_on: string | null
          remitted_cents: number
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          stripe_registration_id: string | null
          updated_at: string
          warn_at_pct: number
        }
        ComputedFields: never
        Insert: {
          code: string
          filing_frequency?: string | null
          kind: string
          name: string
          next_filing_due?: string | null
          nexus_sales_cents?: number | null
          nexus_transactions?: number | null
          reason?: string | null
          registered_on?: string | null
          remitted_cents?: number
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          stripe_registration_id?: string | null
          updated_at?: string
          warn_at_pct?: number
        }
        Update: {
          code?: string
          filing_frequency?: string | null
          kind?: string
          name?: string
          next_filing_due?: string | null
          nexus_sales_cents?: number | null
          nexus_transactions?: number | null
          reason?: string | null
          registered_on?: string | null
          remitted_cents?: number
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          stripe_registration_id?: string | null
          updated_at?: string
          warn_at_pct?: number
        }
        Relationships: []
      }
      tax_state_register_history: {
        Row: {
          after: NonNullable<Json>
          before: NonNullable<Json>
          changed_at: string
          changed_by: string
          code: string
          id: number
        }
        ComputedFields: never
        Insert: {
          after: NonNullable<Json>
          before: NonNullable<Json>
          changed_at?: string
          changed_by: string
          code: string
          id?: never
        }
        Update: {
          after?: NonNullable<Json>
          before?: NonNullable<Json>
          changed_at?: string
          changed_by?: string
          code?: string
          id?: never
        }
        Relationships: [
          {
            foreignKeyName: "tax_state_register_history_code_fkey"
            columns: ["code"]
            isOneToOne: false
            referencedRelation: "tax_state_register"
            referencedColumns: ["code"]
          },
        ]
      }
      tcg_prices: {
        Row: {
          clean_name: string
          game: string
          high_price: number | null
          id: number
          image_url: string | null
          low_price: number | null
          market_price: number | null
          mid_price: number | null
          name: string
          number: string | null
          rarity: string | null
          set_name: string | null
          tcgplayer_product_id: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          clean_name: string
          game: string
          high_price?: number | null
          id?: number
          image_url?: string | null
          low_price?: number | null
          market_price?: number | null
          mid_price?: number | null
          name: string
          number?: string | null
          rarity?: string | null
          set_name?: string | null
          tcgplayer_product_id: number
          updated_at?: string
        }
        Update: {
          clean_name?: string
          game?: string
          high_price?: number | null
          id?: number
          image_url?: string | null
          low_price?: number | null
          market_price?: number | null
          mid_price?: number | null
          name?: string
          number?: string | null
          rarity?: string | null
          set_name?: string | null
          tcgplayer_product_id?: number
          updated_at?: string
        }
        Relationships: []
      }
      test_ledger_settings: {
        Row: {
          id: boolean
          record_test_payments: boolean
        }
        ComputedFields: never
        Insert: {
          id?: boolean
          record_test_payments?: boolean
        }
        Update: {
          id?: boolean
          record_test_payments?: boolean
        }
        Relationships: []
      }
      tester_accounts: {
        Row: {
          added_at: string
          added_by: string | null
          note: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          added_at?: string
          added_by?: string | null
          note?: string | null
          user_id: string
        }
        Update: {
          added_at?: string
          added_by?: string | null
          note?: string | null
          user_id?: string
        }
        Relationships: []
      }
      trade_card_locks: {
        Row: {
          owner_id: string
          trade_id: string
          vault_card_id: string
        }
        ComputedFields: never
        Insert: {
          owner_id: string
          trade_id: string
          vault_card_id: string
        }
        Update: {
          owner_id?: string
          trade_id?: string
          vault_card_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "trade_card_locks_trade_id_fkey"
            columns: ["trade_id"]
            isOneToOne: false
            referencedRelation: "trades"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trade_card_locks_vault_card_id_fkey"
            columns: ["vault_card_id"]
            isOneToOne: true
            referencedRelation: "vault_cards"
            referencedColumns: ["id"]
          },
        ]
      }
      trade_issues: {
        Row: {
          body: string
          created_at: string
          id: string
          reporter_id: string
          resolution_note: string | null
          resolved_at: string | null
          resolved_by: string | null
          trade_id: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          id?: string
          reporter_id: string
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          trade_id: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          reporter_id?: string
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          trade_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "trade_issues_trade_id_fkey"
            columns: ["trade_id"]
            isOneToOne: false
            referencedRelation: "trades"
            referencedColumns: ["id"]
          },
        ]
      }
      trade_items: {
        Row: {
          card_image_url: string | null
          card_name: string
          card_value: number
          created_at: string
          id: string
          owner_id: string
          owner_side: string
          trade_id: string
          vault_card_id: string | null
        }
        ComputedFields: never
        Insert: {
          card_image_url?: string | null
          card_name: string
          card_value?: number
          created_at?: string
          id?: string
          owner_id: string
          owner_side: string
          trade_id: string
          vault_card_id?: string | null
        }
        Update: {
          card_image_url?: string | null
          card_name?: string
          card_value?: number
          created_at?: string
          id?: string
          owner_id?: string
          owner_side?: string
          trade_id?: string
          vault_card_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "trade_items_trade_id_fkey"
            columns: ["trade_id"]
            isOneToOne: false
            referencedRelation: "trades"
            referencedColumns: ["id"]
          },
        ]
      }
      trade_ratings: {
        Row: {
          comment: string | null
          created_at: string
          id: string
          ratee_id: string
          rater_id: string
          stars: number
          trade_id: string
        }
        ComputedFields: never
        Insert: {
          comment?: string | null
          created_at?: string
          id?: string
          ratee_id: string
          rater_id: string
          stars: number
          trade_id: string
        }
        Update: {
          comment?: string | null
          created_at?: string
          id?: string
          ratee_id?: string
          rater_id?: string
          stars?: number
          trade_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "trade_ratings_trade_id_fkey"
            columns: ["trade_id"]
            isOneToOne: false
            referencedRelation: "trades"
            referencedColumns: ["id"]
          },
        ]
      }
      trades: {
        Row: {
          cash_amount: number
          cash_direction: string
          completed_at: string | null
          created_at: string
          from_carrier: string | null
          from_carrier_delivered_at: string | null
          from_carrier_status: string | null
          from_label_transaction_id: string | null
          from_label_url: string | null
          from_received_at: string | null
          from_shipped_at: string | null
          from_tracking: string | null
          from_user: string
          id: string
          message: string | null
          parent_trade_id: string | null
          status: string
          to_carrier: string | null
          to_carrier_delivered_at: string | null
          to_carrier_status: string | null
          to_label_transaction_id: string | null
          to_label_url: string | null
          to_received_at: string | null
          to_shipped_at: string | null
          to_tracking: string | null
          to_user: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cash_amount?: number
          cash_direction?: string
          completed_at?: string | null
          created_at?: string
          from_carrier?: string | null
          from_carrier_delivered_at?: string | null
          from_carrier_status?: string | null
          from_label_transaction_id?: string | null
          from_label_url?: string | null
          from_received_at?: string | null
          from_shipped_at?: string | null
          from_tracking?: string | null
          from_user: string
          id?: string
          message?: string | null
          parent_trade_id?: string | null
          status?: string
          to_carrier?: string | null
          to_carrier_delivered_at?: string | null
          to_carrier_status?: string | null
          to_label_transaction_id?: string | null
          to_label_url?: string | null
          to_received_at?: string | null
          to_shipped_at?: string | null
          to_tracking?: string | null
          to_user: string
          updated_at?: string
        }
        Update: {
          cash_amount?: number
          cash_direction?: string
          completed_at?: string | null
          created_at?: string
          from_carrier?: string | null
          from_carrier_delivered_at?: string | null
          from_carrier_status?: string | null
          from_label_transaction_id?: string | null
          from_label_url?: string | null
          from_received_at?: string | null
          from_shipped_at?: string | null
          from_tracking?: string | null
          from_user?: string
          id?: string
          message?: string | null
          parent_trade_id?: string | null
          status?: string
          to_carrier?: string | null
          to_carrier_delivered_at?: string | null
          to_carrier_status?: string | null
          to_label_transaction_id?: string | null
          to_label_url?: string | null
          to_received_at?: string | null
          to_shipped_at?: string | null
          to_tracking?: string | null
          to_user?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "trades_parent_trade_id_fkey"
            columns: ["parent_trade_id"]
            isOneToOne: false
            referencedRelation: "trades"
            referencedColumns: ["id"]
          },
        ]
      }
      tutorial_progress: {
        Row: {
          completed_at: string | null
          id: string
          tutorial_id: string
          updated_at: string
          user_id: string
          watched_seconds: number
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          id?: string
          tutorial_id: string
          updated_at?: string
          user_id: string
          watched_seconds?: number
        }
        Update: {
          completed_at?: string | null
          id?: string
          tutorial_id?: string
          updated_at?: string
          user_id?: string
          watched_seconds?: number
        }
        Relationships: [
          {
            foreignKeyName: "tutorial_progress_tutorial_id_fkey"
            columns: ["tutorial_id"]
            isOneToOne: false
            referencedRelation: "tutorials"
            referencedColumns: ["id"]
          },
        ]
      }
      tutorials: {
        Row: {
          audience: Database["public"]["Enums"]["tutorial_audience"]
          captions_url: string | null
          category: string
          created_at: string
          created_by: string | null
          description: string | null
          duration_seconds: number | null
          id: string
          is_published: boolean
          order_index: number
          route_path: string | null
          steps: NonNullable<Json>
          thumbnail_url: string | null
          title: string
          updated_at: string
          video_url: string | null
          voice_id: string | null
        }
        ComputedFields: never
        Insert: {
          audience?: Database["public"]["Enums"]["tutorial_audience"]
          captions_url?: string | null
          category?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          duration_seconds?: number | null
          id?: string
          is_published?: boolean
          order_index?: number
          route_path?: string | null
          steps?: NonNullable<Json>
          thumbnail_url?: string | null
          title: string
          updated_at?: string
          video_url?: string | null
          voice_id?: string | null
        }
        Update: {
          audience?: Database["public"]["Enums"]["tutorial_audience"]
          captions_url?: string | null
          category?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          duration_seconds?: number | null
          id?: string
          is_published?: boolean
          order_index?: number
          route_path?: string | null
          steps?: NonNullable<Json>
          thumbnail_url?: string | null
          title?: string
          updated_at?: string
          video_url?: string | null
          voice_id?: string | null
        }
        Relationships: []
      }
      user_achievements: {
        Row: {
          achievement_id: string
          id: string
          unlocked_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          achievement_id: string
          id?: string
          unlocked_at?: string
          user_id: string
        }
        Update: {
          achievement_id?: string
          id?: string
          unlocked_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_achievements_achievement_id_fkey"
            columns: ["achievement_id"]
            isOneToOne: false
            referencedRelation: "achievements"
            referencedColumns: ["id"]
          },
        ]
      }
      user_blocks: {
        Row: {
          blocked_id: string
          blocker_id: string
          created_at: string
        }
        ComputedFields: never
        Insert: {
          blocked_id: string
          blocker_id: string
          created_at?: string
        }
        Update: {
          blocked_id?: string
          blocker_id?: string
          created_at?: string
        }
        Relationships: []
      }
      user_combo_streaks: {
        Row: {
          best_combo: number
          combo_count: number
          last_bid_at: string
          stream_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          best_combo?: number
          combo_count?: number
          last_bid_at?: string
          stream_id: string
          user_id: string
        }
        Update: {
          best_combo?: number
          combo_count?: number
          last_bid_at?: string
          stream_id?: string
          user_id?: string
        }
        Relationships: []
      }
      user_crate_state: {
        Row: {
          last_opened_date: string | null
          total_opened: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          last_opened_date?: string | null
          total_opened?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          last_opened_date?: string | null
          total_opened?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_messaging_prefs: {
        Row: {
          last_active_at: string | null
          read_receipts: boolean
          show_presence: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          last_active_at?: string | null
          read_receipts?: boolean
          show_presence?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          last_active_at?: string | null
          read_receipts?: boolean
          show_presence?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_progression: {
        Row: {
          created_at: string
          last_login_date: string | null
          last_watch_date: string | null
          level: number
          lifetime_xp: number
          login_streak: number
          longest_login_streak: number
          total_bids: number
          total_sales: number
          total_wins: number
          updated_at: string
          user_id: string
          watch_streak: number
          xp: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          last_login_date?: string | null
          last_watch_date?: string | null
          level?: number
          lifetime_xp?: number
          login_streak?: number
          longest_login_streak?: number
          total_bids?: number
          total_sales?: number
          total_wins?: number
          updated_at?: string
          user_id: string
          watch_streak?: number
          xp?: number
        }
        Update: {
          created_at?: string
          last_login_date?: string | null
          last_watch_date?: string | null
          level?: number
          lifetime_xp?: number
          login_streak?: number
          longest_login_streak?: number
          total_bids?: number
          total_sales?: number
          total_wins?: number
          updated_at?: string
          user_id?: string
          watch_streak?: number
          xp?: number
        }
        Relationships: []
      }
      user_quest_progress: {
        Row: {
          claimed_at: string | null
          completed_at: string | null
          id: string
          period_key: string
          progress: number
          quest_slug: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          claimed_at?: string | null
          completed_at?: string | null
          id?: string
          period_key: string
          progress?: number
          quest_slug: string
          updated_at?: string
          user_id: string
        }
        Update: {
          claimed_at?: string | null
          completed_at?: string | null
          id?: string
          period_key?: string
          progress?: number
          quest_slug?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_reports: {
        Row: {
          category: string
          created_at: string
          id: string
          reason: string
          reporter_id: string
          reporter_username: string
          resolution_note: string | null
          resolved_at: string | null
          resolved_by: string | null
          status: string
          target_id: string | null
          target_label: string | null
          target_type: string
        }
        ComputedFields: never
        Insert: {
          category?: string
          created_at?: string
          id?: string
          reason: string
          reporter_id: string
          reporter_username: string
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          target_id?: string | null
          target_label?: string | null
          target_type: string
        }
        Update: {
          category?: string
          created_at?: string
          id?: string
          reason?: string
          reporter_id?: string
          reporter_username?: string
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          target_id?: string | null
          target_label?: string | null
          target_type?: string
        }
        Relationships: []
      }
      user_rewards: {
        Row: {
          id: string
          obtained_at: string
          quantity: number
          reward_slug: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          obtained_at?: string
          quantity?: number
          reward_slug: string
          user_id: string
        }
        Update: {
          id?: string
          obtained_at?: string
          quantity?: number
          reward_slug?: string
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
        ComputedFields: never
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
      user_suspensions: {
        Row: {
          active: boolean
          by_admin_id: string
          created_at: string
          expires_at: string | null
          id: string
          reason: string
          type: string
          user_id: string
          username: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          by_admin_id: string
          created_at?: string
          expires_at?: string | null
          id?: string
          reason: string
          type?: string
          user_id: string
          username: string
        }
        Update: {
          active?: boolean
          by_admin_id?: string
          created_at?: string
          expires_at?: string | null
          id?: string
          reason?: string
          type?: string
          user_id?: string
          username?: string
        }
        Relationships: []
      }
      user_ui_prefs: {
        Row: {
          haptics: boolean
          reduce_motion: boolean
          sfx_muted: boolean
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          haptics?: boolean
          reduce_motion?: boolean
          sfx_muted?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          haptics?: boolean
          reduce_motion?: boolean
          sfx_muted?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      username_history: {
        Row: {
          changed_at: string
          changed_by: string | null
          id: string
          initiator_type: string
          investigation_ref: string | null
          new_username: string | null
          old_username: string | null
          reason: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          changed_at?: string
          changed_by?: string | null
          id?: string
          initiator_type?: string
          investigation_ref?: string | null
          new_username?: string | null
          old_username?: string | null
          reason?: string | null
          user_id: string
        }
        Update: {
          changed_at?: string
          changed_by?: string | null
          id?: string
          initiator_type?: string
          investigation_ref?: string | null
          new_username?: string | null
          old_username?: string | null
          reason?: string | null
          user_id?: string
        }
        Relationships: []
      }
      vault_acquisitions: {
        Row: {
          buyer_id: string
          card_id: string
          created_at: string
          id: string
          order_id: string
          seller_id: string | null
          settled_at: string | null
          source_card_id: string | null
          state: string
          unit: number
        }
        ComputedFields: never
        Insert: {
          buyer_id: string
          card_id: string
          created_at?: string
          id?: string
          order_id: string
          seller_id?: string | null
          settled_at?: string | null
          source_card_id?: string | null
          state?: string
          unit: number
        }
        Update: {
          buyer_id?: string
          card_id?: string
          created_at?: string
          id?: string
          order_id?: string
          seller_id?: string | null
          settled_at?: string | null
          source_card_id?: string | null
          state?: string
          unit?: number
        }
        Relationships: []
      }
      vault_card_hearts: {
        Row: {
          card_id: string
          created_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          card_id: string
          created_at?: string
          user_id: string
        }
        Update: {
          card_id?: string
          created_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vault_card_hearts_card_id_fkey"
            columns: ["card_id"]
            isOneToOne: false
            referencedRelation: "vault_cards"
            referencedColumns: ["id"]
          },
        ]
      }
      vault_cards: {
        Row: {
          accept_offers: boolean
          accept_trades: boolean
          ai_image_url: string | null
          ai_suggested_at: string | null
          ai_suggestion: Json | null
          back_image_url: string | null
          card_identity_id: string | null
          category: string | null
          collection_only: boolean
          condition: Database["public"]["Enums"]["card_condition"] | null
          condition_prices: Json | null
          confidence_score: number | null
          confirmed_by: string | null
          created_at: string
          custom_price: number | null
          custom_price_source: string | null
          description: string | null
          enrichment_status: string
          estimated_value: number | null
          grade: string | null
          grade_values: NonNullable<Json>
          graded_price: number | null
          grader: string | null
          grading_cert: string | null
          id: string
          identification_details: NonNullable<Json>
          image_gallery: NonNullable<Json>
          image_source: string | null
          image_url: string | null
          incorrect_price_reported: boolean
          incorrect_price_reported_at: string | null
          is_demo: boolean
          is_graded: boolean
          is_sealed: boolean
          is_sold: boolean
          language: string | null
          last_rescan_at: string | null
          last_sold_price: number | null
          last_valued_at: string | null
          listed_listing_id: string | null
          market_price: number | null
          master_identity_id: string | null
          match_history: NonNullable<Json>
          match_score: number | null
          name: string
          needs_review: boolean
          original_image_url: string | null
          price: number | null
          price_confidence: string | null
          price_high: number | null
          price_is_ai: boolean
          price_locked: boolean
          price_low: number | null
          price_range_high: number | null
          price_range_low: number | null
          price_source: string | null
          price_source_url: string | null
          price_tier: string | null
          price_updated_at: string | null
          pricing_details: NonNullable<Json>
          purchase_date: string | null
          purchase_price: number | null
          purchased_from: string | null
          rarity: string | null
          recent_sales_avg: number | null
          reserved_offer_id: string | null
          review_reason: string | null
          showcase_order: number | null
          sold_at: string | null
          sold_stream_id: string | null
          status: string
          tcg_number: string | null
          tcg_set: string | null
          tcg_year: string | null
          trade_plus_cash: boolean
          user_id: string
          variant: string | null
          visibility: string
          whole_offer_excluded: boolean
          wrong_match_reported_at: string | null
        }
        ComputedFields: never
        Insert: {
          accept_offers?: boolean
          accept_trades?: boolean
          ai_image_url?: string | null
          ai_suggested_at?: string | null
          ai_suggestion?: Json | null
          back_image_url?: string | null
          card_identity_id?: string | null
          category?: string | null
          collection_only?: boolean
          condition?: Database["public"]["Enums"]["card_condition"] | null
          condition_prices?: Json | null
          confidence_score?: number | null
          confirmed_by?: string | null
          created_at?: string
          custom_price?: number | null
          custom_price_source?: string | null
          description?: string | null
          enrichment_status?: string
          estimated_value?: number | null
          grade?: string | null
          grade_values?: NonNullable<Json>
          graded_price?: number | null
          grader?: string | null
          grading_cert?: string | null
          id?: string
          identification_details?: NonNullable<Json>
          image_gallery?: NonNullable<Json>
          image_source?: string | null
          image_url?: string | null
          incorrect_price_reported?: boolean
          incorrect_price_reported_at?: string | null
          is_demo?: boolean
          is_graded?: boolean
          is_sealed?: boolean
          is_sold?: boolean
          language?: string | null
          last_rescan_at?: string | null
          last_sold_price?: number | null
          last_valued_at?: string | null
          listed_listing_id?: string | null
          market_price?: number | null
          master_identity_id?: string | null
          match_history?: NonNullable<Json>
          match_score?: number | null
          name: string
          needs_review?: boolean
          original_image_url?: string | null
          price?: number | null
          price_confidence?: string | null
          price_high?: number | null
          price_is_ai?: boolean
          price_locked?: boolean
          price_low?: number | null
          price_range_high?: number | null
          price_range_low?: number | null
          price_source?: string | null
          price_source_url?: string | null
          price_tier?: string | null
          price_updated_at?: string | null
          pricing_details?: NonNullable<Json>
          purchase_date?: string | null
          purchase_price?: number | null
          purchased_from?: string | null
          rarity?: string | null
          recent_sales_avg?: number | null
          reserved_offer_id?: string | null
          review_reason?: string | null
          showcase_order?: number | null
          sold_at?: string | null
          sold_stream_id?: string | null
          status?: string
          tcg_number?: string | null
          tcg_set?: string | null
          tcg_year?: string | null
          trade_plus_cash?: boolean
          user_id: string
          variant?: string | null
          visibility?: string
          whole_offer_excluded?: boolean
          wrong_match_reported_at?: string | null
        }
        Update: {
          accept_offers?: boolean
          accept_trades?: boolean
          ai_image_url?: string | null
          ai_suggested_at?: string | null
          ai_suggestion?: Json | null
          back_image_url?: string | null
          card_identity_id?: string | null
          category?: string | null
          collection_only?: boolean
          condition?: Database["public"]["Enums"]["card_condition"] | null
          condition_prices?: Json | null
          confidence_score?: number | null
          confirmed_by?: string | null
          created_at?: string
          custom_price?: number | null
          custom_price_source?: string | null
          description?: string | null
          enrichment_status?: string
          estimated_value?: number | null
          grade?: string | null
          grade_values?: NonNullable<Json>
          graded_price?: number | null
          grader?: string | null
          grading_cert?: string | null
          id?: string
          identification_details?: NonNullable<Json>
          image_gallery?: NonNullable<Json>
          image_source?: string | null
          image_url?: string | null
          incorrect_price_reported?: boolean
          incorrect_price_reported_at?: string | null
          is_demo?: boolean
          is_graded?: boolean
          is_sealed?: boolean
          is_sold?: boolean
          language?: string | null
          last_rescan_at?: string | null
          last_sold_price?: number | null
          last_valued_at?: string | null
          listed_listing_id?: string | null
          market_price?: number | null
          master_identity_id?: string | null
          match_history?: NonNullable<Json>
          match_score?: number | null
          name?: string
          needs_review?: boolean
          original_image_url?: string | null
          price?: number | null
          price_confidence?: string | null
          price_high?: number | null
          price_is_ai?: boolean
          price_locked?: boolean
          price_low?: number | null
          price_range_high?: number | null
          price_range_low?: number | null
          price_source?: string | null
          price_source_url?: string | null
          price_tier?: string | null
          price_updated_at?: string | null
          pricing_details?: NonNullable<Json>
          purchase_date?: string | null
          purchase_price?: number | null
          purchased_from?: string | null
          rarity?: string | null
          recent_sales_avg?: number | null
          reserved_offer_id?: string | null
          review_reason?: string | null
          showcase_order?: number | null
          sold_at?: string | null
          sold_stream_id?: string | null
          status?: string
          tcg_number?: string | null
          tcg_set?: string | null
          tcg_year?: string | null
          trade_plus_cash?: boolean
          user_id?: string
          variant?: string | null
          visibility?: string
          whole_offer_excluded?: boolean
          wrong_match_reported_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "vault_cards_master_identity_id_fkey"
            columns: ["master_identity_id"]
            isOneToOne: false
            referencedRelation: "card_identities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vault_cards_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vault_cards_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "v_user_hold_status"
            referencedColumns: ["user_id"]
          },
        ]
      }
      vault_heart_notices: {
        Row: {
          card_id: string
          kind: string
          sent_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          card_id: string
          kind: string
          sent_at?: string
          user_id: string
        }
        Update: {
          card_id?: string
          kind?: string
          sent_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vault_heart_notices_card_id_fkey"
            columns: ["card_id"]
            isOneToOne: false
            referencedRelation: "vault_cards"
            referencedColumns: ["id"]
          },
        ]
      }
      vault_offer_items: {
        Row: {
          card_id: string
          card_name: string
          offer_id: string
        }
        ComputedFields: never
        Insert: {
          card_id: string
          card_name: string
          offer_id: string
        }
        Update: {
          card_id?: string
          card_name?: string
          offer_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vault_offer_items_card_id_fkey"
            columns: ["card_id"]
            isOneToOne: false
            referencedRelation: "vault_cards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vault_offer_items_offer_id_fkey"
            columns: ["offer_id"]
            isOneToOne: false
            referencedRelation: "vault_offers"
            referencedColumns: ["id"]
          },
        ]
      }
      vault_offer_settings: {
        Row: {
          updated_at: string
          user_id: string
          whole_vault_offers: boolean
        }
        ComputedFields: never
        Insert: {
          updated_at?: string
          user_id: string
          whole_vault_offers?: boolean
        }
        Update: {
          updated_at?: string
          user_id?: string
          whole_vault_offers?: boolean
        }
        Relationships: []
      }
      vault_offers: {
        Row: {
          accepted_at: string | null
          amount_cents: number
          buyer_id: string
          counter_cents: number | null
          created_at: string
          expires_at: string
          id: string
          kind: string
          owner_id: string
          paid_at: string | null
          payment_due_at: string | null
          status: string
          turn: string
          updated_at: string
          window_hours: number
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          amount_cents: number
          buyer_id: string
          counter_cents?: number | null
          created_at?: string
          expires_at: string
          id?: string
          kind: string
          owner_id: string
          paid_at?: string | null
          payment_due_at?: string | null
          status?: string
          turn?: string
          updated_at?: string
          window_hours?: number
        }
        Update: {
          accepted_at?: string | null
          amount_cents?: number
          buyer_id?: string
          counter_cents?: number | null
          created_at?: string
          expires_at?: string
          id?: string
          kind?: string
          owner_id?: string
          paid_at?: string | null
          payment_due_at?: string | null
          status?: string
          turn?: string
          updated_at?: string
          window_hours?: number
        }
        Relationships: []
      }
      vault_restore_cases: {
        Row: {
          basis: string | null
          buyer_id: string
          card_id: string
          created_at: string
          decided_at: string | null
          decided_by: string | null
          id: string
          note: string | null
          order_id: string
          owner_id: string
          status: string
          vault_offer_id: string | null
        }
        ComputedFields: never
        Insert: {
          basis?: string | null
          buyer_id: string
          card_id: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          note?: string | null
          order_id: string
          owner_id: string
          status?: string
          vault_offer_id?: string | null
        }
        Update: {
          basis?: string | null
          buyer_id?: string
          card_id?: string
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          note?: string | null
          order_id?: string
          owner_id?: string
          status?: string
          vault_offer_id?: string | null
        }
        Relationships: []
      }
      vault_settings: {
        Row: {
          created_at: string
          updated_at: string
          user_id: string
          visibility: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          updated_at?: string
          user_id: string
          visibility?: string
        }
        Update: {
          created_at?: string
          updated_at?: string
          user_id?: string
          visibility?: string
        }
        Relationships: []
      }
      vault_trade_transfers: {
        Row: {
          created_at: string
          from_owner: string
          id: string
          new_card_id: string
          source_card_id: string
          to_owner: string
          trade_id: string
          trade_item_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          from_owner: string
          id?: string
          new_card_id: string
          source_card_id: string
          to_owner: string
          trade_id: string
          trade_item_id: string
        }
        Update: {
          created_at?: string
          from_owner?: string
          id?: string
          new_card_id?: string
          source_card_id?: string
          to_owner?: string
          trade_id?: string
          trade_item_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vault_trade_transfers_trade_id_fkey"
            columns: ["trade_id"]
            isOneToOne: false
            referencedRelation: "trades"
            referencedColumns: ["id"]
          },
        ]
      }
      vault_value_snapshots: {
        Row: {
          card_count: number
          created_at: string
          id: string
          snapshot_date: string
          total_cost: number
          total_value: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          card_count?: number
          created_at?: string
          id?: string
          snapshot_date?: string
          total_cost?: number
          total_value?: number
          user_id: string
        }
        Update: {
          card_count?: number
          created_at?: string
          id?: string
          snapshot_date?: string
          total_cost?: number
          total_value?: number
          user_id?: string
        }
        Relationships: []
      }
      vehicle_marketplace_control: {
        Row: {
          changed_at: string | null
          changed_by: string | null
          enabled: boolean
          id: boolean
          reason: string | null
        }
        ComputedFields: never
        Insert: {
          changed_at?: string | null
          changed_by?: string | null
          enabled?: boolean
          id?: boolean
          reason?: string | null
        }
        Update: {
          changed_at?: string | null
          changed_by?: string | null
          enabled?: boolean
          id?: boolean
          reason?: string | null
        }
        Relationships: []
      }
      vehicle_marketplace_control_history: {
        Row: {
          changed_at: string
          changed_by: string
          enabled: boolean
          id: number
          reason: string
        }
        ComputedFields: never
        Insert: {
          changed_at?: string
          changed_by: string
          enabled: boolean
          id?: never
          reason: string
        }
        Update: {
          changed_at?: string
          changed_by?: string
          enabled?: boolean
          id?: never
          reason?: string
        }
        Relationships: []
      }
      verification_fund_ledger: {
        Row: {
          actor: string | null
          amount_cents: number
          created_at: string
          id: number
          idempotency_key: string
          kind: string
          note: string | null
          order_id: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          actor?: string | null
          amount_cents: number
          created_at?: string
          id?: never
          idempotency_key: string
          kind: string
          note?: string | null
          order_id?: string | null
          user_id?: string | null
        }
        Update: {
          actor?: string | null
          amount_cents?: number
          created_at?: string
          id?: never
          idempotency_key?: string
          kind?: string
          note?: string | null
          order_id?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      webauthn_challenges: {
        Row: {
          challenge: string
          expires_at: string
          id: string
          origin: string
          purpose: string
          rp_id: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          challenge: string
          expires_at?: string
          id?: string
          origin: string
          purpose: string
          rp_id: string
          user_id?: string | null
        }
        Update: {
          challenge?: string
          expires_at?: string
          id?: string
          origin?: string
          purpose?: string
          rp_id?: string
          user_id?: string | null
        }
        Relationships: []
      }
      webauthn_credentials: {
        Row: {
          counter: number
          created_at: string
          credential_id: string
          id: string
          label: string | null
          last_used_at: string | null
          public_key: string
          transports: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          counter?: number
          created_at?: string
          credential_id: string
          id?: string
          label?: string | null
          last_used_at?: string | null
          public_key: string
          transports?: string | null
          user_id: string
        }
        Update: {
          counter?: number
          created_at?: string
          credential_id?: string
          id?: string
          label?: string | null
          last_used_at?: string | null
          public_key?: string
          transports?: string | null
          user_id?: string
        }
        Relationships: []
      }
      welcome_messages_sent: {
        Row: {
          sent_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          sent_at?: string
          user_id: string
        }
        Update: {
          sent_at?: string
          user_id?: string
        }
        Relationships: []
      }
      wheel_slots: {
        Row: {
          color: string
          created_at: string
          id: string
          image_url: string | null
          is_active: boolean
          label: string
          position: number
          weight: number
          wheel_id: string
        }
        ComputedFields: never
        Insert: {
          color?: string
          created_at?: string
          id?: string
          image_url?: string | null
          is_active?: boolean
          label: string
          position?: number
          weight?: number
          wheel_id: string
        }
        Update: {
          color?: string
          created_at?: string
          id?: string
          image_url?: string | null
          is_active?: boolean
          label?: string
          position?: number
          weight?: number
          wheel_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wheel_slots_wheel_id_fkey"
            columns: ["wheel_id"]
            isOneToOne: false
            referencedRelation: "spin_wheels"
            referencedColumns: ["id"]
          },
        ]
      }
      wheel_spin_draws: {
        Row: {
          ends_at: string
          host_id: string
          id: string
          settled_at: string | null
          slot_id: string
          slot_label: string
          slot_weight: number
          slots: NonNullable<Json>
          spin_id: string | null
          started_at: string
          stream_id: string
          total_weight: number
          triggered_by: string
          wheel_id: string
          winner_id: string | null
          winner_username: string | null
        }
        ComputedFields: never
        Insert: {
          ends_at: string
          host_id: string
          id?: string
          settled_at?: string | null
          slot_id: string
          slot_label: string
          slot_weight: number
          slots: NonNullable<Json>
          spin_id?: string | null
          started_at?: string
          stream_id: string
          total_weight: number
          triggered_by: string
          wheel_id: string
          winner_id?: string | null
          winner_username?: string | null
        }
        Update: {
          ends_at?: string
          host_id?: string
          id?: string
          settled_at?: string | null
          slot_id?: string
          slot_label?: string
          slot_weight?: number
          slots?: NonNullable<Json>
          spin_id?: string | null
          started_at?: string
          stream_id?: string
          total_weight?: number
          triggered_by?: string
          wheel_id?: string
          winner_id?: string | null
          winner_username?: string | null
        }
        Relationships: []
      }
      wheel_spins: {
        Row: {
          created_at: string
          id: string
          slot_id: string | null
          slot_label: string
          stream_id: string
          triggered_by_id: string
          triggered_by_username: string
          wheel_id: string
          winner_id: string | null
          winner_username: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          slot_id?: string | null
          slot_label: string
          stream_id: string
          triggered_by_id: string
          triggered_by_username: string
          wheel_id: string
          winner_id?: string | null
          winner_username: string
        }
        Update: {
          created_at?: string
          id?: string
          slot_id?: string | null
          slot_label?: string
          stream_id?: string
          triggered_by_id?: string
          triggered_by_username?: string
          wheel_id?: string
          winner_id?: string | null
          winner_username?: string
        }
        Relationships: [
          {
            foreignKeyName: "wheel_spins_wheel_id_fkey"
            columns: ["wheel_id"]
            isOneToOne: false
            referencedRelation: "spin_wheels"
            referencedColumns: ["id"]
          },
        ]
      }
      wishlist_items: {
        Row: {
          card_identity_id: string | null
          category: string | null
          created_at: string
          id: string
          image_url: string | null
          last_notified_at: string | null
          max_price: number | null
          name: string
          notes: string | null
          notify_live: boolean
          notify_sale: boolean
          notify_trade: boolean
          set_name: string | null
          tcg_number: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          card_identity_id?: string | null
          category?: string | null
          created_at?: string
          id?: string
          image_url?: string | null
          last_notified_at?: string | null
          max_price?: number | null
          name: string
          notes?: string | null
          notify_live?: boolean
          notify_sale?: boolean
          notify_trade?: boolean
          set_name?: string | null
          tcg_number?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          card_identity_id?: string | null
          category?: string | null
          created_at?: string
          id?: string
          image_url?: string | null
          last_notified_at?: string | null
          max_price?: number | null
          name?: string
          notes?: string | null
          notify_live?: boolean
          notify_sale?: boolean
          notify_trade?: boolean
          set_name?: string | null
          tcg_number?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      withdrawal_alert_reviews: {
        Row: {
          created_at: string
          id: number
          note: string
          ref: string
          reviewed_by: string
          source: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: number
          note: string
          ref: string
          reviewed_by: string
          source: string
        }
        Update: {
          created_at?: string
          id?: number
          note?: string
          ref?: string
          reviewed_by?: string
          source?: string
        }
        Relationships: []
      }
      withdrawal_fee_charges: {
        Row: {
          collected_cents: number
          created_at: string
          environment: string
          fee_cents: number
          gross_cents: number
          method: string
          net_cents: number
          payout_request_id: string
          policy_version: string
          refunded_cents: number
          seller_id: string
          state: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          collected_cents?: number
          created_at?: string
          environment: string
          fee_cents: number
          gross_cents: number
          method: string
          net_cents: number
          payout_request_id: string
          policy_version: string
          refunded_cents?: number
          seller_id: string
          state?: string
          updated_at?: string
        }
        Update: {
          collected_cents?: number
          created_at?: string
          environment?: string
          fee_cents?: number
          gross_cents?: number
          method?: string
          net_cents?: number
          payout_request_id?: string
          policy_version?: string
          refunded_cents?: number
          seller_id?: string
          state?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "withdrawal_fee_charges_policy_version_fkey"
            columns: ["policy_version"]
            isOneToOne: false
            referencedRelation: "withdrawal_fee_policies"
            referencedColumns: ["version"]
          },
        ]
      }
      withdrawal_fee_policies: {
        Row: {
          agreement_version: string | null
          approved_at: string | null
          approved_by: string | null
          basis: string
          collection_method: string | null
          created_at: string
          effective_at: string | null
          instant_bps: number
          note: string | null
          standard_bps: number
          version: string
        }
        ComputedFields: never
        Insert: {
          agreement_version?: string | null
          approved_at?: string | null
          approved_by?: string | null
          basis?: string
          collection_method?: string | null
          created_at?: string
          effective_at?: string | null
          instant_bps: number
          note?: string | null
          standard_bps: number
          version: string
        }
        Update: {
          agreement_version?: string | null
          approved_at?: string | null
          approved_by?: string | null
          basis?: string
          collection_method?: string | null
          created_at?: string
          effective_at?: string | null
          instant_bps?: number
          note?: string | null
          standard_bps?: number
          version?: string
        }
        Relationships: []
      }
      withdrawal_fee_settings: {
        Row: {
          environment: string
          instant_available: boolean
          instant_fee_on: boolean
          policy_version: string | null
          reserve_target_cents: number | null
          standard_fee_on: boolean
          surplus_transfer_on: boolean
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          environment: string
          instant_available?: boolean
          instant_fee_on?: boolean
          policy_version?: string | null
          reserve_target_cents?: number | null
          standard_fee_on?: boolean
          surplus_transfer_on?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          environment?: string
          instant_available?: boolean
          instant_fee_on?: boolean
          policy_version?: string | null
          reserve_target_cents?: number | null
          standard_fee_on?: boolean
          surplus_transfer_on?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "withdrawal_fee_settings_policy_version_fkey"
            columns: ["policy_version"]
            isOneToOne: false
            referencedRelation: "withdrawal_fee_policies"
            referencedColumns: ["version"]
          },
        ]
      }
      withdrawal_fee_settings_history: {
        Row: {
          actor_id: string | null
          after: NonNullable<Json>
          before: NonNullable<Json>
          created_at: string
          environment: string
          id: number
          reason: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          after: NonNullable<Json>
          before: NonNullable<Json>
          created_at?: string
          environment: string
          id?: never
          reason: string
        }
        Update: {
          actor_id?: string | null
          after?: NonNullable<Json>
          before?: NonNullable<Json>
          created_at?: string
          environment?: string
          id?: never
          reason?: string
        }
        Relationships: []
      }
      xp_events: {
        Row: {
          amount: number
          created_at: string
          id: string
          reason: string
          ref_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          id?: string
          reason: string
          ref_id?: string | null
          user_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          reason?: string
          ref_id?: string | null
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      dispute_customer_decisions_view: {
        Row: {
          closure_reason: string | null
          dispute_id: string | null
          dispute_status: string | null
          formally_closed_at: string | null
          initial_awarded_cents: number | null
          initial_decided_at: string | null
          initial_decision_recorded: boolean | null
          initial_outcome: string | null
          initial_requires_return: boolean | null
          initial_summary: string | null
          order_id: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      dispute_staff_summary_view: {
        Row: {
          buyer_appeal_count: number | null
          buyer_appeals_waived: boolean | null
          buyer_id: string | null
          created_at: string | null
          dispute_id: string | null
          investigation_active: boolean | null
          order_id: string | null
          payout_held: boolean | null
          requires_manual_reconciliation: boolean | null
          seller_appeal_count: number | null
          seller_appeals_waived: boolean | null
          seller_id: string | null
          status: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          buyer_appeal_count?: number | null
          buyer_appeals_waived?: boolean | null
          buyer_id?: string | null
          created_at?: string | null
          dispute_id?: string | null
          investigation_active?: boolean | null
          order_id?: string | null
          payout_held?: boolean | null
          requires_manual_reconciliation?: boolean | null
          seller_appeal_count?: number | null
          seller_appeals_waived?: boolean | null
          seller_id?: string | null
          status?: string | null
          updated_at?: string | null
        }
        Update: {
          buyer_appeal_count?: number | null
          buyer_appeals_waived?: boolean | null
          buyer_id?: string | null
          created_at?: string | null
          dispute_id?: string | null
          investigation_active?: boolean | null
          order_id?: string | null
          payout_held?: boolean | null
          requires_manual_reconciliation?: boolean | null
          seller_appeal_count?: number | null
          seller_appeals_waived?: boolean | null
          seller_id?: string | null
          status?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
      founder_bucket_balances: {
        Row: {
          account: string | null
          bucket: string | null
          cents: number | null
          founder_id: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      founder_company_sources: {
        Row: {
          first_at: string | null
          gross_cents: number | null
          order_id: string | null
          provisional_cents: number | null
          reason: string | null
          reconciled_cents: number | null
          reversed_cents: number | null
          side: string | null
          source_founder_id: string | null
          transferred_cents: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      mv_seller_shipping_analytics: {
        Row: {
          avg_hours_label_to_scan: number | null
          avg_hours_paid_to_label: number | null
          avg_hours_scan_to_delivered: number | null
          delivered_count: number | null
          delivery_success_pct: number | null
          late_count: number | null
          late_pct: number | null
          lost_count: number | null
          lost_pct: number | null
          refreshed_at: string | null
          returned_count: number | null
          seller_id: string | null
          total_orders: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      scheduled_job_last_runs: {
        Row: {
          cut_off_24h: number | null
          failures_24h: number | null
          job: string | null
          last_duration_ms: number | null
          last_ok_at: string | null
          last_run_at: string | null
          last_run_ok: boolean | null
          last_started_at: string | null
          max_duration_ms_24h: number | null
          over_5s_24h: number | null
          overlaps_24h: number | null
          repeated_minutes_24h: number | null
          runs_24h: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      seller_offer_risk: {
        Row: {
          auth_failed_30d: number | null
          cancels_30d: number | null
          capture_failed_30d: number | null
          last_event_at: string | null
          spam_30d: number | null
          total_30d: number | null
          user_id: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      stream_supporters: {
        Row: {
          buyer_id: string | null
          buyer_username: string | null
          last_tip_at: string | null
          seller_id: string | null
          stream_id: string | null
          tip_count: number | null
          total_tipped: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      v_seller_available_balance: {
        Row: {
          available_cents: number | null
          eligible_orders: number | null
          seller_id: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      v_user_hold_status: {
        Row: {
          balance_cents: number | null
          balance_owed_cents: number | null
          hold_id: string | null
          opened_at: string | null
          reason: string | null
          risk_flag: boolean | null
          source: Database["public"]["Enums"]["hold_source"] | null
          user_id: string | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      _assert_owner: { Args: Record<PropertyKey, never>; Returns: undefined }
      _bazaar_vault_acquire: { Args: { _order_id: string }; Returns: number }
      _buyer_signal_weight: { Args: { _kind: string }; Returns: number }
      _chat_group_actor: { Args: Record<PropertyKey, never>; Returns: string }
      _chat_group_invite: {
        Args: {
          _actor: string
          _actor_name: string
          _group: string
          _group_name: string
          _target: string
        }
        Returns: string
      }
      _chat_group_invite_block: {
        Args: { _actor: string; _target: string }
        Returns: string
      }
      _chat_group_note: {
        Args: { _group: string; _me: string; _text: string }
        Returns: undefined
      }
      _chat_group_role: {
        Args: { _group: string; _me: string }
        Returns: string
      }
      _listing_boost_guard: {
        Args: { _kind: string; _listing: string; _seller: string }
        Returns: undefined
      }
      _merge_identity_refs: {
        Args: { _survivor: string; _victim: string }
        Returns: undefined
      }
      _private_call_busy: {
        Args: { _except: string; _user: string }
        Returns: boolean
      }
      _private_call_cool: {
        Args: { _call: string; _minutes: number; _user: string }
        Returns: undefined
      }
      _private_call_cooling: {
        Args: { _except: string; _user: string }
        Returns: string
      }
      _private_call_missed: {
        Args: {
          _call: Omit<
            Database["public"]["Tables"]["private_calls"]["Row"],
            Database["public"]["Tables"]["private_calls"]["ComputedFields"]
          >
          _user: string
        }
        Returns: undefined
      }
      _private_call_refusal: {
        Args: {
          _callee: string
          _caller: string
          _group: string
          _kind: string
        }
        Returns: string
      }
      _private_call_restricted: { Args: { _user: string }; Returns: boolean }
      _private_call_settle: { Args: { _call: string }; Returns: undefined }
      _private_call_state: {
        Args: { _call: string; _me: string }
        Returns: Json
      }
      _private_calls_sweep: { Args: { _only_user: string }; Returns: undefined }
      accept_legal_document: {
        Args: {
          _document_type: string
          _user_agent?: string
          _version?: string
        }
        Returns: undefined
      }
      accept_listing_offer: { Args: { _offer_id: string }; Returns: Json }
      accept_message_request: { Args: { _request: string }; Returns: Json }
      accept_required_legal_documents: {
        Args: { _user_agent?: string; _version?: string }
        Returns: Json
      }
      accept_seller_agreement: {
        Args: { _user_agent?: string; _version?: string }
        Returns: Json
      }
      account_deactivate: {
        Args: { _reason?: string; _user: string }
        Returns: Json
      }
      account_deactivation_blockers: {
        Args: { _user: string }
        Returns: string[]
      }
      account_deletion_release_bidder: {
        Args: { _user_id: string }
        Returns: Json
      }
      account_is_deactivated: { Args: { _user: string }; Returns: boolean }
      account_reactivate: { Args: { _user: string }; Returns: Json }
      activate_listing_boost: {
        Args: {
          _amount: number
          _boost_id: string
          _intent: string
          _session: string
        }
        Returns: string
      }
      activity_sign_out: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      add_business_days: {
        Args: { _days: number; _from: string }
        Returns: string
      }
      add_stream_minutes: {
        Args: { _minutes: number; _user_id: string }
        Returns: undefined
      }
      admin_apply_buyer_restriction: {
        Args: {
          _cents_limit?: number
          _expires_at?: string
          _kind: string
          _reason: string
          _user_id: string
        }
        Returns: string
      }
      admin_assign_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _target_user: string
        }
        Returns: undefined
      }
      admin_ban_buyer: {
        Args: { _buyer: string; _notes?: string }
        Returns: undefined
      }
      admin_clear_buyer_restriction: {
        Args: { _restriction_id: string }
        Returns: undefined
      }
      admin_decide_payout_hold: {
        Args: {
          _actor: string
          _decision: string
          _order_id: string
          _reason: string
        }
        Returns: Json
      }
      admin_extend_buyer_restriction: {
        Args: { _buyer: string; _days: number; _notes?: string }
        Returns: undefined
      }
      admin_force_rearm: { Args: { _stream_id: string }; Returns: Json }
      admin_force_seller_reaccept: {
        Args: { _reason?: string; _target_user: string }
        Returns: undefined
      }
      admin_get_signup_stats: {
        Args: Record<PropertyKey, never>
        Returns: {
          last_24h: number
          last_7d: number
          total: number
        }[]
      }
      admin_identity_health: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_list_audit_logs:
        | {
            Args: { _action_filter?: string; _limit?: number }
            Returns: {
              action: string
              actor_id: string
              actor_username: string
              created_at: string
              id: string
              meta: Json
              target_id: string
              target_type: string
            }[]
          }
        | {
            Args: { _action: string; _limit: number; _offset: number }
            Returns: {
              action: string
              actor_id: string
              actor_username: string
              created_at: string
              id: string
              meta: Json
              target_id: string
              target_type: string
            }[]
          }
      admin_list_integrity_alerts: {
        Args: { _limit?: number; _only_unresolved?: boolean }
        Returns: {
          amount_cents: number | null
          created_at: string
          details: NonNullable<Json>
          id: string
          kind: string
          order_id: string | null
          resolved_at: string | null
          resolved_by: string | null
          severity: string
        }[]
        SetofOptions: {
          from: "*"
          to: "financial_integrity_alerts"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      admin_list_platform_revenue: {
        Args: {
          _kind?: Database["public"]["Enums"]["platform_revenue_kind"]
          _limit?: number
          _offset?: number
        }
        Returns: {
          amount_cents: number
          buyer_id: string | null
          created_at: string
          currency: string
          id: string
          kind: Database["public"]["Enums"]["platform_revenue_kind"]
          meta: NonNullable<Json>
          notes: string | null
          order_id: string | null
          seller_id: string | null
          stripe_charge_id: string | null
          stripe_event_id: string | null
          stripe_payment_intent_id: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "platform_revenue"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      admin_list_recent_signups: {
        Args: { _limit?: number }
        Returns: {
          avatar_url: string
          created_at: string
          id: string
          is_seller: boolean
          seller_status: string
          username: string
        }[]
      }
      admin_list_seller_badges: {
        Args: Record<PropertyKey, never>
        Returns: {
          admin_note: string
          admin_state: string
          evaluated_at: string
          metrics: Json
          seller_id: string
          trusted_active: boolean
          trusted_eligible: boolean
          username: string
        }[]
      }
      admin_list_verification_requests: {
        Args: { _limit?: number }
        Returns: {
          avatar_url: string
          created_at: string
          id: string
          live_verified: boolean
          report_count: number
          seller_status: string
          username: string
          verification_reason: string
          verification_requested_at: string
          verification_status: string
          verified_at: string
        }[]
      }
      admin_merge_identities: {
        Args: {
          _actor: string
          _reason?: string
          _survivor: string
          _victims: string[]
        }
        Returns: Json
      }
      admin_override_trust: {
        Args: {
          _frozen: boolean
          _instant_pct: number
          _reason: string
          _user_id: string
        }
        Returns: {
          chargeback_rate_30d: number
          completed_deliveries: number
          dispute_rate_30d: number
          frozen: boolean
          instant_release_pct: number
          manual_override_pct: number | null
          pending_release_pct: number
          risk_flags: NonNullable<Json>
          tier: Database["public"]["Enums"]["seller_trust_tier"]
          updated_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "seller_trust"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      admin_personal_sales_summary: {
        Args: { _since?: string; _until?: string }
        Returns: {
          commission_paid_cents: number
          gross_sales_cents: number
          net_payout_cents: number
          order_count: number
          refunded_cents: number
        }[]
      }
      admin_recanonicalize_identity: {
        Args: {
          _actor: string
          _id: string
          _new_fingerprint: string
          _new_language: string
          _reason?: string
        }
        Returns: Json
      }
      admin_remove_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _target_user: string
        }
        Returns: undefined
      }
      admin_replay_finalize: { Args: { _stream_id: string }; Returns: Json }
      admin_reset_seller_trust: {
        Args: { _reason: string; _user_id: string }
        Returns: {
          chargeback_rate_30d: number
          completed_deliveries: number
          dispute_rate_30d: number
          frozen: boolean
          instant_release_pct: number
          manual_override_pct: number | null
          pending_release_pct: number
          risk_flags: NonNullable<Json>
          tier: Database["public"]["Enums"]["seller_trust_tier"]
          updated_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "seller_trust"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      admin_resolve_integrity_alert: {
        Args: { _alert_id: string }
        Returns: undefined
      }
      admin_revenue_by_period: {
        Args: { _bucket: string; _since?: string; _until?: string }
        Returns: {
          bucket_start: string
          gross_cents: number
          losses_cents: number
          net_cents: number
        }[]
      }
      admin_revenue_by_seller: {
        Args: { _limit?: number; _since?: string; _until?: string }
        Returns: {
          commission_cents: number
          gross_sales_cents: number
          order_count: number
          seller_id: string
          seller_payout_cents: number
          username: string
        }[]
      }
      admin_revenue_by_stream: {
        Args: { _limit?: number; _since?: string; _until?: string }
        Returns: {
          commission_cents: number
          gross_sales_cents: number
          order_count: number
          shipping_cents: number
          stream_id: string
          stream_title: string
        }[]
      }
      admin_revenue_summary: {
        Args: { _since?: string }
        Returns: {
          count: number
          kind: Database["public"]["Enums"]["platform_revenue_kind"]
          total_cents: number
        }[]
      }
      admin_run_financial_reconciliation: {
        Args: { _since?: string }
        Returns: {
          missing_commission: number
          missing_shipping_margin: number
          new_alerts: number
          payout_drift: number
          scanned_orders: number
        }[]
      }
      admin_sales_tax_summary: {
        Args: { _since?: string; _until?: string }
        Returns: {
          all_time_held_cents: number
          collected_cents: number
          division: string
          entry_count: number
          environment: string
          held_cents: number
          refunded_cents: number
        }[]
      }
      admin_set_seller_badge: {
        Args: { _action: string; _note: string; _seller: string }
        Returns: undefined
      }
      admin_set_verification_status: {
        Args: { _reason?: string; _status: string; _target_user: string }
        Returns: undefined
      }
      admin_shipping_margin: {
        Args: { _since?: string; _until?: string }
        Returns: {
          adjustment_fees_cents: number
          adjustment_losses_cents: number
          label_cost_cents: number
          net_shipping_margin_cents: number
          shipping_charged_cents: number
          shipping_gross_margin_cents: number
        }[]
      }
      admin_waive_buyer_restriction: {
        Args: { _buyer: string; _notes?: string }
        Returns: undefined
      }
      advance_payment_recovery: {
        Args: {
          _case_id: string
          _note?: string
          _refund_id?: string
          _refunded_cents?: number
          _to: string
        }
        Returns: Json
      }
      allocate_payout_to_orders: {
        Args: {
          _amount_cents: number
          _completed_at?: string
          _user_id: string
        }
        Returns: undefined
      }
      allocate_seller_tier_commission: {
        Args: {
          _at?: string
          _order_id: string
          _sale_cents: number
          _seller_id: string
        }
        Returns: Json
      }
      allocate_seller_weekly_commission: {
        Args: {
          _at?: string
          _order_id: string
          _sale_cents: number
          _seller_id: string
        }
        Returns: {
          commission_cents: number
          new_cumulative_cents: number
          prior_sales_cents: number
        }[]
      }
      answer_chat_group_invite: {
        Args: { _accept: boolean; _group_id: string }
        Returns: Json
      }
      answer_member_ko: {
        Args: { _accept: boolean; _request: string }
        Returns: {
          created_at: string
          from_avatar_url: string | null
          from_seller_id: string
          from_stream_id: string | null
          from_username: string
          from_viewer_count: number
          id: string
          status: string
          to_seller_id: string
          to_stream_id: string
        }
        SetofOptions: {
          from: "*"
          to: "ko_requests"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      append_dispute_message: {
        Args: { _body: string; _dispute_id: string; _username: string }
        Returns: undefined
      }
      apply_ai_shipment_scan: {
        Args: {
          _carrier?: string
          _code: string
          _confidence?: number
          _kind?: string
          _metadata?: Json
          _suggested_status?: string
        }
        Returns: {
          new_status: string
          order_id: string
          prev_status: string
          result: string
        }[]
      }
      apply_hold_recovery: {
        Args: {
          _gross_cents: number
          _reference_id?: string
          _source?: string
          _user_id: string
        }
        Returns: {
          created_at: string
          deducted_cents: number
          gross_cents: number
          hold_id: string | null
          id: string
          net_released_cents: number
          notes: string | null
          reference_id: string | null
          remaining_owed_cents: number
          source: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "hold_recoveries"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      apply_intro_promo_commission: {
        Args: {
          _at?: string
          _order_id: string
          _sale_cents: number
          _seller_id: string
          _standard_commission_cents: number
        }
        Returns: number
      }
      apply_live_stream_safety: {
        Args: { _stream_id?: string }
        Returns: number
      }
      assess_seller_verification_fee: {
        Args: { _seller: string }
        Returns: Json
      }
      assign_appeal_reviewer: {
        Args: {
          p_appeal_id: string
          p_assignment_reason?: string
          p_reviewer_id: string
        }
        Returns: boolean
      }
      attach_dispute_evidence: {
        Args: { p_dispute_id: string; p_object_path: string }
        Returns: undefined
      }
      award_credits: {
        Args: {
          _amount: number
          _description?: string
          _ref_id?: string
          _source?: string
        }
        Returns: number
      }
      award_xp: {
        Args: { _amount: number; _reason: string; _ref_id?: string }
        Returns: {
          leveled_up: boolean
          new_level: number
          new_xp: number
        }[]
      }
      bazaar_acquire_scan_lease: {
        Args: { p_owner: string; p_seconds: number; p_supplier: string }
        Returns: {
          checkpoint: NonNullable<Json>
          cron_token: string
          current_category_id: string | null
          heartbeat_at: string | null
          last_error: string | null
          last_run_at: string | null
          last_run_processed: number
          lease_owner: string | null
          lease_until: string | null
          status: string
          supplier_id: string
          updated_at: string
        }[]
        SetofOptions: {
          from: "*"
          to: "bazaar_scan_coordinator"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      bazaar_apply_shopify_sync: {
        Args: { _rows: Json; _supplier_id: string }
        Returns: Json
      }
      bazaar_auto_attempt_failed: {
        Args: {
          _error: string
          _retry_minutes: number
          _supplier_order_id: string
        }
        Returns: boolean
      }
      bazaar_auto_begin_place: {
        Args: { _supplier_order_id: string }
        Returns: string
      }
      bazaar_auto_claim: { Args: { _order_id: string }; Returns: string }
      bazaar_auto_confirm_costs: {
        Args: {
          _fee_cents: number
          _payment_intent_id: string
          _supplier_order_id: string
        }
        Returns: boolean
      }
      bazaar_auto_delivered: {
        Args: { _supplier_order_id: string }
        Returns: string
      }
      bazaar_auto_exception: {
        Args: { _code: string; _detail: string; _supplier_order_id: string }
        Returns: boolean
      }
      bazaar_auto_order_open: { Args: { _order_id: string }; Returns: boolean }
      bazaar_auto_payment_confirmed: {
        Args: { _supplier_order_id: string }
        Returns: string
      }
      bazaar_auto_payment_refused: {
        Args: { _code: string; _detail: string; _supplier_order_id: string }
        Returns: boolean
      }
      bazaar_auto_placed: {
        Args: {
          _payment_group_ref: string
          _supplier_order_id: string
          _supplier_order_ref: string
        }
        Returns: string
      }
      bazaar_auto_reserve_payment: {
        Args: {
          _charge_cents: number
          _payment_ref: string
          _supplier_order_id: string
        }
        Returns: string
      }
      bazaar_auto_shipped: {
        Args: {
          _carrier: string
          _supplier_order_id: string
          _tracking: string
        }
        Returns: string
      }
      bazaar_auto_wait: {
        Args: { _minutes: number; _supplier_order_id: string }
        Returns: undefined
      }
      bazaar_claim_credential_refresh: {
        Args: { _owner: string; _supplier: string; _ttl_seconds?: number }
        Returns: boolean
      }
      bazaar_fulfillment_note_exception: {
        Args: {
          _code: string
          _detail: string
          _hold: boolean
          _order_id: string
          _supplier_order_id: string
        }
        Returns: boolean
      }
      bazaar_fulfillment_running: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      bazaar_live_payments_enabled: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      bazaar_mark_delivered: {
        Args: { _order_id: string; _staff: string }
        Returns: string
      }
      bazaar_mark_shipped: {
        Args: {
          _carrier: string
          _order_id: string
          _staff: string
          _tracking: string
        }
        Returns: string
      }
      bazaar_popular_product_ids: {
        Args: { _days?: number; _limit?: number; _supplier_id: string }
        Returns: {
          order_units: number
          product_id: string
          view_count: number
        }[]
      }
      bazaar_public_variant_availability: {
        Args: { _product_ids: string[] }
        Returns: {
          available: boolean
          compare_at_cents: number
          delivery_max_days: number
          delivery_min_days: number
          id: string
          options: Json
          price_cents: number
          product_id: string
          quantity: number
          reason: string
          sku: string
        }[]
      }
      bazaar_record_supplier_capability: {
        Args: {
          _balance_cents: number
          _can_order: boolean
          _can_pay: boolean
          _detail: string
          _supplier_id: string
        }
        Returns: number
      }
      bazaar_refund_begin: {
        Args: {
          _amount_cents: number
          _cancel_order?: boolean
          _order_id: string
          _reason: string
          _staff: string
        }
        Returns: Json
      }
      bazaar_refund_confirm: {
        Args: { _refund_id: string; _stripe_refund_id: string }
        Returns: string
      }
      bazaar_refund_failed: {
        Args: { _message: string; _refund_id: string }
        Returns: undefined
      }
      bazaar_release_order_inventory: {
        Args: { _order_id: string; _target_status?: string }
        Returns: number
      }
      bazaar_release_scan_lease: {
        Args: { p_owner: string; p_supplier: string }
        Returns: boolean
      }
      bazaar_reserve_order_inventory: {
        Args: { _expires_at: string; _order_id: string }
        Returns: boolean
      }
      bazaar_save_scan_progress: {
        Args: {
          p_category_id: string
          p_checkpoint: Json
          p_done: boolean
          p_error: string
          p_owner: string
          p_processed: number
          p_release: boolean
          p_supplier: string
        }
        Returns: boolean
      }
      bazaar_search_product_ids: {
        Args: {
          _department?: string
          _limit?: number
          _offset?: number
          _term: string
        }
        Returns: string[]
      }
      bazaar_settle_order: {
        Args: {
          _amount: number
          _currency: string
          _order_id: string
          _stripe_checkout_session_id: string
          _stripe_payment_intent_id: string
        }
        Returns: string
      }
      bazaar_staff_ok: { Args: { _staff: string }; Returns: boolean }
      bazaar_store_credential_tokens: {
        Args: {
          _access: string
          _access_exp: string
          _key_version?: number
          _owner: string
          _refresh: string
          _refresh_exp: string
          _supplier: string
          _via: string
        }
        Returns: boolean
      }
      bazaar_store_is_active: { Args: { _store: string }; Returns: boolean }
      bazaar_store_role_in: {
        Args: { _roles: string[]; _store: string; _uid: string }
        Returns: boolean
      }
      bazaar_supplier_capability: {
        Args: { _supplier_id: string }
        Returns: {
          balance_cents: number | null
          can_order: boolean
          can_pay: boolean
          checked_at: string
          detail: string
          id: number
          supplier_id: string
        }
        SetofOptions: {
          from: "*"
          to: "bazaar_supplier_capability_checks"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      bazaar_vault_ownership_repair: {
        Args: { _order_id: string }
        Returns: number
      }
      broadcast_viewer_stats: { Args: { _stream_id: string }; Returns: Json }
      bump_combo_streak: {
        Args: { _stream_id: string }
        Returns: {
          best_combo: number
          combo_count: number
        }[]
      }
      bump_login_streak: {
        Args: Record<PropertyKey, never>
        Returns: {
          current_streak: number
          last_login_date: string
          longest_streak: number
        }[]
      }
      bump_quest_progress: {
        Args: { _delta?: number; _slug: string }
        Returns: {
          completed: boolean
          progress: number
          target: number
          xp_awarded: number
        }[]
      }
      buy_live_auction_now: { Args: { _stream_id: string }; Returns: Json }
      buyer_active_restrictions: {
        Args: { _user_id: string }
        Returns: {
          active: boolean
          cents_limit: number | null
          cleared_at: string | null
          cleared_by: string | null
          created_at: string
          created_by: string | null
          expires_at: string | null
          id: string
          kind: string
          reason: string
          user_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "buyer_restrictions"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      buyer_answer_listing_counter: {
        Args: { _agree: boolean; _expected_amount?: number; _offer_id: string }
        Returns: Json
      }
      buyer_can_purchase: {
        Args: { _amount_cents?: number; _user_id: string }
        Returns: boolean
      }
      buyer_counter_listing_offer:
        | { Args: { _amount: number; _offer_id: string }; Returns: Json }
        | {
            Args: { _amount: number; _hours: number; _offer_id: string }
            Returns: Json
          }
      buyer_fee_label: { Args: Record<PropertyKey, never>; Returns: string }
      can_react_to_message: {
        Args: { _message: string; _scope: string; _stream: string }
        Returns: boolean
      }
      can_see_mod_chat: { Args: { _stream_id: string }; Returns: boolean }
      can_view_story: {
        Args: { _story_owner: string; _viewer: string; _visibility: string }
        Returns: boolean
      }
      can_view_stream_presence: {
        Args: { _stream_id: string }
        Returns: boolean
      }
      can_view_vault: {
        Args: { _owner: string; _viewer: string; _visibility: string }
        Returns: boolean
      }
      can_view_vault_owner: {
        Args: { _owner: string; _viewer: string }
        Returns: boolean
      }
      cancel_listing_boost: { Args: { _boost_id: string }; Returns: undefined }
      cancel_unstarted_stream: { Args: { _stream_id: string }; Returns: Json }
      card_set_checklist: {
        Args: { _limit?: number; _set_name: string }
        Returns: {
          image_url: string
          market_value_cents: number
          name: string
          number: string
          rarity: string
        }[]
      }
      change_shop_name: { Args: { _new_name: string }; Returns: Json }
      chat_group_inbox: {
        Args: Record<PropertyKey, never>
        Returns: {
          archived: boolean
          description: string
          group_id: string
          invited_by: string
          last_message: string
          last_message_at: string
          last_sender: string
          member_count: number
          muted: boolean
          name: string
          role: string
          status: string
          unread: number
        }[]
      }
      chat_group_member_limit: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      chat_group_my_status: { Args: { _group: string }; Returns: string }
      chat_group_receipts: {
        Args: { _group_id: string }
        Returns: {
          delivered_at: string
          read_at: string
          user_id: string
        }[]
      }
      chat_pin_message: {
        Args: { _id: string; _pin: boolean }
        Returns: undefined
      }
      chat_remove_message: {
        Args: { _id: string; _reason?: string }
        Returns: undefined
      }
      cj_lookup_take: { Args: Record<PropertyKey, never>; Returns: Json }
      claim_break_slots: {
        Args: { _slot_numbers: number[]; _stream_id: string }
        Returns: {
          claimed_count: number
          order_id: string
          total_amount: number
        }[]
      }
      claim_daily_login: {
        Args: Record<PropertyKey, never>
        Returns: {
          already_claimed: boolean
          streak: number
          xp_awarded: number
        }[]
      }
      claim_free_live_show_boost: {
        Args: { _stream_id: string }
        Returns: {
          created_at: string
          duration_minutes: number
          ends_at: string
          id: string
          seller_id: string
          starts_at: string
          stream_id: string
          week_start: string
        }
        SetofOptions: {
          from: "*"
          to: "live_show_free_boosts"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      claim_live_win_payment: {
        Args: { _buyer_id: string; _order_id: string }
        Returns: boolean
      }
      claim_live_win_payment_v2: {
        Args: { _buyer_id: string; _order_id: string }
        Returns: boolean
      }
      claim_order_return_label: { Args: { _id: string }; Returns: boolean }
      claim_payout: {
        Args: { _id: string }
        Returns: {
          amount_cents: number
          completed_at: string | null
          created_at: string
          failure_reason: string | null
          id: string
          request_key: string | null
          requested_at: string
          reversed_at: string | null
          status: Database["public"]["Enums"]["payout_status"]
          stripe_transfer_id: string | null
          updated_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "payout_requests"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      claim_reward: {
        Args: {
          _context_key?: string
          _context_label?: string
          _def_slug: string
        }
        Returns: {
          badge_slug: string
          credits: number
          description: string
          granted: boolean
          new_balance: number
          title: string
          xp: number
        }[]
      }
      claim_reward_for: {
        Args: {
          _context_key?: string
          _context_label?: string
          _def_slug: string
          _user_id: string
        }
        Returns: {
          badge_slug: string
          credits: number
          description: string
          granted: boolean
          new_balance: number
          title: string
          xp: number
        }[]
      }
      claim_security_request: {
        Args: { _key_hash: string; _max: number; _seconds: number }
        Returns: boolean
      }
      claim_seller_tier_notice: {
        Args: { _kind: string; _ref: string; _seller_id: string }
        Returns: boolean
      }
      clear_hold_admin: {
        Args: { _hold_id: string; _notes?: string; _override?: boolean }
        Returns: {
          balance_owed_cents: number
          cleared_at: string | null
          cleared_by: string | null
          created_at: string
          id: string
          notes: string | null
          opened_at: string
          opened_by: string | null
          reason: string | null
          source: Database["public"]["Enums"]["hold_source"]
          status: Database["public"]["Enums"]["hold_status"]
          updated_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "account_holds"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      clear_live_chat_note: { Args: { _id: string }; Returns: undefined }
      close_dispute_formal: {
        Args: { p_closure_reason: string; p_dispute_id: string }
        Returns: string
      }
      comm_chat_restricted: {
        Args: { _stream: string; _user: string }
        Returns: boolean
      }
      comm_receipts_on: { Args: { _user: string }; Returns: boolean }
      comm_safety_flag: { Args: { _content: string }; Returns: string }
      comm_users_blocked: { Args: { _a: string; _b: string }; Returns: boolean }
      community_activity_current: {
        Args: {
          _post: Omit<
            Database["public"]["Tables"]["posts"]["Row"],
            Database["public"]["Tables"]["posts"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      community_activity_preference: {
        Args: { _kind: string; _owner: string }
        Returns: boolean
      }
      community_listing_feed_visible: {
        Args: {
          _row: Omit<
            Database["public"]["Tables"]["listings"]["Row"],
            Database["public"]["Tables"]["listings"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      community_listing_public: {
        Args: {
          _row: Omit<
            Database["public"]["Tables"]["listings"]["Row"],
            Database["public"]["Tables"]["listings"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      community_listing_sold: {
        Args: {
          _row: Omit<
            Database["public"]["Tables"]["listings"]["Row"],
            Database["public"]["Tables"]["listings"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      community_vault_open: { Args: { _owner: string }; Returns: boolean }
      compensation_balance: {
        Args: { _user: string }
        Returns: {
          available_cents: number
          credited_cents: number
          redeemed_cents: number
          reserved_cents: number
          restored_cents: number
        }[]
      }
      compensation_credit: {
        Args: {
          _cents: number
          _key: string
          _source_id: string
          _source_type: string
          _user: string
        }
        Returns: undefined
      }
      compensation_release: { Args: { _reference: string }; Returns: number }
      compensation_reserve: {
        Args: { _cents: number; _reference: string; _user: string }
        Returns: number
      }
      compensation_restore: {
        Args: { _cents: number; _key: string; _reference: string }
        Returns: number
      }
      compensation_settle: {
        Args: { _final_cents?: number; _reference: string }
        Returns: number
      }
      complete_payout: {
        Args: { _id: string; _transfer_id: string }
        Returns: {
          amount_cents: number
          completed_at: string | null
          created_at: string
          failure_reason: string | null
          id: string
          request_key: string | null
          requested_at: string
          reversed_at: string | null
          status: Database["public"]["Enums"]["payout_status"]
          stripe_transfer_id: string | null
          updated_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "payout_requests"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      complete_reopened_investigation: {
        Args: {
          p_corrective_action: string
          p_dispute_id: string
          p_findings: string
          p_reopening_id: string
        }
        Returns: string
      }
      compute_buyer_fee_cents: {
        Args: {
          _buyer_id: string
          _default_cents?: number
          _stream_id: string
          _threshold?: number
        }
        Returns: number
      }
      compute_card_key: {
        Args: { _name: string; _number: string; _set: string }
        Returns: string
      }
      compute_platform_available: {
        Args: Record<PropertyKey, never>
        Returns: {
          available_cents: number
          net_earnings_cents: number
          payouts_completed_cents: number
          payouts_pending_cents: number
        }[]
      }
      compute_seller_payable: {
        Args: { _user_id: string }
        Returns: {
          available_cents: number
          frozen: boolean
          in_flight_cents: number
          instant_pct: number
          locked_cents: number
          owed_cents: number
          payable_cents: number
          pending_cents: number
          tier: Database["public"]["Enums"]["seller_trust_tier"]
        }[]
      }
      compute_trusted_seller_metrics: {
        Args: { _seller: string }
        Returns: Json
      }
      confirm_envelope_received: {
        Args: { _buyer: string; _order_id: string }
        Returns: Json
      }
      confirm_live_stream_active: {
        Args: { _stream_id: string }
        Returns: undefined
      }
      confirm_pickup_handoff: {
        Args: { _code: string; _order_id: string; _seller: string }
        Returns: Json
      }
      create_chat_group: {
        Args: { _description: string; _member_ids: string[]; _name: string }
        Returns: Json
      }
      create_giveaway_order: { Args: { _giveaway_id: string }; Returns: string }
      create_paid_listing_boost: {
        Args: {
          _environment: string
          _hours: number
          _listing_id: string
          _package: string
          _seller: string
        }
        Returns: {
          amount_cents: number
          cancelled_by: string | null
          created_at: string
          ends_at: string | null
          environment: string
          hours: number
          id: string
          kind: string
          listing_id: string
          package_key: string
          seller_id: string
          starts_at: string | null
          status: string
          stripe_checkout_session_id: string | null
          stripe_payment_intent_id: string | null
          weight: number
        }
        SetofOptions: {
          from: "*"
          to: "listing_boosts"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      create_vault_offer: {
        Args: {
          _amount_cents: number
          _card_id: string
          _hours?: number
          _owner: string
        }
        Returns: Json
      }
      credit_fund_begin: {
        Args: {
          _account: string
          _adjustment: string
          _environment: string
          _worker: string
        }
        Returns: Json
      }
      credit_fund_confirm: {
        Args: {
          _account: string
          _adjustment: string
          _amount_cents: number
          _livemode: boolean
          _transfer_id: string
        }
        Returns: Json
      }
      credit_fund_failed: {
        Args: { _adjustment: string; _certain: boolean; _error: string }
        Returns: undefined
      }
      credit_fund_reversed: {
        Args: {
          _adjustment: string
          _amount_cents: number
          _reason: string
          _reversal_id: string
        }
        Returns: Json
      }
      decide_giveaway_redraw: {
        Args: { _approve: boolean; _note: string; _request_id: string }
        Returns: Json
      }
      decide_listing_review: {
        Args: { _approve: boolean; _check: string }
        Returns: Json
      }
      decide_order_return: {
        Args: { _decision: string; _id: string; _note?: string }
        Returns: boolean
      }
      decide_seller_postage: {
        Args: {
          _actor: string
          _amount_cents: number
          _charge: string
          _note: string
        }
        Returns: Json
      }
      decide_seller_vip_review: {
        Args: {
          _action: string
          _admin_id: string
          _reason: string
          _review_id: string
        }
        Returns: {
          active_disputes_count: number
          created_at: string
          delivered_orders_count: number
          delivery_performance_pct: number
          disputed_excluded_cents: number
          eligible_vip_sales_cents: number
          id: string
          last_calculated_at: string
          notes: string | null
          pending_delivery_cents: number
          potential_vip_rebate_cents: number
          rejection_reason: string | null
          review_deadline: string
          reviewed_at: string | null
          reviewed_by: string | null
          seller_id: string
          standard_commission_cents: number
          status: string
          total_orders_count: number
          total_paid_sales_cents: number
          updated_at: string
          verified_delivered_cents: number
          week_end: string
          week_start: string
        }
        SetofOptions: {
          from: "*"
          to: "seller_weekly_vip_reviews"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      delete_chat_group_message: {
        Args: { _message_id: string }
        Returns: Json
      }
      delete_member_media: {
        Args: {
          _id: string
          _origin_bucket?: string
          _origin_path?: string
          _user: string
        }
        Returns: boolean
      }
      dismiss_break_wheel: {
        Args: { _draw_id: string; _stream_id: string }
        Returns: Json
      }
      dispute_caller_role: {
        Args: {
          p_dispute: Omit<
            Database["public"]["Tables"]["disputes"]["Row"],
            Database["public"]["Tables"]["disputes"]["ComputedFields"]
          >
        }
        Returns: string
      }
      dispute_evidence_closes_at: {
        Args: { _dispute: string }
        Returns: string
      }
      dispute_seller_postage: {
        Args: { _charge: string; _note: string }
        Returns: undefined
      }
      dm_edit: { Args: { _content: string; _id: string }; Returns: undefined }
      dm_is_participant: { Args: { _message: string }; Returns: boolean }
      dm_mark_delivered: { Args: Record<PropertyKey, never>; Returns: number }
      dm_mark_read: { Args: { _other: string }; Returns: undefined }
      dm_presence: {
        Args: { _ids: string[] }
        Returns: {
          last_active_at: string
          online: boolean
          user_id: string
        }[]
      }
      dm_receipts_pair: { Args: { _a: string; _b: string }; Returns: boolean }
      dm_unsend: { Args: { _id: string }; Returns: undefined }
      draw_giveaway_winner: { Args: { _giveaway_id: string }; Returns: Json }
      early_member_assign: {
        Args: { _basis?: string; _user: string }
        Returns: number
      }
      early_member_badges: {
        Args: { _ids: string[] }
        Returns: {
          member_no: number
          tier: string
          user_id: string
        }[]
      }
      early_member_check: { Args: Record<PropertyKey, never>; Returns: number }
      early_member_eligible: { Args: { _user: string }; Returns: boolean }
      early_member_exclude: {
        Args: { _actor: string; _note?: string; _reason: string; _user: string }
        Returns: Json
      }
      early_member_is_owner: { Args: { _user: string }; Returns: boolean }
      early_member_open: { Args: { _actor: string }; Returns: Json }
      early_member_revoke: {
        Args: { _actor: string; _member_no: number; _reason: string }
        Returns: Json
      }
      early_member_tier: { Args: { _no: number }; Returns: string }
      early_member_tier_name: { Args: { _tier: string }; Returns: string }
      edit_chat_group_message: {
        Args: { _content: string; _message_id: string }
        Returns: Json
      }
      enforce_late_shipments: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      escalate_order_return: { Args: { _id: string }; Returns: boolean }
      evaluate_trusted_seller: { Args: { _seller: string }; Returns: boolean }
      exclude_order_from_seller_risk: {
        Args: { _kind: string; _order: string; _reason: string }
        Returns: string
      }
      expire_listing_boosts: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      expire_listing_negotiations: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      expire_unpaid_live_win: {
        Args: { _order_id: string; _provider_clear?: boolean }
        Returns: Json
      }
      expire_unpaid_vault_offers: { Args: { _limit?: number }; Returns: Json }
      extend_flex_live_session: {
        Args: { _stream_id: string }
        Returns: string
      }
      fail_payout: {
        Args: { _id: string; _reason: string }
        Returns: {
          amount_cents: number
          completed_at: string | null
          created_at: string
          failure_reason: string | null
          id: string
          request_key: string | null
          requested_at: string
          reversed_at: string | null
          status: Database["public"]["Enums"]["payout_status"]
          stripe_transfer_id: string | null
          updated_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "payout_requests"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      fee_week_start: { Args: { _at: string }; Returns: string }
      finalize_auction_round: { Args: { _stream_id: string }; Returns: Json }
      follow_list_visibility: { Args: { _user_id: string }; Returns: Json }
      following_stores_cards: {
        Args: { _me: string }
        Returns: {
          created_at: string
          detail: Json
          href: string
          id: string
          image: string
          item_count: number
          items: Json
          kind: string
          seller_id: string
          title: string
        }[]
      }
      following_stores_feed: {
        Args: { _filter?: string; _limit?: number }
        Returns: Json
      }
      following_stores_list: { Args: Record<PropertyKey, never>; Returns: Json }
      following_stores_mark_seen: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      following_stores_unread: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      founder_agreement_in_force: { Args: { _at: string }; Returns: number }
      founder_agreement_ok: {
        Args: { _at: string; _founder: string }
        Returns: boolean
      }
      founder_answer_invite: {
        Args: {
          _accept: boolean
          _agreement_version: number
          _at?: string
          _evidence?: Json
          _keys: string[]
          _linked: string[]
          _user: string
        }
        Returns: Json
      }
      founder_apply: {
        Args: {
          _agreement_version: number
          _at?: string
          _evidence?: Json
          _keys: string[]
          _linked: string[]
          _message: string
          _user: string
        }
        Returns: Json
      }
      founder_apply_terminations: { Args: { _at?: string }; Returns: number }
      founder_attribute: {
        Args: {
          _at?: string
          _code: string
          _identity_keys: string[]
          _linked: string[]
          _referred: string
        }
        Returns: Json
      }
      founder_balance: {
        Args: { _account: string; _bucket: string; _founder: string }
        Returns: number
      }
      founder_can_earn: {
        Args: { _at: string; _founder: string }
        Returns: boolean
      }
      founder_cap_cents: { Args: { _founder: string }; Returns: number }
      founder_company_position: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      founder_company_transfer: {
        Args: {
          _actor: string
          _amount: number
          _idem: string
          _provider_ref?: string
          _reason: string
          _simulate: boolean
        }
        Returns: Json
      }
      founder_daily_reconcile: { Args: { _at?: string }; Returns: Json }
      founder_decide_agreement: {
        Args: {
          _at?: string
          _decision: string
          _evidence: Json
          _founder: string
          _version: number
        }
        Returns: Json
      }
      founder_decide_application: {
        Args: {
          _actor: string
          _application: string
          _at?: string
          _cap?: number
          _classification?: string
          _decision: string
          _reason: string
        }
        Returns: Json
      }
      founder_enroll: {
        Args: {
          _agreement_version: number
          _application: string
          _approved_by: string
          _at: string
          _cap: number
          _classification: string
          _evidence: Json
          _keys: string[]
          _linked: string[]
          _user: string
        }
        Returns: Json
      }
      founder_evaluate_month: {
        Args: { _month: string; _now?: string }
        Returns: number
      }
      founder_inactivity_sweep: { Args: { _at?: string }; Returns: number }
      founder_integrity: { Args: Record<PropertyKey, never>; Returns: Json }
      founder_invite: {
        Args: {
          _actor: string
          _at?: string
          _cap: number
          _classification: string
          _reason: string
          _user: string
        }
        Returns: Json
      }
      founder_join: {
        Args: {
          _agreement_version: number
          _at?: string
          _evidence?: Json
          _identity_keys: string[]
          _linked: string[]
          _user_id: string
        }
        Returns: Json
      }
      founder_ledger_hash_text: {
        Args: {
          r: Omit<
            Database["public"]["Tables"]["founder_ledger"]["Row"],
            Database["public"]["Tables"]["founder_ledger"]["ComputedFields"]
          >
        }
        Returns: string
      }
      founder_ledger_verify: { Args: Record<PropertyKey, never>; Returns: Json }
      founder_log: {
        Args: {
          _action: string
          _actor: string
          _details: Json
          _target: string
        }
        Returns: undefined
      }
      founder_month: { Args: { _at: string }; Returns: string }
      founder_month_earned: {
        Args: { _founder: string; _month: string }
        Returns: number
      }
      founder_month_metrics: {
        Args: { _founder: string; _month: string; _upto: string }
        Returns: Json
      }
      founder_month_start: { Args: { _month: string }; Returns: string }
      founder_notify: {
        Args: {
          _body: string
          _effective: string
          _founder: string
          _kind: string
          _month: string
        }
        Returns: number
      }
      founder_order_facts: { Args: { _order_id: string }; Returns: Json }
      founder_owner_action: {
        Args: {
          _action: string
          _actor: string
          _at?: string
          _founder: string
          _reason: string
        }
        Returns: Json
      }
      founder_owner_manage: {
        Args: {
          _action: string
          _actor: string
          _at?: string
          _founder: string
          _reason: string
          _value?: Json
        }
        Returns: Json
      }
      founder_post: {
        Args: {
          _account: string
          _actor?: string
          _amount: number
          _founder: string
          _from: string
          _idem: string
          _kind: string
          _month: string
          _order: string
          _provider_ref?: string
          _reason: string
          _side: string
          _source: string
          _to: string
          _transfer?: string
          _withdrawal?: string
        }
        Returns: undefined
      }
      founder_publish_agreement: {
        Args: {
          _actor: string
          _body: string
          _effective_at: string
          _now?: string
          _title: string
        }
        Returns: Json
      }
      founder_reconcile_sale: {
        Args: { _at?: string; _order_id: string }
        Returns: string
      }
      founder_record_sale: {
        Args: { _at?: string; _order_id: string }
        Returns: string
      }
      founder_related: {
        Args: { _founder: string; _other: string }
        Returns: boolean
      }
      founder_release_due: { Args: { _at?: string }; Returns: number }
      founder_request_withdrawal: {
        Args: {
          _amount: number
          _founder: string
          _idem: string
          _simulated?: boolean
        }
        Returns: Json
      }
      founder_set_enrollment: {
        Args: { _actor: string; _patch: Json; _reason: string }
        Returns: Json
      }
      founder_set_settings: {
        Args: { _actor: string; _patch: Json; _reason: string }
        Returns: Json
      }
      founder_set_status: {
        Args: {
          _actor: string
          _effective: string
          _founder: string
          _month: string
          _reason: string
          _to: string
        }
        Returns: undefined
      }
      founder_settle_withdrawal: {
        Args: {
          _actor: string
          _id: string
          _outcome: string
          _provider_ref: string
        }
        Returns: Json
      }
      founder_side: {
        Args: {
          _buyer: string
          _days: number
          _paid: string
          _ref: Omit<
            Database["public"]["Tables"]["founder_referrals"]["Row"],
            Database["public"]["Tables"]["founder_referrals"]["ComputedFields"]
          >
          _seller: string
          _side: string
        }
        Returns: string
      }
      founder_status_at: {
        Args: { _at: string; _founder: string }
        Returns: string
      }
      founder_tell_member: {
        Args: { _body: string; _link: string; _user: string }
        Returns: undefined
      }
      founder_tell_owners: { Args: { _body: string }; Returns: undefined }
      founder_tier: { Args: { _no: number }; Returns: string }
      founder_tier_bps: { Args: { _tier: string }; Returns: number }
      founder_tier_spins: { Args: { _tier: string }; Returns: number }
      founder_try_reactivate: {
        Args: { _at: string; _founder: string }
        Returns: boolean
      }
      founder_void_referral: {
        Args: {
          _actor: string
          _at?: string
          _reason: string
          _referred: string
          _status: string
        }
        Returns: number
      }
      founder_withdraw_application: {
        Args: { _at?: string; _user: string }
        Returns: Json
      }
      fulfill_marketplace_payment_atomic: {
        Args: {
          _amount_cents: number
          _buyer: string
          _charge: string
          _event_id: string
          _event_type: string
          _intl_fee_cents?: number
          _order_ids: string[]
          _pi: string
          _seller: string
        }
        Returns: Json
      }
      generate_public_id: { Args: Record<PropertyKey, never>; Returns: string }
      get_buyer_completed_count: { Args: { _user: string }; Returns: number }
      get_buyer_private_insights: { Args: { _user_id: string }; Returns: Json }
      get_buyer_public_badges: {
        Args: { _user_id: string }
        Returns: {
          badge: string
          label: string
          tier: string
        }[]
      }
      get_buyer_reputation: {
        Args: { _user_id: string }
        Returns: {
          account_age_days: number
          avg_payment_minutes: number
          bid_restricted_until: string
          cancellation_rate: number
          chargeback_count: number
          completed_purchases: number
          last_active_at: string
          paid_orders: number
          payment_success_rate: number
          refund_rate: number
          unpaid_strikes: number
          unpaid_wins: number
          unresolved_payments: number
        }[]
      }
      get_follow_counts: {
        Args: { _user: string }
        Returns: {
          followers: number
          following: number
        }[]
      }
      get_my_trusted_progress: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_notify_targets: {
        Args: { _category: string; _user_ids: string[] }
        Returns: {
          allow_push: boolean
          user_id: string
        }[]
      }
      get_paid_break_slots: {
        Args: { _stream_id: string }
        Returns: {
          amount: number
          assigned_at: string | null
          buyer_id: string
          buyer_username: string
          character_label: string | null
          created_at: string
          held_until: string | null
          id: string
          order_id: string | null
          released_at: string | null
          slot_number: number | null
          stream_id: string
          team_label: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "break_slots"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      get_profile_badges: {
        Args: { _user_id: string }
        Returns: {
          badge: string
          label: string
          tier: string
        }[]
      }
      get_public_recently_sold_v2: {
        Args: { _category?: string; _channel?: string; _limit?: number }
        Returns: {
          category: string
          channel: string
          image_url: string
          item_condition: string
          purchasable: boolean
          sale_ref: string
          sold_at: string
          sold_price_cents: number
          title: string
        }[]
      }
      get_seller_badges: {
        Args: { _seller_id: string }
        Returns: {
          badge: string
          label: string
          tier: string
        }[]
      }
      get_seller_completed_count: { Args: { _user: string }; Returns: number }
      get_seller_recent_reviews: {
        Args: { _limit?: number; _seller_id: string }
        Returns: {
          accuracy_rating: number
          buyer_id: string
          buyer_response: Json
          buyer_username: string
          comment: string
          communication_rating: number
          created_at: string
          id: string
          photo_urls: string[]
          rating: number
          seller_response: Json
          shipping_rating: number
          verified_live_auction: boolean
          verified_purchase: boolean
        }[]
      }
      get_seller_response_badges: {
        Args: { _seller_id: string }
        Returns: {
          badge: string
          label: string
          tier: string
        }[]
      }
      get_seller_shipping_cap: { Args: { _user: string }; Returns: number }
      get_seller_stats: {
        Args: { _seller_id: string }
        Returns: {
          avg_accuracy_rating: number
          avg_communication_rating: number
          avg_rating: number
          avg_response_minutes: number
          avg_shipping_days: number
          avg_shipping_rating: number
          cancel_rate: number
          completed_sales: number
          late_rate: number
          on_time_rate: number
          refund_rate: number
          response_rate: number
          review_count: number
          success_rate: number
          total_sales: number
        }[]
      }
      get_winner_shipping: {
        Args: { p_stream_id: string; p_winner_id: string }
        Returns: {
          address_city: string
          address_country: string
          address_line1: string
          address_state: string
          address_zip: string
          full_name: string
          phone: string
        }[]
      }
      giveaway_entry_count: { Args: { _giveaway_id: string }; Returns: number }
      giveaway_redraw_can_approve: {
        Args: { _user_id: string }
        Returns: boolean
      }
      giveaway_redraw_notice: {
        Args: {
          _about: string
          _body: string
          _link: string
          _type: string
          _user_id: string
        }
        Returns: Json
      }
      grant_user_xp: {
        Args: {
          _amount: number
          _reason: string
          _ref_id?: string
          _user_id: string
        }
        Returns: undefined
      }
      has_active_hold: { Args: { _user_id: string }; Returns: boolean }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      intro_promo_completed_sales: {
        Args: { _at?: string; _enrollment_id: string }
        Returns: number
      }
      intro_promo_eligibility: {
        Args: { _linked?: string[]; _user_id: string }
        Returns: string[]
      }
      intro_promo_finalize: {
        Args: { _order_id: string; _paid_at: string }
        Returns: number
      }
      intro_promo_link_account: {
        Args: { _enrollment_id: string; _source: string; _user_id: string }
        Returns: boolean
      }
      intro_promo_open: {
        Args: { _at?: string; _enrollment_id: string }
        Returns: boolean
      }
      intro_promo_progress: {
        Args: { _at?: string; _seller_id: string }
        Returns: Json
      }
      intro_promo_rate_bps: {
        Args: { _at?: string; _seller_id: string }
        Returns: number
      }
      intro_promo_release_reservation: {
        Args: { _order_id: string; _reason: string }
        Returns: boolean
      }
      intro_promo_start_clock: {
        Args: { _order_id: string; _paid_at: string }
        Returns: string
      }
      invite_to_chat_group: {
        Args: { _group_id: string; _user_id: string }
        Returns: Json
      }
      is_bazaar_admin: { Args: { _uid: string }; Returns: boolean }
      is_bid_blocked: {
        Args: { _stream_id: string; _user_id: string }
        Returns: boolean
      }
      is_bid_restricted: { Args: { _user: string }; Returns: boolean }
      is_in_quiet_hours: { Args: { _user_id: string }; Returns: boolean }
      is_management_follow: {
        Args: { _manager: string; _member: string }
        Returns: boolean
      }
      is_official_account: { Args: { _user_id: string }; Returns: boolean }
      is_seller_verified: { Args: { _user_id: string }; Returns: boolean }
      is_server_age_verified: { Args: { _uid: string }; Returns: boolean }
      is_staff_member: { Args: { _user_id: string }; Returns: boolean }
      is_staff_viewer: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_stream_staff: {
        Args: { _stream_id: string; _user: string }
        Returns: boolean
      }
      is_user_suspended: { Args: { _user_id: string }; Returns: boolean }
      ko_recipient_people: {
        Args: { _ids: string[] }
        Returns: {
          avatar_url: string
          id: string
          username: string
        }[]
      }
      leave_chat_group: { Args: { _group_id: string }; Returns: Json }
      lift_payout_restriction: {
        Args: {
          _note: string
          _restriction: string
          _seller: string
          _staff: string
        }
        Returns: undefined
      }
      list_followers: {
        Args: { _user: string }
        Returns: {
          avatar_url: string
          id: string
          seller_status: string
          username: string
        }[]
      }
      list_following: {
        Args: { _user: string }
        Returns: {
          avatar_url: string
          id: string
          seller_status: string
          username: string
        }[]
      }
      list_public_upcoming_queue: {
        Args: { _stream_id: string }
        Returns: {
          description: string
          id: string
          image_url: string
          position: number
          starting_bid: number
          stream_id: string
          title: string
        }[]
      }
      list_stream_moderators: {
        Args: { _stream_id: string }
        Returns: {
          mod_user_id: string
          mod_username: string
        }[]
      }
      listing_has_bids: { Args: { _listing_id: string }; Returns: boolean }
      listing_has_live_bid: { Args: { _listing_id: string }; Returns: boolean }
      listing_offer_window: { Args: { _offer_id: string }; Returns: string }
      listing_reads_as_vehicle: {
        Args: {
          _department: string
          _description: string
          _details: Json
          _title: string
        }
        Returns: boolean
      }
      listing_sales_paused: { Args: { _listing: string }; Returns: boolean }
      listing_units_free: { Args: { _listing_id: string }; Returns: number }
      live_bidding_paused: { Args: { _stream_id: string }; Returns: boolean }
      live_checkout_bid_refusal: {
        Args: { _stream_id: string; _user_id: string }
        Returns: string
      }
      live_checkout_claim: {
        Args: { _seconds?: number; _session: string; _token: string }
        Returns: boolean
      }
      live_checkout_unclaim: {
        Args: { _session: string; _token: string }
        Returns: undefined
      }
      live_evidence_approve_video_deletion: {
        Args: { _justification: string; _request_id: string }
        Returns: string
      }
      live_evidence_cases: { Args: { _order_id: string }; Returns: Json }
      live_evidence_claim_video_deletion: {
        Args: { _evidence_id: string; _mode: string; _request_id: string }
        Returns: Json
      }
      live_evidence_confirm_playback: {
        Args: {
          _evidence_id: string
          _flags: string[]
          _seller: string
          _sha256: string
        }
        Returns: Json
      }
      live_evidence_delivery_confirmed_at: {
        Args: { _order_id: string }
        Returns: string
      }
      live_evidence_fail: {
        Args: {
          _final: boolean
          _kind: string
          _order_id: string
          _reason: string
          _seller: string
          _source: string
        }
        Returns: Json
      }
      live_evidence_finish_video_deletion: {
        Args: { _evidence_id: string }
        Returns: Json
      }
      live_evidence_is_approver: { Args: { _user: string }; Returns: boolean }
      live_evidence_place_hold: {
        Args: { _order_id: string; _reason: string; _type: string }
        Returns: string
      }
      live_evidence_record: {
        Args: {
          _bytes: number
          _captured_at: string
          _content_type: string
          _duration_ms: number
          _flags: string[]
          _kind: string
          _order_id: string
          _path: string
          _seller: string
          _sha256: string
          _source: string
        }
        Returns: Json
      }
      live_evidence_refresh_summary: {
        Args: { _order_id: string }
        Returns: undefined
      }
      live_evidence_reject_video_deletion: {
        Args: { _note: string; _request_id: string }
        Returns: undefined
      }
      live_evidence_release_hold: {
        Args: { _hold_id: string; _note: string }
        Returns: undefined
      }
      live_evidence_request_video_deletion: {
        Args: { _justification: string; _order_id: string }
        Returns: string
      }
      live_evidence_retention_candidates: {
        Args: { _limit: number }
        Returns: {
          evidence_id: string
          mode: string
          request_id: string
        }[]
      }
      live_evidence_sweep_missing: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      live_evidence_viewer_role: {
        Args: { _order_id: string; _viewer: string }
        Returns: string
      }
      live_show_free_boost_status: {
        Args: { _stream_id: string }
        Returns: Json
      }
      live_stream_viewer_counts: {
        Args: { _stream_ids: string[] }
        Returns: {
          stream_id: string
          viewers: number
        }[]
      }
      live_test_account_set: {
        Args: { _account: string; _on: boolean }
        Returns: Json
      }
      live_test_accounts_list: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      live_test_actor_role: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      lock_order_funds: {
        Args: { _notes?: string; _order_id: string; _reason: string }
        Returns: {
          amount_cents: number
          created_at: string
          id: string
          notes: string | null
          order_id: string
          reason: string
          released_at: string | null
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "payout_locks"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      log_account_event: {
        Args: {
          _actor_user_id?: string
          _details?: Json
          _dispute_id?: string
          _event_type: Database["public"]["Enums"]["audit_event_type"]
          _evidence_id?: string
          _order_id?: string
          _payment_intent_id?: string
          _payout_id?: string
          _report_id?: string
          _severity?: Database["public"]["Enums"]["audit_severity"]
          _stream_id?: string
          _subject_user_id: string
          _summary: string
        }
        Returns: string
      }
      log_admin_action: {
        Args: {
          _action: string
          _after?: Json
          _before?: Json
          _reason?: string
          _subject_user_id?: string
          _target_id?: string
          _target_table?: string
        }
        Returns: string
      }
      log_audit_event: {
        Args: {
          _action: string
          _ip_hash?: string
          _meta?: Json
          _target_id?: string
          _target_type?: string
          _user_agent?: string
        }
        Returns: string
      }
      log_platform_revenue: {
        Args: {
          _amount_cents: number
          _buyer_id?: string
          _kind: Database["public"]["Enums"]["platform_revenue_kind"]
          _meta?: Json
          _notes?: string
          _order_id?: string
          _seller_id?: string
          _stripe_charge?: string
          _stripe_event?: string
          _stripe_pi?: string
        }
        Returns: string
      }
      management_follow_managers: {
        Args: Record<PropertyKey, never>
        Returns: {
          id: string
          role: string
        }[]
      }
      management_followers: {
        Args: { _member: string }
        Returns: {
          avatar_url: string
          id: string
          role: string
          username: string
        }[]
      }
      mark_chat_group_read: { Args: { _group_id: string }; Returns: Json }
      mark_chat_groups_delivered: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      mark_envelope_mailed: {
        Args: { _order_id: string; _seller: string }
        Returns: Json
      }
      mark_order_packed: {
        Args: { _order_id: string }
        Returns: {
          new_status: string
          prev_status: string
        }[]
      }
      mark_order_ready: {
        Args: { _order_id: string }
        Returns: {
          new_status: string
          prev_status: string
        }[]
      }
      member_activity: {
        Args: { _ids: string[] }
        Returns: {
          beat_at: string
          member_id: string
          seen_at: string
          topic: string
        }[]
      }
      member_activity_ring: {
        Args: { _event: string; _payload: Json; _user: string }
        Returns: undefined
      }
      member_activity_rotate: { Args: { _user: string }; Returns: undefined }
      member_activity_rule: { Args: { _user: string }; Returns: string }
      member_activity_topic_allowed: {
        Args: { _topic: string }
        Returns: boolean
      }
      member_activity_visible: {
        Args: { _target: string; _viewer: string }
        Returns: boolean
      }
      member_live_now: {
        Args: { _ids: string[] }
        Returns: {
          host_id: string
          show_id: string
        }[]
      }
      message_hide_allowed: {
        Args: { _message_id: string; _scope: string }
        Returns: boolean
      }
      my_activity_visibility: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      my_vault_cards: {
        Args: Record<PropertyKey, never>
        Returns: {
          accept_offers: boolean
          accept_trades: boolean
          ai_image_url: string | null
          ai_suggested_at: string | null
          ai_suggestion: Json | null
          back_image_url: string | null
          card_identity_id: string | null
          category: string | null
          collection_only: boolean
          condition: Database["public"]["Enums"]["card_condition"] | null
          condition_prices: Json | null
          confidence_score: number | null
          confirmed_by: string | null
          created_at: string
          custom_price: number | null
          custom_price_source: string | null
          description: string | null
          enrichment_status: string
          estimated_value: number | null
          grade: string | null
          grade_values: NonNullable<Json>
          graded_price: number | null
          grader: string | null
          grading_cert: string | null
          id: string
          identification_details: NonNullable<Json>
          image_gallery: NonNullable<Json>
          image_source: string | null
          image_url: string | null
          incorrect_price_reported: boolean
          incorrect_price_reported_at: string | null
          is_demo: boolean
          is_graded: boolean
          is_sealed: boolean
          is_sold: boolean
          language: string | null
          last_rescan_at: string | null
          last_sold_price: number | null
          last_valued_at: string | null
          listed_listing_id: string | null
          market_price: number | null
          master_identity_id: string | null
          match_history: NonNullable<Json>
          match_score: number | null
          name: string
          needs_review: boolean
          original_image_url: string | null
          price: number | null
          price_confidence: string | null
          price_high: number | null
          price_is_ai: boolean
          price_locked: boolean
          price_low: number | null
          price_range_high: number | null
          price_range_low: number | null
          price_source: string | null
          price_source_url: string | null
          price_tier: string | null
          price_updated_at: string | null
          pricing_details: NonNullable<Json>
          purchase_date: string | null
          purchase_price: number | null
          purchased_from: string | null
          rarity: string | null
          recent_sales_avg: number | null
          reserved_offer_id: string | null
          review_reason: string | null
          showcase_order: number | null
          sold_at: string | null
          sold_stream_id: string | null
          status: string
          tcg_number: string | null
          tcg_set: string | null
          tcg_year: string | null
          trade_plus_cash: boolean
          user_id: string
          variant: string | null
          visibility: string
          whole_offer_excluded: boolean
          wrong_match_reported_at: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "vault_cards"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      notify_official: {
        Args: { _body: string; _kind: string; _link: string; _user_id: string }
        Returns: string
      }
      notify_payout_reviewers: {
        Args: { _body: string; _link: string }
        Returns: undefined
      }
      notify_user: {
        Args: {
          _body: string
          _category: string
          _link: string
          _type: string
          _user_id: string
        }
        Returns: string
      }
      open_daily_crate: {
        Args: Record<PropertyKey, never>
        Returns: {
          already_opened: boolean
          icon: string
          is_new: boolean
          kind: string
          rarity: string
          reward_name: string
          reward_slug: string
          value: string
          xp_bonus: number
        }[]
      }
      order_address_lock_apply: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      order_address_lock_release: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      order_address_lock_state: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      order_addresses: {
        Args: { _order_ids: string[] }
        Returns: {
          order_id: string
          ship_address: string
          ship_city: string
          ship_name: string
          ship_zip: string
        }[]
      }
      order_exception_outcome: {
        Args: {
          _due: string
          _kind: string
          o: Omit<
            Database["public"]["Tables"]["orders"]["Row"],
            Database["public"]["Tables"]["orders"]["ComputedFields"]
          >
        }
        Returns: string
      }
      order_exceptions_sweep: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      order_label_locked: {
        Args: {
          _o: Omit<
            Database["public"]["Tables"]["orders"]["Row"],
            Database["public"]["Tables"]["orders"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      order_merch_cents: {
        Args: { _amount: number; _shipping: number }
        Returns: number
      }
      order_payout_block_reason: {
        Args: { _order_id: string }
        Returns: string
      }
      order_return_delivery_at: {
        Args: {
          o: Omit<
            Database["public"]["Tables"]["orders"]["Row"],
            Database["public"]["Tables"]["orders"]["ComputedFields"]
          >
        }
        Returns: string
      }
      orders_buyer_update_keeps: {
        Args: {
          _new: Omit<
            Database["public"]["Tables"]["orders"]["Row"],
            Database["public"]["Tables"]["orders"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      orders_seller_update_keeps: {
        Args: {
          _new: Omit<
            Database["public"]["Tables"]["orders"]["Row"],
            Database["public"]["Tables"]["orders"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      owner_approve_withdrawal_fee_policy: {
        Args: {
          _agreement_version: string
          _collection_method: string
          _effective_at: string
          _reason: string
          _version: string
        }
        Returns: Json
      }
      owner_bazaar_fulfillment: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      owner_bazaar_payment_release: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      owner_end_seller_custom_rate: {
        Args: { _agreement_id: string; _reason: string }
        Returns: boolean
      }
      owner_idle_review_decide: {
        Args: { _accept: boolean; _note?: string; _review: string }
        Returns: Json
      }
      owner_idle_reviews: { Args: { _status?: string }; Returns: Json[] }
      owner_pause_bazaar_fulfillment: {
        Args: { _note: string; _paused: boolean }
        Returns: boolean
      }
      owner_payout_reserve_adjust: {
        Args: {
          _amount_cents: number
          _environment: string
          _note: string
          _request_id: string
        }
        Returns: Json
      }
      owner_payout_reserve_classify_surplus: {
        Args: { _amount_cents: number; _environment: string; _note: string }
        Returns: Json
      }
      owner_payout_reserve_lines: {
        Args: {
          _after_id?: number
          _environment: string
          _limit?: number
          _since?: string
          _until?: string
        }
        Returns: {
          actor_id: string | null
          amount_cents: number
          created_at: string
          environment: string
          id: number
          idempotency_key: string
          kind: string
          note: string | null
          payout_request_id: string | null
          period: string | null
          provider_ref: string | null
          seller_id: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "payout_fee_reserve_ledger"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      owner_payout_reserve_position: {
        Args: { _environment: string; _since?: string; _until?: string }
        Returns: Json
      }
      owner_pickup_payment_release: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      owner_processing_reserve_adjust: {
        Args: {
          _amount_cents: number
          _environment: string
          _note: string
          _request_id: string
        }
        Returns: number
      }
      owner_processing_reserve_fund: {
        Args: {
          _amount_cents: number
          _environment: string
          _note: string
          _request_id: string
        }
        Returns: number
      }
      owner_processing_reserve_position: {
        Args: { _environment?: string }
        Returns: Json
      }
      owner_reserve_adjust: {
        Args: { _amount_cents: number; _note: string }
        Returns: string
      }
      owner_reserve_entries: {
        Args: { _before?: string; _limit?: number }
        Returns: {
          accrued_cents: number
          allocation_bps: number | null
          category: string | null
          created_at: string
          created_by: string | null
          entry_kind: string
          funded_cents: number
          id: string
          note: string | null
          order_id: string | null
          reference: string | null
          source_revenue_id: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "protection_reserve_ledger"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      owner_reserve_overview: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      owner_reserve_reconcile: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      owner_reserve_record_funding: {
        Args: { _amount_cents: number; _note?: string; _reference: string }
        Returns: string
      }
      owner_reserve_record_use: {
        Args: {
          _amount_cents: number
          _category: string
          _note: string
          _order_id: string
        }
        Returns: string
      }
      owner_reserve_set_allocation: {
        Args: { _bps: number; _reason: string; _switch_on?: boolean }
        Returns: Json
      }
      owner_reserve_settings_history: {
        Args: Record<PropertyKey, never>
        Returns: {
          changed_at: string
          changed_by: string
          id: string
          new_active_from: string | null
          new_bps: number | null
          old_active_from: string | null
          old_bps: number | null
          reason: string
        }[]
        SetofOptions: {
          from: "*"
          to: "protection_reserve_settings_history"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      owner_resolve_bazaar_exception: {
        Args: { _exception_id: number; _note: string; _retry: boolean }
        Returns: string
      }
      owner_seller_eligibility_apply: { Args: { _user: string }; Returns: Json }
      owner_set_bazaar_fulfillment: {
        Args: {
          _auto: boolean
          _daily_limit_cents: number
          _max_cost_increase_bps: number
          _min_profit_cents: number
          _note: string
          _per_order_limit_cents: number
        }
        Returns: boolean
      }
      owner_set_bazaar_fulfillment_limits: {
        Args: {
          _auto: boolean
          _daily_limit_cents: number
          _max_cost_increase_bps: number
          _max_cost_increase_cents: number
          _min_profit_bps: number
          _min_profit_cents: number
          _note: string
          _per_order_limit_cents: number
        }
        Returns: boolean
      }
      owner_set_bazaar_live_payments: {
        Args: { _note: string; _on: boolean }
        Returns: boolean
      }
      owner_set_bazaar_supplier_automation: {
        Args: {
          _auto_order: boolean
          _auto_pay: boolean
          _note: string
          _supplier_id: string
        }
        Returns: Json
      }
      owner_set_buyer_fee_label: {
        Args: { _compliance_note: string; _label: string }
        Returns: string
      }
      owner_set_live_show_boost_settings: {
        Args: { _allowance: number; _duration_minutes: number }
        Returns: {
          allowance_per_week: number
          duration_minutes: number
          id: boolean
          updated_at: string
          updated_by: string | null
        }
        SetofOptions: {
          from: "*"
          to: "live_show_boost_settings"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      owner_set_pickup_id_check_limit: {
        Args: { _limit: number; _note: string }
        Returns: number
      }
      owner_set_pickup_release: {
        Args: { _note: string; _on: boolean; _what: string }
        Returns: boolean
      }
      owner_set_private_call_settings: {
        Args: {
          _allow_group: boolean
          _allow_video: boolean
          _calling_enabled: boolean
          _cooldown_minutes: number
          _max_minutes: number
          _max_participants: number
          _max_simultaneous_calls: number
          _require_verified: boolean
        }
        Returns: Json
      }
      owner_set_seller_custom_rate: {
        Args: {
          _ends_at: string
          _rate_bps: number
          _reason: string
          _request_id: string
          _seller_id: string
          _starts_at: string
        }
        Returns: string
      }
      owner_set_vehicle_marketplace: {
        Args: { _confirm?: string; _enabled: boolean; _reason: string }
        Returns: Json
      }
      owner_set_withdrawal_fee_settings: {
        Args: {
          _environment: string
          _instant_available: boolean
          _instant_fee_on: boolean
          _policy_version: string
          _reason: string
          _reserve_target_cents: number
          _standard_fee_on: boolean
        }
        Returns: Json
      }
      owner_tax_nexus_progress: {
        Args: Record<PropertyKey, never>
        Returns: {
          alert: string
          code: string
          name: string
          nexus_sales_cents: number
          nexus_transactions: number
          pct_of_threshold: number
          sales_cents: number
          status: string
          tax_collected_cents: number
          transactions: number
        }[]
      }
      owner_tax_register_set: {
        Args: { _code: string; _patch: Json }
        Returns: {
          code: string
          filing_frequency: string | null
          kind: string
          name: string
          next_filing_due: string | null
          nexus_sales_cents: number | null
          nexus_transactions: number | null
          reason: string | null
          registered_on: string | null
          remitted_cents: number
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          stripe_registration_id: string | null
          updated_at: string
          warn_at_pct: number
        }
        SetofOptions: {
          from: "*"
          to: "tax_state_register"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      owner_time_corrections: { Args: { _status?: string }; Returns: Json[] }
      owner_time_decide: {
        Args: { _approve: boolean; _correction: string; _note: string }
        Returns: Json
      }
      owner_time_live_status: {
        Args: Record<PropertyKey, never>
        Returns: Json[]
      }
      owner_time_reviewers: {
        Args: Record<PropertyKey, never>
        Returns: Json[]
      }
      owner_time_set_activity_settings: {
        Args: { _away: number; _idle: number; _reminder: number }
        Returns: Json
      }
      owner_time_set_idle_threshold: {
        Args: { _seconds: number }
        Returns: Json
      }
      owner_time_set_reviewer: {
        Args: { _active: boolean; _user: string }
        Returns: undefined
      }
      owner_time_shift_detail: { Args: { _shift: string }; Returns: Json }
      owner_time_shifts: {
        Args: { _from: string; _to: string }
        Returns: Json[]
      }
      owner_vehicle_marketplace_state: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      payment_recovery_notify: {
        Args: { _body: string; _user: string }
        Returns: undefined
      }
      payout_control_note: {
        Args: {
          _account: string
          _details: Json
          _environment: string
          _event: string
          _seller: string
        }
        Returns: undefined
      }
      payout_control_observe: {
        Args: {
          _account: string
          _available: number
          _country: string
          _dashboard: string
          _delay: number
          _environment: string
          _interval: string
          _owner_matches: boolean
          _payouts_enabled: boolean
          _pending: number
          _seller: string
          _source: string
          _type: string
        }
        Returns: Json
      }
      payout_control_seen_payout: {
        Args: {
          _account: string
          _amount_cents: number
          _automatic: boolean
          _created: string
          _environment: string
          _method: string
          _payout_id: string
          _status: string
        }
        Returns: string
      }
      payout_destination_observe: {
        Args: {
          _account: string
          _environment: string
          _ref: string
          _seller: string
          _source: string
        }
        Returns: Json
      }
      payout_lock_holds_money: { Args: { _order_id: string }; Returns: boolean }
      payout_reserve_accrue: {
        Args: {
          _amount_cents: number
          _environment: string
          _note?: string
          _period: string
          _request?: string
          _seller: string
        }
        Returns: Json
      }
      payout_reserve_integrity: {
        Args: { _environment: string }
        Returns: Json
      }
      payout_reserve_position_internal: {
        Args: { _environment: string; _since: string; _until: string }
        Returns: Json
      }
      payout_reserve_record_cost: {
        Args: {
          _amount_cents: number
          _environment: string
          _kind: string
          _note?: string
          _period: string
          _provider_ref: string
          _request?: string
          _seller?: string
        }
        Returns: Json
      }
      payout_restriction_reason_text: {
        Args: { _reasons: string[] }
        Returns: string
      }
      payout_tier_pct: { Args: { _deliveries: number }; Returns: number }
      pb_hub_post_visible: {
        Args: { _kind: string; _source: string }
        Returns: boolean
      }
      pb_hub_public_open: { Args: Record<PropertyKey, never>; Returns: boolean }
      pb_hub_set_launch: {
        Args: { _enabled: boolean; _phase2_ready: boolean }
        Returns: boolean
      }
      perf_slow_routes: {
        Args: { _limit?: number; _minutes?: number }
        Returns: {
          avg_ms: number
          hits: number
          kind: string
          max_ms: number
          p95_ms: number
          route: string
        }[]
      }
      perf_summary: {
        Args: { _minutes?: number }
        Returns: {
          avg_ms: number
          error_count: number
          kind: string
          max_ms: number
          p50_ms: number
          p95_ms: number
          p99_ms: number
          request_count: number
        }[]
      }
      personal_profile_by_username: {
        Args: { _username: string }
        Returns: {
          avatar_url: string
          banner_url: string
          bio: string
          id: string
          username: string
        }[]
      }
      pickup_accept_item: {
        Args: { _buyer: string; _order_id: string }
        Returns: Json
      }
      pickup_add_strike: {
        Args: {
          _actor: string
          _case: string
          _order: string
          _reason: string
          _user: string
        }
        Returns: number
      }
      pickup_address_access_set: {
        Args: { _mode: string; _order_id: string; _user: string }
        Returns: Json
      }
      pickup_agree_extension: {
        Args: { _order_id: string; _user: string }
        Returns: Json
      }
      pickup_answer_appointment: {
        Args: {
          _accept: boolean
          _address?: string
          _appointment: string
          _lat?: number
          _lng?: number
          _user: string
        }
        Returns: Json
      }
      pickup_appointment_lapsed: {
        Args: { _appointment: string }
        Returns: boolean
      }
      pickup_area_find: {
        Args: { _query: string }
        Returns: {
          label: string
          latitude: number
          longitude: number
        }[]
      }
      pickup_arrived: {
        Args: { _appointment: string; _user: string }
        Returns: boolean
      }
      pickup_assess_seller_fees_due: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      pickup_begin: {
        Args: {
          _accepted_at: string
          _fee_cents: number
          _merchandise_cents: number
          _order_id: string
          _policy_version: string
        }
        Returns: Json
      }
      pickup_buyer_refund_recorded: {
        Args: { _penalty: string; _refund_reference: string }
        Returns: number
      }
      pickup_check_in: {
        Args: {
          _accuracy_m: number
          _lat: number
          _lng: number
          _order_id: string
          _reading_at: string
          _user: string
        }
        Returns: Json
      }
      pickup_checkout_attach: {
        Args: { _order_id: string; _session_reference: string }
        Returns: undefined
      }
      pickup_checkout_cancel: {
        Args: { _buyer: string; _order_id: string }
        Returns: Json
      }
      pickup_checkout_expire_due: {
        Args: { _listing?: string }
        Returns: number
      }
      pickup_checkout_open: {
        Args: {
          _accepted_at: string
          _buyer: string
          _environment: string
          _listing: string
          _merchandise_cents: number
          _policy_version: string
          _seller_payout_cents: number
        }
        Returns: Json
      }
      pickup_checkout_paid: {
        Args: {
          _currency: string
          _environment: string
          _order_id: string
          _paid_cents: number
          _payment_reference: string
        }
        Returns: Json
      }
      pickup_checkout_price: {
        Args: { _buyer: string; _order_id: string }
        Returns: Json
      }
      pickup_checkout_receipt: {
        Args: { _order_id: string; _user: string }
        Returns: Json
      }
      pickup_checkout_refund: {
        Args: {
          _credit_cents?: number
          _fee_cents: number
          _merchandise_cents: number
          _order_id: string
          _processing_cents?: number
          _reason: string
          _refund_reference: string
          _tax_cents: number
          _tax_reversal_reference: string
        }
        Returns: Json
      }
      pickup_checkout_returned: {
        Args: {
          _order_id: string
          _payment_reference: string
          _reason: string
          _refund_reference: string
        }
        Returns: Json
      }
      pickup_checkout_set_charges: {
        Args: {
          _commission_cents: number
          _order_id: string
          _processing_fee_cents: number
        }
        Returns: Json
      }
      pickup_checkout_tax_recorded: {
        Args: { _order_id: string; _tax_transaction_reference: string }
        Returns: undefined
      }
      pickup_checkout_use_credit: {
        Args: { _buyer: string; _order_id: string; _want_cents: number }
        Returns: number
      }
      pickup_commission_kept_cents: {
        Args: { _commission: number; _merch: number; _refunded: number }
        Returns: number
      }
      pickup_coordination_extend: {
        Args: { _order_id: string; _user: string }
        Returns: Json
      }
      pickup_decide_case: {
        Args: {
          _actor: string
          _case: string
          _decision: string
          _reason: string
        }
        Returns: Json
      }
      pickup_distance_ft: {
        Args: { _lat1: number; _lat2: number; _lng1: number; _lng2: number }
        Returns: number
      }
      pickup_finance_overview: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      pickup_grant_reschedule: {
        Args: {
          _actor: string
          _order_id: string
          _reason: string
          _user: string
          _waive_notice?: boolean
        }
        Returns: string
      }
      pickup_handoff_status: {
        Args: { _order_ids: string[]; _user: string }
        Returns: {
          code: string
          locked_until: string
          order_id: string
          picked_up_at: string
          role: string
        }[]
      }
      pickup_handover_blockers: {
        Args: { _order_id: string }
        Returns: string[]
      }
      pickup_identity_check_attach: {
        Args: { _check: string; _reference: string }
        Returns: boolean
      }
      pickup_identity_check_finish: {
        Args: {
          _document_expires_on: string
          _failure_code: string
          _outcome: string
          _reference: string
        }
        Returns: Json
      }
      pickup_identity_check_kind_allowed: {
        Args: { _environment: string }
        Returns: boolean
      }
      pickup_identity_check_start: {
        Args: { _environment: string; _user: string }
        Returns: Json
      }
      pickup_identity_reason: { Args: { _user: string }; Returns: string }
      pickup_identity_valid: { Args: { _user: string }; Returns: boolean }
      pickup_identity_verified: {
        Args: {
          _document_expires_on: string
          _provider: string
          _reference: string
          _user: string
        }
        Returns: Json
      }
      pickup_listing_public: {
        Args: { _listing_ids: string[] }
        Returns: {
          area_label: string
          listing_id: string
          mode: string
        }[]
      }
      pickup_listing_set: {
        Args: {
          _listing_id: string
          _mode: string
          _place_id: string
          _seller: string
        }
        Returns: Json
      }
      pickup_listing_tax_place: { Args: { _listing_id: string }; Returns: Json }
      pickup_live_checked: {
        Args: { _appointment: string; _user: string }
        Returns: boolean
      }
      pickup_live_payments_enabled: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      pickup_location_proof: {
        Args: { _accuracy_m: number; _distance_ft: number }
        Returns: boolean
      }
      pickup_location_update: {
        Args: {
          _accuracy_m: number
          _lat: number
          _lng: number
          _order_id: string
          _reading_at: string
          _user: string
        }
        Returns: Json
      }
      pickup_lock_place: {
        Args: {
          _order_id: string
          _place_id: string
          _tax_cents: number
          _tax_jurisdiction: string
          _tax_provider: string
          _tax_reference: string
        }
        Returns: Json
      }
      pickup_meeting_address: {
        Args: { _order_id: string; _user: string }
        Returns: Json
      }
      pickup_mutual_find: {
        Args: { _confirm: boolean; _order_id: string; _user: string }
        Returns: Json
      }
      pickup_nearby: {
        Args: {
          _lat: number
          _limit?: number
          _lng: number
          _offset?: number
          _radius_miles: number
        }
        Returns: {
          area_label: string
          distance_miles: number
          listing_id: string
          mode: string
        }[]
      }
      pickup_no_show_penalty_cents: {
        Args: { _merchandise_cents: number }
        Returns: number
      }
      pickup_notice_once: {
        Args: {
          _body: string
          _key: string
          _kind: string
          _link: string
          _order: string
          _user: string
        }
        Returns: number
      }
      pickup_notify: {
        Args: { _body: string; _link: string; _user: string }
        Returns: undefined
      }
      pickup_notify_staff: {
        Args: { _body: string; _link: string }
        Returns: undefined
      }
      pickup_open_case: {
        Args: {
          _against: string
          _appointment: string
          _hold: string
          _hours: number
          _kind: string
          _order_id: string
          _reason: string
          _reporter: string
          _statement: string
        }
        Returns: string
      }
      pickup_order_link: {
        Args: { _order_id: string; _user: string }
        Returns: string
      }
      pickup_paid_id_checks_enabled: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      pickup_penalty_collect: {
        Args: { _cents: number; _key: string; _penalty: string }
        Returns: number
      }
      pickup_place_archive: {
        Args: { _id: string; _seller: string }
        Returns: Json
      }
      pickup_place_save: {
        Args: {
          _address: string
          _area_label: string
          _city: string
          _country: string
          _id: string
          _label: string
          _lat: number
          _lng: number
          _postal_code: string
          _seller: string
          _state: string
        }
        Returns: string
      }
      pickup_postpone_appointment: {
        Args: { _order_id: string; _user: string }
        Returns: Json
      }
      pickup_programme_enabled: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      pickup_propose_appointment: {
        Args: {
          _address?: string
          _lat?: number
          _lng?: number
          _order_id: string
          _starts_at: string
          _user: string
        }
        Returns: string
      }
      pickup_protection_fee_cents: {
        Args: { _merchandise_cents: number }
        Returns: number
      }
      pickup_ready_early: {
        Args: { _order_id: string; _user: string }
        Returns: Json
      }
      pickup_record_liveness: {
        Args: {
          _order_id: string
          _provider: string
          _reference: string
          _user: string
        }
        Returns: Json
      }
      pickup_recover_debts_due: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      pickup_reject_item: {
        Args: {
          _buyer: string
          _order_id: string
          _reason: string
          _statement: string
        }
        Returns: string
      }
      pickup_report_no_show: {
        Args: { _order_id: string; _reporter: string }
        Returns: string
      }
      pickup_report_unsafe: {
        Args: { _note?: string; _order_id: string; _user: string }
        Returns: string
      }
      pickup_require_reverification: {
        Args: { _actor: string; _kind: string; _note: string; _user: string }
        Returns: Json
      }
      pickup_reschedule_basis: {
        Args: {
          _confirmed_start: string
          _is_buyer: boolean
          _order_id: string
          _user: string
        }
        Returns: string
      }
      pickup_respond_case: {
        Args: { _case: string; _response: string; _user: string }
        Returns: Json
      }
      pickup_review_suspension: {
        Args: { _actor: string; _lift: boolean; _note: string; _user: string }
        Returns: Json
      }
      pickup_safety_answer: {
        Args: {
          _answer: string
          _note?: string
          _order_id: string
          _user: string
        }
        Returns: Json
      }
      pickup_safety_history: { Args: { _order_id: string }; Returns: Json }
      pickup_safety_pending: {
        Args: { _order_id: string; _user: string }
        Returns: Json
      }
      pickup_safety_prompts_due: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      pickup_sales_summary: { Args: Record<PropertyKey, never>; Returns: Json }
      pickup_seller_fee_status: { Args: { _seller: string }; Returns: Json }
      pickup_seller_net_cents: {
        Args: { _commission: number; _merch: number; _refunded: number }
        Returns: number
      }
      pickup_seller_qualifying_cents: {
        Args: { _seller: string }
        Returns: number
      }
      pickup_send_due_reminders: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      pickup_settle_debt_from_available: {
        Args: { _key: string; _seller: string }
        Returns: Json
      }
      pickup_suspended: { Args: { _user: string }; Returns: boolean }
      pickup_sweep_overdue: { Args: Record<PropertyKey, never>; Returns: Json }
      pickup_tax_summary: { Args: Record<PropertyKey, never>; Returns: Json }
      pickup_test_database_allowed: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      pickup_window_close: {
        Args: {
          _appointment: Omit<
            Database["public"]["Tables"]["order_pickup_appointments"]["Row"],
            Database["public"]["Tables"]["order_pickup_appointments"]["ComputedFields"]
          >
        }
        Returns: string
      }
      pin_chat_group_message: {
        Args: { _message_id: string; _pin: boolean }
        Returns: Json
      }
      place_listing_bid: {
        Args: { _amount: number; _listing_id: string }
        Returns: Json
      }
      place_live_bid: {
        Args: { _amount: number; _stream_id: string }
        Returns: Json
      }
      platform_revenue_kind_is_tax: {
        Args: { _kind: Database["public"]["Enums"]["platform_revenue_kind"] }
        Returns: boolean
      }
      post_live_chat_note: {
        Args: { _content: string; _minutes: number; _stream: string }
        Returns: {
          author_id: string
          author_username: string
          cleared_at: string | null
          content: string
          created_at: string
          expires_at: string
          id: string
          stream_id: string
        }
        SetofOptions: {
          from: "*"
          to: "live_chat_notes"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      private_call_answer: {
        Args: { _accept: boolean; _call: string }
        Returns: Json
      }
      private_call_answer_video: {
        Args: { _accept: boolean; _call: string }
        Returns: Json
      }
      private_call_heartbeat: { Args: { _call: string }; Returns: Json }
      private_call_history: {
        Args: { _group: string; _limit: number; _peer: string }
        Returns: Json
      }
      private_call_ids: { Args: Record<PropertyKey, never>; Returns: string[] }
      private_call_invite: {
        Args: { _call: string; _user: string }
        Returns: Json
      }
      private_call_leave: { Args: { _call: string }; Returns: Json }
      private_call_log_event: {
        Args: { _call: string; _detail: string; _kind: string }
        Returns: undefined
      }
      private_call_open_ids: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      private_call_overview: { Args: Record<PropertyKey, never>; Returns: Json }
      private_call_publish: {
        Args: {
          _audio: string
          _audio_on: boolean
          _call: string
          _session: string
          _video: string
          _video_on: boolean
        }
        Returns: Json
      }
      private_call_report: {
        Args: { _call: string; _reason: string; _user: string }
        Returns: undefined
      }
      private_call_request_video: { Args: { _call: string }; Returns: Json }
      private_call_start: {
        Args: { _group: string; _kind: string; _peer: string }
        Returns: Json
      }
      private_call_status: { Args: Record<PropertyKey, never>; Returns: Json }
      processing_reserve_record: {
        Args: {
          _amount_cents: number
          _available_at?: string
          _balance_transaction?: string
          _charge?: string
          _entry_key: string
          _environment: string
          _kind: string
          _note?: string
          _order_id?: string
          _payment_intent?: string
        }
        Returns: boolean
      }
      production_test_counts: {
        Args: {
          r: Omit<
            Database["public"]["Tables"]["production_test_reservations"]["Row"],
            Database["public"]["Tables"]["production_test_reservations"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      production_test_overview: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      production_test_release: {
        Args: { _key: string; _why: string }
        Returns: boolean
      }
      production_test_reserve: {
        Args: {
          _buyer: string
          _key: string
          _kind: string
          _merch: number
          _order_ids: string[]
          _seller: string
          _total: number
        }
        Returns: Json
      }
      production_test_update: {
        Args: {
          _daily: number
          _enabled: boolean
          _max_merch: number
          _max_total: number
          _note?: string
          _overall: number
        }
        Returns: Json
      }
      protection_reserve_record: {
        Args: { _revenue_id: string }
        Returns: number
      }
      public_boost_feed_percent: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      public_listing_boosts: { Args: { _department?: string }; Returns: Json }
      public_listing_presentation: {
        Args: { _listing_ids: string[] }
        Returns: {
          image_url: string
          listing_id: string
        }[]
      }
      public_profile_by_username: {
        Args: { _username: string }
        Returns: {
          accent_color: string
          avatar_url: string
          banner_url: string
          bio: string
          buyer_verified: boolean
          created_at: string
          featured_listing_ids: string[]
          id: string
          is_seller: boolean
          phone_verified: boolean
          public_id: string
          seller_status: string
          shop_name: string
          social_links: Json
          username: string
        }[]
      }
      public_profiles_by_ids: {
        Args: { _ids: string[] }
        Returns: {
          avatar_url: string
          buyer_verified: boolean
          id: string
          is_seller: boolean
          phone_verified: boolean
          public_id: string
          seller_status: string
          username: string
        }[]
      }
      public_seller_cards: {
        Args: { _ids: string[] }
        Returns: {
          avatar_url: string
          id: string
          shop_name: string
          store_logo_url: string
          trusted: boolean
          username: string
          verified: boolean
        }[]
      }
      publish_community_activity: {
        Args: {
          _caption: string
          _image_url: string
          _kind: string
          _owner: string
          _source: string
        }
        Returns: undefined
      }
      purge_expired_message_evidence: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      purge_old_notifications: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      purge_old_perf_data: { Args: Record<PropertyKey, never>; Returns: number }
      purge_old_security_signals: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      purge_scheduled_job_runs: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      queue_buy_now_reserve: {
        Args: {
          _buyer: string
          _hold_minutes?: number
          _item: string
          _ship_name?: string
        }
        Returns: string
      }
      rate_limit_card_scan: { Args: { _user_id: string }; Returns: Json }
      rate_store_layout: {
        Args: { _rating: number; _seller: string }
        Returns: Json
      }
      react_chat_group_message: {
        Args: { _emoji: string; _message_id: string; _on: boolean }
        Returns: Json
      }
      read_break_wheel: { Args: { _stream_id: string }; Returns: Json }
      read_live_chat_note: { Args: { _stream: string }; Returns: Json }
      rearm_next_round: { Args: { _stream_id: string }; Returns: Json }
      recalc_seller_trust: {
        Args: { _user_id: string }
        Returns: {
          chargeback_rate_30d: number
          completed_deliveries: number
          dispute_rate_30d: number
          frozen: boolean
          instant_release_pct: number
          manual_override_pct: number | null
          pending_release_pct: number
          risk_flags: NonNullable<Json>
          tier: Database["public"]["Enums"]["seller_trust_tier"]
          updated_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "seller_trust"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      reconcile_auction_states: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      reconcile_dispute_participants: {
        Args: {
          p_buyer_id: string
          p_dispute_id: string
          p_notes?: string
          p_order_id?: string
          p_seller_id: string
        }
        Returns: boolean
      }
      reconcile_sold_items: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      reconcile_stale_payments: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      reconfirm_stream_moderator: {
        Args: { _moderator_id: string }
        Returns: undefined
      }
      record_appeal_decision: {
        Args: {
          p_appeal_id: string
          p_corrective_actions?: string
          p_findings: string
          p_outcome: string
          p_refund_amount_cents?: number
          p_return_required?: boolean
        }
        Returns: string
      }
      record_bazaar_product_view: {
        Args: { _product_id: string }
        Returns: boolean
      }
      record_buyer_risk_signal: {
        Args: {
          _kind: string
          _metadata?: Json
          _ref_id?: string
          _ref_table?: string
          _seller_id?: string
          _user_id: string
        }
        Returns: number
      }
      record_collection_activity: {
        Args: { _user_id: string }
        Returns: {
          current_streak: number
          gained: boolean
          longest_streak: number
        }[]
      }
      record_initial_dispute_decision: {
        Args: {
          p_awarded_amount_cents?: number
          p_dispute_id: string
          p_outcome: string
          p_requires_return?: boolean
          p_summary: string
        }
        Returns: string
      }
      record_order_return_label: {
        Args: {
          _carrier: string
          _id: string
          _postage_cents: number
          _shipment: string
          _tracking: string
          _url: string
        }
        Returns: boolean
      }
      record_order_return_refund: {
        Args: {
          _error?: string
          _id: string
          _refund_cents: number
          _refund_id: string
          _success: boolean
        }
        Returns: boolean
      }
      record_order_return_tracking: {
        Args: {
          _occurred_at: string
          _shipment: string
          _status: string
          _tracking: string
        }
        Returns: string
      }
      record_payment_recovery: {
        Args: {
          _amount_cents: number
          _buyer_id: string
          _detail?: Json
          _environment: string
          _kind: string
          _listing_id?: string
          _offer_id?: string
          _order_id?: string
          _payment_intent_id: string
          _seller_id?: string
          _vault_offer_id?: string
        }
        Returns: Json
      }
      record_reward_progress: {
        Args: {
          _context_key?: string
          _context_label?: string
          _def_slug: string
          _progress: number
          _target: number
        }
        Returns: undefined
      }
      record_reward_progress_for: {
        Args: {
          _context_key?: string
          _context_label?: string
          _def_slug: string
          _progress: number
          _target: number
          _user_id: string
        }
        Returns: undefined
      }
      record_seller_commission_adjustment: {
        Args: {
          _admin_id: string
          _amount_cents: number
          _order_id?: string
          _reason: string
          _review_id?: string
          _seller_id: string
          _type: string
        }
        Returns: string
      }
      record_shipping_adjustment: {
        Args: {
          _cost_cents: number
          _notes?: string
          _order_id: string
          _type: string
        }
        Returns: {
          adjustment_type: string
          cost_cents: number
          created_at: string
          id: string
          notes: string | null
          order_id: string | null
          user_id: string
          was_charged: boolean
        }
        SetofOptions: {
          from: "*"
          to: "shipping_adjustments"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      record_stream_minutes: { Args: { _stream_id: string }; Returns: number }
      record_trade_shipment_status: {
        Args: {
          _raw?: Json
          _side: string
          _status: string
          _tracking: string
          _trade_id: string
        }
        Returns: undefined
      }
      record_unpaid_auction_win: { Args: { _buyer_id: string }; Returns: Json }
      recover_member_media: {
        Args: Record<PropertyKey, never>
        Returns: {
          already: number
          recorded: number
          skipped: number
        }[]
      }
      recover_seller_debt: {
        Args: {
          _earnings_cents: number
          _key: string
          _seller: string
          _source_order: string
        }
        Returns: Json
      }
      redeem_beta_invite: { Args: { _code: string }; Returns: string }
      redeem_store_coupon: {
        Args: { _buyer: string; _code: string; _order_ids: string[] }
        Returns: number
      }
      reevaluate_all_trusted_sellers: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      refresh_seller_shipping_analytics: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      refresh_seller_vip_review: {
        Args: { _seller_id: string; _week_start: string }
        Returns: {
          active_disputes_count: number
          created_at: string
          delivered_orders_count: number
          delivery_performance_pct: number
          disputed_excluded_cents: number
          eligible_vip_sales_cents: number
          id: string
          last_calculated_at: string
          notes: string | null
          pending_delivery_cents: number
          potential_vip_rebate_cents: number
          rejection_reason: string | null
          review_deadline: string
          reviewed_at: string | null
          reviewed_by: string | null
          seller_id: string
          standard_commission_cents: number
          status: string
          total_orders_count: number
          total_paid_sales_cents: number
          updated_at: string
          verified_delivered_cents: number
          week_end: string
          week_start: string
        }
        SetofOptions: {
          from: "*"
          to: "seller_weekly_vip_reviews"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      refund_recovery_owed_cents: {
        Args: { _environment: string; _seller_id: string }
        Returns: number
      }
      register_pickup_order: { Args: { _order_id: string }; Returns: Json }
      register_shipping_scan: {
        Args: { _code: string; _kind?: string }
        Returns: {
          new_status: string
          order_id: string
          prev_status: string
          result: string
        }[]
      }
      release_accepted_offer: {
        Args: {
          _buyer_id: string
          _expected_intent?: string
          _offer_id: string
          _reason: string
        }
        Returns: Json
      }
      release_commission_allocation: {
        Args: { _order_id: string }
        Returns: undefined
      }
      release_order_funds: {
        Args: { _order_id: string; _reason?: string }
        Returns: number
      }
      release_order_return_label_claim: {
        Args: { _id: string }
        Returns: boolean
      }
      release_stale_commission_allocations: {
        Args: { _seller_id: string; _week_start: string }
        Returns: number
      }
      release_vault_offer: {
        Args: {
          _buyer_id?: string
          _expected_intent?: string
          _offer_id: string
          _reason: string
        }
        Returns: Json
      }
      remove_chat_group_member: {
        Args: { _group_id: string; _user_id: string }
        Returns: Json
      }
      remove_personal_post: {
        Args: { _media?: Json; _post_id: string; _user_id: string }
        Returns: boolean
      }
      reopen_dispute_for_investigation: {
        Args: { p_dispute_id: string; p_reason: string; p_scope: string }
        Returns: string
      }
      reply_to_story: {
        Args: { _message: string; _story_id: string }
        Returns: undefined
      }
      report_broadcast_health: {
        Args: { _state: string; _stream_id: string }
        Returns: Json
      }
      report_message: {
        Args: {
          _category: string
          _message: string
          _reason: string
          _scope: string
        }
        Returns: string
      }
      request_giveaway_redraw: {
        Args: {
          _giveaway_id: string
          _reason_code: string
          _reason_detail: string
        }
        Returns: Json
      }
      request_member_ko: { Args: { _target: string }; Returns: string }
      request_order_return: {
        Args: { _order_id: string; _reason: string }
        Returns: string
      }
      request_payout: {
        Args: { _amount_cents: number }
        Returns: {
          amount_cents: number
          completed_at: string | null
          created_at: string
          failure_reason: string | null
          id: string
          request_key: string | null
          requested_at: string
          reversed_at: string | null
          status: Database["public"]["Enums"]["payout_status"]
          stripe_transfer_id: string | null
          updated_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "payout_requests"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      request_platform_payout: {
        Args: { _amount_cents: number; _destination: string; _notes?: string }
        Returns: {
          amount_cents: number
          completed_at: string | null
          created_at: string
          currency: string
          destination: string
          failure_reason: string | null
          id: string
          notes: string | null
          requested_at: string
          requested_by: string
          status: Database["public"]["Enums"]["payout_status"]
          stripe_payout_id: string | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "platform_payouts"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      request_verification: {
        Args: { _kind?: string; _note?: string }
        Returns: Json
      }
      require_case_staff_unlock: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      resolve_former_username: { Args: { _username: string }; Returns: string }
      resolve_vault_restore: {
        Args: { _basis: string; _case_id: string; _note: string }
        Returns: Json
      }
      respond_vault_offer:
        | {
            Args: { _action: string; _amount_cents?: number; _offer_id: string }
            Returns: Json
          }
        | {
            Args: {
              _action: string
              _amount_cents: number
              _hours: number
              _offer_id: string
            }
            Returns: Json
          }
      reverse_completed_payout: {
        Args: { _id: string; _reason: string }
        Returns: {
          amount_cents: number
          completed_at: string | null
          created_at: string
          failure_reason: string | null
          id: string
          request_key: string | null
          requested_at: string
          reversed_at: string | null
          status: Database["public"]["Enums"]["payout_status"]
          stripe_transfer_id: string | null
          updated_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "payout_requests"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      review_live_chat_photo: {
        Args: { _approve: boolean; _message: string }
        Returns: string
      }
      review_payout_relief: {
        Args: {
          _incident_at: string
          _incident_kind: string
          _note: string
          _order: string
          _seller: string
        }
        Returns: string
      }
      revoke_seller_risk_exclusion: {
        Args: { _exclusion: string; _reason: string }
        Returns: undefined
      }
      reward_bump_quest: {
        Args: { _delta?: number; _slug: string; _user_id: string }
        Returns: undefined
      }
      reward_grant_xp: {
        Args: {
          _amount: number
          _reason: string
          _ref_id?: string
          _user_id: string
        }
        Returns: undefined
      }
      run_financial_reconciliation: {
        Args: { _since?: string }
        Returns: {
          missing_commission: number
          missing_shipping_margin: number
          new_alerts: number
          payout_drift: number
          scanned_orders: number
        }[]
      }
      run_platform_reconciliation: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      safe_exit_codes_ready: { Args: { _order: string }; Returns: boolean }
      safe_exit_confirm: {
        Args: { _code: string; _order: string; _user: string }
        Returns: Json
      }
      safe_exit_current_appointment: {
        Args: { _order: string }
        Returns: string
      }
      safe_exit_due_for: { Args: { _user: string }; Returns: Json }
      safe_exit_meeting_ended: {
        Args: { _order: string; _user: string }
        Returns: Json
      }
      safe_exit_open_incident: {
        Args: {
          _appointment: string
          _kind: string
          _note: string
          _user: string
        }
        Returns: string
      }
      safe_exit_report: {
        Args: { _kind: string; _note: string; _order: string; _user: string }
        Returns: Json
      }
      safe_exit_role: {
        Args: { _order: string; _user: string }
        Returns: string
      }
      safe_exit_set_code: {
        Args: { _code: string; _order: string; _user: string }
        Returns: Json
      }
      safe_exit_staff_act: {
        Args: {
          _action: string
          _actor: string
          _incident: string
          _note: string
        }
        Returns: Json
      }
      safe_exit_start: { Args: { _appointment: string }; Returns: number }
      safe_exit_state: {
        Args: { _order: string; _user: string }
        Returns: Json
      }
      safe_exit_tick: { Args: Record<PropertyKey, never>; Returns: Json }
      saved_auction_ending_alerts_due: {
        Args: { _within_minutes?: number }
        Returns: number
      }
      screen_new_seller_delivery: { Args: { _order_id: string }; Returns: Json }
      search_marketplace: {
        Args: {
          _department?: string
          _filters?: Json
          _limit?: number
          _page?: number
          _query?: string
        }
        Returns: Json
      }
      search_public_profiles: {
        Args: { _limit?: number; _query: string }
        Returns: {
          avatar_url: string
          id: string
          is_seller: boolean
          seller_status: string
          username: string
        }[]
      }
      search_users: {
        Args: { _limit?: number; _query: string }
        Returns: {
          avatar_url: string
          follower_count: number
          full_name: string
          id: string
          is_seller: boolean
          live_verified: boolean
          seller_status: string
          shop_name: string
          username: string
        }[]
      }
      security_actor_active: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      security_bazaar_media_products: {
        Args: { _ref: string; _store: string }
        Returns: {
          id: string
          status: string
          store_id: string
        }[]
      }
      security_beta_actor_allowed: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      security_catalog_visible: {
        Args: { _status: string; _store: string }
        Returns: boolean
      }
      security_claim_participant: {
        Args: { _claim_id: string }
        Returns: boolean
      }
      security_current_staff: {
        Args: { _roles: Database["public"]["Enums"]["app_role"][] }
        Returns: boolean
      }
      security_current_stream_mod: {
        Args: { _stream_id: string }
        Returns: boolean
      }
      security_queue_offer_party: { Args: { _item: string }; Returns: boolean }
      security_queue_show_open: { Args: { _stream: string }; Returns: boolean }
      security_queue_show_owned: {
        Args: { _host: string; _show: string; _stream: string }
        Returns: boolean
      }
      security_review_current_collaborator: {
        Args: { _stream: string; _viewer: string }
        Returns: boolean
      }
      security_review_current_publisher: {
        Args: { _stream: string }
        Returns: boolean
      }
      security_review_stream_can_read: {
        Args: { _stream: string }
        Returns: boolean
      }
      seller_counter_listing_offer:
        | { Args: { _amount: number; _offer_id: string }; Returns: Json }
        | {
            Args: { _amount: number; _hours: number; _offer_id: string }
            Returns: Json
          }
      seller_country: { Args: { _seller_id: string }; Returns: string }
      seller_credit_available_cents: {
        Args: { _seller: string }
        Returns: number
      }
      seller_credit_fund_available: { Args: { _fund: string }; Returns: number }
      seller_debt_add: {
        Args: {
          _cents: number
          _key: string
          _kind: string
          _note?: string
          _order: string
          _penalty: string
          _seller: string
        }
        Returns: string
      }
      seller_debt_balance: { Args: { _seller: string }; Returns: number }
      seller_management_metrics: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      seller_payout_breakdown: { Args: { _seller: string }; Returns: Json }
      seller_payout_controlled: {
        Args: { _environment: string; _max_age?: string; _seller: string }
        Returns: boolean
      }
      seller_payout_identity_ready: {
        Args: { _seller: string }
        Returns: boolean
      }
      seller_postage_charge: {
        Args: {
          _amount_cents: number
          _buyer_paid_cents: number
          _environment: string
          _explanation: string
          _order_id: string
          _postage_cents: number
          _reason: string
          _reference: string
          _seller_discount_cents: number
        }
        Returns: Json
      }
      seller_postage_collect: {
        Args: { _key: string; _seller: string }
        Returns: Json
      }
      seller_postage_give_back: {
        Args: { _charge: string; _key: string }
        Returns: number
      }
      seller_postage_refunded: {
        Args: { _order_id: string; _reference: string; _refund_cents: number }
        Returns: Json
      }
      seller_postage_tell: {
        Args: { _body: string; _seller: string }
        Returns: undefined
      }
      seller_release_pct: { Args: { _seller: string }; Returns: number }
      seller_request_withdrawal: {
        Args: { _amount_cents: number; _key: string; _seller: string }
        Returns: {
          amount_cents: number
          completed_at: string | null
          created_at: string
          failure_reason: string | null
          id: string
          request_key: string | null
          requested_at: string
          reversed_at: string | null
          status: Database["public"]["Enums"]["payout_status"]
          stripe_transfer_id: string | null
          updated_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "payout_requests"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      seller_risk_excluded: {
        Args: { _kind: string; _order: string }
        Returns: boolean
      }
      seller_rolling_eligible_cents: {
        Args: { _at?: string; _seller_id: string }
        Returns: number
      }
      seller_sales_paused: { Args: { _seller: string }; Returns: boolean }
      seller_selling_rate: {
        Args: { _at?: string; _seller_id: string }
        Returns: Json
      }
      seller_tier_for: {
        Args: { _eligible_cents: number }
        Returns: Record<string, unknown>
      }
      seller_tier_rank: { Args: { _tier: string }; Returns: number }
      seller_tier_refresh: {
        Args: { _at?: string; _seller_id: string }
        Returns: Json
      }
      seller_tier_review_due: {
        Args: { _at?: string; _limit?: number }
        Returns: number
      }
      seller_tier_state_json: {
        Args: {
          s: Omit<
            Database["public"]["Tables"]["seller_tier_status"]["Row"],
            Database["public"]["Tables"]["seller_tier_status"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      seller_withdrawal_allowed: { Args: { _seller: string }; Returns: boolean }
      send_chat_group_media: {
        Args: { _attachment: Json; _group_id: string; _reply_to_id?: string }
        Returns: Json
      }
      send_chat_group_message: {
        Args: {
          _content: string
          _group_id: string
          _reply_to_id?: string
          _share?: Json
        }
        Returns: Json
      }
      set_activity_visibility: { Args: { _value: string }; Returns: string }
      set_chat_group_member_limit: { Args: { _limit: number }; Returns: Json }
      set_chat_group_prefs: {
        Args: { _archived: boolean; _group_id: string; _muted: boolean }
        Returns: Json
      }
      set_chat_group_role: {
        Args: { _group_id: string; _role: string; _user_id: string }
        Returns: Json
      }
      set_dispute_review_stage: {
        Args: {
          p_dispute_id: string
          p_note?: string
          p_rebook_order_id?: string
          p_stage: string
        }
        Returns: undefined
      }
      set_follow_alert: {
        Args: { _key: string; _on: boolean; _seller: string }
        Returns: boolean
      }
      set_giveaway_redraw_approver: {
        Args: { _allowed: boolean; _user_id: string }
        Returns: Json
      }
      set_listing_alerts: {
        Args: { _listing: string; _on: boolean }
        Returns: boolean
      }
      set_member_media_visibility: {
        Args: { _id: string; _visibility: string }
        Returns: boolean
      }
      set_order_shipping_status: {
        Args: {
          _location?: string
          _message?: string
          _order_id: string
          _raw?: Json
          _source?: string
          _status: Database["public"]["Enums"]["shipping_status"]
          _tracking_status?: string
        }
        Returns: undefined
      }
      set_pickup_protection_settings: {
        Args: { _actor: string; _patch: Json; _reason: string }
        Returns: Json
      }
      set_seller_postage_settings: {
        Args: {
          _actor: string
          _dispute_hours: number
          _enabled: boolean
          _reason: string
        }
        Returns: undefined
      }
      set_shipping_provider_enabled: {
        Args: {
          _actor: string
          _enabled: boolean
          _provider: string
          _reason: string
        }
        Returns: undefined
      }
      set_story_archive: {
        Args: { _keep: boolean; _story_id: string }
        Returns: undefined
      }
      set_vault_heart: {
        Args: { _card_id: string; _on: boolean }
        Returns: Json
      }
      settle_break_wheel: {
        Args: { _draw_id: string; _stream_id: string }
        Returns: Json
      }
      settle_live_wheel_spin: { Args: { _wheel_id: string }; Returns: Json }
      shipping_ledger_unassigned_cents: {
        Args: { _order_id: string }
        Returns: number
      }
      shipping_status_rank: {
        Args: { _s: Database["public"]["Enums"]["shipping_status"] }
        Returns: number
      }
      show_limit: { Args: Record<PropertyKey, never>; Returns: number }
      show_trgm: { Args: { "": string }; Returns: string[] }
      site_content_accept: { Args: { _content: Json }; Returns: undefined }
      site_content_owner: { Args: { _actor: string }; Returns: undefined }
      site_content_public: { Args: Record<PropertyKey, never>; Returns: Json }
      site_content_publish: {
        Args: {
          _actor: string
          _content: Json
          _note?: string
          _restored_from?: number
        }
        Returns: Json
      }
      site_content_read: { Args: { _actor: string }; Returns: Json }
      site_content_reset_draft: { Args: { _actor: string }; Returns: Json }
      site_content_restore: {
        Args: { _actor: string; _version: number }
        Returns: Json
      }
      site_content_save_draft: {
        Args: { _actor: string; _content: Json }
        Returns: Json
      }
      site_content_version: {
        Args: { _actor: string; _version: number }
        Returns: Json
      }
      smart_scan_attach_package_photo: {
        Args: { _actor: string; _id: string; _photo: Json }
        Returns: boolean
      }
      smart_scan_complete: {
        Args: {
          _actor: string
          _barcode_sha256: string
          _capture_mode: string
          _code: string
          _derivative_path: string
          _derivative_sha256: string
          _id: string
          _order_id: string
          _original_path: string
          _original_sha256: string
          _quality: Json
          _redaction: Json
        }
        Returns: Json
      }
      smart_scan_has_verified: { Args: { _order_id: string }; Returns: boolean }
      smart_scan_record_rejection: {
        Args: {
          _actor: string
          _code_sha256: string
          _order_id: string
          _reason: string
        }
        Returns: undefined
      }
      social_apply_action: {
        Args: {
          _action: string
          _actor: string
          _content?: string
          _kind?: string
          _parent?: string
          _post: string
          _reaction?: string
          _source: string
          _target?: string
        }
        Returns: string
      }
      social_audience_visible: {
        Args: { _audience: string; _owner: string }
        Returns: boolean
      }
      social_post_interactable: {
        Args: { _comment?: boolean; _post: string }
        Returns: boolean
      }
      social_post_visible: { Args: { _post: string }; Returns: boolean }
      social_reaction_summary: {
        Args: { _actor: string; _post: string; _source: string }
        Returns: Json
      }
      social_users_unblocked: { Args: { _owner: string }; Returns: boolean }
      soft_delete_post: { Args: { _post_id: string }; Returns: undefined }
      soft_delete_story: { Args: { _story_id: string }; Returns: undefined }
      spin_break_wheel: {
        Args: { _request_id: string; _stream_id: string }
        Returns: Json
      }
      spin_collection_wheel: {
        Args: { _context_key: string; _context_label?: string }
        Returns: {
          already_spun: boolean
          color: string
          credits: number
          icon: string
          label: string
          new_balance: number
          rarity: string
          reward_kind: string
          reward_slug: string
          slot_id: string
          xp: number
        }[]
      }
      spin_live_wheel: { Args: { _wheel_id: string }; Returns: Json }
      staff_access_active_for: {
        Args: { _staff: string; _target: string }
        Returns: boolean
      }
      staff_access_check: {
        Args: { _session: string; _touch?: boolean }
        Returns: Json
      }
      staff_access_end: {
        Args: { _session: string; _why?: string }
        Returns: boolean
      }
      staff_access_minutes: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      staff_access_open: {
        Args: {
          _category: string
          _reason: string
          _target: string
          _target_ref: string
        }
        Returns: Json
      }
      staff_access_role_allowed: {
        Args: { _category: string; _role: string }
        Returns: boolean
      }
      staff_activity_ping: { Args: { _interacted: boolean }; Returns: boolean }
      staff_audit_access: { Args: Record<PropertyKey, never>; Returns: boolean }
      staff_auth_attempt: {
        Args: { _code: string; _role: string; _uid: string }
        Returns: Json
      }
      staff_auth_cancel_code: {
        Args: {
          _owner: string
          _reason: string
          _role: string
          _target: string
        }
        Returns: undefined
      }
      staff_auth_code_problem: {
        Args: { _code: string; _confirm: string }
        Returns: string
      }
      staff_auth_code_valid: { Args: { _uid: string }; Returns: boolean }
      staff_auth_lock_minutes: { Args: { _failed: number }; Returns: number }
      staff_auth_log: {
        Args: { _event: string; _minutes?: number; _role: string; _uid: string }
        Returns: undefined
      }
      staff_auth_require_owner: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      staff_auth_role: { Args: { _uid: string }; Returns: string }
      staff_auth_store: {
        Args: { _code: string; _uid: string }
        Returns: undefined
      }
      staff_auth_totp_age: { Args: Record<PropertyKey, never>; Returns: number }
      staff_authorize_label_reprint: {
        Args: { _order: string; _reason: string }
        Returns: string
      }
      staff_break_end: { Args: Record<PropertyKey, never>; Returns: Json }
      staff_break_start: { Args: Record<PropertyKey, never>; Returns: Json }
      staff_case_clear: { Args: { _case_key: string }; Returns: number }
      staff_case_notify: {
        Args: {
          _body: string
          _case_key: string
          _exclude?: string[]
          _link: string
          _roles: string[]
        }
        Returns: number
      }
      staff_case_push_claim: {
        Args: { _limit?: number }
        Returns: {
          body: string
          case_key: string
          link: string
          user_id: string
        }[]
      }
      staff_clock_in: { Args: Record<PropertyKey, never>; Returns: Json }
      staff_clock_out: { Args: Record<PropertyKey, never>; Returns: Json }
      staff_code_events: {
        Args: { _limit?: number }
        Returns: {
          actor_id: string
          created_at: string
          event: string
          id: number
          lock_minutes: number
          staff_role: string
          user_id: string
        }[]
      }
      staff_code_lock: { Args: Record<PropertyKey, never>; Returns: undefined }
      staff_code_overview: {
        Args: Record<PropertyKey, never>
        Returns: {
          has_code: boolean
          locked_until: string
          set_at: string
          staff_role: string
          user_id: string
          was_reset: boolean
        }[]
      }
      staff_code_owner_decide_reset: {
        Args: { _approve: boolean; _reason: string; _request: number }
        Returns: Json
      }
      staff_code_owner_reset: {
        Args: { _reason: string; _target: string }
        Returns: Json
      }
      staff_code_recover: {
        Args: { _code: string; _confirm: string }
        Returns: Json
      }
      staff_code_request_reset: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      staff_code_reset_requests: {
        Args: Record<PropertyKey, never>
        Returns: {
          decided_at: string
          id: number
          requested_at: string
          staff_role: string
          status: string
          user_id: string
        }[]
      }
      staff_code_set: {
        Args: { _code: string; _confirm: string; _current?: string }
        Returns: Json
      }
      staff_code_status: { Args: Record<PropertyKey, never>; Returns: Json }
      staff_code_unlocked: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      staff_code_verify: { Args: { _code: string }; Returns: Json }
      staff_idle_begin: {
        Args: {
          _event_at?: string
          _kind: string
          _seconds_ago?: number
          _session: string
        }
        Returns: Json
      }
      staff_idle_confirm: { Args: { _session: string }; Returns: boolean }
      staff_idle_end: {
        Args: { _event_at?: string; _seconds_ago?: number; _session: string }
        Returns: Json
      }
      staff_idle_request_review: {
        Args: { _period: string; _reason: string }
        Returns: Json
      }
      staff_inactivity_begin: {
        Args: {
          _event_at?: string
          _kind: string
          _seconds_ago?: number
          _session: string
        }
        Returns: Json
      }
      staff_lift_private_call_restriction: {
        Args: { _id: number }
        Returns: undefined
      }
      staff_notify: {
        Args: {
          _body: string
          _exclude?: string[]
          _link: string
          _roles: string[]
        }
        Returns: number
      }
      staff_presence_beat: {
        Args: { _interacted?: boolean; _session: string; _visible?: boolean }
        Returns: Json
      }
      staff_release_payout_lock: {
        Args: { _lock: string; _reason: string }
        Returns: boolean
      }
      staff_remove_seller_qualification: {
        Args: {
          _order_ids: string[]
          _reason: string
          _request_id: string
          _seller_id: string
        }
        Returns: Json
      }
      staff_resolve_order_exception: {
        Args: { _id: string; _note: string }
        Returns: boolean
      }
      staff_restrict_private_calls: {
        Args: { _hours: number; _reason: string; _user: string }
        Returns: number
      }
      staff_review_private_call_report: {
        Args: { _id: number }
        Returns: undefined
      }
      staff_time_acknowledge: { Args: { _version: number }; Returns: undefined }
      staff_time_activity_config: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      staff_time_apply_decision: {
        Args: {
          _approve: boolean
          _correction: string
          _decider: string
          _note: string
        }
        Returns: Json
      }
      staff_time_idle_close: {
        Args: { _reason: string; _shift: string }
        Returns: undefined
      }
      staff_time_idle_stale: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      staff_time_idle_threshold: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      staff_time_is_reviewer: { Args: { _uid: string }; Returns: boolean }
      staff_time_last_heard: {
        Args: { _shift: string; _uid: string }
        Returns: string
      }
      staff_time_live: { Args: { _uid: string }; Returns: Json }
      staff_time_me: { Args: Record<PropertyKey, never>; Returns: string }
      staff_time_my_corrections: {
        Args: Record<PropertyKey, never>
        Returns: Json[]
      }
      staff_time_my_shifts: {
        Args: { _from: string; _to: string }
        Returns: Json[]
      }
      staff_time_notify: {
        Args: { _body: string; _user: string }
        Returns: undefined
      }
      staff_time_offline_after: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      staff_time_owner: { Args: Record<PropertyKey, never>; Returns: string }
      staff_time_policy_version: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      staff_time_request_correction: {
        Args: {
          _clock_in: string
          _clock_out: string
          _reason: string
          _shift: string
        }
        Returns: string
      }
      staff_time_review_decide: {
        Args: { _approve: boolean; _correction: string; _note: string }
        Returns: Json
      }
      staff_time_review_queue: {
        Args: Record<PropertyKey, never>
        Returns: Json[]
      }
      staff_time_role: { Args: { _uid: string }; Returns: string }
      staff_time_shift_json: {
        Args: {
          s: Omit<
            Database["public"]["Tables"]["staff_shifts"]["Row"],
            Database["public"]["Tables"]["staff_shifts"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      staff_time_status: { Args: Record<PropertyKey, never>; Returns: Json }
      start_free_listing_boost: {
        Args: { _listing_id: string }
        Returns: {
          amount_cents: number
          cancelled_by: string | null
          created_at: string
          ends_at: string | null
          environment: string
          hours: number
          id: string
          kind: string
          listing_id: string
          package_key: string
          seller_id: string
          starts_at: string | null
          status: string
          stripe_checkout_session_id: string | null
          stripe_payment_intent_id: string | null
          weight: number
        }
        SetofOptions: {
          from: "*"
          to: "listing_boosts"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      start_profile_ko: {
        Args: { _members: string[]; _message?: string; _stream: string }
        Returns: Json
      }
      store_appearance_allowed: { Args: { _seller: string }; Returns: boolean }
      store_appearance_announce_next: {
        Args: { _on: boolean }
        Returns: undefined
      }
      store_appearance_mine: { Args: Record<PropertyKey, never>; Returns: Json }
      store_appearance_public: { Args: { _seller: string }; Returns: Json }
      store_appearance_save: {
        Args: { _draft: Json; _published?: Json }
        Returns: Json
      }
      store_layout_rating: { Args: { _seller: string }; Returns: Json }
      store_pair_blocked: { Args: { _a: string; _b: string }; Returns: boolean }
      story_highlight_has_visible_item: {
        Args: { _highlight_id: string }
        Returns: boolean
      }
      story_highlight_shown: {
        Args: { _highlight_id: string }
        Returns: boolean
      }
      story_is_highlighted: { Args: { _story_id: string }; Returns: boolean }
      stream_moderation_log: {
        Args: { _stream: string }
        Returns: {
          actor_username: string
          at: string
          detail: string
          kind: string
          target_username: string
        }[]
      }
      submit_appeal_waiver: {
        Args: { p_dispute_id: string; p_statement: string }
        Returns: string
      }
      submit_dispute_appeal: {
        Args: {
          p_dispute_id: string
          p_evidence_keys?: string[]
          p_reason: string
        }
        Returns: string
      }
      suggested_users: {
        Args: { _limit?: number }
        Returns: {
          avatar_url: string
          id: string
          live_verified: boolean
          mutual_count: number
          seller_status: string
          shop_name: string
          username: string
        }[]
      }
      sweep_inactive_streams: {
        Args: Record<PropertyKey, never>
        Returns: {
          ended_stream_id: string
          reason: string
        }[]
      }
      sweep_stuck_auctions: { Args: Record<PropertyKey, never>; Returns: Json }
      sync_stripe_dispute: {
        Args: {
          p_amount_cents: number
          p_charge_id: string
          p_event_created: string
          p_event_id: string
          p_order_id: string
          p_reason: string
          p_stripe_dispute_id: string
          p_stripe_status: string
        }
        Returns: string
      }
      tax_checkout_decision: {
        Args: {
          _code: string
          _environment: string
          _order_ref: string
          _provider_collecting: boolean
          _record?: boolean
          _tax_cents: number
        }
        Returns: Json
      }
      tester_account_ids: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      tester_account_set: {
        Args: { _account: string; _note?: string; _on: boolean }
        Returns: Json
      }
      tester_accounts_list: { Args: Record<PropertyKey, never>; Returns: Json }
      touch_community_activity: {
        Args: { _owner: string; _source: string }
        Returns: undefined
      }
      touch_live_stream_activity: {
        Args: { _activity_type?: string; _stream_id: string }
        Returns: undefined
      }
      touch_presence: { Args: Record<PropertyKey, never>; Returns: undefined }
      trade_action: {
        Args: {
          p_action: string
          p_body?: string
          p_carrier?: string
          p_issue?: string
          p_tracking?: string
          p_trade: string
        }
        Returns: string
      }
      trade_create: {
        Args: {
          p_cash?: number
          p_direction?: string
          p_from_cards: string[]
          p_message?: string
          p_parent?: string
          p_to: string
          p_to_cards: string[]
        }
        Returns: string
      }
      trade_has_issue: { Args: { p_trade: string }; Returns: boolean }
      trade_staff_action: {
        Args: {
          p_action: string
          p_issue?: string
          p_note?: string
          p_trade: string
        }
        Returns: string
      }
      trade_transfer_ownership: { Args: { p_trade: string }; Returns: number }
      transfer_chat_group_ownership: {
        Args: { _group_id: string; _user_id: string }
        Returns: Json
      }
      trending_sellers: {
        Args: { _limit?: number }
        Returns: {
          avatar_url: string
          follower_count: number
          id: string
          live_verified: boolean
          recent_sales: number
          seller_status: string
          shop_name: string
          username: string
        }[]
      }
      tutorials_for_route: {
        Args: { _path: string }
        Returns: {
          audience: Database["public"]["Enums"]["tutorial_audience"]
          captions_url: string | null
          category: string
          created_at: string
          created_by: string | null
          description: string | null
          duration_seconds: number | null
          id: string
          is_published: boolean
          order_index: number
          route_path: string | null
          steps: NonNullable<Json>
          thumbnail_url: string | null
          title: string
          updated_at: string
          video_url: string | null
          voice_id: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "tutorials"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      unlock_achievement: {
        Args: { _slug: string; _user_id: string }
        Returns: undefined
      }
      update_chat_group: {
        Args: { _description: string; _group_id: string; _name: string }
        Returns: Json
      }
      username_change_eligibility: { Args: { _user_id: string }; Returns: Json }
      validate_dispute_evidence_objects: {
        Args: { p_dispute_id: string; p_keys: string[]; p_user_id: string }
        Returns: boolean
      }
      vault_card_visible_to: {
        Args: { _owner: string; _viewer: string; _visibility: string }
        Returns: boolean
      }
      vault_heart_summary: {
        Args: { _card_ids: string[] }
        Returns: {
          card_id: string
          hearts: number
          mine: boolean
        }[]
      }
      vault_offer_card_ok: {
        Args: {
          _buyer: string
          _whole: boolean
          c: Omit<
            Database["public"]["Tables"]["vault_cards"]["Row"],
            Database["public"]["Tables"]["vault_cards"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      vault_offer_notify: {
        Args: { _body: string; _link: string; _user: string }
        Returns: undefined
      }
      vault_restore_apply: {
        Args: { _card_id: string; _owner_id: string }
        Returns: boolean
      }
      vehicle_lock_holds_listing: {
        Args: { _listing: string }
        Returns: boolean
      }
      vehicle_lock_refuse: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      vehicle_marketplace_state: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      vehicle_sales_enabled: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      verification_fund_add: {
        Args: {
          _actor?: string
          _cents: number
          _key: string
          _kind: string
          _note?: string
          _order: string
          _user: string
        }
        Returns: undefined
      }
      verification_fund_record_outflow: {
        Args: {
          _actor: string
          _cents: number
          _key: string
          _kind: string
          _note: string
        }
        Returns: Json
      }
      verification_fund_summary: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      vip_credit_due_now: { Args: { _review: string }; Returns: number }
      wheel_settle_open_draw: { Args: { _wheel_id: string }; Returns: Json }
      withdraw_giveaway_redraw: { Args: { _request_id: string }; Returns: Json }
      withdrawal_alert_review: {
        Args: { _actor: string; _note: string; _ref: string; _source: string }
        Returns: Json
      }
      withdrawal_apply_provider_state: {
        Args: {
          _account: string
          _amount_cents: number
          _currency: string
          _event_id: string
          _failure: string
          _id: string
          _livemode: boolean
          _payout_id: string
          _status: string
        }
        Returns: Json
      }
      withdrawal_begin: {
        Args: {
          _account: string
          _currency: string
          _destination: string
          _environment: string
          _id: string
          _last4: string
          _worker: string
        }
        Returns: Json
      }
      withdrawal_due: {
        Args: { _limit: number }
        Returns: {
          kind: string
          payout_request_id: string
          seller_id: string
        }[]
      }
      withdrawal_fee_amount: {
        Args: { _bps: number; _gross_cents: number }
        Returns: number
      }
      withdrawal_fee_attach: {
        Args: {
          _environment: string
          _instant_eligible?: boolean
          _method: string
          _request: string
          _seen_fee_cents: number
          _seen_net_cents: number
          _seen_version: string
          _seller: string
        }
        Returns: Json
      }
      withdrawal_fee_is_owner: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      withdrawal_fee_policy_at: {
        Args: { _at: string; _environment: string }
        Returns: {
          agreement_version: string | null
          approved_at: string | null
          approved_by: string | null
          basis: string
          collection_method: string | null
          created_at: string
          effective_at: string | null
          instant_bps: number
          note: string | null
          standard_bps: number
          version: string
        }
        SetofOptions: {
          from: "*"
          to: "withdrawal_fee_policies"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      withdrawal_fee_quote: {
        Args: {
          _environment: string
          _gross_cents: number
          _instant_eligible?: boolean
          _method: string
          _requested_at: string
        }
        Returns: Json
      }
      withdrawal_fee_settle: {
        Args: {
          _event: string
          _provider_ref: string
          _request: string
          _reversed_gross_cents?: number
        }
        Returns: Json
      }
      withdrawal_log: {
        Args: {
          _alert: boolean
          _details: Json
          _event: string
          _from: string
          _id: string
          _seller: string
          _to: string
        }
        Returns: undefined
      }
      withdrawal_note_hold: {
        Args: { _alert: boolean; _id: string; _reason: string; _seller: string }
        Returns: undefined
      }
      withdrawal_reconciliation_report: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      withdrawal_record_not_sent: {
        Args: { _actor: string; _evidence: Json; _id: string; _reason: string }
        Returns: Json
      }
      withdrawal_refused: {
        Args: { _id: string; _reason: string; _worker: string }
        Returns: undefined
      }
      withdrawal_tell_seller: {
        Args: { _body: string; _seller: string }
        Returns: undefined
      }
      withdrawal_uncertain: {
        Args: { _error: string; _id: string; _worker: string }
        Returns: undefined
      }
      xp_to_level: { Args: { _xp: number }; Returns: number }
    }
    Enums: {
      app_role: "admin" | "moderator" | "user" | "owner" | "support"
      arena_title: "rookie" | "veteran" | "elite" | "champion" | "legend"
      audit_event_type:
        | "payment_failed"
        | "payment_declined"
        | "chargeback"
        | "refund_requested"
        | "refund_issued"
        | "order_cancelled"
        | "not_delivered_claim"
        | "report_filed"
        | "suspicious_activity"
        | "bidding_abuse"
        | "warning_issued"
        | "restriction_applied"
        | "restriction_cleared"
        | "ban_applied"
        | "shipping_issue"
        | "policy_violation"
        | "store_name_changed"
        | "username_changed"
        | "verification_status_changed"
        | "payout_issue"
        | "admin_note"
        | "admin_action"
        | "dispute_opened"
        | "dispute_status_changed"
        | "dispute_escalated"
        | "dispute_resolved"
        | "evidence_uploaded"
        | "evidence_reviewed"
      audit_severity: "info" | "low" | "medium" | "high" | "critical"
      card_condition: "NM" | "LP" | "MP" | "Damaged"
      dispute_lifecycle:
        | "opened"
        | "evidence_pending"
        | "under_review"
        | "escalated"
        | "resolved_refund"
        | "resolved_rebook"
        | "resolved_partial"
        | "rejected"
        | "closed"
      evidence_status:
        | "pending"
        | "approved"
        | "rejected"
        | "flagged"
        | "locked"
      hold_source:
        | "refund"
        | "chargeback"
        | "failed_label"
        | "fee"
        | "manual"
        | "other"
      hold_status: "active" | "cleared" | "admin_override"
      insurance_claim_reason: "lost" | "damaged" | "stolen"
      insurance_claim_status:
        | "draft"
        | "submitted"
        | "under_review"
        | "approved"
        | "denied"
        | "paid"
      insurance_default_mode: "off" | "optional" | "required"
      insurance_payer: "buyer" | "seller"
      insurance_status:
        | "none"
        | "requested"
        | "active"
        | "claim_pending"
        | "claim_approved"
        | "claim_denied"
        | "reimbursed"
      payout_adjustment_kind:
        | "insurance_fee"
        | "insurance_reimbursement"
        | "refund"
        | "manual"
      payout_status:
        | "requested"
        | "processing"
        | "completed"
        | "failed"
        | "canceled"
      platform_revenue_kind:
        | "marketplace_commission"
        | "intl_processing_fee"
        | "tip_fee"
        | "promotion"
        | "shipping_adjustment_fee"
        | "refund_loss"
        | "dispute_loss"
        | "stripe_processing_fee"
        | "adjustment"
        | "sales_tax_collected"
        | "sales_tax_refund"
        | "shipping_margin"
        | "retail_sale"
        | "retail_refund"
      report_status:
        | "open"
        | "investigating"
        | "resolved"
        | "dismissed"
        | "escalated"
      report_subject_type:
        | "user"
        | "store"
        | "listing"
        | "stream"
        | "order"
        | "message"
      seller_trust_tier:
        | "new"
        | "bronze"
        | "silver"
        | "gold"
        | "platinum"
        | "diamond"
      shipping_status:
        | "pending_shipment"
        | "label_created"
        | "shipped"
        | "in_transit"
        | "delivered"
        | "delivery_failed"
        | "returned"
        | "lost_package"
      tutorial_audience:
        | "buyer"
        | "seller"
        | "host"
        | "flex"
        | "auction"
        | "general"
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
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
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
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
      app_role: ["admin", "moderator", "user", "owner", "support"],
      arena_title: ["rookie", "veteran", "elite", "champion", "legend"],
      audit_event_type: [
        "payment_failed",
        "payment_declined",
        "chargeback",
        "refund_requested",
        "refund_issued",
        "order_cancelled",
        "not_delivered_claim",
        "report_filed",
        "suspicious_activity",
        "bidding_abuse",
        "warning_issued",
        "restriction_applied",
        "restriction_cleared",
        "ban_applied",
        "shipping_issue",
        "policy_violation",
        "store_name_changed",
        "username_changed",
        "verification_status_changed",
        "payout_issue",
        "admin_note",
        "admin_action",
        "dispute_opened",
        "dispute_status_changed",
        "dispute_escalated",
        "dispute_resolved",
        "evidence_uploaded",
        "evidence_reviewed",
      ],
      audit_severity: ["info", "low", "medium", "high", "critical"],
      card_condition: ["NM", "LP", "MP", "Damaged"],
      dispute_lifecycle: [
        "opened",
        "evidence_pending",
        "under_review",
        "escalated",
        "resolved_refund",
        "resolved_rebook",
        "resolved_partial",
        "rejected",
        "closed",
      ],
      evidence_status: ["pending", "approved", "rejected", "flagged", "locked"],
      hold_source: [
        "refund",
        "chargeback",
        "failed_label",
        "fee",
        "manual",
        "other",
      ],
      hold_status: ["active", "cleared", "admin_override"],
      insurance_claim_reason: ["lost", "damaged", "stolen"],
      insurance_claim_status: [
        "draft",
        "submitted",
        "under_review",
        "approved",
        "denied",
        "paid",
      ],
      insurance_default_mode: ["off", "optional", "required"],
      insurance_payer: ["buyer", "seller"],
      insurance_status: [
        "none",
        "requested",
        "active",
        "claim_pending",
        "claim_approved",
        "claim_denied",
        "reimbursed",
      ],
      payout_adjustment_kind: [
        "insurance_fee",
        "insurance_reimbursement",
        "refund",
        "manual",
      ],
      payout_status: [
        "requested",
        "processing",
        "completed",
        "failed",
        "canceled",
      ],
      platform_revenue_kind: [
        "marketplace_commission",
        "intl_processing_fee",
        "tip_fee",
        "promotion",
        "shipping_adjustment_fee",
        "refund_loss",
        "dispute_loss",
        "stripe_processing_fee",
        "adjustment",
        "sales_tax_collected",
        "sales_tax_refund",
        "shipping_margin",
        "retail_sale",
        "retail_refund",
      ],
      report_status: [
        "open",
        "investigating",
        "resolved",
        "dismissed",
        "escalated",
      ],
      report_subject_type: [
        "user",
        "store",
        "listing",
        "stream",
        "order",
        "message",
      ],
      seller_trust_tier: [
        "new",
        "bronze",
        "silver",
        "gold",
        "platinum",
        "diamond",
      ],
      shipping_status: [
        "pending_shipment",
        "label_created",
        "shipped",
        "in_transit",
        "delivered",
        "delivery_failed",
        "returned",
        "lost_package",
      ],
      tutorial_audience: [
        "buyer",
        "seller",
        "host",
        "flex",
        "auction",
        "general",
      ],
    },
  },
} as const
