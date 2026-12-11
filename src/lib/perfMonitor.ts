/**
 * Performance monitoring utilities — records metrics + errors to perf_metrics / error_logs.
 * Batches inserts (max 25 every 5s) to keep DB write pressure low.
 * Safe to call on any client. Silent on failure.
 */
import { supabase } from "@/integrations/supabase/client";

type Kind =
  | "server_fn"
  | "server_route"
  | "client_nav"
  | "route_change"
  | "msg_delivery"
  | "db_query"
  | "external_api"
  | "ws"
  | "bid"
  | "chat"
  | "upload"
  | "stripe"
  | "shipping"
  | "live_view"
  | "image_upload";

type MetricRow = {
  user_id?: string | null;
  route: string;
  method?: string;
  status_code?: number | null;
  duration_ms: number;
  kind?: Kind;
  metadata?: Record<string, unknown>;
};

type ErrorRow = {
  user_id?: string | null;
  severity?: "info" | "warning" | "error" | "critical";
  source?: "client" | "server_fn" | "server_route" | "edge" | "db" | "unknown";
  route?: string;
  message: string;
  stack?: string;
  metadata?: Record<string, unknown>;
};

const metricQueue: MetricRow[] = [];
const errorQueue: ErrorRow[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;
const MAX_BATCH = 25;
const FLUSH_MS = 5000;

function scheduleFlush() {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flush();
  }, FLUSH_MS);
}

async function flush() {
  if (typeof window === "undefined") return;
  // Only signed-in members may write timing reports; a visitor's timings are dropped instead of refused. Error reports are still sent.
  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session) metricQueue.length = 0;
  const m = metricQueue.splice(0, MAX_BATCH);
  const e = errorQueue.splice(0, MAX_BATCH);
  try {
    if (m.length) await supabase.from("perf_metrics").insert(m as any);
  } catch {
    /* ignore */
  }
  try {
    if (e.length) await supabase.from("error_logs").insert(e as any);
  } catch {
    /* ignore */
  }
  if (metricQueue.length || errorQueue.length) scheduleFlush();
}

export function recordMetric(row: MetricRow) {
  if (typeof window === "undefined") return;
  metricQueue.push({
    method: "GET",
    kind: "server_fn",
    metadata: {},
    ...row,
    route: row.route.slice(0, 200),
    duration_ms: Math.max(0, Math.min(600000, Math.round(row.duration_ms))),
  });
  if (metricQueue.length >= MAX_BATCH) void flush();
  else scheduleFlush();
}

export function recordError(row: ErrorRow) {
  if (typeof window === "undefined") return;
  errorQueue.push({
    severity: "error",
    source: "client",
    metadata: {},
    ...row,
    message: row.message.slice(0, 2000),
    stack: row.stack?.slice(0, 8000),
  });
  if (errorQueue.length >= MAX_BATCH) void flush();
  else scheduleFlush();
}

/** Wrap any async fn — records duration + status. Returns the result. */
export async function timed<T>(
  route: string,
  kind: Kind,
  fn: () => Promise<T>,
  meta?: Record<string, unknown>,
): Promise<T> {
  const start = performance.now();
  try {
    const out = await fn();
    recordMetric({
      route,
      kind,
      duration_ms: performance.now() - start,
      status_code: 200,
      metadata: meta,
    });
    return out;
  } catch (err: any) {
    const duration = performance.now() - start;
    recordMetric({
      route,
      kind,
      duration_ms: duration,
      status_code: 500,
      metadata: { ...meta, error: String(err?.message ?? err) },
    });
    recordError({
      route,
      message: String(err?.message ?? err),
      stack: err?.stack,
      source: "client",
      severity: "error",
      metadata: { kind },
    });
    throw err;
  }
}

let installed = false;
/** Hook global window error + unhandledrejection + page-load timing. Call once. */
export function installGlobalPerfHandlers() {
  if (installed || typeof window === "undefined") return;
  installed = true;

  window.addEventListener("error", (ev) => {
    recordError({
      message: ev.message || "window.error",
      stack: ev.error?.stack,
      route: window.location.pathname,
      source: "client",
      severity: "error",
      metadata: { filename: ev.filename, line: ev.lineno, col: ev.colno },
    });
  });

  window.addEventListener("unhandledrejection", (ev) => {
    const reason: any = ev.reason;
    recordError({
      message: String(reason?.message ?? reason ?? "unhandledrejection"),
      stack: reason?.stack,
      route: window.location.pathname,
      source: "client",
      severity: "error",
      metadata: { kind: "unhandledrejection" },
    });
  });

  // Page load timing
  if ("performance" in window) {
    setTimeout(() => {
      try {
        const nav = performance.getEntriesByType?.("navigation")?.[0] as
          | PerformanceNavigationTiming
          | undefined;
        if (nav) {
          recordMetric({
            route: window.location.pathname,
            kind: "client_nav",
            duration_ms: nav.duration,
            status_code: 200,
            metadata: {
              dom: Math.round(nav.domContentLoadedEventEnd),
              load: Math.round(nav.loadEventEnd),
              ttfb: Math.round(nav.responseStart - nav.requestStart),
            },
          });
        }
      } catch {
        /* ignore */
      }
    }, 1500);
  }

  // Flush on hide
  window.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") void flush();
  });
}

// ---------- Message delivery ----------
// Measured on the sender's own device, so no two clocks are compared: from tapping Send until the live update
// carrying that same message comes back. A recipient's device receives the message on that same live-update path.
const sentAt = new Map<string, number>();
export function noteMessageSent(id: string) {
  if (typeof window === "undefined") return;
  if (sentAt.size > 200) sentAt.clear();
  sentAt.set(id, performance.now());
}
export function noteMessageArrived(id: string, where: string) {
  const start = sentAt.get(id);
  if (start === undefined) return;
  sentAt.delete(id);
  recordMetric({ route: `message:${where}`, kind: "msg_delivery", duration_ms: performance.now() - start, status_code: 200 });
}

// ---------- Moving between pages inside the app ----------
let navStart: { at: number; to: string } | null = null;
export function noteRouteChangeStart(to: string) { if (typeof window !== "undefined") navStart = { at: performance.now(), to }; }
/** Called once the new page has been drawn. Dynamic parts of an address are folded so pages of one kind are measured together. */
export function noteRouteChangeDone(to: string) {
  const start = navStart; navStart = null;
  if (!start || start.to !== to) return;
  recordMetric({ route: routeShape(to), kind: "route_change", duration_ms: performance.now() - start.at, status_code: 200 });
}
export function routeShape(path: string): string {
  return path.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ":id").replace(/\/@[^/]+/, "/@:name").replace(/\/\d+(?=\/|$)/g, "/:n");
}
