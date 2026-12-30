// Server-only read and Owner actions for the Shipping Reserve. Everything runs as the signed-in person, so the
// database decides: only the Owner may read it, switch withdrawals or withdraw. Missing records mean "not installed".
import type { ReserveAudit, ReserveEntry, ReserveLabel, ReservePosition, ReserveWithdrawal, ShippingReserveData } from "./shippingReserve";

type Db = any;
const MISSING = new Set(["PGRST202", "PGRST205", "42P01", "42883", "42703"]);
const PAGE = 1000, MAX_PAGES = 10, LIST_LIMIT = 1000;
const n = (v: unknown) => Number(v ?? 0) || 0;
const chunks = <T,>(rows: T[], size: number) => Array.from({ length: Math.ceil(rows.length / size) }, (_, i) => rows.slice(i * size, (i + 1) * size));

export async function readShippingReserve(db: Db, userId: string, range: { since: string | null; until: string | null }): Promise<ShippingReserveData | null> {
  const roles = await db.from("user_roles").select("role").eq("user_id", userId).eq("role", "owner");
  if (roles.error || !(roles.data ?? []).length) return null;
  const position = await db.rpc("admin_shipping_reserve_position");
  if (position.error) {
    if (!MISSING.has(position.error.code ?? "")) throw new Error("The Shipping Reserve could not be read.");
    return { installed: false };
  }
  const raw: any[] = []; let complete = true;
  for (let page = 0; ; page++) {
    const r = await db.rpc("admin_shipping_reserve_entries", { _since: range.since, _until: range.until }).range(page * PAGE, page * PAGE + PAGE - 1);
    if (r.error) throw new Error("The Shipping Reserve lines could not be read.");
    raw.push(...(r.data ?? []));
    if ((r.data ?? []).length < PAGE) break;
    if (page + 1 >= MAX_PAGES) { complete = false; break; }
  }
  const orderIds = [...new Set(raw.map((r) => String(r.order_id)))], sellerIds = [...new Set(raw.map((r) => String(r.seller_id)))];
  const orders = new Map<string, any>(), sellers = new Map<string, string>();
  await Promise.all([
    ...chunks(orderIds, 200).map(async (ids) => { const r = await db.from("orders").select("id,order_number,title,tracking_number").in("id", ids); for (const o of (r.data ?? []) as any[]) orders.set(o.id, o); }),
    ...chunks(sellerIds, 200).map(async (ids) => { const r = await db.from("profiles").select("id,username").in("id", ids); for (const p of (r.data ?? []) as any[]) if (p.username) sellers.set(p.id, p.username); }),
  ]);
  const entries: ReserveEntry[] = raw.map((r) => {
    const o = orders.get(String(r.order_id));
    return {
      orderId: String(r.order_id), environment: r.environment === "test" ? "test" : "production", division: String(r.division ?? ""), sellerId: String(r.seller_id), labelCount: n(r.label_count), carriers: r.carriers ?? null, firstLabelAt: String(r.first_label_at),
      collectedCents: n(r.collected_cents), labelCostCents: n(r.label_cost_cents), purchaseCents: n(r.purchase_cents), adjustmentsCents: n(r.adjustments_cents), labelRefundsCents: n(r.label_refunds_cents),
      shipped: r.shipped === true, closed: r.closed === true, onHold: r.on_hold === true, earnedCents: n(r.earned_cents), pendingCents: n(r.pending_cents), unrecognisedCents: n(r.unrecognised_cents),
      shortfallCents: n(r.shortfall_cents), platformExpenseCents: n(r.platform_expense_cents), sellerShortfallCents: n(r.seller_shortfall_cents), reviewCents: n(r.review_cents), recoveredCents: n(r.recovered_cents), outstandingCents: n(r.outstanding_cents),
      heldCents: n(r.held_cents), returnedCents: n(r.returned_cents), holdReleasedCents: n(r.hold_released_cents), caseState: r.case_state ?? null, caseOrigin: r.case_origin ?? null, reasonCode: r.reason_code ?? null,
      orderNumber: o?.order_number != null ? String(o.order_number) : null, title: o?.title ?? null, tracking: o?.tracking_number ?? null, sellerName: sellers.get(String(r.seller_id)) ?? null,
    };
  });
  const p = (position.data ?? {}) as Record<string, unknown>;
  const pos: ReservePosition = {
    earnedCents: n(p["earned_cents"]), expectedCents: n(p["expected_cents"]), onHoldCents: n(p["on_hold_cents"]), outstandingCents: n(p["outstanding_cents"]),
    withdrawalsPendingCents: n(p["withdrawals_pending_cents"]), withdrawalsCompletedCents: n(p["withdrawals_completed_cents"]), platformAvailableCents: n(p["platform_available_cents"]),
    sellerHoldsCents: n(p["seller_holds_cents"]), sellerCreditsCents: n(p["seller_credits_cents"]), netCents: n(p["net_cents"]), availableCents: n(p["available_cents"]), withdrawalsEnabled: p["withdrawals_enabled"] === true,
  };
  const ranged = (q: any, col: string) => { let x = q; if (range.since) x = x.gte(col, range.since); if (range.until) x = x.lt(col, range.until); return x.order(col, { ascending: false }).limit(LIST_LIMIT); };
  const [labels, labelEvents, caseEvents, debtEvents, payouts, reserveHistory, recoveryHistory] = await Promise.all([
    ranged(db.from("shipping_label_costs").select("transaction_id,order_id,environment,carrier,service,cost_cents,adjustment_cents,refunded_cents,refund_status,created_at"), "created_at"),
    ranged(db.from("shipping_label_cost_events").select("event_key,order_id,kind,amount_cents,actor_id,notes,created_at"), "created_at"),
    ranged(db.from("shipping_shortfall_events").select("event_key,order_id,kind,amount_cents,actor_id,created_at"), "created_at"),
    ranged(db.from("shipping_shortfall_debt_events").select("order_id,kind,amount_cents,reference,created_at"), "created_at"),
    db.from("platform_payouts").select("id,amount_cents,status,destination,notes,requested_at,completed_at,requested_by").eq("fund", "shipping_reserve").order("requested_at", { ascending: false }).limit(LIST_LIMIT),
    db.from("shipping_reserve_settings_history").select("id,withdrawals_enabled,changed_by,changed_at").order("id", { ascending: false }).limit(100),
    db.from("shipping_recovery_settings_history").select("id,enabled,dispute_window_hours,changed_by,changed_at").order("id", { ascending: false }).limit(100),
  ]);
  const lists = [labels, labelEvents, caseEvents, debtEvents, payouts];
  if (lists.some((l) => l.error)) throw new Error("The Shipping Reserve records could not be read.");
  if (lists.some((l) => (l.data ?? []).length >= LIST_LIMIT)) complete = false;
  const withdrawals: ReserveWithdrawal[] = ((payouts.data ?? []) as any[]).map((w) => ({ id: String(w.id), amountCents: n(w.amount_cents), status: String(w.status), destination: String(w.destination), notes: w.notes ?? null, requestedAt: String(w.requested_at), completedAt: w.completed_at ?? null }));
  const audit: ReserveAudit[] = [
    ...((labelEvents.data ?? []) as any[]).map((e): ReserveAudit => ({ at: String(e.created_at), source: "Label", kind: String(e.kind), orderId: e.order_id ?? null, amountCents: n(e.amount_cents), reference: String(e.event_key), actorId: e.actor_id ?? null, notes: e.notes ?? null })),
    ...((caseEvents.data ?? []) as any[]).map((e): ReserveAudit => ({ at: String(e.created_at), source: "Shortfall case", kind: String(e.kind), orderId: e.order_id ?? null, amountCents: n(e.amount_cents), reference: String(e.event_key), actorId: e.actor_id ?? null, notes: null })),
    ...((debtEvents.data ?? []) as any[]).map((e): ReserveAudit => ({ at: String(e.created_at), source: "Seller recovery", kind: String(e.kind), orderId: e.order_id ?? null, amountCents: n(e.amount_cents), reference: String(e.reference), actorId: null, notes: null })),
    ...((payouts.data ?? []) as any[]).map((w): ReserveAudit => ({ at: String(w.requested_at), source: "Withdrawal", kind: String(w.status), orderId: null, amountCents: n(w.amount_cents), reference: String(w.id), actorId: w.requested_by ?? null, notes: w.notes ?? null })),
    ...((reserveHistory.data ?? []) as any[]).map((h): ReserveAudit => ({ at: String(h.changed_at), source: "Setting", kind: h.withdrawals_enabled ? "withdrawals switched on" : "withdrawals switched off", orderId: null, amountCents: null, reference: `reserve-setting:${h.id}`, actorId: h.changed_by ?? null, notes: null })),
    ...((recoveryHistory.data ?? []) as any[]).map((h): ReserveAudit => ({ at: String(h.changed_at), source: "Setting", kind: `seller recovery ${h.enabled ? "on" : "off"}, ${h.dispute_window_hours}-hour dispute time`, orderId: null, amountCents: null, reference: `recovery-setting:${h.id}`, actorId: h.changed_by ?? null, notes: null })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  const labelRows: ReserveLabel[] = ((labels.data ?? []) as any[]).map((l) => ({ transactionId: String(l.transaction_id), orderId: String(l.order_id), environment: String(l.environment), carrier: l.carrier ?? null, service: l.service ?? null, costCents: n(l.cost_cents), adjustmentCents: n(l.adjustment_cents), refundedCents: n(l.refunded_cents), refundStatus: String(l.refund_status), createdAt: String(l.created_at) }));
  return { installed: true, entries, position: pos, labels: labelRows, audit, withdrawals, complete };
}

type Result = { ok: true } | { ok: false; error: string };
function refusal(error: any, fallback: string): Result {
  const text = String(error?.message ?? "");
  if (MISSING.has(error?.code ?? "")) return { ok: false, error: "The Shipping Reserve is not installed yet." };
  if (/owner role required|permission denied/i.test(text) || error?.code === "42501") return { ok: false, error: "Only the Owner can do this." };
  const known = ["Shipping Reserve withdrawals are not switched on", "amount exceeds available reconciled shipping funds", "invalid destination", "invalid amount"];
  const hit = known.find((k) => text.includes(k));
  if (hit) return { ok: false, error: hit === known[1] ? "That is more than the reconciled shipping funds available. Nothing was requested." : `${hit.charAt(0).toUpperCase()}${hit.slice(1)}.` };
  console.error("[shipping-reserve]", error?.code, text);
  return { ok: false, error: fallback };
}
/** Shipping money is protected (Owner rule, Dec 30 2026): it pays postage, adjustments and shipping refunds and is never withdrawn as earnings. */
export const RESERVE_NOT_WITHDRAWABLE = "The Shipping Reserve is protected and cannot be withdrawn. Nothing was changed.";
/** Withdrawals can only be switched off. Switching them on is refused before the database is asked. */
export async function setShippingReserveWithdrawals(db: Db, enabled: boolean): Promise<Result> {
  if (enabled) return { ok: false, error: RESERVE_NOT_WITHDRAWABLE };
  const { error } = await db.rpc("set_shipping_reserve_withdrawals", { _enabled: false });
  return error ? refusal(error, "That change was not saved. Nothing was changed.") : { ok: true };
}
/** Always refused; kept so an old screen gets a clear answer instead of a withdrawal. */
export async function requestShippingReserveWithdrawal(_db: Db, _input: { amountCents: number; destination: "platform_bank" | "owner_personal"; notes: string | null }): Promise<Result> {
  return { ok: false, error: RESERVE_NOT_WITHDRAWABLE };
}
