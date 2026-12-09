import { useEffect, useState, useCallback, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { sharedRead } from "@/lib/sharedRead";
import { useAuth } from "@/hooks/useAuth";

export type Progression = {
  user_id: string;
  xp: number;
  lifetime_xp: number;
  level: number;
  login_streak: number;
  longest_login_streak: number;
  watch_streak: number;
  last_login_date: string | null;
};

/**
 * useProgression — fetches the signed-in user's progression row and keeps
 * it live via realtime on user_progression. Returns null if signed out.
 */
export function useProgression() {
  const { user } = useAuth();
  const [data, setData] = useState<Progression | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const version = useRef(0);

  const userId = user?.id;
  const refresh = useCallback(async (fresh = true) => {
    const request = ++version.current;
    if (!userId) { setData(null); setLoading(false); setError(false); return; }
    const user = { id: userId };
    const read = () => supabase.from("user_progression" as any).select("*").eq("user_id", userId).maybeSingle();
    // Every badge on the page shares the first read; live updates always read again.
    const { data: row, error: readError } = await (fresh ? read() : sharedRead(`progression:${userId}`, 5_000, read));
    if (request !== version.current) return;
    if (readError) { setData(null); setError(true); setLoading(false); return; }
    setError(false);
    setData((row as any) || { user_id: user.id, xp: 0, lifetime_xp: 0, level: 1, login_streak: 0, longest_login_streak: 0, watch_streak: 0, last_login_date: null });
    setLoading(false);
  }, [userId]);

  useEffect(() => { setData(null); setLoading(true); void refresh(false); return () => { version.current++; }; }, [refresh]);

  useEffect(() => {
    if (!user) return;
    const ch = supabase.channel(`progression-${user.id}-${Math.random().toString(36).slice(2, 8)}`);
    ch.on(
      "postgres_changes" as any,
      { event: "*", schema: "public", table: "user_progression", filter: `user_id=eq.${user.id}` },
      () => refresh(),
    ).subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [userId, refresh]);

  return { progression: data, loading, error, refresh };
}
