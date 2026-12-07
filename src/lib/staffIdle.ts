// Idle time for staff timesheets: the notice that discloses it, and the rules the timesheet page follows to decide
// when an idle or away period begins and ends. Nothing here changes recorded hours.
import { MONITORING_NOTICE, TIMESHEET_POLICY_VERSION } from "./staffTimesheet";

export const DEFAULT_IDLE_THRESHOLD_SECONDS = 180;
export const IDLE_THRESHOLD_CHOICES = [60, 120, 180, 300, 600, 900] as const;
/** "3 minutes", "90 seconds". */
export const thresholdLabel = (seconds: number) => seconds % 60 === 0 ? `${seconds / 60} minute${seconds === 60 ? "" : "s"}` : `${seconds} seconds`;

export type Notice = { version: number; recorded: readonly string[]; never: readonly string[]; access: readonly string[]; meaning: string; calculation?: readonly string[] };
/** Version 2 of the notice: everything in version 1, plus exactly what idle detection notices and how idle time is worked out. */
export function monitoringNoticeV2(thresholdSeconds: number = DEFAULT_IDLE_THRESHOLD_SECONDS): Notice {
  const t = thresholdLabel(thresholdSeconds);
  return {
    version: 2,
    recorded: [
      MONITORING_NOTICE.recorded[0],
      `Idle time. While you are clocked in, not on a break, and the timesheet page is open on your screen, your browser notices whether there is any mouse movement, click, key press, scrolling or touch in the timesheet page. It notices only that something happened, never what. After ${t} in a row with none of these, an idle period begins at that ${t} mark, and it ends at the moment you next interact. The first ${t} are not counted as idle.`,
      `Away / unverified time. When the timesheet page is in the background (another tab or app, a minimised window or a locked screen) for more than ${t}, an away period begins at that mark and ends when you come back. This is kept apart from idle time: we cannot see what you do elsewhere and do not assume you stopped working.`,
      "If your browser is closed, loses its connection or stops reporting while an idle or away period is open, that period is flagged as incomplete for review. An end time is never filled in for it and it is not counted.",
      MONITORING_NOTICE.recorded[1], MONITORING_NOTICE.recorded[2], MONITORING_NOTICE.recorded[3],
    ],
    never: [...MONITORING_NOTICE.never.slice(0, 1), "Where your mouse is, what you click or scroll, or which page you are looking at.", ...MONITORING_NOTICE.never.slice(1)],
    access: [
      "You see your own timesheet, including your own idle and away periods. No other staff member, Admin, Moderator or Support account can see it.",
      "The Owner sees every staff member's timesheet and idle report, and keeps time under the same rules.",
      MONITORING_NOTICE.access[2],
    ],
    calculation: [
      "Recorded shift time = clock-out − clock-in − recorded breaks.",
      "Confirmed idle time = the total of your completed idle periods.",
      "Calculated active time = recorded shift time − confirmed idle time.",
      "Away / unverified time is shown separately and is never added to idle time.",
    ],
    meaning: `Idle and away time are shown beside your hours. They never automatically reduce your recorded hours or compensation, and nobody is ever clocked out because of inactivity. These signals are sent by your own browser: they are not verified and are not proof that work was or was not done. Nothing is recorded during a break or after you clock out, and no idle time exists for any shift before idle tracking began. The Owner can change the ${t} threshold; the value in force is always shown here and every period keeps the threshold it began under.`,
  };
}
/** The notice for the version the database is asking people to acknowledge, or null for a version this code does not know. */
export function monitoringNotice(version: number | undefined, thresholdSeconds?: number): Notice | null {
  if (version == null || version === 1) return { version: 1, ...MONITORING_NOTICE };
  if (version === 2 && version <= TIMESHEET_POLICY_VERSION) return monitoringNoticeV2(thresholdSeconds);
  return null;
}

// ---- when a period begins and ends -------------------------------------------------------------------
/** active: on screen, counting down. idle: an idle period is open. hidden: in the background, counting down. away: an away period is open. */
export type IdlePhase = "active" | "idle" | "hidden" | "away";
/** `since` is the last interaction (active), or when the timesheet page went to the background (hidden). */
export type IdleState = { phase: IdlePhase; since: number };
export type IdleEvent = { type: "activity" | "hidden" | "visible" | "tick"; at: number };
export type IdleCommand = { op: "begin"; kind: "idle" | "away"; at: number } | { op: "end"; at: number };
/**
 * One step of the rules. An idle period begins at the exact moment the threshold is reached (never at the last
 * interaction) and ends at the moment of the next interaction. Going to the background ends an idle period and
 * starts a separate countdown; only past the threshold does an away period begin, at that mark. The countdown itself
 * is never part of a period, and at most one period is open, so idle and away cannot overlap.
 */
export function idleStep(state: IdleState, event: IdleEvent, thresholdMs: number): { state: IdleState; commands: IdleCommand[] } {
  const { phase, since } = state, at = event.at;
  switch (event.type) {
    case "activity":
      if (phase === "active") return { state: { phase, since: Math.max(since, at) }, commands: [] };
      if (phase === "idle") return { state: { phase: "active", since: at }, commands: [{ op: "end", at }] };
      return { state, commands: [] }; // nothing is seen while in the background
    case "hidden":
      if (phase === "active") return { state: { phase: "hidden", since: at }, commands: [] };
      if (phase === "idle") return { state: { phase: "hidden", since: at }, commands: [{ op: "end", at }] };
      return { state, commands: [] };
    case "visible":
      if (phase === "hidden") return { state: { phase: "active", since: at }, commands: [] };
      if (phase === "away") return { state: { phase: "active", since: at }, commands: [{ op: "end", at }] };
      return { state, commands: [] };
    case "tick":
      if (phase === "active" && at - since >= thresholdMs) return { state: { phase: "idle", since }, commands: [{ op: "begin", kind: "idle", at: since + thresholdMs }] };
      if (phase === "hidden" && at - since >= thresholdMs) return { state: { phase: "away", since }, commands: [{ op: "begin", kind: "away", at: since + thresholdMs }] };
      return { state, commands: [] };
  }
}
/** The furthest back the server accepts the start of a period, in seconds. */
export const MAX_IDLE_BACKDATE_SECONDS = 300;

export const IDLE_LABELS = { idle: "Idle", away: "Away / unverified" } as const;
export const IDLE_EXPLAINER = "Calculated active time is recorded shift time minus confirmed idle time. Idle and away time are shown for information only: they never reduce recorded hours or compensation, and away time is not counted as idle.";
export const IDLE_NOT_MONITORED = "Idle time was not being collected for this period, so no idle figure exists for it.";
