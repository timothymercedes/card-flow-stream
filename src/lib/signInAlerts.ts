// Security alerts grouped into one investigation per account (pure, client-safe). Every underlying event keeps its own
// identity and original time; grouping only changes how they are presented.
export type SecurityEvent = { id: string; user_id: string | null; event: string; risk_level: string; status: string; created_at: string; country: string | null; resolved_at: string | null; resolution_note: string | null };
export type AlertInvestigation = { userId: string; username: string | null; total: number; open: number; highest: string; firstAt: string; lastAt: string; kinds: Record<string, number>; events: SecurityEvent[] };

const ORDER = ["low", "medium", "high", "critical"];
export const riskRank = (level: string) => Math.max(0, ORDER.indexOf(level));
export const EVENT_LABEL: Record<string, string> = {
  new_device: "Sign-in from a device not seen before", new_device_new_country: "Sign-in from a new device in a new country", impossible_travel: "Sign-ins too far apart to travel between",
};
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
