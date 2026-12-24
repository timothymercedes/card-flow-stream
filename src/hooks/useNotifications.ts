import { useCallback, useEffect, useId, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useRealtimeChannel } from "@/lib/realtime";
import type { Notice } from "@/lib/notificationCenter";
import { createNotificationFeed, type NoticeFeedState } from "@/lib/notificationFeed";
import { recallPage, rememberPage } from "@/lib/pageMemory";
import { forgetRecent, recentRead } from "@/lib/recentRead";

// General alerts exclude private/group messages, invitations, replies and reactions by destination.
// Chat alerts retain their independent count and history.
const GENERAL_EXCLUDED_TYPES = "(message,dm)";
const GENERAL_LINKS = "link.is.null,link.not.like./messages*";
const blank: NoticeFeedState = { items: [], unreadCount: 0, loading: false, loadingMore: false, error: null, hasMore: false };

/** One caller-scoped source for the bell and Notification Center, with bounded page reads. */
export function useNotifications(limit = 200) {
  const { user } = useAuth();
  const channelId = useId().replace(/[^A-Za-z0-9]/g, "");
  const userId = user?.id ?? null;
  const feed = useRef<ReturnType<typeof createNotificationFeed> | null>(null);
  const memoryKey = `notices:${limit}`;
  // What this member was last shown stays on screen while the list is read again.
  const [result, setResult] = useState<{ userId: string | null; state: NoticeFeedState }>(() => {
    const shown = userId ? recallPage<NoticeFeedState>(userId, memoryKey) : null;
    return shown ? { userId, state: shown } : { userId: null, state: blank };
  });
  // Hide the previous account's rows synchronously, before the account-change effect runs.
  const state = result.userId === userId ? result.state : { ...blank, loading: !!userId };

  useEffect(() => {
    const shown = userId ? recallPage<NoticeFeedState>(userId, memoryKey) : null;
    setResult({ userId, state: shown ?? { ...blank, loading: !!userId } });
    if (!userId) { feed.current = null; return; }
    // A page that mounts the bell twice while it opens gets one read; a change or a live update always reads again.
    const current = createNotificationFeed((offset, size) => recentRead(`notices:${userId}:${limit}:${offset}:${size}`, 3_000, async () => {
      const [rows, unread] = await Promise.all([
        supabase.from("notifications").select("id,type,body,link,read,created_at")
          .eq("user_id", userId).is("dismissed_at", null).not("type", "in", GENERAL_EXCLUDED_TYPES).or(GENERAL_LINKS)
          .order("created_at", { ascending: false }).order("id", { ascending: false }).range(offset, offset + size),
        offset === 0 ? supabase.from("notifications").select("id", { count: "exact", head: true })
          .eq("user_id", userId).eq("read", false).is("dismissed_at", null).not("type", "in", GENERAL_EXCLUDED_TYPES).or(GENERAL_LINKS)
          : Promise.resolve({ count: 0, error: null }),
      ]);
      if (rows.error || unread.error) throw new Error("Notification read failed");
      const items = (rows.data ?? []) as Notice[];
      return { items: items.slice(0, size), unreadCount: unread.count ?? 0, hasMore: items.length > size };
    }), limit, next => { if (!next.loading && !next.loadingMore && !next.error) rememberPage(userId, memoryKey, next); setResult({ userId, state: next }); }, shown);
    feed.current = current;
    let asked = Date.now();
    void current.reload();
    // Returning to the page fires both "focus" and "visible"; one read answers both.
    const refresh = () => { if (Date.now() - asked < 2_000) return; asked = Date.now(); void current.reload(); };
    const visible = () => { if (document.visibilityState === "visible") refresh(); };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", visible);
    return () => {
      current.dispose();
      if (feed.current === current) feed.current = null;
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [userId, limit, memoryKey]);

  const reload = useCallback(async () => { if (userId) forgetRecent(`notices:${userId}:`); await feed.current?.reload(); }, [userId]);
  // Several notices written together (one event often writes more than one) are read once, not once each.
  const burst = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reloadSoon = useCallback(() => {
    if (burst.current) return;
    burst.current = setTimeout(() => { burst.current = null; void reload(); }, 400);
  }, [reload]);
  useEffect(() => () => { if (burst.current) { clearTimeout(burst.current); burst.current = null; } }, [userId]);
  const loadMore = useCallback(async () => { await feed.current?.loadMore(); }, []);
  useRealtimeChannel(
    { name: `notif-center-${userId ?? "none"}-${channelId}`, enabled: !!userId },
    channel => channel.on("postgres_changes" as any,
      { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${userId ?? ""}` },
      () => { reloadSoon(); }),
  );

  const markRead = useCallback(async (ids: string[]) => {
    if (!userId || ids.length === 0) return;
    const current = feed.current;
    const { error } = await supabase.from("notifications").update({ read: true })
      .eq("user_id", userId).eq("read", false).in("id", ids);
    if (error) throw new Error("The notice couldn’t be marked as read.");
    forgetRecent(`notices:${userId}:`);
    await current?.reload();
  }, [userId]);
  const markAllRead = useCallback(async () => {
    if (!userId) return;
    const current = feed.current;
    const { error } = await supabase.from("notifications").update({ read: true })
      .eq("user_id", userId).eq("read", false).is("dismissed_at", null).not("type", "in", GENERAL_EXCLUDED_TYPES).or(GENERAL_LINKS);
    if (error) throw new Error("Notices couldn’t be marked as read.");
    forgetRecent(`notices:${userId}:`);
    await current?.reload();
  }, [userId]);
  // Clearing only takes a notice off the member's own notification screens: the row is kept (dismissed_at) and
  // nothing it points at — orders, payments, disputes, security records, conversations — is changed.
  const clearNotices = useCallback(async (ids: string[]) => {
    if (!userId || ids.length === 0) return;
    const current = feed.current;
    const { error } = await supabase.from("notifications").update({ dismissed_at: new Date().toISOString(), read: true })
      .eq("user_id", userId).is("dismissed_at", null).in("id", ids);
    if (error) throw new Error("The notice couldn’t be cleared.");
    forgetRecent(`notices:${userId}:`);
    await current?.reload();
  }, [userId]);
  const clearAll = useCallback(async () => {
    if (!userId) return;
    const current = feed.current;
    const { error } = await supabase.from("notifications").update({ dismissed_at: new Date().toISOString(), read: true })
      .eq("user_id", userId).is("dismissed_at", null).not("type", "in", GENERAL_EXCLUDED_TYPES).or(GENERAL_LINKS);
    if (error) throw new Error("Notices couldn’t be cleared.");
    forgetRecent(`notices:${userId}:`);
    await current?.reload();
  }, [userId]);

  return { ...state, reload, loadMore, markRead, markAllRead, clearNotices, clearAll };
}
