// Idle time for staff timesheets: the notice that discloses it, and the rules the timesheet page follows to decide
// when an idle or away period begins and ends. Nothing here changes recorded hours.
import { MONITORING_NOTICE, TIMESHEET_POLICY_VERSION } from "./staffTimesheet";

export const DEFAULT_IDLE_THRESHOLD_SECONDS = 300;
export const DEFAULT_ACTIVITY_SETTINGS = { idle_seconds: 300, away_seconds: 900, reminder_seconds: 1800 } as const;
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
/** Version 3: activity status (Active, Idle, Away, On Break, Offline, Clocked Out), disconnection records, the reminder, and the right to explain a record. */
export function monitoringNoticeV3(settings: { idle_seconds: number; away_seconds: number; reminder_seconds: number } = DEFAULT_ACTIVITY_SETTINGS): Notice {
  const idle = thresholdLabel(settings.idle_seconds), away = thresholdLabel(settings.away_seconds), reminder = thresholdLabel(settings.reminder_seconds);
  return {
    version: 3,
    recorded: [
      MONITORING_NOTICE.recorded[0],
      `Your status while you are clocked in: Active, Idle, Away, On Break or Offline. It is worked out only from the management area (the staff tools of PullBid Live): your browser notices whether there is any mouse movement, click, key press, scrolling or touch there. It notices only that something happened, never what.`,
      `Idle time. After ${idle} in a row with no interaction in the management area, an idle record begins at that ${idle} mark.`,
      `Away time. If the same stretch reaches ${away}, it is recorded as away from that mark on. It is one stretch, counted once, and it ends at the moment you next interact, when you are shown as Active again.`,
      "Disconnected time. If the server hears nothing at all from your management area (connection lost, device asleep, browser closed) for more than two and a half minutes, that silence is recorded as disconnected, kept apart from idle and away. It is worked out by the server from when it last heard from you, not reported by your browser.",
      "Each record keeps its date, start, end, length, the shift it belongs to and whether it was idle, away or disconnected. All your open tabs and devices count as one person: interaction in any of them means you are active, and no time is counted twice.",
      `A reminder. After ${reminder} with no interaction while you are clocked in, you receive one notice in case you forgot to clock out or start a break. It changes nothing.`,
      MONITORING_NOTICE.recorded[1], MONITORING_NOTICE.recorded[2], MONITORING_NOTICE.recorded[3],
    ],
    never: [...MONITORING_NOTICE.never.slice(0, 1), "Where your mouse is, what you click or scroll, or which page you are looking at.", "Private messages, personal browsing, or anything outside the management area.", ...MONITORING_NOTICE.never.slice(1)],
    access: [
      "You see your own timesheet, including every one of your own inactivity records, and you can add an explanation to any of them (for example, that you were reading evidence). No other staff member, Admin, Moderator or Support account can see it.",
      "The Owner sees every staff member's status, timesheet and inactivity report, reads the explanations, and keeps time under the same rules.",
      MONITORING_NOTICE.access[2],
    ],
    calculation: [
      "Recorded shift time = clock-out − clock-in − recorded breaks. Nothing below ever changes it.",
      "Every moment of a shift is exactly one of: active, idle, away, disconnected or on a break.",
      "Combined inactivity = idle time + away time. Disconnected time is shown separately.",
      "Active time = recorded shift time − idle − away − disconnected.",
    ],
    meaning: "Inactivity does not mean you were not working: you may have been reading evidence, reviewing documents or doing other legitimate work without touching the screen. These figures are shown beside your hours for information. They never automatically reduce your recorded hours or pay, nobody is clocked out because of inactivity, and nobody is disciplined on inactivity alone. Nothing is recorded during a break or after you clock out, and no record exists for any shift before this was switched on.",
  };
}
/** The notice for the version the database is asking people to acknowledge, or null for a version this code does not know. */
export function monitoringNotice(version: number | undefined, thresholdSeconds?: number, settings?: { idle_seconds: number; away_seconds: number; reminder_seconds: number }): Notice | null {
  if (version == null || version === 1) return { version: 1, ...MONITORING_NOTICE };
  if (version === 2 && version <= TIMESHEET_POLICY_VERSION) return monitoringNoticeV2(thresholdSeconds ?? 180);
  if (version === 3 && version <= TIMESHEET_POLICY_VERSION) return monitoringNoticeV3(settings ?? (thresholdSeconds ? { ...DEFAULT_ACTIVITY_SETTINGS, idle_seconds: thresholdSeconds, away_seconds: Math.max(DEFAULT_ACTIVITY_SETTINGS.away_seconds, thresholdSeconds + 60) } : undefined));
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

export const IDLE_LABELS = { idle: "Idle", away: "Away", disconnected: "Disconnected" } as const;
export const IDLE_EXPLAINER = "Active time is recorded shift time minus idle, away and disconnected time. These figures are shown for information only: they never reduce recorded hours or pay, and inactivity does not by itself mean someone was not working.";
export const LIVE_STATUS_LABEL = { active: "Active", idle: "Idle", away: "Away", on_break: "On Break", offline: "Offline", clocked_out: "Clocked Out" } as const;
export const LIVE_STATUS_MEANING = { active: "Clocked in and interacting with the management tools.", idle: "Clocked in, connected, no interaction for the idle time.", away: "Clocked in, connected, no interaction for the away time.",
  on_break: "On a break they started themselves.", offline: "Clocked in, but nothing has been heard from their management area.", clocked_out: "Not currently working." } as const;

// ---- activity status: idle, then away, by how long there has been no interaction -----------------------
/** active: counting from the last interaction. idle: an idle record is open. away: the same stretch passed the away time. */
export type QuietPhase = "active" | "idle" | "away";
export type QuietState = { phase: QuietPhase; /** The last interaction. */ since: number; reminded: boolean };
export type QuietEvent = { type: "activity" | "tick"; at: number };
export type QuietCommand = IdleCommand | { op: "remind"; at: number };
/**
 * One step of the status rules. Idle begins at the exact moment the idle time is reached and becomes away at the exact
 * moment the away time is reached, as one stretch counted once; any interaction ends it at that moment and the person
 * is active again. The reminder is raised once per stretch. Nothing here ends a shift or changes recorded hours.
 */
export function quietStep(state: QuietState, event: QuietEvent, times: { idleMs: number; awayMs: number; reminderMs: number }): { state: QuietState; commands: QuietCommand[] } {
  const { phase, since } = state, at = event.at;
  if (event.type === "activity") {
    if (phase === "active") return { state: { phase, since: Math.max(since, at), reminded: false }, commands: [] };
    return { state: { phase: "active", since: at, reminded: false }, commands: [{ op: "end", at }] };
  }
  const commands: QuietCommand[] = []; let next: QuietState = state;
  if (phase === "active" && at - since >= times.idleMs) { next = { ...next, phase: "idle" }; commands.push({ op: "begin", kind: "idle", at: since + times.idleMs }); }
  if (next.phase === "idle" && at - since >= times.awayMs) { next = { ...next, phase: "away" }; commands.push({ op: "begin", kind: "away", at: since + times.awayMs }); }
  if (!next.reminded && at - since >= times.reminderMs) { next = { ...next, reminded: true }; commands.push({ op: "remind", at }); }
  return { state: next, commands };
}
export const IDLE_NOT_MONITORED = "Idle time was not being collected for this period, so no idle figure exists for it.";
