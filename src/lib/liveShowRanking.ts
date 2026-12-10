// One order for running live shows, everywhere they are listed: shows with a running paid promotion,
// then shows with a running free promotion, then the rest. A promotion that has ended ranks nothing.
// No price or promotion rule lives here; it only reads the promotion end times already on the show.
export type RankableShow = { id: string; created_at?: string | null; promotion_active_until?: string | null; free_promotion_until?: string | null };
export type ShowTier = "paid" | "free" | "organic";

const running = (until: string | null | undefined, now: number) => { const t = until ? Date.parse(until) : NaN; return Number.isFinite(t) && t > now; };
export function showTier(show: RankableShow, now: number): ShowTier {
  if (running(show.promotion_active_until, now)) return "paid";
  if (running(show.free_promotion_until, now)) return "free";
  return "organic";
}
const LEVEL: Record<ShowTier, number> = { paid: 0, free: 1, organic: 2 };

/**
 * @param organicOrder how unpromoted shows compare (the caller's own order: interests, viewers, newest); the incoming order is kept when omitted.
 * Inside a promotion level the one that ends soonest comes first.
 */
export function rankLiveShows<T extends RankableShow>(shows: T[], now: number, organicOrder?: (a: T, b: T) => number): T[] {
  const end = (s: T, tier: ShowTier) => Date.parse((tier === "paid" ? s.promotion_active_until : s.free_promotion_until) ?? "") || 0;
  return shows.map((show, index) => ({ show, index, tier: showTier(show, now) })).sort((a, b) =>
    LEVEL[a.tier] - LEVEL[b.tier]
    || (a.tier === "organic" ? (organicOrder?.(a.show, b.show) ?? 0) : end(a.show, a.tier) - end(b.show, b.tier))
    || a.index - b.index,
  ).map((x) => x.show);
}
