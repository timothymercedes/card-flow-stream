import { CJ_MIN_NET_PROFIT_CENTS } from "./cjProfitPolicy";
/** Stage 2 qualification rules (pure). A variant is sellable only with live stock, a confirmed US shipping quote and >= $3 net profit. */
export const MIN_NET_PROFIT_CENTS = CJ_MIN_NET_PROFIT_CENTS;
/** A listed product is due for another check after this long. Popular products are taken first, so they are re-checked about daily; the rest rotate oldest first inside the supplier's validity window (bazaar_suppliers.stale_after_hours, 72h for CJ by Owner decision Dec 21 2026). */
export const REQUALIFY_AFTER_HOURS = 20;
/** Popular = orders/checkouts first, then product views in this window; capped so popular products can never use up the whole rotation. View totals require the separately approved database candidate. */
export const POPULAR_WINDOW_DAYS = 30;
export const POPULAR_DAILY_LIMIT = 200;
export function popularProductIds(rows: { product_id: string | null; quantity: number | null }[], limit = POPULAR_DAILY_LIMIT): string[] {
  const n = new Map<string, number>();
  for (const r of rows) if (r.product_id) n.set(r.product_id, (n.get(r.product_id) ?? 0) + Math.max(1, r.quantity ?? 1));
  return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit).map(([id]) => id);
}

export type QualifyInput = { stock: number | null; shippingConfirmed: boolean; shippingCents: number | null; priceCents: number | null; profitCents: number | null; belowFloor: boolean };
export type QualifyReason = "out_of_stock" | "no_us_shipping" | "below_floor" | "no_price";

export function qualifyVariant(v: QualifyInput): { ok: true } | { ok: false; reason: QualifyReason } {
  if (v.stock == null || v.stock <= 0) return { ok: false, reason: "out_of_stock" };
  if (!v.shippingConfirmed || v.shippingCents == null) return { ok: false, reason: "no_us_shipping" };
  if (v.priceCents == null || v.priceCents <= 0) return { ok: false, reason: "no_price" };
  if (v.belowFloor || v.profitCents == null || v.profitCents < MIN_NET_PROFIT_CENTS) return { ok: false, reason: "below_floor" };
  return { ok: true };
}

/** Product publishes only when at least one option qualifies; otherwise the most common failure is recorded. */
export function productDecision(results: ({ ok: true } | { ok: false; reason: QualifyReason })[]): { publish: true } | { publish: false; reason: QualifyReason | "no_options" } {
  if (!results.length) return { publish: false, reason: "no_options" };
  if (results.some((r) => r.ok)) return { publish: true };
  const n: Record<string, number> = {};
  for (const r of results) if (!r.ok) n[r.reason] = (n[r.reason] ?? 0) + 1;
  return { publish: false, reason: Object.entries(n).sort((a, b) => b[1] - a[1])[0][0] as QualifyReason };
}

/**
 * Whose turn it is when the scan picks the next product to check. CJ's daily request allowance is smaller
 * than the catalog, so the Owner's Dec 21 2026 capacity choice gives listed products three turns for every
 * new-draft turn. When either kind has nothing waiting, the other uses its turns instead of stalling.
 */
export type QualifyTurn = "published" | "draft";
export function qualifyTurn(n: number): QualifyTurn {
  return n % 4 === 3 ? "draft" : "published";
}
