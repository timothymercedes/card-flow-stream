// PullBid Smart Bundles: which of one buyer's purchases from one seller travel in one package. Pure and client-safe.
// A bundle never crosses sellers or buyers, never includes Local Pickup, PB Bazaar or an order that already has a
// label, and never joins an order when waiting for it would push an earlier order past its ship-by time.
import { incrementalShippingCents } from "./shippingRules";
import { PACKAGE_PRESETS, packageForWeight, type PackageKey } from "./smartShipping";

export type BundleOrder = {
  id: string; seller_id: string; buyer_id: string; stream_id?: string | null;
  status?: string | null; payment_status?: string | null; paid_at?: string | null; created_at?: string | null;
  shipping_due_at?: string | null; shipping_amount?: number | string | null; amount?: number | string | null; quantity?: number | null;
  label_url?: string | null; label_purchased_at?: string | null; label_purchase_started_at?: string | null; tracking_number?: string | null; envelope_mailed_at?: string | null;
  company_retail?: boolean | null;
  /** Destination, so two addresses never share a package. */
  ship_zip?: string | null; ship_address?: string | null; ship_country?: string | null;
};
const OPEN = new Set(["pending", "paid", "processing", ""]);
/** Paid, not shipped, no label bought or being bought: the only orders that may still be put in one package. */
export function bundleable(o: BundleOrder, pickup = false): boolean {
  if (pickup || o.company_retail) return false;
  if (!o.ship_address?.trim() || !o.ship_zip?.trim()) return false;
  if (o.payment_status !== "paid" || !OPEN.has(o.status ?? "")) return false;
  return !o.label_url && !o.label_purchased_at && !o.label_purchase_started_at && !o.tracking_number && !o.envelope_mailed_at;
}
const destination = (o: BundleOrder) => `${(o.ship_country ?? "US").toUpperCase()}|${(o.ship_zip ?? "").trim().slice(0, 5)}|${(o.ship_address ?? "").trim().toLowerCase().replace(/\s+/g, " ")}`;
export const bundleKey = (o: BundleOrder) => `${o.seller_id}|${o.buyer_id}|${destination(o)}`;

export type SmartBundle = {
  key: string; sellerId: string; buyerId: string; orders: BundleOrder[];
  /** The earliest ship-by time in the bundle: the whole package must leave by then. */
  shipBy: string | null;
  sources: { marketplace: number; live: number; shows: number };
  shippingPaidCents: number; itemCount: number; valueCents: number;
};
const cents = (v: unknown) => Math.round(Number(v ?? 0) * 100) || 0;
const due = (o: BundleOrder) => (o.shipping_due_at ? Date.parse(o.shipping_due_at) : NaN);

/**
 * May `next` join a package that already holds `held`? Only when it does not delay it: the newcomer must already be
 * paid, and the package still leaves by the earliest ship-by time, which must not have passed.
 */
export function canJoin(held: readonly BundleOrder[], next: BundleOrder, nowMs: number): { ok: boolean; reason: string | null } {
  if (!bundleable(next) || held.some((o) => !bundleable(o))) return { ok: false, reason: "A complete destination is required for an open paid order" };
  const first = held[0];
  if (!first) return { ok: true, reason: null };
  if (bundleKey(first) !== bundleKey(next)) return { ok: false, reason: "Different seller, buyer or address" };
  const earliest = Math.min(...held.map(due).filter(Number.isFinite));
  if (Number.isFinite(earliest) && earliest <= nowMs) return { ok: false, reason: "The first package is already due, so it ships now" };
  return { ok: true, reason: null };
}

/** Groups a seller's (or a buyer's) open paid orders into packages, oldest purchase first. */
export function buildBundles(orders: readonly BundleOrder[], opts: { nowMs: number; isPickup?: (o: BundleOrder) => boolean } ): SmartBundle[] {
  const open = orders.filter((o) => bundleable(o, opts.isPickup?.(o) ?? false))
    .sort((a, b) => String(a.paid_at ?? a.created_at ?? "").localeCompare(String(b.paid_at ?? b.created_at ?? "")));
  const groups: BundleOrder[][] = [];
  for (const o of open) {
    const g = groups.find((x) => canJoin(x, o, opts.nowMs).ok);
    if (g) g.push(o); else groups.push([o]);
  }
  return groups.map((g) => {
    const first = g[0] as BundleOrder;
    const dues = g.map(due).filter(Number.isFinite);
    const shows = new Set(g.map((o) => o.stream_id).filter(Boolean));
    return {
      key: `${bundleKey(first)}|${first.id}`, sellerId: first.seller_id, buyerId: first.buyer_id, orders: g,
      shipBy: dues.length ? new Date(Math.min(...dues)).toISOString() : null,
      sources: { marketplace: g.filter((o) => !o.stream_id).length, live: g.filter((o) => !!o.stream_id).length, shows: shows.size },
      shippingPaidCents: g.reduce((a, o) => a + cents(o.shipping_amount), 0),
      itemCount: g.reduce((a, o) => a + Math.max(1, Math.floor(Number(o.quantity ?? 1))), 0),
      valueCents: g.reduce((a, o) => a + cents(o.amount), 0),
    };
  });
}

/** Room left in the buyer's package, and the package it has to become once the new item is added. */
export function packageAfterAdding(current: PackageKey, usedOz: number, addOz: number): { key: PackageKey; upgraded: boolean; separate: boolean; leftOz: number } {
  const total = Math.max(0, usedOz) + Math.max(0, addOz);
  if (total > PACKAGE_PRESETS.oversized.maxWeightOz) return { key: current, upgraded: false, separate: true, leftOz: Math.max(0, PACKAGE_PRESETS[current].maxWeightOz - usedOz) };
  if (current === "envelope" && total <= PACKAGE_PRESETS.envelope.maxWeightOz) return { key: "envelope", upgraded: false, separate: false, leftOz: PACKAGE_PRESETS.envelope.maxWeightOz - total };
  const rank = (k: PackageKey) => ["envelope", "small", "medium", "large", "oversized"].indexOf(k);
  const need = packageForWeight(total);
  const key = rank(need) > rank(current) ? need : current;
  return { key, upgraded: key !== current, separate: false, leftOz: PACKAGE_PRESETS[key].maxWeightOz - total };
}

/**
 * What one more purchase adds to a buyer's shipping: the price of the whole package after adding it, less what the
 * buyer already paid toward this package. Never negative, never the full price twice, and never above what the
 * buyer was shown before bidding.
 */
export function bundleAddOnCents(input: { packageCentsAfter: number; alreadyPaidCents: number; shownMaxCents?: number | null }): number {
  const add = incrementalShippingCents(input.packageCentsAfter, input.alreadyPaidCents);
  return input.shownMaxCents != null && input.shownMaxCents >= 0 ? Math.min(add, Math.round(input.shownMaxCents)) : add;
}
