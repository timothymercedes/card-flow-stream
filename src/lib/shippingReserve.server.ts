// Server-only read of the Shipping Reserve from the permanent shipping ledger. Read-only: shipping money is protected
// (Owner rule, Dec 30 2026), so there is no withdrawal, no switch and no write here. Only the Owner gets an answer.
import { SHIPPING_LEDGER_SINCE } from "./shippingLedger";
import { entriesFromLedger, ledgerDifferences, positionFromLedger, preLedgerEntry, type ReserveAudit, type ReserveLabel, type ReserveLedgerLine, type ReserveOrderFacts, type ShippingReserveData } from "./shippingReserve";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;
const MISSING = new Set(["PGRST205", "42P01"]);
const PAGE = 1000, MAX_PAGES = 20;
const ORDER = "id,seller_id,order_number,title,tracking_number,carrier,status,payment_status,shipped_at,envelope_mailed_at,stream_id,shipping_amount,paid_at,created_at";
const PAID = ["paid", "refunded", "partial_refund", "partially_refunded"];
const chunks = <T,>(rows: T[], size: number) => Array.from({ length: Math.ceil(rows.length / size) }, (_, i) => rows.slice(i * size, (i + 1) * size));
const AUDIT_SOURCE: Record<string, ReserveAudit["source"]> = { buyer_paid: "Payment", buyer_refund: "Payment", postage_purchased: "Label", postage_refunded: "Label", carrier_adjustment: "Label" };

/** `userDb` is the caller's own client (the role check); `admin` reads the ledger, which no browser can read. Null for anyone but the Owner. */
export async function readShippingReserve(userDb: Db, admin: Db, userId: string, range: { since: string | null; until: string | null }): Promise<ShippingReserveData | null> {
  const roles = await userDb.from("user_roles").select("role").eq("user_id", userId).eq("role", "owner");
  if (roles.error || !(roles.data ?? []).length) return null;
  const lines: ReserveLedgerLine[] = []; let complete = true;
  for (let page = 0, after = 0; ; page++) {
    const r = await admin.from("shipping_ledger").select("id,order_id,seller_id,environment,kind,amount_cents,funder,reference,note,actor_id,created_at").gt("id", after).order("id", { ascending: true }).limit(PAGE);
    if (r.error) { if (MISSING.has(r.error.code ?? "")) return { installed: false }; throw new Error("The Shipping Reserve could not be read."); }
    const rows = (r.data ?? []) as ReserveLedgerLine[];
    lines.push(...rows);
    if (rows.length < PAGE) break;
    if (page + 1 >= MAX_PAGES) { complete = false; break; }
    after = rows[rows.length - 1]!.id;
  }
  const [before, tracked] = await Promise.all([
    // Paid before the ledger began: a real payment exists, the postage was never recorded.
    admin.from("orders").select(ORDER).in("payment_status", PAID).gt("shipping_amount", 0).not("stripe_payment_intent_id", "is", null).or(`paid_at.lt.${SHIPPING_LEDGER_SINCE},and(paid_at.is.null,created_at.lt.${SHIPPING_LEDGER_SINCE})`).order("created_at", { ascending: false }).limit(PAGE),
    admin.from("orders").select(ORDER).eq("payment_status", "paid").gt("shipping_amount", 0).gte("paid_at", SHIPPING_LEDGER_SINCE).order("paid_at", { ascending: false }).limit(PAGE),
  ]);
  if (before.error || tracked.error) throw new Error("The Shipping Reserve orders could not be read.");
  if ((before.data ?? []).length >= PAGE || (tracked.data ?? []).length >= PAGE) complete = false;
  const orders = new Map<string, ReserveOrderFacts>();
  for (const o of [...(before.data ?? []), ...(tracked.data ?? [])] as ReserveOrderFacts[]) orders.set(o.id, o);
  const missing = [...new Set(lines.map((l) => l.order_id))].filter((id) => !orders.has(id));
  for (const ids of chunks(missing, 200)) { const r = await admin.from("orders").select(ORDER).in("id", ids); if (r.error) throw new Error("The Shipping Reserve orders could not be read."); for (const o of (r.data ?? []) as ReserveOrderFacts[]) orders.set(o.id, o); }

  const inRange = (at: string) => (!range.since || at >= range.since) && (!range.until || at < range.until);
  const all = entriesFromLedger(lines, orders);
  const shown = lines.filter((l) => inRange(l.created_at));
  const entries = [...entriesFromLedger(shown, orders), ...((before.data ?? []) as ReserveOrderFacts[]).map(preLedgerEntry).filter((e) => inRange(e.firstLabelAt))];
  const sellerIds = [...new Set(entries.map((e) => e.sellerId).filter(Boolean))], names = new Map<string, string>();
  for (const ids of chunks(sellerIds, 200)) { const r = await admin.from("profiles").select("id,username").in("id", ids); for (const p of (r.data ?? []) as { id: string; username: string | null }[]) if (p.username) names.set(p.id, p.username); }
  for (const e of entries) e.sellerName = names.get(e.sellerId) ?? null;

  const refunded = new Map(shown.filter((l) => l.kind === "postage_refunded").map((l) => [`${l.order_id}|${l.reference.replace(/^label-refund:/, "")}`, l.amount_cents]));
  const labels: ReserveLabel[] = shown.filter((l) => l.kind === "postage_purchased").map((l) => {
    const id = l.reference.replace(/^label:/, ""), back = refunded.get(`${l.order_id}|${id}`) ?? 0;
    return { transactionId: id, orderId: l.order_id, environment: l.environment, carrier: orders.get(l.order_id)?.carrier ?? null, service: l.funder === "seller" ? "seller-funded" : null, costCents: l.amount_cents, adjustmentCents: 0, refundedCents: back, refundStatus: back > 0 ? "refunded" : "none", createdAt: l.created_at };
  });
  const audit: ReserveAudit[] = shown.map((l): ReserveAudit => ({ at: l.created_at, source: AUDIT_SOURCE[l.kind] ?? "Ledger", kind: `${l.kind.replace(/_/g, " ")}${l.environment === "test" ? " (test)" : ""}`, orderId: l.order_id, amountCents: l.amount_cents, reference: `${l.id}:${l.reference}`, actorId: l.actor_id, notes: l.note })).sort((a, b) => b.at.localeCompare(a.at));
  return { installed: true, entries, position: positionFromLedger(all, orders), labels, audit, withdrawals: [], complete, differences: ledgerDifferences(all, orders, (tracked.data ?? []) as ReserveOrderFacts[]), ledgerSince: SHIPPING_LEDGER_SINCE };
}
/** Shipping money pays postage, adjustments and shipping refunds and is never withdrawn as earnings. */
export const RESERVE_NOT_WITHDRAWABLE = "The Shipping Reserve is protected and cannot be withdrawn. Nothing was changed.";
