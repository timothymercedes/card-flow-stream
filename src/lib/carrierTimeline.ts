/**
 * Carrier timeline for the authorized Team Testing shipment (pure, client-safe).
 * Three separate times per genuine carrier scan, never merged or overwritten:
 *  - carrierAt: the carrier's own scan time (raw.status_date as the carrier reported it)
 *  - receivedAt: when the first shipping-service update for that status reached the app
 *  - processedAt: when the platform recorded the scan on the order (the timeline row)
 * Unknown times stay null so screens show a dash, never zero.
 */
export type TimelineEventRow = { id: string; tracking_status: string | null; location: string | null; message: string | null; created_at: string; raw: unknown };
export type ClaimRow = { tracking_status: string | null; received_at: string };
export type CarrierTimelineEntry = { id: string; status: string; message: string | null; location: string | null; carrierAt: string | null; receivedAt: string | null; processedAt: string; receiveDelayMs: number | null; processDelayMs: number | null };

const ms = (t: string | null | undefined) => { const n = t ? Date.parse(t) : NaN; return Number.isFinite(n) ? n : null; };

export function carrierTimeline(events: TimelineEventRow[], claims: ClaimRow[]): CarrierTimelineEntry[] {
  return events
    .filter((e) => !!e.tracking_status)
    .map((e) => {
      const raw = (e.raw && typeof e.raw === "object" ? e.raw : {}) as Record<string, unknown>;
      const statusDate = typeof raw["status_date"] === "string" ? (raw["status_date"] as string) : null;
      const carrier = ms(statusDate);
      const processed = ms(e.created_at) ?? 0;
      // First update for this status that arrived at or after the carrier's scan and no later than the recorded row.
      const received = claims
        .filter((c) => c.tracking_status === e.tracking_status)
        .map((c) => ms(c.received_at))
        .filter((t): t is number => t != null && (carrier == null || t >= carrier) && t <= processed)
        .sort((a, b) => a - b)[0] ?? null;
      return {
        id: e.id, status: e.tracking_status as string, message: e.message, location: e.location,
        carrierAt: carrier != null ? new Date(carrier).toISOString() : null,
        receivedAt: received != null ? new Date(received).toISOString() : null,
        processedAt: new Date(processed).toISOString(),
        receiveDelayMs: carrier != null && received != null ? received - carrier : null,
        processDelayMs: carrier != null ? processed - carrier : null,
      };
    })
    .sort((a, b) => (ms(a.carrierAt) ?? ms(a.processedAt) ?? 0) - (ms(b.carrierAt) ?? ms(b.processedAt) ?? 0));
}

export function formatDelay(msValue: number | null): string {
  if (msValue == null || msValue < 0) return "—";
  const s = Math.round(msValue / 1000), m = Math.floor(s / 60);
  return m ? `${m} min ${s % 60} s` : `${s} s`;
}
