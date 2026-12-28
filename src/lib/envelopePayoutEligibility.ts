const FOURTEEN_DAYS_MS = 14 * 24 * 60 * 60 * 1000;
const FOUR_HOURS_MS = 4 * 60 * 60 * 1000;

/** Eligibility calculation only. Server-owned mailing/receipt evidence and holds are required before integration. */
export function envelopePayoutEligible(input: {
  mailedAtMs: number | null;
  buyerConfirmedAtMs: number | null;
  nowMs: number;
  blocked: boolean;
}): boolean {
  const { mailedAtMs, buyerConfirmedAtMs, nowMs, blocked } = input;
  if (blocked || !Number.isFinite(nowMs) || mailedAtMs === null || !Number.isFinite(mailedAtMs) || mailedAtMs > nowMs) return false;
  const received = buyerConfirmedAtMs !== null && Number.isFinite(buyerConfirmedAtMs) && buyerConfirmedAtMs >= mailedAtMs && buyerConfirmedAtMs <= nowMs ? buyerConfirmedAtMs : null;
  const qualifyingAt = received ?? mailedAtMs + FOURTEEN_DAYS_MS;
  return nowMs >= qualifyingAt + FOUR_HOURS_MS;
}