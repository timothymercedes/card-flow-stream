// Paid-sale alerts for sellers (pure, safe for the browser). A seller is told about a sale only once its payment is
// confirmed; an unpaid win or an open checkout never produces one of these.
import { inQuietWindow, type SoundPrefs } from "./messageRules";

export type PaidSaleOrder = { id: string; title?: string | null; amount?: number | string | null; shipping_amount?: number | string | null; stream_id?: string | null; company_retail?: boolean | null; order_number?: string | null };
export type SaleSource = "Marketplace" | "Live Auction" | "PB Store";

export function saleSource(o: Pick<PaidSaleOrder, "stream_id" | "company_retail">): SaleSource {
  return o.company_retail ? "PB Store" : o.stream_id ? "Live Auction" : "Marketplace";
}
/** The item's price without shipping, in dollars. */
export function saleItemAmount(o: Pick<PaidSaleOrder, "amount" | "shipping_amount">): number {
  return Math.max(0, Math.round(Number(o.amount ?? 0) * 100) - Math.round(Number(o.shipping_amount ?? 0) * 100)) / 100;
}
const ORDER_LINK = "/store?section=orders&order=";
export const paidSaleLink = (orderId: string) => `${ORDER_LINK}${orderId}`;
export function paidSaleBody(o: PaidSaleOrder): string {
  const title = String(o.title ?? "").trim().slice(0, 120) || "Your item";
  return `💰 Paid: "${title}" — $${saleItemAmount(o).toFixed(2)} · ${saleSource(o)}${o.order_number ? ` · ${o.order_number}` : ""}. Ready to ship.`;
}
/** True for the notice written when a payment is confirmed (and only for it). */
export function isPaidSaleNotice(n: { type?: string | null; link?: string | null }): boolean {
  return n.type === "sale" && String(n.link ?? "").startsWith(ORDER_LINK);
}
export function paidSaleOrderId(link: string | null | undefined): string | null {
  const id = String(link ?? "").startsWith(ORDER_LINK) ? String(link).slice(ORDER_LINK.length) : "";
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? id : null;
}

/** The seller's own switches (kept with their other alert choices); both are on unless switched off. */
export function saleAlertsOn(eventPrefs: unknown): boolean {
  return (eventPrefs as { sales?: { popup?: unknown } } | null | undefined)?.sales?.popup !== false;
}
export function saleSoundOn(eventPrefs: unknown): boolean {
  return (eventPrefs as { sales?: { sound?: unknown } } | null | undefined)?.sales?.sound !== false;
}
/** The sale sound never plays in quiet hours or Do Not Disturb. */
export function saleSoundAllowed(p: SoundPrefs, now = new Date()): boolean {
  if (!saleSoundOn(p.event_prefs)) return false;
  let hhmm: string;
  try { hhmm = new Intl.DateTimeFormat("en-GB", { timeZone: p.timezone || "UTC", hour: "2-digit", minute: "2-digit", hour12: false }).format(now); }
  catch { return true; }
  return !inQuietWindow(p.quiet_start, p.quiet_end, hhmm);
}

type OpenOrder = { status?: string | null; payment_status?: string | null; tracking_number?: string | null; label_transaction_id?: string | null; shipping_due_at?: string | null };
/** A paid order the seller still has to send (or hand over). */
export function needsFulfillment(o: OpenOrder): boolean {
  return o.payment_status === "paid" && (o.status === "pending" || o.status === "paid" || o.status === "processing" || !o.status);
}
export function isOverdue(o: OpenOrder, nowMs: number): boolean {
  return needsFulfillment(o) && !!o.shipping_due_at && new Date(o.shipping_due_at).getTime() < nowMs;
}
