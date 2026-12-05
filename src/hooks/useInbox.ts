import { useCallback, useEffect, useRef, useState } from "react";
import { loadInbox, type Inbox } from "@/lib/inbox";
import { useRealtimeChannel } from "@/lib/realtime";

const EMPTY: Inbox = { threads: [], requests: [], unread: 0 };

/** The member's conversations, kept current. `channel` must differ between places mounted at the same time. */
export function useInbox(userId: string | undefined, channel: string, enabled = true) {
  const [inbox, setInbox] = useState<Inbox>(EMPTY);
  const latest = useRef(0);
  const on = !!userId && enabled;
  const reload = useCallback(async () => {
    if (!userId || !enabled) return;
    const run = ++latest.current;
    try { const next = await loadInbox(userId); if (run === latest.current) setInbox(next); } catch { /* keep the last list */ }
  }, [userId, enabled]);
  useEffect(() => { if (on) void reload(); else setInbox(EMPTY); }, [on, reload]);
  useRealtimeChannel({ name: `${channel}-${userId ?? "anon"}`, enabled: on }, (ch) => ch
    .on("postgres_changes" as any, { event: "*", schema: "public", table: "direct_messages" } as any, () => void reload())
    .on("postgres_changes" as any, { event: "*", schema: "public", table: "message_requests" } as any, () => void reload()));
  return { ...inbox, reload };
}
