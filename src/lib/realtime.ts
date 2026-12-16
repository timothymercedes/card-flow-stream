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
// Channels whose last report was an error and that are waiting to retry; the banner reflects only these.
const failingChannels = new Set<string>();
function channelRecovered(name: string) {
  failingChannels.delete(name);
  if (failingChannels.size === 0 && (typeof navigator === "undefined" || navigator.onLine !== false)) setStatus("connected");
}

if (typeof window !== "undefined") {
  // Translate browser online/offline into our status
  window.addEventListener("online", () => {
    setStatus(failingChannels.size > 0 ? "reconnecting" : "connected");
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
type ChannelPlan = { name: string; wire: (ch: RealtimeChannel) => RealtimeChannel; /** The plain `.on(...)` listeners of this channel as of the latest render, or null when the setup does more than chain `.on(...)`. */ bindings: (() => Binding[]) | null };

/** The table each database-change listener names, in first-seen order; other listeners (broadcast, presence) have none. */
export function splitBindingsByTable(bindings: readonly { type: string; table: string | undefined }[]): (string | null)[] {
  const tables: (string | null)[] = [];
  for (const b of bindings) {
    const key = b.type === "postgres_changes" && b.table ? b.table : null;
    if (!tables.includes(key)) tables.push(key);
  }
  return tables;
}

function recordBindings(setup: SetupFn): { seen: Binding[]; plain: boolean } {
  const seen: Binding[] = [];
  let plain = true;
  const recorder: unknown = new Proxy({}, {
    get: (_t, prop) => {
      if (prop === "on") return (type: string, filter: Binding["filter"], ...rest: unknown[]) => { seen.push({ type, filter, args: [type, filter, ...rest] }); return recorder; };
      plain = false;
      return () => recorder;
    },
  });
  setup(recorder as RealtimeChannel);
  return { seen, plain };
}
const tableOf = (b: Binding) => (b.type === "postgres_changes" && b.filter?.table ? b.filter.table : null);

/**
 * Turns one setup into one channel per table. A setup that does anything other than chain `.on(...)` is
 * left exactly as written, on its single channel.
 */
function planChannels(name: string, setupRef: { current: SetupFn }): ChannelPlan[] {
  const whole: ChannelPlan[] = [{ name, wire: (ch) => setupRef.current(ch), bindings: null }];
  let first: { seen: Binding[]; plain: boolean };
  try { first = recordBindings(setupRef.current); } catch { return whole; }
  if (!first.plain) return whole;
  const tables = splitBindingsByTable(first.seen.map((b) => ({ type: b.type, table: b.filter?.table })));
  if (tables.length === 0) return whole;
  return tables.map((table, index) => {
    // Replays this table's listeners with the handlers of the latest render.
    const bindings = () => recordBindings(setupRef.current).seen.filter((b) => tableOf(b) === table);
    return {
      // The first keeps the original name, so a channel with one table is exactly what it was.
      name: index === 0 ? name : `${name}~${table ?? "events"}`,
      bindings,
      wire: (ch) => {
        let wired = ch;
        for (const b of bindings()) wired = (wired.on as (...a: unknown[]) => RealtimeChannel)(...b.args);
        return wired;
      },
    };
  });
}

// ---------- Channels kept across a page change ----------
// Every page draws its own frame, so moving between pages closed and reopened the same live-update channels
// (cart, notices, chat counts…) dozens of times. A channel a page lets go of is now kept for a moment; when the
// next page asks for the same channel with the same listeners it simply takes it over, with its own handlers.
type Handler = (...args: unknown[]) => unknown;
type Live = { channel: RealtimeChannel; shape: string; handlers: Handler[]; onStatus: ((status: string, err?: unknown) => void) | null };
const parked = new Map<string, { live: Live; timer: ReturnType<typeof setTimeout> }>();
export const CHANNEL_KEEP_MS = 4000;
/** What a channel listens to, without the handlers: two channels with the same shape are interchangeable. */
export function bindingShape(bindings: readonly { type: string; filter: unknown }[]): string {
  return JSON.stringify(bindings.map((b) => [b.type, b.filter ?? null]));
}
/** Connected, or still connecting: either way the next page can take it over. */
const reusable = (ch: RealtimeChannel) => ["joined", "joining"].includes(String((ch as { state?: string }).state));
const handlerOf = (b: Binding): Handler => (typeof b.args[b.args.length - 1] === "function" ? (b.args[b.args.length - 1] as Handler) : () => undefined);
function dropParked(name: string) {
  const kept = parked.get(name);
  if (!kept) return;
  clearTimeout(kept.timer); parked.delete(name);
  try { void supabase.removeChannel(kept.live.channel); } catch { /* noop */ }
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

      let live: Live | null = null;

      // Only the channel currently in use may report. Removing a channel (on retry or de-dupe) makes the library
      // report CLOSED for it; treating that as a new failure scheduled another retry, which removed the fresh
      // channel and so on, so one hiccup kept "Reconnecting…" coming back for as long as the page stayed open.
      const onStatus = (status: string, err: unknown, start: number, source: RealtimeChannel | null) => {
        if (cancelled || !source || source !== channel) return;
        if (status === "SUBSCRIBED") {
          attempt = 0;
          channelRecovered(plan.name);
          recordMetric({ route: `realtime:${plan.name}`, kind: "ws", duration_ms: performance.now() - start, status_code: 200 });
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          if (err) {
            recordError({
              source: "client",
              severity: "warning",
              route: `realtime:${plan.name}`,
              message: `Realtime ${status}: ${String((err as any)?.message ?? err)}`,
              metadata: { kind: "ws_disconnect", status },
            });
          }
          failingChannels.add(plan.name);
          setStatus(navigator.onLine === false ? "disconnected" : "reconnecting");
          if (retryTimer) clearTimeout(retryTimer);
          // Exponential backoff: 500ms, 1s, 2s, 4s, ... capped
          const delay = Math.min(maxBackoffMs, 500 * 2 ** Math.min(attempt, 6))
            + Math.floor(Math.random() * 250);
          attempt += 1;
          retryTimer = setTimeout(() => {
            retryTimer = null;
            const old = channel;
            channel = null; live = null; // detach first, so the CLOSED report from removing it is ignored
            try { if (old) supabase.removeChannel(old); } catch { /* noop */ }
            connect();
          }, delay);
        }
      };

      const connect = () => {
        if (cancelled) return;
        const now = plan.bindings ? plan.bindings() : null;

        // Take over the same channel the previous page just let go of, instead of closing and reopening it.
        const kept = parked.get(plan.name);
        if (kept) {
          clearTimeout(kept.timer); parked.delete(plan.name);
          if (now && kept.live.shape === bindingShape(now) && reusable(kept.live.channel)) {
            live = kept.live; channel = live.channel;
            live.handlers = now.map(handlerOf);
            const start = performance.now();
            const taken = live.channel;
            live.onStatus = (status, err) => onStatus(status, err, start, taken);
            attempt = 0;
            channelRecovered(plan.name);
            activeChannels.set(plan.name, (activeChannels.get(plan.name) ?? 0) + 1);
            return;
          }
          try { void supabase.removeChannel(kept.live.channel); } catch { /* noop */ }
        }

        // De-dupe: if a channel with the same name already exists, remove it first
        try {
          const existing = supabase.getChannels?.().find((c) => c.topic.endsWith(plan.name));
          if (existing) supabase.removeChannel(existing);
        } catch { /* ignore */ }

        const start = performance.now();
        let wired: RealtimeChannel;
        if (now) {
          // Listeners call through to replaceable handlers, so the channel can outlive the page that opened it.
          const mine: Live = { channel: supabase.channel(plan.name), shape: bindingShape(now), handlers: now.map(handlerOf), onStatus: null };
          wired = mine.channel;
          now.forEach((b, i) => { wired = (wired.on as (...a: unknown[]) => RealtimeChannel)(...b.args.slice(0, -1), (...args: unknown[]) => mine.handlers[i]?.(...args)); });
          mine.channel = wired;
          const own = wired;
          mine.onStatus = (status, err) => onStatus(status, err, start, own);
          live = mine;
          channel = wired;
          wired.subscribe((status, err) => mine.onStatus?.(status, err));
        } else {
          wired = plan.wire(supabase.channel(plan.name));
          const own = wired;
          channel = wired;
          wired.subscribe((status, err) => onStatus(status, err, start, own));
        }

        activeChannels.set(plan.name, (activeChannels.get(plan.name) ?? 0) + 1);
      };

      connect();
      closers.push(() => {
        if (retryTimer) clearTimeout(retryTimer);
        if (failingChannels.has(plan.name)) channelRecovered(plan.name); // a page that is gone no longer holds the banner up
        const refs = (activeChannels.get(plan.name) ?? 1) - 1;
        if (refs <= 0) activeChannels.delete(plan.name);
        else activeChannels.set(plan.name, refs);
        const mine = live;
        if (mine && channel && reusable(channel) && !parked.has(plan.name)) {
          // Keep it for the next page; until someone takes it over its events go nowhere, exactly as if it were closed.
          mine.handlers = []; mine.onStatus = null;
          parked.set(plan.name, { live: mine, timer: setTimeout(() => dropParked(plan.name), CHANNEL_KEEP_MS) });
          return;
        }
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
    // Only sustained interruptions show; pickup refresh fallback continues during transient blips.
    const t = setTimeout(() => setShow(true), 5000);
    return () => clearTimeout(t);
  }, [status]);
  return { status, show };
}
