import { useCallback, useEffect, useId, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useRealtimeChannel } from "@/lib/realtime";
import { noticeClearable, type Notice } from "@/lib/notificationCenter";
import { isMessagingNotice } from "@/lib/messageRules";

// Messages have their own alerts (Chat badge and Messages page): private and group messages, invitations,
// message replies, reactions and group mentions never appear in the bell or raise its count. The rows stay
// in the same history table; isMessagingNotice in src/lib/messageRules.ts states the same rule and is tested.
const GENERAL_EXCLUDED_TYPES = "(message,dm)";
const GENERAL_LINKS = "link.is.null,link.not.like./messages*";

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
        .eq("user_id", userId).not("type", "in", GENERAL_EXCLUDED_TYPES).or(GENERAL_LINKS).order("created_at", { ascending: false }).limit(limit),
      supabase.from("notifications").select("id", { count: "exact", head: true })
        .eq("user_id", userId).eq("read", false).not("type", "in", GENERAL_EXCLUDED_TYPES).or(GENERAL_LINKS),
    ]);
    if (rows.error || unread.error) {
      setError("Notifications couldn’t load. Please try again.");
      return;
    }
    setItems(((rows.data ?? []) as Notice[]).filter((n) => !isMessagingNotice(n)));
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
    // "Mark all read" covers general notices only; message alerts are cleared by reading the conversation.
    const { error: updateError } = await supabase.from("notifications").update({ read: true })
      .eq("user_id", userId).eq("read", false).not("type", "in", GENERAL_EXCLUDED_TYPES).or(GENERAL_LINKS);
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
