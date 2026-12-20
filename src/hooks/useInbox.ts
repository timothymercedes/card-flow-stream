import { useCallback, useEffect, useRef, useState } from "react";
import { loadInbox, type Inbox } from "@/lib/inbox";
import { useRealtimeChannel } from "@/lib/realtime";
import { sharedRead } from "@/lib/sharedRead";
import { recallPage, rememberPage } from "@/lib/pageMemory";

const EMPTY: Inbox = { threads: [], requests: [], unread: 0 };

/** The member's conversations, kept current. `channel` must differ between places mounted at the same time. */
export function useInbox(userId: string | undefined, channel: string, enabled = true) {
  // The conversations this member was last shown stay on screen while they are read again.
  const [inbox, setInbox] = useState<Inbox>(() => (userId && enabled ? recallPage<Inbox>(userId, "inbox") : null) ?? EMPTY);
  // False until the first read finished, so a screen can show "loading" instead of "no conversations".
  const [ready, setReady] = useState(() => !!(userId && enabled && recallPage<Inbox>(userId, "inbox")));
  const latest = useRef(0);
  const on = !!userId && enabled;
  const load = useCallback(async (first: boolean) => {
    if (!userId || !enabled) return;
    const run = ++latest.current;
    // The header, the side bubble and the Messages page open together and share that first load;
    // every later change reads again so nothing new is missed.
    try { const next = await (first ? sharedRead(`inbox:${userId}`, 1_500, () => loadInbox(userId)) : loadInbox(userId)); if (run === latest.current) { rememberPage(userId, "inbox", next); setInbox(next); setReady(true); } } catch { /* keep the last list */ }
  }, [userId, enabled]);
  const reload = useCallback(() => load(false), [load]);
  useEffect(() => {
    if (!on) { setInbox(EMPTY); setReady(false); return; }
    // Another account in the same tab starts from that account's own remembered list, or from nothing.
    const shown = recallPage<Inbox>(userId, "inbox");
    setInbox(shown ?? EMPTY); setReady(!!shown);
    void load(true);
  }, [on, load, userId]);
  // One table per channel: a channel is refused as a whole when any one of its tables does not send live
  // updates, and that silently stopped new messages from reaching the Chat count.
  useRealtimeChannel({ name: `${channel}-${userId ?? "anon"}`, enabled: on }, (ch) => ch
    .on("postgres_changes" as any, { event: "*", schema: "public", table: "direct_messages" } as any, () => void reload()));
  useRealtimeChannel({ name: `${channel}-requests-${userId ?? "anon"}`, enabled: on }, (ch) => ch
    .on("postgres_changes" as any, { event: "*", schema: "public", table: "message_requests" } as any, () => void reload()));
  // A message that arrived while this device was asleep or offline shows as soon as the page is looked at again.
  useEffect(() => {
    if (!on) return;
    const wake = () => { if (document.visibilityState === "visible") void reload(); };
    document.addEventListener("visibilitychange", wake); window.addEventListener("online", wake);
    return () => { document.removeEventListener("visibilitychange", wake); window.removeEventListener("online", wake); };
  }, [on, reload]);
  return { ...inbox, ready, reload };
}
