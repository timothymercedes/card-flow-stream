import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useRealtimeChannel } from "@/lib/realtime";
import { loadGroupInbox, loadGroupMemberLimit, markGroupsDelivered, type GroupDb, type GroupSummary } from "@/lib/groupChat";
import { forgetRecent, recentRead } from "@/lib/recentRead";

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
  const retries = useRef(0);
  const reload = useCallback(async (fresh = true): Promise<void> => {
    if (!userId) return;
    const run = ++latest.current;
    const key = `group-inbox:${userId}`;
    if (fresh) forgetRecent(key);
    // Every page redraws the frame that shows this count; the list read a moment ago is reused, live updates re-read.
    const r = await recentRead(key, 15_000, () => loadGroupInbox(groupDb));
    // A failed read is never remembered, and is asked again shortly: a brief network or sign-in hiccup must not
    // leave the member's groups missing from Chats (and their unread count at zero) until the next page visit.
    if (r.status !== "ok") {
      forgetRecent(key);
      if (run === latest.current && retries.current < 3) { retries.current += 1; setTimeout(() => { if (run === latest.current) void reload(); }, 1_500 * retries.current); }
    } else retries.current = 0;
    if (run !== latest.current) return;
    // This device now holds the waiting messages: record delivery (changes a row only when something new arrived).
    if (r.status === "ok" && (r.value ?? []).some((g) => g.status === "active")) void markGroupsDelivered(groupDb);
    setState(r.status === "ok" ? { status: "ok", rows: r.value ?? [] } : r.status === "unavailable" ? { status: "unavailable", rows: [] } : (prev) => ({ status: "error", rows: prev.rows }));
  }, [userId]);
  useEffect(() => {
    ++latest.current; setState({ status: "loading", rows: [] });
    if (userId) void reload(false);
    const focus = () => { if (userId && document.visibilityState === "visible") void reload(); };
    window.addEventListener("focus", focus); document.addEventListener("visibilitychange", focus);
    return () => { ++latest.current; window.removeEventListener("focus", focus); document.removeEventListener("visibilitychange", focus); };
  }, [userId, reload]);
  // Several messages can arrive together; one refresh covers them.
  const soon = useCallback(() => {
    if (timer.current) return;
    timer.current = setTimeout(() => { timer.current = null; void reload(); }, 400);
  }, [reload]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  useRealtimeChannel({ name: `${channel}-${userId ?? "anon"}`, enabled: !!userId && state.status === "ok" }, (ch) => ch
    .on("postgres_changes" as never, { event: "*", schema: "public", table: "chat_group_members", filter: `user_id=eq.${userId ?? ""}` } as never, soon));
  useRealtimeChannel({ name: `${channel}-messages-${userId ?? "anon"}`, enabled: !!userId && state.status === "ok" }, (ch) => ch.on("postgres_changes" as never, { event: "INSERT", schema: "public", table: "chat_group_messages" } as never, soon));
  return { ...state, reload };
}

let groupsOn: Promise<boolean> | null = null;
/** Whether Group Messaging is switched on for this site; asked once per visit so the Create menu never offers a dead option. */
export function useGroupChatsOn(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let live = true;
    groupsOn ??= loadGroupMemberLimit(groupDb).then((r) => r.status === "ok", () => false);
    void groupsOn.then((v) => { if (live) setOn(v); });
    return () => { live = false; };
  }, []);
  return on;
}
