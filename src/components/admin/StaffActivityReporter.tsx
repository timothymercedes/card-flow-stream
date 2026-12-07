import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useRouterState } from "@tanstack/react-router";
import { useAuth } from "@/hooks/useAuth";
import { getTimesheetStatus, reportIdle, reportStaffActivity } from "@/lib/staffTimesheet.functions";
import { MAX_IDLE_BACKDATE_SECONDS, idleStep, type IdleCommand, type IdleEvent, type IdleState } from "@/lib/staffIdle";

export const TIME_STATUS_KEY = (userId: string | undefined) => ["timesheet-status", userId] as const;

// Shared between the staff-area tabs of one browser, so using one tab is never read as idleness in another.
const ACTIVITY_KEY = "pb-staff-idle-activity", VISIBLE_KEY = "pb-staff-idle-visible", SESSION_KEY = "pb-staff-idle-session";
const store = {
  get(key: string): { id: string; t: number } | null { try { const v = JSON.parse(localStorage.getItem(key) ?? "null") as { id?: unknown; t?: unknown } | null; return v && typeof v.id === "string" && typeof v.t === "number" ? { id: v.id, t: v.t } : null; } catch { return null; } },
  set(key: string, id: string) { try { localStorage.setItem(key, JSON.stringify({ id, t: Date.now() })); } catch { /* private mode: this tab works alone */ } },
};

/**
 * Idle detection, only while clocked in, off break and with idle tracking switched on in the database. It listens
 * for the fact of mouse movement, clicks, keys, scrolling and touch in the staff area (never what or where) and
 * for the staff area going to the background, and reports when a period begins and ends. The server stamps the
 * times. It never clocks anyone out and never touches recorded hours. Closing the browser sends nothing: the
 * period is then flagged as incomplete rather than given an end.
 */
function useIdleDetector(active: boolean, thresholdSeconds: number | null, accountId: string | undefined) {
  const report = useServerFn(reportIdle);
  useEffect(() => {
    if (!active || !thresholdSeconds || !accountId) return;
    const activityKey = `${ACTIVITY_KEY}:${accountId}`, visibleKey = `${VISIBLE_KEY}:${accountId}`, sessionKey = `${SESSION_KEY}:${accountId}`;
    const threshold = thresholdSeconds * 1000, tab = crypto.randomUUID();
    // One name for this browser's open staff area: tabs that are alive together share it, a reopened browser gets a new one.
    let session: string = crypto.randomUUID();
    const joinSession = () => { const s = store.get(sessionKey); if (s && s.id !== session && Date.now() - s.t < 20_000) session = s.id; store.set(sessionKey, session); };
    joinSession();
    const otherTabVisible = () => { const v = store.get(visibleKey); return !!v && v.id !== tab && Date.now() - v.t < 12_000; };
    const onScreen = () => document.visibilityState === "visible";
    let state: IdleState = { phase: onScreen() || otherTabVisible() ? "active" : "hidden", since: Date.now() };
    const queue: IdleCommand[] = [];
    let sending = false, lastConfirm = Date.now(), lastSeen = 0;
    const flush = async () => {
      if (sending) return; sending = true;
      try {
        while (queue.length) {
          const cmd = queue[0];
          if (!cmd) break;
          const ago = Math.max(0, Math.round((Date.now() - cmd.at) / 1000));
          if (cmd.op === "begin" && ago > MAX_IDLE_BACKDATE_SECONDS) { queue.shift(); continue; }
          const res = await report({ data: cmd.op === "begin" ? { op: "begin", kind: cmd.kind, session, secondsAgo: Math.min(ago, MAX_IDLE_BACKDATE_SECONDS), eventAt: new Date(cmd.at).toISOString() } : { op: "end", session, secondsAgo: ago, eventAt: new Date(cmd.at).toISOString() } });
          if (!res.installed) { queue.length = 0; break; }
          queue.shift(); lastConfirm = Date.now();
        }
      } catch { /* offline: kept, and sent with its true moment on the next try */ } finally { sending = false; }
    };
    const dispatch = (event: IdleEvent) => {
      const next = idleStep(state, event, threshold); state = next.state;
      for (const cmd of next.commands) {
        const waiting = queue[queue.length - 1];
        // A period whose start could never be delivered in time was not recorded, so its end is not sent either.
        if (cmd.op === "end" && waiting?.op === "begin" && Date.now() - waiting.at > MAX_IDLE_BACKDATE_SECONDS * 1000) queue.pop(); else queue.push(cmd);
      }
      if (queue.length) void flush();
    };
    const seen = () => { const t = Date.now(); dispatch({ type: "activity", at: t }); if (t - lastSeen >= 1000) { lastSeen = t; store.set(activityKey, tab); } };
    const fromOtherTab = (e: StorageEvent) => { if (e.key === activityKey) dispatch({ type: "activity", at: Date.now() }); };
    const reconcile = () => {
      const t = Date.now(), visible = onScreen() || otherTabVisible();
      if (onScreen()) store.set(visibleKey, tab);
      if (visible && (state.phase === "hidden" || state.phase === "away")) dispatch({ type: "visible", at: t });
      else if (!visible && (state.phase === "active" || state.phase === "idle")) dispatch({ type: "hidden", at: t });
    };
    const tick = () => {
      joinSession(); reconcile(); dispatch({ type: "tick", at: Date.now() });
      if (queue.length) void flush();
      else if ((state.phase === "idle" || state.phase === "away") && Date.now() - lastConfirm >= 60_000 && navigator.onLine) { lastConfirm = Date.now(); void report({ data: { op: "confirm", session } }).catch(() => undefined); }
    };
    const lostConnection = () => {
      // No return moment was observed by the server. Do not reuse the old page session or invent an interval end.
      queue.length = 0; session = crypto.randomUUID(); store.set(sessionKey, session);
      state = { phase: onScreen() ? "active" : "hidden", since: Date.now() };
    };
    const reconnected = () => {
      // A different session flags any old interval without assigning it an end timestamp.
      void report({ data: { op: "end", session, secondsAgo: 0 } }).catch(() => undefined);
      state = { phase: onScreen() ? "active" : "hidden", since: Date.now() };
    };
    window.addEventListener("offline", lostConnection);
    window.addEventListener("online", reconnected);
    const events = ["pointerdown", "pointermove", "keydown", "wheel", "scroll", "touchstart"] as const;
    for (const e of events) window.addEventListener(e, seen, { passive: true, capture: true });
    window.addEventListener("storage", fromOtherTab);
    document.addEventListener("visibilitychange", reconcile);
    const timer = setInterval(tick, 5000);
    return () => {
      clearInterval(timer); window.removeEventListener("offline", lostConnection); window.removeEventListener("online", reconnected); window.removeEventListener("storage", fromOtherTab); document.removeEventListener("visibilitychange", reconcile);
      for (const e of events) window.removeEventListener(e, seen, { capture: true });
      // Leaving the staff area took an interaction, so a period open on this page ends here. (A break or clock-out has already closed it on the server.)
      if (state.phase === "idle" || state.phase === "away") void report({ data: { op: "end", session, secondsAgo: 0 } }).catch(() => undefined);
    };
  }, [active, thresholdSeconds, accountId, report]);
}

/**
 * Runs only inside the staff area and only while the person is clocked in and not on a break. Once a
 * minute, if the staff area is on screen and connected, it reports one yes/no: was anything clicked,
 * tapped or typed here in the last minute. It never looks at what, and it sends nothing while the tab is
 * in the background or offline, so that time is not mistaken for inactivity.
 */
export function StaffActivityReporter() {
  const { user } = useAuth();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const timesheetPage = pathname === "/admin/timesheet" || pathname === "/admin/owner/timesheets";
  const status = useQuery({ queryKey: TIME_STATUS_KEY(user?.id), enabled: !!user, queryFn: useServerFn(getTimesheetStatus), staleTime: 30_000, retry: false });
  const report = useServerFn(reportStaffActivity);
  const s = status.data;
  const active = !!s && s.installed && s.is_staff && !!s.shift && !s.shift.break_started_at;
  useIdleDetector(active && timesheetPage && !!s.acknowledged, s && s.installed && typeof s.idle_threshold_seconds === "number" ? s.idle_threshold_seconds : null, user?.id);
  useEffect(() => {
    if (!active) return;
    let interacted = true; // clocking in or returning from a break was itself an interaction
    const mark = () => { interacted = true; };
    const events = ["pointerdown", "keydown", "wheel", "touchstart"] as const;
    for (const e of events) window.addEventListener(e, mark, { passive: true });
    const send = () => {
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      const value = interacted; interacted = false;
      void report({ data: { interacted: value } }).catch(() => { if (value) interacted = true; });
    };
    send();
    const timer = setInterval(send, 60_000);
    return () => { clearInterval(timer); for (const e of events) window.removeEventListener(e, mark); };
  }, [active, report]);
  return null;
}
