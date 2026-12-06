import { useCallback, useEffect, useRef, useState } from "react";
import { loadInbox, type Inbox } from "@/lib/inbox";
import { useRealtimeChannel } from "@/lib/realtime";
import { sharedRead } from "@/lib/sharedRead";

const EMPTY: Inbox = { threads: [], requests: [], unread: 0 };

/** The member's conversations, kept current. `channel` must differ between places mounted at the same time. */
export function useInbox(userId: string | undefined, channel: string, enabled = true) {
  const [inbox, setInbox] = useState<Inbox>(EMPTY);
  const latest = useRef(0);
  const on = !!userId && enabled;
  const load = useCallback(async (first: boolean) => {
    if (!userId || !enabled) return;
    const run = ++latest.current;
    // The header, the side bubble and the Messages page open together and share that first load;
    // every later change reads again so nothing new is missed.
    try { const next = await (first ? sharedRead(`inbox:${userId}`, 1_500, () => loadInbox(userId)) : loadInbox(userId)); if (run === latest.current) setInbox(next); } catch { /* keep the last list */ }
  }, [userId, enabled]);
  const reload = useCallback(() => load(false), [load]);
  useEffect(() => { if (on) void load(true); else setInbox(EMPTY); }, [on, load]);
  useRealtimeChannel({ name: `${channel}-${userId ?? "anon"}`, enabled: on }, (ch) => ch
    .on("postgres_changes" as any, { event: "*", schema: "public", table: "direct_messages" } as any, () => void reload())
    .on("postgres_changes" as any, { event: "*", schema: "public", table: "message_requests" } as any, () => void reload()));
  return { ...inbox, reload };
}
