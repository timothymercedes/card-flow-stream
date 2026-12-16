// PullBid Live — Collection Streaks.
// Rewards users for staying active: vaulting cards, completing sets, finding
// or trading for missing cards. One activity per UTC day advances the streak;
// missing a day resets it. Streaks are public so they can appear on profiles.
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";

export type StreakState = {
  currentStreak: number;
  longestStreak: number;
  lastActivityDate: string | null;
  totalActivities: number;
  activeToday: boolean;
  nextMilestone: number | null;
};

const MILESTONES = [3, 7, 14, 30, 60, 100, 365];

function shape(row: any): StreakState {
  const today = new Date().toISOString().slice(0, 10);
  const current = Number(row?.current_streak ?? 0);
  const next = MILESTONES.find((m) => m > current) ?? null;
  return {
    currentStreak: current,
    longestStreak: Number(row?.longest_streak ?? 0),
    lastActivityDate: row?.last_activity_date ?? null,
    totalActivities: Number(row?.total_activities ?? 0),
    activeToday: row?.last_activity_date === today,
    nextMilestone: next,
  };
}

// Read the current user's streak (no mutation).
export const getCollectionStreak = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<StreakState> => {
    const { userId, supabase } = context;
    const { data } = await supabase
      .from("collection_streaks")
      .select("current_streak, longest_streak, last_activity_date, total_activities")
      .eq("user_id", userId)
      .maybeSingle();
    return shape(data);
  });

// Record a collection activity for today (login / vault / set progress).
// Idempotent per day — calling repeatedly only counts once.
export const recordCollectionActivity = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<StreakState & { gained: boolean }> => {
    const { userId, supabase } = context;
    const { data, error } = await supabase.rpc("record_collection_activity", {
      _user_id: userId,
    });
    if (error) {
      // Non-fatal: surface a safe fallback so the UI never crashes.
      console.error("record_collection_activity failed:", error.message);
      const { data: existing } = await supabase
        .from("collection_streaks")
        .select("current_streak, longest_streak, last_activity_date, total_activities")
        .eq("user_id", userId)
        .maybeSingle();
      return { ...shape(existing), gained: false };
    }
    const row = Array.isArray(data) ? data[0] : data;
    return {
      ...shape({
        current_streak: row?.current_streak,
        longest_streak: row?.longest_streak,
        last_activity_date: new Date().toISOString().slice(0, 10),
        total_activities: undefined,
      }),
      gained: !!row?.gained,
    };
  });

// No cross-user streak leaderboard: streak rows stay readable only by their owner.

