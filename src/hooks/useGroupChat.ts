import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useRealtimeChannel } from "@/lib/realtime";
import { loadGroupInbox, type GroupDb, type GroupSummary } from "@/lib/groupChat";

export const groupDb = supabase as unknown as GroupDb;
export type GroupInboxState = { status: "loading" | "ok" | "unavailable" | "error"; rows: GroupSummary[] };

/**
 * The signed-in member's groups and invitations, kept current. "unavailable" means Group Messaging is not
 * switched on for this site yet; the screen then says so instead of showing an empty list.
 */
export function useGroupInbox(userId: string | undefined, channel: string) {
  const [state, setState] = useState<GroupInboxState>({ status: "loading", rows: [] });
  const latest = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reload = useCallback(async () => {
    if (!userId) return;
    const run = ++latest.current;
    const r = await loadGroupInbox(groupDb);
    if (run !== latest.current) return;
    setState(r.status === "ok" ? { status: "ok", rows: r.value ?? [] } : r.status === "unavailable" ? { status: "unavailable", rows: [] } : (prev) => ({ status: "error", rows: prev.rows }));
  }, [userId]);
  useEffect(() => { if (userId) void reload(); else setState({ status: "loading", rows: [] }); }, [userId, reload]);
  // Several messages can arrive together; one refresh covers them.
  const soon = useCallback(() => {
    if (timer.current) return;
    timer.current = setTimeout(() => { timer.current = null; void reload(); }, 400);
  }, [reload]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  useRealtimeChannel({ name: `${channel}-${userId ?? "anon"}`, enabled: !!userId && state.status === "ok" }, (ch) => ch
    .on("postgres_changes" as never, { event: "*", schema: "public", table: "chat_group_members", filter: `user_id=eq.${userId ?? ""}` } as never, soon)
    .on("postgres_changes" as never, { event: "INSERT", schema: "public", table: "chat_group_messages" } as never, soon));
  return { ...state, reload };
}
