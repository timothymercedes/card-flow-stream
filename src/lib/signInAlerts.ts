// Security alerts grouped into one investigation per account (pure, client-safe). Every underlying event keeps its own
// identity and original time; grouping only changes how they are presented.
export type SecurityEvent = { id: string; user_id: string | null; event: string; risk_level: string; status: string; created_at: string; country: string | null; resolved_at: string | null; resolution_note: string | null;
  /** A label for "this kind of browser on this network" (two one-way hashes), when known. Never an address or device detail. */
  session?: string | null;
  /** Approximate city and state, when the sign-in carried them. */ place?: string | null;
  /** Combined risk score, the signals behind it and what staff are advised to consider (investigations only). */ score?: number | null; reasons?: string[]; advice?: string | null };
export type AlertInvestigation = { userId: string; username: string | null; total: number; open: number; highest: string; firstAt: string; lastAt: string; kinds: Record<string, number>; events: SecurityEvent[] };

const ORDER = ["low", "medium", "high", "critical"];
export const riskRank = (level: string) => Math.max(0, ORDER.indexOf(level));
export const EVENT_LABEL: Record<string, string> = {
  new_device: "Sign-in from a device not seen before", new_device_new_country: "Sign-in from a new device in a new country", impossible_travel: "Sign-ins too far apart to travel between",
  device_forgotten: "Member removed a device from their recognised devices",
  recognised_browser: "Known browser with a new device ID (recognised, no alert sent)",
  known_device_new_location: "Known device in a new place (travel or network change, no alert sent)",
  concurrent_sessions: "Active on two distant devices at the same time", sign_in_risk: "Several risk signals on one sign-in",
};
/** Alerts about how an account signed in. They belong to Security alerts, never to Promotion review. */
export const SIGN_IN_EVENTS = ["new_device", "new_device_new_country", "impossible_travel", "recognised_browser", "device_forgotten", "known_device_new_location", "concurrent_sessions", "sign_in_risk"] as const;
export const isSignInEvent = (event: string) => (SIGN_IN_EVENTS as readonly string[]).includes(event);
/**
 * A routine alert: a low-risk sign-in from a device ID not seen before, in a country the account already used.
 * Only these may be reviewed together in bulk; a new country, impossible travel or anything above low risk is
 * always left open for its own review, for every account including the Owner's.
 */
export const isRoutineSignInAlert = (e: { event: string; risk_level: string }) => e.event === "new_device" && e.risk_level === "low";
export const eventLabel = (event: string) => EVENT_LABEL[event] ?? event.replace(/_/g, " ");

/** One investigation per account, the most serious and most recent first. No event is dropped or merged. */
export function groupAlerts(events: readonly SecurityEvent[], names: ReadonlyMap<string, string> = new Map()): AlertInvestigation[] {
  const by = new Map<string, SecurityEvent[]>();
  for (const e of events) { const key = e.user_id ?? "unknown"; by.set(key, [...(by.get(key) ?? []), e]); }
  return [...by].map(([userId, list]) => {
    const sorted = [...list].sort((a, b) => b.created_at.localeCompare(a.created_at));
    const open = sorted.filter((e) => e.status === "open");
    const kinds: Record<string, number> = {};
    for (const e of sorted) kinds[e.event] = (kinds[e.event] ?? 0) + 1;
    const judged = open.length ? open : sorted;
    return { userId, username: names.get(userId) ?? null, total: sorted.length, open: open.length, highest: ORDER[Math.max(...judged.map((e) => riskRank(e.risk_level)))] ?? "low",
      firstAt: sorted[sorted.length - 1]!.created_at, lastAt: sorted[0]!.created_at, kinds, events: sorted };
  }).sort((a, b) => riskRank(b.highest) - riskRank(a.highest) || Number(b.open > 0) - Number(a.open > 0) || b.lastAt.localeCompare(a.lastAt));
}

export type AlertFilter = { severity?: string; status?: "open" | "resolved" | "all"; account?: string; sinceDays?: number; now?: number };
export function filterInvestigations<T extends AlertInvestigation>(list: readonly T[], f: AlertFilter): T[] {
  const account = (f.account ?? "").trim().replace(/^@/, "").toLowerCase();
  const since = f.sinceDays ? (f.now ?? Date.now()) - f.sinceDays * 86_400_000 : 0;
  return list.filter((i) => (!f.severity || f.severity === "all" || i.highest === f.severity)
    && (f.status === "all" || !f.status ? true : f.status === "open" ? i.open > 0 : i.open === 0)
    && (!account || (i.username ?? "").toLowerCase().includes(account) || i.userId.toLowerCase().startsWith(account))
    && (!since || Date.parse(i.lastAt) >= since));
}

/** The sign-in record written just before an alert (within 15 seconds) tells which browser session it came from. */
export function sessionForEvent(marks: readonly { at: number; key: string | null }[], eventAt: number): string | null {
  let best: { gap: number; key: string | null } | null = null;
  for (const m of marks) { const gap = eventAt - m.at; if (gap >= -2000 && gap <= 15_000 && (!best || Math.abs(gap) < Math.abs(best.gap))) best = { gap, key: m.key }; }
  return best?.key ?? null;
}

export type SessionGroup = { session: string | null; total: number; open: number; firstAt: string; lastAt: string; events: SecurityEvent[] };
/**
 * Within one account, alerts from the same browser on the same network are shown together. Every alert stays in
 * its group with its own time and status; alerts whose session is unknown stay on their own, never merged by guess.
 * Alerts that are not about a new device (for example impossible travel) are never folded into a session group.
 */
export function groupSessions(events: readonly SecurityEvent[]): SessionGroup[] {
  const by = new Map<string, SecurityEvent[]>();
  const out: SessionGroup[] = [];
  const make = (session: string | null, list: SecurityEvent[]): SessionGroup => {
    const sorted = [...list].sort((a, b) => b.created_at.localeCompare(a.created_at));
    return { session, total: sorted.length, open: sorted.filter((e) => e.status === "open").length, firstAt: sorted[sorted.length - 1]!.created_at, lastAt: sorted[0]!.created_at, events: sorted };
  };
  for (const e of events) {
    if (e.session && e.event === "new_device") by.set(e.session, [...(by.get(e.session) ?? []), e]);
    else out.push(make(null, [e]));
  }
  for (const [session, list] of by) out.push(make(session, list));
  return out.sort((a, b) => b.lastAt.localeCompare(a.lastAt));
}

// ── Server-side totals and paging ────────────────────────────────────────────────────────────────────────────────
/** The few fields needed to count every alert; details stay on the server until an account is opened. */
export type AlertRow = { id: string; user_id: string | null; event: string; risk_level: string; status: string; created_at: string };
export type AlertKind = "all" | "investigation" | "routine";
export type AccountSummary = { userId: string; username: string | null; highest: string; firstAt: string; lastAt: string;
  /** Open alerts that need a person: everything that is not a routine new-device alert. */
  openInvestigation: number; openRoutine: number; reviewed: number;
  /** The alerts the chosen status covers, by kind of alert. */
  kinds: Record<string, number> };
export type SummaryFilter = { status: "open" | "resolved" | "all"; kind: AlertKind; severity: string; sinceDays: number; accountIds: ReadonlySet<string> | null; now?: number };
export const ALERT_PAGE_SIZE = 25;
/** The shortest review note staff may save, so every review says what was checked. */
export const REVIEW_NOTE_MIN = 10;

/**
 * One line per account from every alert on record. With "Needs review" only unresolved alerts are counted and
 * an account whose alerts are all reviewed is left out; nothing is merged, dropped or estimated.
 */
export function summariseAccounts(rows: readonly AlertRow[], f: SummaryFilter): AccountSummary[] {
  const since = f.sinceDays ? (f.now ?? Date.now()) - f.sinceDays * 86_400_000 : 0;
  const by = new Map<string, AlertRow[]>();
  for (const r of rows) {
    if (f.status !== "all" && r.status !== f.status) continue;
    const routine = isRoutineSignInAlert(r);
    if (f.kind === "routine" && !routine) continue;
    if (f.kind === "investigation" && (routine || (f.status !== "open" && !isInvestigationEvent(r)))) continue;
    if (since && Date.parse(r.created_at) < since) continue;
    const key = r.user_id ?? "unknown";
    if (f.accountIds && !f.accountIds.has(key)) continue;
    const list = by.get(key); if (list) list.push(r); else by.set(key, [r]);
  }
  const out: AccountSummary[] = [];
  for (const [userId, list] of by) {
    const open = list.filter((e) => e.status === "open");
    const judged = open.length ? open : list;
    const highest = ORDER[Math.max(...judged.map((e) => riskRank(e.risk_level)))] ?? "low";
    if (f.severity !== "all" && highest !== f.severity) continue;
    const kinds: Record<string, number> = {};
    let firstAt = list[0]!.created_at, lastAt = firstAt;
    for (const e of list) { kinds[e.event] = (kinds[e.event] ?? 0) + 1; if (e.created_at < firstAt) firstAt = e.created_at; if (e.created_at > lastAt) lastAt = e.created_at; }
    const openRoutine = open.filter(isRoutineSignInAlert).length;
    out.push({ userId, username: null, highest, firstAt, lastAt, openInvestigation: open.length - openRoutine, openRoutine, reviewed: list.length - open.length, kinds });
  }
  return out.sort((a, b) => riskRank(b.highest) - riskRank(a.highest) || Number(b.openInvestigation > 0) - Number(a.openInvestigation > 0) || b.lastAt.localeCompare(a.lastAt) || a.userId.localeCompare(b.userId));
}
/** Records that are never an alert: written already closed, as history only. */
const HISTORY_ONLY = ["recognised_browser", "device_forgotten", "known_device_new_location"];
/** A genuine investigation, open or already reviewed: not a routine device alert and not a history-only record. */
export const isInvestigationEvent = (e: { event: string; risk_level: string }) => !HISTORY_ONLY.includes(e.event) && !(e.event === "new_device" && e.risk_level === "low");
/** Totals over every open alert on record. */
export function openTotals(rows: readonly AlertRow[]) {
  const open = rows.filter((r) => r.status === "open");
  const routine = open.filter(isRoutineSignInAlert);
  const serious = open.filter((r) => !isRoutineSignInAlert(r));
  return { open: open.length, openRoutine: routine.length, openInvestigation: serious.length,
    investigationAccounts: new Set(serious.map((r) => r.user_id ?? "unknown")).size, routineAccounts: new Set(routine.map((r) => r.user_id ?? "unknown")).size };
}
/** Why a review cannot be saved yet, in the reviewer's words; null when it can. */
export function reviewNoteProblem(note: string): string | null {
  const n = note.trim().length;
  return n >= REVIEW_NOTE_MIN ? null : n === 0 ? `Write what you checked (at least ${REVIEW_NOTE_MIN} characters) to enable the review buttons.` : `Add ${REVIEW_NOTE_MIN - n} more ${REVIEW_NOTE_MIN - n === 1 ? "character" : "characters"} to what you checked.`;
}
