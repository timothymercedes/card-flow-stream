/**
 * Centralized realtime helpers with:
 *  - automatic reconnect + exponential backoff
 *  - deduplicated channel names per session
 *  - global connection-status broadcaster
 *  - safe cleanup (no leaks if effect re-runs)
 *
 * Use `useRealtimeChannel` instead of calling `supabase.channel(...)` directly
 * so every subscription benefits from reconnect + status tracking.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { recordError, recordMetric } from "@/lib/perfMonitor";

export type RealtimeStatus = "connecting" | "connected" | "reconnecting" | "disconnected";

// ---------- Global status store ----------
let _status: RealtimeStatus = "connecting";
const _listeners = new Set<() => void>();

function setStatus(next: RealtimeStatus) {
  if (_status === next) return;
  _status = next;
  _listeners.forEach((l) => {
    try { l(); } catch { /* ignore */ }
  });
}

function subscribe(l: () => void) {
  _listeners.add(l);
  return () => _listeners.delete(l);
}

export function useRealtimeStatus(): RealtimeStatus {
  return useSyncExternalStore(
    subscribe,
    () => _status,
    () => "connecting" as RealtimeStatus,
  );
}

// ---------- Active channel registry (de-dup + offline awareness) ----------
const activeChannels = new Map<string, number>(); // name -> ref count

if (typeof window !== "undefined") {
  // Translate browser online/offline into our status
  window.addEventListener("online", () => {
    setStatus(activeChannels.size > 0 ? "reconnecting" : "connected");
  });
  window.addEventListener("offline", () => setStatus("disconnected"));

  // Refresh realtime auth + reconnect on tab wake
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && navigator.onLine === false) {
      setStatus("disconnected");
    }
  });
}

// ---------- Channel hook ----------
type SetupFn = (ch: RealtimeChannel) => RealtimeChannel;
type Binding = { type: string; filter: { table?: string } | undefined; args: unknown[] };
type ChannelPlan = { name: string; wire: (ch: RealtimeChannel) => RealtimeChannel };

/** The table each database-change listener names, in first-seen order; other listeners (broadcast, presence) have none. */
export function splitBindingsByTable(bindings: readonly { type: string; table: string | undefined }[]): (string | null)[] {
  const tables: (string | null)[] = [];
  for (const b of bindings) {
    const key = b.type === "postgres_changes" && b.table ? b.table : null;
    if (!tables.includes(key)) tables.push(key);
  }
  return tables;
}

/**
 * Turns one setup into one channel per table. A setup that does anything other than chain `.on(...)` is
 * left exactly as written, on its single channel.
 */
function planChannels(name: string, setupRef: { current: SetupFn }): ChannelPlan[] {
  const whole: ChannelPlan[] = [{ name, wire: (ch) => setupRef.current(ch) }];
  const seen: Binding[] = [];
  let plain = true;
  const recorder: unknown = new Proxy({}, {
    get: (_t, prop) => {
      if (prop === "on") return (type: string, filter: Binding["filter"], ...rest: unknown[]) => { seen.push({ type, filter, args: [type, filter, ...rest] }); return recorder; };
      plain = false;
      return () => recorder;
    },
  });
  try { setupRef.current(recorder as RealtimeChannel); } catch { return whole; }
  const tables = splitBindingsByTable(seen.map((b) => ({ type: b.type, table: b.filter?.table })));
  if (!plain || tables.length <= 1) return whole;
  return tables.map((table, index) => ({
    // The first keeps the original name, so a channel with one table is exactly what it was.
    name: index === 0 ? name : `${name}~${table ?? "events"}`,
    wire: (ch) => {
      // Replays this table's listeners with the handlers of the latest render.
      const now: Binding[] = [];
      const again: unknown = new Proxy({}, { get: (_t, prop) => (prop === "on" ? (type: string, filter: Binding["filter"], ...rest: unknown[]) => { now.push({ type, filter, args: [type, filter, ...rest] }); return again; } : () => again) });
      setupRef.current(again as RealtimeChannel);
      let wired = ch;
      for (const b of now) {
        const key = b.type === "postgres_changes" && b.filter?.table ? b.filter.table : null;
        if (key === table) wired = (wired.on as (...a: unknown[]) => RealtimeChannel)(...b.args);
      }
      return wired;
    },
  }));
}

type Options = {
  /** Stable channel name. If omitted, must pass `key`. */
  name: string;
  /** Skip subscription entirely (e.g. when deps not ready). */
  enabled?: boolean;
  /** Max backoff in ms — defaults to 30s. */
  maxBackoffMs?: number;
};

/**
 * Subscribe to a Supabase realtime channel with auto-reconnect + status reporting.
 *
 *   useRealtimeChannel({ name: `notif-${userId}`, enabled: !!userId }, (ch) =>
 *     ch.on("postgres_changes", { event: "*", ... }, () => load())
 *   );
 */
export function useRealtimeChannel(opts: Options, setup: SetupFn) {
  const { name, enabled = true, maxBackoffMs = 30_000 } = opts;
  const setupRef = useRef(setup);
  setupRef.current = setup;

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;

    let cancelled = false;
    const closers: (() => void)[] = [];

    // One live connection per table. The service refuses a whole channel when any one of its tables does not
    // send live updates, which silently silenced the tables beside it; split, each table stands on its own.
    for (const plan of planChannels(name, setupRef)) {
      let attempt = 0;
      let retryTimer: ReturnType<typeof setTimeout> | null = null;
      let channel: RealtimeChannel | null = null;

      const connect = () => {
        if (cancelled) return;

        // De-dupe: if a channel with the same name already exists, remove it first
        try {
          const existing = supabase.getChannels?.().find((c) => c.topic.endsWith(plan.name));
          if (existing) supabase.removeChannel(existing);
        } catch { /* ignore */ }

        const start = performance.now();
        const wired = plan.wire(supabase.channel(plan.name));
        channel = wired;

        wired.subscribe((status, err) => {
          if (cancelled) return;
          if (status === "SUBSCRIBED") {
            attempt = 0;
            setStatus("connected");
            recordMetric({
              route: `realtime:${plan.name}`,
              kind: "ws",
              duration_ms: performance.now() - start,
              status_code: 200,
            });
          } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
            if (cancelled) return;
            if (err) {
              recordError({
                source: "client",
                severity: "warning",
                route: `realtime:${plan.name}`,
                message: `Realtime ${status}: ${String((err as any)?.message ?? err)}`,
                metadata: { kind: "ws_disconnect", status },
              });
            }
            setStatus(navigator.onLine === false ? "disconnected" : "reconnecting");
            // Exponential backoff: 500ms, 1s, 2s, 4s, ... capped
            const delay = Math.min(maxBackoffMs, 500 * 2 ** Math.min(attempt, 6))
              + Math.floor(Math.random() * 250);
            attempt += 1;
            retryTimer = setTimeout(() => {
              try { if (channel) supabase.removeChannel(channel); } catch { /* noop */ }
              channel = null;
              connect();
            }, delay);
          }
        });

        activeChannels.set(plan.name, (activeChannels.get(plan.name) ?? 0) + 1);
      };

      connect();
      closers.push(() => {
        if (retryTimer) clearTimeout(retryTimer);
        const refs = (activeChannels.get(plan.name) ?? 1) - 1;
        if (refs <= 0) activeChannels.delete(plan.name);
        else activeChannels.set(plan.name, refs);
        try {
          if (channel) supabase.removeChannel(channel);
        } catch {
          /* noop */
        }
      });
    }

    return () => {
      cancelled = true;
      closers.forEach((close) => close());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, enabled]);
}

// ---------- Status indicator UI ----------
export function useShouldShowReconnectBanner() {
  const status = useRealtimeStatus();
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (status === "connected" || status === "connecting") {
      setShow(false);
      return;
    }
    // Only show after 2s — avoids flashing on quick blips
    const t = setTimeout(() => setShow(true), 2000);
    return () => clearTimeout(t);
  }, [status]);
  return { status, show };
}
