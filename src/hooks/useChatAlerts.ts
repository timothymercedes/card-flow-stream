import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useRealtimeChannel } from "@/lib/realtime";
import { useGroupInbox } from "@/hooks/useGroupChat";
import { splitInbox } from "@/lib/groupChat";
import { chatBadge, messageSoundAllowed, type SoundPrefs } from "@/lib/messageRules";
import { chatCounts } from "@/lib/unifiedInbox";
import { playMessageSound } from "@/lib/messageSound";
import { forgetRecent, recentRead } from "@/lib/recentRead";

export type ChatAlert = { id: string; type: string; body: string; link: string | null; created_at: string };

/**
 * Messaging has its own alerts, apart from the notification bell: unread private messages, unread group
 * messages, waiting group invitations, and reactions or replies to the member's messages. Everything is read
 * from the account, so the count is the same on every device and updates as it happens.
 * `chats` (unread private + group messages) and `requests` (message requests + group invitations) are the numbers shown;
 * `total` also counts reactions and only decides when the message sound plays.
 * `channel` must differ between places mounted at the same time.
 */
export function useChatAlerts(userId: string | undefined, dmUnread: number, channel: string, dmRequests = 0) {
  const groups = useGroupInbox(userId, `${channel}-groups`);
  const [alerts, setAlerts] = useState<ChatAlert[]>([]);
  const load = useCallback(async (fresh = true) => {
    if (!userId) return setAlerts([]);
    const key = `chat-alerts:${userId}`;
    if (fresh) forgetRecent(key);
    const { data } = await recentRead(key, 15_000, () => supabase.from("notifications").select("id,type,body,link,created_at")
      .eq("user_id", userId).eq("read", false).is("dismissed_at", null).like("link", "/messages%").in("type", ["like", "reaction", "reply"])
      .order("created_at", { ascending: false }).limit(20));
    setAlerts((data ?? []) as ChatAlert[]);
  }, [userId]);
  useEffect(() => { void load(false); }, [load]);
  useRealtimeChannel({ name: `${channel}-alerts-${userId ?? "anon"}`, enabled: !!userId }, (ch) => ch
    .on("postgres_changes" as never, { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${userId ?? ""}` } as never, () => void load()));
  const split = splitInbox(groups.rows);
  // Every screen (Chats and Requests tabs, header, phone bar, floating bubble) shows these same two numbers.
  const counts = chatCounts({ dm: dmUnread, groups: split.unread, requests: dmRequests, invitations: split.invitations.length });
  return {
    chats: counts.chats, requests: counts.requests, groups,
    total: chatBadge({ dm: dmUnread, groups: split.unread, invitations: split.invitations.length, alerts: alerts.length }),
    groupUnread: split.unread, invitations: split.invitations.length, alerts, reload: () => load(),
  };
}

/** Plays the message chime when the Chat count rises while the page is open. Mount once (the app shell). */
export function useMessageSound(userId: string | undefined, total: number) {
  const prefs = useRef<SoundPrefs | null>(null);
  const before = useRef<number | null>(null);
  useEffect(() => {
    before.current = null; prefs.current = null;
    if (!userId) return;
    const read = () => void recentRead(`sound-prefs:${userId}`, 20_000, () => (supabase as unknown as { from: (t: string) => any }).from("notification_preferences") // eslint-disable-line @typescript-eslint/no-explicit-any
      .select("event_prefs, quiet_start, quiet_end, timezone").eq("user_id", userId).maybeSingle() as PromiseLike<{ data: SoundPrefs | null }>)
      .then(({ data }) => { prefs.current = data ?? {}; }, () => undefined);
    read();
    window.addEventListener("focus", read);
    return () => window.removeEventListener("focus", read);
  }, [userId]);
  useEffect(() => {
    const was = before.current;
    before.current = total;
    // The first count after opening the page is what was already waiting, not a new arrival.
    if (was === null || total <= was || !prefs.current || document.visibilityState !== "visible") return;
    if (messageSoundAllowed(prefs.current)) playMessageSound();
  }, [total]);
}
