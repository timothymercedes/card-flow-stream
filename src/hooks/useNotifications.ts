import { useCallback, useEffect, useId, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useRealtimeChannel } from "@/lib/realtime";
import { noticeClearable, type Notice } from "@/lib/notificationCenter";

/** One owner-scoped source for the bell and Notification Center; realtime refreshes both rows and the exact unread count. */
export function useNotifications(limit = 200) {
  const { user } = useAuth();
  const channelId = useId().replace(/[^A-Za-z0-9]/g, "");
  const userId = user?.id ?? null;
  const [items, setItems] = useState<Notice[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(!!userId);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!userId) return;
    const [rows, unread] = await Promise.all([
      supabase.from("notifications").select("id,type,body,link,read,created_at")
        .eq("user_id", userId).order("created_at", { ascending: false }).limit(limit),
      supabase.from("notifications").select("id", { count: "exact", head: true })
        .eq("user_id", userId).eq("read", false),
    ]);
    if (rows.error || unread.error) {
      setError("Notifications couldn’t load. Please try again.");
      return;
    }
    setItems((rows.data ?? []) as Notice[]);
    setUnreadCount(unread.count ?? 0);
    setError(null);
    setLoading(false);
  }, [userId, limit]);

  useEffect(() => {
    setItems([]);
    setUnreadCount(0);
    setError(null);
    setLoading(!!userId);
    if (userId) void load();
  }, [userId, load]);

  useRealtimeChannel(
    { name: `notif-center-${userId ?? "none"}-${channelId}`, enabled: !!userId },
    (channel) => channel.on(
      "postgres_changes" as any,
      { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${userId ?? ""}` },
      () => { void load(); },
    ),
  );

  const markRead = useCallback(async (ids: string[]) => {
    if (!userId || ids.length === 0) return;
    const { error: updateError } = await supabase.from("notifications").update({ read: true })
      .eq("user_id", userId).eq("read", false).in("id", ids);
    if (updateError) throw new Error("The notice couldn’t be marked as read.");
    await load();
  }, [userId, load]);

  const markAllRead = useCallback(async () => {
    if (!userId) return;
    const { error: updateError } = await supabase.from("notifications").update({ read: true })
      .eq("user_id", userId).eq("read", false);
    if (updateError) throw new Error("Notices couldn’t be marked as read.");
    await load();
  }, [userId, load]);

  const clearNotice = useCallback(async (id: string) => {
    if (!userId) return;
    const notice = items.find((item) => item.id === id);
    if (!notice || !noticeClearable(notice)) throw new Error("This notice must be kept available.");
    const { error: deleteError } = await supabase.from("notifications").delete().eq("user_id", userId).eq("id", id);
    if (deleteError) throw new Error("The notice couldn’t be cleared.");
    await load();
  }, [userId, items, load]);

  return { items, unreadCount, loading, error, reload: load, markRead, markAllRead, clearNotice };
}
