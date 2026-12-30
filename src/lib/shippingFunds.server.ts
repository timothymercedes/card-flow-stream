// Server-only: the Owner's read of shipping money per order. Nothing is written and no money moves.
import { SHIPPING_LEDGER_SINCE, unassignedCents } from "./shippingLedger";
import { shippingFundsLine, shippingFundsTotals, fundsBalanced, type FundsLine } from "./shippingFunds";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;
export type ShippingFundsReport = { lines: FundsLine[]; totals: ReturnType<typeof shippingFundsTotals>; balanced: boolean; complete: boolean; sellers: Record<string, string>; ledger: ShippingLedgerSummary };
/** The permanent shipping ledger: real sales only. `complete` is false when more lines exist than were added up. */
export type ShippingLedgerSummary = { available: boolean; lines: number; unassignedCents: number | null; complete: boolean; since: string };
const LEDGER_LIMIT = 5000;
async function readLedger(admin: Db): Promise<ShippingLedgerSummary> {
  const r = await admin.from("shipping_ledger").select("kind,amount_cents", { count: "exact" }).eq("environment", "production").order("id", { ascending: true }).limit(LEDGER_LIMIT);
  if (r.error) return { available: false, lines: 0, unassignedCents: null, complete: false, since: SHIPPING_LEDGER_SINCE };
  const rows = (r.data ?? []) as { kind: string; amount_cents: number }[];
  const total = typeof r.count === "number" ? r.count : rows.length;
  const complete = total <= rows.length;
  // A partial sum is never shown as the total.
  return { available: true, lines: total, unassignedCents: complete ? unassignedCents(rows) : null, complete, since: SHIPPING_LEDGER_SINCE };
}
/** Shipping money from the permanent ledger only (real sales): what buyers paid, what postage cost, and what is still held. */
export type ShippingLedgerTotals = { available: boolean; complete: boolean; collectedCents: number | null; postageCents: number | null; heldCents: number | null; since: string };
export async function readShippingLedgerTotals(admin: Db): Promise<ShippingLedgerTotals> {
  const none = { available: false, complete: false, collectedCents: null, postageCents: null, heldCents: null, since: SHIPPING_LEDGER_SINCE };
  const r = await admin.from("shipping_ledger").select("kind,amount_cents", { count: "exact" }).eq("environment", "production").order("id", { ascending: true }).limit(LEDGER_LIMIT);
  if (r.error) return none;
  const rows = (r.data ?? []) as { kind: string; amount_cents: number }[];
  // A partial sum is never shown as the total.
  if ((typeof r.count === "number" ? r.count : rows.length) > rows.length) return { ...none, available: true };
  const of = (kinds: string[]) => rows.filter((x) => kinds.includes(x.kind)).reduce((n, x) => n + x.amount_cents, 0);
  return { available: true, complete: true, collectedCents: of(["buyer_paid"]) - of(["buyer_refund"]), postageCents: of(["postage_purchased", "carrier_adjustment"]) - of(["postage_refunded"]), heldCents: unassignedCents(rows), since: SHIPPING_LEDGER_SINCE };
}
const LIMIT = 1000;

/** Null for anyone but the Owner. `userDb` is the caller's own client (role check); `admin` reads the orders. */
export async function readShippingFunds(userDb: Db, admin: Db, userId: string, range: { since: string | null; until: string | null }): Promise<ShippingFundsReport | null> {
  const roles = await userDb.from("user_roles").select("role").eq("user_id", userId).eq("role", "owner");
  if (roles.error || !(roles.data ?? []).length) return null;
  let q = admin.from("orders")
    .select("id,order_number,title,seller_id,stream_id,company_retail,status,payment_status,paid_at,shipped_at,shipping_amount,label_cost_cents,label_purchased_at,label_refund_status,envelope_mailed_at,carrier,tracking_number", {count:"exact"})
    .in("payment_status", ["paid", "refunded", "partial_refund", "partially_refunded"]).or("shipping_amount.gt.0,label_cost_cents.gt.0").order("paid_at", { ascending: false }).limit(LIMIT + 1);
  if (range.since) q = q.gte("paid_at", range.since);
  if (range.until) q = q.lt("paid_at", range.until);
  const { data, error, count } = await q;
  if (error) throw new Error("Shipping funds could not be read.");
  const rows = (data ?? []) as Parameters<typeof shippingFundsLine>[0][];
  const lines = rows.slice(0, LIMIT).map(shippingFundsLine);
  const ids = [...new Set(lines.map((l) => l.sellerId).filter(Boolean))] as string[];
  const sellers: Record<string, string> = {};
  if (ids.length) { const r = await admin.from("profiles").select("id,username").in("id", ids.slice(0, 500)); for (const p of (r.data ?? []) as { id: string; username: string | null }[]) if (p.username) sellers[p.id] = p.username; }
  return { lines, totals: shippingFundsTotals(lines), balanced: fundsBalanced(lines), complete: count != null && count <= Math.min(rows.length, LIMIT), sellers, ledger: await readLedger(admin) };
}
