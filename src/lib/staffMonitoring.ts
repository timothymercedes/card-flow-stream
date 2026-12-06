export const HEARTBEAT_INTERVAL_MS = 30_000;
export const MAX_CONNECTED_GAP_MS = 45_000;
export const DEFAULT_IDLE_THRESHOLD_MS = 300_000;
export type StaffHeartbeat = { sessionId: string; tabId: string; sequence: number; receivedAt: number; visible: boolean; connected: boolean; interactionAgeMs: number | null };

/** Conservative estimates, not proof of work: receivedAt comes only from the server. */
export function staffTimeSummary(events: StaffHeartbeat[], startedAt: number, endedAt: number, idleThresholdMs = DEFAULT_IDLE_THRESHOLD_MS) {
  const tabs = new Map<string, StaffHeartbeat[]>();
  const seen = new Set<string>();
  for (const e of [...events].sort((a, b) => a.receivedAt - b.receivedAt)) {
    const key = `${e.sessionId}:${e.tabId}:${e.sequence}`;
    if (seen.has(key) || !Number.isFinite(e.receivedAt) || e.receivedAt < startedAt || e.receivedAt > endedAt) continue;
    seen.add(key);
    const tab = `${e.sessionId}:${e.tabId}`;
    tabs.set(tab, [...(tabs.get(tab) ?? []), e]);
  }
  const active: [number, number][] = [], connected: [number, number][] = [];
  for (const rows of tabs.values()) for (let i = 1; i < rows.length; i++) {
    const before = rows[i - 1], after = rows[i];
    if (!before || !after || after.sequence <= before.sequence) continue;
    const gap = after.receivedAt - before.receivedAt;
    if (gap <= 0 || gap > MAX_CONNECTED_GAP_MS || !before.connected || !after.connected) continue;
    const interval: [number, number] = [before.receivedAt, after.receivedAt];
    connected.push(interval);
    const qualifies = (e: StaffHeartbeat) => e.visible && e.interactionAgeMs !== null && Number.isFinite(e.interactionAgeMs) && e.interactionAgeMs >= 0 && e.interactionAgeMs < idleThresholdMs;
    if (qualifies(before) && qualifies(after)) active.push(interval);
  }
  const duration = (ranges: [number, number][]) => {
    let total = 0, end = -Infinity;
    for (const [a, b] of ranges.sort((x, y) => x[0] - y[0])) { total += Math.max(0, b - Math.max(a, end)); end = Math.max(end, b); }
    return total;
  };
  const activeMs = duration(active), observedMs = duration(connected);
  const sessionMs = Math.max(0, endedAt - startedAt);
  return { activeMs, idleMs: Math.max(0, observedMs - activeMs), sessionMs, unobservedMs: Math.max(0, sessionMs - observedMs) };
}

export function ownerMonitoringAllowed(verifiedOwner: boolean, roleReadFailed: boolean) { return verifiedOwner === true && !roleReadFailed; }
export function csvCell(value: string) {
  const safe = /^[\s]*[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}
