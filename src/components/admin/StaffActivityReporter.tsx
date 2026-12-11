import { useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import { useRouterState } from "@tanstack/react-router";
import { useAuth } from "@/hooks/useAuth";
import { getTimesheetStatus, reportIdle, reportPresence } from "@/lib/staffTimesheet.functions";
import { MAX_IDLE_BACKDATE_SECONDS, idleStep, quietStep, type IdleCommand, type IdleEvent, type IdleState, type QuietEvent, type QuietState } from "@/lib/staffIdle";
import type { ActivitySettings } from "@/lib/staffTimesheet";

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
 * Activity status (once it is in the database). Runs in every open management tab while the person is clocked in,
 * off break and has acknowledged the notice. It listens only for the fact of mouse movement, clicks, keys, scrolling
 * and touch in the management area, shares that between this browser's tabs, and reports when a stretch of
 * inactivity becomes idle, then away, and when it ends. It never clocks anyone out and never touches recorded hours.
 */
function useActivityDetector(active: boolean, settings: ActivitySettings | null, accountId: string | undefined, sessionRef: { current: string }, onEndedElsewhere: { current: (() => void) | null }) {
  const report = useServerFn(reportIdle);
  const idle = settings?.idle_seconds, away = settings?.away_seconds, reminder = settings?.reminder_seconds;
  useEffect(() => {
    if (!active || !idle || !away || !reminder || !accountId) return;
    const activityKey = `${ACTIVITY_KEY}:${accountId}`, sessionKey = `${SESSION_KEY}:${accountId}`, tab = crypto.randomUUID();
    const times = { idleMs: idle * 1000, awayMs: away * 1000, reminderMs: reminder * 1000 };
    const joinSession = () => { const s = store.get(sessionKey); if (s && s.id !== sessionRef.current && Date.now() - s.t < 20_000) sessionRef.current = s.id; store.set(sessionKey, sessionRef.current); };
    joinSession();
    let state: QuietState = { phase: "active", since: Date.now(), reminded: false };
    const queue: IdleCommand[] = [];
    let sending = false, lastConfirm = Date.now(), lastSeen = 0;
    const restart = () => { queue.length = 0; state = { phase: "active", since: Date.now(), reminded: false }; };
    onEndedElsewhere.current = () => { if (state.phase !== "active") restart(); };
    const flush = async () => {
      if (sending) return; sending = true;
      try {
        while (queue.length) {
          const cmd = queue[0];
          if (!cmd) break;
          const ago = Math.max(0, Math.round((Date.now() - cmd.at) / 1000)), session = sessionRef.current;
          if (cmd.op === "begin" && ago > MAX_IDLE_BACKDATE_SECONDS) { queue.shift(); continue; }
          const res = await report({ data: cmd.op === "begin" ? { op: "begin", kind: cmd.kind, session, secondsAgo: Math.min(ago, MAX_IDLE_BACKDATE_SECONDS), eventAt: new Date(cmd.at).toISOString() } : { op: "end", session, secondsAgo: ago, eventAt: new Date(cmd.at).toISOString() } });
          if (!res.installed) { queue.length = 0; break; }
          // Working on another tab or device: this one starts counting again from now.
          if (res.activeElsewhere) { restart(); break; }
          queue.shift(); lastConfirm = Date.now();
        }
      } catch { /* offline: kept, and sent with its true moment on the next try */ } finally { sending = false; }
    };
    const dispatch = (event: QuietEvent) => {
      const next = quietStep(state, event, times); state = next.state;
      for (const cmd of next.commands) {
        if (cmd.op === "remind") { toast("You are still clocked in", { id: "staff-quiet-reminder", description: "There has been no activity in the management area for a while. If you have finished, clock out or start a break. Nothing has been changed.", duration: 60_000 }); continue; }
        const waiting = queue[queue.length - 1];
        if (cmd.op === "end" && waiting?.op === "begin" && Date.now() - waiting.at > MAX_IDLE_BACKDATE_SECONDS * 1000) queue.pop(); else queue.push(cmd);
      }
      if (queue.length) void flush();
    };
    const seen = () => { const t = Date.now(); if (state.phase !== "active") toast.dismiss("staff-quiet-reminder"); dispatch({ type: "activity", at: t }); if (t - lastSeen >= 1000) { lastSeen = t; store.set(activityKey, tab); } };
    const fromOtherTab = (e: StorageEvent) => { if (e.key === activityKey) dispatch({ type: "activity", at: Date.now() }); };
    const tick = () => {
      joinSession(); dispatch({ type: "tick", at: Date.now() });
      if (queue.length) void flush();
      else if (state.phase !== "active" && Date.now() - lastConfirm >= 60_000 && navigator.onLine) { lastConfirm = Date.now(); void report({ data: { op: "confirm", session: sessionRef.current } }).catch(() => undefined); }
    };
    // After a lost connection the server works out the silence itself from when it last heard from this person.
    const reconnected = () => restart();
    window.addEventListener("online", reconnected);
    const events = ["pointerdown", "pointermove", "keydown", "wheel", "scroll", "touchstart"] as const;
    for (const e of events) window.addEventListener(e, seen, { passive: true, capture: true });
    window.addEventListener("storage", fromOtherTab);
    const timer = setInterval(tick, 5000);
    return () => {
      clearInterval(timer); window.removeEventListener("online", reconnected); window.removeEventListener("storage", fromOtherTab); onEndedElsewhere.current = null;
      for (const e of events) window.removeEventListener(e, seen, { capture: true });
      if (state.phase !== "active") void report({ data: { op: "end", session: sessionRef.current, secondsAgo: 0 } }).catch(() => undefined);
    };
  }, [active, idle, away, reminder, accountId, report, sessionRef, onEndedElsewhere]);
}

export const TEAM_LIVE_KEY = ["staff-live-status"] as const;
/**
 * Runs only inside the management area and only while the person is clocked in. About once a minute every open tab
 * reports "connected" and one yes/no: was anything clicked, tapped or typed here since the last report. It never
 * looks at what. Before activity status exists in the database the same report feeds the older minute record, and
 * only while the tab is on screen.
 */
export function StaffActivityReporter() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const timesheetPage = pathname === "/admin/timesheet" || pathname === "/admin/owner/timesheets";
  const status = useQuery({ queryKey: TIME_STATUS_KEY(user?.id), enabled: !!user, queryFn: useServerFn(getTimesheetStatus), staleTime: 30_000, retry: false });
  const report = useServerFn(reportPresence);
  const s = status.data;
  const clockedIn = !!s && s.installed && s.is_staff && !!s.shift;
  const active = clockedIn && !s.shift?.break_started_at;
  const settings = s && s.installed && s.activity_settings ? s.activity_settings : null;
  const sessionRef = useRef<string>(""), endedElsewhere = useRef<(() => void) | null>(null);
  if (!sessionRef.current && typeof crypto !== "undefined") sessionRef.current = crypto.randomUUID();
  // Step 4 only (no activity status yet): the earlier detector, on the timesheet pages.
  useIdleDetector(active && timesheetPage && !!s.acknowledged && !settings, s && s.installed && typeof s.idle_threshold_seconds === "number" ? s.idle_threshold_seconds : null, user?.id);
  useActivityDetector(active && !!s.acknowledged, settings, user?.id, sessionRef, endedElsewhere);
  const userId = user?.id, known = s && s.installed ? s.live?.status : undefined;
  useEffect(() => {
    // While on a break the tab still says "connected", so returning from the break is never read as a disconnection.
    if (!clockedIn || !sessionRef.current) return;
    let interacted = true; // clocking in or returning from a break was itself an interaction
    const mark = () => { interacted = true; };
    const events = ["pointerdown", "keydown", "wheel", "touchstart"] as const;
    for (const e of events) window.addEventListener(e, mark, { passive: true });
    const send = () => {
      if (!navigator.onLine) return;
      const value = interacted, visible = document.visibilityState === "visible"; interacted = false;
      void report({ data: { session: sessionRef.current, interacted: value, visible } }).then((res) => {
        if (!res.installed || !res.live) return;
        // Interaction on another device ended the record this tab was holding.
        if (res.live.status === "active") endedElsewhere.current?.();
        if (res.live.status !== known) void qc.invalidateQueries({ queryKey: TIME_STATUS_KEY(userId) });
      }).catch(() => { if (value) interacted = true; });
    };
    send();
    const timer = setInterval(send, 60_000);
    window.addEventListener("online", send);
    return () => { clearInterval(timer); window.removeEventListener("online", send); for (const e of events) window.removeEventListener(e, mark); };
  }, [clockedIn, active, report, qc, userId, known]);
  return null;
}
