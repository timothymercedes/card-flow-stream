// Security alerts grouped into one investigation per account (pure, client-safe). Every underlying event keeps its own
// identity and original time; grouping only changes how they are presented.
export type SecurityEvent = { id: string; user_id: string | null; event: string; risk_level: string; status: string; created_at: string; country: string | null; resolved_at: string | null; resolution_note: string | null;
  /** A label for "this kind of browser on this network" (two one-way hashes), when known. Never an address or device detail. */
  session?: string | null };
export type AlertInvestigation = { userId: string; username: string | null; total: number; open: number; highest: string; firstAt: string; lastAt: string; kinds: Record<string, number>; events: SecurityEvent[] };

const ORDER = ["low", "medium", "high", "critical"];
export const riskRank = (level: string) => Math.max(0, ORDER.indexOf(level));
export const EVENT_LABEL: Record<string, string> = {
  new_device: "Sign-in from a device not seen before", new_device_new_country: "Sign-in from a new device in a new country", impossible_travel: "Sign-ins too far apart to travel between",
  device_forgotten: "Member removed a device from their recognised devices",
  recognised_browser: "Known browser with a new device ID (recognised, no alert sent)",
};
/** Alerts about how an account signed in. They belong to Security alerts, never to Promotion review. */
export const SIGN_IN_EVENTS = ["new_device", "new_device_new_country", "impossible_travel", "recognised_browser", "device_forgotten"] as const;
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
